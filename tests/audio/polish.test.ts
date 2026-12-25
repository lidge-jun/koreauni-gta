/**
 * Unit & integration tests for the independent `audio_polish` Web Audio synthesis module.
 * Uses a strict mock Web Audio graph that throws immediately on any NaN/Infinity or invalid AudioParam schedule.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { EntityId, EntityState } from '../../src/contracts/entity.ts';
import type { GameEvents } from '../../src/contracts/events.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import { LANDMARKS } from '../../src/world/landmarks.ts';
import { createPolishModule, type AudioPolishStats } from '../../src/audio/polish/module.ts';
import {
  cancelScheduledValues,
  exponentialRampToValueAtTime,
  linearRampToValueAtTime,
  safeClamp,
  safeFinite,
  safeFreq,
  safeGain,
  safeQ,
  safeTime,
  safeTimeConstant,
  setParamValue,
  setTargetAtTime,
  setValueAtTime,
} from '../../src/audio/polish/safe_param.ts';
import {
  AudioPolishEngine,
  classifyFootstepDetail,
  type PolishAudioContextLike,
  type PolishAudioNodeLike,
  type PolishBiquadFilterNodeLike,
  type PolishBufferSourceNodeLike,
  type PolishGainNodeLike,
  type PolishOscillatorNodeLike,
} from '../../src/audio/polish/synth_engine.ts';
import {
  ClockChimeTracker,
  computeSoundscapeMix,
  DEFAULT_ANAM_ANCHORS,
  indoorMuffleProfile,
  nightPochaFactor,
  SUBWAY_RADIUS_M,
  subwayTrainEnvelope,
} from '../../src/audio/polish/zones.ts';

interface ParamCall {
  readonly op: 'set' | 'setValueAtTime' | 'setTargetAtTime' | 'linearRamp' | 'expRamp' | 'cancel';
  readonly value: number;
  readonly time?: number;
  readonly tc?: number;
}

interface StrictParam {
  value: number;
  lastTarget: number;
  readonly calls: ParamCall[];
  setValueAtTime(v: number, t: number): void;
  setTargetAtTime(v: number, t: number, tc: number): void;
  linearRampToValueAtTime(v: number, t: number): void;
  exponentialRampToValueAtTime(v: number, t: number): void;
  cancelScheduledValues(t: number): void;
}

interface MockNode extends PolishAudioNodeLike {
  readonly kind: 'Gain' | 'BiquadFilter' | 'Oscillator' | 'BufferSource' | 'Destination';
  readonly outs: MockNode[];
  disconnected: boolean;
  started: boolean;
  stopped: boolean;
  type?: string;
  gain?: StrictParam;
  frequency?: StrictParam;
  Q?: StrictParam;
  buffer?: unknown;
  loop?: boolean;
  onended?: (() => void) | null;
  start?(when?: number, offset?: number, duration?: number): void;
  stop?(when?: number): void;
}

function assertFiniteNum(v: number, label: string): void {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new Error(`Non-finite AudioParam argument for ${label}: ${String(v)}`);
  }
}

function createStrictAudioGraph(): {
  ctx: PolishAudioContextLike & { currentTime: number; closed: boolean; state: AudioContextState };
  nodes: MockNode[];
  allParams: StrictParam[];
} {
  const nodes: MockNode[] = [];
  const allParams: StrictParam[] = [];

  const makeParam = (initial: number, name: string): StrictParam => {
    let val = initial;
    const calls: ParamCall[] = [];
    const p: StrictParam = {
      get value() {
        return val;
      },
      set value(v: number) {
        assertFiniteNum(v, `${name}.value`);
        val = v;
        p.lastTarget = v;
        calls.push({ op: 'set', value: v });
      },
      lastTarget: initial,
      calls,
      setValueAtTime(v: number, t: number) {
        assertFiniteNum(v, `${name}.setValueAtTime.value`);
        assertFiniteNum(t, `${name}.setValueAtTime.time`);
        assert.ok(t >= 0, `${name}.setValueAtTime negative time ${t}`);
        val = v;
        p.lastTarget = v;
        calls.push({ op: 'setValueAtTime', value: v, time: t });
      },
      setTargetAtTime(v: number, t: number, tc: number) {
        assertFiniteNum(v, `${name}.setTargetAtTime.target`);
        assertFiniteNum(t, `${name}.setTargetAtTime.time`);
        assertFiniteNum(tc, `${name}.setTargetAtTime.tc`);
        assert.ok(t >= 0, `${name}.setTargetAtTime negative time ${t}`);
        assert.ok(tc > 0, `${name}.setTargetAtTime non-positive tc ${tc}`);
        p.lastTarget = v;
        calls.push({ op: 'setTargetAtTime', value: v, time: t, tc });
      },
      linearRampToValueAtTime(v: number, t: number) {
        assertFiniteNum(v, `${name}.linearRamp.value`);
        assertFiniteNum(t, `${name}.linearRamp.time`);
        assert.ok(t >= 0, `${name}.linearRamp negative time ${t}`);
        p.lastTarget = v;
        calls.push({ op: 'linearRamp', value: v, time: t });
      },
      exponentialRampToValueAtTime(v: number, t: number) {
        assertFiniteNum(v, `${name}.expRamp.value`);
        assertFiniteNum(t, `${name}.expRamp.time`);
        assert.ok(v > 0, `${name}.expRamp must be > 0, got ${v}`);
        assert.ok(t >= 0, `${name}.expRamp negative time ${t}`);
        p.lastTarget = v;
        calls.push({ op: 'expRamp', value: v, time: t });
      },
      cancelScheduledValues(t: number) {
        assertFiniteNum(t, `${name}.cancel.time`);
        assert.ok(t >= 0, `${name}.cancel negative time ${t}`);
        calls.push({ op: 'cancel', value: 0, time: t });
      },
    };
    allParams.push(p);
    return p;
  };

  const makeNode = (kind: MockNode['kind']): MockNode => {
    const n: MockNode = {
      kind,
      outs: [],
      disconnected: false,
      started: false,
      stopped: false,
      connect(dest: PolishAudioNodeLike) {
        n.outs.push(dest as MockNode);
        return dest;
      },
      disconnect() {
        n.disconnected = true;
        n.outs.length = 0;
      },
    };
    if (kind === 'Gain') {
      n.gain = makeParam(1, 'Gain.gain');
    } else if (kind === 'BiquadFilter') {
      n.type = 'lowpass';
      n.frequency = makeParam(350, 'Biquad.frequency');
      n.Q = makeParam(1, 'Biquad.Q');
    } else if (kind === 'Oscillator') {
      n.type = 'sine';
      n.frequency = makeParam(440, 'Osc.frequency');
      n.onended = null;
      n.start = (when = 0) => {
        assertFiniteNum(when, 'Osc.start');
        assert.ok(when >= 0, `Osc.start negative time ${when}`);
        n.started = true;
      };
      n.stop = (when = 0) => {
        assertFiniteNum(when, 'Osc.stop');
        assert.ok(when >= 0, `Osc.stop negative time ${when}`);
        n.stopped = true;
      };
    } else if (kind === 'BufferSource') {
      n.buffer = null;
      n.loop = false;
      n.onended = null;
      n.start = (when = 0, offset = 0, duration?: number) => {
        assertFiniteNum(when, 'BufSrc.start.when');
        assertFiniteNum(offset, 'BufSrc.start.offset');
        if (duration !== undefined) assertFiniteNum(duration, 'BufSrc.start.duration');
        assert.ok(when >= 0 && offset >= 0);
        n.started = true;
      };
      n.stop = (when = 0) => {
        assertFiniteNum(when, 'BufSrc.stop');
        assert.ok(when >= 0);
        n.stopped = true;
      };
    }
    if (kind !== 'Destination') nodes.push(n);
    return n;
  };

  const dest = makeNode('Destination');
  const ctx: PolishAudioContextLike & { currentTime: number; closed: boolean; state: AudioContextState } = {
    currentTime: 0,
    sampleRate: 24000,
    state: 'running',
    closed: false,
    destination: dest,
    createGain: () => makeNode('Gain') as unknown as PolishGainNodeLike,
    createBiquadFilter: () => makeNode('BiquadFilter') as unknown as PolishBiquadFilterNodeLike,
    createOscillator: () => makeNode('Oscillator') as unknown as PolishOscillatorNodeLike,
    createBuffer: (_ch: number, length: number, sampleRate: number) => ({
      length,
      sampleRate,
      copyToChannel(src: Float32Array<ArrayBuffer>) {
        for (let i = 0; i < src.length; i++) assertFiniteNum(src[i], 'Buffer.sample');
      },
    }),
    createBufferSource: () => makeNode('BufferSource') as unknown as PolishBufferSourceNodeLike,
    resume() {
      ctx.state = 'running';
      return Promise.resolve();
    },
    suspend() {
      ctx.state = 'suspended';
      return Promise.resolve();
    },
    close() {
      ctx.closed = true;
      ctx.state = 'closed';
      return Promise.resolve();
    },
  };

  return { ctx, nodes, allParams };
}

function createFakeServices(): {
  s: Services;
  emit: <K extends keyof GameEvents>(k: K, payload: GameEvents[K]) => void;
  setEnv: (patch: Partial<{ clockMinutes: number; rain: number; wetness: number }>) => void;
  setPlayerPos: (x: number, y: number, z: number, surface?: string, placeId?: string | null) => void;
  setCameraPos: (x: number, y: number, z: number) => void;
  listenerCount: () => number;
  registerPlace: (place: PlaceDefinition) => void;
} {
  const playerId = 1 as EntityId;
  const playerVehicleId = 99 as EntityId;
  const player: EntityState = {
    id: playerId,
    kind: 1,
    authority: 'physics',
    archetype: 'student',
    position: { x: 0, y: 10, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    roll: 0,
    health: 100,
    maxHealth: 100,
    vehicle: playerVehicleId,
    downedS: 0,
    tags: new Set<string>(),
  };

  const envState = { clockMinutes: 12 * 60, rain: 0, wetness: 0 };
  let groundSurface = 'sidewalk';
  let groundPlaceId: string | null = null;
  let groundY = 10;

  const placesMap = new Map<string, PlaceDefinition>();
  const handlers = new Map<string, Set<(e: unknown) => void>>();

  const s = {
    world: {
      points: [],
      roads: [],
      findByName: () => [],
      ground: () => ({ y: groundY, normal: { x: 0, y: 1, z: 0 }, surface: groundSurface, placeId: groundPlaceId }),
    },
    places: {
      get: (id: string) => placesMap.get(id) ?? null,
    },
    environment: {
      get clockMinutes() { return envState.clockMinutes; },
      get rain() { return envState.rain; },
      get wetness() { return envState.wetness; },
      get night() { return envState.clockMinutes >= 18 * 60 || envState.clockMinutes < 6 * 60 ? 1 : 0; },
      weather: 'clear',
    },
    entities: {
      playerId,
      get: (id: EntityId) => (id === playerId ? player : null),
    },
    events: {
      emit<K extends keyof GameEvents>(k: K, e: GameEvents[K]) {
        for (const fn of handlers.get(k) ?? []) fn(e);
      },
      on<K extends keyof GameEvents>(k: K, fn: (e: Readonly<GameEvents[K]>) => void) {
        let set = handlers.get(k);
        if (!set) {
          set = new Set();
          handlers.set(k, set);
        }
        set.add(fn as (e: unknown) => void);
        return () => { set!.delete(fn as (e: unknown) => void); };
      },
    },
    hud: {
      screen: 'playing',
      subtitle: null,
    },
    scene: {
      userData: {},
    },
    camera: {
      position: { x: 0, y: 11.6, z: 0 },
    },
  } as unknown as Services;

  return {
    s,
    emit(k, payload) {
      s.events.emit(k, payload);
    },
    setEnv(patch) {
      Object.assign(envState, patch);
    },
    setPlayerPos(x, y, z, surface = 'sidewalk', placeId: string | null = null) {
      player.position.x = x;
      player.position.y = y;
      player.position.z = z;
      groundY = y;
      groundSurface = surface;
      groundPlaceId = placeId;
    },
    setCameraPos(x, y, z) {
      s.camera.position.x = x;
      s.camera.position.y = y;
      s.camera.position.z = z;
    },
    listenerCount() {
      let total = 0;
      for (const set of handlers.values()) total += set.size;
      return total;
    },
    registerPlace(place) {
      placesMap.set(place.id, place);
    },
  };
}

test('AudioParam finite helpers reject NaN/Infinity/negative timings with zero exceptions', () => {
  const { ctx } = createStrictAudioGraph();
  const g = ctx.createGain();
  const badValues = [NaN, Infinity, -Infinity, Number.NaN, undefined as unknown as number];

  assert.equal(safeFinite(NaN, 3), 3);
  assert.equal(safeFinite(Infinity, 5), 5);
  assert.equal(safeClamp(NaN, 0, 1, 0.5), 0.5);
  assert.equal(safeGain(-5, 0.2), 0);
  assert.equal(safeGain(Infinity, 0.4), 0.4);
  assert.equal(safeFreq(NaN, 1200), 1200);
  assert.equal(safeFreq(-100, 1000), 20);
  assert.equal(safeQ(Infinity, 1), 1);
  assert.equal(safeTime(-10, 0), 0);
  assert.equal(safeTimeConstant(0, 0.05), 0.001);
  assert.equal(safeTimeConstant(NaN, 0.05), 0.05);

  for (const bad of badValues) {
    assert.ok(Number.isFinite(setParamValue(g.gain, bad, 0.5, 0, 1)));
    assert.ok(Number.isFinite(setValueAtTime(g.gain, bad, bad, 0.25, 0, 1)));
    assert.ok(Number.isFinite(setTargetAtTime(g.gain, bad, bad, bad, 0.3, 0, 1)));
    assert.ok(Number.isFinite(linearRampToValueAtTime(g.gain, bad, bad, 0.4, 0, 1)));
    assert.ok(Number.isFinite(exponentialRampToValueAtTime(g.gain, bad, bad, 0.01, 0.0001, 1)));
    assert.ok(Number.isFinite(exponentialRampToValueAtTime(g.gain, 0, -5, 0.01, 0.0001, 1)));
    cancelScheduledValues(g.gain, bad);
  }
});

test('NaN/Infinity fuzzing across mix calculation, synth engine, and GameModule produces 0 exceptions', async () => {
  const { ctx, allParams } = createStrictAudioGraph();
  const fake = createFakeServices();
  const mod = createPolishModule(fake.s, { createContext: () => ctx, startImmediately: true });
  await mod.init();

  const mixBad = computeSoundscapeMix({
    x: NaN,
    y: Infinity,
    z: -Infinity,
    clockMinutes: NaN,
    rain: Infinity,
    wetness: -Infinity,
    indoorShut: NaN,
    timeS: -Infinity,
  });
  for (const v of [
    mixBad.subwayProximity,
    mixBad.subwayRumble,
    mixBad.subwayPitchHz,
    mixBad.subwayRush,
    mixBad.chamsariProximity,
    mixBad.pochaSizzle,
    mixBad.alleyMurmur,
    mixBad.clockTowerAudibility,
    mixBad.hospitalErProximity,
    mixBad.campusLeafProximity,
    mixBad.indoor.cutoffHz,
    mixBad.indoor.gain,
    mixBad.indoor.shut,
  ]) {
    assert.ok(Number.isFinite(v), `Expected finite soundscape mix value, got ${String(v)}`);
  }

  fake.setCameraPos(NaN, Infinity, -Infinity);
  fake.setPlayerPos(NaN, NaN, Infinity);
  fake.setEnv({ clockMinutes: NaN, rain: Infinity, wetness: -Infinity });

  assert.doesNotThrow(() => {
    mod.frame?.ui?.({ frameDt: NaN, alpha: 0, tick: 1 });
    mod.frame?.ui?.({ frameDt: Infinity, alpha: 0, tick: 2 });
    fake.emit('footstep', { id: fake.s.entities.playerId, surface: 'grass', speed: NaN });
    fake.emit('footstep', { id: fake.s.entities.playerId, surface: 'asphalt', speed: Infinity });
    fake.emit('vehicle.collided', { vehicle: 99 as EntityId, other: null, impulse: NaN, at: { x: NaN, y: 0, z: Infinity } });
    fake.emit('vehicle.collided', { vehicle: 99 as EntityId, other: null, impulse: Infinity, at: { x: 0, y: 0, z: 0 } });
    fake.emit('entity.damaged', { target: fake.s.entities.playerId, source: null, amount: NaN, cause: 'melee' });
    fake.emit('entity.damaged', { target: fake.s.entities.playerId, source: null, amount: Infinity, cause: 'boss' });
  });

  // Every recorded AudioParam value across the entire graph must be finite
  for (const param of allParams) {
    assert.ok(Number.isFinite(param.value));
    assert.ok(Number.isFinite(param.lastTarget));
    for (const c of param.calls) assert.ok(Number.isFinite(c.value));
  }

  mod.dispose();
});

test('Anam spatial soundscape zones compute accurate crossfades by position and time of day', () => {
  // 1) 안암역 & 고려대역 반경 45m 지하 6호선 전동차 울림
  let peakAnam = 0;
  let idleAnam = 0;
  for (let t = 0; t < 180; t += 1) {
    const env = subwayTrainEnvelope(t, 0);
    assert.ok(env.level >= 0 && env.level <= 1);
    assert.ok(env.pitchHz >= 32 && env.pitchHz <= 66);
    peakAnam = Math.max(peakAnam, env.level);
    if (env.level === 0) idleAnam++;
  }
  assert.ok(peakAnam > 0.85, `Expected strong Line 6 rumble peak, got ${peakAnam}`);
  assert.ok(idleAnam > 40, 'Expected quiet gaps between periodic trains');

  // Inside 45m of 안암역 center (-430, 214)
  const atAnam = computeSoundscapeMix({
    x: -430,
    z: 214,
    clockMinutes: 14 * 60,
    rain: 0,
    indoorShut: 0,
    timeS: 7, // mid-pass on station 0
  });
  assert.equal(atAnam.subwayStation, 'anam');
  assert.ok(atAnam.subwayProximity > 0.95);
  assert.ok(atAnam.subwayRumble > 0.5);

  // Inside 45m of 고려대역 center (180, -172)
  const atKoreaUniv = computeSoundscapeMix({
    x: 180,
    z: -172,
    clockMinutes: 14 * 60,
    rain: 0,
    indoorShut: 0,
    timeS: 56,
  });
  assert.equal(atKoreaUniv.subwayStation, 'korea_univ');
  assert.ok(atKoreaUniv.subwayProximity > 0.95);

  // Strictly outside 45m radius of all subway anchors
  const farFromSubway = computeSoundscapeMix({
    x: -430,
    z: 214 + SUBWAY_RADIUS_M + 40, // far enough from all 4 exits too
    clockMinutes: 14 * 60,
    rain: 0,
    indoorShut: 0,
    timeS: 7,
  });
  assert.equal(farFromSubway.subwayStation, null);
  assert.equal(farFromSubway.subwayProximity, 0);
  assert.equal(farFromSubway.subwayRumble, 0);

  // 2) 참살이길 · 안암오거리 야간(18:00~01:00) 포차 지글거림 + 골목 웅성거림
  assert.equal(nightPochaFactor(12 * 60), 0);
  assert.equal(nightPochaFactor(15 * 60), 0);
  assert.equal(nightPochaFactor(18 * 60), 1);
  assert.equal(nightPochaFactor(22 * 60 + 30), 1);
  assert.equal(nightPochaFactor(30), 1); // 00:30
  assert.equal(nightPochaFactor(3 * 60), 0);

  const chamsariNight = computeSoundscapeMix({
    x: LANDMARKS.chamsari.x,
    z: LANDMARKS.chamsari.z,
    clockMinutes: 21 * 60,
    rain: 0,
    indoorShut: 0,
    timeS: 10,
  });
  assert.ok(chamsariNight.pochaSizzle > 0.9);
  assert.ok(chamsariNight.alleyMurmur > 0.9);

  const ogeoriMidnight = computeSoundscapeMix({
    x: LANDMARKS.ogeoriDrive.x,
    z: LANDMARKS.ogeoriDrive.z,
    clockMinutes: 25, // 00:25
    rain: 0,
    indoorShut: 0,
    timeS: 10,
  });
  assert.ok(ogeoriMidnight.pochaSizzle > 0.9);
  assert.ok(ogeoriMidnight.alleyMurmur > 0.9);

  const chamsariNoon = computeSoundscapeMix({
    x: LANDMARKS.chamsari.x,
    z: LANDMARKS.chamsari.z,
    clockMinutes: 12 * 60,
    rain: 0,
    indoorShut: 0,
    timeS: 10,
  });
  assert.equal(chamsariNoon.pochaSizzle, 0);
  assert.equal(chamsariNoon.alleyMurmur, 0);

  // 3) 캠퍼스 중앙광장 · 본관 시계탑 가청도
  const atPlaza = computeSoundscapeMix({
    x: LANDMARKS.centralPlaza.x,
    z: LANDMARKS.centralPlaza.z,
    clockMinutes: 12 * 60,
    rain: 0,
    indoorShut: 0,
    timeS: 10,
  });
  assert.ok(atPlaza.clockTowerAudibility > 0.9);
  assert.equal(atPlaza.pochaSizzle, 0);

  const atOgeori = computeSoundscapeMix({
    x: LANDMARKS.ogeoriDrive.x,
    z: LANDMARKS.ogeoriDrive.z,
    clockMinutes: 12 * 60,
    rain: 0,
    indoorShut: 0,
    timeS: 10,
  });
  assert.equal(atOgeori.clockTowerAudibility, 0);

  // 4) 안암병원 응급실 구역
  const atHospital = computeSoundscapeMix({
    x: LANDMARKS.ambulanceBay.x,
    z: LANDMARKS.ambulanceBay.z,
    clockMinutes: 15 * 60,
    rain: 0,
    indoorShut: 0,
    timeS: 10,
  });
  assert.ok(atHospital.hospitalErProximity > 0.95);
  assert.equal(atPlaza.hospitalErProximity, 0);
});

test('KU clock tower chime triggers cleanly at clockMinutes % 60 === 0 and hour crossings without double firing', async () => {
  const tracker = new ClockChimeTracker();
  // Exact sharp hour on first check
  assert.equal(tracker.update(12 * 60), 12);
  // Same hour subsequent frames -> null
  assert.equal(tracker.update(12 * 60 + 0.01), null);
  assert.equal(tracker.update(12 * 60 + 0.04), null);
  assert.equal(tracker.update(12 * 60 + 30), null);
  // Crossing 12:59 -> 13:00
  assert.equal(tracker.update(12 * 60 + 59.9), null);
  assert.equal(tracker.update(13 * 60 + 0.05), 13);
  assert.equal(tracker.update(13 * 60 + 0.2), null);
  // Midnight wrap 23:59 -> 00:00
  assert.equal(tracker.update(23 * 60 + 59.9), null);
  assert.equal(tracker.update(0), 0);
  // NaN does not throw or corrupt state
  assert.equal(tracker.update(NaN), null);
  assert.equal(tracker.update(Infinity), null);

  // Integration check through GameModule at Central Plaza vs far away
  const { ctx, nodes } = createStrictAudioGraph();
  const fake = createFakeServices();
  const mod = createPolishModule(fake.s, { createContext: () => ctx, startImmediately: true });
  await mod.init();

  fake.setCameraPos(LANDMARKS.mainHall.x, 15, LANDMARKS.mainHall.z);
  fake.setPlayerPos(LANDMARKS.mainHall.x, 12, LANDMARKS.mainHall.z);
  fake.setEnv({ clockMinutes: 15 * 60 }); // 15:00 sharp (900 % 60 === 0)

  const oscBefore = nodes.filter((n) => n.kind === 'Oscillator').length;
  mod.frame?.ui?.({ frameDt: 1 / 60, alpha: 0, tick: 1 });
  const oscAfter = nodes.filter((n) => n.kind === 'Oscillator').length;
  const stats = fake.s.scene.userData.audioPolishStats as AudioPolishStats;

  assert.equal(stats.chimeCount, 1);
  assert.ok(oscAfter > oscBefore + 8, 'Expected multi-partial Westminster bell oscillators to be scheduled');

  // Next frame in same hour does not double-chime
  fake.setEnv({ clockMinutes: 15 * 60 + 0.02 });
  mod.frame?.ui?.({ frameDt: 1 / 60, alpha: 0, tick: 2 });
  assert.equal(stats.chimeCount, 1);

  // Move far away (Anam Ogeori) and cross to 16:00 -> out of earshot, no chime
  fake.setCameraPos(LANDMARKS.ogeoriDrive.x, 15, LANDMARKS.ogeoriDrive.z);
  fake.setPlayerPos(LANDMARKS.ogeoriDrive.x, 12, LANDMARKS.ogeoriDrive.z);
  fake.setEnv({ clockMinutes: 16 * 60 });
  mod.frame?.ui?.({ frameDt: 1 / 60, alpha: 0, tick: 3 });
  assert.equal(stats.chimeCount, 1);

  mod.dispose();
});

test('Anam Hospital ER triggers intermittent distant 2-tone siren only inside ER zone', () => {
  const { ctx, nodes } = createStrictAudioGraph();
  const engine = new AudioPolishEngine(ctx, 42);

  // Far away from hospital -> never triggers siren even after 60s
  const plazaMix = computeSoundscapeMix(
    { x: LANDMARKS.centralPlaza.x, z: LANDMARKS.centralPlaza.z, clockMinutes: 14 * 60, rain: 0, indoorShut: 0, timeS: 0 },
    DEFAULT_ANAM_ANCHORS,
  );
  for (let i = 0; i < 200; i++) {
    ctx.currentTime += 0.3;
    engine.update(plazaMix, 0.3, 1);
  }
  assert.equal(engine.telemetry.sirenCount, 0);

  // Inside Hospital ER -> triggers distant 2-tone siren intermittently
  const erMix = computeSoundscapeMix(
    { x: LANDMARKS.ambulanceBay.x, z: LANDMARKS.ambulanceBay.z, clockMinutes: 14 * 60, rain: 0, indoorShut: 0, timeS: 0 },
    DEFAULT_ANAM_ANCHORS,
  );
  for (let i = 0; i < 120; i++) {
    ctx.currentTime += 0.3;
    engine.update(erMix, 0.3, 1);
  }
  assert.ok(engine.telemetry.sirenCount >= 1, 'Expected intermittent ER ambulance siren to fire');

  // Confirm 2-tone frequency alternation (660 Hz <-> 880 Hz)
  const sirenOsc = nodes.find(
    (n) =>
      n.kind === 'Oscillator' &&
      n.type === 'triangle' &&
      n.frequency?.calls.some((c) => c.value === 660) &&
      n.frequency?.calls.some((c) => c.value === 880),
  );
  assert.ok(sirenOsc, 'Expected 2-tone 660/880 Hz triangle siren oscillator');

  engine.dispose();
});

test('Indoor entry applies automatic low-pass muffling and volume attenuation, restoring cleanly outdoors', async () => {
  // Pure curve monotonic check
  let prevHz = Infinity;
  let prevGain = Infinity;
  for (let s = 0; s <= 1.001; s += 0.2) {
    const p = indoorMuffleProfile(s);
    assert.ok(p.cutoffHz < prevHz, `cutoffHz must drop monotonically: ${p.cutoffHz} vs ${prevHz}`);
    assert.ok(p.gain < prevGain, `gain must drop monotonically: ${p.gain} vs ${prevGain}`);
    prevHz = p.cutoffHz;
    prevGain = p.gain;
  }
  assert.ok(indoorMuffleProfile(1).cutoffHz < 600);
  assert.ok(indoorMuffleProfile(1).gain < 0.4);

  // Full module check with indoor ground transition
  const { ctx, nodes } = createStrictAudioGraph();
  const fake = createFakeServices();
  const mod = createPolishModule(fake.s, { createContext: () => ctx, startImmediately: true });
  await mod.init();

  fake.setCameraPos(-415, 12, 410);
  fake.setPlayerPos(-415, 10, 410, 'sidewalk', null);
  fake.setEnv({ clockMinutes: 21 * 60 });
  mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 1 });

  const stats = fake.s.scene.userData.audioPolishStats as AudioPolishStats;
  assert.equal(stats.indoorShut, 0);
  assert.equal(stats.indoorCutoffHz, 18000);

  // Enter indoor space
  fake.setPlayerPos(-415, 10, 410, 'indoor', null);
  ctx.currentTime += 0.1;
  mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 2 });

  assert.equal(stats.indoorShut, 1);
  assert.ok(stats.indoorCutoffHz < 550, `Expected muffled cutoff < 550 Hz indoors, got ${stats.indoorCutoffHz}`);

  // Confirm lowpass BiquadFilter node actually targeted the muffled cutoff
  const indoorFilter = nodes.find(
    (n) => n.kind === 'BiquadFilter' && n.type === 'lowpass' && n.frequency!.lastTarget < 550,
  );
  assert.ok(indoorFilter, 'Expected outdoor bus lowpass filter to muffle indoors');

  // Step back outdoors
  fake.setPlayerPos(-415, 10, 410, 'sidewalk', null);
  ctx.currentTime += 0.1;
  mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 3 });

  assert.equal(stats.indoorShut, 0);
  assert.equal(stats.indoorCutoffHz, 18000);
  assert.equal(indoorFilter.frequency!.lastTarget, 18000);

  mod.dispose();
});

test('Footstep polish distinguishes fallen leaves, rain splash, marble vs wood reverb, and impacts punch + duck', () => {
  const { ctx, nodes } = createStrictAudioGraph();
  const engine = new AudioPolishEngine(ctx, 77);

  // Classification checks
  assert.equal(
    classifyFootstepDetail({ surface: 'grass', speed: 3, wetness: 0, rain: 0, indoorFloor: null, campusLeafProximity: 0.8, isPlayer: true }),
    'leaves',
  );
  assert.equal(
    classifyFootstepDetail({ surface: 'asphalt', speed: 3, wetness: 0.6, rain: 0.5, indoorFloor: null, campusLeafProximity: 0, isPlayer: true }),
    'rain_splash',
  );
  assert.equal(
    classifyFootstepDetail({ surface: 'indoor', speed: 3, wetness: 0.8, rain: 0.8, indoorFloor: 'marble', campusLeafProximity: 0, isPlayer: true }),
    'indoor_marble',
  );
  assert.equal(
    classifyFootstepDetail({ surface: 'indoor', speed: 3, wetness: 0.8, rain: 0.8, indoorFloor: 'wood', campusLeafProximity: 0, isPlayer: true }),
    'indoor_wood',
  );

  // Trigger fallen leaves & rain splash
  assert.equal(
    engine.triggerFootstep({ surface: 'grass', speed: 3.5, wetness: 0, rain: 0, indoorFloor: null, campusLeafProximity: 0.9, isPlayer: true }),
    'leaves',
  );
  assert.equal(
    engine.triggerFootstep({ surface: 'asphalt', speed: 4.0, wetness: 0.7, rain: 0.6, indoorFloor: null, campusLeafProximity: 0, isPlayer: true }),
    'rain_splash',
  );

  // Marble vs Wood reflection contrast
  const beforeMarble = nodes.length;
  assert.equal(
    engine.triggerFootstep({ surface: 'indoor', speed: 3.2, wetness: 0, rain: 0, indoorFloor: 'marble', campusLeafProximity: 0, isPlayer: true }),
    'indoor_marble',
  );
  const marbleNodes = nodes.slice(beforeMarble);
  const marbleFilters = marbleNodes.filter((n) => n.kind === 'BiquadFilter');
  assert.equal(marbleFilters.length, 3, 'Marble step should create 3 bright early-reflection taps');
  assert.ok(marbleFilters.every((f) => f.frequency!.lastTarget >= 2000), 'Marble reflections should stay bright');

  const beforeWood = nodes.length;
  assert.equal(
    engine.triggerFootstep({ surface: 'indoor', speed: 3.2, wetness: 0, rain: 0, indoorFloor: 'wood', campusLeafProximity: 0, isPlayer: true }),
    'indoor_wood',
  );
  const woodNodes = nodes.slice(beforeWood);
  const woodBodyOsc = woodNodes.find((n) => n.kind === 'Oscillator');
  const woodLp = woodNodes.find((n) => n.kind === 'BiquadFilter' && n.type === 'lowpass');
  assert.ok(woodBodyOsc, 'Wood step should have warm low-mid resonant body');
  assert.ok(woodLp && woodLp.frequency!.lastTarget <= 1100, 'Wood reflection should be darker than marble');

  // Impacts: minor vehicle scrape does NOT punch; big collision and melee hit DO punch + duck
  assert.equal(engine.triggerImpact({ kind: 'vehicle', magnitude: 500, isPlayer: true }).punched, false);

  ctx.currentTime = 1.0;
  const melee = engine.triggerImpact({ kind: 'melee', magnitude: 20, isPlayer: true });
  assert.equal(melee.punched, true);
  assert.ok(melee.duckDepth >= 0.35);

  ctx.currentTime = 2.0;
  const crash = engine.triggerImpact({ kind: 'vehicle', magnitude: 8000, isPlayer: true });
  assert.equal(crash.punched, true);
  assert.ok(crash.duckDepth >= 0.5);
  assert.equal(engine.telemetry.punchCount, 2);

  // Verify sub-bass punch sweeps down to sub-40Hz and ambience duck dipped & scheduled recovery to 1
  const subPunchOsc = nodes.find(
    (n) => n.kind === 'Oscillator' && n.frequency!.calls.some((c) => c.op === 'expRamp' && c.value <= 40),
  );
  assert.ok(subPunchOsc, 'Expected sub-bass punch sine sweep down below 40 Hz');

  const duckGainNode = nodes.find(
    (n) =>
      n.kind === 'Gain' &&
      n.gain!.calls.some((c) => c.op === 'setTargetAtTime' && c.value < 0.75) &&
      n.gain!.calls.some((c) => c.op === 'setTargetAtTime' && c.value === 1),
  );
  assert.ok(duckGainNode, 'Expected ambience duck gain node to dip and recover smoothly to 1');

  engine.dispose();
});

test('dispose() cleanly stops every source, disconnects all nodes, unsubscribes events, and closes AudioContext', async () => {
  const { ctx, nodes } = createStrictAudioGraph();
  const fake = createFakeServices();
  const mod = createPolishModule(fake.s, { createContext: () => ctx, startImmediately: true });
  await mod.init();

  assert.ok(fake.listenerCount() >= 3, 'Expected event bus subscriptions while active');

  // Generate active continuous beds + multiple one-shots (chime, footstep, impact)
  fake.setCameraPos(LANDMARKS.mainHall.x, 15, LANDMARKS.mainHall.z);
  fake.setPlayerPos(LANDMARKS.mainHall.x, 12, LANDMARKS.mainHall.z, 'grass');
  fake.setEnv({ clockMinutes: 18 * 60 });
  mod.frame?.ui?.({ frameDt: 0.05, alpha: 0, tick: 1 });
  fake.emit('footstep', { id: fake.s.entities.playerId, surface: 'grass', speed: 4 });
  fake.emit('entity.damaged', { target: fake.s.entities.playerId, source: null, amount: 30, cause: 'melee' });

  const startedSources = nodes.filter((n) => (n.kind === 'Oscillator' || n.kind === 'BufferSource') && n.started);
  assert.ok(startedSources.length >= 6);

  mod.dispose();

  // All started sources stopped, all nodes disconnected, all event listeners removed, context closed
  for (const src of startedSources) {
    assert.equal(src.stopped, true, `Expected ${src.kind} to be stopped on dispose()`);
  }
  for (const n of nodes) {
    assert.equal(n.disconnected, true, `Expected ${n.kind} to be disconnected on dispose()`);
  }
  assert.equal(fake.listenerCount(), 0, 'Expected all event bus listeners to be unsubscribed');
  assert.equal(ctx.closed, true, 'Expected owned AudioContext to be closed');

  const stats = fake.s.scene.userData.audioPolishStats as AudioPolishStats;
  assert.equal(stats.state, 'disposed');

  // Post-dispose calls & events are safe no-ops
  const countAfterDispose = nodes.length;
  assert.doesNotThrow(() => {
    mod.frame?.ui?.({ frameDt: 0.05, alpha: 0, tick: 2 });
    fake.emit('footstep', { id: fake.s.entities.playerId, surface: 'grass', speed: 4 });
    fake.emit('vehicle.collided', { vehicle: 99 as EntityId, other: null, impulse: 9000, at: { x: 0, y: 0, z: 0 } });
    mod.dispose();
  });
  assert.equal(nodes.length, countAfterDispose, 'No new audio nodes should be created after dispose()');
});

test('GameModule integrates Rooms indoor floor detection (marble atrium vs wood library) and partial doorway muffling', async () => {
  const { ctx } = createStrictAudioGraph();
  const fake = createFakeServices();

  // Register a library (wood floor) and an atrium (marble floor) with a doorway
  fake.registerPlace({
    id: 'central_library',
    name: '중앙도서관',
    floors: [
      { id: 'central_library.reading', y: 10, ceilingY: 14, surface: 'indoor', ring: [[-10, -10], [10, -10], [10, 10], [-10, 10]] },
    ],
    anchors: [{ id: 'door1', kind: 'door', position: { x: 10, y: 10, z: 0 }, yaw: 0 }],
    load: async () => {},
    unload: () => {},
  } as unknown as PlaceDefinition);

  fake.registerPlace({
    id: 'sk_future',
    name: 'SK미래관',
    floors: [
      { id: 'sk_future.atrium', y: 10, ceilingY: 22, surface: 'indoor', ring: [[20, -10], [40, -10], [40, 10], [20, 10]] },
    ],
    anchors: [{ id: 'door2', kind: 'door', position: { x: 20, y: 10, z: 0 }, yaw: 0 }],
    load: async () => {},
    unload: () => {},
  } as unknown as PlaceDefinition);

  const mod = createPolishModule(fake.s, { createContext: () => ctx, startImmediately: true });
  await mod.init();
  const stats = fake.s.scene.userData.audioPolishStats as AudioPolishStats;

  // Standing deep inside central_library -> wood floor & deep muffle
  fake.setCameraPos(-5, 11.6, 0);
  fake.setPlayerPos(-5, 10, 0, 'indoor', 'central_library');
  mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 1 });
  fake.emit('footstep', { id: fake.s.entities.playerId, surface: 'indoor', speed: 2.5 });
  assert.equal(stats.lastFootstep, 'indoor_wood');
  assert.ok(stats.indoorShut > 0.95);
  assert.ok(stats.indoorCutoffHz < 520);

  // Standing right next to doorway -> partial muffling (door lets street sound in)
  // Rooms.update throttles re-queries to 0.12s, so advance two 0.08s frames
  fake.setPlayerPos(9, 10, 0, 'indoor', 'central_library');
  ctx.currentTime += 0.08;
  mod.frame?.ui?.({ frameDt: 0.08, alpha: 0, tick: 2 });
  ctx.currentTime += 0.08;
  mod.frame?.ui?.({ frameDt: 0.08, alpha: 0, tick: 3 });
  assert.ok(stats.indoorShut > 0.55 && stats.indoorShut < 0.85, `Expected partial doorway shut, got ${stats.indoorShut}`);
  assert.ok(stats.indoorCutoffHz > 800 && stats.indoorCutoffHz < 4000);

  // Stepping into SK Future atrium -> marble floor
  fake.setCameraPos(30, 11.6, 0);
  fake.setPlayerPos(30, 10, 0, 'indoor', 'sk_future');
  ctx.currentTime += 0.08;
  mod.frame?.ui?.({ frameDt: 0.08, alpha: 0, tick: 4 });
  ctx.currentTime += 0.08;
  mod.frame?.ui?.({ frameDt: 0.08, alpha: 0, tick: 5 });
  fake.emit('footstep', { id: fake.s.entities.playerId, surface: 'indoor', speed: 3.0 });
  assert.equal(stats.lastFootstep, 'indoor_marble');

  mod.dispose();
});

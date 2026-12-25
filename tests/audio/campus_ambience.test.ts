/**
 * Comprehensive unit & integration tests for the independent `campus_ambience` GameModule.
 * Verifies:
 *  - KU Main Hall (-145, -130) & Central Plaza (-30, -36) hourly Westminster FM/harmonic bell chime
 *  - Line 6 Anam (Exits 1-4) & Korea Univ. (Exits 1-6) 18m proximity marimba chime + 25s cooldown
 *  - Democracy Plaza (-160, 148) & Chamsari-gil (-410, 425) night (18:30-23:30) dry-weather guitar busking (38m)
 *  - Smooth auto-ducking for car/phone radio, rain, pause, and indoor entry
 *  - Strict finite & >= 0 AudioParam safety under NaN/Infinity/negative fuzzing
 *  - Headless Node operation without AudioContext, reset(), dispose(), and wiring patch `--check`
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { EntityId, EntityState } from '../../src/contracts/entity.ts';
import type { Weather } from '../../src/contracts/environment.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import { radioState } from '../../src/audio/cues.ts';
import {
  buildCampusAmbienceAnchors,
  BUSKING_END_MINUTES,
  BUSKING_RADIUS_M,
  BUSKING_SPOTS,
  BUSKING_START_MINUTES,
  CampusAmbienceEngine,
  CLOCK_CHIME_MAX_DISTANCE_M,
  CLOCK_TOWER_ANCHORS,
  computeClockTowerAudibility,
  computeDuckingState,
  createCampusAmbienceModule,
  DEFAULT_SUBWAY_EXITS,
  findNearestBuskingSpot,
  findNearestSubwayExit,
  HourlyChimeTracker,
  isBuskingTime,
  MODULE_NAME,
  safeClamp,
  safeFinite,
  safeFreq,
  safeGain,
  safeQ,
  safeStartBuffer,
  safeStartOsc,
  safeStopBuffer,
  safeStopOsc,
  safeTime,
  safeTimeConstant,
  setParamValue,
  setTargetAtTime,
  setValueAtTime,
  SUBWAY_CHIME_COOLDOWN_S,
  SUBWAY_CHIME_NOTES_HZ,
  SUBWAY_EXIT_RADIUS_M,
  SubwayChimeScheduler,
  WESTMINSTER_CHIME_HZ,
  type CampusAmbienceStats,
  type CampusAudioContextLike,
  type CampusAudioNodeLike,
  type CampusBiquadFilterNodeLike,
  type CampusBufferSourceNodeLike,
  type CampusGainNodeLike,
  type CampusOscillatorNodeLike,
  type SafeAudioParamLike,
} from '../../src/audio/campus_ambience/index.ts';

const ROOT_DIR = fileURLToPath(new URL('../../', import.meta.url));

interface ParamCall {
  readonly op: 'set' | 'setValueAtTime' | 'setTargetAtTime' | 'linearRamp' | 'expRamp' | 'cancel';
  readonly value: number;
  readonly time?: number;
  readonly tc?: number;
}

interface StrictParam extends SafeAudioParamLike {
  readonly name: string;
  value: number;
  lastTarget: number;
  readonly calls: ParamCall[];
  setValueAtTime(v: number, t: number): void;
  setTargetAtTime(v: number, t: number, tc: number): void;
  linearRampToValueAtTime(v: number, t: number): void;
  exponentialRampToValueAtTime(v: number, t: number): void;
  cancelScheduledValues(t: number): void;
}

interface MockNode extends CampusAudioNodeLike {
  readonly kind: 'Gain' | 'BiquadFilter' | 'Oscillator' | 'BufferSource' | 'Destination';
  readonly outs: Array<MockNode | StrictParam>;
  disconnected: boolean;
  started: boolean;
  stopped: boolean;
  startTime: number | null;
  stopTime: number | null;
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

function assertFiniteNonNeg(v: number, label: string): void {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new Error(`Non-finite AudioParam argument for ${label}: ${String(v)}`);
  }
  if (v < 0) {
    throw new Error(`Negative AudioParam argument for ${label}: ${String(v)}`);
  }
}

function createStrictAudioGraph(): {
  ctx: CampusAudioContextLike & { currentTime: number; closed: boolean; state: AudioContextState };
  nodes: MockNode[];
  allParams: StrictParam[];
  assertAllParamsValid: () => void;
} {
  const nodes: MockNode[] = [];
  const allParams: StrictParam[] = [];

  const makeParam = (initial: number, name: string): StrictParam => {
    let val = initial;
    const calls: ParamCall[] = [];
    const p: StrictParam = {
      name,
      get value() {
        return val;
      },
      set value(v: number) {
        assertFiniteNonNeg(v, `${name}.value`);
        val = v;
        p.lastTarget = v;
        calls.push({ op: 'set', value: v });
      },
      lastTarget: initial,
      calls,
      setValueAtTime(v: number, t: number) {
        assertFiniteNonNeg(v, `${name}.setValueAtTime.value`);
        assertFiniteNonNeg(t, `${name}.setValueAtTime.time`);
        val = v;
        p.lastTarget = v;
        calls.push({ op: 'setValueAtTime', value: v, time: t });
      },
      setTargetAtTime(v: number, t: number, tc: number) {
        assertFiniteNonNeg(v, `${name}.setTargetAtTime.target`);
        assertFiniteNonNeg(t, `${name}.setTargetAtTime.time`);
        assertFiniteNonNeg(tc, `${name}.setTargetAtTime.tc`);
        assert.ok(tc > 0, `${name}.setTargetAtTime timeConstant must be > 0, got ${tc}`);
        p.lastTarget = v;
        calls.push({ op: 'setTargetAtTime', value: v, time: t, tc });
      },
      linearRampToValueAtTime(v: number, t: number) {
        assertFiniteNonNeg(v, `${name}.linearRamp.value`);
        assertFiniteNonNeg(t, `${name}.linearRamp.time`);
        p.lastTarget = v;
        calls.push({ op: 'linearRamp', value: v, time: t });
      },
      exponentialRampToValueAtTime(v: number, t: number) {
        assertFiniteNonNeg(v, `${name}.expRamp.value`);
        assertFiniteNonNeg(t, `${name}.expRamp.time`);
        assert.ok(v > 0, `${name}.expRamp value must be > 0, got ${v}`);
        p.lastTarget = v;
        calls.push({ op: 'expRamp', value: v, time: t });
      },
      cancelScheduledValues(t: number) {
        assertFiniteNonNeg(t, `${name}.cancel.time`);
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
      startTime: null,
      stopTime: null,
      connect(dest: CampusAudioNodeLike | SafeAudioParamLike) {
        n.outs.push(dest as MockNode | StrictParam);
        return dest as CampusAudioNodeLike;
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
        assertFiniteNonNeg(when, 'Osc.start');
        n.started = true;
        n.startTime = when;
      };
      n.stop = (when = 0) => {
        assertFiniteNonNeg(when, 'Osc.stop');
        if (n.startTime !== null) {
          assert.ok(when >= n.startTime, `Osc.stop (${when}) < Osc.start (${n.startTime})`);
        }
        n.stopped = true;
        n.stopTime = when;
      };
    } else if (kind === 'BufferSource') {
      n.buffer = null;
      n.loop = false;
      n.onended = null;
      n.start = (when = 0, offset = 0, duration?: number) => {
        assertFiniteNonNeg(when, 'BufSrc.start.when');
        assertFiniteNonNeg(offset, 'BufSrc.start.offset');
        if (duration !== undefined) assertFiniteNonNeg(duration, 'BufSrc.start.duration');
        n.started = true;
        n.startTime = when;
      };
      n.stop = (when = 0) => {
        assertFiniteNonNeg(when, 'BufSrc.stop');
        if (n.startTime !== null) {
          assert.ok(when >= n.startTime, `BufSrc.stop (${when}) < BufSrc.start (${n.startTime})`);
        }
        n.stopped = true;
        n.stopTime = when;
      };
    }

    if (kind !== 'Destination') nodes.push(n);
    return n;
  };

  const dest = makeNode('Destination');
  const ctx: CampusAudioContextLike & { currentTime: number; closed: boolean; state: AudioContextState } = {
    currentTime: 0,
    sampleRate: 24000,
    state: 'running',
    closed: false,
    destination: dest,
    createGain: () => makeNode('Gain') as unknown as CampusGainNodeLike,
    createBiquadFilter: () => makeNode('BiquadFilter') as unknown as CampusBiquadFilterNodeLike,
    createOscillator: () => makeNode('Oscillator') as unknown as CampusOscillatorNodeLike,
    createBuffer: (_ch: number, length: number, sampleRate: number) => ({
      length,
      sampleRate,
      copyToChannel(src: Float32Array<ArrayBuffer>) {
        for (let i = 0; i < src.length; i++) {
          assert.ok(Number.isFinite(src[i]), `Non-finite sample at ${i}`);
        }
      },
    }),
    createBufferSource: () => makeNode('BufferSource') as unknown as CampusBufferSourceNodeLike,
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

  const assertAllParamsValid = (): void => {
    for (const p of allParams) {
      assertFiniteNonNeg(p.value, `${p.name}.finalValue`);
      assertFiniteNonNeg(p.lastTarget, `${p.name}.lastTarget`);
      for (const c of p.calls) {
        assertFiniteNonNeg(c.value, `${p.name}.${c.op}.value`);
        if (c.time !== undefined) assertFiniteNonNeg(c.time, `${p.name}.${c.op}.time`);
        if (c.tc !== undefined) {
          assertFiniteNonNeg(c.tc, `${p.name}.${c.op}.tc`);
          assert.ok(c.tc > 0);
        }
      }
    }
  };

  return { ctx, nodes, allParams, assertAllParamsValid };
}

function createFakeServices() {
  const playerId = 1 as EntityId;
  const carId = 99 as EntityId;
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
    vehicle: null,
    downedS: 0,
    tags: new Set<string>(),
  };

  const car: EntityState = {
    id: carId,
    kind: 2,
    authority: 'physics',
    archetype: 'sedan',
    position: { x: 0, y: 10, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    roll: 0,
    health: 100,
    maxHealth: 100,
    vehicle: null,
    downedS: 0,
    tags: new Set<string>(),
  };

  const envState: { clockMinutes: number; weather: Weather; rain: number; wetness: number } = {
    clockMinutes: 12 * 60 + 30,
    weather: 'clear',
    rain: 0,
    wetness: 0,
  };

  const hudState: { screen: 'title' | 'playing' | 'paused' | 'map' | 'phone' | 'credits' | 'result' } = {
    screen: 'playing',
  };

  let groundSurface = 'sidewalk';
  let groundPlaceId: string | null = null;
  let groundY = 10;
  const placesMap = new Map<string, PlaceDefinition>();

  const s = {
    world: {
      points: [],
      ground: () => ({ y: groundY, normal: { x: 0, y: 1, z: 0 }, surface: groundSurface, placeId: groundPlaceId }),
    },
    places: {
      get: (id: string) => placesMap.get(id) ?? null,
    },
    environment: {
      get clockMinutes() { return envState.clockMinutes; },
      get weather() { return envState.weather; },
      get rain() { return envState.rain; },
      get wetness() { return envState.wetness; },
      get night() { return envState.clockMinutes >= 18 * 60 || envState.clockMinutes < 6 * 60 ? 1 : 0; },
    },
    entities: {
      playerId,
      get: (id: EntityId) => (id === playerId ? player : id === carId ? car : null),
    },
    hud: hudState,
    scene: {
      userData: {} as Record<string, unknown>,
    },
    camera: {
      position: { x: 0, y: 11.6, z: 0 },
    },
  } as unknown as Services;

  return {
    s,
    carId,
    setEnv(patch: Partial<{ clockMinutes: number; weather: Weather; rain: number; wetness: number }>) {
      Object.assign(envState, patch);
    },
    setPlayerPos(x: number, y: number, z: number, surface = 'sidewalk', placeId: string | null = null) {
      player.position.x = x;
      player.position.y = y;
      player.position.z = z;
      s.camera.position.x = x;
      s.camera.position.y = y + 1.6;
      s.camera.position.z = z;
      groundY = y;
      groundSurface = surface;
      groundPlaceId = placeId;
    },
    setInVehicle(inCar: boolean) {
      player.vehicle = inCar ? carId : null;
    },
    setScreen(screen: typeof hudState.screen) {
      hudState.screen = screen;
    },
    registerPlace(place: PlaceDefinition) {
      placesMap.set(place.id, place);
    },
  };
}

// ============================================================================
// 1. Safe AudioParam & Timing Defense
// ============================================================================

test('01. safe_audio helpers reject NaN/Infinity/-Infinity and negative timestamps', () => {
  const { ctx, assertAllParamsValid } = createStrictAudioGraph();
  const g = ctx.createGain();
  const osc = ctx.createOscillator();
  const src = ctx.createBufferSource();

  assert.equal(safeFinite(NaN, 1), 1);
  assert.equal(safeClamp(-Infinity, 0, 1, 0.5), 0.5);
  assert.equal(safeGain(-10, 0.2), 0);
  assert.equal(safeFreq(NaN, 880), 880);
  assert.equal(safeQ(Infinity, 1.2), 1.2);
  assert.equal(safeTime(-99, 0), 0);
  assert.equal(safeTimeConstant(-1, 0.05), 0.001);

  for (const bad of [NaN, Infinity, -Infinity, -5, undefined as unknown as number]) {
    assert.ok(Number.isFinite(setParamValue(g.gain, bad, 0.3, 0, 1)));
    assert.ok(Number.isFinite(setValueAtTime(g.gain, bad, bad, 0.2, 0, 1)));
    assert.ok(Number.isFinite(setTargetAtTime(g.gain, bad, bad, bad, 0.1, 0, 1)));
  }

  const startT = safeStartOsc(osc, -10);
  const stopT = safeStopOsc(osc, -5, startT);
  assert.ok(startT >= 0 && stopT >= startT);

  const bStart = safeStartBuffer(src, NaN, -2, -3);
  const bStop = safeStopBuffer(src, Infinity, bStart);
  assert.ok(bStart >= 0 && bStop >= bStart);

  assertAllParamsValid();
});

// ============================================================================
// 2. Headless Node Environment (No AudioContext)
// ============================================================================

test('02. GameModule runs cleanly in headless Node without AudioContext (0 errors)', async () => {
  const fake = createFakeServices();
  const mod = createCampusAmbienceModule(fake.s);
  assert.equal(mod.name, MODULE_NAME);
  assert.equal(mod.name, 'campus_ambience');

  await mod.init();
  const stats = fake.s.scene.userData.campusAmbienceStats as CampusAmbienceStats;
  assert.equal(stats.state, 'headless');

  // Walk near Main Hall at top of hour, subway exit, and busking spot without AudioContext
  fake.setPlayerPos(-145, 10, -130);
  fake.setEnv({ clockMinutes: 13 * 60 });
  assert.doesNotThrow(() => mod.frame?.ui?.({ frameDt: 0.016, alpha: 0, tick: 1 }));
  assert.equal(stats.clockChimeCount, 1);

  fake.setPlayerPos(DEFAULT_SUBWAY_EXITS[0].x, 10, DEFAULT_SUBWAY_EXITS[0].z);
  assert.doesNotThrow(() => mod.frame?.ui?.({ frameDt: 0.016, alpha: 0, tick: 2 }));
  assert.equal(stats.subwayChimeCount, 1);

  fake.setPlayerPos(-160, 10, 148);
  fake.setEnv({ clockMinutes: 21 * 60, weather: 'clear', rain: 0 });
  assert.doesNotThrow(() => mod.frame?.ui?.({ frameDt: 0.016, alpha: 0, tick: 3 }));
  assert.equal(stats.buskingActive, true);

  assert.doesNotThrow(() => mod.reset?.(1));
  assert.doesNotThrow(() => mod.dispose());
  assert.equal(stats.state, 'disposed');
});

// ============================================================================
// 3-6. KU Main Hall & Central Plaza Hourly Clock Tower Chime
// ============================================================================

test('03. HourlyChimeTracker triggers cleanly when clockMinutes crosses :00 including midnight wrap', () => {
  const tracker = new HourlyChimeTracker();
  assert.equal(tracker.update(11 * 60 + 59.5), null);
  assert.equal(tracker.update(12 * 60 + 0.05), 12);
  assert.equal(tracker.update(12 * 60 + 15), null);

  // Midnight wrap 23:59.7 -> 00:00.2
  assert.equal(tracker.update(23 * 60 + 59.7), null);
  assert.equal(tracker.update(0.2), 0);
  assert.equal(tracker.update(0.4), null);
});

test('04. HourlyChimeTracker prevents duplicate triggers within same hour and micro-jitter around :00', () => {
  const tracker = new HourlyChimeTracker();
  // Exact :00 triggers once
  assert.equal(tracker.update(15 * 60), 15);
  assert.equal(tracker.update(15 * 60), null);
  assert.equal(tracker.update(15 * 60 + 0.02), null);
  // Micro backward jitter then re-crossing 15:00 must NOT double-trigger
  assert.equal(tracker.update(14 * 60 + 59.98), null);
  assert.equal(tracker.update(15 * 60 + 0.01), null);
  assert.equal(tracker.update(15 * 60 + 0.06), null);
  // Big non-hour jump (e.g. photo mode 15:10 -> 20:30) does NOT falsely chime
  assert.equal(tracker.update(15 * 60 + 10), null);
  assert.equal(tracker.update(20 * 60 + 30), null);
  // NaN / Infinity safely ignored without corrupting tracker
  assert.equal(tracker.update(NaN), null);
  assert.equal(tracker.update(Infinity), null);
  // Next real crossing 20:59.8 -> 21:00.1 triggers cleanly
  assert.equal(tracker.update(20 * 60 + 59.8), null);
  assert.equal(tracker.update(21 * 60 + 0.1), 21);
});

test('05. Clock tower audibility uses Main Hall (-145, -130) & Central Plaza (-30, -36) with monotonic distance attenuation', () => {
  assert.deepEqual(
    CLOCK_TOWER_ANCHORS.map((a) => [a.x, a.z]),
    [[-145, -130], [-30, -36]],
  );

  const atMainHall = computeClockTowerAudibility(-145, -130);
  const atCentralPlaza = computeClockTowerAudibility(-30, -36);
  const midCampus = computeClockTowerAudibility(-30 + 80, -36);
  const edgeCampus = computeClockTowerAudibility(-30 + 200, -36);
  const farAway = computeClockTowerAudibility(-30 + CLOCK_CHIME_MAX_DISTANCE_M + 10, -36);

  assert.equal(atMainHall, 1);
  assert.equal(atCentralPlaza, 1);
  assert.ok(midCampus > 0.3 && midCampus < 1);
  assert.ok(edgeCampus > 0 && edgeCampus < midCampus);
  assert.equal(farAway, 0);
  assert.equal(computeClockTowerAudibility(NaN, -36), 0);
});

test('06. Westminster clock chime synthesizes 4~8 FM + harmonic bell notes with strictly finite >= 0 params', async () => {
  assert.ok(WESTMINSTER_CHIME_HZ.length >= 4 && WESTMINSTER_CHIME_HZ.length <= 8);

  const { ctx, nodes, assertAllParamsValid } = createStrictAudioGraph();
  const fake = createFakeServices();
  const mod = createCampusAmbienceModule(fake.s, { createContext: () => ctx, startImmediately: true });
  await mod.init();

  fake.setPlayerPos(-145, 10, -130);
  fake.setEnv({ clockMinutes: 11 * 60 + 59.8 });
  mod.frame?.ui?.({ frameDt: 0.016, alpha: 0, tick: 1 });
  const stats = fake.s.scene.userData.campusAmbienceStats as CampusAmbienceStats;
  assert.equal(stats.clockChimeCount, 0);

  const oscBefore = nodes.filter((n) => n.kind === 'Oscillator').length;
  fake.setEnv({ clockMinutes: 12 * 60 + 0.05 });
  ctx.currentTime += 0.016;
  mod.frame?.ui?.({ frameDt: 0.016, alpha: 0, tick: 2 });

  const newOscs = nodes.slice().filter((n) => n.kind === 'Oscillator');
  assert.equal(stats.clockChimeCount, 1);
  assert.equal(stats.lastChimeHour, 12);
  // 8 notes * (carrier + FM modulator + octave harmonic) = 24 oscillators
  assert.equal(newOscs.length - oscBefore, WESTMINSTER_CHIME_HZ.length * 3);

  // Confirm FM modulation wiring: at least one GainNode connects directly to an Oscillator frequency AudioParam
  const fmModGains = nodes.filter(
    (n) => n.kind === 'Gain' && n.outs.some((o) => 'name' in o && o.name === 'Osc.frequency'),
  );
  assert.equal(fmModGains.length, WESTMINSTER_CHIME_HZ.length);

  // Subsequent frame in same hour does NOT re-trigger
  fake.setEnv({ clockMinutes: 12 * 60 + 0.08 });
  ctx.currentTime += 0.016;
  mod.frame?.ui?.({ frameDt: 0.016, alpha: 0, tick: 3 });
  assert.equal(stats.clockChimeCount, 1);

  assertAllParamsValid();
  mod.dispose();
});

// ============================================================================
// 7-9. Line 6 Anam & Korea Univ. Station Exits (18m proximity + 25s cooldown)
// ============================================================================

test('07. Line 6 subway exit catalog includes Anam Exits 1-4 and Korea Univ Exits 1-6 and merges world.points', () => {
  const anamExits = DEFAULT_SUBWAY_EXITS.filter((e) => e.station === 'anam');
  const kuExits = DEFAULT_SUBWAY_EXITS.filter((e) => e.station === 'korea_univ');
  assert.deepEqual(anamExits.map((e) => e.exitNumber).sort(), [1, 2, 3, 4]);
  assert.deepEqual(kuExits.map((e) => e.exitNumber).sort(), [1, 2, 3, 4, 5, 6]);
  assert.equal(SUBWAY_EXIT_RADIUS_M, 18);
  assert.equal(SUBWAY_CHIME_COOLDOWN_S, 25);

  const merged = buildCampusAmbienceAnchors({
    points: [
      { kind: 'subway_entrance', name: null, ref: '2', position: { x: -395, y: 0, z: 205 } },
      { kind: 'subway_entrance', name: null, ref: '5', position: { x: 198, y: 0, z: -121 } },
      { kind: 'subway_entrance', name: null, ref: null, position: { x: -544, y: 0, z: 143 } }, // ignored (no ref)
    ],
  });
  const anam2 = merged.subwayExits.find((e) => e.id === 'anam_2')!;
  const ku5 = merged.subwayExits.find((e) => e.id === 'korea_univ_5')!;
  assert.equal(anam2.x, -395);
  assert.equal(anam2.z, 205);
  assert.equal(ku5.x, 198);
  assert.equal(ku5.z, -121);
});

test('08. Subway exit chime triggers 3-note marimba + door reverb within 18m and stays silent outside 18m', async () => {
  assert.equal(SUBWAY_CHIME_NOTES_HZ.anam.length, 3);
  assert.equal(SUBWAY_CHIME_NOTES_HZ.korea_univ.length, 3);

  const exit1 = DEFAULT_SUBWAY_EXITS.find((e) => e.id === 'korea_univ_1')!;
  assert.equal(findNearestSubwayExit(exit1.x + 18.5, exit1.z), null);
  const inside = findNearestSubwayExit(exit1.x + 17.5, exit1.z);
  assert.ok(inside && inside.exit.id === 'korea_univ_1');

  const { ctx, nodes, assertAllParamsValid } = createStrictAudioGraph();
  const fake = createFakeServices();
  const mod = createCampusAmbienceModule(fake.s, { createContext: () => ctx, startImmediately: true });
  await mod.init();
  const stats = fake.s.scene.userData.campusAmbienceStats as CampusAmbienceStats;

  // Outside 18m (20m away) -> no chime
  fake.setPlayerPos(exit1.x + 20, 10, exit1.z);
  mod.frame?.ui?.({ frameDt: 0.05, alpha: 0, tick: 1 });
  assert.equal(stats.subwayChimeCount, 0);
  assert.equal(stats.nearestSubwayExit, null);

  // Step within 18m (10m away) -> triggers 3-note marimba chime + echo taps + door air hush
  const beforeNodes = nodes.length;
  fake.setPlayerPos(exit1.x + 10, 10, exit1.z);
  ctx.currentTime += 0.05;
  mod.frame?.ui?.({ frameDt: 0.05, alpha: 0, tick: 2 });
  assert.equal(stats.subwayChimeCount, 1);
  assert.equal(stats.nearestSubwayExit, 'korea_univ_1');

  const created = nodes.slice(beforeNodes);
  const oscs = created.filter((n) => n.kind === 'Oscillator');
  const bufSrcs = created.filter((n) => n.kind === 'BufferSource');
  assert.ok(oscs.length >= 12, `Expected 3 marimba notes + mallet overtones + 2 echo taps, got ${oscs.length}`);
  assert.equal(bufSrcs.length, 1, 'Expected subtle pneumatic door closing air-hush BufferSource');

  assertAllParamsValid();
  mod.dispose();
});

test('09. Subway exit chime enforces 25-second cooldown before re-triggering', async () => {
  // Pure scheduler check
  const sched = new SubwayChimeScheduler();
  const anam1 = findNearestSubwayExit(DEFAULT_SUBWAY_EXITS[0].x, DEFAULT_SUBWAY_EXITS[0].z)!;
  assert.ok(sched.update(anam1, 0.1, true) !== null);
  assert.equal(sched.cooldownS, 25);
  assert.equal(sched.update(anam1, 10, true), null);
  assert.equal(sched.update(anam1, 10, true), null);
  assert.equal(sched.update(anam1, 4.9, true), null);
  assert.ok(sched.update(anam1, 0.2, true) !== null);

  // Module integration check
  const { ctx, assertAllParamsValid } = createStrictAudioGraph();
  const fake = createFakeServices();
  const mod = createCampusAmbienceModule(fake.s, { createContext: () => ctx, startImmediately: true });
  await mod.init();
  const stats = fake.s.scene.userData.campusAmbienceStats as CampusAmbienceStats;

  fake.setPlayerPos(DEFAULT_SUBWAY_EXITS[0].x, 10, DEFAULT_SUBWAY_EXITS[0].z);
  mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 1 });
  assert.equal(stats.subwayChimeCount, 1);

  // Advance 24 seconds (240 frames * 0.1s) -> must NOT re-trigger
  for (let i = 0; i < 240; i++) {
    ctx.currentTime += 0.1;
    mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 2 + i });
  }
  assert.equal(stats.subwayChimeCount, 1);

  // Advance 1.2 more seconds (past 25s cooldown) -> triggers 2nd chime
  for (let i = 0; i < 12; i++) {
    ctx.currentTime += 0.1;
    mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 300 + i });
  }
  assert.equal(stats.subwayChimeCount, 2);

  assertAllParamsValid();
  mod.dispose();
});

// ============================================================================
// 10-12. Night Busking Acoustic Guitar Arpeggio (Time, Location, Weather)
// ============================================================================

test('10. Night busking time window is strictly 18:30..23:30', () => {
  assert.equal(BUSKING_START_MINUTES, 18 * 60 + 30);
  assert.equal(BUSKING_END_MINUTES, 23 * 60 + 30);

  assert.equal(isBuskingTime(12 * 60), false);
  assert.equal(isBuskingTime(18 * 60 + 29), false);
  assert.equal(isBuskingTime(18 * 60 + 30), true);
  assert.equal(isBuskingTime(21 * 60), true);
  assert.equal(isBuskingTime(23 * 60 + 30), true);
  assert.equal(isBuskingTime(23 * 60 + 31), false);
  assert.equal(isBuskingTime(0), false);
  assert.equal(isBuskingTime(2 * 60), false);
  assert.equal(isBuskingTime(NaN), false);
});

test('11. Night busking plays acoustic guitar arpeggios within 38m of Democracy Plaza (-160, 148) & Chamsari-gil (-410, 425)', async () => {
  assert.equal(BUSKING_RADIUS_M, 38);
  assert.deepEqual(
    BUSKING_SPOTS.map((b) => [b.id, b.x, b.z]),
    [
      ['democracy_plaza', -160, 148],
      ['chamsari', -410, 425],
    ],
  );
  assert.equal(findNearestBuskingSpot(-160 + 39, 148), null);
  assert.ok(findNearestBuskingSpot(-160 + 37, 148)?.spot.id === 'democracy_plaza');
  assert.ok(findNearestBuskingSpot(-410, 425 - 20)?.spot.id === 'chamsari');

  const { ctx, nodes, assertAllParamsValid } = createStrictAudioGraph();
  const fake = createFakeServices();
  const mod = createCampusAmbienceModule(fake.s, {
    createContext: () => ctx,
    startImmediately: true,
    readRadio: () => ({ station: 1, onPhone: false }), // on foot: radio is not playing
  });
  await mod.init();
  const stats = fake.s.scene.userData.campusAmbienceStats as CampusAmbienceStats;

  // Outside 38m of Democracy Plaza at 21:00 -> inactive
  fake.setEnv({ clockMinutes: 21 * 60, weather: 'clear', rain: 0 });
  fake.setPlayerPos(-160 + 45, 10, 148);
  for (let i = 0; i < 10; i++) {
    ctx.currentTime += 0.1;
    mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: i });
  }
  assert.equal(stats.buskingActive, false);
  assert.equal(stats.buskingNoteCount, 0);

  // Inside 38m of Democracy Plaza at 21:00 -> plays triangle+lowpass guitar arpeggio notes
  fake.setPlayerPos(-160 + 10, 10, 148);
  for (let i = 0; i < 15; i++) {
    ctx.currentTime += 0.1;
    mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 20 + i });
  }
  assert.equal(stats.buskingActive, true);
  assert.equal(stats.buskingSpot, 'democracy_plaza');
  assert.ok(stats.buskingNoteCount >= 3, `Expected multiple arpeggio notes, got ${stats.buskingNoteCount}`);
  assert.ok(stats.buskingGain > 0.5);

  // Confirm damped triangle oscillator + lowpass filter sweep were created
  const triOsc = nodes.find((n) => n.kind === 'Oscillator' && n.type === 'triangle');
  const pluckLp = nodes.find(
    (n) => n.kind === 'BiquadFilter' && n.type === 'lowpass' && n.frequency!.calls.some((c) => c.op === 'expRamp'),
  );
  assert.ok(triOsc, 'Expected acoustic guitar triangle oscillator');
  assert.ok(pluckLp, 'Expected acoustic guitar lowpass pluck filter decay');

  // Move to Chamsari-gil (-410, 425) -> switches spot and continues playing
  const notesBeforeChamsari = stats.buskingNoteCount;
  fake.setPlayerPos(-410, 10, 425);
  for (let i = 0; i < 10; i++) {
    ctx.currentTime += 0.1;
    mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 50 + i });
  }
  assert.equal(stats.buskingSpot, 'chamsari');
  assert.ok(stats.buskingNoteCount > notesBeforeChamsari);

  // Daytime at Chamsari-gil (14:00) -> stops playing & fades to 0
  const notesBeforeDay = stats.buskingNoteCount;
  fake.setEnv({ clockMinutes: 14 * 60 });
  for (let i = 0; i < 10; i++) {
    ctx.currentTime += 0.1;
    mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 80 + i });
  }
  assert.equal(stats.buskingActive, false);
  assert.equal(stats.buskingGain, 0);
  assert.equal(stats.buskingNoteCount, notesBeforeDay);

  assertAllParamsValid();
  mod.dispose();
});

test('12. Rain (weather === "rain") immediately suppresses and ducks night busking to 0', async () => {
  const { ctx, assertAllParamsValid } = createStrictAudioGraph();
  const fake = createFakeServices();
  const mod = createCampusAmbienceModule(fake.s, {
    createContext: () => ctx,
    startImmediately: true,
    readRadio: () => ({ station: 0, onPhone: false }),
  });
  await mod.init();
  const stats = fake.s.scene.userData.campusAmbienceStats as CampusAmbienceStats;

  fake.setPlayerPos(-160, 10, 148);
  fake.setEnv({ clockMinutes: 20 * 60, weather: 'clear', rain: 0 });
  mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 1 });
  assert.equal(stats.buskingActive, true);
  assert.ok(stats.buskingGain > 0.9);

  // Weather turns to rain -> immediately ducked to 0 and no new notes scheduled
  const notesBeforeRain = stats.buskingNoteCount;
  fake.setEnv({ weather: 'rain', rain: 0.8 });
  for (let i = 0; i < 10; i++) {
    ctx.currentTime += 0.1;
    mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 2 + i });
  }
  assert.equal(stats.buskingActive, false);
  assert.equal(stats.buskingGain, 0);
  assert.equal(stats.duckingReason, 'rain');
  assert.equal(stats.buskingNoteCount, notesBeforeRain);

  // Weather clears -> busking resumes
  fake.setEnv({ weather: 'clear', rain: 0 });
  ctx.currentTime += 0.1;
  mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 20 });
  assert.equal(stats.buskingActive, true);
  assert.ok(stats.buskingGain > 0.9);
  assert.ok(stats.buskingNoteCount > notesBeforeRain);

  assertAllParamsValid();
  mod.dispose();
});

// ============================================================================
// 13-14. Auto-Ducking (Car/Phone Radio, Pause, Indoor Entry)
// ============================================================================

test('13. Car radio (radioState.now.station !== 0) & phone radio immediately duck busking and attenuate ambience', async () => {
  // Save & restore global radioState cleanly
  const prevRadio = { ...radioState.now };
  try {
    const { ctx, assertAllParamsValid } = createStrictAudioGraph();
    const fake = createFakeServices();
    const mod = createCampusAmbienceModule(fake.s, { createContext: () => ctx, startImmediately: true });
    await mod.init();
    const stats = fake.s.scene.userData.campusAmbienceStats as CampusAmbienceStats;

    fake.setPlayerPos(-410, 10, 425);
    fake.setEnv({ clockMinutes: 21 * 60, weather: 'clear', rain: 0 });

    // On foot with default station 1 (onPhone: false) -> radio is NOT playing, busking plays!
    radioState.set({ station: 1, onPhone: false });
    fake.setInVehicle(false);
    mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 1 });
    assert.equal(stats.buskingActive, true);
    assert.equal(stats.duckingReason, 'none');
    assert.equal(stats.ambienceDuckGain, 1);

    // Enter vehicle with car radio ON (station 1) -> immediately ducks busking to 0 & ambience to 0.25
    const notesBeforeCar = stats.buskingNoteCount;
    fake.setInVehicle(true);
    ctx.currentTime += 0.1;
    mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 2 });
    assert.equal(stats.buskingActive, false);
    assert.equal(stats.buskingGain, 0);
    assert.equal(stats.duckingReason, 'radio');
    assert.ok(stats.ambienceDuckGain <= 0.3);
    assert.equal(stats.buskingNoteCount, notesBeforeCar);

    // Turn car radio OFF (station 0) while still in vehicle -> busking & ambience restore smoothly
    radioState.set({ station: 0, onPhone: false });
    ctx.currentTime += 0.1;
    mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 3 });
    assert.equal(stats.buskingActive, true);
    assert.equal(stats.duckingReason, 'none');
    assert.equal(stats.ambienceDuckGain, 1);

    // Step out of vehicle and turn phone radio ON (station 2, onPhone: true) -> ducks again
    fake.setInVehicle(false);
    radioState.set({ station: 2, onPhone: true });
    ctx.currentTime += 0.1;
    mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 4 });
    assert.equal(stats.buskingActive, false);
    assert.equal(stats.buskingGain, 0);
    assert.equal(stats.duckingReason, 'radio');

    assertAllParamsValid();
    mod.dispose();
  } finally {
    radioState.set(prevRadio);
  }
});

test('14. Pause and indoor entry smoothly attenuate/mute campus ambience and restore when resuming outdoors', async () => {
  const { ctx, nodes, assertAllParamsValid } = createStrictAudioGraph();
  const fake = createFakeServices();
  const mod = createCampusAmbienceModule(fake.s, {
    createContext: () => ctx,
    startImmediately: true,
    readRadio: () => ({ station: 0, onPhone: false }),
  });
  await mod.init();
  const stats = fake.s.scene.userData.campusAmbienceStats as CampusAmbienceStats;

  fake.setPlayerPos(-160, 10, 148, 'sidewalk');
  fake.setEnv({ clockMinutes: 21 * 60, weather: 'clear', rain: 0 });
  mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 1 });
  assert.equal(stats.buskingActive, true);
  assert.equal(stats.ambienceDuckGain, 1);

  // Pause game -> immediate mute
  fake.setScreen('paused');
  ctx.currentTime += 0.1;
  mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 2 });
  assert.equal(stats.duckingReason, 'paused');
  assert.equal(stats.ambienceDuckGain, 0);
  assert.equal(stats.buskingActive, false);
  assert.equal(stats.buskingGain, 0);

  // Resume outdoors -> restores cleanly
  fake.setScreen('playing');
  ctx.currentTime += 0.1;
  mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 3 });
  assert.equal(stats.duckingReason, 'none');
  assert.equal(stats.ambienceDuckGain, 1);
  assert.equal(stats.buskingActive, true);

  // Enter indoor space (ground surface 'indoor') -> muffles lowpass & strongly attenuates ambience, mutes busking
  fake.setPlayerPos(-160, 10, 148, 'indoor');
  ctx.currentTime += 0.1;
  mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 4 });
  assert.equal(stats.duckingReason, 'indoor');
  assert.equal(stats.buskingActive, false);
  assert.equal(stats.buskingGain, 0);
  assert.ok(stats.ambienceDuckGain <= 0.15, `Expected indoor ambience attenuation <= 0.15, got ${stats.ambienceDuckGain}`);

  const muffleFilter = nodes.find(
    (n) => n.kind === 'BiquadFilter' && n.type === 'lowpass' && n.frequency!.lastTarget <= 600,
  );
  assert.ok(muffleFilter, 'Expected lowpass filter to muffle indoors');

  // Also test Rooms-based enclosed room detection
  const roomPlace: PlaceDefinition = {
    id: 'test_hall',
    label: 'Test Hall',
    buildingIds: [],
    center: { x: -160, y: 10, z: 150 },
    preloadRadius: 60,
    activeRadius: 40,
    floors: [
      {
        id: 'test_hall.lobby',
        y: 10,
        ceilingY: 14,
        surface: 'indoor',
        ring: [[-170, 140], [-150, 140], [-150, 160], [-170, 160]],
      },
    ],
    anchors: [],
    load: async () => {},
    unload: () => {},
  };
  fake.registerPlace(roomPlace);
  fake.setPlayerPos(-160, 10, 148, 'stone', 'test_hall');
  ctx.currentTime += 0.15;
  mod.frame?.ui?.({ frameDt: 0.15, alpha: 0, tick: 5 });
  assert.equal(stats.duckingReason, 'indoor');

  assertAllParamsValid();
  mod.dispose();
});

// ============================================================================
// 15. NaN / Infinity Fuzzing
// ============================================================================

test('15. NaN/Infinity fuzzing across zones, synth engine, and module produces 0 exceptions and finite >= 0 AudioParams', async () => {
  const { ctx, assertAllParamsValid } = createStrictAudioGraph();
  const engine = new CampusAmbienceEngine(ctx, 123);

  assert.doesNotThrow(() => {
    engine.setVolumes(NaN, -Infinity);
    engine.applyDucking(
      computeDuckingState({
        weather: undefined,
        rain: NaN,
        radioStation: Infinity,
        radioOnPhone: false,
        inVehicle: false,
        paused: false,
        indoorShut: -Infinity,
      }),
    );
    engine.playClockChime(NaN, Infinity);
    engine.playSubwayChime('anam', NaN, -Infinity);
    engine.updateBusking(true, NaN, -5, 'democracy_plaza');
    engine.updateBusking(true, Infinity, Infinity, 'chamsari');
  });
  engine.dispose();

  const fake = createFakeServices();
  const { ctx: ctx2, assertAllParamsValid: assertModParams } = createStrictAudioGraph();
  const mod = createCampusAmbienceModule(fake.s, {
    createContext: () => ctx2,
    startImmediately: true,
    readRadio: () => ({ station: NaN, onPhone: false }),
  });
  await mod.init();

  fake.setPlayerPos(NaN, Infinity, -Infinity);
  fake.setEnv({ clockMinutes: NaN, rain: Infinity, wetness: -Infinity });
  assert.doesNotThrow(() => {
    mod.frame?.ui?.({ frameDt: NaN, alpha: NaN, tick: 1 });
    mod.frame?.ui?.({ frameDt: -1, alpha: 0, tick: 2 });
    mod.frame?.ui?.({ frameDt: Infinity, alpha: 0, tick: 3 });
  });

  assertAllParamsValid();
  assertModParams();
  mod.dispose();
});

// ============================================================================
// 16. reset() Behavior
// ============================================================================

test('16. reset() cleanly resets hourly chime tracker, subway cooldown, and busking sequencer', async () => {
  const { ctx, assertAllParamsValid } = createStrictAudioGraph();
  const fake = createFakeServices();
  const mod = createCampusAmbienceModule(fake.s, {
    createContext: () => ctx,
    startImmediately: true,
    readRadio: () => ({ station: 0, onPhone: false }),
  });
  await mod.init();
  const stats = fake.s.scene.userData.campusAmbienceStats as CampusAmbienceStats;

  // Trigger hourly chime and subway chime
  fake.setPlayerPos(-145, 10, -130);
  fake.setEnv({ clockMinutes: 15 * 60 });
  mod.frame?.ui?.({ frameDt: 0.05, alpha: 0, tick: 1 });
  assert.equal(stats.clockChimeCount, 1);

  fake.setPlayerPos(DEFAULT_SUBWAY_EXITS[0].x, 10, DEFAULT_SUBWAY_EXITS[0].z);
  mod.frame?.ui?.({ frameDt: 0.05, alpha: 0, tick: 2 });
  assert.equal(stats.subwayChimeCount, 1);
  assert.ok(stats.subwayCooldownS > 20);

  // Reset should clear cooldown and chime history so both can trigger fresh
  mod.reset?.(42);
  assert.equal(stats.subwayCooldownS, 0);
  assert.equal(stats.lastChimeHour, null);

  fake.setPlayerPos(-145, 10, -130);
  fake.setEnv({ clockMinutes: 15 * 60 });
  ctx.currentTime += 0.1;
  mod.frame?.ui?.({ frameDt: 0.05, alpha: 0, tick: 3 });
  assert.equal(stats.clockChimeCount, 2);

  fake.setPlayerPos(DEFAULT_SUBWAY_EXITS[0].x, 10, DEFAULT_SUBWAY_EXITS[0].z);
  ctx.currentTime += 0.1;
  mod.frame?.ui?.({ frameDt: 0.05, alpha: 0, tick: 4 });
  assert.equal(stats.subwayChimeCount, 2);

  assertAllParamsValid();
  mod.dispose();
});

// ============================================================================
// 17. dispose() Cleanup & Idempotency
// ============================================================================

test('17. dispose() stops active voices, disconnects all nodes, closes AudioContext, and is safely idempotent', async () => {
  const { ctx, nodes, assertAllParamsValid } = createStrictAudioGraph();
  const fake = createFakeServices();
  const mod = createCampusAmbienceModule(fake.s, {
    createContext: () => ctx,
    startImmediately: true,
    readRadio: () => ({ station: 0, onPhone: false }),
  });
  await mod.init();
  const stats = fake.s.scene.userData.campusAmbienceStats as CampusAmbienceStats;

  // Trigger all three sound generators so active voices exist
  fake.setPlayerPos(-145, 10, -130);
  fake.setEnv({ clockMinutes: 20 * 60, weather: 'clear', rain: 0 });
  mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 1 });

  fake.setPlayerPos(DEFAULT_SUBWAY_EXITS[0].x, 10, DEFAULT_SUBWAY_EXITS[0].z);
  ctx.currentTime += 0.1;
  mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 2 });

  fake.setPlayerPos(-160, 10, 148);
  ctx.currentTime += 0.1;
  mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 3 });

  assert.ok(nodes.length > 20, 'Expected active audio graph nodes before dispose');

  mod.dispose();
  assert.equal(stats.state, 'disposed');
  assert.equal(ctx.closed, true);

  for (const n of nodes) {
    assert.equal(n.disconnected, true, `Node ${n.kind} must be disconnected after dispose()`);
    if (n.kind === 'Oscillator' || n.kind === 'BufferSource') {
      assert.equal(n.stopped, true, `Source ${n.kind} must be stopped after dispose()`);
    }
  }

  // Idempotent second dispose + post-dispose frame calls must be no-ops
  assert.doesNotThrow(() => {
    mod.dispose();
    mod.frame?.ui?.({ frameDt: 0.1, alpha: 0, tick: 4 });
  });

  assertAllParamsValid();
});

// ============================================================================
// 18. Wiring Patch Integrity (--check)
// ============================================================================

test('18. patches/w7_campus_ambience_wiring.patch applies cleanly to src/app/modules.ts after audioPolish', () => {
  const modulesPath = `${ROOT_DIR}src/app/modules.ts`;
  const patchPath = `${ROOT_DIR}patches/w7_campus_ambience_wiring.patch`;
  const modulesText = readFileSync(modulesPath, 'utf8');
  const alreadyWired = modulesText.includes("from '../audio/campus_ambience/module.ts'");

  if (alreadyWired) {
    assert.ok(
      modulesText.includes('audioPolish, campusAmbience'),
      'When already wired, src/app/modules.ts must place campusAmbience immediately after audioPolish',
    );
    if (existsSync(patchPath)) {
      execFileSync('git', ['apply', '--check', '-R', patchPath], { cwd: ROOT_DIR, stdio: 'pipe' });
    }
  } else {
    assert.ok(existsSync(patchPath), 'patches/w7_campus_ambience_wiring.patch must exist');
    const patchText = readFileSync(patchPath, 'utf8');
    assert.ok(
      patchText.includes("+import { createModule as campusAmbience } from '../audio/campus_ambience/module.ts';"),
      'Wiring patch must import campusAmbience from ../audio/campus_ambience/module.ts',
    );
    assert.ok(
      patchText.includes('audio, audioPolish, campusAmbience];'),
      'Wiring patch must place campusAmbience immediately after audioPolish in MODULES',
    );
    execFileSync('git', ['apply', '--check', patchPath], { cwd: ROOT_DIR, stdio: 'pipe' });
  }
});

/** Regression tests for Lane W4-MSN1: opening sequence, common helpers, and enhanced core activities. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { EntityId, EntityState } from '../../src/contracts/entity.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { GroundHit, RoadHit, WorldQuery } from '../../src/contracts/world.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { emptyStage } from '../../src/gameplay/kit.ts';
import type { Kit, Run } from '../../src/gameplay/kit.ts';
import { contentSpecs } from '../../src/gameplay/module.ts';
import {
  FLYOVER_MID_PLACE_RADIUS,
  FLYOVER_NEAR_PLACE_RADIUS,
  prewarmFlyoverDestination,
} from '../../src/gameplay/opening.ts';
import {
  ComboTracker,
  detectCoverBonus,
  formatSplitDelta,
  MilestoneAnnouncer,
  SplitTracker,
  summarizeNearMisses,
} from '../../src/gameplay/activities/common.ts';
import { race, RACE_SPLITS } from '../../src/gameplay/activities/race.ts';
import { delivery, temperatureBand } from '../../src/gameplay/activities/delivery.ts';
import { chase } from '../../src/gameplay/activities/chase.ts';
import { tiger } from '../../src/gameplay/activities/tiger.ts';
import { Warning } from '../../src/gameplay/warning.ts';
import { content, rawContent } from './support.ts';

const allContent = content();

interface MockRunOpts {
  id: string;
  pos?: { x: number; y: number; z: number };
  speed?: number;
  surface?: GroundHit['surface'];
  placeId?: string | null;
  roadWidth?: number;
  nearBuildings?: number;
  pursuitState?: 'none' | 'suspicious' | 'chasing' | 'searching';
  pursuers?: number;
  away?: number;
  vehicle?: EntityId | null;
  cameraYaw?: number;
}

/** Lightweight deterministic mock Run for unit-testing activity mechanics directly without booting full Rapier. */
function mockRun(o: MockRunOpts) {
  const def = allContent.activities.find((a) => a.id === o.id)!;
  const pos = { x: o.pos?.x ?? def.at[0], y: o.pos?.y ?? 0, z: o.pos?.z ?? def.at[1] };
  let speed = o.speed ?? 0;
  let surface: GroundHit['surface'] = o.surface ?? 'sidewalk';
  let placeId: string | null = o.placeId ?? null;
  let roadWidth = o.roadWidth ?? 12;
  let nearBuildings = o.nearBuildings ?? 0;
  let pursuitState: 'none' | 'suspicious' | 'chasing' | 'searching' = o.pursuitState ?? 'none';
  let pursuers = o.pursuers ?? 0;
  let away = o.away ?? 0;
  let vehicle: EntityId | null = o.vehicle ?? null;
  let cameraYaw = o.cameraYaw ?? 0;
  let grounded = true;
  const pressedKeys = new Set<string>();
  const heldKeys = new Map<string, number>();

  const toasts: { title: string; body: string; tone: string }[] = [];
  const says: { speaker: string | null; text: string }[] = [];
  const quips: { speaker: string | null; text: string }[] = [];
  const boosts: { s: number; speed: number }[] = [];
  const events: { kind: string; payload: unknown }[] = [];
  const entities = new Map<EntityId, EntityState>();
  const actors = new Map<EntityId, { id: EntityId; owner: string; pos: { x: number; y: number; z: number }; tags: Set<string>; brain: unknown; face: number | null; gaze: boolean }>();
  let nextId = 10;
  const warning = new Warning();
  const meId = 1 as EntityId;

  const meState = (): EntityState => ({
    id: meId,
    kind: EntityKind.Player,
    authority: 'physics',
    archetype: 'player',
    position: { ...pos },
    yaw: 0,
    pitch: 0,
    roll: 0,
    velocity: { x: 0, y: 0, z: -speed },
    health: 100,
    maxHealth: 100,
    vehicle,
    downedS: 0,
    tags: new Set(),
  });
  entities.set(meId, meState());

  const spawnEntity = (kind: EntityKind, spec: { archetype: string; position: { x: number; y: number; z: number }; yaw?: number; tags?: Set<string> }): EntityId => {
    const id = nextId++ as EntityId;
    entities.set(id, {
      id,
      kind,
      authority: 'script',
      archetype: spec.archetype,
      position: { ...spec.position },
      yaw: spec.yaw ?? 0,
      pitch: 0,
      roll: 0,
      velocity: { x: 0, y: 0, z: 0 },
      health: 100,
      maxHealth: 100,
      vehicle: null,
      downedS: 0,
      tags: new Set(spec.tags ?? []),
    });
    return id;
  };

  let mountId: EntityId | null = null;
  const feel = {
    ahead: 0,
    side: 0,
    misses: [] as { id: EntityId; gap: number; kind: EntityKind }[],
    bumps: [] as { id: EntityId; speed: number }[],
  };

  const kit = {
    s: {
      environment: { timeScale: 1, rain: 0, weather: 'clear', night: 0, wetness: 0, setClock() {}, setWeather() {} },
      camera: {
        get position() { return { x: pos.x, y: pos.y + 1.6, z: pos.z }; },
        get rotation() { return { y: cameraYaw }; },
      },
      input: {
        value: (k: string) => heldKeys.get(k) ?? 0,
        pressed: (k: string) => pressedKeys.has(k),
      },
      events: {
        emit: (kind: string, payload: unknown) => { events.push({ kind, payload }); },
      },
      sim: {
        get pursuit() { return { state: pursuitState, pursuers, escape: 0 }; },
        startle() {},
      },
      entities: {
        playerId: meId,
        get: (id: EntityId) => (id === meId ? meState() : entities.get(id) ?? null),
        spawn: spawnEntity,
        mutate: (id: EntityId, _auth: string, fn: (e: EntityState) => void) => {
          const e = entities.get(id);
          if (e) fn(e);
        },
        despawn: (id: EntityId) => { entities.delete(id); },
      },
      physics: {
        sphereCast: () => 99,
        impulse() {},
      },
      world: {
        route: (a: { x: number; z: number }, b: { x: number; z: number }) => [
          { x: a.x, y: 0, z: a.z },
          { x: (a.x + b.x) / 2, y: 0, z: (a.z + b.z) / 2 },
          { x: b.x, y: 0, z: b.z },
        ],
        ground: (_x: number, _z: number): GroundHit => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface, placeId }),
        nearestRoad: (): RoadHit => ({
          roadId: 'r1' as RoadHit['roadId'],
          kind: 'residential',
          name: '참살이길',
          segment: 0,
          t: 0,
          point: { ...pos },
          tangent: { x: 1, y: 0, z: 0 },
          distance: 1.5,
          width: roadWidth,
          oneway: false,
        }),
        buildingAt: () => null,
        buildingsIn: (_x: number, _z: number, _r: number, out: unknown[]) => {
          out.length = nearBuildings;
          return nearBuildings;
        },
      },
      places: { all: () => [] },
    },
    content: allContent,
    g: { money: 3000, credits: 0, collectibles: new Set<string>(), progress: {} as Record<string, number>, missions: {} },
    voice: {
      toast: (title: string, body: string, tone = 'info') => { toasts.push({ title, body, tone }); },
      say: (lines: readonly [string | null, string][]) => { for (const [speaker, text] of lines) says.push({ speaker, text }); },
      quip: (speaker: string | null, text: string) => { quips.push({ speaker, text }); },
    },
    cast: {
      student: (i: number) => `student${i}`,
      add: (owner: string, archetype: string, x: number, z: number, opts?: { tags?: string[]; brain?: unknown }) => {
        const id = spawnEntity(EntityKind.Ped, { archetype, position: { x, y: 0, z }, tags: new Set(opts?.tags ?? []) });
        const a = { id, owner, pos: { x, y: 0, z }, tags: new Set(opts?.tags ?? []), brain: opts?.brain ?? null, face: null, gaze: false };
        actors.set(id, a);
        return a;
      },
      state: (a: { id: EntityId }) => entities.get(a.id)!,
      jump: (a: { id: EntityId }, x: number, z: number) => {
        const e = entities.get(a.id);
        if (e) { e.position.x = x; e.position.z = z; }
      },
      adopt() {},
      hit() {},
      drop(a: { id: EntityId }) { entities.delete(a.id); actors.delete(a.id); },
    },
    body: {
      me: meState,
      speed: () => speed,
      boost: (s: number, spd: number) => { boosts.push({ s, speed: spd }); },
      stumble() {},
      spawnVehicle: (archetype: string, x: number, z: number) => spawnEntity(EntityKind.Vehicle, { archetype, position: { x, y: 0, z } }),
      sit: (id: EntityId) => { vehicle = id; },
      ride: (id: EntityId) => { mountId = id; vehicle = id; },
      dismount: () => { const prev = mountId; mountId = null; vehicle = null; return prev; },
      get mount() { return mountId === null ? null : { id: mountId, profile: 'tiger' }; },
      character: () => ({ grounded }),
    },
    feel,
    warning,
    rng: () => 0.5,
    has: () => false,
    credit() {},
    crime: (kind: string, pts: number) => { warning.add(kind, pts, 0); },
    hurt() {},
    quiet: () => false,
    sighted: () => { warning.seenAgain(); },
    awayFromSighting: () => away,
  } as unknown as Kit;

  const run: Run = {
    kit,
    def,
    stage: emptyStage(),
    owner: `run:${o.id}`,
    t: 0,
    extraS: 0,
    retry: false,
    story: false,
    vehicles: [],
    memory: {},
  };

  return {
    run,
    toasts,
    says,
    quips,
    boosts,
    events,
    feel,
    warning,
    actors,
    entities,
    setPos(x: number, z: number, y = 0) { pos.x = x; pos.y = y; pos.z = z; },
    setSpeed(v: number) { speed = v; },
    setSurface(s: GroundHit['surface'], pId: string | null = null) { surface = s; placeId = pId; },
    setRoad(w: number, bldgs = 0) { roadWidth = w; nearBuildings = bldgs; },
    setPursuit(st: 'none' | 'suspicious' | 'chasing' | 'searching', n = 1, dist = away) { pursuitState = st; pursuers = n; away = dist; },
    setVehicle(v: EntityId | null) { vehicle = v; },
    setCameraYaw(y: number) { cameraYaw = y; },
    setGrounded(g: boolean) { grounded = g; },
    setHeld(k: string, val: number) { if (val > 0) heldKeys.set(k, val); else heldKeys.delete(k); },
    clearInput() { pressedKeys.clear(); heldKeys.clear(); },
  };
}

// --- 1..5: common.ts helpers ---

test('common: SplitTracker and formatSplitDelta compare against gold pace accurately', () => {
  assert.equal(formatSplitDelta(-2.4), '-2.4초 (골드 앞서감)');
  assert.equal(formatSplitDelta(1.8), '+1.8초 (골드 추격)');
  assert.equal(formatSplitDelta(0.01), '±0.0초 (골드 페이스)');

  const tracker = new SplitTracker(RACE_SPLITS, 80);
  assert.equal(tracker.check(0.15, 10), null);
  const s1 = tracker.check(0.31, 21.5);
  assert.ok(s1 && s1.label === RACE_SPLITS[0].label && s1.ahead && Math.abs(s1.deltaS - (21.5 - 24)) < 1e-9);
  assert.equal(tracker.check(0.45, 35), null);
  const s2 = tracker.check(0.65, 53.0);
  assert.ok(s2 && !s2.ahead && Math.abs(s2.deltaS - (53.0 - 49.6)) < 1e-9);
  const s3 = tracker.check(0.9, 68.8);
  assert.ok(s3 && s3.index === 2 && tracker.count === 3);
  assert.equal(tracker.check(1.0, 75), null);
});

test('common: ComboTracker increments, emits milestones, caps multiplier, decays and resets', () => {
  const c = new ComboTracker(5, [2, 4], 3);
  const h1 = c.hit();
  assert.deepEqual(h1, { count: 1, best: 1, isMilestone: false, multiplier: 1 });
  const h2 = c.hit();
  assert.deepEqual(h2, { count: 2, best: 2, isMilestone: true, multiplier: 2 });
  c.hit();
  const h4 = c.hit();
  assert.deepEqual(h4, { count: 4, best: 4, isMilestone: true, multiplier: 3 });
  assert.equal(c.tick(3), false);
  assert.equal(c.tick(2.5), true);
  assert.equal(c.count, 0);
  assert.equal(c.best, 4);
  c.hit();
  c.reset();
  assert.equal(c.count, 0);
});

test('common: MilestoneAnnouncer fires each key once and supports reset', () => {
  const m = new MilestoneAnnouncer();
  let calls = 0;
  assert.equal(m.once('a', () => { calls++; }), true);
  assert.equal(m.once('a', () => { calls++; }), false);
  assert.equal(calls, 1);
  m.reset('a');
  assert.equal(m.once('a', () => { calls++; }), true);
  assert.equal(calls, 2);
});

test('common: summarizeNearMisses distinguishes tight passes, vehicles and peds', () => {
  const sum = summarizeNearMisses([
    { id: 1 as EntityId, gap: 0.22, kind: EntityKind.Ped },
    { id: 2 as EntityId, gap: 0.55, kind: EntityKind.Vehicle },
    { id: 3 as EntityId, gap: 0.9, kind: EntityKind.Vehicle },
  ], 0.6);
  assert.equal(sum.total, 3);
  assert.equal(sum.tight, 2);
  assert.equal(sum.peds, 1);
  assert.equal(sum.vehicles, 2);
  assert.equal(sum.minGap, 0.22);
});

test('common: detectCoverBonus rewards indoor floors and narrow alleys', () => {
  const makeWorld = (surface: GroundHit['surface'], placeId: string | null, roadWidth: number, buildings: number): Pick<WorldQuery, 'ground' | 'nearestRoad' | 'buildingsIn'> => ({
    ground: () => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface, placeId }),
    nearestRoad: () => ({ roadId: 'r' as RoadHit['roadId'], kind: 'footway', name: null, segment: 0, t: 0, point: { x: 0, y: 0, z: 0 }, tangent: { x: 1, y: 0, z: 0 }, distance: 2, width: roadWidth, oneway: false }),
    buildingsIn: (_x, _z, _r, out) => { out.length = buildings; return buildings; },
  });
  const indoor = detectCoverBonus(makeWorld('indoor', 'lg_posco', 12, 0), { x: 0, y: 0, z: 0 });
  assert.equal(indoor.kind, 'indoor');
  assert.ok(indoor.rateMultiplier > 1.3);

  const alley = detectCoverBonus(makeWorld('asphalt', null, 5.2, 2), { x: 0, y: 0, z: 0 });
  assert.equal(alley.kind, 'alley');
  assert.ok(alley.rateMultiplier > 1.1);

  const open = detectCoverBonus(makeWorld('asphalt', null, 14, 0), { x: 0, y: 0, z: 0 });
  assert.equal(open.active, false);
  assert.equal(open.rateMultiplier, 1);
});

// --- 6..9: race.ts enhancements ---

test('race: split checkpoints fire toasts with gold pace delta along route', () => {
  const m = mockRun({ id: 'race' });
  const act = race.create(m.run);
  const to = m.run.def.params.to as [number, number];
  const from = m.run.def.at;
  const lerp = (u: number): [number, number] => [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u];

  m.run.t = 20;
  m.setPos(...lerp(0.35));
  act.tick(0.1);
  assert.ok(m.toasts.some((t) => t.title.includes('LG-POSCO') && t.body.includes('골드')), JSON.stringify(m.toasts));

  m.run.t = 55;
  m.setPos(...lerp(0.68));
  act.tick(0.1);
  assert.ok(m.toasts.some((t) => t.title.includes('정경대')), JSON.stringify(m.toasts));

  m.run.t = 70;
  m.setPos(...lerp(0.9));
  act.tick(0.1);
  assert.ok(m.toasts.some((t) => t.title.includes('우당교양관')), JSON.stringify(m.toasts));
});

test('race: 2-combo and 4-combo near misses grant bursts and classmate cheering; bump resets combo', () => {
  const m = mockRun({ id: 'race' });
  const act = race.create(m.run);
  const ped = m.run.kit.cast.add('run:race', 'studentA', 120, -160);

  for (let i = 1; i <= 4; i++) {
    m.feel.misses = [{ id: ped.id, gap: 0.25, kind: EntityKind.Ped }];
    act.resolve!(0.016);
    m.feel.misses = [];
  }
  assert.ok(m.toasts.some((t) => t.title.includes('2연속')), '2-combo toast');
  assert.ok(m.toasts.some((t) => t.title.includes('4연속')), '4-combo toast');
  assert.ok(m.quips.some((q) => q.speaker === '동기'), 'classmate cheering quip');
  assert.ok(m.boosts.length >= 2, 'combo bursts granted');

  // Bump resets combo gauge label back to plain 지각 본능.
  m.feel.bumps = [{ id: ped.id, speed: 5 }];
  act.resolve!(0.016);
  m.feel.bumps = [];
  act.tick(0.1);
  assert.equal(m.run.stage.gauge?.label, '지각 본능');
});

test('race: 30s remaining triggers urgent professor roll-call line and bad toast once', () => {
  const m = mockRun({ id: 'race' });
  const act = race.create(m.run);
  m.run.t = m.run.def.limitS - 29;
  act.tick(0.1);
  act.tick(0.1);
  const urgentToasts = m.toasts.filter((t) => t.title.includes('30초 전'));
  assert.equal(urgentToasts.length, 1);
  assert.equal(urgentToasts[0].tone, 'bad');
  assert.ok(m.says.some((s) => s.speaker === '교수님' && s.text.includes('30초')));
});

test('race: shortcut detection on stairs/grass grants boost, reaction, and completion bonus', () => {
  const m = mockRun({ id: 'race' });
  const act = race.create(m.run);
  const to = m.run.def.params.to as [number, number];
  const from = m.run.def.at;
  const lerp = (u: number): [number, number] => [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u];

  m.setPos(...lerp(0.15));
  m.setSpeed(6);
  m.setSurface('stairs');
  act.tick(0.1);
  assert.ok(m.toasts.some((t) => t.title.includes('계단 지름길')), JSON.stringify(m.toasts));
  assert.ok(m.boosts.length >= 1);

  m.setPos(to[0], to[1]);
  const out = act.tick(0.1);
  assert.ok(out && out.ok);
  assert.ok((out.notes ?? []).some((n) => n.includes('지름길 돌파')));
});

// --- 10..11: delivery.ts enhancements ---

test('delivery: temperatureBand covers all 4 zones and runtime emits band feedback', () => {
  assert.equal(temperatureBand(95).band, 'steaming');
  assert.equal(temperatureBand(70).band, 'warm');
  assert.equal(temperatureBand(40).band, 'lukewarm');
  assert.equal(temperatureBand(20).band, 'critical');

  const m = mockRun({ id: 'delivery', speed: 8 });
  const act = delivery.create(m.run);
  m.run.t = 5;
  act.tick(0.1);
  assert.ok(m.toasts.some((t) => t.title.includes('90℃↑')), 'steaming toast');

  // Cool past 50°C and then past 25°C.
  act.tick(130); // cool 0.42 * 130 = ~54.6°C -> ~45°C
  assert.ok(m.toasts.some((t) => t.title.includes('50℃↓')), 'lukewarm toast');
  act.tick(60); // -> ~20°C
  assert.ok(m.toasts.some((t) => t.title.includes('25℃↓') && t.tone === 'bad'), 'critical toast');
  assert.ok(m.says.some((s) => s.speaker === '손님' && s.text.includes('얼음물')), 'urgent customer line');
});

test('delivery: near-miss combo escalates tips and twist gives extra time, warm bonus, and strictly 2 objectives', () => {
  const m = mockRun({ id: 'delivery', speed: 10 });
  const act = delivery.create(m.run);
  const scooterId = m.run.vehicles[0];
  m.setVehicle(scooterId);

  const objectives = new Set<string>();
  act.tick(0.1);
  objectives.add(m.run.stage.objective!);

  // Trigger 4 consecutive near misses on scooter.
  for (let i = 0; i < 4; i++) {
    m.feel.misses = [{ id: (200 + i) as EntityId, gap: 0.4, kind: EntityKind.Vehicle }];
    act.resolve!(0.016);
    m.feel.misses = [];
  }
  assert.ok(m.toasts.some((t) => t.title.includes('2연속')), '2x near-miss toast');
  assert.ok(m.toasts.some((t) => t.title.includes('4연속')), '4x near-miss toast');

  // Approach original destination to trigger address twist.
  const origTo = m.run.def.params.to as [number, number];
  act.tick(50); // cool a bit first so +6°C warm bonus is observable
  const heatBefore = m.run.stage.gauge!.value * 100;
  m.setPos(origTo[0], origTo[1] + 20);
  act.tick(0.1);
  objectives.add(m.run.stage.objective!);
  assert.equal(objectives.size, 2, 'stage.objective must change strictly once for twist compatibility');
  assert.equal(m.run.extraS, (m.run.def.params.twistS as number) + 5, 'twist adds base + 5s extra time');
  assert.ok(m.says.some((s) => s.speaker === '사장님' && s.text.includes('핫팩')), 'boss emergency call');
  assert.ok(m.toasts.some((t) => t.title.includes('긴급 주소 변경')), 'twist toast');

  // Check warm bonus took effect on next tick.
  act.tick(0.01);
  const heatAfter = m.run.stage.gauge!.value * 100;
  assert.ok(heatAfter > heatBefore + 4, `expected warm bonus (+6C): ${heatBefore} -> ${heatAfter}`);
});

// --- 12: chase.ts enhancements ---

test('chase: indoor/alley cover accelerates escape and chase stages emit radio & corner-escape bonuses', () => {
  const m = mockRun({ id: 'chase', speed: 6 });
  const act = chase.create(m.run);

  // Stage 1: spotted & surround radio.
  m.setPursuit('chasing', 2, 10);
  act.tick(0.1);
  assert.ok(m.quips.some((q) => q.speaker === '조교 무전'), 'spotted radio');
  assert.ok(m.toasts.some((t) => t.title.includes('포위')), 'surround alert');

  // Corner break transition chasing -> searching at speed > 4 awards corner escape bonus & boost.
  m.setPursuit('searching', 1, 80);
  m.setSurface('indoor', 'lg_posco');
  act.tick(0.5);
  assert.ok(m.toasts.some((t) => t.title.includes('코너 이탈')), 'corner escape toast');
  assert.ok(m.toasts.some((t) => t.title.includes('실내 은신')), 'indoor cover toast');
  assert.ok(m.boosts.length >= 1, 'corner escape boost');

  // Advance hiding under indoor cover until escape >= 0.68 -> almost-clear radio, then clear -> ok with bonus.
  for (let i = 0; i < 40 && m.warning.level > 0; i++) {
    act.tick(0.5);
    if (m.warning.level > 0) m.warning.tick(0.5, { pursuit: 'none', simEscape: 0, distance: 100, frozen: false });
  }
  assert.ok(m.toasts.some((t) => t.title.includes('따돌림 직전')), 'almost-escaped toast');
  const out = act.tick(0.1);
  assert.ok(out && out.ok && (out.bonus ?? 0) >= 500, JSON.stringify(out));
  assert.ok((out.notes ?? []).some((n) => n.includes('은신 보너스')));
});

// --- 13: tiger.ts enhancements ---

test('tiger: bush tension, 3 communion milestones, gauge invariants, and ride gold-pace feedback', () => {
  const m = mockRun({ id: 'tiger' });
  const act = tiger.create(m.run);
  const cat = [...m.actors.values()][0];
  const catPos = m.entities.get(cat.id)!.position;

  // Track phase: preserve exact '땅의 진동' gauge label and trigger rustle & growl cues.
  m.setPos(catPos.x + 12, catPos.z);
  act.tick(0.1);
  assert.equal(m.run.stage.gauge?.label, '땅의 진동');
  assert.ok(m.quips.some((q) => q.text.includes('풀숲')), 'bush rustle cue');

  m.setPos(catPos.x + 7.5, catPos.z);
  act.tick(0.1);
  assert.ok(m.toasts.some((t) => t.title.includes('덤불 근접')), 'close bush toast');

  // Enter stare phase (distance < 5.5).
  m.setPos(catPos.x + 3.5, catPos.z);
  act.tick(0.1);
  assert.equal(m.run.stage.objective, '눈을 피하지 말고 3초 버티기');

  // Point camera directly at the tiger (look = (-sin(y), -cos(y)) -> need (-1, 0) => y = +PI/2).
  m.setCameraYaw(Math.PI / 2);
  m.setSpeed(0);
  for (let i = 0; i < 35; i++) {
    // Keep player 3.5m east of tiger in case sway shifts tiger slightly.
    const tp = m.entities.get(cat.id)!.position;
    m.setPos(tp.x + 3.5, tp.z);
    act.tick(0.1);
    if (m.run.stage.actions.length > 0) break;
  }
  assert.ok(m.toasts.some((t) => t.title.includes('교감 1단계')), 'eye-contact milestone');
  assert.ok(m.toasts.some((t) => t.title.includes('교감 2단계')), 'calm-down milestone');
  assert.ok(m.toasts.some((t) => t.title.includes('탑승 허가')), 'mount-ready milestone');
  assert.ok(m.run.stage.actions[0]?.text()?.includes('올라타기'), 'mount action text invariant');

  // Mount & ride: verify leap toast and halfway gold-pace toast.
  m.run.stage.actions[0].act();
  assert.ok(m.toasts.some((t) => t.title.includes('탑승 성공')));

  // Simulate leap (airborne > 0.75s) and sustained gallop to halfway.
  m.setSpeed(9.5);
  m.setGrounded(false);
  act.tick(0.85);
  assert.ok(m.toasts.some((t) => t.title.includes('대도약')), 'leap toast');
  m.setGrounded(true);
  act.tick(31);
  assert.ok(m.toasts.some((t) => t.title.includes('골드 페이스')), 'halfway gold-pace toast');
});

// --- 14: opening.ts prewarmFlyoverDestination preservation ---

test('opening: prewarmFlyoverDestination and flyover radius constants are preserved', () => {
  assert.equal(FLYOVER_NEAR_PLACE_RADIUS, 95);
  assert.equal(FLYOVER_MID_PLACE_RADIUS, 190);

  const loadedExteriors: string[] = [];
  const loadedAssets: string[] = [];
  const fakeServices = {
    scene: { userData: {} as Record<string, unknown> },
    places: {
      all: () => [
        { id: 'lg_posco', center: { x: 110, y: 0, z: -150 }, preloadRadius: 80, load: (k: string) => { loadedExteriors.push(`lg_posco:${k}`); return Promise.resolve(); } },
        { id: 'central_plaza', center: { x: -10, y: 0, z: -150 }, preloadRadius: 80, load: (k: string) => { loadedExteriors.push(`central_plaza:${k}`); return Promise.resolve(); } },
        { id: 'far_away', center: { x: -900, y: 0, z: 900 }, preloadRadius: 60, load: () => Promise.resolve() },
      ],
    },
    assets: {
      all: () => [
        { id: 'landmarks/lg_posco/lod0.glb', type: 'glb' },
        { id: 'landmarks/lg_posco/interior.glb', type: 'glb' },
        { id: 'landmarks/central_plaza/lod0.glb', type: 'glb' },
        { id: 'landmarks/central_plaza/lod1.glb', type: 'glb' },
      ],
      load: (id: string) => { loadedAssets.push(id); return Promise.resolve(); },
    },
  } as unknown as Services;

  const summary = prewarmFlyoverDestination(fakeServices, [126, -165]);
  assert.deepEqual(summary.cityNext, { x: 126, z: -165 });
  assert.deepEqual(fakeServices.scene.userData.cityNext, { x: 126, z: -165 });
  assert.deepEqual(summary.places, ['lg_posco', 'central_plaza']);
  assert.ok(summary.assets.includes('landmarks/lg_posco/interior.glb'));
  assert.ok(summary.assets.includes('landmarks/central_plaza/lod1.glb'));
  assert.ok(!summary.assets.includes('landmarks/central_plaza/lod0.glb'), 'mid-radius skips lod0');
  assert.equal(loadedExteriors.length, 2);
  assert.equal(loadedAssets.length, summary.assets.length);
});

// --- 15: opening.json structure & invariants ---

test('opening.json preserves all 10 steps, exact coordinates, and valid Korean copy', () => {
  const op = allContent.opening;
  assert.equal(op.id, 'opening');
  assert.equal(op.steps.length, 10);
  assert.deepEqual(op.steps.map((s) => s.type), ['flyover', 'activity', 'say', 'goto', 'activity', 'activity', 'goto', 'activity', 'shadow', 'say']);
  const flyover = op.steps[0];
  assert.equal(flyover.type, 'flyover');
  if (flyover.type === 'flyover') {
    assert.deepEqual(flyover.spawn, [126, -165]);
    assert.equal(flyover.path.length, 7);
    assert.equal(flyover.look.length, 6);
  }
  const activityIds = op.steps.filter((s): s is Extract<typeof s, { type: 'activity' }> => s.type === 'activity').map((s) => s.id);
  assert.deepEqual(activityIds, ['race', 'delivery', 'chase', 'tiger']);
  assert.ok(op.end.length >= 1 && op.end[0][1].length > 0);
});

// --- 16: all 20 core activities in activities.json schema & quality verification ---

test('activities.json has all 20 core activities passing checkContent with retry tips on fail lines', () => {
  const validated = checkContent(rawContent(), contentSpecs);
  assert.equal(validated.activities.length, 20);
  const expectedIds = [
    'race', 'delivery', 'chase', 'tiger', 'shop',
    'ambulance', 'resurfacer', 'library', 'kettle', 'quiet',
    'clock', 'pool', 'shuttle', 'train', 'team',
    'hockey', 'chair', 'cheer', 'eagle', 'graduation',
  ];
  assert.deepEqual(validated.activities.map((a) => a.id), expectedIds);
  const raceDef = validated.activities.find((a) => a.id === 'race')!;
  assert.ok(raceDef.offer.includes('9시'), 'race offer must include 9시 for play-race scenario');
  for (const a of validated.activities) {
    assert.ok(a.lines.start.length >= 1, `${a.id}: start lines`);
    assert.ok(a.lines.success.length >= 1, `${a.id}: success lines`);
    assert.ok(a.lines.gold.length >= 1, `${a.id}: gold lines`);
    for (const [reason, msg] of Object.entries(a.lines.fail)) {
      assert.ok(msg.includes('팁:'), `${a.id}.fail.${reason} should include a clear retry tip`);
    }
  }
});

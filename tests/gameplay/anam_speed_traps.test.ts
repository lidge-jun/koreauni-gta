/** GameModule 'anam_speed_traps': places on the real map, passing, stars, pay, saving, the card, drawing budget, disposal and the wiring patch. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { InstancedMesh, Material, MeshStandardNodeMaterial } from 'three/webgpu';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import { createSave } from '../../src/app/save.ts';
import { onCue } from '../../src/audio/cues.ts';
import { cityData, CityIndex, DRIVE, KERB_HEIGHT } from '../../src/city/core/data.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import {
  CARD_GAP_PX, CARD_S, CARD_TOP_PX, COMPLETE_BONUS_WON, COMPLETE_KEY, COMPLETE_REASON, COMPLETE_TITLE, COOLDOWN_S, createAnamSpeedTraps, createModule, crossesGate, CULL_DISTANCE_M,
  drawLettering, FLASH_S, flashLevel, FOOT_DEPTH_M, gateEnds, gateHalfWidth, MAX_DRAW_CALLS, NEIGHBOURS, overlaps, placeCard, POLE_HEIGHT_M, POLE_REACH_M, poleYaw, RADIO_CARD_PX, RADIO_CARD_TOP_PX,
  recordKey, rewardFor, SPEED_CARD_CSS, SPEED_TRAPS, SpeedCard, STAR_REASON, starsFor, tenthsOf, TOTAL_STARS, TRAP_COUNT,
} from '../../src/gameplay/anam_speed_traps/index.ts';
import type { AnamSpeedTrapsAPI, AnamSpeedTrapsModule, Box, SpeedTrap } from '../../src/gameplay/anam_speed_traps/index.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { Game } from '../../src/gameplay/game.ts';
import { contentSpecs } from '../../src/gameplay/module.ts';
import { load } from '../../src/gameplay/save.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as createPhysics } from '../../src/physics/module.ts';
import { STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/sites.ts';
import { BOARDS } from '../../src/places/anam_signage_craft/index.ts';
import { STANDS as LIFE_STANDS } from '../../src/places/chamsari_life/sites.ts';
import { OGEORI_CHAMSARI_BOX } from '../../src/places/landmark_craft/clearance.ts';
import { STANDS as STATUES } from '../../src/places/tripo_heroes/sites.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { createWorld } from '../../src/world/world.ts';
import { file as raw, navBuffer } from '../world/load.ts';

const ROOT = new URL('../../', import.meta.url);
type P2 = readonly [number, number];
const world = createWorld(raw, navBuffer());
world.registerFloor('central_plaza', { id: 'plaza', y: 0.65, surface: 'stone', ring: raw.holes.find((h) => h.id === 'central_plaza')!.ring, ceilingY: 5000 });
const DT = 1 / 60;
const byId = (id: string): number => { const i = SPEED_TRAPS.findIndex((t) => t.id === id); assert.ok(i >= 0, id); return i; };
const road = (t: SpeedTrap) => { const r = raw.roads.find((q) => q.id === t.roadId); assert.ok(r, t.id); return r; };

function segmentDistance(x: number, z: number, [ax, az]: P2, [bx, bz]: P2): number {
  const dx = bx - ax, dz = bz - az, q = dx * dx + dz * dz, k = q > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / q)) : 0;
  return Math.hypot(x - ax - k * dx, z - az - k * dz);
}
const lineDistance = (x: number, z: number, pts: readonly P2[]): number => Math.min(...pts.slice(1).map((b, i) => segmentDistance(x, z, pts[i]!, b)));
const edgeDistance = (x: number, z: number, ring: readonly P2[]): number => lineDistance(x, z, [...ring, ring[0]!]);
function inRing(x: number, z: number, ring: readonly P2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]!, [bx, bz] = ring[j]!;
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}
const mean = (ring: readonly P2[]): P2 => [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
/** Metres to the kerb of the nearest carriageway, negative on it. */
const kerbDistance = (x: number, z: number): number => Math.min(...raw.roads.filter((r) => r.drive || DRIVE.has(r.kind)).map((r) => lineDistance(x, z, r.pts) - r.width / 2));

// ---- the catalog on the real map

test('catalog: six traps with the required names and stars', () => {
  assert.equal(TRAP_COUNT, 6);
  assert.equal(TOTAL_STARS, 18);
  assert.deepEqual(SPEED_TRAPS.map((t) => [t.name, ...t.starsKmh]), [
    ['고려대로 정문 직선', 45, 60, 75], ['안암로 중앙광장 앞', 45, 58, 72], ['안암오거리→안암역 대로', 45, 60, 75], ['인촌로 자연계 오르막', 40, 52, 65], ['종암로 법후 앞 직선', 45, 60, 75], ['개운사길 커브 탈출', 38, 50, 62],
  ]);
  assert.equal(new Set(SPEED_TRAPS.map((t) => t.id)).size, 6);
  for (const t of SPEED_TRAPS) { assert.match(t.id, /^[a-z_]+$/); assert.notEqual(recordKey(t.id), COMPLETE_KEY); }
});

test('map: every gate is centred on the centreline of a drivable road above ground and spans it with 2 m to spare', () => {
  const kinds = new Set(['primary', 'secondary', 'tertiary', 'residential']);
  for (const t of SPEED_TRAPS) {
    const r = road(t);
    assert.ok(r.drive && !r.tunnel && !r.bridge && kinds.has(r.kind), t.id + ' lies on ' + r.kind);
    assert.equal(r.width, t.roadWidth, t.id);
    assert.ok(lineDistance(...t.at, r.pts) < 0.02, t.id + ' is ' + lineDistance(...t.at, r.pts).toFixed(3) + ' m off the centreline');
    const i = r.pts.slice(1).findIndex((b, k) => segmentDistance(...t.at, r.pts[k]!, b) < 0.02), [ax, az] = r.pts[i]!, [bx, bz] = r.pts[i + 1]!, l = Math.hypot(bx - ax, bz - az);
    assert.ok(Math.abs(Math.hypot(...t.along) - 1) < 1e-3, t.id);
    assert.ok(Math.abs(((bx - ax) * t.along[0] + (bz - az) * t.along[1]) / l) > 0.9998, t.id + ' is not square to the road');
    const [a, b] = gateEnds(t);
    assert.ok(Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1]) - (r.width + 2)) < 0.01, t.id);
    const hit = world.nearestRoad(...t.at, { drivable: true, maxDistance: 5 })!;
    assert.equal(hit.roadId, t.roadId, t.id);
    // No side street ends inside a gate, so nobody crosses it while turning.
    for (const q of raw.roads) if (q.drive && q.id !== t.roadId) for (let k = 0; k <= 10; k++) assert.ok(lineDistance(a[0] + ((b[0] - a[0]) * k) / 10, a[1] + ((b[1] - a[1]) * k) / 10, q.pts) - q.width / 2 > 3, t.id + ' reaches ' + (q.name ?? q.id));
  }
});

test('map: every gate lies where its name says', () => {
  const at = (id: string): SpeedTrap => SPEED_TRAPS[byId(id)]!;
  const height = (t: SpeedTrap, d: number): number => world.terrainHeight(t.at[0] + t.along[0] * d, t.at[1] + t.along[1] * d);
  /** Biggest angle, in degrees, between the direction at the gate and the given pieces of road within some metres before it. */
  const bend = (t: SpeedTrap, metres: number, roads: readonly string[]): number => {
    let most = 0;
    for (const r of raw.roads) if (roads.includes(r.id)) for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1]!, [bx, bz] = r.pts[i]!, l = Math.hypot(bx - ax, bz - az), before = -(((ax + bx) / 2 - t.at[0]) * t.along[0] + ((az + bz) / 2 - t.at[1]) * t.along[1]);
      if (l >= 1 && before > 0 && before < metres) most = Math.max(most, (Math.acos(Math.min(1, Math.abs((bx - ax) * t.along[0] + (bz - az) * t.along[1]) / l)) * 180) / Math.PI);
    }
    return most;
  };
  const named: Record<string, string> = { goryeodaero: '고려대로', anamro_plaza: '안암로', ogeori_station: '안암로', inchonro_hill: '고려대로', jongamro_beophu: '종암로', gaeunsa_curve: '개운사길' };
  for (const t of SPEED_TRAPS) assert.equal(road(t).name, named[t.id], t.id);
  for (const id of ['goryeodaero', 'jongamro_beophu']) assert.ok(bend(at(id), 70, [at(id).roadId]) < 2.5, id + ' is straight');
  assert.ok(at('goryeodaero').along[0] > 0.99, 'towards the main gate');
  const plaza = raw.holes.find((h) => h.id === 'central_plaza')!.ring;
  assert.ok(edgeDistance(...at('anamro_plaza').at, plaza) < 90, 'in front of 중앙광장, ' + edgeDistance(...at('anamro_plaza').at, plaza).toFixed(0) + ' m');
  assert.ok(Math.hypot(at('ogeori_station').at[0] + 377, at('ogeori_station').at[1] - 576) < 90, 'right behind 안암오거리');
  const hill = at('inchonro_hill');
  assert.ok(height(hill, 0) - height(hill, -40) > 1, 'uphill');
  assert.ok(Math.hypot(hill.at[0] + 590.55, hill.at[1] - 220.71) < 30, 'at the entrance of the science campus');
  // 개운사길 swings by 30 degrees on the piece before the gate and is straight again right at it.
  assert.ok(bend(at('gaeunsa_curve'), 95, ['332080699']) > 20 && bend(at('gaeunsa_curve'), 12, [at('gaeunsa_curve').roadId]) < 2, 'at the exit of the bend');
});

test('map: no part of a pole comes nearer than 1.8 m to any carriageway, and the pole stands on pavement', () => {
  const v = new Vector3(), m = new Matrix4(), index = new CityIndex(cityData(world, []));
  const scene = new Scene(), mod = createAnamSpeedTraps({ scene, world, save: { read: () => ({ status: 'empty' }) } } as unknown as Services);
  return mod.init().then(() => {
    const visuals = mod.visuals!;
    for (const t of SPEED_TRAPS) {
      visuals.update(DT, ...t.pole);
      let slot = -1;
      for (let i = 0; i < visuals.poles.count; i++) { visuals.poles.getMatrixAt(i, m); if (Math.hypot(m.elements[12]! - t.pole[0], m.elements[14]! - t.pole[1]) < 0.01) slot = i; }
      assert.ok(slot >= 0, t.id);
      visuals.poles.getMatrixAt(slot, m);
      let nearest = Infinity;
      for (const mesh of [visuals.poles, visuals.lenses]) {
        const p = mesh.geometry.getAttribute('position');
        const seen = new Set<string>();
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i).applyMatrix4(m);
          const key = v.x.toFixed(2) + ' ' + v.z.toFixed(2);
          if (seen.has(key)) continue;
          seen.add(key);
          nearest = Math.min(nearest, lineDistance(v.x, v.z, road(t).pts) - t.roadWidth / 2);
        }
      }
      assert.ok(nearest >= 1.8, t.id + ' comes within ' + nearest.toFixed(2) + ' m');
      assert.ok(kerbDistance(...t.pole) - POLE_REACH_M >= 1.8, t.id + ': ' + kerbDistance(...t.pole).toFixed(2) + ' m from the nearest kerb');
      const g = world.ground(...t.pole)!;
      assert.equal(g.surface, 'sidewalk', t.id);
      assert.ok(g.normal.y > 0.99, t.id + ' stands on a slope');
      assert.equal(index.onSidewalk(...t.pole), t.lift > 0, t.id);
      assert.ok(t.lift === 0 || t.lift === KERB_HEIGHT, t.id);
      assert.ok(Math.abs(m.elements[13]! - g.y - t.lift) < 1e-4, t.id + ' floats');
      // Right-hand side of the watched direction, a few metres behind the gate.
      const dx = t.pole[0] - t.at[0], dz = t.pole[1] - t.at[1], past = dx * t.along[0] + dz * t.along[1];
      assert.ok(past >= 4 && past <= 13, t.id + ' stands ' + past.toFixed(1) + ' m behind the gate');
      assert.ok(dx * -t.along[1] + dz * t.along[0] > t.roadWidth / 2, t.id);
    }
    mod.dispose();
  });
});

test('map: poles are clear of buildings, terrain openings, stairs and the way from 안암오거리 to 참살이길', () => {
  const steps = raw.roads.filter((r) => r.kind === 'steps');
  assert.ok(steps.length > 10);
  const way = world.route({ x: -407.8, y: 0, z: 612 }, { x: -409, y: 0, z: 420 }, 'drive')!;
  assert.ok(way.length > 5);
  const { minX, maxX, minZ, maxZ } = OGEORI_CHAMSARI_BOX;
  for (const { id, pole: [x, z] } of SPEED_TRAPS) {
    for (const b of raw.buildings) assert.ok(!inRing(x, z, b.ring) && edgeDistance(x, z, b.ring) >= POLE_REACH_M + 0.5, id + ' touches ' + (b.name ?? b.id));
    for (const h of raw.holes) assert.ok(!inRing(x, z, h.ring) && edgeDistance(x, z, h.ring) >= 3, id + ' at ' + h.id);
    for (const r of steps) assert.ok(lineDistance(x, z, r.pts) - r.width / 2 >= 2, id + ' at stairs ' + r.id);
    assert.ok(x < minX - 5 || x > maxX + 5 || z < minZ - 5 || z > maxZ + 5, id + ' stands in the entrance of 참살이길');
    assert.ok(lineDistance(x, z, way.map((p) => [p.x, p.z] as const)) > 15, id + ' stands beside the way into 참살이길');
  }
});

test('map: poles are clear of trees, lamps, stands, interactions and all places of the game content', () => {
  const shops = new URL('assets-src/city/shops/', ROOT);
  const layout = planLayout(new CityIndex(cityData(world, existsSync(shops) ? readdirSync(shops).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(new URL(f, shops), 'utf8'))) : [])), [...LIFE_STANDS, ...STATUES].map((q) => [q.x, q.z] as const));
  const spots: { id: string; x: number; z: number }[] = [...layout.trees.map((q) => ({ id: q.name, x: q.x, z: q.z })), ...layout.props.map((q) => ({ id: q.kind, x: q.x, z: q.z }))];
  assert.ok(spots.length > 3000, spots.length + ' things');
  for (const q of [...FRONT_STANDS, ...LIFE_STANDS, ...STATUES, ...BOARDS]) spots.push({ id: String((q as { id?: string }).id ?? 'stand'), x: q.x, z: q.z });
  for (const p of allInteractionPoints()) spots.push({ id: p.id, x: p.at[0], z: p.at[1] });
  const collect = (v: unknown, id: string): void => {
    if (Array.isArray(v)) { if (v.length === 2 && v.every((n) => typeof n === 'number')) spots.push({ id, x: v[0] as number, z: v[1] as number }); else for (const q of v) collect(q, id); }
    else if (v && typeof v === 'object') for (const [k, q] of Object.entries(v)) collect(q, id + '/' + k);
  };
  for (const f of readdirSync(new URL('public/content/', ROOT), { recursive: true }).map(String).filter((q) => q.endsWith('.json'))) collect(JSON.parse(readFileSync(new URL('public/content/' + f, ROOT), 'utf8')), f);
  for (const { id, pole: [x, z] } of SPEED_TRAPS) for (const p of spots) { const d = Math.hypot(p.x - x, p.z - z); assert.ok(d >= 1.8, id + ' is ' + d.toFixed(2) + ' m from ' + p.id); }
});

const content = (() => {
  const read = (n: string): unknown => JSON.parse(readFileSync(new URL('public/content/' + n + '.json', ROOT), 'utf8'));
  return checkContent({
    activities: read('activities'), map: read('map'), opening: read('opening'),
    missions: (['story', 'side'] as const).flatMap((d) => (read(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: read(d + '/' + n) }))),
  }, contentSpecs);
})();

test('map: gates keep 60 m from the five older speed cameras and further from each other', () => {
  assert.equal(content.map.speedTraps.length, 5);
  for (const t of SPEED_TRAPS) for (const o of content.map.speedTraps) assert.ok(Math.hypot(t.at[0] - o.at[0], t.at[1] - o.at[1]) >= 60, t.id + ' and ' + o.id);
  SPEED_TRAPS.forEach((a, i) => { for (const b of SPEED_TRAPS.slice(i + 1)) assert.ok(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) > 150, a.id + ' and ' + b.id); });
});

// ---- pure rules

test('rules: a gate is crossed both ways, only within its width and only by a real step', () => {
  for (const t of SPEED_TRAPS) {
    const p = (ahead: number, across: number): P2 => [t.at[0] + t.along[0] * ahead - t.along[1] * across, t.at[1] + t.along[1] * ahead + t.along[0] * across], half = gateHalfWidth(t);
    const go = (a: P2, b: P2): boolean => crossesGate(t, ...a, ...b);
    assert.equal(half, t.roadWidth / 2 + 1);
    for (const w of [0, half - 0.05, -half + 0.05]) { assert.ok(go(p(-0.2, w), p(0.2, w)), t.id); assert.ok(go(p(0.2, w), p(-0.2, w)), t.id); }
    for (const w of [half + 0.05, -half - 0.05]) assert.ok(!go(p(-0.2, w), p(0.2, w)), t.id + ' beside the gate');
    assert.ok(!go(p(-0.4, 0), p(-0.1, 0)) && !go(p(0.1, 0), p(0.4, 0)), 'before and behind it');
    assert.ok(!go(p(-30, 0), p(30, 0)), 'a teleport');
    for (const bad of [NaN, Infinity]) assert.ok(!go([bad, 0], p(0.2, 0)) && !go(p(-0.2, 0), [0, bad]));
  }
  const flat: SpeedTrap = { ...SPEED_TRAPS[0]!, at: [0, 0], along: [1, 0] };
  assert.deepEqual([crossesGate(flat, -1, 0, 0, 0), crossesGate(flat, 0, 0, 1, 0)], [true, false], 'a stop on the line counts once');
});

test('rules: speeds are whole tenths, and stars follow the rounded record', () => {
  assert.equal(tenthsOf(12.5), 450);
  assert.equal(tenthsOf(67.34 / 3.6), 673);
  for (const bad of [NaN, Infinity, -1, 1000]) assert.equal(tenthsOf(bad), null);
  for (const t of SPEED_TRAPS) t.starsKmh.forEach((v, i) => { assert.equal(starsFor(t, v * 10 - 1), i); assert.equal(starsFor(t, v * 10), i + 1); });
  assert.deepEqual([rewardFor(0, 1), rewardFor(1, 2), rewardFor(2, 3), rewardFor(0, 3), rewardFor(1, 3), rewardFor(3, 3), rewardFor(2, 1)], [1000, 2000, 3500, 6500, 5500, 0, 0]);
});

// ---- the running game

/** Open ground far from every gate. */
const FAR: P2 = [-200, 60];
/** Everything is played through, so no mission starts by itself in the middle of a test. */
const PLAYED: SaveV1['missions'] = { opening: { state: 'done', step: 10, best: 300 }, ...Object.fromEntries([...content.activities, ...content.missions].map((m) => [m.id, { state: 'done' as const, step: 0, best: 1 }])) };
const saveWith = (progress: Record<string, number> = {}): SaveV1 => ({
  version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: 750,
  player: { position: { x: FAR[0], y: world.terrainHeight(...FAR), z: FAR[1] }, yaw: 0, health: 100, money: 3000, credits: 0, warningPoints: 0 },
  missions: structuredClone(PLAYED), collectibles: [], unlockedRespawns: [], progress,
});

interface Bench {
  s: Services; game: Game; mod: AnamSpeedTrapsModule; api: AnamSpeedTrapsAPI; storage: Map<string, string>;
  paid: { delta: number; reason: string }[]; cues: string[]; colliders: string[];
  pursuit: { state: string };
  step(ticks?: number): void;
  frame(dt?: number): void;
  /** Seats the player in a new vehicle far away. */
  seat(archetype: string, kind?: EntityKind): EntityId;
  /** Drives the seat through a gate at a steady speed. */
  pass(index: number, kmh: number, o?: { back?: boolean; across?: number; lift?: number }): void;
  /** Lets every cooldown run out. */
  rest(): void;
  stored(): SaveV1;
  end(): void;
}

/** The real Game with real saves, events and map. Physics is a stand-in unless real is set. */
async function bench(save: SaveV1 | null = saveWith(), o: { storage?: Map<string, string>; real?: boolean } = {}): Promise<Bench> {
  const storage = o.storage ?? new Map<string, string>();
  const port = createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } });
  if (save) port.write(save);
  const entities = createEntityStore(), events = createEventBus((where, e) => { throw new Error(where, { cause: e }); }), paid: Bench['paid'] = [], cues: string[] = [], colliders: string[] = [];
  events.on('money.changed', (e) => { paid.push({ delta: e.delta, reason: e.reason }); });
  const place = (id: EntityId, p: { x: number; y: number; z: number }, yaw: number): void => { entities.mutate(id, 'physics', (e) => { e.position = { ...p }; e.yaw = yaw; }); };
  const characters = new Map<number, unknown>(), vehicles = new Map<number, unknown>();
  const physics = {
    createCharacter(id: EntityId) {
      const c = { id, setInput() {}, setProfile() {}, profile: 'foot', grounded: true, surface: 'stone', velocity: { x: 0, y: 0, z: 0 }, stamina: 1, thrown: null, landingSpeed: 0, feel: {}, teleport(p: { x: number; y: number; z: number }, yaw: number) { place(id, p, yaw); } };
      characters.set(id, c);
      return c;
    },
    createVehicle: (id: EntityId) => { const c = { id, setInput() {}, teleport() {}, speed: 0, rpm: 0, wheels: [], feel: { state: 'ground', airS: 0, slide: 0, surge: 0, charge: 0 }, thrown: null }; vehicles.set(id, c); return c; },
    vehicle: (id: number) => vehicles.get(id) ?? null, character: (id: number) => characters.get(id) ?? null, remove: (id: number) => { characters.delete(id); vehicles.delete(id); },
    addStatic: (owner: string) => { colliders.push(owner); return 0; }, addDynamic: (owner: string) => { colliders.push(owner); }, addProxy() {}, removeOwner() {},
    raycast: () => null, sphereCast: (_o: unknown, _d: unknown, _r: number, max: number) => max, impulse() {},
  } as unknown as Services['physics'];
  const sky = createEnvironment().port, sim = createEmptySim(), pursuit = { state: 'none', pursuers: 0, escape: 0 };
  sky.setClock(750);
  const s = {
    world, physics, sim: new Proxy(sim, { get: (q, k) => (k === 'pursuit' ? pursuit : Reflect.get(q, k, q)) }), materials: {}, entities, events, input: createInput().port, assets: { all: () => [], has: () => false },
    environment: sky, places: null, quality: createQuality('medium'), save: port, hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(), random: createRandom(42).stream,
  } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, (w, e) => { throw new Error(w, { cause: e }); }).registry;
  const motion = o.real ? createPhysics(s) : null;
  await motion?.init();
  const me = entities.spawn(EntityKind.Player, { authority: 'physics', position: { x: FAR[0], y: world.terrainHeight(...FAR), z: FAR[1] }, yaw: 0, health: 100 });
  s.physics.createCharacter(me, { x: FAR[0], y: world.terrainHeight(...FAR), z: FAR[1] }, 0);
  const mod = createAnamSpeedTraps(s), offCue = onCue((c) => { cues.push(c); }), game = new Game(s, content);
  await mod.init();
  let tick = 0, seat: EntityId | null = null;
  s.hud.screen = 'playing';
  const b: Bench = {
    s, game, mod, api: mod.api, storage, paid, cues, colliders, pursuit,
    step(ticks = 1) {
      for (let i = 0; i < ticks; i++) { const c = { tick: ++tick, dt: DT, timeS: tick * DT }; game.script(c); motion?.tick?.physics?.(c); motion?.tick?.resolve?.(c); game.resolve(c); mod.tick!.resolve!(c); events.flush(); }
    },
    frame(dt = DT) { const c = { tick, frameDt: dt, alpha: 1 }; mod.frame!.animate!(c); mod.frame!.ui!(c); },
    seat(archetype, kind = EntityKind.Vehicle) {
      if (seat !== null) { game.body.vacate(seat); s.physics.remove(seat); entities.despawn(seat); }
      const at = { x: FAR[0], y: world.terrainHeight(...FAR) + 0.3, z: FAR[1] };
      seat = entities.spawn(kind, { authority: 'physics', archetype, position: at, tags: new Set(['own']) });
      if (kind === EntityKind.Vehicle) s.physics.createVehicle(seat, archetype, at, 0); else s.physics.createCharacter(seat, at, 0);
      game.body.sit(seat);
      return seat;
    },
    pass(index, kmh, { back = false, across = 0, lift = 0 } = {}) {
      const t = SPEED_TRAPS[index]!, way = back ? -1 : 1, v = kmh / 3.6, ground = world.ground(...t.at)!.y;
      if (seat === null) b.seat('sedan');
      for (let k = -3; k <= 3; k++) {
        const ahead = way * (k + 0.5) * v * DT;
        entities.mutate(seat!, 'physics', (e) => {
          e.position = { x: t.at[0] + t.along[0] * ahead - t.along[1] * across, y: ground + lift, z: t.at[1] + t.along[1] * ahead + t.along[0] * across };
          e.velocity = { x: t.along[0] * v * way, y: 0, z: t.along[1] * v * way };
        });
        b.step();
      }
    },
    rest() { b.step(Math.ceil(COOLDOWN_S / DT) + 1); },
    stored() { const r = port.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; },
    end() { offCue(); mod.dispose(); game.dispose(); motion?.dispose(); },
  };
  b.step();
  return b;
}
const own = (b: Bench): Bench['paid'] => b.paid.filter((p) => p.reason === STAR_REASON || p.reason === COMPLETE_REASON);
const best = (b: Bench, i: number): number => b.api.snapshot().traps[i]!.bestKmh;

test('passing: every gate measures cars both ways, over its whole width, to a tenth of a km/h', async () => {
  const b = await bench();
  for (let i = 0; i < TRAP_COUNT; i++) {
    const half = gateHalfWidth(SPEED_TRAPS[i]!);
    b.pass(i, 31.44);
    assert.equal(best(b, i), 31.4, SPEED_TRAPS[i]!.id);
    b.rest();
    b.pass(i, 33.27, { back: true, across: half - 0.1 });
    assert.equal(best(b, i), 33.3, SPEED_TRAPS[i]!.id + ' the other way');
    b.rest();
    b.pass(i, 37, { across: half + 0.1 });
    b.pass(i, 37, { lift: 9 });
    assert.equal(best(b, i), 33.3, 'beside the gate and on a bridge above it');
    assert.equal(b.game.g.progress[recordKey(SPEED_TRAPS[i]!.id)], 333);
  }
  assert.equal(own(b).length, 0, 'no star, no pay');
  b.end();
});

test('passing: ten seconds of cooldown for the same trap, none for another', async () => {
  const b = await bench();
  b.pass(0, 30);
  b.pass(0, 80);
  assert.equal(best(b, 0), 30);
  b.pass(1, 41);
  assert.equal(best(b, 1), 41);
  b.step(Math.floor((COOLDOWN_S - 1) / DT));
  b.pass(0, 80);
  assert.equal(best(b, 0), 30, 'after nine seconds');
  b.step(Math.ceil(1.1 / DT));
  b.pass(0, 50);
  assert.equal(best(b, 0), 50, 'after ten seconds');
  b.end();
});

test('passing: cars and motorcycles count, kick scooters, the tiger, chairs and feet do not', async () => {
  const b = await bench();
  for (const [type, kind] of [['kickboard', EntityKind.Vehicle], ['tiger', EntityKind.Animal], ['officeChair', EntityKind.Prop]] as const) { b.seat(type, kind); b.pass(0, 50); assert.equal(best(b, 0), 0, type); }
  ['scooter', 'sedan', 'hatchback', 'taxi', 'suv', 'van', 'bus', 'shuttle', 'ambulance'].forEach((type, i) => { b.rest(); b.seat(type); b.pass(0, 21 + i); assert.equal(best(b, 0), 21 + i, type); });
  b.rest();
  const seat = b.s.entities.get(b.s.entities.playerId)!.vehicle!;
  b.game.body.vacate(seat);
  b.pass(0, 90);
  assert.equal(best(b, 0), 29, 'a car without the player');
  b.end();
});

test('passing: not in a menu, a mission, a timed task, a pursuit, a photo or while lying down', async () => {
  const b = await bench(), { game, s } = b;
  b.seat('sedan');
  const denied = (why: string): void => { b.pass(3, 70); assert.equal(best(b, 3), 0, why); assert.equal(b.mod.card.shown, null, why); };
  for (const screen of ['paused', 'map', 'phone', 'credits', 'result'] as const) { s.hud.screen = screen; assert.equal(b.mod.blocked(), 'menu'); denied(screen); }
  s.hud.screen = 'playing';
  const hold = (o: object, key: string, value: unknown, why: string, reason: string): void => {
    const was = Object.getOwnPropertyDescriptor(o, key);
    Object.defineProperty(o, key, { get: () => value, configurable: true });
    assert.equal(b.mod.blocked(), reason, why);
    // Only the module runs: the Game itself would act on a mission that does not exist.
    const t = SPEED_TRAPS[3]!, seat = s.entities.get(s.entities.playerId)!.vehicle!;
    for (const d of [-0.2, 0.2]) { s.entities.mutate(seat, 'physics', (e) => { e.position = { x: t.at[0] + t.along[0] * d, y: world.ground(...t.at)!.y, z: t.at[1] + t.along[1] * d }; e.velocity = { x: 19, y: 0, z: 0 }; }); b.mod.tick!.resolve!({ tick: 1, dt: DT, timeS: 0 }); }
    assert.equal(best(b, 3), 0, why);
    if (was) Object.defineProperty(o, key, was); else delete (o as Record<string, unknown>)[key];
  };
  hold(game.missions, 'running', 'race', 'mission', 'mission');
  hold(game.opening, 'running', true, 'opening', 'mission');
  hold(s.hud, 'timer', { label: '남은 시간', remainingS: 9, warnBelowS: 5 }, 'timer', 'timer');
  hold(s.entities.get(s.entities.playerId)!, 'downedS', 3, 'down', 'downed');
  for (const state of ['chasing', 'searching']) { b.pursuit.state = state; assert.equal(b.mod.blocked(), 'pursuit'); denied(state); }
  b.pursuit.state = 'none';
  game.warning.points = 40;
  assert.equal(b.mod.blocked(), 'pursuit');
  game.warning.clear();
  const page = globalThis as { document?: unknown };
  page.document = { querySelector: (q: string) => (q.includes('.pa-photo-active') && q.includes('.shooting') ? {} : null) };
  try { assert.equal(b.mod.blocked(), 'photo'); denied('photo'); } finally { delete page.document; }
  assert.equal(b.mod.blocked(), null);
  b.pass(3, 70);
  assert.equal(best(b, 3), 70, 'a pass that did not count starts no cooldown');
  b.end();
});

test('passing: NaN, infinite or absurd speeds and places leave no trace', async () => {
  const b = await bench(), seat = b.seat('sedan'), t = SPEED_TRAPS[0]!, y = world.ground(...t.at)!.y;
  const put = (d: number, v: number, x = t.at[0] + t.along[0] * d): void => { b.s.entities.mutate(seat, 'physics', (e) => { e.position = { x, y, z: t.at[1] + t.along[1] * d }; e.velocity = { x: v, y: 0, z: 0 }; }); b.mod.tick!.resolve!({ tick: 1, dt: DT, timeS: 0 }); };
  for (const bad of [NaN, Infinity, 1e6]) { put(-0.2, 15); put(0.2, bad); }
  put(-0.2, 15); put(0, 15, NaN); put(0.2, 15);
  put(-40, 15); put(40, 15);
  assert.equal(best(b, 0), 0);
  assert.equal(recordKey(t.id) in b.game.g.progress, false);
  b.mod.frame!.animate!({ frameDt: NaN, alpha: 1, tick: 1 });
  b.s.camera.position.set(NaN, 0, NaN);
  b.frame();
  put(-0.2, 15); put(0.2, 15);
  assert.equal(best(b, 0), 54, 'and the next proper pass counts');
  b.end();
});

test('rewards: each star pays once, and missing stars are paid together', async () => {
  const b = await bench(), sums = (): number[] => own(b).map((p) => p.delta);
  b.pass(0, 46); assert.deepEqual(sums(), [1000]);
  b.rest(); b.pass(0, 59.9); assert.deepEqual(sums(), [1000]);
  b.rest(); b.pass(0, 61); assert.deepEqual(sums(), [1000, 2000]);
  b.rest(); b.pass(0, 50); assert.equal(best(b, 0), 61);
  b.rest(); b.pass(0, 76); assert.deepEqual(sums(), [1000, 2000, 3500]);
  b.rest(); b.pass(0, 90); assert.deepEqual(sums(), [1000, 2000, 3500], 'nothing twice');
  b.pass(1, 72); assert.deepEqual(sums(), [1000, 2000, 3500, 6500], 'three stars at once');
  b.pass(3, 41); b.rest(); b.pass(3, 65); assert.deepEqual(sums(), [1000, 2000, 3500, 6500, 1000, 5500], 'the two that were missing');
  assert.equal(b.game.g.money, 3000 + 19500);
  assert.equal(b.api.snapshot().totalStars, 9);
  b.end();
});

test('rewards: all six at three stars pay 15,000 won and the title exactly once', async () => {
  const b = await bench();
  SPEED_TRAPS.forEach((t, i) => {
    assert.equal(b.api.snapshot().complete, false);
    b.pass(i, t.starsKmh[2] + 0.4);
    assert.equal(own(b).filter((p) => p.reason === COMPLETE_REASON).length, i === 5 ? 1 : 0);
  });
  assert.equal(own(b).reduce((n, p) => n + p.delta, 0), 6 * 6500 + COMPLETE_BONUS_WON);
  assert.equal(b.game.g.progress[COMPLETE_KEY], 1);
  assert.equal(COMPLETE_TITLE, '안암의 전설 드라이버');
  b.step();
  assert.ok(b.s.hud.toasts.some((t) => t.title === COMPLETE_TITLE && t.body.includes('₩15,000')));
  assert.deepEqual([b.api.snapshot().totalStars, b.api.snapshot().complete], [18, true]);
  b.rest();
  SPEED_TRAPS.forEach((_, i) => { b.pass(i, 110); });
  assert.equal(own(b).length, 7);
  b.end();
});

test('saving: record, money and bonus are stored at once and come back without being paid again', async () => {
  const b = await bench();
  SPEED_TRAPS.forEach((t, i) => { b.pass(i, i < 5 ? t.starsKmh[2] + 3 : t.starsKmh[0]); });
  const saved = b.stored();
  for (const [i, t] of SPEED_TRAPS.entries()) { const v = saved.progress['speedtrap.' + t.id]!; assert.ok(Number.isInteger(v)); assert.equal(v, (i < 5 ? t.starsKmh[2] + 3 : t.starsKmh[0]) * 10); }
  assert.equal(saved.player.money, 3000 + 5 * 6500 + 1000);
  assert.equal(load(b.s.save).status, 'loaded');
  assert.equal(Object.keys(saved.progress).some((k) => k.startsWith('trap.')), false, 'the older cameras keep their own records');
  b.end();
  const again = await bench(null, { storage: b.storage });
  assert.equal(again.api.snapshot().totalStars, 16);
  SPEED_TRAPS.forEach((t, i) => { if (i < 5) again.pass(i, t.starsKmh[2] + 9); });
  assert.equal(own(again).length, 0);
  again.pass(5, 70);
  assert.deepEqual(own(again).map((p) => p.delta), [5500, 15000]);
  again.end();
  const third = await bench(null, { storage: b.storage });
  third.pass(5, 90);
  assert.equal(own(third).length, 0);
  assert.equal(third.game.g.money, 3000 + 6 * 6500 + 15000);
  // Behind the title the stored records are shown.
  third.s.hud.screen = 'title';
  third.mod.reset!(1);
  assert.equal(third.api.snapshot().totalStars, 18);
  third.end();
});

test('saving: an edited record is read safely', async () => {
  const b = await bench(saveWith({ 'speedtrap.goryeodaero': 9e8, 'speedtrap.anamro_plaza': 0 }));
  assert.deepEqual(b.api.snapshot().traps.slice(0, 2).map((t) => [t.bestKmh, t.stars]), [[300, 3], [0, 0]]);
  b.pass(0, 80);
  assert.equal(own(b).length, 0);
  b.end();
});

test('real driving: a car reaches three stars at every gate on the real terrain and never touches a pole', async (test) => {
  for (const [i, t] of SPEED_TRAPS.entries()) {
    const b = await bench(saveWith(), { real: true }), back = 68;
    const from = { x: t.at[0] - t.along[0] * back, y: 0, z: t.at[1] - t.along[1] * back }, to = { x: t.at[0] + t.along[0] * 16, y: 0, z: t.at[1] + t.along[1] * 16 };
    const path = [...world.route(from, { x: t.at[0], y: 0, z: t.at[1] }, 'drive')!, to], a = path[0]!, yaw = Math.atan2(-(path[2]!.x - a.x), -(path[2]!.z - a.z));
    const seat = b.seat('sedan'), c = b.s.physics.vehicle(seat)!, e = b.s.entities.get(seat)!;
    c.teleport({ x: a.x, y: world.ground(a.x, a.z)!.y + 0.3, z: a.z }, yaw);
    // Rolling at 40 km/h like the traffic, and at 30 km/h out of the bend of 개운사길.
    const roll = (t.id === 'gaeunsa_curve' ? 30 : 40) / 3.6;
    b.s.physics.impulse(seat, { x: -Math.sin(yaw) * 1500 * roll, y: 0, z: -Math.cos(yaw) * 1500 * roll });
    let k = 1, near = Infinity;
    for (let n = 0; n < 900 && b.mod.receipt === null; n++) {
      while (k < path.length - 1 && Math.hypot(path[k]!.x - e.position.x, path[k]!.z - e.position.z) < 9) k++;
      const off = Math.atan2(-(path[k]!.x - e.position.x), -(path[k]!.z - e.position.z)) - e.yaw, turn = Math.atan2(Math.sin(off), Math.cos(off));
      c.setInput({ throttle: 1, brake: 0, steer: Math.max(-1, Math.min(1, -turn * 2)), handbrake: false });
      b.step();
      near = Math.min(near, Math.hypot(e.position.x - t.pole[0], e.position.z - t.pole[1]));
    }
    const r = b.mod.receipt;
    assert.ok(r, t.id + ' was not passed, the car is at ' + e.position.x.toFixed(0) + ', ' + e.position.z.toFixed(0));
    test.diagnostic(t.id + ' ' + r.tenths / 10 + ' km/h, pole at ' + near.toFixed(1) + ' m');
    assert.equal(r.trap.id, t.id);
    assert.equal(r.stars, 3, t.id + ' at ' + r.tenths / 10 + ' km/h');
    assert.equal(r.rewardWon, 6500);
    assert.ok(Math.abs(Math.hypot(e.velocity.x, e.velocity.z) * 36 - r.tenths) <= 1, 'the speed of the dial');
    assert.ok(near > 2.5, t.id);
    assert.equal(b.api.snapshot().traps[i]!.bestKmh, r.tenths / 10);
    b.end();
  }
});

// ---- drawing

const meshes = (b: Bench): InstancedMesh[] => { const out: InstancedMesh[] = []; b.mod.visuals!.root.traverse((o) => { if ((o as InstancedMesh).isMesh) out.push(o as InstancedMesh); }); return out; };
const look = (b: Bench, x: number, z: number, dt = DT): void => { b.s.camera.position.set(x, 30, z); b.frame(dt); };

test('drawing: two instanced meshes at most, no light, no shadow, no collider, nothing loaded', async () => {
  const b = await bench();
  assert.equal(MAX_DRAW_CALLS, 2);
  b.colliders.length = 0;
  assert.equal(meshes(b).length, 2);
  b.mod.visuals!.root.traverse((o) => { assert.notEqual((o as { isLight?: boolean }).isLight, true); assert.equal(o.castShadow, false); });
  for (const m of meshes(b)) { assert.ok(m.isInstancedMesh); assert.equal(Array.isArray(m.material), false); }
  for (const t of SPEED_TRAPS) { look(b, ...t.at); assert.equal(b.mod.visuals!.stats().drawCalls, 2, t.id); }
  b.pass(0, 80);
  b.frame();
  assert.deepEqual(b.colliders, []);
  assert.ok(meshes(b).reduce((n, m) => n + m.geometry.getAttribute('position').count / 3, 0) < 1500);
  const source = readdirSync(new URL('src/gameplay/anam_speed_traps/', ROOT)).map((f) => readFileSync(new URL('src/gameplay/anam_speed_traps/' + f, ROOT), 'utf8')).join('\n');
  assert.doesNotMatch(source, /PointLight|SpotLight|addStatic|addDynamic|addProxy|\.assets\b|fetch\(|Math\.random|Date\.now|!important/);
  b.end();
});

test('drawing: poles disappear 140 m away on the ground plane, whatever the height', async () => {
  const b = await bench(), v = b.mod.visuals!, [x, z] = SPEED_TRAPS[4]!.pole;
  assert.equal(CULL_DISTANCE_M, 140);
  look(b, x + 139.9, z); assert.equal(v.stats().poles, 1);
  b.s.camera.position.set(x + 139.9, 900, z); b.frame(); assert.equal(v.stats().poles, 1);
  const version = v.poles.instanceMatrix.version;
  look(b, x + 100, z); assert.equal(v.poles.instanceMatrix.version, version, 'no upload while the same poles are in reach');
  look(b, x + 140.1, z);
  assert.deepEqual([v.stats().poles, v.stats().drawCalls, v.poles.visible, v.lenses.visible], [0, 0, false, false]);
  b.end();
});

test('drawing: the flash of the passed trap is bright at once and out after a quarter of a second', async () => {
  const b = await bench(), v = b.mod.visuals!;
  assert.equal(FLASH_S, 0.25);
  assert.deepEqual([flashLevel(0), flashLevel(0.25), flashLevel(9), flashLevel(Infinity), flashLevel(NaN)], [1, 0, 0, 0, 0]);
  assert.ok((v.lenses.material as MeshStandardNodeMaterial).emissiveNode);
  look(b, ...SPEED_TRAPS[2]!.at); assert.equal(v.stats().flash, 0);
  b.pass(2, 50);
  look(b, ...SPEED_TRAPS[2]!.at, 0.05); assert.equal(v.stats().flash, 1);
  look(b, ...SPEED_TRAPS[2]!.at, 0.15); assert.ok(v.stats().flash > 0.9);
  look(b, ...SPEED_TRAPS[2]!.at, 0.06); assert.ok(v.stats().flash > 0.3 && v.stats().flash < 0.5);
  look(b, ...SPEED_TRAPS[2]!.at); assert.equal(v.stats().flash, 0);
  b.pass(1, 50);
  look(b, ...SPEED_TRAPS[2]!.at); assert.equal(v.stats().flash, 0, 'another trap stays dark');
  assert.ok(['shutter', 'snap'].every((c) => b.cues.filter((q) => q === c).length === 2));
  b.end();
});

test('drawing: a grey pole with black and yellow hatching, a housing, red lamps and flash windows that look at the traffic', async () => {
  const b = await bench(), { poles, lenses } = b.mod.visuals!, p = poles.geometry.getAttribute('position'), c = poles.geometry.getAttribute('color');
  let reach = 0, low = Infinity, high = -Infinity, yellow = 0, black = 0;
  for (let i = 0; i < p.count; i++) {
    reach = Math.max(reach, Math.hypot(p.getX(i), p.getZ(i))); low = Math.min(low, p.getY(i)); high = Math.max(high, p.getY(i));
    if (p.getY(i) < 2.7 || p.getY(i) > 3.8) continue;
    if (c.getX(i) > 0.8 && c.getZ(i) < 0.1) yellow++;
    if (c.getX(i) < 0.02) black++;
  }
  assert.ok(reach <= POLE_REACH_M, reach.toFixed(3) + ' m'); assert.ok(low >= -FOOT_DEPTH_M - 1e-6 && high <= POLE_HEIGHT_M + 1e-6);
  assert.ok(yellow >= 24 && black >= 60, yellow + ' yellow and ' + black + ' black corners');
  for (const g of [poles.geometry, lenses.geometry]) for (const n of ['position', 'normal']) assert.ok(Array.from(g.getAttribute(n).array).every(Number.isFinite), n);
  assert.deepEqual([...new Set(Array.from(lenses.geometry.getAttribute('aFlashPart').array))].sort(), [0, 1]);
  for (const t of SPEED_TRAPS) { const yaw = poleYaw(t); assert.ok(Math.sin(yaw) * t.along[0] + Math.cos(yaw) * t.along[1] < -0.5, t.id + ' looks away'); }
  const words: string[] = []; drawLettering({ fillRect() {}, fillText: (w: string) => { words.push(w); } } as never); assert.ok(words.includes('과속단속'));
  b.end();
});

// ---- the card

const SCREENS: readonly P2[] = [[1024, 640], [1280, 720], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440]];
/** Where the interface draws its fixed parts, from src/ui/ui.css and the phone dock. */
const furniture = (w: number, h: number): Record<string, Box> => ({
  radio: { left: w / 2 - 190, right: w / 2 + 190, top: RADIO_CARD_TOP_PX, bottom: RADIO_CARD_TOP_PX + RADIO_CARD_PX },
  timer: { left: w / 2 - 120, right: w / 2 + 120, top: 16, bottom: 60 },
  todo: { left: 16, right: 16 + w * 0.26, top: 16, bottom: 110 },
  map: { left: 16, right: 236, top: h - 236, bottom: h - 16 },
  dock: { left: w - 130, right: w - 20, top: h * 0.28 - 90, bottom: h * 0.28 + 90 },
  money: { left: w - 330, right: w - 16, top: 16, bottom: 52 },
});

test('card: touches neither radio card, mini map, to-do, phone dock nor timer in any window', () => {
  for (const [w, h] of SCREENS) {
    const boxes = furniture(w, h), at = placeCard(296, 104, w, h, Object.values(boxes));
    assert.ok(at, w + ' x ' + h);
    const mine: Box = { ...at, right: at.left + 296, bottom: at.top + 104 };
    for (const [name, box] of Object.entries(boxes)) assert.equal(overlaps(mine, box), false, name + ' in ' + w + ' x ' + h);
    assert.deepEqual(at, { left: (w - 296) / 2, top: CARD_TOP_PX }, 'centred at the top');
  }
  const wall: Box = { left: 400, right: 900, top: 150, bottom: 330 }, moved = placeCard(296, 104, 1280, 720, [wall])!;
  assert.ok(moved.top >= 330 + CARD_GAP_PX || moved.left >= 900 + CARD_GAP_PX || moved.left + 296 <= 400 - CARD_GAP_PX);
  assert.equal(placeCard(296, 104, 1280, 720, [{ left: 0, right: 1280, top: 0, bottom: 720 }]), null, 'hidden without a free place');
  assert.deepEqual(placeCard(296, 104, 1280, 720, [{ left: 500, right: 500, top: 0, bottom: 900 }]), { left: 492, top: CARD_TOP_PX }, 'things without a size are not in the way');
});

test('card: the style is scoped and uses the ivory, ink and crimson of the interface', () => {
  const rules = SPEED_CARD_CSS.replace(/@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, '').replace(/@media[^{]*\{([\s\S]*?\})\s*\}/g, '$1').split('}').map((r) => r.split('{')[0]!.trim()).filter(Boolean);
  assert.ok(rules.length > 12);
  for (const r of rules) for (const one of r.split(/,(?![^(]*\))/)) assert.match(one.trim(), /^:where\(\.ast-root\)/);
  assert.doesNotMatch(SPEED_CARD_CSS, /!important/);
  for (const colour of ['#f6f1e7', '#1a1715', '#8b0029']) assert.ok(SPEED_CARD_CSS.includes(colour));
  assert.match(SPEED_CARD_CSS, /pointer-events: none/);
  for (const part of ['.afm-card.on', '.hud .dial', '.hud .todo.on', '.pa-dock.on', '.hud .time.on']) assert.ok(NEIGHBOURS.includes(part), part);
});

/** Just enough of a page for the card. */
class El {
  className = ''; textContent = ''; readonly style: Record<string, string> = {}; readonly children: El[] = []; readonly attributes: Record<string, string> = {}; parent: El | null = null; box: Box | null = null;
  readonly classList = { toggle: (n: string, on?: boolean): void => { const l = new Set(this.className.split(' ').filter(Boolean)); if (on ?? !l.has(n)) l.add(n); else l.delete(n); this.className = [...l].join(' '); }, add: (n: string): void => { this.classList.toggle(n, true); }, remove: (n: string): void => { this.classList.toggle(n, false); }, contains: (n: string): boolean => this.className.split(' ').includes(n) };
  append(...q: El[]): void { for (const e of q) { e.parent = this; this.children.push(e); } }
  remove(): void { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
  setAttribute(k: string, v: string): void { this.attributes[k] = v; }
  getBoundingClientRect(): Box & { width: number; height: number } { const left = parseFloat(this.style.left ?? '0'), top = parseFloat(this.style.top ?? '0'), b = this.box ?? { left, top, right: left + 296, bottom: top + 104 }; return { ...b, width: b.right - b.left, height: b.bottom - b.top }; }
  find(name: string): El | null { if (this.classList.contains(name)) return this; for (const c of this.children) { const q = c.find(name); if (q) return q; } return null; }
}
async function withPage(f: (page: { head: El; ui: El; neighbours: El[]; photo: boolean }) => Promise<void> | void): Promise<void> {
  const page = { head: new El(), ui: new El(), neighbours: [] as El[], photo: false }, g = globalThis as Record<string, unknown>, before = new Map(['document', 'innerWidth', 'innerHeight'].map((k) => [k, Object.getOwnPropertyDescriptor(g, k)] as const));
  // The lettering of the sign stays off: this page has no canvas.
  const document = { head: page.head, body: page.ui, createElement: () => new El(), getElementById: () => page.ui, querySelector: () => (page.photo ? {} : null), querySelectorAll: () => page.neighbours };
  for (const [k, value] of Object.entries({ document, innerWidth: 1280, innerHeight: 720 })) Object.defineProperty(g, k, { value, configurable: true, writable: true });
  try { await f(page); } finally { for (const [k, d] of before) { if (d) Object.defineProperty(g, k, d); else delete g[k]; } }
}

test('card: shows a pass for 3.8 seconds without stopping the game', async () => {
  // The Game paints its street signs on canvases while it starts, so it starts before there is a page.
  const b = await bench();
  await withPage((page) => {
    b.mod.card.mount();
    b.pass(0, 62.3);
    b.frame(0);
    const card = page.ui.find('ast-card')!;
    assert.ok(card.classList.contains('on'));
    assert.equal(b.s.hud.screen, 'playing');
    assert.deepEqual(b.mod.card.shown, { name: '고려대로 정문 직선', speed: '62.3', stars: 2, line: '최고 기록, 다음 별 75 km/h', pay: '+₩3,000' });
    assert.equal(page.ui.find('ast-speed')!.textContent, '62.3');
    assert.deepEqual(page.ui.find('ast-stars')!.children.map((q) => q.classList.contains('on')), [true, true, false]);
    assert.equal(page.ui.find('ast-stars')!.attributes['aria-label'], '별 3개 중 2개');
    assert.equal(CARD_S, 3.8);
    b.frame(3.7);
    b.frame(0);
    assert.ok(card.classList.contains('on'), 'after 3.7 s');
    b.frame(0.11);
    b.frame(0);
    assert.equal(card.classList.contains('on'), false, 'after 3.8 s');
    b.rest();
    b.pass(0, 50);
    assert.deepEqual([b.mod.card.shown!.stars, b.mod.card.shown!.line, b.mod.card.shown!.pay], [1, '최고 62.3 km/h, 다음 별 75', '']);
    b.end();
    assert.equal(page.ui.children.length + page.head.children.length, 0);
  });
});

test('card: makes room at once, waits behind menus and photos, and comes back', async () => {
  await withPage((page) => {
    const c = new SpeedCard(), radio = new El();
    c.mount();
    c.mount();
    assert.equal(page.ui.children.length, 1);
    c.show({ name: 'x', speed: '50.0', stars: 1, line: '', pay: '' });
    c.update(0.1, false);
    const card = page.ui.find('ast-card')!;
    assert.equal(card.style.top, CARD_TOP_PX + 'px');
    // A radio card of the usual size opens above it and the card does not move.
    radio.box = furniture(1280, 720).radio!;
    page.neighbours.push(radio);
    c.update(0.1, false);
    assert.equal(card.style.top, CARD_TOP_PX + 'px');
    // Something larger pushes it away in the same frame.
    radio.box = { left: 450, right: 830, top: 64, bottom: 290 };
    c.update(0.1, false);
    assert.equal(overlaps(card.getBoundingClientRect(), radio.box), false);
    const left = c.leftS;
    c.update(9, true);
    assert.equal(card.classList.contains('on'), false);
    assert.equal(c.leftS, left);
    c.update(0.1, false);
    assert.ok(card.classList.contains('on'));
    radio.box = { left: 0, right: 1280, top: 0, bottom: 720 };
    c.update(0.1, false);
    assert.equal(card.classList.contains('on'), false, 'hidden rather than on top of something');
    c.dispose();
    c.dispose();
    assert.equal(page.ui.children.length + page.head.children.length, 0);
  });
});

// ---- the module

test('window.__anamSpeedTraps: read-only records and stars, gone after dispose', async () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'window'), win: { __anamSpeedTraps?: AnamSpeedTrapsAPI } = {};
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  try {
    const b = await bench();
    b.pass(5, 51.26);
    const q = win.__anamSpeedTraps!.snapshot();
    assert.equal(q.traps.length, 6);
    assert.deepEqual(q.traps[5], { id: 'gaeunsa_curve', name: '개운사길 커브 탈출', bestKmh: 51.3, stars: 2, starsKmh: [38, 50, 62] });
    assert.deepEqual([q.totalStars, q.maxStars, q.complete], [2, 18, false]);
    (q.traps[5] as { stars: number }).stars = 3;
    (q.traps[5]!.starsKmh as [number, number, number])[0] = 1;
    assert.deepEqual([b.api.snapshot().totalStars, SPEED_TRAPS[5]!.starsKmh[0]], [2, 38], 'a copy');
    assert.throws(() => { (win.__anamSpeedTraps as { snapshot: unknown }).snapshot = null; }, TypeError);
    JSON.stringify(q);
    b.end();
    assert.equal('__anamSpeedTraps' in win, false);
  } finally {
    if (had) Object.defineProperty(globalThis, 'window', had); else delete (globalThis as { window?: unknown }).window;
  }
});

test('dispose: frees everything once, also when repeated, and the module can start again', async () => {
  const b = await bench(), v = b.mod.visuals!, freed: string[] = [];
  for (const m of meshes(b)) { m.geometry.addEventListener('dispose', () => { freed.push('geometry'); }); (m.material as Material).addEventListener('dispose', () => { freed.push('material'); }); m.addEventListener('dispose', () => { freed.push('mesh'); }); }
  b.mod.dispose();
  b.mod.dispose();
  v.dispose();
  assert.deepEqual(freed.sort(), ['geometry', 'geometry', 'material', 'material', 'mesh', 'mesh']);
  assert.equal(b.s.scene.children.includes(v.root), false);
  assert.equal(v.stats().drawCalls, 0);
  v.flash(0);
  v.update(DT, 0, 0);
  b.pass(0, 80);
  b.frame();
  assert.equal(b.game.g.progress[recordKey('goryeodaero')], undefined, 'a stopped module measures nothing');
  await b.mod.init();
  await b.mod.init();
  assert.equal(b.s.scene.children.filter((o) => o.name === 'anam_speed_traps').length, 1);
  b.pass(0, 80);
  assert.equal(best(b, 0), 80);
  b.end();
  assert.equal(createModule(b.s).name, 'anam_speed_traps');
});

test('reset: card, flash and cooldowns are forgotten, stored records are not', async () => {
  const b = await bench();
  b.pass(0, 50);
  b.mod.reset!(3);
  assert.deepEqual([b.mod.card.shown, b.mod.receipt], [null, null]);
  look(b, ...SPEED_TRAPS[0]!.at);
  assert.equal(b.mod.visuals!.stats().flash, 0);
  assert.equal(best(b, 0), 50);
  b.pass(0, 55);
  assert.equal(best(b, 0), 55);
  b.end();
});

test('wiring: the patch, or src/app/modules.ts once it is applied, puts anamSpeedTraps right after npcInteractions', () => {
  const modules = readFileSync(new URL('src/app/modules.ts', ROOT), 'utf8'), line = "import { createModule as anamSpeedTraps } from '../gameplay/anam_speed_traps/module.ts';";
  const wired = modules.includes(line) ? modules : (() => {
    const patch = readFileSync(new URL('patches/w13_anam_speed_traps_wiring.patch', ROOT), 'utf8').split('\n');
    assert.deepEqual(patch.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
    const added = patch.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), removed = patch.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
    assert.deepEqual([added.length, removed.length], [2, 1]);
    assert.ok(modules.includes(removed[0]!), 'the patch no longer fits src/app/modules.ts');
    assert.equal(added[1]!.replace('anamSpeedTraps, ', ''), removed[0]);
    return added.join('\n');
  })();
  assert.ok(wired.includes(line));
  assert.match(wired, /^export const MODULES.*npcInteractions, anamSpeedTraps, /m);
});

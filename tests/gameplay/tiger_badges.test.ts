/** GameModule 'tiger_badges': places on the real map, finding, pay, milestones, saving, sound, drawing budget and the wiring patch. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three/webgpu';
import type { MeshStandardMaterial, Object3D } from 'three/webgpu';
import { DOG_SPECS } from '../../src/actors/campus_animals/index.ts';
import { BEOJJI_HOME } from '../../src/actors/street_life/index.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import { createSave } from '../../src/app/save.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { Game } from '../../src/gameplay/game.ts';
import { contentSpecs } from '../../src/gameplay/module.ts';
import { load } from '../../src/gameplay/save.ts';
import {
  BADGE_BONUS_REASON, BADGE_COUNT_KEY, BADGE_MILESTONES, BADGE_REWARD_REASON, BADGE_REWARD_WON, BADGE_TOTAL, badgeKey, buildShieldGeometry, createModule,
  createTigerBadges, CULL_DISTANCE_M, GUARDIAN_TITLE, MAX_DRAW_CALLS, paintEmblem, PICKUP_RADIUS_M, SENSE_COOLDOWN_S, SENSE_RADIUS_M, TIGER_BADGES, TigerChime,
} from '../../src/gameplay/tiger_badges/index.ts';
import type { TigerBadgesAPI, TigerBadgesModule } from '../../src/gameplay/tiger_badges/index.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { CHEER_SPOT } from '../../src/places/campus_festival/sites.ts';
import { settings } from '../../src/ui/settings.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';

const ROOT = new URL('../../', import.meta.url);
type P2 = readonly [number, number];
const raw = JSON.parse(readFileSync(new URL('public/data/world.json', ROOT), 'utf8')) as WorldFile;
const nav = readFileSync(new URL('public/data/nav.bin', ROOT));
const world = createWorld(raw, nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength) as ArrayBuffer);
// In the game the campus module covers the opening of 중앙광장 with its plaza, and the Game parks vehicles there.
world.registerFloor('central_plaza', { id: 'plaza', y: 0.65, surface: 'stone', ring: raw.holes.find((h) => h.id === 'central_plaza')!.ring, ceilingY: 5000 });

function inRing(x: number, z: number, ring: readonly P2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]!, [bx, bz] = ring[j]!;
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}
function segmentDistance(x: number, z: number, [ax, az]: P2, [bx, bz]: P2): number {
  const dx = bx - ax, dz = bz - az, q = dx * dx + dz * dz, k = q > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / q)) : 0;
  return Math.hypot(x - ax - k * dx, z - az - k * dz);
}
const edgeDistance = (x: number, z: number, ring: readonly P2[]): number => Math.min(...ring.map((p, i) => segmentDistance(x, z, p, ring[(i + 1) % ring.length]!)));

// ---- the catalog on the real map

test('catalog: 15 badges with their own ids, one in each required part of the campus and Anam-dong', () => {
  assert.equal(BADGE_TOTAL, 15);
  assert.equal(new Set(TIGER_BADGES.map((b) => b.id)).size, 15);
  assert.equal(new Set(TIGER_BADGES.map((b) => b.name)).size, 15);
  assert.deepEqual(TIGER_BADGES.map((b) => b.zone), [
    '정문', '중앙광장', '본관', '인촌기념관', '중앙도서관', '다람쥐길', '애기능', '하나스퀘어', '화정체육관', '안암병원', '참살이길', '안암오거리', '법후', '고려대역', '개운사입구',
  ]);
  for (const b of TIGER_BADGES) assert.match(b.id, /^[a-z_]+$/);
});

test('map: every badge lies near what its zone is named after', () => {
  const mean = (ring: readonly P2[]): P2 => [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
  const building = (name: string): readonly P2[] => { const b = raw.buildings.find((q) => q.name === name); assert.ok(b, name); return b.ring; };
  const stop = (name: string): P2 => { const p = raw.points.find((q) => q.name === name); assert.ok(p, name); return p.p; };
  const area = (name: string): readonly P2[] => { const a = raw.areas.find((q) => q.name === name); assert.ok(a, name); return a.ring; };
  const at = Object.fromEntries(TIGER_BADGES.map((b) => [b.id, b.at])) as Record<string, P2>;
  const wall = (id: string, name: string, most: number): void => { const d = edgeDistance(at[id]![0], at[id]![1], building(name)); assert.ok(d <= most, id + ' is ' + d.toFixed(1) + ' m from ' + name); };
  const point = (id: string, p: P2, most: number): void => { const d = Math.hypot(at[id]![0] - p[0], at[id]![1] - p[1]); assert.ok(d <= most, id + ' is ' + d.toFixed(1) + ' m away'); };
  wall('main_gate', '고려대학교 정문', 12);
  wall('main_hall', '본관', 40);
  wall('inchon_hall', '인촌기념관', 30);
  wall('central_library', '중앙도서관', 20);
  wall('hwajeong_gym', '화정체육관', 40);
  wall('anam_hospital', '고려대학교 안암병원', 40);
  wall('law_back_gate', '법학관신관', 30);
  point('central_plaza', [-34, 4], 45);
  point('squirrel_path', [-216, -124], 30);
  point('aegineung', mean(area('애기능동산')), 40);
  point('hana_square', mean(area('Hana Square 광장')), 40);
  point('gaeunsa_entrance', stop('개운사입구'), 15);
  point('anam_ogeori', [-408.64, 610.86], 50);
  point('korea_univ_station', [165.87, -213.48], 60);
  const street = raw.roads.filter((r) => r.name === '고려대로24길');
  assert.ok(street.some((r) => r.pts.slice(1).some((b, i) => segmentDistance(at.chamsari_street![0], at.chamsari_street![1], r.pts[i]!, b) < 50)), 'chamsari_street');
});

test('map: badges lie outdoors on dry, gentle ground, outside buildings and terrain holes', () => {
  for (const { id, at: [x, z] } of TIGER_BADGES) {
    const { minX, maxX, minZ, maxZ } = world.bounds;
    assert.ok(x > minX && x < maxX && z > minZ && z < maxZ, id + ' is off the map');
    const g = world.ground(x, z);
    assert.ok(g && Number.isFinite(g.y), id + ' has no ground');
    assert.ok(!['water', 'indoor', 'ice', 'asphalt'].includes(g.surface), id + ' stands on ' + g.surface);
    assert.ok(g.normal.y > 0.95, id + ' stands on a slope');
    for (const b of raw.buildings) {
      assert.ok(!inRing(x, z, b.ring), id + ' is inside ' + (b.name ?? b.id));
      const d = edgeDistance(x, z, b.ring);
      assert.ok(d >= 2, id + ' is ' + d.toFixed(2) + ' m from ' + (b.name ?? b.id));
    }
    for (const h of raw.holes) assert.ok(!inRing(x, z, h.ring) && edgeDistance(x, z, h.ring) >= 3, id + ' is at the opening ' + h.id);
  }
});

test('map: at least 1.5 m from the edge of every carriageway, and none in the way from 안암오거리 to 참살이길', () => {
  const drive = raw.roads.filter((r) => r.drive);
  assert.ok(drive.length > 500);
  for (const { id, at: [x, z] } of TIGER_BADGES) {
    for (const r of drive) for (let i = 1; i < r.pts.length; i++) {
      const d = segmentDistance(x, z, r.pts[i - 1]!, r.pts[i]!) - r.width / 2;
      assert.ok(d >= 1.5, id + ' is ' + d.toFixed(2) + ' m from ' + (r.name ?? r.id));
    }
    assert.ok(!(x >= -425 && x <= -395 && z >= 570 && z <= 620), id + ' blocks the way into 참살이길');
  }
});

test('map: at least 2.5 m from every E interaction and every coordinate of the game content', () => {
  const spots: { id: string; x: number; z: number }[] = [];
  const collect = (v: unknown, id: string): void => {
    if (Array.isArray(v)) {
      if (v.length === 2 && v.every((n) => typeof n === 'number')) spots.push({ id, x: v[0] as number, z: v[1] as number });
      else for (const q of v) collect(q, id);
    } else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (typeof o.x === 'number' && typeof o.z === 'number') spots.push({ id, x: o.x, z: o.z });
      for (const [k, q] of Object.entries(o)) collect(q, id + '/' + k);
    }
  };
  const files = readdirSync(new URL('public/content/', ROOT), { recursive: true }).map(String).filter((f) => f.endsWith('.json'));
  for (const f of files) collect(JSON.parse(readFileSync(new URL('public/content/' + f, ROOT), 'utf8')), f);
  for (const p of allInteractionPoints()) spots.push({ id: p.id, x: p.at[0], z: p.at[1] });
  for (const d of DOG_SPECS) for (const [x, z] of [d.home, ...d.patrol]) spots.push({ id: d.id, x, z });
  collect(JOB_SPOTS, 'campus_jobs');
  collect(PRESS_SITES, 'campus_jobs press');
  collect(SPORT_SPOTS, 'campus_sports');
  collect(CHEER_SPOT, 'campus_festival');
  spots.push({ id: 'beojji', x: BEOJJI_HOME.x, z: BEOJJI_HOME.z });
  assert.ok(files.length > 150 && spots.length > 1500, files.length + ' files, ' + spots.length + ' spots');
  for (const b of TIGER_BADGES) for (const p of spots) {
    const d = Math.hypot(b.at[0] - p.x, b.at[1] - p.z);
    assert.ok(d >= 2.5, b.id + ' is ' + d.toFixed(2) + ' m from ' + p.id);
  }
  for (const a of TIGER_BADGES) for (const b of TIGER_BADGES) if (a !== b) assert.ok(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) > 2 * SENSE_RADIUS_M);
});

test('map: all badges can be reached on foot from the main gate', () => {
  // Fills the map in steps of one metre, around buildings and openings and never over a step of 0.8 m.
  const { minX, minZ, maxX, maxZ } = world.bounds, nx = Math.floor(maxX - minX), nz = Math.floor(maxZ - minZ), seen = new Uint8Array(nx * nz);
  const cell = (x: number, z: number): number => Math.floor(z - minZ) * nx + Math.floor(x - minX);
  const height = (k: number): number => world.terrainHeight(minX + (k % nx) + 0.5, minZ + Math.floor(k / nx) + 0.5);
  const holes = raw.holes.map(({ ring }) => ({ ring, x0: Math.min(...ring.map((p) => p[0])), x1: Math.max(...ring.map((p) => p[0])), z0: Math.min(...ring.map((p) => p[1])), z1: Math.max(...ring.map((p) => p[1])) }));
  const open = (k: number): boolean => {
    const x = minX + (k % nx) + 0.5, z = minZ + Math.floor(k / nx) + 0.5;
    return world.buildingAt(x, z) === null && !holes.some((h) => x > h.x0 && x < h.x1 && z > h.z0 && z < h.z1 && inRing(x, z, h.ring));
  };
  const goals = new Map(TIGER_BADGES.map((b) => [cell(...b.at), b.id])), queue = [cell(6, 8)];
  seen[queue[0]!] = 1;
  for (let i = 0; i < queue.length && goals.size > 0; i++) {
    const k = queue[i]!, col = k % nx, y = height(k);
    goals.delete(k);
    for (const next of [col > 0 ? k - 1 : -1, col < nx - 1 ? k + 1 : -1, k - nx, k + nx]) {
      if (next < 0 || next >= seen.length || seen[next] || Math.abs(height(next) - y) > 0.8 || !open(next)) continue;
      seen[next] = 1;
      queue.push(next);
    }
  }
  assert.deepEqual([...goals.values()], []);
  for (const { id, at: [x, z] } of TIGER_BADGES) {
    const path = world.route({ x: 0, y: 0, z: 0 }, { x, y: 0, z }, 'walk');
    assert.ok(path && path.length > 0, id + ' has no walking route');
  }
});

// ---- the running game

const content = (() => {
  const read = (n: string): unknown => JSON.parse(readFileSync(new URL('public/content/' + n + '.json', ROOT), 'utf8'));
  return checkContent({
    activities: read('activities'), map: read('map'), opening: read('opening'),
    missions: (['story', 'side'] as const).flatMap((d) => (read(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: read(d + '/' + n) }))),
  }, contentSpecs);
})();

/** Open ground out of earshot of every badge. */
const FAR: P2 = [-200, 60];
/** Everything is played through, so no mission starts by itself in the middle of a test. */
const PLAYED: SaveV1['missions'] = { opening: { state: 'done', step: 10, best: 300 }, ...Object.fromEntries([...content.activities, ...content.missions].map((m) => [m.id, { state: 'done' as const, step: 0, best: 1 }])) };
function saveWith(progress: Record<string, number> = {}): SaveV1 {
  return {
    version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: 750,
    player: { position: { x: FAR[0], y: world.terrainHeight(...FAR), z: FAR[1] }, yaw: 0, health: 100, money: 3000, credits: 0, warningPoints: 0 },
    missions: structuredClone(PLAYED), collectibles: [], unlockedRespawns: [], progress,
  };
}

interface Bench {
  s: Services;
  game: Game;
  mod: TigerBadgesModule;
  api: TigerBadgesAPI;
  environment: { night: number };
  storage: Map<string, string>;
  paid: { delta: number; reason: string }[];
  sounds: string[];
  physicsCalls: string[];
  step(ticks?: number, dt?: number): void;
  moveTo(x: number, z: number, lift?: number): void;
  /** One second far away, then on the badge for one tick. */
  visit(index: number): void;
  stored(): SaveV1;
  end(): void;
}

/** The real Game with real saves, events and map. Only physics is a stand-in. */
async function bench(save: SaveV1 | null = saveWith(), storage = new Map<string, string>()): Promise<Bench> {
  const port = createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } });
  if (save) port.write(save);
  const entities = createEntityStore(), events = createEventBus((where, e) => { throw new Error(where, { cause: e }); }), paid: Bench['paid'] = [], sounds: string[] = [], physicsCalls: string[] = [];
  events.on('money.changed', (e) => { paid.push({ delta: e.delta, reason: e.reason }); });
  const place = (id: EntityId, p: { x: number; y: number; z: number }, yaw: number): void => { entities.mutate(id, 'physics', (e) => { e.position = { ...p }; e.yaw = yaw; }); };
  const characters = new Map<number, unknown>();
  const physics = {
    createCharacter(id: EntityId) {
      const c = { id, setInput() {}, setProfile() {}, profile: 'foot', grounded: true, surface: 'stone', velocity: { x: 0, y: 0, z: 0 }, stamina: 1, thrown: null, landingSpeed: 0, feel: {}, teleport(p: { x: number; y: number; z: number }, yaw: number) { place(id, p, yaw); } };
      characters.set(id, c);
      return c;
    },
    createVehicle: (id: EntityId, _a: string, p: { x: number; y: number; z: number }, yaw: number) => { place(id, p, yaw); return { id, setInput() {}, teleport() {} }; },
    vehicle: () => null, character: (id: number) => characters.get(id) ?? null, remove() {}, addStatic: (owner: string) => { physicsCalls.push(owner); return 0; }, addDynamic(owner: string) { physicsCalls.push(owner); }, addProxy() {}, removeOwner() {},
    raycast: () => null, sphereCast: (_o: unknown, _d: unknown, _r: number, max: number) => max, impulse() {},
  } as unknown as Services['physics'];
  const sky = createEnvironment().port, environment = { night: 0 };
  sky.setClock(750);
  const s = {
    world, physics, sim: createEmptySim(), materials: {}, entities, events, input: createInput().port, assets: { all: () => [], has: () => false },
    environment: new Proxy(sky, { get: (q, k) => (k === 'night' ? environment.night : Reflect.get(q, k, q)) }),
    places: null, quality: createQuality('medium'), save: port, hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(), random: createRandom(42).stream,
  } as unknown as Services;
  (s as { places: Services['places'] }).places = createPlaces(() => s, (w, e) => { throw new Error(w, { cause: e }); }).registry;
  const id = entities.spawn(EntityKind.Player, { authority: 'physics', position: { x: FAR[0], y: 0, z: FAR[1] }, yaw: 0, health: 100 });
  physics.createCharacter(id, { x: 0, y: 0, z: 0 }, 0);
  const mod = createTigerBadges(s, { chime: { find: (big) => { sounds.push(big ? 'milestone' : 'find'); }, glitter: (near, pan) => { sounds.push('glitter'); assert.ok(near >= 0 && near <= 1 && Math.abs(pan) <= 1); }, dispose: () => { sounds.push('dispose'); } } });
  const game = new Game(s, content);
  await mod.init();
  let tick = 0;
  s.hud.screen = 'playing';
  const b: Bench = {
    s, game, mod, api: mod.api, environment, storage, paid, sounds, physicsCalls,
    step(ticks = 1, dt = 1 / 60) {
      for (let i = 0; i < ticks; i++) { const c = { tick: ++tick, dt, timeS: tick * dt }; game.script(c); mod.tick!.script!(c); game.resolve(c); events.flush(); }
    },
    moveTo(x, z, lift = 0) { place(id, { x, y: world.ground(x, z)!.y + lift, z }, 0); },
    visit(index) { b.moveTo(...FAR); b.step(); b.moveTo(...TIGER_BADGES[index]!.at); b.step(); },
    stored() { const r = port.read(); assert.equal(r.status, 'ok'); return (r as { save: SaveV1 }).save; },
    end() { mod.dispose(); game.dispose(); },
  };
  b.step();
  const me = entities.get(id)!.position;
  if (save) assert.ok(Math.hypot(me.x - FAR[0], me.z - FAR[1]) < 0.01 && sounds.length === 0, 'the saved game goes on where it was left');
  return b;
}
const own = (b: Bench): Bench['paid'] => b.paid.filter((p) => p.reason === BADGE_REWARD_REASON || p.reason === BADGE_BONUS_REASON);
/** Marks for the first n badges. */
const marks = (n: number): Record<string, number> => ({ ...Object.fromEntries(TIGER_BADGES.slice(0, n).map((b) => [badgeKey(b.id), 1])), [BADGE_COUNT_KEY]: n });

test('finding: only within 1.7 m, without a key and without touching the prompt', async () => {
  const b = await bench(), [x, z] = TIGER_BADGES[0]!.at, prompt = b.s.hud.prompt;
  b.moveTo(x + PICKUP_RADIUS_M + 0.05, z);
  b.step(3);
  assert.equal(b.api.count, 0);
  b.moveTo(x + PICKUP_RADIUS_M - 0.05, z);
  b.step();
  assert.equal(b.api.count, 1);
  assert.equal(b.api.has('main_gate'), true);
  assert.deepEqual(b.s.hud.prompt, prompt);
  assert.deepEqual(own(b), [{ delta: BADGE_REWARD_WON, reason: BADGE_REWARD_REASON }]);
  assert.equal(b.game.g.money, 5000);
  assert.equal(b.s.hud.money, 5000);
  const toast = b.s.hud.toasts.at(-1)!;
  assert.equal(toast.title, '호랑이 배지 1/15 · ₩2,000');
  assert.match(toast.body, /^새내기 호랑이\. /);
  b.end();
});

test('finding: a badge pays once, however long the player stands on it', async () => {
  const b = await bench();
  b.visit(3);
  b.step(120);
  b.visit(3);
  assert.equal(b.api.count, 1);
  assert.equal(own(b).length, 1);
  assert.equal(b.sounds.filter((q) => q === 'find').length, 1);
  b.end();
});

test('finding: works from a vehicle as well', async () => {
  const b = await bench(), [x, z] = TIGER_BADGES[7]!.at, at = { x, y: world.ground(x, z)!.y, z };
  const ride = b.s.entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'scooter', position: at });
  b.s.entities.mutate(b.s.entities.playerId, 'physics', (e) => { e.vehicle = ride; e.position = { ...at }; });
  b.step();
  assert.equal(b.api.has('hana_square'), true);
  b.end();
});

test('finding: not behind the title or a menu, not while lying down, not during a scene, not from another floor', async () => {
  const b = await bench(), [x, z] = TIGER_BADGES[2]!.at;
  b.moveTo(x, z);
  for (const screen of ['title', 'paused', 'map', 'phone', 'credits'] as const) { b.s.hud.screen = screen; b.step(3); assert.equal(b.api.count, 0, screen); }
  b.s.hud.screen = 'playing';

  b.s.entities.mutate(b.s.entities.playerId, 'script', (e) => { e.downedS = 5; });
  b.step(3);
  assert.equal(b.api.count, 0, 'lying down');
  b.s.entities.mutate(b.s.entities.playerId, 'script', (e) => { e.downedS = 0; });

  const view = { x: 0, y: 9, z: 0, tx: 0, ty: 0, tz: 0 };
  b.game.opening.view = view;
  b.mod.tick!.script!({ tick: 900, dt: 1 / 60, timeS: 15 });
  assert.equal(b.api.count, 0, 'opening flight');
  b.game.opening.view = null;
  Object.defineProperty(b.game.missions, 'view', { get: () => view, configurable: true });
  b.mod.tick!.script!({ tick: 901, dt: 1 / 60, timeS: 15 });
  assert.equal(b.api.count, 0, 'scene of a mission');
  delete (b.game.missions as { view?: unknown }).view;

  b.moveTo(x, z, -7);
  b.step();
  assert.equal(b.api.count, 0, 'basement');
  b.moveTo(x, z);
  b.step();
  assert.equal(b.api.count, 1);
  b.end();
});

test('rewards: all 15 pay ₩2,000 each and the milestones ₩5,000, ₩10,000 and ₩25,000 exactly once', async () => {
  const b = await bench(), titles: string[] = [];
  assert.deepEqual(BADGE_MILESTONES.map((m) => [m.at, m.bonusWon]), [[5, 5000], [10, 10000], [15, 25000]]);
  for (let i = 0; i < BADGE_TOTAL; i++) {
    b.visit(i);
    assert.equal(b.api.count, i + 1);
    const bonus = own(b).filter((p) => p.reason === BADGE_BONUS_REASON).map((p) => p.delta);
    assert.deepEqual(bonus, [5000, 10000, 25000].slice(0, Math.floor((i + 1) / 5)), 'after ' + (i + 1));
    titles.push(...b.s.hud.toasts.map((q) => q.title));
  }
  assert.equal(own(b).reduce((n, p) => n + p.delta, 0), 70000);
  assert.ok(titles.includes(GUARDIAN_TITLE) && titles.includes('호랑이 배지 5개 달성') && titles.includes('호랑이 배지 10개 달성'));
  assert.equal(GUARDIAN_TITLE, '안암 호랑이 수호자');
  assert.equal(b.sounds.filter((q) => q === 'milestone').length, 3);
  assert.equal(b.sounds.filter((q) => q === 'find').length, 12);
  assert.equal(b.api.nearest(), null);
  for (let i = 0; i < BADGE_TOTAL; i++) b.visit(i);
  assert.equal(own(b).length, 18);
  b.end();
});

test('saving: marks and money are in SaveV1 at once, and a new start neither shows nor pays them again', async () => {
  const b = await bench();
  for (const i of [0, 4, 9, 14]) b.visit(i);
  const saved = b.stored();
  assert.equal(saved.progress['badge.main_gate'], 1);
  assert.equal(saved.progress['badge.gaeunsa_entrance'], 1);
  assert.equal(saved.progress['badges.count'], 4);
  assert.equal(saved.player.money, 11000);
  assert.equal(load(b.s.save).status, 'loaded');
  b.end();

  const again = await bench(null, b.storage);
  assert.equal(again.api.count, 4);
  assert.equal(again.api.has('central_library'), true);
  again.visit(4);
  assert.equal(own(again).length, 0);
  assert.equal(again.game.g.money, 11000);
  const [x, z] = TIGER_BADGES[4]!.at;
  again.s.camera.position.set(x, 20, z);
  again.mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
  assert.equal(again.mod.visuals!.stats().drawCalls, 0, 'nothing is left to see at the library');
  // The fifth badge is the first one of this visit and still reaches the milestone.
  again.visit(1);
  assert.deepEqual(own(again).map((p) => p.delta), [2000, 5000]);
  again.end();
});

test('saving: the marks of the stored game are known behind the title already', async () => {
  const b = await bench(saveWith(marks(6)));
  b.mod.reset!(1);
  b.s.hud.screen = 'title';
  assert.equal(b.api.count, 6);
  b.end();
});

test('saving: a wrong count in the save changes nothing', async () => {
  const b = await bench(saveWith({ ...marks(3), [BADGE_COUNT_KEY]: 14 }));
  assert.equal(b.api.count, 3);
  b.visit(3);
  assert.equal(b.stored().progress[BADGE_COUNT_KEY], 4);
  assert.deepEqual(own(b).map((p) => p.delta), [2000]);
  b.end();
});

test('saving: during a mission only the badge and its money go into the stored save, the rest follows afterwards', async () => {
  const b = await bench();
  let busy: string | null = 'race';
  Object.defineProperty(b.game.missions, 'running', { get: () => busy, configurable: true });
  b.game.g.money = 1200;
  b.game.g.progress['flag.half-done'] = 1;
  const collect = (i: number): void => { b.moveTo(...TIGER_BADGES[i]!.at); b.mod.tick!.script!({ tick: 100 + i, dt: 1 / 60, timeS: 2 }); };
  collect(5);
  collect(6);
  assert.equal(b.api.count, 2);
  let saved = b.stored();
  assert.equal(saved.progress['badge.squirrel_path'], 1);
  assert.equal(saved.progress[BADGE_COUNT_KEY], 2);
  assert.equal(saved.player.money, 3000 + 4000);
  assert.equal(saved.progress['flag.half-done'], undefined);
  busy = null;
  b.mod.tick!.script!({ tick: 200, dt: 1 / 60, timeS: 3 });
  saved = b.stored();
  assert.equal(saved.player.money, 1200 + 4000);
  assert.equal(saved.progress['flag.half-done'], 1);
  assert.equal(saved.progress['badge.aegineung'], 1);
  delete (b.game.missions as { running?: unknown }).running;
  b.end();
});

test('sense: a hidden badge within 12 m glitters every six seconds and writes nothing to the HUD', async () => {
  const b = await bench(), [x, z] = TIGER_BADGES[13]!.at, heard = (): number => b.sounds.filter((q) => q === 'glitter').length;
  b.moveTo(x + SENSE_RADIUS_M + 0.2, z);
  b.step(60);
  assert.equal(heard(), 0);
  const hud = JSON.stringify(b.s.hud);
  b.moveTo(x + SENSE_RADIUS_M - 1, z);
  b.mod.tick!.script!({ tick: 500, dt: 1 / 60, timeS: 9 });
  assert.equal(heard(), 1);
  assert.equal(JSON.stringify(b.s.hud), hud);
  b.step(SENSE_COOLDOWN_S * 60 - 10);
  assert.equal(heard(), 1, 'quiet for six seconds');
  b.step(20);
  assert.equal(heard(), 2);
  b.moveTo(x, z);
  b.step();
  b.moveTo(x + 4, z);
  b.step(SENSE_COOLDOWN_S * 60 + 30);
  assert.equal(heard(), 2, 'a found badge is silent');
  b.end();
});

// ---- drawing

const frame = (b: Bench, x: number, z: number, dt = 1 / 60): void => { b.s.camera.position.set(x, 30, z); b.mod.frame!.animate!({ frameDt: dt, alpha: 1, tick: 1 }); };

test('drawing: at most two draw calls, no light, no shadow, no collider', async () => {
  const b = await bench(), root = b.mod.visuals!.root;
  assert.equal(MAX_DRAW_CALLS, 2);
  let most = 0;
  for (const { at } of TIGER_BADGES) { frame(b, ...at); const s = b.mod.visuals!.stats(); assert.ok(s.medallions >= 1 && s.rings === s.medallions); most = Math.max(most, s.drawCalls); }
  assert.equal(most, 2);
  const meshes: Mesh[] = [];
  root.traverse((o: Object3D) => { assert.notEqual((o as { isLight?: boolean }).isLight, true); if (o instanceof Mesh) meshes.push(o); });
  assert.equal(meshes.length, 2);
  for (const m of meshes) {
    assert.ok(m instanceof InstancedMesh);
    assert.equal(m.castShadow, false);
    assert.equal(Array.isArray(m.material), false);
    assert.equal(m.geometry.groups.length, 0, 'groups would cost further draw calls');
  }
  b.step(10);
  assert.deepEqual(b.physicsCalls.filter((o) => /tiger|badge/.test(o)), []);
  b.end();
});

test('drawing: nothing farther than 95 m on the ground plane, whatever the height', async () => {
  const b = await bench(), [x, z] = TIGER_BADGES[13]!.at;
  assert.equal(CULL_DISTANCE_M, 95);
  frame(b, x + CULL_DISTANCE_M - 0.5, z);
  assert.equal(b.mod.visuals!.stats().drawCalls, 2);
  b.s.camera.position.y = 900;
  b.mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
  assert.equal(b.mod.visuals!.stats().drawCalls, 2);
  frame(b, x + CULL_DISTANCE_M + 0.5, z);
  assert.equal(b.mod.visuals!.stats().drawCalls, 0);
  assert.equal(b.mod.visuals!.medallions.visible, false);
  assert.equal(b.mod.visuals!.rings.visible, false);
  frame(b, NaN, NaN);
  assert.equal(b.mod.visuals!.stats().drawCalls, 0);
  b.end();
});

test('drawing: a found badge flies off within a second, and with all 15 found nothing is drawn', async () => {
  const b = await bench(saveWith(marks(14))), [x, z] = TIGER_BADGES[14]!.at;
  frame(b, x, z);
  assert.deepEqual(b.mod.visuals!.stats(), { drawCalls: 2, medallions: 1, rings: 1 });
  b.visit(14);
  frame(b, x, z, 0.1);
  assert.deepEqual(b.mod.visuals!.stats(), { drawCalls: 1, medallions: 1, rings: 0 });
  for (let i = 0; i < 9; i++) frame(b, x, z, 0.1);
  for (const { at } of TIGER_BADGES) { frame(b, ...at); assert.equal(b.mod.visuals!.stats().drawCalls, 0); }
  b.end();
});

test('drawing: the medallion hovers and turns above the real ground, the ring lies on it, and both follow the night', async () => {
  const b = await bench(), v = b.mod.visuals!, m = new Matrix4(), p = new Vector3(), q = new Quaternion(), k = new Vector3();
  const [x, z] = TIGER_BADGES[11]!.at, y = world.ground(x, z)!.y, turns = new Set<string>(), heights: number[] = [];
  for (let i = 0; i < 240; i++) {
    frame(b, x, z);
    v.medallions.getMatrixAt(0, m);
    m.decompose(p, q, k);
    assert.ok(Math.hypot(p.x - x, p.z - z) < 1e-3 && Math.abs(k.x - 1) < 1e-3);
    heights.push(p.y - y);
    turns.add(q.y.toFixed(2));
    v.rings.getMatrixAt(0, m);
    assert.ok(Math.abs(m.elements[13]! - y - 0.06) < 1e-3);
  }
  assert.ok(Math.min(...heights) > 0.9 && Math.max(...heights) < 1.4 && Math.max(...heights) - Math.min(...heights) > 0.1);
  assert.ok(turns.size > 50, 'it turns');
  const gold = v.medallions.material as MeshStandardMaterial, day = gold.emissiveIntensity;
  b.environment.night = 1;
  frame(b, x, z);
  assert.ok(day < 0.15 && gold.emissiveIntensity > day * 3 && gold.emissiveIntensity < 1);
  b.end();
});

test('drawing: the shield carries the picture on both faces, and the picture is crimson and gold with KU', () => {
  const g = buildShieldGeometry(), n = g.getAttribute('normal'), uv = g.getAttribute('uv'), pos = g.getAttribute('position');
  let front = 0, back = 0;
  for (let i = 0; i < pos.count; i++) {
    for (const v of [uv.getX(i), uv.getY(i)]) assert.ok(v > -1e-6 && v < 1 + 1e-6);
    if (Math.abs(pos.getX(i)) < 0.05 || Math.abs(n.getZ(i)) < 0.99) continue;
    // On either face the right half of what a viewer sees shows the right half of the picture.
    assert.equal(uv.getX(i) > 0.5, pos.getX(i) * Math.sign(n.getZ(i)) > 0);
    if (n.getZ(i) > 0) front++; else back++;
  }
  assert.ok(front > 3 && back > 3);
  g.dispose();

  const colours = new Set<string>(), texts: string[] = [], state: Record<string, unknown> = {};
  const ctx = new Proxy(state, {
    get: (o, k) => {
      if (k === 'createLinearGradient') return () => ({ addColorStop: (_: number, c: string) => { colours.add(c); } });
      if (k === 'fillText') return (t: string) => { texts.push(t); };
      return k in o ? o[k as string] : (...a: unknown[]) => { for (const v of a) assert.ok(typeof v !== 'number' || Number.isFinite(v)); };
    },
    set: (o, k, v) => { o[k as string] = v; if (typeof v === 'string' && v.startsWith('#')) colours.add(v); return true; },
  }) as unknown as CanvasRenderingContext2D;
  paintEmblem(ctx);
  assert.deepEqual(texts, ['KU']);
  assert.ok(colours.has('#8b0029') && colours.has('#f2c14e'));
});

// ---- sound

interface FakeAudio { ctx: AudioContext; writes: number[]; started: number; stopped: number; ended: (() => void)[]; live: Set<object>; closed: number }
/** Every number that reaches an AudioParam or a start time is noted. */
function fakeAudio(now = 1): FakeAudio {
  const f: FakeAudio = { ctx: null as unknown as AudioContext, writes: [], started: 0, stopped: 0, ended: [], live: new Set(), closed: 0 };
  const param = (): object => {
    const p = { setValueAtTime(v: number, t: number) { f.writes.push(v, t); }, linearRampToValueAtTime(v: number, t: number) { f.writes.push(v, t); }, exponentialRampToValueAtTime(v: number, t: number) { assert.ok(v > 0); f.writes.push(v, t); } };
    Object.defineProperty(p, 'value', { get: () => 0, set: (v: number) => { f.writes.push(v); } });
    return p;
  };
  const node = (extra: object = {}): object => { const n = { connect(to: object) { f.live.add(n); return to; }, disconnect() { f.live.delete(n); }, ...extra }; return n; };
  const osc = (): object => { const o = node({ frequency: param(), type: 'sine', onended: null as (() => void) | null, start(t: number) { f.started++; f.writes.push(t); }, stop(t = 0) { f.stopped++; f.writes.push(t); } }) as { onended: (() => void) | null }; f.ended.push(() => o.onended?.()); return o; };
  f.ctx = { currentTime: now, state: 'running', destination: node(), createGain: () => node({ gain: param() }), createOscillator: osc, createStereoPanner: () => node({ pan: param() }), createBiquadFilter: () => node({ frequency: param() }), resume: async () => {}, close: async () => { f.closed++; } } as unknown as AudioContext;
  return f;
}

test('sound: no NaN and no infinity ever reaches an AudioParam', () => {
  for (const now of [0, 3.5, NaN, Infinity, -1]) {
    const f = fakeAudio(now), chime = new TigerChime(f.ctx);
    chime.find();
    chime.find(true);
    for (const v of [0, 0.5, 1, NaN, Infinity, -Infinity]) for (const pan of [-1, 0, 1, NaN, Infinity]) chime.glitter(v, pan);
    assert.ok(f.writes.length > 1000 && f.started > 100);
    assert.equal(f.writes.filter((v) => !Number.isFinite(v)).length, 0);
    chime.dispose();
  }
});

test('sound: follows the volume settings, leaves the graph when it has ended and stops with dispose', () => {
  const f = fakeAudio(), chime = new TigerChime(f.ctx), master = settings.now.master;
  settings.set('master', 0);
  chime.find();
  assert.equal(f.started, 0);
  settings.set('master', master);
  chime.glitter(1, 0);
  const out = [...f.live][0]!;
  for (const end of f.ended) end();
  assert.equal(f.live.has(out), false);
  chime.find();
  const before = f.stopped;
  chime.dispose();
  chime.dispose();
  assert.ok(f.stopped > before);
  assert.equal(f.closed, 0, 'a context from outside stays open');
  const n = f.started;
  chime.find();
  assert.equal(f.started, n);
});

test('sound: without Web Audio, as here, it stays silent and does not fail', () => {
  const chime = new TigerChime();
  chime.find(true);
  chime.glitter(1, 1);
  chime.dispose();
});

// ---- module

test('window.__tigerBadges: read-only, names the nearest hidden badge and goes with dispose', async () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'window'), win: { __tigerBadges?: TigerBadgesAPI } = {};
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  try {
    const b = await bench(), api = win.__tigerBadges!;
    assert.equal(api, b.api);
    assert.deepEqual([api.count, api.total, api.has('main_gate'), api.has('nobody')], [0, 15, false, false]);
    assert.throws(() => { (api as { count: number }).count = 15; }, TypeError);
    const [x, z] = TIGER_BADGES[0]!.at;
    b.moveTo(x + 3, z + 4);
    assert.deepEqual({ ...api.nearest(), distanceM: 5 }, { id: 'main_gate', zone: '정문', name: '새내기 호랑이', x, z, distanceM: 5 });
    assert.ok(Math.abs(api.nearest()!.distanceM - 5) < 1e-6);
    b.visit(0);
    assert.equal(api.nearest()!.id, 'central_plaza');
    b.end();
    assert.equal('__tigerBadges' in win, false);
  } finally {
    if (had) Object.defineProperty(globalThis, 'window', had); else delete (globalThis as { window?: unknown }).window;
  }
});

test('dispose: frees geometry, material and scene once, also when called twice, and the module can start again', async () => {
  const b = await bench(), v = b.mod.visuals!, freed: string[] = [];
  for (const mesh of [v.medallions, v.rings]) {
    mesh.geometry.addEventListener('dispose', () => { freed.push('geometry'); });
    (mesh.material as MeshStandardMaterial).addEventListener('dispose', () => { freed.push('material'); });
  }
  assert.ok(b.s.scene.children.includes(v.root));
  b.mod.dispose();
  b.mod.dispose();
  v.dispose();
  assert.deepEqual(freed.sort(), ['geometry', 'geometry', 'material', 'material']);
  assert.equal(b.s.scene.children.includes(v.root), false);
  assert.equal(b.sounds.filter((q) => q === 'dispose').length, 1);
  assert.equal(v.stats().drawCalls, 0);
  b.visit(0);
  frame(b, 0, 0);
  assert.equal(b.api.count, 0, 'a stopped module finds nothing');
  await b.mod.init();
  await b.mod.init();
  assert.equal(b.s.scene.children.filter((o) => o.name === 'tiger_badges').length, 1);
  b.visit(1);
  assert.equal(b.api.has('central_plaza'), true);
  b.end();
  assert.equal(createModule(b.s).name, 'tiger_badges');
});

test('wiring: the patch, or src/app/modules.ts once it is applied, puts tigerBadges right after photoChallenge', () => {
  const modules = readFileSync(new URL('src/app/modules.ts', ROOT), 'utf8'), line = "import { createModule as tigerBadges } from '../gameplay/tiger_badges/module.ts';";
  const wired = modules.includes(line) ? modules : (() => {
    const patch = readFileSync(new URL('patches/w10_tiger_badges_wiring.patch', ROOT), 'utf8').split('\n');
    assert.deepEqual(patch.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
    const added = patch.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), removed = patch.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
    assert.equal(added.length, 2);
    assert.equal(removed.length, 1);
    assert.ok(modules.includes(removed[0]!), 'the patch no longer fits src/app/modules.ts');
    assert.equal(added[1]!.replace('tigerBadges, ', ''), removed[0]);
    return added.join('\n');
  })();
  assert.ok(wired.includes(line));
  assert.match(wired, /^export const MODULES.*photoChallenge, tigerBadges, /m);
});

/**
 * 'campus_living_fx' on the real map: every coordinate against public/data/world.json, steam, the leaves behind the player, the water of
 * 중앙광장, the budget (at most 4 draw calls, no lights, no colliders, 110 m), broken input, disposal, and the wiring patch.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import { createEnvironment } from '../../src/app/environment.ts';
import { createRandom } from '../../src/app/random.ts';
import type { EnvironmentPort } from '../../src/contracts/environment.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { TRANSIT_SPOTS } from '../../src/gameplay/world_interactions/catalog.ts';
import { STANDS as FRONT_STANDS } from '../../src/places/anam_front_district/generated/stands.ts';
import { site as plaza } from '../../src/places/campus/generated/central_plaza.ts';
import { createLandmark } from '../../src/places/campus/landmark.ts';
import { STANDS as LIFE_STANDS } from '../../src/places/chamsari_life/generated/stands.ts';
import { WorldClearanceIndex, pointInOgeoriChamsariBox, pointInRing } from '../../src/places/landmark_craft/clearance.ts';
import {
  CULL_DISTANCE_M, DROP, GINKGO, JETS, LeafWake, MAPLE, MAX_DRAW_CALLS, MAX_MIST, MAX_STEAM, MAX_WAKE_LEAVES, MIST_NIGHT_LIMIT,
  MIST_RAIN_LIMIT, MIST_REACH_M, MIST_SITES, MODULE_NAME, STEAM_RISE_M, STEAM_SITES, WAKE_LIFE_S, WAKE_MIN_SPEED, WAKE_RAIN_LIMIT, CardBatch,
  createCampusLivingFx, createLeafCard, createLivingFxMaterials, createModule, liftCurve, mistStrength, steamOpacity, wakeRate,
} from '../../src/places/campus_living_fx/index.ts';
import type { CampusLivingFxSystem } from '../../src/places/campus_living_fx/index.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';

const ROOT = new URL('../../', import.meta.url);

let world: WorldQuery | null = null, index: WorldClearanceIndex | null = null;
/** The real map with the floors of 중앙광장, as the module 'campus' registers them. */
function realWorld(): WorldQuery {
  if (world) return world;
  for (const f of ['world.json', 'nav.bin']) assert.ok(existsSync(new URL('public/data/' + f, ROOT)), 'public/data/' + f + ' is needed for the checks on the real map');
  const b = readFileSync(new URL('public/data/nav.bin', ROOT));
  world = createWorld(JSON.parse(readFileSync(new URL('public/data/world.json', ROOT), 'utf8')) as WorldFile, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  for (const f of createLandmark({} as Services, {} as never, { site: plaza, label: '', buildingIds: [] }).place.floors) world.registerFloor('central_plaza', f);
  return world;
}
const clearance = (): WorldClearanceIndex => (index ??= new WorldClearanceIndex(realWorld()));

type Env = { -readonly [K in keyof EnvironmentPort]: EnvironmentPort[K] };
interface Body { id: number; position: { x: number; y: number; z: number }; velocity: { x: number; y: number; z: number }; vehicle: number | null }
const body = (id: number): Body => ({ id, position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, vehicle: null });

/** On 고려대로24길 (참살이길), open road to the north and south. */
const STREET = [-413.5, 430] as const;
const PLAZA = [MIST_SITES[0].x, MIST_SITES[0].z] as const;

function rig(at: readonly [number, number] = STREET) {
  const w = realWorld(), scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.12, 5000), hud = emptyHud(), rnd = createRandom(20261225);
  hud.screen = 'playing';
  const env: Env = {
    clockMinutes: 14 * 60, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0, timeScale: 1,
    setClock(m) { env.clockMinutes = m; }, setWeather(v) { env.weather = v; },
  };
  const me = body(1), car = body(2), bodies = new Map([[1, me], [2, car]]), physics = { calls: 0 };
  const s = {
    world: w, scene, camera, environment: env, hud, places: { all: () => [] }, quality: { current: { propDensity: 1 } },
    physics: new Proxy({}, { get: () => () => { physics.calls++; return null; } }),
    entities: { playerId: 1, get: (id: number) => bodies.get(id) ?? null }, random: (n: string) => rnd.stream(n),
  } as unknown as Services;
  const look = (x: number, z: number, y = (w.ground(x, z)?.y ?? 0) + 3): void => { camera.position.set(x, y, z); camera.updateMatrixWorld(); };
  const stand = (b: Body, x: number, z: number): void => { Object.assign(b.position, { x, y: w.ground(x, z)?.y ?? 0, z }); };
  stand(me, at[0], at[1]);
  look(at[0], at[1]);
  const mod = createCampusLivingFx(s);
  const run = (seconds: number, step = 1 / 60, each?: (dt: number) => void): void => {
    for (let i = 0, n = Math.round(seconds / step); i < n; i++) { each?.(step); mod.frame!.animate!({ frameDt: step, alpha: 1, tick: i }); }
  };
  /** Moves the player, or the car with the player in it, over the ground, with the camera behind. */
  const go = (seconds: number, vx: number, vz: number, vehicle = false, step = 1 / 60): void => {
    const b = vehicle ? car : me;
    if (vehicle && me.vehicle === null) { Object.assign(car.position, me.position); me.vehicle = 2; }
    b.velocity.x = vx; b.velocity.z = vz;
    run(seconds, step, (dt) => { stand(b, b.position.x + vx * dt, b.position.z + vz * dt); look(b.position.x - vx * 0.4, b.position.z - vz * 0.4); });
  };
  const start = async (): Promise<CampusLivingFxSystem> => { await mod.init(); return mod.system!; };
  return { s, scene, camera, env, hud, mod, me, car, bodies, physics, look, stand, run, go, start };
}

interface Card { x: number; y: number; z: number; r: number; g: number; b: number; a: number; look: number }
function cards(batch: CardBatch): Card[] {
  const m = new Matrix4(), tint = batch.mesh.geometry.getAttribute('aTint'), look = batch.mesh.geometry.getAttribute('aLook');
  return Array.from({ length: batch.mesh.count }, (_, i) => {
    batch.mesh.getMatrixAt(i, m);
    return { x: m.elements[12], y: m.elements[13], z: m.elements[14], r: tint.getX(i), g: tint.getY(i), b: tint.getZ(i), a: tint.getW(i), look: look.getX(i) };
  });
}
const mean = (list: readonly number[]): number => list.reduce((n, v) => n + v, 0) / list.length;
const gap = (a: { x: number; z: number }, x: number, z: number): number => Math.hypot(a.x - x, a.z - z);
function assertSound(sys: CampusLivingFxSystem, what: string): void {
  for (const b of [sys.steam, sys.leafWake, sys.plazaMist]) {
    const m = new Matrix4();
    for (let i = 0; i < b.mesh.count; i++) { b.mesh.getMatrixAt(i, m); assert.ok(m.elements.every(Number.isFinite), what + ': matrix of ' + b.mesh.name); }
    for (const c of cards(b)) assert.ok(Object.values(c).every(Number.isFinite) && c.a > 0 && c.a <= 1, what + ': ' + b.mesh.name + ' ' + JSON.stringify(c));
    assert.equal(b.mesh.visible, b.mesh.count > 0, what + ': an empty mesh has to be hidden');
  }
}

test('1. registers as independent GameModule campus_living_fx; a second init changes nothing', async () => {
  const h = rig(), mod = createModule(h.s);
  assert.equal(mod.name, 'campus_living_fx');
  await mod.init();
  await mod.init();
  assert.equal(h.scene.children.filter((c) => c.name === MODULE_NAME).length, 1);
  mod.dispose();
});

test('2. three stalls: every snack_stall of the catalogue steams, from the hot plate of the cart that really stands there', () => {
  const stalls = STEAM_SITES.filter((p) => p.kind === 'stall'), spots = TRANSIT_SPOTS.filter((q) => q.kind === 'snack_stall'), carts = [...LIFE_STANDS, ...FRONT_STANDS];
  assert.equal(STEAM_SITES.length, 8);
  assert.deepEqual(stalls.map((p) => p.ref).sort(), spots.map((q) => q.id).sort());
  for (const p of stalls) {
    const spot = spots.find((q) => q.id === p.ref)!;
    assert.ok(gap(p, spot.at[0], spot.at[1]) < 1.2, p.id + ' is far from its spot');
    const cart = carts.filter((q) => /^(bungeo_cart|cart_hotteok)$/.test(q.model)).sort((a, b) => gap(p, a.x, a.z) - gap(p, b.x, b.z))[0];
    const u = (p.x - cart.x) * Math.cos(cart.turn) - (p.z - cart.z) * Math.sin(cart.turn), v = (p.x - cart.x) * Math.sin(cart.turn) + (p.z - cart.z) * Math.cos(cart.turn);
    assert.ok(Math.abs(u) < 0.1 && v > 0.4 && v < 0.66, p.id + ' misses the front of the cart: ' + u.toFixed(2) + ', ' + v.toFixed(2));
    assert.ok(Math.abs(p.yaw - cart.turn) < 0.01 && p.lift === cart.lift, p.id);
  }
});

test('3. five restaurants: real places of world.json, on the wall of their own building, in 참살이길 and 고대앞', () => {
  const w = realWorld(), shops = STEAM_SITES.filter((p) => p.kind === 'restaurant');
  assert.equal(shops.length, 5);
  for (const p of shops) {
    const poi = w.pois.find((q) => q.id === p.ref);
    assert.ok(poi && /restaurant/.test(poi.kind), p.id + ' is no restaurant');
    assert.equal(poi.name, p.label);
    const bld = w.building(poi.building!)!, inX = p.x - Math.sin(p.yaw) * 0.7, inZ = p.z - Math.cos(p.yaw) * 0.7;
    assert.equal(w.buildingAt(inX, inZ)?.id, bld.id, p.id + ' does not hang on the wall of ' + poi.name);
    assert.ok(gap(p, poi.position.x, poi.position.z) < 12, p.id);
    assert.ok(bld.roofY > w.ground(p.x, p.z)!.y + p.lift + p.height, p.id + ' is higher than the roof');
  }
  assert.ok(shops.filter((p) => gap(p, -415, 410) < 130).length >= 2, '참살이길');
  assert.ok(shops.filter((p) => gap(p, 85, -10) < 80).length >= 2, '고대앞');
});

test('4. all eight outlets lie outside buildings, roadways, terrain holes, water and the Ogeori entrance', () => {
  const w = realWorld(), ix = clearance();
  assert.equal(new Set(STEAM_SITES.map((p) => p.id)).size, 8);
  for (const p of STEAM_SITES) for (const out of [0, 0.6]) {
    const x = p.x + Math.sin(p.yaw) * out, z = p.z + Math.cos(p.yaw) * out, g = w.ground(x, z);
    assert.equal(w.buildingAt(x, z), null, p.id + ' reaches into a building');
    assert.ok(ix.buildingDistance(x, z) >= 0.3, p.id + ' touches a wall');
    assert.ok(ix.roadEdgeDistance(x, z) >= 1, p.id + ' hangs over the roadway: ' + ix.roadEdgeDistance(x, z).toFixed(2));
    assert.equal(ix.inHole(x, z, 0.5), false, p.id);
    assert.equal(pointInOgeoriChamsariBox(x, z), false, p.id);
    assert.ok(g && !['water', 'indoor', 'ice'].includes(g.surface), p.id + ' on ' + g?.surface);
  }
});

test('5. steam starts at the outlet, climbs slowly, sways, spreads and fades', async () => {
  for (const p of STEAM_SITES) {
    const h = rig([p.x, p.z]), sys = await h.start(), y = realWorld().ground(p.x, p.z)!.y + p.lift + p.height;
    h.run(3);
    const here = cards(sys.steam).filter((c) => gap(c, p.x, p.z) < 2);
    assert.ok(here.length >= 8, p.id + ' has ' + here.length + ' puffs');
    assert.ok(here.every((c) => c.y >= y - 0.01 && c.y <= y + STEAM_RISE_M + 0.01), p.id);
    assert.ok(Math.min(...here.map((c) => c.y)) < y + 0.45 && Math.max(...here.map((c) => c.y)) > y + 1.1, p.id + ' is no column');
    // The same puff, known by its seed, a tenth of a second later.
    h.run(0.1);
    const later = new Map(cards(sys.steam).map((c) => [c.look, c])), pairs = here.flatMap((c) => { const d = later.get(c.look); return d ? [[c, d] as const] : []; });
    assert.ok(pairs.length >= 6);
    for (const [c, d] of pairs) assert.ok(d.y > c.y && d.y - c.y < 0.12 && gap(c, d.x, d.z) < 0.08, p.id + ' jumps');
    const high = pairs.filter(([c]) => c.y > y + 0.9);
    assert.ok(high.every(([c, d]) => d.a < c.a), p.id + ' does not fade');
    h.mod.dispose();
  }
});

test('6. steam is faint by day and in rain, stronger and warmer in the evening, and never writes depth', async () => {
  const h = rig(), sys = await h.start(), read = (night: number, rain: number): { a: number; warm: number } => {
    Object.assign(h.env, { night, rain });
    h.run(0.02);
    const c = cards(sys.steam);
    assert.ok(c.length > 0);
    return { a: mean(c.map((q) => q.a)), warm: mean(c.map((q) => q.r / q.b)) };
  };
  h.run(2);
  const day = read(0, 0), night = read(1, 0), wet = read(0, 1);
  assert.ok(night.a > day.a * 1.7, 'evening ' + night.a + ', day ' + day.a);
  assert.ok(day.warm < 1.05 && night.warm > 1.8, 'colour ' + day.warm + ' -> ' + night.warm);
  assert.ok(wet.a < day.a * 0.7 && wet.a > 0, 'rain ' + wet.a);
  assert.ok(steamOpacity({ night: 0, rain: 0 }) <= 0.2);
  assert.equal(sys.materials.steam.depthWrite, false);
  assert.equal(sys.materials.steam.transparent, true);
  h.mod.dispose();
});

test('7. leaves whirl from 3.2 m/s on, not below, and not while the player stands', async () => {
  for (const [speed, some] of [[0, false], [WAKE_MIN_SPEED - 0.05, false], [WAKE_MIN_SPEED, true], [7.2, true]] as const) {
    const h = rig(), sys = await h.start();
    h.go(1.5, 0, -speed);
    assert.equal(sys.leafWake.mesh.count > 0, some, speed + ' m/s: ' + sys.leafWake.mesh.count);
    assert.equal(sys.leafWake.mesh.visible, some);
    h.mod.dispose();
  }
  assert.equal(WAKE_MIN_SPEED, 3.2);
  assert.ok(wakeRate(4.6, false, 0) < wakeRate(7.2, false, 0) && wakeRate(7.2, false, 0) < wakeRate(20, true, 0));
});

test('8. yellow ginkgo and red maple leaves fly up behind the runner, never more than 96', async () => {
  const h = rig(), sys = await h.start();
  h.go(3, 0, -7.2);
  const list = cards(sys.leafWake), ginkgo = list.filter((c) => c.look === GINKGO), maple = list.filter((c) => c.look === MAPLE), feet = h.me.position;
  assert.ok(list.length > 25 && list.length <= MAX_WAKE_LEAVES, String(list.length));
  assert.ok(ginkgo.length > 5 && maple.length > 5 && ginkgo.length + maple.length === list.length);
  assert.ok(ginkgo.every((c) => c.r > 0.7 && c.g > 0.4 && c.b < 0.15) && maple.every((c) => c.r > 3 * c.g));
  // The run goes to -z, so behind is +z.
  assert.ok(mean(list.map((c) => c.z - feet.z)) > 2, 'the leaves are not behind');
  for (const c of list) {
    const g = realWorld().ground(c.x, c.z)!.y;
    assert.ok(gap(c, feet.x, feet.z) < 7.2 * WAKE_LIFE_S + 4 && c.y > g - 0.15 && c.y < g + 2.5, JSON.stringify(c));
  }
  assert.equal(MAX_WAKE_LEAVES, 96);
  h.mod.dispose();
});

test('9. in a vehicle its own speed counts; the leaves start behind the rear wheels, in both wheel tracks', async () => {
  const h = rig(), sys = await h.start();
  h.go(0.12, 0, -14, true);
  const fresh = cards(sys.leafWake);
  assert.ok(fresh.length > 2 && fresh.every((c) => Math.abs(c.x - h.car.position.x) > 0.35), 'between the wheels: ' + JSON.stringify(fresh));
  h.go(2.4, 0, -14, true);
  assert.equal(h.me.velocity.z, 0, 'the player inside does not move');
  const list = cards(sys.leafWake), p = h.car.position;
  assert.ok(list.length > 50 && list.length <= MAX_WAKE_LEAVES, String(list.length));
  assert.ok(list.every((c) => c.z > p.z - 1.5), 'a leaf in front of the car');
  assert.ok(list.some((c) => c.x < p.x - 0.4) && list.some((c) => c.x > p.x + 0.4));
  // A vehicle that is gone must not break anything: the player counts again.
  h.bodies.delete(2);
  h.run(WAKE_LIFE_S + 0.1);
  assert.equal(sys.leafWake.mesh.count, 0);
  h.mod.dispose();
});

test('10. after a stop the last leaves settle within 2.2 s, and the draw call is gone', async () => {
  const h = rig(), sys = await h.start();
  h.go(2, 0, -7);
  assert.ok(sys.leafWake.mesh.visible);
  h.go(1, 0, 0);
  assert.ok(sys.leafWake.mesh.count > 0, 'the leaves must not vanish at once');
  h.go(WAKE_LIFE_S - 1 + 0.05, 0, 0);
  assert.equal(sys.leafWake.mesh.count, 0);
  assert.equal(sys.leafWake.mesh.visible, false);
  h.mod.dispose();
});

test('11. one leaf: lifted quickly, turning around its vortex, back on the ground after 2.2 s, the same at 30 and 120 frames a second', () => {
  const mats = createLivingFxMaterials(), path = (fps: number): Vector3[] => {
    const rnd = createRandom(5), batch = new CardBatch(new Scene(), 'one', createLeafCard(), mats.leaf, MAX_WAKE_LEAVES, 0), wake = new LeafWake(batch, rnd.stream('leaf')), out: Vector3[] = [];
    // One frame of exactly one leaf.
    wake.update(1 / wakeRate(12, true, 0) + 1e-9, { x: 0, y: 0, z: 0, vx: 0, vz: -12, vehicle: true }, false, 0, 1, 0, 0, () => 0);
    assert.equal(wake.active, 1);
    for (let i = 0; i < Math.round(2.1 * fps); i++) {
      wake.update(1 / fps, null, false, 0, 1, 0, 0, () => 0);
      const [c] = cards(batch);
      if (c) out.push(new Vector3(c.x, c.y, c.z));
    }
    wake.update(0.2, null, false, 0, 1, 0, 0, () => 0);
    assert.equal(wake.active, 0);
    batch.dispose();
    return out;
  };
  const slow = path(30), fast = path(120), top = slow.reduce((n, p, i) => (p.y > slow[n].y ? i : n), 0);
  assert.ok(slow[top].y > 0.3, 'lift ' + slow[top].y);
  assert.ok(top > 8 && top < 30, 'highest after ' + top / 30 + ' s');
  assert.ok(slow.at(-1)!.y < 0.25 * slow[top].y, 'it has to come down');
  for (let i = 0; i < slow.length; i++) assert.ok(slow[i].distanceTo(fast[i * 4 + 3]) < 1e-3, 'differs at frame ' + i);
  let turned = 0;
  for (let i = 2; i < slow.length; i++) { const a = Math.atan2(slow[i - 1].z - slow[i - 2].z, slow[i - 1].x - slow[i - 2].x), b = Math.atan2(slow[i].z - slow[i - 1].z, slow[i].x - slow[i - 1].x); turned += Math.atan2(Math.sin(b - a), Math.cos(b - a)); }
  assert.ok(Math.abs(turned) > Math.PI, 'turned by ' + turned);
  assert.ok(liftCurve(0) === 0 && Math.abs(liftCurve(1)) < 1e-9);
  mats.dispose();
});

test('12. no leaves inside a building; what still flies is gone soon after going in', async () => {
  const w = realWorld(), hall = w.findByName('본관')[0], cx = mean(hall.ring.map((p) => p[0])), cz = mean(hall.ring.map((p) => p[1]));
  assert.ok(w.buildingAt(cx, cz));
  const h = rig(), sys = await h.start();
  h.go(2, 0, -7);
  assert.ok(sys.leafWake.mesh.count > 10);
  h.me.position = { x: cx, y: hall.baseY + 0.5, z: cz };
  h.me.velocity.z = -7;
  h.run(0.6);
  assert.equal(sys.leafWake.mesh.count, 0);
  h.run(2);
  assert.equal(sys.leafWake.mesh.visible, false);
  h.mod.dispose();
});

test('13. no leaves on water, over the ground, on a roof, or behind a menu', async () => {
  const w = realWorld(), pool = w.areas.find((a) => a.id === '786079695')!, px = mean(pool.ring.map((p) => p[0])), pz = mean(pool.ring.map((p) => p[1]));
  assert.equal(w.ground(px, pz)!.surface, 'water');
  const house = w.building(w.pois.find((p) => p.id === '1934148899')!.building!)!, rx = mean(house.ring.map((p) => p[0])), rz = mean(house.ring.map((p) => p[1]));
  const still = async (what: string, set: (h: ReturnType<typeof rig>) => void): Promise<void> => {
    const h = rig(), sys = await h.start();
    set(h);
    h.me.velocity.z = -7;
    h.run(1);
    assert.equal(sys.leafWake.mesh.count, 0, what);
    h.mod.dispose();
  };
  await still('water', (h) => { h.stand(h.me, px, pz); h.look(px, pz); });
  await still('air', (h) => { h.me.position.y += 3; });
  await still('roof', (h) => { h.me.position = { x: rx, y: house.roofY, z: rz }; h.look(rx, rz); });
  await still('menu', (h) => { h.hud.screen = 'paused'; });
});

test('14. heavy rain and storms glue the leaves to the road; drizzle only thins them out', async () => {
  const count = async (rain: number, weather: string): Promise<number> => {
    const h = rig(), sys = await h.start();
    Object.assign(h.env, { rain, weather });
    h.go(2.5, 0, -7);
    const n = sys.leafWake.mesh.count;
    h.mod.dispose();
    return n;
  };
  const dry = await count(0, 'clear'), drizzle = await count(0.25, 'rain');
  assert.ok(drizzle > 0 && drizzle < dry * 0.85, dry + ' -> ' + drizzle);
  assert.equal(await count(WAKE_RAIN_LIMIT, 'rain'), 0);
  assert.equal(await count(1, 'rain'), 0);
  assert.equal(await count(0, 'storm'), 0);
});

test('15. the fountain stands in the central_plaza hole of world.json, on the floor of the plaza; the sprinklers on the lawns of 본관', () => {
  const w = realWorld(), ix = clearance(), [fountain, ...lawns] = MIST_SITES;
  assert.ok(pointInRing(fountain.x, fountain.z, w.holes.find((q) => q.id === 'central_plaza')!.ring));
  assert.ok(gap(fountain, plaza.origin[0], plaza.origin[2]) < 0.01, 'the fountain is the origin of the plaza model');
  for (let k = 0; k < 16; k++) for (const r of [0, 3.05, MIST_REACH_M]) {
    const g = w.ground(fountain.x + Math.sin(k) * r, fountain.z + Math.cos(k) * r);
    assert.ok(g && g.placeId === 'central_plaza' && g.surface === 'stone' && Math.abs(g.y - fountain.y) < 0.02, 'floor ' + JSON.stringify(g));
  }
  assert.equal(lawns.length, 2);
  for (const p of lawns) {
    const lawn = w.areas.find((a) => a.kind === 'grass' && pointInRing(p.x, p.z, a.ring));
    assert.ok(lawn && ['1459350904', '1459350906'].includes(lawn.id), p.id);
    assert.ok(gap(p, -140, -128) < 50 && Math.abs(w.ground(p.x, p.z)!.y - p.y) < 0.05, p.id);
    assert.ok(ix.buildingDistance(p.x, p.z) > MIST_REACH_M && ix.roadEdgeDistance(p.x, p.z) > MIST_REACH_M, p.id);
  }
});

test('16. drops fly up and fall down again, stay over the basin and never go below the paving', async () => {
  const h = rig(PLAZA), sys = await h.start(), y = realWorld().ground(...PLAZA)!.y, tops: number[] = [];
  assert.ok(Math.abs(y - 1.4) < 1e-6);
  h.run(4, 1 / 30, () => {
    const drops = cards(sys.plazaMist).filter((c) => c.look === DROP && gap(c, ...PLAZA) < 20);
    if (!drops.length) return;
    tops.push(Math.max(...drops.map((c) => c.y)) - y);
    for (const c of drops) assert.ok(c.y >= y && gap(c, ...PLAZA) <= MIST_REACH_M, JSON.stringify(c));
  });
  assert.ok(Math.max(...tops) > 1.5 && Math.max(...tops) < 2.6, 'highest ' + Math.max(...tops));
  // Followed over one more frame, some drops climb and others fall.
  const a = cards(sys.plazaMist).filter((c) => c.look === DROP);
  h.run(1 / 60);
  const b = cards(sys.plazaMist).filter((c) => c.look === DROP), steps = a.flatMap((c) => { const d = b.find((q) => Math.hypot(q.x - c.x, q.y - c.y, q.z - c.z) < 0.11); return d ? [d.y - c.y] : []; });
  assert.ok(steps.filter((v) => v > 0.005).length > 15 && steps.filter((v) => v < -0.005).length > 15);
  assert.ok(sys.plazaMist.mesh.count <= MAX_MIST && JETS.length === 17);
  h.mod.dispose();
});

test('17. water runs on dry days only: off from night 0.7, from rain 0.3 and in a storm, and back afterwards', async () => {
  const h = rig(PLAZA), sys = await h.start(), on = (night: number, rain: number, weather = 'clear'): boolean => { Object.assign(h.env, { night, rain, weather }); h.run(0.1); assert.equal(sys.plazaMist.mesh.visible, sys.plazaMist.mesh.count > 0); return sys.plazaMist.mesh.visible; };
  assert.equal(on(0, 0), true);
  assert.equal(on(0.5, 0), true);
  assert.equal(on(MIST_NIGHT_LIMIT, 0), false);
  assert.equal(on(1, 0), false);
  assert.equal(on(0, 0.15, 'rain'), true);
  assert.equal(on(0, MIST_RAIN_LIMIT, 'rain'), false);
  assert.equal(on(0, 0, 'storm'), false);
  assert.equal(on(0, 0), true);
  assert.ok(mistStrength({ night: 0.69, rain: 0 }) < 0.02 && mistStrength({ night: 0, rain: 0.29 }) < 0.02, 'no jump at the limits');
  assert.equal(MIST_NIGHT_LIMIT, 0.7);
  assert.equal(MIST_RAIN_LIMIT, 0.3);
  h.mod.dispose();
});

test('18. with the real clock of the game: fountain at noon, rest at midnight, rest in rain; steam warms up after sunset', async () => {
  const h = rig(PLAZA), { port, module } = createEnvironment();
  (h.s as { environment: EnvironmentPort }).environment = port;
  const sys = await h.start(), at = (minutes: number): void => { port.setClock(minutes); h.run(0.1); };
  const warmth = (): number => { h.look(...STREET); h.run(0.1); const c = cards(sys.steam); h.look(...PLAZA); assert.ok(c.length > 0); return mean(c.map((q) => q.r / q.b)); };
  at(12 * 60);
  assert.equal(sys.plazaMist.mesh.visible, true);
  const noon = warmth();
  at(18 * 60 + 40);
  assert.ok(port.night > 0.7 && warmth() > noon * 1.5, 'after sunset ' + warmth() + ', at noon ' + noon);
  at(0);
  assert.equal(port.night, 1);
  assert.equal(sys.plazaMist.mesh.visible, false);
  at(12 * 60);
  port.setWeather('rain', 10);
  for (let t = 0; t < 12; t += 0.1) module.tick!.script!({ tick: 0, dt: 0.1, timeS: t });
  h.run(0.1);
  assert.equal(sys.plazaMist.mesh.visible, false);
  h.mod.dispose();
});

test('19. nothing is drawn beyond 110 m on the ground, whatever the height of the camera; near the limit it fades', async () => {
  const p = STEAM_SITES.find((q) => q.id === 'steam_gukbap_godaeap')!, h = rig([p.x, p.z]), sys = await h.start(), ux = 0.6, uz = -0.8;
  const from = (d: number, x: number, z: number, y?: number): void => { h.look(x + ux * d, z + uz * d, y); h.run(0.05); };
  assert.equal(CULL_DISTANCE_M, 110);
  const here = (): Card[] => cards(sys.steam).filter((c) => gap(c, p.x, p.z) < 3);
  from(0, p.x, p.z, 104);
  assert.ok(here().length > 0, 'height must not count');
  const near = mean(here().map((c) => c.a));
  from(100, p.x, p.z);
  assert.ok(here().length > 0 && mean(here().map((c) => c.a)) < near * 0.7);
  from(110.01, p.x, p.z);
  assert.equal(here().length, 0);
  from(109, ...PLAZA);
  assert.ok(sys.plazaMist.mesh.count > 0);
  h.look(900, 560);
  h.run(0.1);
  assert.equal(sys.visibleDrawCalls, 0);
  assert.equal(sys.root.visible, false);
  // The player runs, but the camera is far away.
  h.stand(h.me, ...STREET);
  h.me.velocity.z = -7;
  h.run(1);
  assert.equal(sys.leafWake.mesh.count, 0);
  h.mod.dispose();
});

test('20. budget in every hour, weather and place: at most 4 draw calls, no light, no shadow, no collider', async () => {
  const h = rig(), sys = await h.start();
  let most = 0;
  for (const at of [STREET, PLAZA, [20, -30], [-100, -100], [80, 5], [-415, 535], [600, -400]] as const) for (const night of [0, 0.5, 1]) for (const [rain, weather] of [[0, 'clear'], [0.2, 'rain'], [1, 'rain'], [0, 'storm']] as const) {
    Object.assign(h.env, { night, rain, weather });
    h.me.vehicle = null;
    h.stand(h.me, at[0], at[1]);
    h.go(0.5, 2, -7, night === 0.5, 1 / 30);
    most = Math.max(most, sys.visibleDrawCalls);
    assertSound(sys, at + ' ' + night + ' ' + weather);
  }
  assert.equal(MAX_DRAW_CALLS, 4);
  assert.equal(most, 3, 'steam, leaves and water together');
  let meshes = 0;
  sys.root.traverse((o) => {
    assert.ok(!(o as { isLight?: boolean }).isLight, 'a light');
    if (!(o instanceof Mesh)) return;
    meshes++;
    assert.ok(o instanceof InstancedMesh && !Array.isArray(o.material));
    assert.equal(o.castShadow, false);
  });
  assert.equal(meshes, 3);
  assert.equal(sys.stats.pointLights, 0);
  assert.equal(sys.stats.totalDrawCalls, 3);
  assert.ok(sys.steam.capacity === MAX_STEAM && MAX_STEAM + MAX_WAKE_LEAVES + MAX_MIST < 400);
  assert.equal(h.physics.calls, 0, 'the module must not touch the physics');
  h.mod.dispose();
});

test('21. NaN and Infinity from any side: no exception, no broken matrix, and the picture comes back', async () => {
  const bad = [NaN, Infinity, -Infinity, undefined as unknown as number], w = realWorld();
  const h = rig(PLAZA), sys = await h.start();
  h.go(1, 3, -6);
  for (const v of bad) {
    const cases: [string, () => void, () => void][] = [
      ['frameDt', () => { h.mod.frame!.animate!({ frameDt: v, alpha: 1, tick: 0 }); }, () => {}],
      ['night', () => { h.env.night = v; }, () => { h.env.night = 0; }],
      ['rain', () => { h.env.rain = v; }, () => { h.env.rain = 0; }],
      ['camera', () => { h.camera.position.x = v; }, () => { h.look(...PLAZA); }],
      ['camera turn', () => { h.camera.quaternion.set(v, 0, 0, 1); }, () => { h.camera.quaternion.identity(); }],
      ['position', () => { h.me.position.x = v; }, () => { h.stand(h.me, ...PLAZA); }],
      ['height', () => { h.me.position.y = v; }, () => { h.stand(h.me, ...PLAZA); }],
      ['velocity', () => { h.me.velocity.z = v; }, () => { h.me.velocity.z = -6; }],
      ['ground', () => { (h.s as { world: WorldQuery }).world = { ...w, ground: () => ({ y: v, normal: { x: 0, y: 1, z: 0 }, surface: 'stone', placeId: null }), terrainHeight: () => v }; h.mod.reset!(1); }, () => { (h.s as { world: WorldQuery }).world = w; h.mod.reset!(1); }],
      ['no ground', () => { (h.s as { world: WorldQuery }).world = { ...w, ground: () => null }; h.mod.reset!(1); }, () => { (h.s as { world: WorldQuery }).world = w; h.mod.reset!(1); }],
      ['no player', () => { h.bodies.delete(1); }, () => { h.bodies.set(1, h.me); }],
    ];
    for (const [what, spoil, repair] of cases) {
      spoil();
      h.run(0.3);
      assertSound(sys, what + ' = ' + v);
      if (what === 'camera') assert.equal(sys.visibleDrawCalls, 0, 'no distance, no picture');
      if (what === 'camera turn') assert.ok(sys.plazaMist.mesh.count > 0, 'the last good view has to stay in use');
      repair();
      h.me.velocity.x = 3; h.me.velocity.z = -6;
      h.run(0.5);
      assertSound(sys, 'after ' + what + ' = ' + v);
      assert.ok(sys.plazaMist.mesh.count > 0 && sys.leafWake.mesh.count > 0, 'nothing comes back after ' + what + ' = ' + v);
    }
  }
  for (const dt of [-1, 1e9]) { h.mod.frame!.animate!({ frameDt: dt, alpha: 1, tick: 0 }); assertSound(sys, 'frameDt ' + dt); }
  assert.equal(wakeRate(NaN, true, 0), 0);
  assert.equal(wakeRate(10, true, NaN), 0);
  h.mod.dispose();
});

test('22. the same run gives the same leaves; reset() takes all of them away', async () => {
  const play = async (): Promise<Card[]> => { const h = rig(), sys = await h.start(); h.go(2, 0, -7); const c = cards(sys.leafWake); h.mod.reset!(1); assert.equal(sys.leafWake.mesh.count, 0); assert.ok(sys.steam.mesh.count > 0); h.mod.dispose(); return c; };
  assert.deepEqual(await play(), await play());
});

test('23. dispose() frees every geometry, material and instance buffer once, empties the scene, and may be called again', async () => {
  const h = rig(PLAZA), sys = await h.start(), freed = new Map<object, number>(), all = new Set<object>();
  h.go(1, 3, -6);
  const watch = (o: object): void => { all.add(o); (o as { addEventListener(k: 'dispose', f: () => void): void }).addEventListener('dispose', () => freed.set(o, (freed.get(o) ?? 0) + 1)); };
  for (const b of [sys.steam, sys.leafWake, sys.plazaMist]) {
    watch(b.mesh); watch(b.mesh.geometry); watch(b.mesh.material as object);
    for (const v of Object.values(b.mesh.material)) assert.ok(!(v as { isTexture?: boolean } | null)?.isTexture, 'the module owns no texture');
  }
  assert.equal(all.size, 9);
  h.mod.dispose();
  h.mod.dispose();
  sys.dispose();
  assert.equal(freed.size, 9);
  assert.ok([...freed.values()].every((n) => n === 1));
  assert.equal(h.scene.children.length, 0);
  assert.equal(sys.root.children.length, 0);
  assert.equal(h.mod.system, null);
  assert.equal(sys.isDisposed, true);
  assert.equal(sys.visibleDrawCalls, 0);
  h.run(0.2);
  h.mod.reset!(1);
  sys.update(0.1);
  sys.reset();
  assert.equal(h.scene.children.length, 0);
});

test('24. the wiring patch adds one import and one entry, right after anamAtmosphere, and nothing else', () => {
  const patch = readFileSync(new URL('patches/w10_campus_living_fx_wiring.patch', ROOT), 'utf8'), lines = patch.split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1)), line = "import { createModule as campusLivingFx } from '../places/campus_living_fx/module.ts';";
  assert.equal(plus.length, 2);
  assert.equal(minus.length, 1);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0].replace('anamAtmosphere, ', 'anamAtmosphere, campusLivingFx, '));
  assert.ok(lines[lines.indexOf('+' + line) - 1].includes('anam_atmosphere/module.ts'));
  // Once the parent has applied it, the list has to hold the same order.
  const modules = readFileSync(new URL('src/app/modules.ts', ROOT), 'utf8');
  if (modules.includes('campusLivingFx')) assert.match(modules, /anamAtmosphere, campusLivingFx,/);
});

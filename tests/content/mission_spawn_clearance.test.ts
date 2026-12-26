/**
 * Every place where a mission or a street event puts somebody down, against the solid world: terrain, buildings, pavements, landmark
 * meshes, trees, posts and statues, all in one Rapier world and as deployed.
 *
 * The maps and meshes are not in the public mirror. W30_DATA names a folder with the files of a deployment (data/, assets/, and the shop
 * surveys as one list in data/shops.json); without it public/ is used. W30_SPAWN_REPORT names a file for the measurements.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshStandardNodeMaterial, PerspectiveCamera, Scene, Texture } from 'three/webgpu';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import { buildChunk, chunkRange, withSurveyed } from '../../src/city/chunk.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { joinSurveys } from '../../src/city/shops/record.ts';
import { FONT_FILES, OutlineFont } from '../../src/city/signs/font.ts';
import type { FontName } from '../../src/city/signs/font.ts';
import { ARCHETYPES } from '../../src/contracts/archetypes.ts';
import type { ArchetypeKey } from '../../src/contracts/archetypes.ts';
import type { AssetEntry, AssetPort } from '../../src/contracts/assets.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import { FIXED_DT } from '../../src/contracts/loop.ts';
import type { ModuleFactory, Services } from '../../src/contracts/loop.ts';
import { yawOf } from '../../src/contracts/math.ts';
import { isSpot } from '../../src/gameplay/content.ts';
import type { Catalog } from '../../src/gameplay/dynamic_events/catalog.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { Physics } from '../../src/physics/module.ts';
import { castSure, Group, queryGroups } from '../../src/physics/static.ts';
import { STANDS } from '../../src/places/chamsari_life/sites.ts';
import { STANDS as STATUES } from '../../src/places/tripo_heroes/sites.ts';
import { Grid, KINDS } from '../../src/places/world_impacts/kinds.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { Solids } from '../../src/places/world_impacts/solids.ts';
import { LANDMARKS } from '../../src/world/landmarks.ts';
import type { LandmarkKey } from '../../src/world/landmarks.ts';
import { createWorld } from '../../src/world/world.ts';

const HERE = fileURLToPath(new URL('../../', import.meta.url)), ROOT = resolve(process.env.W30_DATA ?? join(HERE, 'public'));
const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T;
const content = <T>(file: string): T => read<T>(join(HERE, 'public/content', file));
function bytes(file: string): Uint8Array<ArrayBuffer> {
  const raw = readFileSync(join(ROOT, file));
  return Uint8Array.from(raw[0] === 31 && raw[1] === 139 ? gunzipSync(raw) : raw);
}

// ---- the solid world

function createRig() {
  const world = createWorld(JSON.parse(new TextDecoder().decode(bytes('data/world.json'))), bytes('data/nav.bin').buffer);
  const refuse = (where: string, err: unknown): never => assert.fail(where + ': ' + String(err));
  const s = {
    world, entities: createEntityStore(), hud: emptyHud(), input: createInput().port, scene: new Scene(), camera: new PerspectiveCamera(), events: createEventBus(refuse),
    quality: createQuality('low'), environment: createEnvironment().port, random: createRandom(30).stream,
    materials: { get: () => new MeshStandardNodeMaterial(), variant: () => new MeshStandardNodeMaterial() },
  } as unknown as Services;
  Object.assign(s, { places: createPlaces(() => s, refuse).registry });
  const physics = new Physics(s);
  Object.assign(s, { physics });
  return { s, world, physics };
}
type Rig = ReturnType<typeof createRig>;

/** Runs every place module that adds solids or floors. Only pictures are replaced: collision files have to be there and match their manifest. */
async function addPlaces({ s, physics }: Rig): Promise<number> {
  const entries = globSync('assets/**/manifest.json', { cwd: ROOT }).flatMap((f) => { const m = read<AssetEntry[] | { assets: AssetEntry[] }>(join(ROOT, f)); return Array.isArray(m) ? m : m.assets; });
  const byId = new Map(entries.map((e) => [e.id, e])), loaded = new Set<string>(), gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const assets: AssetPort = {
    entry(id) { const a = byId.get(id); assert.ok(a, id); return a; }, all: () => entries, has: (id) => byId.has(id), release() {},
    async load<T>(id: string): Promise<T> {
      const a = byId.get(id);
      if (a?.type === 'texture' || a?.type === 'ktx2' || /^(city\.scan|env\.scans)\./.test(id)) return new Texture() as T;
      assert.ok(a, id + ' is in no manifest');
      const raw = bytes(a.url);
      assert.equal(createHash('sha256').update(raw).digest('hex'), a.sha256, id);
      loaded.add(id);
      return (a.type === 'glb' ? await gltf.parseAsync(raw.buffer, '') : a.type === 'json' ? JSON.parse(new TextDecoder().decode(raw)) : raw.buffer) as T;
    },
  };
  Object.assign(s, { assets });
  const producers = new Set(globSync('src/places/*/*.ts', { cwd: HERE }).filter((f) => /\.addStatic\(|\.places\.register\(|\.registerFloor\(/.test(readFileSync(join(HERE, f), 'utf8'))).map((f) => f.split('/')[2]));
  producers.delete('world_impacts'); // addPosts() keeps all of its solids at once.
  const lanes = [...readFileSync(join(HERE, 'src/app/modules.ts'), 'utf8').matchAll(/from '\.\.\/places\/([^/]+)\/module\.ts'/g)].map((m) => m[1]).filter((l) => producers.has(l));
  assert.deepEqual(new Set(lanes), producers);
  // Two modules start workers through import.meta.glob, which only Vite knows.
  const vite = await (await import('vite')).createServer({ root: HERE, configFile: false, logLevel: 'error', server: { middlewareMode: true, watch: null }, optimizeDeps: { noDiscovery: true } });
  const page = Object.getOwnPropertyDescriptor(globalThis, 'document');
  try {
    for (const lane of ['medice', ...lanes.filter((l) => l !== 'medice')]) {
      const file = 'src/places/' + lane + '/module.ts';
      const { createModule } = (readFileSync(join(HERE, file), 'utf8').includes('import.meta.glob') ? await vite.ssrLoadModule('/' + file) : await import('../../' + file)) as { createModule: ModuleFactory };
      // The ice rink makes a canvas for its scoreboard at the start and paints it later.
      if (lane === 'medice') Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({}) } });
      await createModule(s).init();
      if (lane !== 'medice') continue;
      for (const p of s.places.all()) await p.load('exterior');
      if (page) Object.defineProperty(globalThis, 'document', page); else Reflect.deleteProperty(globalThis, 'document');
    }
  } finally { await vite.close(); }
  const meshes = entries.filter((e) => /collision\.bin$/.test(e.url));
  assert.ok(meshes.length > 0); assert.deepEqual(meshes.filter((e) => !loaded.has(e.id)).map((e) => e.id), [], 'collision files that nothing has loaded');
  assert.ok(physics.stats.statics > 0);
  return meshes.length;
}

/** Pavements and steps of the whole map, then every tree, post, bench and bin, which the game only keeps near the player. */
function addCity({ s, world, physics }: Rig): { chunks: number; posts: number; trees: readonly { x: number; z: number }[] } {
  const list = join(ROOT, 'data/shops.json'), surveys = existsSync(list) ? read<unknown[]>(list) : globSync('assets-src/city/shops/*.json', { cwd: HERE }).map((f) => read<unknown>(join(HERE, f)));
  assert.ok(surveys.length > 0, 'the shop surveys are missing');
  const index = new CityIndex(withSurveyed(cityData(world, joinSurveys(surveys as Parameters<typeof joinSurveys>[0]))));
  const fonts = new Map((Object.keys(FONT_FILES) as FontName[]).map((k) => [k, new OutlineFont(bytes('assets/city/fonts/' + FONT_FILES[k]).buffer)]));
  const range = chunkRange(index); let chunks = 0;
  for (let i = range.x0; i <= range.x1; i++) for (let j = range.z0; j <= range.z1; j++, chunks++) {
    const chunk = buildChunk(index, i, j, 0, fonts);
    for (const part of [chunk.walkway, ...chunk.extra]) if (part) physics.addStatic('city ' + chunk.key, { shape: 'trimesh', ...part }, { x: 0, y: 0, z: 0 }, 0, part === chunk.walkway ? 'sidewalk' : 'stone');
  }
  const layout = planLayout(index, [...STANDS, ...STATUES].map((q) => [q.x, q.z])), things = layout.props.map((p, id) => ({ ...p, id, state: 'up' as const, since: 0, held: false }));
  const seen = new Set<string>(), all: Services['physics'] = Object.create(physics);
  all.addStatic = (owner, spec, p, yaw, surface) => { const key = owner + '/' + p.x + '/' + p.z; if (seen.has(key)) return 0; seen.add(key); return physics.addStatic(owner, spec, p, yaw, surface); };
  all.removeOwner = () => {};
  const solids = new Solids({ ...s, physics: all }, new Grid(layout.trees), new Grid(things));
  for (let i = range.x0 * 2; i <= range.x1 * 2 + 2; i++) for (let j = range.z0 * 2; j <= range.z1 * 2 + 2; j++) solids.update(i * 64, j * 64);
  assert.equal(seen.size, layout.trees.length + things.filter((t) => KINDS[t.kind].solid).length);
  return { chunks, posts: seen.size, trees: layout.trees };
}

// ---- who is put down where

type Spot = readonly [x: number, z: number];
/** vehicle: its archetype, for a body of its size instead of a person. */
interface Spawn { ref: string; at: Spot; yaw: number; vehicle?: ArchetypeKey }
const isVehicle = (type: string): type is ArchetypeKey => ARCHETYPES[type as ArchetypeKey]?.kind === EntityKind.Vehicle;
const missionFiles = (['story', 'side'] as const).flatMap((dir) => content<string[]>(dir + '/index.json').map((n) => dir + '/' + n));

/** Ranges of seconds and hours, the way of a camera, and things to look at or to be near, which may well be solid. */
const NOT_A_PLACE = new Set(['every', 'clock', 'when', 'path', 'look', 'of', 'inside']);
function missionSpawns(world: Rig['world']): Spawn[] {
  const out: Spawn[] = [];
  for (const file of missionFiles) {
    const m = content<Mission>(file + '.json');
    const at = (p: unknown): Spot | null => {
      if (Array.isArray(p)) return p as unknown as Spot;
      if (typeof p !== 'string') return null;
      if (p.startsWith('@')) return m.places![p.slice(1)];
      if (p.startsWith('#')) { const l = LANDMARKS[p.slice(1) as LandmarkKey]; return [l.x, l.z]; }
      return m.cast?.[p] ? at(m.cast[p].at) : null; // 'player': wherever the player is
    };
    const put = (what: string, p: unknown, yaw = 0, vehicle?: ArchetypeKey): void => { const q = at(p); if (q) out.push({ ref: m.id + ' ' + what, at: q, yaw, ...(vehicle ? { vehicle } : {}) }); };
    put('start', m.at, m.yaw);
    for (const [id, c] of Object.entries(m.cast ?? {})) {
      const q = at(c.at), car = isVehicle(c.type), road = car && q && c.yaw === undefined ? world.nearestRoad(q[0], q[1], { drivable: true, maxDistance: 25 }) : null;
      put('cast.' + id, c.at, c.yaw ?? (road ? yawOf(road.tangent.x, road.tangent.z) : 0), car ? c.type as ArchetypeKey : undefined);
      for (const [i, p] of (c.patrol ?? []).entries()) put('cast.' + id + '.patrol.' + i, p, 0, car ? c.type as ArchetypeKey : undefined);
    }
    for (const [k, p] of Object.entries(m.places ?? {})) put('places.' + k, p);
    // Where somebody is sent, moved or asked to pick something up.
    const scan = (v: unknown, path: string): void => {
      if (typeof v !== 'object' || v === null) return;
      if (isSpot(v)) { put(path, v); return; }
      for (const [k, x] of Object.entries(v)) if (!NOT_A_PLACE.has(k)) scan(x, path + '.' + k);
    };
    scan(m.steps, 'steps'); scan(m.rules, 'rules'); scan(m.on, 'on');
  }
  return out;
}

/** People and vehicles of the street events where they first stand, and every other spot as a place to walk to. */
function eventSpawns(): Spawn[] {
  const out: Spawn[] = [];
  for (const e of content<Catalog>('events/world_events.json').events) {
    const used = new Set<string>(), place = (n: string): { x: number; z: number } => e.spots[n] ?? e.spots[e.cast.find((c) => c.id === n)!.at];
    const face = (from: string, to: string | undefined): number => { const a = e.spots[from], b = to === undefined ? e.spots[e.at] : place(to); return a === b ? 0 : yawOf(b.x - a.x, b.z - a.z); };
    const put = (what: string, n: string, yaw: number, vehicle?: ArchetypeKey): void => { used.add(n); out.push({ ref: e.id + ' ' + what, at: [e.spots[n].x, e.spots[n].z], yaw, ...(vehicle ? { vehicle } : {}) }); };
    for (const c of e.cast) put('cast.' + c.id, c.at, face(c.at, c.face), isVehicle(c.as) ? c.as : undefined);
    for (const q of e.steps) if (q.do === 'drive') put('drive.' + q.vehicle, q.at, face(q.at, q.face), q.vehicle);
    // Vehicles that make way or drive in stop there with their whole length.
    const stop = (who: string, from: string, to: string): void => { const c = e.cast.find((q) => q.id === who)!, a = e.spots[from], z = e.spots[to]; if (isVehicle(c.as)) put('stop.' + to, to, yawOf(z.x - a.x, z.z - a.z), c.as); };
    for (const q of e.steps) {
      if (q.do === 'clear') q.who.forEach((n, i) => { stop(n, e.cast.find((c) => c.id === n)!.at, q.aside[i]); });
      if (q.do === 'move') stop(q.who, q.path.at(-2) ?? e.cast.find((c) => c.id === q.who)!.at, q.path.at(-1)!);
    }
    for (const n of Object.keys(e.spots)) if (!used.has(n)) put('spot.' + n, n, 0);
  }
  return out;
}

// ---- the measurement

/** A person from just above a kerb to the top of the head, and the height by which the visible ground may differ from the one the game puts feet on. */
const RADIUS = 0.28, HALF = 0.41, STEP = 0.36, LEVEL = 0.3;
const SOLID = queryGroups(Group.World), DOWN = { x: 0, y: -1, z: 0 };
const turn = (yaw: number) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
interface Measure { hits: string[]; /** highest solid surface under the body, above the feet if positive */ rise: number; indoors: string | null }
function measure(rig: Rig, at: Spot, yaw = 0, vehicle?: ArchetypeKey, radius = RADIUS): Measure {
  const [x, z] = at, g = rig.world.ground(x, z); assert.ok(g, 'no ground at ' + at.join());
  const owner = (c: RAPIER.Collider): string => rig.physics['info'].get(c.handle)!.owner!, hits = new Set<string>();
  const size = vehicle && ARCHETYPES[vehicle].size;
  const shape = size ? new RAPIER.Cuboid(size[1] / 2, Math.max(0.2, (size[2] - 0.44) / 2), size[0] / 2) : new RAPIER.Capsule(HALF, radius);
  const lift = shape instanceof RAPIER.Cuboid ? 0.44 + shape.halfExtents.y : STEP + HALF + RADIUS;
  rig.physics.refresh();
  rig.physics.world.intersectionsWithShape({ x, y: g.y + lift, z }, turn(yaw), shape, (c) => { hits.add(owner(c)); return true; }, undefined, SOLID);
  const ray = castSure(rig.physics.world, { x, y: g.y + 0.52, z }, DOWN, 30, false, SOLID), b = rig.world.buildingAt(x, z);
  return { hits: [...hits].sort(), rise: ray ? 0.52 - ray.timeOfImpact : -Infinity, indoors: b?.owner === 'city' && g.y < b.roofY - 0.3 ? b.id : null };
}
/** What is wrong with a place, in words, or null. */
function trouble(m: Measure): string | null {
  const bad = [...(m.hits.length ? ['inside ' + m.hits.join(', ')] : []), ...(m.rise > LEVEL ? ['feet ' + m.rise.toFixed(2) + ' m below the surface'] : m.rise < -LEVEL ? ['feet ' + (-m.rise).toFixed(2) + ' m above the surface'] : []), ...(m.indoors ? ['closed building ' + m.indoors] : [])];
  return bad.length ? bad.join('; ') : null;
}
/** Puts the real character down as the game does, lets it settle and walks it a few steps in eight directions. */
function escape(rig: Rig, [x, z]: Spot): { settled: boolean; drift: number; ways: number } {
  const { physics, s } = rig, position = { x, y: rig.world.ground(x, z)!.y + 0.02, z };
  const id = s.entities.spawn(EntityKind.Player, { archetype: 'player', authority: 'physics', position });
  physics.createCharacter(id, position, 0); const c = physics.character(id)!;
  const run = (ticks: number, moveX = 0, moveZ = 0): void => { for (let i = 0; i < ticks; i++) { c.setInput({ moveX, moveZ, sprint: false, jump: false, crouch: false }); physics.tick(FIXED_DT); } };
  try {
    run(40); const p = { ...c.position() }, settled = c.grounded, drift = Math.hypot(p.x - x, p.z - z); let ways = 0;
    for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4; c.teleport(p, 0); run(50, Math.sin(a), Math.cos(a)); const q = c.position(); if (Math.hypot(q.x - p.x, q.z - p.z) > 1) ways++; }
    return { settled, drift, ways };
  } finally { physics.remove(id); s.entities.despawn(id); }
}
// ---- tests

const HAVE = existsSync(join(ROOT, 'data/world.json')) && existsSync(join(ROOT, 'data/nav.bin')), skip = HAVE || process.env.W30_DATA !== undefined ? false : 'the map is not in this copy: set W30_DATA';
let rig: Rig, trees: readonly { x: number; z: number }[] = [], spawns: Spawn[] = [], coverage: Record<string, number> = {};
before(async () => {
  if (skip) return;
  assert.ok(HAVE, 'W30_DATA has no data/world.json and data/nav.bin');
  await RAPIER.init();
  rig = createRig();
  const meshes = await addPlaces(rig), city = addCity(rig); trees = city.trees; rig.physics.refresh();
  spawns = [...missionSpawns(rig.world), ...eventSpawns()];
  coverage = { missions: missionFiles.length, spawns: spawns.length, meshes, chunks: city.chunks, posts: city.posts, colliders: rig.physics.world.colliders.len() };
}, { timeout: 900_000 });
after(() => { rig?.physics.dispose(); });

test('every mission and event is looked at, and the solid world is complete', { skip }, (t) => {
  t.diagnostic(JSON.stringify(coverage));
  const refs = new Set(spawns.map((q) => q.ref)), events = content<Catalog>('events/world_events.json').events; assert.ok(missionFiles.length >= 207);
  for (const file of missionFiles) {
    const m = content<Mission>(file + '.json'); if (m.at === undefined) assert.ok(m.auto, m.id + ' has no start'); else assert.ok(refs.has(m.id + ' start'), m.id);
    for (const [id, c] of Object.entries(m.cast ?? {})) if (c.at !== 'player') assert.ok(refs.has(m.id + ' cast.' + id), m.id + ' ' + id);
  }
  const seen = new Set(spawns.map((q) => q.at.join())); for (const e of events) for (const [n, q] of Object.entries(e.spots)) assert.ok(seen.has(q.x + ',' + q.z), e.id + '.' + n);
  assert.ok(coverage.meshes >= 41 && coverage.chunks >= 168 && coverage.posts > 10_000 && coverage.colliders > 15_000, JSON.stringify(coverage));
});

test('the measurement sees trees, walls, buildings and raised ground, and nothing where nothing is', { skip }, () => {
  const { world, physics } = rig, some = trees.filter((q, i) => i % 40 === 0 && world.ground(q.x, q.z)); assert.ok(some.length > 50);
  for (const q of some) assert.match(trouble(measure(rig, [q.x, q.z])) ?? '', /world_impacts trees/, 'the tree at ' + q.x + ', ' + q.z);
  const house = world.buildings.find((b) => b.owner === 'city' && b.holes.length === 0 && world.buildingAt(b.ring.reduce((n, p) => n + p[0], 0) / b.ring.length, b.ring.reduce((n, p) => n + p[1], 0) / b.ring.length)?.id === b.id)!;
  assert.match(trouble(measure(rig, [house.ring.reduce((n, p) => n + p[0], 0) / house.ring.length, house.ring.reduce((n, p) => n + p[1], 0) / house.ring.length])) ?? '', new RegExp('closed building ' + house.id));
  const open: Spot = [-393.5, 735.7], y = world.ground(...open)!.y, box = (x: number, top: number, bottom = top - 1): void => { physics.addStatic('test', { shape: 'box', half: { x: 1, y: (top - bottom) / 2, z: 1 } }, { x: open[0] + x, y: y + (top + bottom) / 2, z: open[1] }, 0, 'stone'); };
  const look = (vehicle?: ArchetypeKey): string | null => { const r = trouble(measure(rig, open, 0, vehicle)); physics.removeOwner('test'); physics.refresh(); return r; };
  assert.equal(look(), null); assert.equal(look('sedan'), null);
  box(1.2, 2, 0); assert.equal(look(), 'inside test'); box(1.3, 2, 0); assert.equal(look(), null); box(1.8, 2, 0); assert.equal(look('sedan'), 'inside test');
  box(0, 0.2); assert.equal(look(), null, 'a kerb is no obstacle'); box(0, 0.35); assert.equal(look(), 'feet 0.35 m below the surface');
  assert.equal(look(), null); const free = escape(rig, open); assert.ok(free.settled && free.ways === 8, JSON.stringify(free));
  for (const [x, z] of [[1.4, 0], [-1.4, 0], [0, 1.4], [0, -1.4]]) physics.addStatic('test', { shape: 'box', half: { x: 1, y: 1, z: 1 } }, { x: open[0] + x, y: y + 1, z: open[1] + z }, 0, 'stone');
  assert.equal(escape(rig, open).ways, 0, 'four walls hold the player'); assert.equal(look(), null);
});

test('no start, person, vehicle, destination or item of any mission or event is inside something solid, under the pavement or in the air', { skip }, () => {
  const rows = spawns.map((q) => { const m = measure(rig, q.at, q.yaw, q.vehicle); return { ...q, ...m, trouble: trouble(m) }; });
  if (process.env.W30_SPAWN_REPORT) writeFileSync(process.env.W30_SPAWN_REPORT, JSON.stringify({ coverage, rows }, null, 1));
  assert.deepEqual(rows.filter((q) => q.trouble !== null).map((q) => q.ref + ' [' + q.at.join(', ') + '] ' + (q.vehicle ?? 'person') + ': ' + q.trouble), []);
});

test('the player lands on the ground at every start and can walk away from it', { skip }, () => {
  const bad: string[] = [], places = spawns.filter((q) => / (start$|.*\.place\.to$)/.test(q.ref)); assert.ok(places.length >= 206);
  for (const q of places) { const e = escape(rig, q.at); if (!e.settled || e.drift > 0.1 || e.ways < 3) bad.push(q.ref + ' [' + q.at.join(', ') + '] ' + JSON.stringify(e)); }
  assert.deepEqual(bad, []);
});

test('no mission starts inside one of its own people or vehicles', { skip }, () => {
  const bad: string[] = [];
  for (const file of missionFiles) {
    const m = content<Mission>(file + '.json'); if (!isSpot(m.at)) continue;
    for (const q of spawns) {
      const id = q.ref.match(/ cast\.([^.]+)$/)?.[1]; if (!q.ref.startsWith(m.id + ' ') || !id || m.cast![id].later || m.cast![id].solid === false) continue;
      if (m.steps[0].enter?.some((a) => a.seat === id)) continue; // The player sits in it from the first moment on.
      const dx = m.at[0] - q.at[0], dz = m.at[1] - q.at[1], [l, w] = q.vehicle ? ARCHETYPES[q.vehicle].size : [0.52, 0.52], along = Math.abs(dx * Math.sin(q.yaw) + dz * Math.cos(q.yaw)), across = Math.abs(dx * Math.cos(q.yaw) - dz * Math.sin(q.yaw));
      if (Math.hypot(Math.max(0, along - l / 2), Math.max(0, across - w / 2)) < RADIUS) bad.push(m.id + ' starts inside ' + id);
    }
  }
  assert.deepEqual(bad, []);
});

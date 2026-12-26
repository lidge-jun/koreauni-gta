/**
 * node --test tests/audit/full_traversal_audit.test.ts
 * W30_DATA is the unpacked deployment root (data/, assets/), or use public/.
 * For a public mirror, extract assets/shops-*.js survey literals into
 * data/shops.json as an array. Use original manifest paths for decompressed
 * .bin, medice GLBs, site JSON and city/fonts, with their lane manifests.
 * W30_REPORT selects an external JSON output (.gz for gzip). W30_MUTATE=1
 * runs the isolated mutation suite as well. Tests never fetch remote assets.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshStandardNodeMaterial, PerspectiveCamera, Scene, Texture } from 'three/webgpu';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import { createSave } from '../../src/app/save.ts';
import { buildChunk, chunkRange, withSurveyed } from '../../src/city/chunk.ts';
import { CityIndex, cityData } from '../../src/city/core/data.ts';
import { joinSurveys } from '../../src/city/shops/record.ts';
import { FONT_FILES, type FontName, OutlineFont } from '../../src/city/signs/font.ts';
import { ARCHETYPES, type ArchetypeKey } from '../../src/contracts/archetypes.ts';
import type { AssetEntry, AssetPort } from '../../src/contracts/assets.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import { FIXED_DT, type ModuleFactory, type Services } from '../../src/contracts/loop.ts';
import type { Vec3 } from '../../src/contracts/math.ts';
import { yawOf } from '../../src/contracts/math.ts';
import { NavEdgeFlag, NAV_NODE_WORDS, NAV_EDGE_WORDS } from '../../src/contracts/nav.ts';
import { centreOf } from '../../src/gameplay/activities/common.ts';
import { IceGrid } from '../../src/gameplay/activities/ice.ts';
import { PICKUP_HUBS, DROP_SPOTS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { TAXI_STOPS } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { JOB_SPOTS } from '../../src/gameplay/campus_jobs/catalog.ts';
import { createCampusJobs, campusJobsOf } from '../../src/gameplay/campus_jobs/module.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/catalog.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/catalog.ts';
import { STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { Game } from '../../src/gameplay/game.ts';
import { createNpcInteractions, npcInteractionsOf } from '../../src/gameplay/npc_interactions/module.ts';
import { createModule, Detector, SafePoints } from '../../src/gameplay/stuck_recovery/index.ts';
import { createInput } from '../../src/input/keyboard.ts';
import type { Character } from '../../src/physics/character.ts';
import { Physics } from '../../src/physics/module.ts';
import { castSure, Group, queryGroups, insideRing } from '../../src/physics/static.ts';
import { toWorld } from '../../src/places/anam_subway_craft/layout.ts';
import { site as gate } from '../../src/places/campus/generated/main_gate.ts';
import { toGame } from '../../src/places/campus/landmark.ts';
import { EXIT_SITES } from '../../src/places/anam_subway_craft/sites.ts';
import { STANDS } from '../../src/places/chamsari_life/sites.ts';
import { STANDS as STATUES } from '../../src/places/tripo_heroes/sites.ts';
import { Grid, KINDS } from '../../src/places/world_impacts/kinds.ts';
import { planLayout } from '../../src/places/world_impacts/layout.ts';
import { Solids } from '../../src/places/world_impacts/solids.ts';
import { LANDMARKS } from '../../src/world/landmarks.ts';
import { createWorld } from '../../src/world/world.ts';

const cache = '/tmp/w30_traversal_audit_data';
const root = resolve(process.env.W30_DATA ?? (existsSync(cache + '/data/world.json') ? cache : 'public'));
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const sha = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');
function bytes(file: string) {
  const raw = readFileSync(join(root, file));
  return Uint8Array.from(raw[0] === 31 && raw[1] === 139 ? gunzipSync(raw) : raw);
}

function setup() {
  const nav = bytes('data/nav.bin'), data = bytes('data/world.json');
  const world = createWorld(JSON.parse(new TextDecoder().decode(data)), nav.buffer);
  const input = createInput(), entities = createEntityStore(), hud = emptyHud(), random = createRandom(30);
  const s = {
    world, entities, hud, input: input.port, scene: new Scene(), camera: new PerspectiveCamera(),
    events: createEventBus((where, err) => assert.fail(where + String(err))),
    quality: createQuality('low'), environment: createEnvironment().port, random: random.stream,
    materials: { get: () => new MeshStandardNodeMaterial(), variant: () => new MeshStandardNodeMaterial() },
  } as unknown as Services;
  Object.assign(s, { places: createPlaces(() => s, (where, err) => assert.fail(where + String(err))).registry });
  const physics = new Physics(s);
  s.physics = physics;
  return { s, world, physics, input, entities, hud, hashes: { world: sha(data), nav: sha(nav) } };
}

type Rig = ReturnType<typeof setup>;

/** Only image pixels are omitted. Collision bytes, shell/pavement data and
 * GLBs containing 'col' meshes must be present and match the manifest. */
async function loadPlaces({ s, physics }: Rig) {
  const entries: AssetEntry[] = globSync('assets/**/manifest.json', { cwd: root }).flatMap(path => {
    const file = json(join(root, path));
    return file.assets ?? file;
  });
  const byId = new Map(entries.map(e => [e.id, e]));
  const collisions = entries.filter(e => /collision\.bin$/.test(e.url));
  const loaded = new Set<string>(), sources = new Map<string, string>();
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const assets: AssetPort = {
    entry(id) { const a = byId.get(id); assert.ok(a, id); return a; },
    all: () => entries, has: id => byId.has(id), release() {},
    async load<T>(id: string): Promise<T> {
      const a = byId.get(id);
      if (a?.type === 'texture' || a?.type === 'ktx2' || /^(city\.scan|env\.scans)\./.test(id)) return new Texture() as T;
      assert.ok(a, id);
      const raw = bytes(a.url);
      assert.equal(sha(raw), a.sha256, id);
      loaded.add(id);
      if (a.type === 'glb') return await gltf.parseAsync(raw.buffer, '') as T;
      if (a.type === 'json') return JSON.parse(new TextDecoder().decode(raw));
      assert.equal(a.type, 'bin');
      return raw.buffer as T;
    },
  };
  Object.assign(s, { assets });
  const paths = globSync('src/places/*/module.ts').sort();
  const modules = new Map<string, ModuleFactory>();
  // Vite resolves import.meta.glob for the two worker entry points. The audit
  // runs their collision-producing layout synchronously below.
  const server = await (await import('vite')).createServer({ configFile: false, server: { middlewareMode: true, watch: null }, optimizeDeps: { noDiscovery: true } });
  try {
    for (const path of paths) {
      const m = readFileSync(path, 'utf8').includes('import.meta.glob')
        ? await server.ssrLoadModule('/' + path) : await import('../../' + path);
      assert.equal(typeof m.createModule, 'function', path);
      modules.set(path.split('/')[2], m.createModule);
    }
  } finally { await server.close(); }

  const producers = new Set(globSync('src/places/*/*.ts').filter(file =>
    /\.addStatic\(|\.places\.register\(|\.registerFloor\(/.test(readFileSync(file, 'utf8'))).map(file => file.split('/')[2]));
  const order = [...readFileSync('src/app/modules.ts', 'utf8').matchAll(/from '\.\.\/places\/([^/]+)\/module.ts'/g)].map(m => m[1]);
  assert.deepEqual(new Set(order), new Set(modules.keys()));
  let lane = '';
  const add = physics.addStatic.bind(physics);
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  physics.addStatic = (owner, shape, pos, yaw, surface) => {
    sources.set(owner, 'src/places/' + lane + '/module.ts');
    return add(owner, shape, pos, yaw, surface);
  };
  for (lane of ['medice', ...order.filter(l => l !== 'medice')]) {
    if (!producers.has(lane) || lane === 'world_impacts') continue;
    const medical = lane === 'medice';
    // The ice rink constructs a scoreboard canvas but never paints in init.
    if (medical) Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({}) } });
    try {
      await modules.get(lane)!(s).init();
      if (medical) for (const site of s.places.all()) await site.load('exterior');
    } catch (err) { console.error(lane); throw err; }
    finally {
      if (medical) {
        if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
        else Reflect.deleteProperty(globalThis, 'document');
      }
    }
  }
  physics.addStatic = add;
  assert.ok(collisions.length >= 41);
  assert.deepEqual(collisions.filter(c => !loaded.has(c.id)), []);
  for (const c of collisions) sources.set(c.id.replace(/[._]collision$/, ''), c.url);
  for (const p of s.places.all()) {
    const bin = collisions.find(c => c.id.endsWith('.' + p.id + '.collision'));
    if (bin && !sources.has(p.id)) sources.set(p.id, bin.url);
  }
  for (const id of ['hospital', 'rink']) sources.set('medice-' + id, 'assets/medice/' + id + '.near.glb');
  // The view anchor is defined by the site, not by its collision asset.
  sources.set(gate.id, 'src/places/campus/generated/main_gate.ts');
  return { modules: modules.size, producers: [...producers], sources, collisions: collisions.map(c => c.url) };
}

function loadCity({ world, physics, s }: Rig) {
  const surveys = join(root, 'data/shops.json');
  const files = existsSync(surveys) ? json(surveys) : globSync('assets-src/city/shops/*.json').map(json);
  assert.ok(files.length >= 6, 'unpacked shop surveys required');
  const index = new CityIndex(withSurveyed(cityData(world, joinSurveys(files))));
  const fonts = new Map((Object.keys(FONT_FILES) as FontName[]).map(k => [k, new OutlineFont(bytes('assets/city/fonts/' + FONT_FILES[k]).buffer)]));
  const range = chunkRange(index);
  let chunks = 0;
  for (let i = range.x0; i <= range.x1; i++) for (let j = range.z0; j <= range.z1; j++) {
    const chunk = buildChunk(index, i, j, 0, fonts);
    if (process.env.W30_VERBOSE && chunks % 16 === 0) console.log('chunk', chunks, i, j);
    // The collision mesh is already in world space.
    for (const part of [chunk.walkway, ...chunk.extra]) if (part) {
      physics.addStatic('city ' + chunk.key, { shape: 'trimesh', ...part }, { x: 0, y: 0, z: 0 }, 0, part === chunk.walkway ? 'sidewalk' : 'stone');
    }
    chunks++;
  }
  // Solids normally unloads behind the player. Retain one copy of each
  // streamed owner to query the entire map together.
  const layout = planLayout(index, [...STANDS, ...STATUES].map(q => [q.x, q.z]));
  const things = layout.props.map((p, id) => ({ ...p, id, state: 'up' as const, since: 0, held: false }));
  const expected = layout.trees.length + things.filter(t => KINDS[t.kind].solid).length;
  const owners = new Set<string>();
  const add = physics.addStatic.bind(physics);
  const solids = new Solids({ ...s, physics: { ...s.physics,
    addStatic(owner, spec, p, yaw, surface) {
      const key = owner + '/' + p.x + '/' + p.z;
      if (owners.has(key)) return 0;
      owners.add(key);
      return add(owner, spec, p, yaw, surface);
    },
    removeOwner() { /* retain all cells */ },
  } } as Services, new Grid(layout.trees), new Grid(things));
  for (let i = range.x0 * 2; i <= range.x1 * 2 + 2; i++) for (let j = range.z0 * 2; j <= range.z1 * 2 + 2; j++) solids.update(i * 64, j * 64);
  assert.equal(owners.size, expected);
  return { chunks, posts: expected };
}

type Spot = readonly [number, number];
type Point = { file: string; id: string; at: Spot; y?: number; vehicle?: string; yaw?: number };
function destinations(rig: Rig) {
  const points: Point[] = [], relative: string[] = [];
  const put = (file: string, id: string, at: Spot, vehicle?: string, yaw?: number, y?: number) => {
    assert.ok(Array.isArray(at) && at.length === 2 && at.every(Number.isFinite), file + '#' + id);
    points.push({ file, id, at, vehicle, yaw, y });
  };
  for (const [id, a] of Object.entries(LANDMARKS)) put('src/world/landmarks.ts', id, [a.x, a.z], a.mode === 'drive' ? 'sedan' : undefined, a.yaw);
  for (const a of STOPS) put('src/gameplay/campus_shuttle_travel/catalog.ts', a.id, a.at);
  for (const a of TAXI_STOPS) put('src/gameplay/anam_taxi_dispatch/catalog.ts', a.id, a.at, 'taxi', a.yaw);
  for (const a of SPORT_SPOTS) put('src/gameplay/campus_sports/catalog.ts', a.kind, a.at);
  for (const a of QUIZ_SPOTS) put('src/gameplay/campus_quiz/catalog.ts', a.id, a.at);
  for (const a of JOB_SPOTS) put('src/gameplay/campus_jobs/catalog.ts', a.id, a.at);
  for (const a of COURSES) put('src/gameplay/campus_running_club/catalog.ts', a.id, a.start);
  for (const a of [...PICKUP_HUBS, ...DROP_SPOTS]) put('src/gameplay/anam_delivery_express/catalog.ts', a.id, a.at);
  const file = 'public/content/map.json', map = json(file);
  for (const a of map.travel) for (const b of a.stops) put(file, a.id + '/' + b.id, b.at);
  const facing = (p: Spot, range: number, drivable = true) => {
    const h = rig.world.nearestRoad(p[0], p[1], { drivable, maxDistance: range });
    return h ? yawOf(h.tangent.x, h.tangent.z) : 0;
  };
  for (const a of map.homes) put(file, 'home/' + a.id, a.at);
  for (const a of map.rides) put(file, 'ride/' + a.id, a.at, a.type, facing(a.at, 40, false));
  for (const a of [...map.kiosks, ...map.goods.filter((g: { key: string }) => g.key === 'own.hatchback')]) {
    const car = a.key === 'own.hatchback';
    const road = rig.world.nearestRoad(a.at[0], a.at[1], { drivable: true, mainComponentOnly: car, maxDistance: car ? 60 : 45 });
    if (road) put(file, 'call/' + a.id, [road.point.x, road.point.z], car ? 'hatchback' : 'resurfacer', yawOf(road.tangent.x, road.tangent.z));
  }
  for (const id of ['hospital', 'office']) put(file, id, map[id].at);
  const intro = 'public/content/opening.json';
  for (const a of json(intro).steps) {
    if (a.spawn) put(intro, 'spawn', a.spawn);
    if (a.vehicleAt) put(intro, 'vehicle', a.vehicleAt, a.vehicle, facing(a.vehicleAt, 20));
    if (a.to) put(intro, a.type, a.to);
  }
  for (const file of ['public/content/activities.json', 'public/content/ku_activities.json']) {
    const list = json(file);
    for (const a of list.activities ?? list) {
      const p = a.params;
      put(file, a.id, a.at, a.kind === 'shuttle' ? 'shuttle' : p.car, a.yaw);
      if (p.vehicleAt || p.spawnAt) put(file, a.id + '/vehicle', p.vehicleAt ?? p.spawnAt, p.vehicle, p.spawnYaw ?? a.yaw);
      if (p.bay) put(file, 'bay', p.bay, 'ambulance', p.bayYaw);
      if (a.kind === 'resurfacer') {
        const ice = rig.s.places.all().flatMap(p => p.floors).find(f => f.surface === 'ice')!;
        const start = new IceGrid(ice.ring).find(...ice.ring[0], false)!;
        const [cx, cz] = centreOf(ice.ring);
        put(file, 'ice/start', start, 'resurfacer', yawOf(cx - start[0], cz - start[1]), ice.y);
        let ax = 0, az = 0, longest = 0;
        ice.ring.forEach(([x, z], i, ring) => {
          const [u, v] = ring[(i + 1) % ring.length], d = Math.hypot(u - x, v - z);
          if (d > longest) { longest = d; ax = (u - x) / d; az = (v - z) / d; }
        });
        put(file, 'hockey/start', [cx - 4 * ax - 2 * az, cz - 4 * az + 2 * ax], undefined, yawOf(ax, az), ice.y);
      }
      if (a.kind === 'pool') {
        const water = rig.s.places.all().flatMap(p => p.floors).find(f => f.surface === 'water');
        if (!water) continue; // pool.blocked() also refuses entry without a registered water floor.
        const [x, z] = centreOf(water.ring);
        let r = Math.max(...water.ring.map(([u, v]) => Math.hypot(x - u, z - v))) * 0.75;
        while (r > 0.5 && !insideRing(x + r, z, water.ring)) r *= 0.8;
        put(file, 'pool/start', [x + (r > 0.5 ? r : 0), z], undefined, 0, water.y);

      }
    }
  }
  const events = 'public/content/events/world_events.json';
  for (const event of json(events).events) for (const [key, q] of Object.entries(event.spots) as [string, Vec3][]) {
    put(events, event.id + '/' + key, [q.x, q.z], undefined, undefined, q.y);
  }
  for (const event of json(events).events) {
    for (const op of event.steps) if (op.do === 'drive') {
      const q = event.spots[op.at], face = event.spots[op.face];
      put(events, event.id + '/drive', [q.x, q.z], op.vehicle, yawOf(face.x - q.x, face.z - q.z));
    }
  }
  let missions = 0, starts = 0;
  for (const file of globSync('public/content/{story,side}/*.json').sort()) {
    if (file.endsWith('/index.json')) continue;
    const mission = json(file);
    missions++;
    if (mission.at) { put(file, mission.id, mission.at); starts++; }
    else assert.ok(mission.auto, file);
    const record = (id: string, at: Spot | string, type?: string, yaw?: number) => {
      if (typeof at === 'string') {
        if (at.startsWith('@')) at = mission.places[at.slice(1)];
        else if (at.startsWith('#')) {
          const p = LANDMARKS[at.slice(1) as keyof typeof LANDMARKS];
          at = [p.x, p.z];
        } else { relative.push(file + '#' + id + '=' + at); return; }
      }
      put(file, id, at as Spot, ARCHETYPES[type as ArchetypeKey]?.kind === EntityKind.Vehicle ? type : undefined, yaw ?? facing(at as Spot, 25));
    };
    for (const id in mission.cast) {
      const c = mission.cast[id];
      record('cast/' + id, c.at, c.type, c.yaw);
    }
    function scan(node: unknown, path: string): void {
      if (!node || typeof node !== 'object') return;
      for (const [key, value] of Object.entries(node)) {
        if (key === 'place' && value?.to) record(path + '/place', value.to);
        scan(value, path + '/' + key);
      }
    }
    scan(mission, '');
  }
  return { points, relative, missions, starts };
}

type Severity = 'P0' | 'P1' | 'P2';
type Finding = {
  level: Severity; issue: string; ref: string; file: string; owner: string;
  x: number; y: number; z: number; terrain: number; ground: number | null; support: number | null;
};
const down = { x: 0, y: -1, z: 0 };
const foot = new RAPIER.Capsule(0.41, 0.28);
const turn = (yaw: number) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });

function audit(rig: Rig, places: Awaited<ReturnType<typeof loadPlaces>>) {
  const { world, physics } = rig, nav = world.nav, findings: Finding[] = [];
  const totals = { routes: 0, walk: 0, drive: 0, stairs: 0, bridge: 0, tunnel: 0, grade: 0, floors: 0, doors: 0, samples: 0 };
  const severity = { P0: 0, P1: 0, P2: 0 };
  const causes: Record<string, number> = {};
  const owner = (c: RAPIER.Collider) => physics['info'].get(c.handle)!.owner!;
  const source = (id: string) => id.startsWith('city ') ? 'src/city/chunk.ts'
    : id.startsWith('world_impacts') ? 'src/places/world_impacts/solids.ts'
    : places.sources.get(id) ?? (id === 'bounds' ? 'src/physics/module.ts' : 'data/world.json');
  // Physics.build creates one collider per generic building in world order.
  const generic = world.buildings.filter(b => b.owner === 'city');
  const ids = new Map<number, string>();
  for (const [handle, meta] of physics['info']) if (meta.owner === 'city') ids.set(handle, generic[ids.size].id);
  assert.equal(ids.size, generic.length);
  const walk = queryGroups(Group.World), drive = queryGroups(Group.World | Group.Bounds);
  const car = new RAPIER.Cuboid(0.93, 0.5, 2.45);
  const spots = destinations(rig);
  function probe(ref: string, x: number, z: number, yaw = 0, vehicle?: string, expected?: number, file = 'data/world.json') {
    totals.samples++;
    const terrain = world.terrainHeight(x, z);
    const g = world.ground(x, z, expected);
    const y = expected ?? g?.y ?? terrain;
    assert.ok(Number.isFinite(x + y + z), ref);
    const ray = castSure(physics.world, { x, y: y + 0.52, z }, down, 30, false, walk);
    const support = ray ? y + 0.52 - ray.timeOfImpact : null;
    const ground = g?.y ?? null;
    const add = (level: Severity, issue: string, id: string, cause = source(id)) => {
      findings.push({ level, issue, ref, file: cause, owner: id, x, y, z, terrain, ground, support });
    };
    if (ground === null) add('P2', 'no-query-floor', 'terrain', file);
    else if (Math.abs(ground - terrain) > 0.3) add('P2', 'terrain-delta', g!.placeId ?? 'terrain');
    const building = world.buildingAt(x, z);
    if (building?.owner === 'city' && y < building.roofY - 0.3) add('P1', 'closed-footprint', building.id);
    if (support === null) add('P0', 'no-support-30m', g?.placeId ?? 'terrain', g?.placeId ? source(g.placeId) : file);
    else if (Math.abs(support - y) > 0.3) {
      add('P1', y > support ? 'drop' : 'buried', ids.get(ray!.collider.handle) ?? owner(ray!.collider));
    }
    const size = vehicle && vehicle !== 'sedan' ? ARCHETYPES[vehicle as ArchetypeKey]?.size : null;
    const shape = size ? new RAPIER.Cuboid(size[1] / 2, Math.max(0.2, (size[2] - 0.44) / 2), size[0] / 2) : vehicle ? car : foot;
    const dy = vehicle ? 0.44 + (shape as RAPIER.Cuboid).halfExtents.y : 1.05;
    let seen: Set<string> | undefined;
    physics.world.intersectionsWithShape({ x, y: y + dy, z }, turn(yaw), shape, c => {
      const id = ids.get(c.handle) ?? owner(c);
      if (!seen) seen = new Set();
      if (!seen.has(id)) {
        seen.add(id);
        const slope = id === 'terrain' || id.startsWith('city ');
        add(slope ? 'P2' : 'P1', vehicle ? 'vehicle-overlap' : 'body-overlap', id);
      }
      return true;
    }, undefined, vehicle ? drive : walk);
    return y;
  }
  function line(ref: string, ax: number, az: number, bx: number, bz: number, vehicle = false) {
    const dx = bx - ax, dz = bz - az, yaw = Math.atan2(-dx, -dz);
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.4));
    for (let i = 0; i <= steps; i++) probe(ref, ax + dx * (i / steps), az + dz * (i / steps), yaw, vehicle ? 'sedan' : undefined);
  }
  for (let i = 0; i < nav.edgeCount; i++) {
    const e = i * NAV_EDGE_WORDS, flags = nav.edgesU[e + 5];
    const a = nav.edgesU[e] * NAV_NODE_WORDS, b = nav.edgesU[e + 1] * NAV_NODE_WORDS;
    const f = nav.nodesF;
    assert.ok((flags & (NavEdgeFlag.Walk | NavEdgeFlag.Drive)) !== 0);
    const road = world.roads[nav.edgesU[e + 7]];
    const ref = 'data/nav.bin#' + i + '/' + (road?.id ?? 'link');
    if (flags & NavEdgeFlag.Walk) { line(ref + '/walk', f[a], f[a + 2], f[b], f[b + 2]); totals.walk++; }
    if (flags & NavEdgeFlag.Drive) { line(ref + '/drive', f[a], f[a + 2], f[b], f[b + 2], true); totals.drive++; }
  }
  // Inspect every height-field cell independently of the graph. Only query
  // changes and missing floors need a second test with a character volume.
  const t = world.terrain;
  let cells = 0;
  for (let ix = 0; ix < t.nx - 1; ix++) for (let iz = 0; iz < t.nz - 1; iz++) {
    const x = t.x0 + (ix + 0.5) * t.step, z = t.z0 + (iz + 0.5) * t.step;
    const floor = world.ground(x, z);
    if (!floor || Math.abs(floor.y - world.terrainHeight(x, z)) > 0.3) probe('cell/' + ix + '/' + iz, x, z);
    cells++;
  }
  for (const hole of world.holes) {
    const xs = hole.ring.map(p => p[0]), zs = hole.ring.map(p => p[1]);
    const endX = Math.max(...xs), endZ = Math.max(...zs);
    for (let x = Math.min(...xs); x <= endX; x++) for (let z = Math.min(...zs); z <= endZ; z++) {
      if (insideRing(x, z, hole.ring)) probe('opening/' + hole.id, x, z);
    }
  }
  for (const road of world.roads) {
    if (road.kind === 'steps') totals.stairs++;
    if (road.bridge) totals.bridge++;
    if (road.tunnel) totals.tunnel++;
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1], b = road.points[i];
      const grade = Math.abs(b.y - a.y) > 0.08 * Math.hypot(a.x - b.x, a.z - b.z);
      if (grade) totals.grade++;
      if (grade || road.kind === 'steps' || road.bridge || road.tunnel)
        line('data/world.json#' + road.id + '/' + i, a.x, a.z, b.x, b.z);
    }
  }
  const checkpoints: Record<string, Vec3> = {};
  for (const site of EXIT_SITES) {
    const f = site.stairs;
    for (const u of [-0.55, 0, 0.55]) line(site.id, ...toWorld(f, u, -0.5), ...toWorld(f, u, 5));
    checkpoints[site.id] = { x: f.x, y: probe(site.id, f.x, f.z), z: f.z };
  }
  for (const p of world.points) if (p.kind === 'subway_entrance') probe('subway/' + p.ref, p.position.x, p.position.z);
  for (const place of rig.s.places.all()) {
    for (const a of place.anchors) {
      const p = a.position, ref = place.id + '/' + a.kind + '/' + a.id;
      probe(ref, p.x, p.z, a.yaw, a.kind === 'vehicleSpawn' ? 'sedan' : undefined, p.y, source(place.id));
      if (a.kind === 'door') {
        totals.doors++;
        for (let i = -4; i <= 4; i++) probe(ref, p.x + Math.sin(a.yaw) * i * 0.35, p.z + Math.cos(a.yaw) * i * 0.35, a.yaw, undefined, p.y);
      }
    }
    for (const floor of place.floors) {
      const r = floor.ring;
      let x = 0, z = 0;
      for (const q of r) { x += q[0] / r.length; z += q[1] / r.length; }
      if (!insideRing(x, z, r)) [x, z] = r[0];
      probe(place.id + '/floor/' + floor.id, x, z, 0, undefined, floor.y, source(place.id));
      totals.floors++;
    }
  }
  const hubs: Record<string, Spot> = {
    정문: [0, 0], 중앙광장: [-60, -45], 민주광장: [-111, 97], 하나스퀘어: [-716, 372],
    애기능: [-638.51, 478.47], 참살이길: [-415, 410], 안암오거리: [-393.5, 735.7],
    법후: [-98.5, -399], 안암병원: [-660, 207], 화정체육관: TAXI_STOPS.find(a => a.id === 'hwajeong')!.at,
    녹지운동장: [-805, -351],
  };
  for (const [label, [x, z]] of Object.entries(hubs)) {
    const y = probe(label, x, z);
    checkpoints[label] = { x, y, z };
  }
  const routes: Record<string, number> = {};
  for (const [key, p] of Object.entries(checkpoints)) for (const mode of ['walk', 'drive'] as const) {
    if (key === '정문') continue;
    const route = world.route(checkpoints['정문'], p, mode);
    const ref = 'route/' + key + '/' + mode;
    routes[ref] = route?.length ?? 0;
    if (!route) continue;
    totals.routes++;
    // The graph itself was probed above. Also test the connection to each destination.
    const last = route.at(-1)!;
    if (mode === 'walk') line(ref, last.x, last.z, p.x, p.z);
  }
  for (const p of spots.points) {
    const [x, z] = p.at;
    const y = probe(p.file + '#' + p.id, x, z, p.yaw, p.vehicle, p.y, p.file);
    checkpoints[p.file + '#' + p.id] = { x, y, z };
    if (p.id === 'pool' && !rig.s.places.all().some(p => p.floors.some(f => f.surface === 'water'))) {
      findings.push({ level: 'P1', issue: 'missing-pool-floor', ref: p.file + '#pool', file: 'src/gameplay/activities/campus.ts',
        owner: 'central_plaza', x, y, z, terrain: world.terrainHeight(x, z), ground: world.ground(x, z)?.y ?? null, support: physics.raycast({ x, y: y + 1, z }, down, 3)?.point.y ?? null });
    }
  }
  // A vertical ray can miss a seam narrower than the character. Reproduce
  // each possible void with the real controller before calling it a P0.
  const replays = new Map<string, { fall: number; rescued: boolean }>();
  for (const f of findings) if (f.issue === 'no-support-30m') {
    const key = [f.x, f.y, f.z].join(',');
    let outcome = replays.get(key);
    if (!outcome) {
      const position = { x: f.x, y: f.y + 0.02, z: f.z };
      const id = rig.entities.spawn(EntityKind.Player, { archetype: 'player', authority: 'physics', position });
      const walker = physics.createCharacter(id, position, 0), before = physics.stats.rescued;
      let fall = 0;
      for (let tick = 0; tick < 90 && physics.stats.rescued === before; tick++) {
        physics.tick(FIXED_DT);
        fall = Math.max(fall, f.y - rig.entities.get(id)!.position.y);
        if (tick > 12 && walker.grounded) break;
      }
      outcome = { fall, rescued: physics.stats.rescued > before };
      physics.remove(id); rig.entities.despawn(id); replays.set(key, outcome);
    }
    if (!outcome.rescued && outcome.fall < 3) f.level = outcome.fall > 0.3 ? 'P1' : 'P2';
  }
  for (const f of findings) { severity[f.level]++; causes[f.issue] = (causes[f.issue] ?? 0) + 1; }
  return { totals, cells, severity, causes, routes, replays: Object.fromEntries(replays), missions: spots.missions, starts: spots.starts, destinations: spots.points.length,
    relative: spots.relative, checkpoints, findings };
}

// Direct placement may start underneath a deck. Record the height seen
// from above separately, then replay the exact failing placement with the
// module enabled. Keep every city and landmark collider active.
async function verifyEscapes(rig: Rig, findings: Finding[]) {
  const { physics, hud, s, entities } = rig;
  const recovery = createModule(s);
  await recovery.init();
  hud.screen = 'playing';
  const escapes = [];
  for (const f of findings) {
    if (f.level !== 'P0') continue;
    const top = Math.max(f.terrain, f.y) + 2.5;
    const surface = physics.raycast({ x: f.x, y: top, z: f.z }, down, 30);
    const position = { x: f.x, y: f.y + 0.02, z: f.z };
    const id = entities.spawn(EntityKind.Player, { archetype: 'player', authority: 'physics', position });
    const walker = physics.createCharacter(id, position, 0), before = physics.stats.rescued;
    recovery.reset!(30);
    for (let tick = 1; tick <= 100; tick++) {
      physics.tick(FIXED_DT);
      recovery.tick!.resolve!({ tick, dt: FIXED_DT, timeS: tick * FIXED_DT });
    }
    const rescued = physics.stats.rescued - before;
    const ok = rescued === 0 && hud.toasts.length === 1 && walker.grounded;
    escapes.push({ ref: f.ref, x: f.x, y: f.y, z: f.z, fromAbove: surface?.point.y ?? null,
      ok, rescued, grounded: walker.grounded, notifications: hud.toasts.length, destination: { ...(walker as Character).position() } });
    physics.remove(id); entities.despawn(id);
  }
  recovery.dispose();
  return escapes;
}

test('deployment cross-audit', async () => {
  await RAPIER.init();
  const rig = setup();
  try {
    const places = await loadPlaces(rig);
    const city = loadCity(rig);
    rig.physics.refresh();
    const report = audit(rig, places);
    const { findings, checkpoints, replays, routes, ...summary } = report;
    const escapes = await verifyEscapes(rig, findings);
    const recovered = escapes.filter(e => e.ok).length;
    const coverage = { ...city, modules: places.modules, places: rig.s.places.all().length, collisions: places.collisions.length,
      edges: rig.world.nav.edgeCount, nodes: rig.world.nav.nodeCount, colliders: rig.physics.world.colliders.len() };
    console.log(JSON.stringify({ coverage, recovered, ...summary }));
    if (process.env.W30_REPORT) {
      const method = {
        units: 'm', spacing: { edges: 0.4, openings: 1 }, grade: 0.08, tolerance: 0.3,
        walk: 'Rapier capsule radius 0.28 m, step clearance 0.36 m',
        drive: 'Oriented 4.90 × 1.86 m sedan or specified vehicle, clearance 0.44 m',
        P0: 'Missing support and character dropped at least 3 m or triggered engine rescue',
        P1: 'Clearance, footprint, support height or required activity floor needs review',
        P2: 'Terrain vs registered floor, slope contact or seam. May be intentional',
        counts: 'Observations include both directions, shared nodes and different modes. They are not distinct bugs.',
        coordinates: 'x,y,z are the sampled feet or vehicle origin. support is the first physical surface below y + 0.52 m.',
      };
      const data = JSON.stringify({ method, hashes: rig.hashes, coverage, collisions: places.collisions, recovered, escapes, ...report });
      writeFileSync(process.env.W30_REPORT, process.env.W30_REPORT.endsWith('.gz') ? gzipSync(data) : data);
    }
    assert.equal(escapes.length, summary.severity.P0);
    assert.deepEqual(escapes.filter(e => !e.ok), []);
    assert.equal(summary.cells, 353 * 430);
    assert.ok(coverage.modules >= 70);
    assert.equal(coverage.edges, 40151);
    assert.equal(coverage.chunks, 168);
    assert.equal(coverage.collisions, 41);
    assert.equal(coverage.posts, 10508);
    assert.equal(coverage.places, 43);
    assert.equal(summary.totals.walk, 36796);
    assert.equal(summary.totals.drive, 18856);
    assert.ok(summary.totals.floors >= 2003);
    assert.equal(summary.totals.doors, 52);
    assert.ok(summary.totals.samples > 960000);
    assert.equal(summary.missions, 207);
    assert.equal(Object.keys(routes).length, 40);
    assert.ok(summary.totals.routes >= 35);
    assert.ok(Object.keys(replays).length > 0);
    assert.ok(findings.some(f => f.ref === 'main_gate/view/main_gate.view_axis' && f.level === 'P0'));
    assert.equal(summary.severity.P0 + summary.severity.P1 + summary.severity.P2, findings.length);
    for (const f of findings) if (f.level === 'P0') {
      const run = replays[[f.x, f.y, f.z].join(',')];
      assert.ok(run && (run.rescued || run.fall >= 3));
    }
    assert.equal(coverage.nodes, 19263);
    assert.equal(summary.starts, summary.missions - 1);
    assert.equal(EXIT_SITES.length, 10);
    assert.equal(summary.destinations, 1335);
    assert.ok(summary.causes['terrain-delta'] > 0 && summary.causes['closed-footprint'] > 0);
    assert.ok(summary.causes['vehicle-overlap'] > 0 && summary.causes['body-overlap'] > 0);
    assert.ok(EXIT_SITES.every(site => Number.isFinite(checkpoints[site.id].y)));
    assert.equal(summary.totals.bridge, 21);
    assert.equal(summary.totals.tunnel, 18);
    assert.equal(summary.totals.stairs, 183);
    assert.ok(findings.every(f => f.file && f.ref && Number.isFinite(f.x + f.y + f.z)));
  } finally { rig.physics.dispose(); }
});

/** Exercise the production controller and the same resolve order as app/main.ts. */
async function player(driving = false) {
  await RAPIER.init();
  const rig = setup(), { s, world, entities, physics, hud, input } = rig;
  const x = -393.5, z = 735.7, at = { x, y: world.terrainHeight(x, z) + 0.1, z };
  const id = entities.spawn(EntityKind.Player, { authority: driving ? 'script' : 'physics', archetype: 'player', position: at });
  const body = driving ? entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'sedan', position: at }) : id;
  const me = entities.get(id)!, e = entities.get(body)!;
  if (driving) {
    entities.mutate(id, 'script', p => { p.vehicle = body; });
    physics.createVehicle(body, 'sedan', at, 0);
    s.input.setContext('vehicle');
  } else physics.createCharacter(id, at, 0);
  const recovery = createModule(s);
  hud.screen = 'playing';
  await recovery.init();
  let tick = 0;
  const advance = (ticks: number, simulate = false) => {
    for (let i = 0; i < ticks; i++) {
      input.sample();
      if (simulate) physics.tick(FIXED_DT);
      recovery.tick!.resolve!({ tick: ++tick, dt: FIXED_DT, timeS: tick * FIXED_DT });
    }
  };
  const wall = (distance: number) => {
    physics.addStatic('test wall', { shape: 'box', half: { x: 4, y: 2, z: 0.1 } },
      { x, y: at.y + 1, z: z - distance }, 0, 'stone');
    physics.refresh();
  };
  const dispose = () => { recovery.dispose(); physics.dispose(); };
  return { ...rig, e, me, advance, wall, at, recovery, dispose };
}

test('recovery: real fall returns to a grounded sample, clears momentum and expires one toast', async t => {
  const r = await player(); t.after(r.dispose);
  const { e, physics, at, hud, advance } = r;
  advance(40, true);
  const c = physics.character(e.id)!;
  assert.equal(c.grounded, true);
  assert.equal(r.recovery.frame, undefined);
  c.teleport({ x: at.x + 4, y: at.y - 2.6, z: at.z }, 0);
  advance(1, true);
  assert.equal(physics.stats.rescued, 0);
  assert.equal(hud.toasts.length, 1);
  assert.ok(Math.abs(c.position().x - at.x) < 0.04);
  assert.equal(e.velocity.y, 0);
  advance(190, true);
  assert.equal(hud.toasts.length, 0);
  assert.equal(c.grounded, true);
  assert.equal(r.s.scene.children.length, 0);
});

test('recovery: held movement against a Rapier wall must stall for four seconds', async t => {
  const r = await player(); t.after(r.dispose);
  const { physics, e, s, at, advance } = r;
  r.wall(4);
  const c = physics.character(e.id)!;
  advance(36, true);
  s.input.inject('moveForward', 1, 600);
  c.setInput({ moveX: 0, moveZ: -1, jump: false, sprint: false, crouch: false });
  advance(240, true);
  assert.equal(s.hud.toasts.length, 0);
  assert.ok(e.position.z < at.z - 3);
  const blocked = e.position.z;
  for (let n = 0; n < 120 && !s.hud.toasts.length; n++) advance(1, true);
  assert.equal(s.hud.toasts.length, 1);
  assert.ok(e.position.z > blocked + 1.4);
  assert.ok(Math.abs(c.position().z - e.position.z) < 0.01);
  advance(240, true);
  assert.equal(s.hud.toasts.length, 0);
});

test('recovery: no motion without a nearby obstacle, slow travel and cancelled input never trigger', async t => {
  const r = await player(); t.after(r.dispose);
  r.s.input.inject('moveForward', 1, 1600);
  r.advance(550);
  assert.deepEqual(r.e.position, r.at);
  r.wall(0.45);
  r.s.input.inject('moveBack', 1, 500);
  r.advance(500);
  assert.equal(r.hud.toasts.length, 0);
  const d = new Detector();
  for (let i = 0; i < 600; i++) {
    r.e.position.x += 0.003;
    assert.equal(d.step(r.e, FIXED_DT, true, false, false), null);
  }
});

test('recovery: seated, subtitle, cutscene, paused, downed and script-owned players are protected even below terrain', async t => {
  const r = await player(); t.after(r.dispose);
  const { me, hud, s, entities, advance } = r;
  s.input.inject('moveForward', 1, 3000);
  me.position.y -= 5;
  const y = me.position.y;
  me.tags.add('seated'); advance(360); me.tags.delete('seated');
  hud.subtitle = { text: '대화', speaker: '학생', untilTick: 1000 }; advance(360); hud.subtitle = null;
  me.tags.add('cutscene'); advance(360); me.tags.delete('cutscene');
  hud.screen = 'paused'; advance(360); hud.screen = 'playing';
  entities.mutate(me.id, 'script', p => { p.downedS = 4; }); advance(360);
  entities.mutate(me.id, 'script', p => { p.downedS = 0; });
  entities.setAuthority(me.id, 'script'); advance(360);
  assert.equal(me.position.y, y);
  assert.equal(hud.toasts.length, 0);
  entities.setAuthority(me.id, 'physics');
  advance(1);
  assert.ok(me.position.y > y + 3);
  assert.equal(hud.toasts.length, 1);
});

test('recovery: legitimate underground floors are not void, stale and occupied samples are rejected', async t => {
  const r = await player(); t.after(r.dispose);
  const { e, at, s, physics } = r;
  const y = at.y - 6;
  const unregister = s.world.registerFloor('basement', { id: 'B2', y, surface: 'indoor', ceilingY: y + 3,
    ring: [[at.x - 2, at.z - 2], [at.x + 2, at.z - 2], [at.x + 2, at.z + 2], [at.x - 2, at.z + 2]] });
  e.position.y = y;
  r.advance(360);
  assert.equal(r.hud.toasts.length, 0);
  assert.equal(e.position.y, y);
  unregister();
  const safe = new SafePoints();
  safe.remember(at, 0, false);
  physics.addStatic('new wall', { shape: 'box', half: { x: 0.6, y: 1, z: 0.6 } }, { ...at, y: at.y + 1 }, 0, 'stone');
  assert.ok(safe.find(s, e, false, true));
  assert.ok(Math.hypot(safe.target.x - at.x, safe.target.z - at.z) > 0.9);
  assert.equal(r.world.nav.nodesF.some((v, i, f) => i % NAV_NODE_WORDS === 0 && v === safe.target.x && f[i + 2] === safe.target.z), true);
});

test('recovery: parked, braking and handbrake waits beside a wall never trigger, sustained throttle does', async t => {
  const r = await player(true); t.after(r.dispose);
  const { s, advance, hud, physics, me, e, at } = r;
  r.wall(2.58);
  advance(360);
  s.input.inject('brake', 1, 360); advance(360);
  s.input.inject('throttle', 1, 900);
  s.input.inject('handbrake', 1, 360); advance(360);
  assert.equal(hud.toasts.length, 0);
  advance(239);
  assert.equal(hud.toasts.length, 0);
  advance(3);
  assert.equal(hud.toasts.length, 1);
  assert.ok(Math.hypot(at.x - e.position.x, at.z - e.position.z) >= 4);
  assert.deepEqual(me.position, e.position);
  assert.ok(Math.abs(physics.vehicle(e.id)!.body.translation().x - e.position.x) < 0.01);
});

test('recovery: an inverted vehicle is righted on a drive node, reset discards history', async t => {
  const r = await player(true); t.after(r.dispose);
  const { e, me, entities, physics, hud, advance, world } = r;
  const v = physics.vehicle(e.id)!;
  v.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
  entities.mutate(e.id, 'physics', p => { p.roll = Math.PI; });
  advance(120);
  assert.equal(hud.toasts.length, 0);
  advance(40);
  assert.equal(hud.toasts.length, 1);
  assert.equal(e.roll, 0);
  assert.ok(Math.abs(v.body.rotation().z) < 0.2);
  assert.deepEqual(me.position, e.position);
  assert.ok(world.nav.nodesF.some((x, i, f) => i % 8 === 0 && x === e.position.x && f[i + 2] === e.position.z && !!(world.nav.nodesU[i + 3] & 8)));
  r.recovery.reset!(31);
  assert.equal(hud.toasts.length, 0);
  e.position.y -= 6;
  advance(1);
  assert.equal(hud.toasts.length, 1);
});

test('wiring: git applies the patch once and registers recovery between gameplay and player resolution', () => {
  const patch = 'patches/w30_stuck_recovery_wiring.patch';
  const original = readFileSync('src/app/modules.ts', 'utf8');
  if (!original.includes('stuckRecovery')) {
    execFileSync('git', ['apply', '--check', patch]);
  } else {
    assert.match(original, /import \{ createModule as stuckRecovery \} from '\.\.\/gameplay\/stuck_recovery\/index\.ts';/);
    assert.match(original, /gameplay, .*campusLostAndFound, stuckRecovery, city,/);
  }
  const lines = readFileSync(patch, 'utf8').split('\n').filter(x => /^\+[^+]/.test(x)).join('\n');
  assert.match(lines, /import \{ createModule as stuckRecovery \} from '..\/gameplay\/stuck_recovery\/index.ts'/);
  assert.match(lines, /gameplay, .*campusLostAndFound, stuckRecovery, city,/);
  assert.equal(lines.match(/\bstuckRecovery\b/g)?.length, 2);
});

test('recovery: actual NPC panel without a subtitle and flight camera both suppress stalls', async t => {
  const r = await player(); t.after(r.dispose);
  const { s, me, advance } = r;
  const store = new Map<string, string>();
  Object.assign(s, { sim: createEmptySim(), save: createSave({ getItem: k => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, v); }, removeItem: k => { store.delete(k); } }) });
  const npc = createNpcInteractions(s, { headless: true });
  await npc.init();
  const buddy = s.entities.spawn(EntityKind.Ped, { archetype: 'studentA', position: { ...me.position, x: me.position.x + 1 } });
  const talk = npcInteractionsOf(s)!.talk;
  assert.ok(talk.openTalk(buddy));
  me.position.y -= 5;
  const low = me.position.y;
  advance(300);
  assert.equal(me.position.y, low);
  talk.close(); npc.dispose();
  const game = new Game(s, { activities: json('public/content/activities.json'), map: json('public/content/map.json'),
    opening: json('public/content/opening.json'), missions: [] });
  const jobs = createCampusJobs(s, { headless: true });
  await jobs.init();
  campusJobsOf(s)!.jobs.attach(game);
  game.opening.view = { x: 0, y: 40, z: 0, tx: 0, ty: 0, tz: 0 };
  advance(300);
  assert.equal(me.position.y, low);
  game.opening.view = null;
  game.voice.tick(600, s.hud);
  advance(1);
  assert.ok(me.position.y > low + 3);
  game.voice.tick(601, s.hud);
  assert.equal(s.hud.toasts.length, 1);
  jobs.dispose(); game.dispose();
});

// Opt in with W30_MUTATE=1. Load one altered production source at a time in
// an isolated child. Only an assertion failure in the selected test counts.
if (process.env.W30_MUTATE === '1') {
  const changes = [
    ['safe_point', 'p.y >= s.world.terrainHeight(p.x, p.z) - 1.5', 'true', 'real fall'],
    ['detector', 'inverted ? 2.5 : 4', 'inverted ? 2.5 : 0.5', 'held movement'],
    ['module', "me.tags.has('seated')", 'false', 'seated, subtitle'],
    ['module', 's.hud.subtitle ||', 'false ||', 'seated, subtitle'],
    ['module', 'npc?.talk.activeSession', 'false', 'actual NPC'],
    ['module', 'game.opening.view', 'false', 'actual NPC'],
    ['detector', "input.value('handbrake') < 0.1", 'true', 'parked, braking'],
    ['module', 'up < 0.25', 'false', 'an inverted vehicle'],
    ['module', '!points.obstructed(s, body, driving)', 'false', 'no motion without'],
    ['safe_point', 's.world.ground(p.x, p.z, p.y)', 'null', 'legitimate underground'],
    ['safe_point', 'floor.y <= p.y + 0.08', 'true', 'nominal floor'],
  ];
  for (const [file, before, after, pattern] of changes) test('mutation: ' + before, () => {
    const url = new URL('../../src/gameplay/stuck_recovery/' + file + '.ts', import.meta.url);
    const text = readFileSync(url, 'utf8');
    assert.equal(text.split(before).length, 2);
    const hook = `
      import { registerHooks } from 'node:module';
      import { readFileSync } from 'node:fs';
      registerHooks({ load(url, context, next) {
        if (url !== ${JSON.stringify(url.href)}) return next(url, context);
        return { shortCircuit:true, format:'module-typescript',
          source:readFileSync(new URL(url),'utf8').replace(${JSON.stringify(before)},${JSON.stringify(after)}) };
      } });
    `;
    const { NODE_TEST_CONTEXT, ...env } = process.env;
    const child = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(hook),
      '--test', '--test-reporter=tap', '--test-name-pattern', pattern, fileURLToPath(import.meta.url)],
    { encoding: 'utf8', env: { ...env, W30_MUTATE: '0' } });
    assert.equal(child.status, 1, child.stdout + child.stderr);
    assert.match(child.stdout, /not ok \d+ - recovery:/);
    assert.match(child.stdout, /ERR_ASSERTION/);
    assert.match(child.stdout, /# fail 1\b/);
  });
}

test('recovery: Rapier sedan pushed into a static barrier regains room to drive', async t => {
  const r = await player(true); t.after(r.dispose);
  const car = r.physics.vehicle(r.e.id)!;
  r.wall(7);
  r.advance(40, true);
  r.s.input.inject('throttle', 1, 750);
  car.setInput({ throttle: 1, brake: 0, handbrake: false, steer: 0 });
  let closest = Infinity;
  for (let i = 0; i < 720 && !r.hud.toasts.length; i++) {
    r.advance(1, true);
    closest = Math.min(closest, r.e.position.z);
  }
  assert.ok(closest < r.at.z - 3);
  assert.equal(r.hud.toasts.length, 1);
  assert.equal(car.speed, 0);
  assert.equal(r.e.roll, 0);
  assert.ok(Math.hypot(r.e.position.x - r.at.x, r.e.position.z - closest) >= 3.95);
  assert.deepEqual(r.e.position, r.me.position);
});

test('recovery: a grounded player takes no geometry queries or render work on the normal path', async t => {
  const r = await player(); t.after(r.dispose);
  r.advance(40, true);
  assert.equal(r.physics.character(r.me.id)!.grounded, true);
  const unexpected = (): never => assert.fail('query during ordinary contact');
  r.world.ground = unexpected;
  r.physics.raycast = unexpected;
  r.physics.sphereCast = unexpected;
  r.advance(3600);
  assert.equal(r.s.scene.children.length, 0);
  assert.equal(r.hud.toasts.length, 0);
});

test('recovery: a fall at the deployed gate view anchor is caught before the engine rescue', async t => {
  const r = await player(); t.after(r.dispose);
  const view = gate.anchors.find(a => a.id === 'main_gate.view_axis')!;
  const [x, z] = toGame(gate, view.position[0], view.position[2]);
  const position = { x, y: gate.origin[1] + view.position[1], z };
  assert.equal(r.world.ground(x, z, position.y), null);
  const c = r.physics.character(r.e.id)!;
  c.teleport(position, 0);
  r.advance(100, true);
  assert.equal(r.hud.toasts.length, 1);
  assert.equal(r.physics.stats.rescued, 0);
  assert.ok(c.grounded);
  const at = c.position();
  assert.ok(Math.abs(r.world.terrainHeight(at.x, at.z) - at.y) < 0.2);
});

test('recovery: a nominal floor cannot mask a fall below the 3 m engine threshold', async t => {
  const r = await player(); t.after(r.dispose);
  const { e, at, physics, world } = r;
  const y = at.y - 4;
  world.registerFloor('basement', { id: 'gap', y, surface: 'indoor', ceilingY: y + 3,
    ring: [[at.x - 2, at.z - 2], [at.x + 2, at.z - 2], [at.x + 2, at.z + 2], [at.x - 2, at.z + 2]] });
  assert.equal(world.ground(at.x, at.z, y - 0.2)?.y, y);
  physics.character(e.id)!.teleport({ ...at, y: y + 0.02 }, 0);
  r.advance(90, true);
  assert.equal(physics.stats.rescued, 0);
  assert.equal(r.hud.toasts.length, 1);
  assert.ok(physics.character(e.id)!.grounded);
});

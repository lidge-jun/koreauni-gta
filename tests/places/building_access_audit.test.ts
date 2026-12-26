import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { Group, Mesh, MeshBasicMaterial } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { BuildingInfo, FloorSpec, Surface } from '../../src/contracts/world.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';
import { readCollision, toGame } from '../../src/places/anam_interiors/site.ts';
import { createLandmark as createAnamLandmark } from '../../src/places/anam_interiors/place.ts';
import { SITES as ANAM_SITES } from '../../src/places/anam_interiors/sites.ts';
import { site as ANAM_BAKERY } from '../../src/places/anam_front_district/generated/anam_bakery.ts';
import { site as CHAMSARI_KARAOKE } from '../../src/places/anam_front_district/generated/chamsari_karaoke.ts';
import { HOUSES } from '../../src/places/beophu_district/generated/houses.ts';
import { DOOR_WALKER_KINDS } from '../../src/places/beophu_district/module.ts';
import { site as BUSINESS_MAIN } from '../../src/places/biz_inchon/generated/business_main.ts';
import { site as HYUNDAI_MOTOR } from '../../src/places/biz_inchon/generated/hyundai_motor.ts';
import { site as INCHON_HALL } from '../../src/places/biz_inchon/generated/inchon_hall.ts';
import { SITES as GATE_SITES } from '../../src/places/campus_gates/sites.ts';
import { site as HANA_SQUARE } from '../../src/places/hana_sci/generated/hana_square.ts';
import { site as SCIENCE_LIBRARY } from '../../src/places/hana_sci/generated/science_library.ts';
import { SITES as HOSPITAL_SITES } from '../../src/places/hospital_district/generated/district.ts';
import { site as HUMANITIES_HALL } from '../../src/places/humanities_hall/generated/humanities_hall.ts';
import { HALLS } from '../../src/places/media_jeonggyeong/module.ts';
import { site as PIVILLE } from '../../src/places/piville/generated/piville.ts';
import { site as CENTRAL_LIBRARY } from '../../src/places/posco_lib/generated/central_library.ts';
import { site as LG_POSCO } from '../../src/places/posco_lib/generated/lg_posco.ts';
import { site as SAMSUNG_CENTENNIAL } from '../../src/places/sk_samsung/generated/samsung_centennial.ts';
import { site as SK_FUTURE } from '../../src/places/sk_samsung/generated/sk_future.ts';
import { createLandmark } from '../../src/places/sk_samsung/landmark.ts';
import { rig } from '../physics/fixture.ts';
import type { Rig } from '../physics/fixture.ts';

const HAS_PUBLIC = existsSync('public/data/world.json');
const DATA = HAS_PUBLIC ? 'public' : '/tmp/w30_building_access_data';
const DATA_DIR = HAS_PUBLIC ? 'public/data' : DATA;
const bytes = (path: string): ArrayBuffer => {
  const b = readFileSync(path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const worldFile = JSON.parse(readFileSync(`${DATA_DIR}/world.json`, 'utf8')) as WorldFile;
const deployment = createWorld(worldFile, bytes(`${DATA_DIR}/nav.bin`));

interface RawFloor { id: string; y: number; surface: string; ring: readonly (readonly number[])[]; ceilingY: number }
interface RawSite {
  id: string; origin: readonly number[]; yaw?: number; floors: readonly RawFloor[];
  anchors?: readonly { id: string; kind: string; position: readonly number[]; yaw: number }[];
  buildingIds?: readonly string[]; buildings?: readonly string[]; building?: string; doors?: readonly { at: readonly number[] }[];
}
interface AuditSite {
  id: string; raw: RawSite; collision: string; local: boolean; buildings: readonly string[];
}

const site = (raw: RawSite, collision: string, local = true, buildings: readonly string[] = raw.buildingIds ?? raw.buildings ?? (raw.building ? [raw.building] : [])): AuditSite => ({ id: raw.id, raw, collision, local, buildings });
const ANAM = ANAM_SITES.map((s) => site(s, `assets/landmarks/anam_interiors/${s.id}/collision.bin`));
const FRONT = [
  site(ANAM_BAKERY, 'assets/landmarks/anam_front_district/anam_bakery.collision.bin'),
  site(CHAMSARI_KARAOKE, 'assets/landmarks/anam_front_district/chamsari_karaoke.collision.bin'),
];
const BEOPHU = HOUSES.map((s) => site(s, `assets/landmarks/beophu_district/${s.key}_collision.bin`, false, [s.building]));
const BIZ = [BUSINESS_MAIN, HYUNDAI_MOTOR, INCHON_HALL].map((s) => site(s, `assets/landmarks/biz_inchon/${s.id}/collision.bin`));
const GATES = GATE_SITES.map((s) => site(s, `assets/landmarks/campus_gates/${s.id}/collision.bin`));
const HANA = [HANA_SQUARE, SCIENCE_LIBRARY].map((s) => site(s, `assets/landmarks/hana_sci/${s.id}/collision.bin`));
const HOSPITAL = HOSPITAL_SITES.map((s) => site(s, `assets/landmarks/hospital_district/${s.id}/collision.bin`));
const MEDIA = HALLS.map((s) => site(s.site, `assets/landmarks/media_jeonggyeong/${s.folder}/collision.bin`));
const ALL: readonly AuditSite[] = [
  ...ANAM, ...FRONT, ...BEOPHU, ...BIZ, ...GATES, ...HANA, ...HOSPITAL, ...MEDIA,
  site(HUMANITIES_HALL, 'assets/landmarks/humanities_hall/collision.bin'),
  site(PIVILLE, 'assets/landmarks/piville/collision.bin'),
  site(CENTRAL_LIBRARY, 'assets/landmarks/posco_lib/central_library/collision.bin'),
  site(LG_POSCO, 'assets/landmarks/posco_lib/lg_posco/collision.bin'),
  site(SK_FUTURE, 'assets/landmarks/sk_samsung/sk_future/collision.bin'),
  site(SAMSUNG_CENTENNIAL, 'assets/landmarks/sk_samsung/samsung_centennial/collision.bin'),
];

const framePoint = (s: AuditSite, x: number, z: number): [number, number] => s.local ? toGame({ ...s.raw, yaw: s.raw.yaw ?? 0 }, x, z) : [x, z];
const floorSpec = (s: AuditSite, f: RawFloor): FloorSpec => ({
  id: `${s.id}.${f.id}`,
  y: s.local ? f.y + s.raw.origin[1]! : f.y,
  surface: f.surface as Surface,
  ceilingY: s.local ? f.ceilingY + s.raw.origin[1]! : f.ceilingY,
  ring: f.ring.map((p) => framePoint(s, p[0]!, p[1]!)),
});
const centre = (ring: readonly (readonly number[])[]): [number, number] => [
  ring.reduce((n, p) => n + p[0]!, 0) / ring.length,
  ring.reduce((n, p) => n + p[1]!, 0) / ring.length,
];
const floorCandidates = (ring: readonly (readonly number[])[]): [number, number][] => {
  const out: [number, number][] = [centre(ring)];
  for (let i = 1; i + 1 < ring.length; i++) out.push([
    (ring[0]![0]! + ring[i]![0]! + ring[i + 1]![0]!) / 3,
    (ring[0]![1]! + ring[i]![1]! + ring[i + 1]![1]!) / 3,
  ]);
  return out;
};

let rigged: Rig;
let world = deployment;
before(async () => {
  const buildings = new Set(ALL.flatMap((s) => s.buildings));
  world = {
    ...deployment,
    buildings: deployment.buildings.map((b): BuildingInfo => buildings.has(b.id) ? { ...b, owner: 'place' } : b),
  };
  rigged = await rig(world);
  for (const s of ALL) {
    const c = readCollision(bytes(`${DATA}/${s.collision}`));
    assert.ok(c.indices.length > 0, `${s.id} collision has no triangles`);
    rigged.physics.addStatic(`w30.${s.id}`, { shape: 'trimesh', ...c }, {
      x: s.local ? s.raw.origin[0]! : 0,
      y: s.local ? s.raw.origin[1]! : 0,
      z: s.local ? s.raw.origin[2]! : 0,
    }, s.local ? (s.raw.yaw ?? 0) : 0, 'stone');
    for (const f of s.raw.floors) world.registerFloor(`w30.${s.id}`, floorSpec(s, f));
  }
  rigged.physics.refresh();
});
after(() => rigged.dispose());

test('deployment world and navigation data are the real published inputs', () => {
  assert.equal(worldFile.buildings.length, 3823);
  assert.equal(worldFile.points.length, 514);
  assert.ok(bytes(`${DATA_DIR}/nav.bin`).byteLength > 3_000_000);
  assert.ok(world.route({ x: -188.23, y: 0, z: 159.44 }, { x: -131.8, y: 0, z: 144.76 }, 'walk'));
});

test('every audited collision mesh is registered in Rapier and has finite indexed geometry', () => {
  assert.equal(ALL.length, 36);
  assert.equal(rigged.physics.stats.statics, ALL.length);
  for (const s of ALL) {
    const c = readCollision(bytes(`${DATA}/${s.collision}`));
    for (const n of c.vertices) assert.ok(Number.isFinite(n), `${s.id} has a non-finite vertex`);
    for (const i of c.indices) assert.ok(i < c.vertices.length / 3, `${s.id} has an out-of-range triangle index`);
  }
});

test('all indoor floors are discoverable from above at their deployed coordinates', () => {
  let indoor = 0;
  for (const s of ALL) for (const f of s.raw.floors) {
    if (f.surface !== 'indoor') continue;
    indoor++;
    const y = s.local ? f.y + s.raw.origin[1]! : f.y;
    const g = floorCandidates(f.ring).map(([x, z]) => { const [gx, gz] = framePoint(s, x, z); return world.ground(gx, gz, y + 0.05); }).find((q) => q?.surface === 'indoor' && q.y >= y - 0.03);
    assert.ok(g, `${s.id}.${f.id} has no indoor ground sample at ${y}`);
  }
  assert.ok(indoor >= 100, `${indoor} indoor floors audited`);
});

test('every door anchor has a walkable deployed surface at its height', () => {
  let doors = 0;
  for (const s of ALL) for (const a of s.raw.anchors ?? []) if (a.kind === 'door') {
    doors++;
    const y = s.local ? a.position[1]! + s.raw.origin[1]! : a.position[1]!;
    const g = [[0, 0], [0, -0.2], [0, 0.2], [-0.2, 0], [0.2, 0]].map(([dx, dz]) => {
      const [gx, gz] = framePoint(s, a.position[0]! + dx, a.position[2]! + dz);
      return world.ground(gx, gz, y + 0.45);
    }).find((q) => q !== null);
    assert.ok(g, `${s.id}.${a.id} has no deployed ground`);
    assert.ok(Number.isFinite(g?.y), `${s.id}.${a.id} ground is not finite`);
  }
  assert.ok(doors >= 30, `${doors} door anchors audited`);
});

test('SK Future front portal keeps a Rapier floor between the door and the lobby', async () => {
  const id = rigged.entities.playerId;
  const rescued = rigged.physics.stats.rescued;
  const services = rigged.services as unknown as { assets: { load<T>(id: string): Promise<T> } };
  services.assets = { load: async <T>(assetId: string): Promise<T> => bytes(`${DATA}/assets/landmarks/sk_samsung/sk_future/collision.bin`) as T };
  const landmark = createLandmark(rigged.services, {} as never, SK_FUTURE);
  await landmark.addCollision();
  const me = rigged.physics.createCharacter(id, { x: SK_FUTURE.origin[0]!, y: SK_FUTURE.origin[1]! - 1.08, z: SK_FUTURE.origin[2]! }, 0);
  const [sx, sz] = framePoint(site(SK_FUTURE, 'assets/landmarks/sk_samsung/sk_future/collision.bin'), 0, 5.2);
  me.teleport({ x: sx, y: SK_FUTURE.origin[1]! - 1.08, z: sz }, 0);
  me.setInput({ moveX: 0, moveZ: 0, sprint: false, jump: false, crouch: false });
  rigged.step(20);
  const [tx, tz] = framePoint(site(SK_FUTURE, 'assets/landmarks/sk_samsung/sk_future/collision.bin'), 0, -7);
  for (let i = 0; i < 2400; i++) {
    const p = rigged.entities.get(id)!.position, dx = tx - p.x, dz = tz - p.z, length = Math.hypot(dx, dz);
    if (length < 0.12) break;
    me.setInput({ moveX: dx / Math.max(length, 1), moveZ: dz / Math.max(length, 1), sprint: false, jump: false, crouch: false });
    rigged.step();
  }
  const p = rigged.entities.get(id)!.position;
  assert.equal(rigged.physics.stats.rescued, rescued, 'portal route fell out of the world');
  assert.ok(Math.hypot(p.x - tx, p.z - tz) < 0.5, `portal route stopped at ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`);
});

test('Anam interior door groups from the deployed GLBs move through a smooth opening transition', async () => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  for (const raw of ANAM_SITES) {
    const scene = new Group(), materials = {
      prepare: async () => {},
      resolve: (slot: string) => new MeshBasicMaterial({ name: slot }),
      drop: () => {},
    };
    const deployedDoors: { position: { x: number }; name: string }[] = [];
    const assets = {
      load: async <T>(id: string): Promise<T> => {
        const [, siteId, part] = id.split('.');
        const data = bytes(`${DATA}/assets/landmarks/anam_interiors/${siteId}/${part}.glb`);
        const gltf = await loader.parseAsync(data, '');
        if (part === 'lod0') gltf.scene.traverse((o) => { if (o.name.startsWith('doors')) deployedDoors.push(o); });
        return gltf as T;
      },
      release: () => {},
    };
    const services = {
      scene,
      assets,
      physics: { removeOwner: () => {} },
    } as unknown as import('../../src/contracts/loop.ts').Services;
    const live = createAnamLandmark(services, materials as never, raw, null);
    live.update(raw.origin[0]!, raw.origin[2]!);
    for (let i = 0; i < 30; i++) { await new Promise<void>((resolve) => setImmediate(resolve)); live.update(raw.origin[0]!, raw.origin[2]!); }
    const before = live.state().doorOpen;
    live.animate(0.1);
    const after = live.state().doorOpen;
    assert.ok(after > before, `${raw.id} did not start opening`);
    const start = deployedDoors.map((q) => q.position.x);
    for (let i = 0; i < 20; i++) live.animate(0.1);
    assert.ok(live.state().doorOpen > 0.99, `${raw.id} stopped at ${live.state().doorOpen}`);
    assert.ok(['memorial_418', 'anam_station'].includes(raw.id) || deployedDoors.some((q, i) => q.position.x !== start[i]), `${raw.id} has no moving deployed door group (${start.join(',')} -> ${deployedDoors.map((q) => q.position.x).join(',')})`);
    live.dispose();
  }
});

test('Beophu sliding doors react to every moving walker kind', () => {
  assert.deepEqual([...DOOR_WALKER_KINDS], [EntityKind.Player, EntityKind.Ped, EntityKind.Pursuer, EntityKind.Animal]);
});

test('Medice hospital and rink near GLBs expose real Rapier collision meshes and animated door parts', async () => {
  const medice = [
    { id: 'hospital', meta: 'hospital.site.json' },
    { id: 'rink', meta: 'rink.site.json' },
  ] as const;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let collisionMeshes = 0;
  for (const q of medice) {
    const meta = JSON.parse(readFileSync(`${HAS_PUBLIC ? 'public/assets/medice' : `${DATA}/medice`}/${q.meta}`, 'utf8')) as { origin: readonly number[]; yaw: number; doors: readonly { parts: readonly string[] }[] };
    const near = await loader.parseAsync(bytes(`${DATA}/assets/medice/${q.id}.near.glb`), '');
    near.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const name = String(o.userData.name ?? o.parent?.userData.name ?? o.name);
      if (!name.startsWith('col|')) return;
      const p = o.geometry.getAttribute('position'), vertices = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) vertices.set([p.getX(i), p.getY(i), p.getZ(i)], i * 3);
      const index = o.geometry.getIndex();
      assert.ok(index, `${q.id} collision mesh is not indexed`);
      rigged.physics.addStatic(`w30.medice.${q.id}.${name.slice(4)}`, { shape: 'trimesh', vertices, indices: Uint32Array.from(index.array) }, { x: meta.origin[0]!, y: 0, z: meta.origin[1]! }, meta.yaw, name.slice(4) as Surface);
      collisionMeshes++;
    });
    const interior = await loader.parseAsync(bytes(`${DATA}/assets/medice/${q.id}.int.glb`), '');
    for (const d of meta.doors) for (const part of d.parts) {
      const found = interior.scene.getObjectByName(part) ?? interior.scene.getObjectByName(`${part}|clear`);
      assert.ok(found || (() => { let hit = false; interior.scene.traverse((o) => { if (String(o.userData.name ?? o.name).startsWith(part + '|')) hit = true; }); return hit; })(), `${q.id} is missing ${part}`);
    }
  }
  rigged.physics.refresh();
  assert.equal(collisionMeshes, 8);
});

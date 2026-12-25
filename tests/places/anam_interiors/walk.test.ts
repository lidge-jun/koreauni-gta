import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import type { BuildingInfo } from '../../../src/contracts/world.ts';
import type { MoveProfile } from '../../../src/contracts/physics.ts';
import type { WorldFile } from '../../../src/world/data.ts';
import { createWorld } from '../../../src/world/world.ts';
import type { World } from '../../../src/world/world.ts';
import { BUILDING_IDS, SITES } from '../../../src/places/anam_interiors/sites.ts';
import { floorsOf, readCollision, toGame, toSite } from '../../../src/places/anam_interiors/site.ts';
import type { AnamSite } from '../../../src/places/anam_interiors/site.ts';
import { rig } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';

/** Walks on the real map, as it is after the merge, with the game's own Rapier world and character. Points are in the frame of a site: x, height, z. */
const at = (p: string): Buffer => readFileSync(new URL('../../../' + p, import.meta.url));
const bytes = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
type P3 = readonly [number, number, number];
type P2 = readonly [number, number];
const STILL = { moveX: 0, moveZ: 0, sprint: false, jump: false, crouch: false };
let r: Rig, world: World, site: AnamSite;
const use = (id: string): void => { site = SITES.find((s) => s.id === id)!; };
const ground = (x: number, z: number): number => world.terrainHeight(...toGame(site, x, z));

before(async () => {
  const file = JSON.parse(at('public/data/world.json').toString()) as WorldFile;
  const { holes } = JSON.parse(at('assets-src/landmarks/anam_interiors/ground/openings.json').toString()) as Pick<WorldFile, 'holes'>, ids = new Set(holes.map((h) => h.id));
  file.holes = [...file.holes.filter((h) => !ids.has(h.id)), ...holes];
  const real = createWorld(file, bytes(at('public/data/nav.bin'))), ours = new Set(BUILDING_IDS);
  world = { ...real, buildings: real.buildings.map((b): BuildingInfo => (ours.has(b.id) ? { ...b, owner: 'place' } : b)) };
  r = await rig(world);
  for (const s of SITES) {
    r.physics.addStatic('anam.' + s.id, { shape: 'trimesh', ...readCollision(bytes(at('public/assets/landmarks/anam_interiors/' + s.id + '/collision.bin'))) }, { x: s.origin[0]!, y: s.origin[1]!, z: s.origin[2]! }, s.yaw, 'stone');
    for (const f of floorsOf(s)) world.registerFloor(s.id, f);
  }
  r.physics.createCharacter(r.entities.playerId, { x: 0, y: 60, z: 0 }, 0);
});
after(() => { const n = r.physics.stats.rescued; r.dispose(); assert.equal(n, 0, 'nobody fell out of the world'); });

function walk(from: P3, ...to: P2[]): P3 {
  const id = r.entities.playerId, me = r.physics.character(id)!, [sx, sz] = toGame(site, from[0], from[2]);
  const here = (): P3 => { const p = r.entities.get(id)!.position, [x, z] = toSite(site, p.x, p.z); return [x, p.y, z]; };
  me.teleport({ x: sx, y: from[1] + 0.04, z: sz }, 0); me.setInput(STILL); r.step(15);
  for (const [x, z] of to) {
    const [gx, gz] = toGame(site, x, z);
    for (let i = 0; i < 2400; i++) {
      const p = r.entities.get(id)!.position, dx = gx - p.x, dz = gz - p.z, l = Math.hypot(dx, dz);
      if (l < 0.10) break;
      const v = Math.min(1, l / 0.6) / l;
      me.setInput({ ...STILL, moveX: dx * v, moveZ: dz * v }); r.step();
    }
  }
  me.setInput(STILL); r.step(20);
  return here();
}
const reached = (p: P3, q: P3, what: string): P3 => {
  assert.ok(Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.25 && Math.abs(p[1] - q[1]) < 0.12, what + ' ended at ' + p.map((v) => v.toFixed(2)).join(', ') + ' instead of ' + q.map((v) => v.toFixed(2)).join(', '));
  return p;
};

describe('student union', () => {
  const F1 = 7.48, F2 = 11.42, MID = 28.55;
  before(() => use('student_union'));
  test('from the road over the court through the front door into the hall and back', () => {
    const road = ground(MID, -8);
    reached(walk([MID, road, -8], [MID, -3], [MID, 3.4], [MID, 8.5]), [MID, F1, 8.5], 'front door');
    reached(walk([MID, F1, 8.5], [MID, 3.4], [MID, -3], [MID, -8]), [MID, road, -8], 'way out');
  });
  test('up the inner stair to the dining hall and down again', () => {
    const up = reached(walk([MID, F1, 8.5], [36.8, 10.0], [36.8, 12.4], [38.4, 12.4], [46, 12.4]), [46, F2, 12.4], 'stair');
    reached(walk(up, [38.4, 12.4], [36.8, 12.4], [36.8, 10.0], [MID, 8.5]), [MID, F1, 8.5], 'way down');
  });
  test('walls hold', () => assert.ok(walk([12, F1, -2], [12, 9])[2] < 2.4, 'closed bay of the front'));
});

describe('4.18 memorial hall', () => {
  const F = 5.35, HALL: P2 = [7.95, 14];
  before(() => use('memorial_418'));
  test('is a building of its own', () => assert.deepEqual([...site.buildingIds], ['435326230']));
  test('from the forecourt through the glass doors to the lobby and the exhibition', () => {
    const x = 13.93, y = ground(x, -4);
    reached(walk([x, y, -4], [x, 1], [x, 5.4]), [x, F, 5.4], 'glass doors');
    reached(walk([x, F, 5.4], [x, 1], [x, -4]), [x, y, -4], 'way out');
    const hall = reached(walk([x, F, 5.4], [HALL[0], 8.9], HALL), [HALL[0], F, HALL[1]], 'exhibition');
    reached(walk(hall, [HALL[0], 8.9], [x, 5.4]), [x, F, 5.4], 'back to the lobby');
  });
});

describe('Anam station', () => {
  const F = 6.8, P0 = 2.72;
  /** Mouth of the stair, direction down, middle of the stair, its foot, and where people come from. Houses stand close in front of 3 and 4, so their steps are climbed from the sidewalk beside them. */
  const exits = [[1, -45, 1, -13.6, -24.4, [-49.2, -13.6]], [2, 35.8, -1, -8.84, 22.9, [40, -8.84]], [3, 38.5, -1, 13.55, 22.9, [39.3, 9.8]], [4, -57.5, 1, 16.075, -36, [-58.3, 12.4]]] as const;
  before(() => use('anam_station'));
  for (const [k, mouth, way, z, foot, [x, zs]] of exits) test('entrance ' + k + ': from the street down to the concourse and up again', () => {
    const deck = site.floors.find((f) => f.id === 'deck' + k)!.y, y = ground(x, zs);
    const down = reached(walk([x, y, zs], [mouth - way * 0.8, z], [foot, z]), [foot, F, z], 'stair down');
    reached(walk(down, [mouth - way * 0.8, z]), [mouth - way * 0.8, deck, z], 'stair up');
    reached(walk([mouth - way * 0.8, deck, z], [x, zs]), [x, y, zs], 'steps to the street');
  });
  test('all four entrances meet in one concourse', () => {
    const p = reached(walk([-24.4, F, -13.6], [-22, -9], [-17, 2.4]), [-17, F, 2.4], 'from entrance 1');
    reached(walk(p, [-17, -7.5], [22, -7.5], [22.9, -8.84]), [22.9, F, -8.84], 'to entrance 2');
  });
  test('through a gate and down to the platform', () => {
    const paid = reached(walk([-17, F, 1.72], [-14, 1.72], [-8.6, 1.72]), [-8.6, F, 1.72], 'gate');
    reached(walk(paid, [-7, 2.3], [3.4, 2.3]), [3.4, P0, 2.3], 'platform stair');
    reached(walk([3.4, P0, 2.3], [-7, 2.3], [-8.6, 2.3]), [-8.6, F, 2.3], 'platform stair upwards');
  });
});

describe('shops of Chamsari-gil', () => {
  for (const [id, door, floor, stops] of [
    ['shop_cu', 6.15, 5.10, [[7.3, 1.8], [7.3, 6.3], [4.4, 6.3]]],
    ['shop_waffle', 6.18, 6.0, [[6.18, 1.6], [4.4, 5.6]]],
    ['shop_bunsik', 6.35, 7.62, [[6.0, 1.2], [5.8, 5.0]]],
  ] as [string, number, number, P2[]][]) test(id + ': through the door and out again', () => {
    use(id);
    const x = door, y = ground(x, -2.6), last = stops.at(-1)!;
    const inside = reached(walk([x, y, -2.6], [x, 0.4], ...stops), [last[0], floor, last[1]], 'way in');
    reached(walk(inside, ...stops.toReversed(), [x, 0.4], [x, -2.6]), [x, y, -2.6], 'way out');
  });
});

test('skates and the tiger get into every building', () => {
  const me = r.physics.character(r.entities.playerId)!;
  try {
    for (const p of ['skate', 'tiger'] as MoveProfile[]) for (const [id, x, z] of [['student_union', 28.55, 4], ['memorial_418', 13.93, 4], ['shop_cu', 6.15, 1.4], ['shop_waffle', 6.18, 1.4], ['shop_bunsik', 6.35, 1.0]] as const) {
      use(id); me.setProfile(p);
      const q = walk([x, ground(x, -3), -3], [x, z]);
      assert.ok(Math.abs(q[0] - x) < 0.6 && q[2] > z - 0.4, p + ' at ' + id + ' stops at ' + q.map((v) => v.toFixed(2)).join(', '));
    }
  } finally { me.setProfile('foot'); }
});

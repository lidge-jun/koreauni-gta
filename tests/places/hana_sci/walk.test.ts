import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import type { BuildingInfo } from '../../../src/contracts/world.ts';
import type { MoveProfile } from '../../../src/contracts/physics.ts';
import type { WorldFile } from '../../../src/world/data.ts';
import { createWorld } from '../../../src/world/world.ts';
import type { World } from '../../../src/world/world.ts';
import { SITES } from '../../../src/places/hana_sci/sites.ts';
import { floorsOf, readCollision, toGame, toSite } from '../../../src/places/hana_sci/site.ts';
import { rig, seeded } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';

/**
 * Walks on the real map with the game's own Rapier world and character. Points are in the site frame: x, z and the height of the floor.
 * The map runs twice: with the openings of ground/holes.json, as after the merge, and as it is in public/data today.
 */
const at = (p: string): Buffer => readFileSync(new URL('../../../' + p, import.meta.url));
const bytes = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const site = SITES[0], ours = new Set(SITES.flatMap((s) => s.buildingIds));
type P3 = readonly [number, number, number];
const STILL = { moveX: 0, moveZ: 0, sprint: false, jump: false, crouch: false };
interface Place { rig: Rig; world: World; walk(from: P3, ...to: (readonly [number, number])[]): P3; steps(): number }

async function stage(open: boolean): Promise<Place> {
  const file = JSON.parse(at('public/data/world.json').toString()) as WorldFile;
  const { holes } = JSON.parse(at('assets-src/landmarks/hana_sci/ground/holes.json').toString()) as Pick<WorldFile, 'holes'>, ids = new Set(holes.map((h) => h.id));
  file.holes = [...file.holes.filter((h) => !ids.has(h.id)), ...(open ? holes : [])];
  const real = createWorld(file, bytes(at('public/data/nav.bin')));
  // PLACE_BUILDING_IDS gets these three at the merge.
  const world: World = { ...real, buildings: real.buildings.map((b): BuildingInfo => (ours.has(b.id) ? { ...b, owner: 'place' } : b)) };
  const r = await rig(world), id = r.entities.playerId;
  for (const s of SITES) {
    const mesh = readCollision(bytes(at('public/assets/landmarks/hana_sci/' + s.id + '/collision.bin')));
    r.physics.addStatic('hana_sci.' + s.id, { shape: 'trimesh', ...mesh }, { x: s.origin[0]!, y: s.origin[1]!, z: s.origin[2]! }, s.yaw, 'stone');
    for (const f of floorsOf(s)) world.registerFloor(s.id, f);
  }
  const me = r.physics.createCharacter(id, { x: s0(0, -20)[0], y: 60, z: s0(0, -20)[1] }, 0);
  let ticks = 0;
  const here = (): P3 => { const p = r.entities.get(id)!.position, [x, z] = toSite(site, p.x, p.z); return [x, p.y, z]; };
  return {
    rig: r, world, steps: () => ticks,
    walk(from, ...to) {
      const [sx, sz] = s0(from[0], from[2]);
      me.teleport({ x: sx, y: from[1] + 0.04, z: sz }, 0); me.setInput(STILL); r.step(15);
      for (const [x, z] of to) {
        const [gx, gz] = s0(x, z);
        for (let i = 0; i < 2400; i++) {
          const p = r.entities.get(id)!.position, dx = gx - p.x, dz = gz - p.z, l = Math.hypot(dx, dz);
          if (l < 0.10) break;
          const v = Math.min(1, l / 0.6) / l;
          me.setInput({ ...STILL, moveX: dx * v, moveZ: dz * v }); r.step(); ticks++;
        }
      }
      me.setInput(STILL); r.step(20);
      return here();
    },
  };
}
const s0 = (x: number, z: number): [number, number] => toGame(site, x, z);
const reached = (p: P3, q: P3, what: string): void => {
  assert.ok(Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.25 && Math.abs(p[1] - q[1]) < 0.12, what + ' ended at x ' + p[0].toFixed(2) + ', y ' + p[1].toFixed(2) + ', z ' + p[2].toFixed(2) + ' instead of ' + q.join(', '));
};
const HALL = 6.32, B1 = 2.2, STAGE = 2.68, PAV = 9.4, F1 = 9.8, F2 = 13.8, SOUTH = -36.2, AXIS = -37.65;

describe('with the openings in the ground', () => {
  let w: Place;
  before(async () => { w = await stage(true); });
  after(() => { assert.equal(w.rig.physics.stats.rescued, 0, 'nobody fell out of the world'); w.rig.dispose(); });

  test('from the lawn through the gate of Hana Square into the hall and out again', () => {
    const lawn = w.world.terrainHeight(...s0(-122, SOUTH));
    reached(w.walk([-122, lawn, SOUTH], [-116, SOUTH], [-108, SOUTH]), [-108, HALL, SOUTH], 'gate');
    reached(w.walk([-108, HALL, SOUTH], [-116, SOUTH], [-122, SOUTH]), [-122, lawn, SOUTH], 'way out');
    reached(w.walk([-122, lawn, -41.4], [-116, -41.4], [-108, -41.4]), [-108, HALL, -41.4], 'northern door leaf');
  });
  test('down the central stair, through the atrium and the western court into the basement', () => {
    reached(w.walk([-106, HALL, -38.8], [-96.5, -38.8]), [-96.5, STAGE, -38.8], 'central stair');
    reached(w.walk([-96.5, STAGE, -38.8], [-86, -38.8], [-80, -38.8]), [-80, B1, -38.8], 'steps of the atrium and door to the court');
    reached(w.walk([-80, B1, -38.8], [-64, AXIS], [-58, AXIS]), [-58, B1, AXIS], 'door of the basement');
    reached(w.walk([-58, B1, AXIS], [-64, AXIS], [-80, -38.8], [-96.5, -38.8], [-106, -38.8]), [-106, HALL, -38.8], 'way back up');
  });
  test('the steel stair of the western court leads to the northern walk', () => {
    const top = w.world.terrainHeight(...s0(-65, -51)), up = w.walk([-64.8, B1, -45.7], [-66.4, -45.7], [-70.6, -45.7], [-70.6, -47.8], [-65, -47.8], [-65, -51]);
    reached(up, [-65, top, -51], 'steel stair');
    reached(w.walk(up, [-65, -47.8], [-70.6, -47.8], [-70.6, -45.7], [-64.8, -45.7]), [-64.8, B1, -45.7], 'steel stair downwards');
  });
  test('lounge, exhibition hall, café and passage open from the corridor', () => {
    reached(w.walk([-58, B1, AXIS], [-46.4, AXIS], [-46.4, -42.6], [-56, -45.4]), [-56, B1, -45.4], 'exhibition hall');
    reached(w.walk([-56, B1, -45.4], [-46.4, -42.6], [-46.4, AXIS], [-46, -33.8]), [-46, B1, -33.8], 'piano lounge');
    reached(w.walk([-46, B1, -33.8], [-46, -32.2]), [-46, B1 + 0.16, -32.2], 'step of the stage');
    reached(w.walk([-46, B1, -33.8], [-46, AXIS], [-3, AXIS], [-3, -42.6], [-3, -44.8]), [-3, B1, -44.8], 'café');
    reached(w.walk([-3, B1, -44.8], [-3, AXIS], [-31, AXIS], [-31, -20], [-31, 0.6]), [-31, B1, 0.6], 'passage to the library');
  });
  test('the basement of the library leads up to the ground floor and out of its front door', () => {
    const street = w.world.terrainHeight(...s0(0, -2.4));
    const up = w.walk([-31, B1, 0.6], [-31, 3.6], [-32.5, 5.4], [-32.5, 13.3], [-29.4, 13.3], [-29.4, 5.4]);
    reached(up, [-29.4, F1, 5.4], 'stair from the basement');
    reached(w.walk(up, [-20, 5.4], [-15.4, 8.8], [-12, 10.4], [0, 9.5]), [0, F1, 9.5], 'lounge and lobby');
    reached(w.walk([0, F1, 9.5], [0, 3], [0, -2.4]), [0, street, -2.4], 'gates and front steps');
    reached(w.walk([0, F1, 9.5], [-12, 10.4], [-15.4, 8.8], [-20, 5.4], [-29.4, 5.4], [-29.4, 13.3], [-32.5, 13.3], [-32.5, 5.4], [-31, 3.6], [-31, 0.6]), [-31, B1, 0.6], 'way back down');
  });
  test('eastern stone stair, pavilion and twin stairs', () => {
    const top = w.world.terrainHeight(...s0(59.6, AXIS));
    reached(w.walk([59.6, top, AXIS], [34, AXIS], [26, AXIS]), [26, B1, AXIS], 'stone stair and glass door');
    for (const [name, inner, outer] of [['north', -40.45, -42.2], ['south', -34.85, -33.1]] as const) {
      const up = w.walk([11, B1, AXIS], [12.4, inner], [19.6, inner], [19.6, outer], [11.4, outer], [10.6, AXIS]);
      reached(up, [10.6, PAV, AXIS], name + ' stair');
      reached(w.walk(up, [11.4, outer], [19.6, outer], [19.6, inner], [12.4, inner], [11, AXIS]), [11, B1, AXIS], name + ' stair downwards');
    }
    const plaza = w.world.terrainHeight(...s0(3.5, AXIS));
    assert.ok(Math.abs(w.walk([10.6, PAV, AXIS], [3.5, AXIS])[1] - plaza) < 0.12, 'plaza door outwards');
    reached(w.walk([26, B1, AXIS], [34, AXIS], [59.6, AXIS]), [59.6, top, AXIS], 'stone stair upwards');
  });
  /** Runs towards a point for some seconds and jumps all the way. */
  const leap = (from: P3, to: readonly [number, number], ticks: number): { at: P3; rescued: number } => {
    const { physics } = w.rig, id = w.rig.entities.playerId, me = physics.character(id)!, before = physics.stats.rescued, [x, z] = s0(from[0], from[2]), [gx, gz] = s0(...to);
    me.teleport({ x, y: from[1] + 0.04, z }, 0); me.setInput(STILL); w.rig.step(15);
    for (let i = 0; i < ticks; i++) {
      const p = w.rig.entities.get(id)!.position, dx = gx - p.x, dz = gz - p.z, l = Math.max(Math.hypot(dx, dz), 0.4);
      me.setInput({ ...STILL, moveX: dx / l, moveZ: dz / l, jump: i % 50 < 5 }); w.rig.step();
    }
    const p = w.rig.entities.get(id)!.position, [a, b] = toSite(site, p.x, p.z);
    return { at: [a, p.y, b], rescued: physics.stats.rescued - before };
  };
  test('whoever jumps into the planting of the eastern court or over its rim can stay there', () => {
    const street = w.world.terrainHeight(...s0(40, -48.4));
    for (const [name, from, to] of [['north bed', [32, B1, AXIS], [32, -42]], ['south bed', [32, B1, AXIS], [32, -33]], ['north slope', [31, 2.55, -42], [50, -42]], ['south slope', [31, 2.55, -33], [50, -33]], ['rim', [40, street, -48.4], [40, -43]]] as [string, P3, [number, number]][]) {
      const { at: q, rescued } = leap(from, to, 420);
      assert.equal(rescued, 0, name + ' takes the player for lost');
      assert.ok(q[1] < 12 && Math.hypot(to[0] - q[0], to[1] - q[2]) < 1.5, name + ' ended at ' + q.map((v) => v.toFixed(1)).join(', '));
    }
  });
  test('whoever jumps over the rails of the basement stair of the library lands in it', () => {
    for (const [name, from, to] of [['landing', [-31, 6, 12.8], [-31, 8]], ['balustrade, west', [-35.2, F1, 9], [-31, 9]], ['balustrade, south', [-31, F1, 15.4], [-31, 9]]] as [string, P3, [number, number]][]) {
      const { at: q, rescued } = leap(from, to, 420);
      assert.equal(rescued, 0, name + ' takes the player for lost, last at ' + q.map((v) => v.toFixed(1)).join(', '));
      assert.ok(q[1] < 9, name + ' was not crossed: ' + q.map((v) => v.toFixed(1)).join(', '));
    }
    reached(w.walk([-30.6, B1, 9], [-30.6, 6.2], [-31, 3.6]), [-31, B1, 3.6], 'way out of the slot');
  });
  test('the tiger does not leave the rooms below ground, wherever it jumps', () => {
    const { physics } = w.rig, id = w.rig.entities.playerId, me = physics.character(id)!, random = seeded(11), steps = Number(process.env.HANA_SCI_STEPS ?? 2400), before = physics.stats.rescued;
    try {
      me.setProfile('tiger');
      for (const [name, x, z] of [['lounge', -41, -29], ['lounge, recess', -45.6, -33.6], ['exhibition', -46.4, -42.6], ['café', -3, -44.8], ['passage', -31, -20]] as const) {
        const [gx, gz] = s0(x, z); me.teleport({ x: gx, y: B1 + 0.04, z: gz }, 0);
        let a = 0;
        for (let i = 0; i < steps; i++) {
          if (i % 40 === 0) a = random() * Math.PI * 2;
          me.setInput({ ...STILL, sprint: true, moveX: Math.cos(a), moveZ: Math.sin(a), jump: i % 40 < 20 }); w.rig.step();
          if (physics.stats.rescued > before) { const p = w.rig.entities.get(id)!.position; assert.fail(name + ' let it out near ' + [...toSite(site, p.x, p.z), p.y].map((v) => v.toFixed(1)).join(', ')); }
        }
      }
    } finally { me.setProfile('foot'); me.setInput(STILL); }
  });
  test('the platform of the plaza door is known as a floor', () => {
    const g = w.world.ground(...s0(6.8, AXIS), PAV + 0.05)!;
    assert.ok(Math.abs(g.y - PAV) < 1e-3 && g.surface === 'stone', g.y + ' ' + g.surface);
  });
  test('the plaza door and the front steps of the library take feet and skates on every line', () => {
    const me = w.rig.physics.character(w.rig.entities.playerId)!;
    try {
      for (const p of ['foot', 'skate'] as MoveProfile[]) {
        me.setProfile(p);
        for (const z of [-38.6, AXIS, -36.7]) { const q = w.walk([2, w.world.terrainHeight(...s0(2, z)), z], [10.6, z]); assert.ok(q[0] > 10 && Math.abs(q[1] - PAV) < 0.12, p + ' at the plaza door, z ' + z + ' stops at x ' + q[0].toFixed(2) + ', y ' + q[1].toFixed(2)); }
        for (const x of [-7.6, -2, 0, 2.1, 7.6]) { const q = w.walk([x, w.world.terrainHeight(...s0(x, -3)), -3], [x, 1.9]); assert.ok(q[2] > 1.5 && Math.abs(q[1] - F1) < 0.12, p + ' on the front steps, x ' + x + ' stops at z ' + q[2].toFixed(2) + ', y ' + q[1].toFixed(2)); }
      }
    } finally { me.setProfile('foot'); }
  });
  test('walls and railings hold', () => {
    assert.ok(w.walk([-108, HALL, -36], [-108, -25])[2] < -30.4, 'glass side of the hall');
    assert.ok(w.walk([-99.6, HALL, -36.6], [-94, -36.6])[0] < -96.5, 'balustrade of the balcony');
    assert.ok(w.walk([-20, B1, AXIS], [-20, -45])[2] > -41.1, 'shop window');
    assert.ok(w.walk([-2, F2, 16], [-2, 8])[2] > 13.7, 'gallery');
    assert.ok(w.walk([-70, w.world.terrainHeight(...s0(-70, -26)), -26], [-70, -34])[1] > 6, 'rim of the western court');
  });
});

for (const open of [true, false]) describe('library ground floor, ' + (open ? 'patched' : 'present') + ' map', () => {
  let w: Place;
  before(async () => { w = await stage(open); });
  after(() => { assert.equal(w.rig.physics.stats.rescued, 0); w.rig.dispose(); });
  test('street, lobby, both lounges, stacks, gallery and back', () => {
    const street = w.world.terrainHeight(...s0(0, -2.4));
    reached(w.walk([0, street, -2.4], [0, 3], [0, 9.5]), [0, F1, 9.5], 'front door');
    reached(w.walk([0, F1, 9.5], [-12, 10.4], [-15.4, 8.8], [-16, 6.6], [-26, 6.6]), [-26, F1, 6.6], 'left lounge');
    reached(w.walk([-26, F1, 6.6], [-16, 6.6], [-15.4, 8.8], [-12, 10.4], [0, 11.5], [8.6, 15.6], [16.5, 16.6]), [16.5, F1, 16.6], 'right lounge');
    reached(w.walk([16.5, F1, 16.6], [30, 16.8], [31, 11.6], [35, 11.9]), [35, F1, 11.9], 'stacks');
    const up = w.walk([8.6, F1, 9], [9.4, 6.9], [11.8, 6.9], [11.8, 15.4]);
    reached(up, [11.8, F2, 15.4], 'main stair');
    reached(w.walk(up, [11.8, 6.9], [9.4, 6.9], [8.6, 9], [0, 9.5], [0, 3], [0, -2.4]), [0, street, -2.4], 'way out');
  });
});
describe('on the present map', () => {
  let w: Place;
  before(async () => { w = await stage(false); });
  after(() => { assert.equal(w.rig.physics.stats.rescued, 0); w.rig.dispose(); });
  test('covered openings hold nobody', () => {
    const y = (x: number, z: number): number => w.world.terrainHeight(...s0(x, z));
    reached(w.walk([-122, y(-122, SOUTH), SOUTH], [-116, SOUTH], [-108, SOUTH]), [-108, HALL, SOUTH], 'gate');
    const well = w.walk([-108, HALL, -38.8], [-101, -38.8]);
    assert.ok(well[1] > 6.1, 'the terrain closes the stair well');
    reached(w.walk(well, [-108, -38.8]), [-108, HALL, -38.8], 'out of the covered well');
    const pit = w.walk([-29.4, F1, 5.4], [-29.4, 9]);
    assert.ok(pit[1] > 8.5, 'the terrain closes the stair to the basement');
    reached(w.walk(pit, [-29.4, 5.4]), [-29.4, F1, 5.4], 'out of the covered stair');
    const lawn = w.walk([59.6, y(59.6, AXIS), AXIS], [40, AXIS]);
    reached(w.walk(lawn, [59.6, AXIS]), [59.6, y(59.6, AXIS), AXIS], 'over the covered court and back');
  });
});
test('profiles other than walking fit through the doors', async () => {
  const w = await stage(true), me = w.rig.physics.character(w.rig.entities.playerId)!;
  for (const p of ['skate', 'tiger'] as MoveProfile[]) {
    me.setProfile(p);
    assert.ok(w.walk([-122, w.world.terrainHeight(...s0(-122, SOUTH)), SOUTH], [-116, SOUTH], [-108, SOUTH])[0] > -109, p + ' gets through the gate');
  }
  w.rig.dispose();
});

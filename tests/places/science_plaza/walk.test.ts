import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { MoveProfile } from '../../../src/contracts/physics.ts';
import { floorsOf, readCollision, toGame, toSite } from '../../../src/places/hana_sci/site.ts';
import { site } from '../../../src/places/science_plaza/generated/site.ts';
import { createWorld } from '../../../src/world/world.ts';
import type { World } from '../../../src/world/world.ts';
import { rig, seeded } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';
import { at, base, bytes, patched } from './support.ts';

/** Walks on the map with the plaza, with the game's own Rapier world and character. Points are in the site frame: x, z and the height of the floor. */
type P3 = readonly [x: number, y: number, z: number];
type P2 = readonly [x: number, z: number];
const STILL = { moveX: 0, moveZ: 0, sprint: false, jump: false, crouch: false };
const DECK = 8.5, B1 = 2.5, F1 = 8.52, HILL = [16.2, -27.8] as const;
const pol = (r: number, deg: number, c: P2 = [0, 0]): P2 => [c[0] + r * Math.cos(deg * Math.PI / 180), c[1] + r * Math.sin(deg * Math.PI / 180)];
const s0 = (x: number, z: number): [number, number] => toGame(site, x, z);

describe('the plaza on foot', () => {
  let r: Rig, world: World, walk: (from: P3, ...to: P2[]) => P3, leap: (from: P3, to: P2, ticks: number) => P3;
  before(async () => {
    const { world: file, nav } = patched();
    world = createWorld(file, nav); r = await rig(world);
    const id = r.entities.playerId, mesh = readCollision(bytes(at(base + 'collision.bin')));
    r.physics.addStatic(site.id, { shape: 'trimesh', ...mesh }, { x: site.origin[0]!, y: site.origin[1]!, z: site.origin[2]! }, site.yaw, 'stone');
    for (const f of floorsOf(site)) world.registerFloor(site.id, f);
    const me = r.physics.createCharacter(id, { x: s0(2, 80)[0], y: 60, z: s0(2, 80)[1] }, 0);
    const here = (): P3 => { const p = r.entities.get(id)!.position, [x, z] = toSite(site, p.x, p.z); return [x, p.y, z]; };
    const go = (from: P3): void => { const [x, z] = s0(from[0], from[2]); me.teleport({ x, y: from[1] + 0.04, z }, 0); me.setInput(STILL); r.step(15); };
    walk = (from, ...to) => {
      go(from);
      for (const [x, z] of to) {
        const [gx, gz] = s0(x, z);
        for (let i = 0; i < 2600; i++) { const p = r.entities.get(id)!.position, dx = gx - p.x, dz = gz - p.z, l = Math.hypot(dx, dz); if (l < 0.10) break; const v = Math.min(1, l / 0.6) / l; me.setInput({ ...STILL, moveX: dx * v, moveZ: dz * v }); r.step(); }
      }
      me.setInput(STILL); r.step(20); return here();
    };
    leap = (from, to, ticks) => {
      go(from); const [gx, gz] = s0(...to);
      for (let i = 0; i < ticks; i++) { const p = r.entities.get(id)!.position, dx = gx - p.x, dz = gz - p.z, l = Math.max(Math.hypot(dx, dz), 0.4); me.setInput({ ...STILL, sprint: true, moveX: dx / l, moveZ: dz / l, jump: i % 50 < 5 }); r.step(); }
      return here();
    };
  });
  after(() => { assert.equal(r.physics.stats.rescued, 0, 'nobody fell out of the world'); r.dispose(); });
  const reached = (p: P3, q: P3, what: string): void => { assert.ok(Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.3 && Math.abs(p[1] - q[1]) < 0.15, what + ' ended at x ' + p[0].toFixed(2) + ', y ' + p[1].toFixed(2) + ', z ' + p[2].toFixed(2) + ' instead of ' + q.map((v) => v.toFixed(2)).join(', ')); };
  const both = (from: P3, way: P2[], to: P3, what: string): void => { reached(walk(from, ...way), to, what); reached(walk(to, ...way.slice(0, -1).reverse(), [from[0], from[2]]), from, what + ', back'); };

  test('from the south gate over the bridge into the study lounge and down to the atrium', () => {
    both([7, DECK, 92], [[2.2, 64], [-2.6, 50], [...pol(46.6, 93.6)]], [pol(46.6, 93.6)[0], F1, pol(46.6, 93.6)[1]], 'bridge and door');
    // Frame of the stair: u along the arc, v outwards.
    const c = pol(41, 109), t = -19 * Math.PI / 180, uv = (u: number, v: number): P2 => [c[0] + u * Math.cos(t) + v * Math.sin(t), c[1] - u * Math.sin(t) + v * Math.cos(t)];
    both([pol(46.6, 93.6)[0], F1, pol(46.6, 93.6)[1]], [pol(46.8, 109), pol(46.4, 119.5), uv(-6.2, 1), uv(-5.9, -2), uv(7.2, -2)], [uv(7.2, -2)[0], B1, uv(7.2, -2)[1]], 'stair of the atrium');
  });
  test('down the three outer stairs into the valley', () => {
    both([-58.75, DECK, -24], [[-58.75, -6]], [-58.75, B1, -6], 'stair 1');
    both([56.2, DECK, 10.3], [[46.6, 24.8], [44.0, 30.5]], [44.0, B1, 30.5], 'stair 2');
    both([14.6, DECK, 87], [[14.6, 68.6]], [14.6, B1, 68.6], 'stair 3');
  });
  test('through the valley to every door of the first basement', () => {
    const a = pol(51.5, 96), b = pol(46, 96), c = pol(51, 43.8), d = pol(46, 43.8);
    both([14.6, B1, 68.6], [[4, 60], [...a], [...b]], [b[0], B1, b[1]], 'main door');
    both([a[0], B1, a[1]], [pol(51.5, 80), pol(51.5, 60), c, d], [d[0], B1, d[1]], 'door of the café');
    both([a[0], B1, a[1]], [[-6, 63], [-6, 70]], [-6, B1, 70], 'study lounge in the south');
    both([a[0], B1, a[1]], [pol(52, 110), pol(52, 140), pol(52, 170), [-55, -2.8], [-58.75, -5]], [-58.75, B1, -5], 'round to stair 1');
  });
  test('inside: atrium, café, hall, lounge and garden hang together', () => {
    const e = pol(46, 96), hallIn = pol(36.2, 87), corridor = pol(32.6, 87);
    both([e[0], B1, e[1]], [pol(40, 95.5), pol(32.4, 95.5), corridor, hallIn], [hallIn[0], B1, hallIn[1]], 'hall');
    const cafe = pol(39, 50); both([corridor[0], B1, corridor[1]], [pol(31.3, 72), pol(31.4, 62.8), pol(32.2, 60.6), pol(38.2, 60.4), cafe], [cafe[0], B1, cafe[1]], 'café');
    const yard = pol(39.4, 130, HILL), inner = pol(47.5, 130, HILL); both([yard[0], B1, yard[1]], [inner], [inner[0], B1, inner[1]].map(Number) as unknown as P3, 'garden door');
  });
  test('the garden: up both aisles of the stand and onto the hill side', () => {
    for (const a of [86, 126]) { const foot = pol(37, a, HILL), top = pol(23.6, a, HILL), y = world.terrainHeight(...s0(...top)); both([foot[0], B1, foot[1]], [top], [top[0], y, top[1]], 'aisle ' + a); }
  });
  test('up the green roof from its tail', () => {
    const p = walk([-57, DECK, -57.5], [-56.4, -52], [-54, -40], [-49, -25], [-45, -10], [-42, 4], pol(42, 160), pol(42, 130), pol(42, 100), pol(43, 78));
    assert.ok(Math.hypot(p[0] - pol(43, 78)[0], p[2] - pol(43, 78)[1]) < 0.4 && p[1] > 13 && p[1] < 14.5, 'roof ended at ' + p.map((v) => v.toFixed(1)).join(', '));
  });
  test('the deck is level from door to door: west gate, passage under the roof, node, east', () => {
    const e = pol(35, 106.3); both([-70, DECK, -7], [[-45, -5], [-30, 2], [-19, 12], pol(29.5, 106.3), e], [e[0], F1, e[1]], 'west gate to the lounge');
    both([-19, DECK, 12], [[0, 22], [24, 17.5], [44, 8], [52, 5], [60, 8], [62.5, 18]], [62.5, DECK, 18], 'node to the east');
  });
  test('rims and glass hold', () => {
    assert.ok(walk([-66, DECK, 20], [-50, 20])[1] > 8.3, 'western rim'); assert.ok(walk([-30, DECK, 70], [-30, 55])[1] > 8.3, 'southern rim');
    const n = walk([12, DECK, 20], [12, 0]); assert.ok(n[1] > 8.3, 'rim of the garden: ' + n.join());
    assert.ok(Math.hypot(...((q) => [q[0], q[2]])(walk([0, B1, 58], [0, 30]))) > 47.5, 'glass of the hall'); assert.ok(walk([2, DECK, 57], [12, 57])[0] < 6.5, 'rail of the bridge');
  });
  test('whoever jumps over a rim lands in the valley or the garden and walks out', () => {
    for (const [name, from, to] of [['west', [-66, DECK, 20], [-56, 20]], ['south', [-30, DECK, 70], [-30, 58]], ['garden', [12, DECK, 20], [12, 8]], ['roof', [pol(48, 100)[0], 14.4, pol(48, 100)[1]], pol(58, 108)]] as [string, P3, P2][]) {
      const q = leap(from, to, 420); assert.ok(q[1] > 2.4 && q[1] < 15, name + ' ended at ' + q.map((v) => v.toFixed(1)).join(', '));
    }
  });
  test('the tiger does not leave the rooms below ground, wherever it jumps', () => {
    const id = r.entities.playerId, me = r.physics.character(id)!, random = seeded(11);
    try {
      me.setProfile('tiger');
      for (const [name, p] of [['atrium', pol(44, 97)], ['café', pol(39, 50)], ['lounge', pol(35, 137)], ['hall', pol(40, 86)], ['south', [-20, 70]], ['valley', [-50, 30]], ['garden', pol(38, 105, HILL)]] as [string, P2][]) {
        const [gx, gz] = s0(...p); me.teleport({ x: gx, y: B1 + 0.04, z: gz }, 0); let a = 0;
        for (let i = 0; i < Number(process.env.PLAZA_STEPS ?? 1800); i++) {
          if (i % 40 === 0) a = random() * Math.PI * 2;
          me.setInput({ ...STILL, sprint: true, moveX: Math.cos(a), moveZ: Math.sin(a), jump: i % 40 < 20 }); r.step();
          const q = r.entities.get(id)!.position; assert.ok(q.y > 2.2 && r.physics.stats.rescued === 0, name + ' lets it out near ' + [...toSite(site, q.x, q.z), q.y].map((v) => v.toFixed(1)).join(', '));
        }
      }
    } finally { me.setProfile('foot'); me.setInput(STILL); }
  });
  test('skates get over the bridge and through the main door', () => {
    const me = r.physics.character(r.entities.playerId)!;
    try { for (const p of ['skate', 'tiger'] as MoveProfile[]) { me.setProfile(p); const q = walk([7, DECK, 92], [2.2, 64], [-2.6, 50], pol(45, 93.6)); assert.ok(Math.hypot(q[0], q[2]) < 46, p + ' stops at ' + q.join()); } } finally { me.setProfile('foot'); }
  });
});

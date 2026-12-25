import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FULL, leavesFor, SWAY_S, swayAt } from '../../../src/places/world_impacts/trees.ts';
import { ride, street, tree } from './support.ts';

test('a car is stopped dead by a trunk and thrown back a little', async () => {
  const g = await street({ trees: [tree(0, -20)] }), id = g.car('sedan', 0, -8, 14); let last = 14, back = 0; g.run(2, () => { ride(g, id)(); const v = -g.s.entities.get(id)!.velocity.z; last = v; back = Math.max(back, -v); });
  const p = g.s.entities.get(id)!.position; assert.ok(p.z > -17.7, 'the bumper stays in front of the trunk: ' + p.z); assert.ok(last < 0 && back > 1 && back < 5, 'rebound ' + back.toFixed(2) + ' m/s'); assert.equal(g.physics.stats.rescued, 0); g.dispose();
});
test('without the module cars drive through the same tree', async () => {
  const g = await street({}), id = g.car('sedan', 0, -8, 14); g.run(2, ride(g, id)); assert.ok(g.s.entities.get(id)!.position.z < -30); g.dispose();
});
test('the sway dies away within 1.2 seconds and ends exactly at rest', () => {
  const peak = (a: number, b: number): number => { let m = 0; for (let t = a; t < b; t += 0.005) m = Math.max(m, Math.abs(swayAt(t, 2.5))); return m; };
  assert.equal(swayAt(0, 2.5), 0); assert.equal(swayAt(SWAY_S, 2.5), 0); assert.equal(swayAt(5, 2.5), 0); assert.ok(peak(0, 0.2) > 0.6); assert.ok(peak(0.2, 0.4) < peak(0, 0.2)); assert.ok(peak(0.8, 1.2) < 0.15); assert.ok(peak(0.8, 1.1) > 0.01, 'still visible after 0.8 s'); assert.equal(SWAY_S, 1.2);
});
test('a tree that is hit leans, leaves the lists of the city, and stands in them again afterwards', async () => {
  const g = await street({ trees: [tree(0, -20), tree(6, -20)] }), { trees } = g.parts, t = g.parts.trunks.nearest(0, -20, 1)!; assert.ok(trees.hit(t, 12000, 0, -1)); const lean: number[] = [];
  g.run(1.1, () => { lean.push(trees.leanOf(trees.sways[0]!)); }); assert.ok(Math.max(...lean) > 0.04, 'the top moves by ' + (Math.max(...lean) * 9.8).toFixed(2) + ' m'); assert.ok(Math.min(...lean) < -0.02, 'and swings back');
  for (const n of ['treeB 0 city solid', 'treeB 1 shadow city foliage']) { assert.equal(g.city.size(n, 0), 0, n + ' hides the tree while its copy sways'); assert.equal(g.city.size(n, 1), 1, 'the neighbour stays'); }
  const copies = g.s.scene.getObjectByName('world_impacts swaying')!.children[0]!; assert.ok(copies.visible); assert.deepEqual(copies.children.map((c) => c.name).sort(), ['swaying treeB 0 city foliage', 'swaying treeB 0 city solid']); assert.notEqual(copies.children[0]!.matrix.elements[6], 0);
  g.city.write(); g.run(1 / 60); assert.equal(g.city.size('treeB 0 city solid', 0), 0, 'hidden again after the city has written its lists anew');
  g.run(0.3); assert.equal(trees.sways[0]!.tree, null); assert.ok(!copies.visible); for (const n of ['treeB 0 city solid', 'treeB 1 shadow city foliage']) assert.equal(g.city.size(n, 0), 1, n + ' shows it again'); g.dispose();
});
test('forty to eighty leaves come down, more after a harder blow', async () => {
  assert.equal(leavesFor(0), 40); assert.equal(leavesFor(1), 80); assert.equal(leavesFor(9), 80); const count = async (impulse: number): Promise<number> => { const g = await street({ trees: [tree(0, -10)] }); g.parts.trees.hit(g.parts.trunks.nearest(0, -10, 1)!, impulse, 0, -1); const n = g.parts.fx.leaves.motes.alive; g.dispose(); return n; };
  const soft = await count(FULL * 0.05), hard = await count(FULL); assert.ok(soft >= 40 && soft < 50, soft + ' leaves'); assert.equal(hard, 80);
});
test('leaves flutter: they sink slower than two metres a second, swing sideways, and lie on the ground', async () => {
  const g = await street({ trees: [tree(0, -10)] }), { leaves } = g.parts.fx, m = leaves.motes; g.parts.trees.hit(g.parts.trunks.nearest(0, -10, 1)!, FULL, 0, -1); g.run(1); let fastest = 0, turns = 0; const before = new Float32Array(m.v);
  g.run(1.2, () => { for (let i = 0; i < 80; i++) { if (leaves.state[i] !== 1) continue; fastest = Math.max(fastest, -m.v[i * 3 + 1]!); if (Math.sign(m.v[i * 3]!) !== Math.sign(before[i * 3]!)) { turns++; before[i * 3] = m.v[i * 3]!; } } }); assert.ok(fastest > 0.8 && fastest < 2, 'fastest ' + fastest.toFixed(2)); assert.ok(turns > 20, turns + ' changes of direction');
  g.run(8); let lying = 0; for (let i = 0; i < 80; i++) if (leaves.state[i] === 2) { lying++; assert.ok(m.p[i * 3 + 1]! >= 0 && m.p[i * 3 + 1]! < 0.05); } assert.ok(lying > 70, lying + ' of 80 lie'); g.run(18); assert.equal(m.alive, 0, 'and are gone after a while'); assert.ok(leaves.meshes.every((q) => !q.visible)); g.dispose();
});
test('each kind of tree drops its own leaf in its own colour', async () => {
  for (const [name, shape] of [['treeB', 0], ['treeA', 1], ['treeC', 2], ['treeBare', 2], ['pine', 2]] as const) { const g = await street({ trees: [tree(0, -10, { name })] }); g.parts.trees.hit(g.parts.trunks.nearest(0, -10, 1)!, FULL, 0, -1); g.run(0.05); g.parts.fx.leaves.meshes.forEach((m, i) => { const some = (m.instanceMatrix.array as Float32Array).some((v) => v !== 0); assert.equal(some, i === shape, name + ' in list ' + i); }); g.dispose(); }
});
test('a hard blow breaks twigs off, and wood, leaves and cracking are heard', async () => {
  const g = await street({ trees: [tree(0, -20)] }), id = g.car('sedan', 0, -8, 14); g.run(1, ride(g, id)); const { asked } = g.parts.fx.sounds; assert.ok(g.parts.fx.branches.motes.alive >= 3); assert.deepEqual([asked.wood, asked.leaves, asked.crack], [1, 1, 1]); assert.equal(g.hits().length, 1); g.run(5); const { p, alive } = g.parts.fx.branches.motes; assert.ok(alive > 0 && p[1]! < 0.3, 'twigs lie on the ground'); g.dispose();
});
test('a scooter shakes a tree too, and pushing against it does not rain leaves for ever', async () => {
  const g = await street({ trees: [tree(0, -20)] }), id = g.car('scooter', 0, -10, 11); g.run(1.2, ride(g, id)); const n = g.parts.fx.leaves.motes.alive; assert.ok(n >= 40 && n < 60, n + ' leaves'); g.s.physics.vehicle(id)!.setInput({ throttle: 1, brake: 0, steer: 0, handbrake: false }); g.run(3, ride(g, id)); assert.ok(g.parts.fx.leaves.motes.alive <= n + 45); g.dispose();
});
test('six trees sway at once at most', async () => {
  const g = await street({ trees: Array.from({ length: 9 }, (_, i) => tree(i * 5 - 20, -10)) }); g.parts.trunks.around(0, -10, 30, (t) => { g.parts.trees.hit(t, 9000, 0, -1); }); assert.equal(g.parts.trees.sways.filter((s) => s.tree).length, 6); g.run(1.3); assert.equal(g.parts.trees.sways.filter((s) => s.tree).length, 0); for (let i = 0; i < 9; i++) assert.equal(g.city.size('treeB 0 city solid', i), 1); g.dispose();
});

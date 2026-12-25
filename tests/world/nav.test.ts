import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  NAV_EDGE_WORDS as EW, NAV_NODE_WORDS as NW, NAV_NONE, NAV_SIGNAL_WORDS as SW, NAV_WALL_WORDS as WW, NavEdgeFlag, NavNodeFlag,
} from '../../src/contracts/nav.ts';
import { readNav, writeNav } from '../../src/world/nav.ts';
import { wallsClear } from '../../src/world/route.ts';
import { file, navBuffer, world } from './load.ts';

const nav = world.nav;

test('nav.bin survives a read and write byte for byte', () => {
  const a = navBuffer(), b = writeNav(readNav(a));
  assert.equal(b.byteLength, a.byteLength);
  assert.ok(Buffer.from(a).equals(Buffer.from(b)));
});

test('a damaged nav.bin is refused', () => {
  const change = (word: number, value: number): ArrayBuffer => { const b = navBuffer(); new Uint32Array(b)[word] = value; return b; };
  assert.throws(() => readNav(change(0, 1)), /magic/);
  assert.throws(() => readNav(change(1, 99)), /version/);
  assert.throws(() => readNav(navBuffer().slice(0, 4000)), /truncated/);
  const long = new Uint8Array(navBuffer().byteLength + 4); long.set(new Uint8Array(navBuffer()));
  assert.throws(() => readNav(long.buffer), /left over/);
});

test('nodes, edges, walls and signals are consistent', () => {
  const { nodesF, nodesU, edgesF, edgesU } = nav;
  assert.ok(nav.nodeCount > 5000 && nav.edgeCount > 10000 && nav.wallCount > 5000);
  let expected = 0;
  for (let n = 0; n < nav.nodeCount; n++) {
    const o = n * NW, first = nodesU[o + 5], count = nodesU[o + 6];
    assert.equal(first, expected); expected += count;
    for (let e = first; e < first + count; e++) assert.equal(edgesU[e * EW], n, 'edges are sorted by from');
    assert.ok(Math.abs(nodesF[o + 1] - world.terrainHeight(nodesF[o], nodesF[o + 2])) < 0.02, 'nodes lie on the ground');
    const signal = nodesU[o + 4];
    assert.equal((nodesU[o + 3] & NavNodeFlag.Signal) !== 0, signal !== NAV_NONE);
    if (signal !== NAV_NONE) assert.ok(signal < nav.signalCount);
  }
  assert.equal(expected, nav.edgeCount);
  for (let e = 0; e < nav.edgeCount; e++) {
    const o = e * EW, a = edgesU[o] * NW, b = edgesU[o + 1] * NW, flags = edgesU[o + 5], road = edgesU[o + 7];
    assert.ok(edgesU[o + 1] < nav.nodeCount);
    assert.ok(Math.abs(edgesF[o + 2] - Math.hypot(nodesF[a] - nodesF[b], nodesF[a + 2] - nodesF[b + 2])) < 0.02);
    assert.ok(flags & (NavEdgeFlag.Drive | NavEdgeFlag.Walk));
    if (flags & NavEdgeFlag.Drive) { assert.ok(edgesF[o + 4] > 0 && edgesU[o + 6] >= 1); assert.notEqual(road, NAV_NONE); }
    if (road !== NAV_NONE) assert.ok(road < file.roads.length);
    if (flags & (NavEdgeFlag.PhaseA | NavEdgeFlag.PhaseB)) assert.notEqual(nodesU[b + 4], NAV_NONE, 'a phased edge ends at a signal');
  }
  assert.equal(nav.cellStart[nav.cellsX * nav.cellsZ], nav.cellWalls.length);
  for (const w of nav.cellWalls) assert.ok(w < nav.wallCount);
  for (let w = 0; w < nav.wallCount; w++) assert.ok(nav.walls[w * WW + 5] > nav.walls[w * WW + 4] + 2);
});

test('one-way streets have one driving direction', () => {
  const pairs = new Set<string>();
  for (let e = 0; e < nav.edgeCount; e++) if (nav.edgesU[e * EW + 5] & NavEdgeFlag.Drive) pairs.add(`${nav.edgesU[e * EW]}>${nav.edgesU[e * EW + 1]}`);
  let oneway = 0, twoway = 0;
  for (let e = 0; e < nav.edgeCount; e++) {
    if (!(nav.edgesU[e * EW + 5] & NavEdgeFlag.Drive)) continue;
    const back = pairs.has(`${nav.edgesU[e * EW + 1]}>${nav.edgesU[e * EW]}`);
    if (file.roads[nav.edgesU[e * EW + 7]].oneway) { assert.ok(!back); oneway++; } else { assert.ok(back); twoway++; }
  }
  assert.ok(oneway > 300 && twoway > 3000);
});

test('every signal holds cars in one phase while people cross in the other', () => {
  assert.ok(nav.signalCount >= 8);
  const cars = new Array<number>(nav.signalCount).fill(0);
  const byNode = new Map<number, number>();   // signal node -> phase of the cars that arrive there
  for (let e = 0; e < nav.edgeCount; e++) {
    const f = nav.edgesU[e * EW + 5], phase = f & (NavEdgeFlag.PhaseA | NavEdgeFlag.PhaseB), to = nav.edgesU[e * EW + 1];
    if (!phase || !(f & NavEdgeFlag.Drive)) continue;
    cars[nav.nodesU[to * NW + 4]]++; byNode.set(to, (byNode.get(to) ?? 0) | phase);
  }
  let crossings = 0;
  for (let e = 0; e < nav.edgeCount; e++) {
    const f = nav.edgesU[e * EW + 5], phase = f & (NavEdgeFlag.PhaseA | NavEdgeFlag.PhaseB);
    if (!phase || f & NavEdgeFlag.Drive) continue;
    assert.ok(f & NavEdgeFlag.Crossing);
    for (const end of [0, 1]) { const held = byNode.get(nav.edgesU[e * EW + end]); if (held) { assert.equal(held & phase, 0, 'cars and people share a phase'); crossings++; } }
  }
  cars.forEach((n, i) => assert.ok(n >= 1, `signal ${i} at ${nav.signalsF[i * SW]}, ${nav.signalsF[i * SW + 1]} controls no cars`));
  assert.ok(crossings > 20);
});

test('no walking edge passes through a wall', () => {
  const bad: string[] = [];
  for (let e = 0; e < nav.edgeCount; e++) {
    if (!(nav.edgesU[e * EW + 5] & NavEdgeFlag.Walk)) continue;
    const a = nav.edgesU[e * EW] * NW, b = nav.edgesU[e * EW + 1] * NW;
    if (!wallsClear(nav, nav.nodesF[a], nav.nodesF[a + 2], nav.nodesF[b], nav.nodesF[b + 2])) bad.push(`${file.roads[nav.edgesU[e * EW + 7]]?.id} at ${nav.nodesF[a]}, ${nav.nodesF[a + 2]}`);
  }
  assert.deepEqual(bad, []);
});

test('large roads have sidewalks and crossings', () => {
  let sidewalk = 0, crossing = 0, stairs = 0;
  for (let e = 0; e < nav.edgeCount; e++) {
    const f = nav.edgesU[e * EW + 5], L = nav.edgesF[e * EW + 2] / 2;
    if (f & NavEdgeFlag.Sidewalk) sidewalk += L; if (f & NavEdgeFlag.Crossing) crossing += L; if (f & NavEdgeFlag.Stairs) stairs += L;
  }
  assert.ok(sidewalk > 30000 && crossing > 1000 && stairs > 500, `${sidewalk} ${crossing} ${stairs}`);
});

test('walkers do not take the long way round', (t) => {
  // Each pair once took two to four times as far on foot as by car.
  const pairs: [string, number, number, number, number, number][] = [
    ['along Jegi-ro', -95, 224, 134, 178, 420], ['to the chair slide', -90, -347, -566, -524, 850], ['north gate to Gaeunsa', -90, -347, -430, -312, 620], ['to the library', -90, -347, -15, -296, 300]];
  for (const [name, ax, az, bx, bz, most] of pairs) {
    const path = world.route({ x: ax, y: world.terrainHeight(ax, az), z: az }, { x: bx, y: world.terrainHeight(bx, bz), z: bz }, 'walk'); assert.ok(path, name);
    let length = 0; for (let i = 1; i < path.length; i++) length += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
    t.diagnostic(name + ': ' + length.toFixed(0) + ' m'); assert.ok(length < most, name + ' takes ' + length.toFixed(0) + ' m');
  }
});

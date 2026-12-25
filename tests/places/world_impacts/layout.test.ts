import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import type { Out } from '../../../src/city/buildings/parts.ts';
import { SheetFull, SignSheet } from '../../../src/city/signs/sheet.ts';
import { Builder } from '../../../src/city/core/geo.ts';
import { wallDistance } from '../../../src/city/props/ground.ts';
import { buildStreet } from '../../../src/city/props/street.ts';
import { isTree } from '../../../src/city/props/trees.ts';
import { STANDS } from '../../../src/places/chamsari_life/sites.ts';
import { isOwn, KINDS, OWN_KINDS } from '../../../src/places/world_impacts/kinds.ts';
import { cityThings, HYDRANT_PLACES, planLayout } from '../../../src/places/world_impacts/layout.ts';
import { shapeOf, SHAPES } from '../../../src/places/world_impacts/stock.ts';
import { loadIndex, loadWorld } from '../../city/helpers.ts';

const ix = loadIndex(loadWorld()), all = planLayout(ix, STANDS.map((s) => [s.x, s.z] as const)), own = all.props.filter((p) => isOwn(p.kind));
/** What the city itself draws in a chunk. */
function drawn(key: string) {
  for (let density = 40; ; density /= 2) { const b = new Builder([0, 0, 0], false), o: Out = { b, sheet: new SignSheet(4096, density), fonts: new Map(), near: true, rich: false, props: {} }; try { buildStreet(ix, key, o); } catch (e) { if (e instanceof SheetFull && density > 1) continue; throw e; } const steel = b.finish().parts.filter((p) => p.material === 'metalPainted'); return { props: o.props, has: (x: number, y: number, z: number, r: number): boolean => steel.some((p) => { for (let i = 0; i < p.position.length; i += 3) if (Math.abs(p.position[i + 1]! - y) < 0.03 && Math.hypot(p.position[i]! - x, p.position[i + 2]! - z) < r) return true; return false; }) }; }
}

test('trees and lamps stand to the millimetre where the city draws them', () => {
  let trees = 0, lamps = 0; for (const key of ['0_0', '-1_-1', '-4_4', '-6_6', '-3_4', '-2_-3', '1_-2', '-4_3']) {
    const mine = cityThings(ix, key), city = drawn(key).props, row = (p: readonly number[]): string => p.slice(0, 5).map((v) => v.toFixed(3)).join(), theirs = Object.entries(city).filter(([n]) => isTree(n)).flatMap(([n, l]) => l.map((p) => n + row(p))).sort();
    assert.deepEqual(mine.trees.map((t) => t.name + row([t.x, t.y, t.z, t.yaw, t.scale])).sort(), theirs, key); assert.deepEqual(mine.props.filter((p) => p.kind === 'lampPost').map((p) => row([p.x, p.y, p.z, p.yaw, p.scale])).sort(), (city.lampPost ?? []).map(row).sort(), key); trees += theirs.length; lamps += city.lampPost?.length ?? 0;
  } assert.ok(trees > 200 && lamps > 20, trees + ' trees, ' + lamps + ' lamps');
});
test('bollards, bins, campus lamps and poles stand on what the city draws', () => {
  const seen: Record<string, number> = {}; for (const key of ['0_0', '-1_-1', '-4_4', '-6_6', '-3_4', '1_-2']) { const { has } = drawn(key); for (const p of cityThings(ix, key).props) { const [y, r] = p.kind === 'bollard' ? [0.72, 0.07] : p.kind === 'litterBin' ? [1, 0.48] : p.kind === 'campusLamp' ? [0.95, 0.12] : [0, 0]; if (!r) continue; assert.ok(has(p.x, p.y + y!, p.z, r!), p.kind + ' at ' + p.x.toFixed(1) + ', ' + p.z.toFixed(1) + ' is not in chunk ' + key); seen[p.kind] = (seen[p.kind] ?? 0) + 1; } } assert.ok(seen.bollard! > 30 && seen.campusLamp! > 5 && seen.litterBin! > 0, JSON.stringify(seen));
});
test('hydrants stand along Anam-ro, on Chamsari-gil and in front of the main gate', () => {
  const h = all.props.filter((p) => p.kind === 'hydrant'); assert.ok(h.length > 30, h.length + ' hydrants'); for (const [x, z] of HYDRANT_PLACES) assert.ok(h.some((p) => Math.hypot(p.x - x, p.z - z) < 15), 'none near ' + x + ', ' + z); const roads = ix.data.roads.filter((r) => r.name === '안암로').flatMap((r) => r.points); assert.ok(h.filter((p) => roads.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 30)).length >= 8); for (const a of h) for (const b of h) assert.ok(a === b || Math.hypot(a.x - b.x, a.z - b.z) >= 30);
});
test('own things keep off roads, houses, steps, trees and each other', () => {
  const others = [...all.trees, ...all.props.filter((p) => !isOwn(p.kind))]; assert.deepEqual([...new Set(own.map((p) => p.kind))].sort(), [...OWN_KINDS].sort()); for (const p of own) { const at = p.kind + ' at ' + p.x.toFixed(1) + ', ' + p.z.toFixed(1); assert.ok(ix.roadEdge(p.x, p.z) >= 0.1, at + ' is on the road'); assert.ok(wallDistance(ix, p.x, p.z, 1) >= 0.3, at + ' is in a wall'); assert.ok(!ix.open(p.x, p.z), at); assert.ok(STANDS.every((s) => Math.hypot(s.x - p.x, s.z - p.z) > 1.3), at + ' stands in street furniture'); for (const o of others) if (Math.abs(o.x - p.x) < 1 && Math.abs(o.z - p.z) < 1) assert.ok(Math.hypot(o.x - p.x, o.z - p.z) > 0.5, at + ' touches a tree or post'); }
  const list = [...own].sort((a, b) => a.x - b.x); for (let i = 0; i < list.length; i++) for (let k = i + 1; k < list.length && list[k]!.x - list[i]!.x < 0.4; k++) assert.ok(Math.hypot(list[k]!.x - list[i]!.x, list[k]!.z - list[i]!.z) > 0.4, 'two things in one place');
});
test('the loose things of the sandbox have room', () => { const map = JSON.parse(readFileSync(new URL('../../../public/content/map.json', import.meta.url), 'utf8')) as { litter: { at: [number, number] }[] }; const tight = map.litter.filter((q) => own.some((p) => Math.hypot(p.x - q.at[0], p.z - q.at[1]) < 0.35)); assert.deepEqual(tight, []); });
test('the same map always gives the same places', () => { assert.deepEqual(planLayout(ix, STANDS.map((s) => [s.x, s.z] as const)), all); });
test('every shape fits the body that flies, and broken lamps do not glow', () => {
  for (const n of SHAPES) { const g = shapeOf(n), p = g.getAttribute('position'); g.computeBoundingBox(); const b = g.boundingBox!; assert.ok(p.count > 20 && p.count < 9000, n + ' has ' + p.count + ' corners'); assert.ok(b.min.y > -0.35 && b.min.y < 0.1, n); if (n !== 'stump' && n !== 'flange') { const tall = KINDS[n].half[1] * 2; assert.ok(Math.abs(b.max.y - tall) < 0.6, n + ' is ' + b.max.y.toFixed(2) + ' m high, its body ' + tall.toFixed(2)); } const look = g.getAttribute('aSurface'); for (let i = 0; i < look.count; i++) assert.ok(n !== 'lampPost' && n !== 'campusLamp' || look.getZ(i) === 0); g.dispose(); }
});

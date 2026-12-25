import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

type Entry = { v: unknown; unit: string; tol: number; kind: string; ref: string; how: string; why?: string };
type File = { place: string; checks: { name: string; error: number }[]; values: Record<string, Entry> };
const root = new URL('../../assets-src/campus/', import.meta.url);
const files = readdirSync(new URL('dims/', root)).filter((f) => f.endsWith('.json'));
const load = (f: string): File => JSON.parse(readFileSync(new URL('dims/' + f, root), 'utf8')) as File;

/** Numbers a place script may write directly. Everything else has to come from a dimension file. */
const FREE = new Set(['0', '1', '2', '0.5', '.5', '0.0', '1.0', '2.0']);
export function strayNumbers(source: string): string[] {
  const code = source.replace(/"""[\s\S]*?"""/g, '').replace(/#.*$/gm, '').replace(/[rf]?"(?:\\.|[^"\\\n])*"|[rf]?'(?:\\.|[^'\\\n])*'/g, '');
  // Sums and products of bare numbers would let a dimension through in pieces, so they count as stray too.
  const pieced = [...code.matchAll(/(?<![\w.\])])\d+\.?\d*\s*[-+*\/]\s*\d+\.?\d*(?![\w.])/g)].map((m) => m[0]);
  return [...pieced, ...code.matchAll(/(?<![\w.])(\d+\.?\d*|\.\d+)(?![\w.])/g)].map((m) => typeof m === 'string' ? m : m[1]!).filter((n) => !FREE.has(n));
}

test('every dimension carries a usable source', () => {
  assert.ok(files.includes('kit.json') && files.includes('main_hall.json'));
  for (const f of files) for (const [key, e] of Object.entries(load(f).values)) {
    const at = f + ' ' + key;
    assert.ok(['drawing', 'photo', 'text', 'map', 'assumed'].includes(e.kind), at);
    assert.ok(['printed', 'measured', 'chosen'].includes(e.how), at);
    assert.ok(e.v !== null && e.v !== undefined && Number.isFinite(e.tol) && e.unit.length > 0, at);
    if (e.kind === 'assumed') assert.ok((e.why ?? '').length > 10, at + ' has no reason');
    else assert.match(e.ref, /\S+ p\.\d+|https?:|wm_\d+/, at);
  }
});

test('sheet calibration agrees with dimensions it was not fitted to', () => {
  for (const f of files) for (const c of load(f).checks) assert.ok(Math.abs(c.error) <= 0.02, f + ' ' + c.name + ' ' + c.error);
  assert.ok(load('main_hall.json').checks.length >= 20);
});

test('place scripts contain no unsourced numbers', () => {
  assert.deepEqual(strayNumbers('x = d("a") * 2  # 7.4 m\ny = p1 - 1'), []);
  assert.deepEqual(strayNumbers('x = d("a") + 7.4'), ['7.4']);
  assert.deepEqual(strayNumbers('x = f(2 + 2 + 1)').length > 0, true);
  assert.deepEqual(strayNumbers('x = 1 + 0.5').length > 0, true);
  assert.deepEqual(strayNumbers('x = (n - 1) / 2'), []);
  for (const f of readdirSync(new URL('places/', root)).filter((n) => n.endsWith('.py'))) {
    assert.deepEqual(strayNumbers(readFileSync(new URL('places/' + f, root), 'utf8')), [], f);
  }
});
test('the lamps that light the plaza stand where the model has them', async () => {
  const d = JSON.parse(readFileSync(new URL('dims/central_plaza.json', root), 'utf8')), v = (k: string): unknown => (d.values ?? d)[k].v;
  const text = readFileSync(new URL('../../src/places/campus/plaza_materials.ts', import.meta.url), 'utf8'), m = /PLAZA_LAMPS = \{ posts: (\[\[.*?\]\]), height: ([\d.]+), beds: (\[.*?\]) \}/.exec(text)!;
  assert.deepEqual(JSON.parse(m[1]!.replace(/\.0\b/g, '')), v('lamps.posts')); assert.equal(Number(m[2]), (v('lamps.post') as number[])[1]); assert.deepEqual(JSON.parse(m[3]!.replace(/\.0\b/g, '')), (v('lamps.beds') as number[]).slice(0, 4));
});
test('every tree the city plants on the plaza stands in a pit of the model', () => {
  const d = load('central_plaza.json').values, at = d['trees.map']!.v as number[][], o = d['site.origin']!.v as number[], yaw = d['site.yaw']!.v as number, pit = d['pit']!.v as number;
  const world = JSON.parse(readFileSync(new URL('../../public/data/world.json', import.meta.url), 'utf8')) as { points: { kind: string; p: number[] }[] };
  let seen = 0;
  for (const q of world.points) {
    if (q.kind !== 'tree') continue;
    const dx = q.p[0]! - o[0]!, dz = q.p[1]! - o[2]!, x = dx * Math.cos(yaw) - dz * Math.sin(yaw), y = -(dx * Math.sin(yaw) + dz * Math.cos(yaw));
    if (Math.abs(x) > 40 || y < -45 || y > 80) continue;
    seen++; assert.ok(at.some((t) => Math.abs(t[0]! - x) < pit - 0.3 && Math.abs(t[1]! - y) < pit - 0.3), x.toFixed(1) + ' ' + y.toFixed(1));
  }
  assert.ok(seen >= 40);
});

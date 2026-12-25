/** Story and side missions without playing them: texts that fit, places that can be reached, and no dead end in what opens when. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { world } from '../world/load.ts';
import { files, index, load } from './load.ts';
import { missionOf, needsMoment, Progress, seeded } from './flow.ts';

const all = load(), missions = files.map((f) => f.data);
/** Two lines of the subtitle at 1280 x 800: 40 em wide, set in 1.2 em, speaker included. */
const SUBTITLE = 62, PROMPT = 26, OBJECTIVE = 46, HINT = 60, CHOICE = 54;
const walk = (v: unknown, f: (key: string, value: unknown) => void, key = ''): void => { f(key, v); if (Array.isArray(v)) for (const x of v) walk(x, f); else if (typeof v === 'object' && v !== null) for (const [k, x] of Object.entries(v)) walk(x, f, k); };
const isLine = (v: unknown): v is [string | null, string] => Array.isArray(v) && v.length === 2 && typeof v[1] === 'string' && (v[0] === null || typeof v[0] === 'string');

test('every index lists exactly the files of its folder', () => {
  for (const dir of ['story', 'side'] as const) assert.deepEqual([...index[dir]].sort(), files.filter((f) => f.file.startsWith(dir)).map((f) => f.file.slice(dir.length + 1)).sort());
});
test('no text is longer than the place where it is shown', () => {
  const bad: string[] = [], max = (id: string, what: string, t: string | undefined, n: number): void => { if (t !== undefined && t.length > n) bad.push(id + ' ' + what + ' ' + t.length + '/' + n + ': ' + t); };
  for (const m of missions) {
    walk(m, (k, v) => { if (k === 'say' || k === 'intro') for (const l of v as unknown[]) if (isLine(l)) max(m.id, k, (l[0] ?? '') + l[1], SUBTITLE); });
    for (const l of [...m.success, ...m.gold, ...Object.values(m.fail)]) max(m.id, 'result', l, SUBTITLE);
    max(m.id, 'prompt', m.prompt, PROMPT);
    for (const s of m.steps) {
      max(m.id, 'objective', s.objective, OBJECTIVE); max(m.id, 'hint', s.hint, HINT); for (const t of s.talk ?? []) max(m.id, 'talk', t.text, PROMPT);
      if (s.ask) { max(m.id, 'question', (s.ask.who ? m.cast?.[s.ask.who].name ?? '' : '') + s.ask.text, SUBTITLE); max(m.id, 'answers', s.ask.answers.map((a) => 'A ' + a.text).join('   '), CHOICE); }
    }
  }
  assert.deepEqual(bad, []);
});
test('no line is used twice, and the words stay away from what the story avoids', () => {
  const seen = new Map<string, string>(), bad: string[] = [];
  for (const m of missions) {
    walk(m.steps, (k, v) => { if (k !== 'say') return; for (const l of v as unknown[]) if (isLine(l) && l[1].length > 14) { const was = seen.get(l[1]); if (was && was !== m.id) bad.push(m.id + ' repeats ' + was + ': ' + l[1]); seen.set(l[1], m.id); } });
    const t = JSON.stringify(m); for (const w of ['소주', '막걸리', '맥주', '술에', '자살', '죽었', '죽어', '죽을', '사망', '장애', '병신', '연세', '세브란스', '교회', '절에', '스님', '카카오', '네이버', '배민']) if (t.includes(w)) bad.push(m.id + ' uses ' + w);
  }
  assert.deepEqual(bad, []);
});
test('every place is outside, on foot from the gate, and each leg leads on from the one before', () => {
  const bad: string[] = [], at = (m: Mission, p: unknown): readonly [number, number] | null => { if (Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number')) return p as unknown as [number, number]; if (typeof p !== 'string') return null; if (p.startsWith('@')) return m.places?.[p.slice(1)] ?? null; const c = m.cast?.[p]; return c ? at(m, c.at) : null; };
  for (const m of missions) {
    const spots: [string, readonly [number, number]][] = [];
    const push = (what: string, p: unknown): void => { const q = at(m, p); if (q) spots.push([what, q]); };
    push('start', m.at); for (const [k, v] of Object.entries(m.places ?? {})) push('places.' + k, v); for (const [k, c] of Object.entries(m.cast ?? {})) { push('cast.' + k, c.at); for (const q of c.patrol ?? []) push('patrol.' + k, q); }
    walk(m.steps, (k, v) => { if (k === 'to') push('to', v); if (k === 'items' && Array.isArray(v)) for (const q of v) push('item', q); });
    for (const [what, [x, z]] of spots) { const b = world.buildingAt(x, z); if (b) bad.push(m.id + ' ' + what + ' [' + x + ', ' + z + '] inside ' + (b.name ?? b.id)); else if (!world.route({ x: 0, y: 0, z: 0 }, { x, y: 0, z }, 'walk')) bad.push(m.id + ' ' + what + ' [' + x + ', ' + z + '] cannot be reached'); }
    let from = at(m, m.at); for (const s of m.steps) { const to = at(m, s.to); if (from && to && Math.hypot(from[0] - to[0], from[1] - to[1]) > 5 && !world.route({ x: from[0], y: 0, z: from[1] }, { x: to[0], y: 0, z: to[1] }, 'walk')) bad.push(m.id + ' ' + s.id + ': no way from ' + from + ' to ' + to); from = to ?? from; }
  }
  assert.deepEqual([...new Set(bad)], []);
});
// Somebody who puts the story off until nearly all else is done is left with a chain of story missions: allowed for one order in a hundred, and only among the last fifth of all things.
test('everything opens sooner or later, whatever is done first, and three things are open until the very end', () => {
  const things = [...all.activities, ...all.missions], early: string[] = [], thin = new Set<number>();
  for (let seed = 1; seed <= 2000; seed++) {
    const p = new Progress(all), rng = seeded(seed);
    for (;;) {
      const open = p.open(), left = things.filter((d) => !p.done.has(d.id)).length; if (!left) break;
      assert.ok(open.length, 'seed ' + seed + ': nothing is open, still locked: ' + things.filter((d) => !p.done.has(d.id)).map((d) => d.id).join(', '));
      // Missions that need rain, night or a certain hour do not count as something to do right now.
      const now = open.filter((d) => !needsMoment(missionOf(d)?.when) && !d.weather && !d.night); if (now.length < 3 && left > 8) { thin.add(seed); if (left > things.length / 5) early.push('seed ' + seed + ' with ' + left + ' left: ' + now.map((d) => d.id).join(', ')); }
      // Curious players follow the story about every third time; a player who refuses it is left with it in the end.
      const story = open.find((d) => d.id.startsWith('story.')); p.finish((story && rng() < 0.34 ? story : open[Math.floor(rng() * open.length)]).id);
    }
  }
  assert.deepEqual(early.slice(0, 5), []); assert.ok(thin.size <= 20, thin.size + ' of 2000 orders have a moment with fewer than three open things');
});
// The engine replaces the lines of an activity as a whole; a missing success line stops the mission at the moment it is won.
test('a mission that rewrites the lines of an activity rewrites all of them', () => {
  const bad = missions.flatMap((m) => m.steps.flatMap((s) => { const l = s.play?.override?.lines as { success?: string[]; fail?: Record<string, string> } | undefined, base = all.activities.find((a) => a.id === s.play?.activity); return l && base && (!l.success?.length || Object.keys(base.lines.fail).some((k) => !l.fail?.[k])) ? [m.id + ' ' + s.id] : []; }));
  assert.deepEqual(bad, []);
});
// The engine moves a car that is more than 12 m away to the player's feet, onto whatever is there: a flower bed holds a bus for ever.
test('a car to sit in at the start stands within reach of the start', () => {
  const bad = missions.flatMap((m) => (m.steps[0].enter ?? []).flatMap((a) => { const at = typeof a.seat === 'string' ? m.cast?.[a.seat]?.at : undefined; return Array.isArray(at) && Array.isArray(m.at) && Math.hypot(Number(at[0]) - Number(m.at[0]), Number(at[1]) - Number(m.at[1])) > 11 ? [m.id + ' ' + String(a.seat)] : []; }));
  assert.deepEqual(bad, []);
});
test('the story alone leads to graduation', () => {
  const p = new Progress(all), order: string[] = [];
  for (;;) { const next = p.open().find((d) => d.id.startsWith('story.')); if (!next) break; p.finish(next.id); order.push(next.id); }
  assert.equal(order.at(-1), 'story.s8-grad'); assert.equal(order.length, files.filter((f) => f.file.startsWith('story')).length);
});

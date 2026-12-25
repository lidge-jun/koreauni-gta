/**
 * Side missions: all of them stand in the open on the finished map, and the twelve signature Korea University stories use the whole
 * script format (escort, bonus goals, flags with reward branches, checkpoints) and can be played to the end both ways.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import { contentSpecs } from '../../src/gameplay/module.ts';
import type { Condition, Mission, Rule } from '../../src/gameplay/script/format.ts';
import { LANDMARKS } from '../../src/world/landmarks.ts';
import type { LandmarkKey } from '../../src/world/landmarks.ts';
import { play, STYLES } from '../content/play.ts';
import { world } from '../world/load.ts';
import { content, freeSave, onMissions, player, rawContent } from './support.ts';

const folder = new URL('../../public/content/side/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', folder), 'utf8')) as string[];
const side = index.map((name) => ({ name, data: JSON.parse(readFileSync(new URL(name + '.json', folder), 'utf8')) as Mission }));
const of = (name: string): Mission => side.find((s) => s.name === name)!.data;
const SIGNATURE = ['ta-dayoff', 'night-shuttle', 'ghost-tour', 'tiger-derby', 'hosp-cranes', 'town-cats', 'squirrel-deal', 'snack-war', 'night-piano', 'move-day', 'band-busk', 'ward-birthday'] as const;

// ---- places

type Ring = readonly (readonly [number, number])[];
const inRing = (x: number, z: number, ring: Ring): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside; }
  return inside;
};
/** What is wrong with a point that is meant to be outdoors, or null. */
const wrong = (x: number, z: number): string | null => {
  const b = world.bounds; if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return 'is outside the world';
  const house = world.buildingAt(x, z); if (house) return 'is inside ' + (house.name ?? house.id);
  const hole = world.holes.find((h) => inRing(x, z, h.ring)); if (hole) return 'is over the terrain opening ' + hole.id;
  return world.route({ x: 0, y: 0, z: 0 }, { x, y: 0, z }, 'walk') ? null : 'cannot be reached on foot';
};
interface Point { path: string; x: number; z: number; indoor: boolean }
/** Every [x, z] of a mission. Only an 'inside' condition that asks for a room may point into a building. */
function points(v: unknown, path = '', indoor = false, out: Point[] = []): Point[] {
  if (typeof v === 'string' && v.startsWith('#')) { const l = LANDMARKS[v.slice(1) as LandmarkKey]; out.push({ path, x: l.x, z: l.z, indoor }); }
  else if (Array.isArray(v)) {
    if (v.length === 2 && v.every((n) => typeof n === 'number')) { if (!path.endsWith('.every')) out.push({ path, x: v[0] as number, z: v[1] as number, indoor }); }
    else if (!(v.length === 3 && v.every((n) => typeof n === 'number'))) v.forEach((x, i) => { points(x, path + '[' + i + ']', indoor, out); });
  } else if (typeof v === 'object' && v !== null) for (const [k, x] of Object.entries(v)) {
    const room = k === 'inside' && typeof x === 'object' && x !== null && ('place' in x || ('tag' in x && ['indoor', 'interior'].includes(x.tag as string)));
    points(x, path + '.' + k, indoor || room, out);
  }
  return out;
}

test('every side mission file is listed once and passes the content check', () => {
  const disk = readdirSync(folder).filter((f) => f.endsWith('.json') && f !== 'index.json').map((f) => f.slice(0, -5)).sort();
  assert.deepEqual([...index].sort(), disk); assert.equal(new Set(index).size, index.length); assert.equal(index.length, 152);
  const checked = checkContent(rawContent(), contentSpecs);
  assert.equal(checked.missions.filter((d) => d.id.startsWith('side.')).length, 152);
});
test('the place check notices buildings, terrain openings and the edge of the world', () => {
  assert.match(wrong(-262, 66) ?? '', /is inside/); assert.match(wrong(-60, -45) ?? '', /terrain opening central_plaza/); assert.match(wrong(5000, 0) ?? '', /outside the world/); assert.equal(wrong(-42, 1.5), null);
  const found = points({ goal: { inside: { at: [1, 2], tag: 'indoor' } }, on: { inside: { at: [3, 4], r: 5 } }, rules: [{ every: [6, 9], items: [[5, 6]] }], shot: { path: [[1, 2, 3]] } });
  assert.deepEqual(found.map((p) => [p.x, p.indoor]), [[1, true], [3, false], [5, false]]);
});
test('no outdoor coordinate of any side mission is in a building, over a terrain opening or off the map', () => {
  const bad: string[] = []; let count = 0;
  for (const { name, data } of side) for (const p of points(data)) { if (p.indoor) continue; count++; const why = wrong(p.x, p.z); if (why) bad.push(name + p.path + ' [' + p.x + ', ' + p.z + '] ' + why); }
  assert.deepEqual(bad, []); assert.ok(count > 1000, 'only ' + count + ' coordinates were found');
});

// ---- the twelve signature stories

const rulesOf = (m: Mission): Rule[] => [...(m.rules ?? []), ...m.steps.flatMap((s) => s.rules ?? [])];
const flagsIn = (c: Condition): string[] => [...JSON.stringify(c).matchAll(/"flag":"([^"]+)"/g)].map((x) => x[1]);
for (const name of SIGNATURE) test(name + ' is a story of four to six steps with company, bonus goals and consequences', () => {
  const m = of(name), bonuses = m.steps.flatMap((s) => s.bonus ?? []), branches = m.reward.branches ?? [];
  assert.ok(m.steps.length >= 4 && m.steps.length <= 6, m.steps.length + ' steps');
  assert.ok(m.steps.filter((s) => s.checkpoint).length >= 3, 'needs checkpoints'); assert.ok(m.steps.every((s) => s.objective), 'every step needs an objective');
  const escorts = rulesOf(m).filter((r) => r.type === 'escort');
  assert.ok(escorts.length >= 1, 'needs an escort'); assert.ok(escorts.every((r) => typeof r.warn === 'string' && Array.isArray(r.arrive)), 'an escort needs its own words and an arrival');
  assert.ok(bonuses.length >= 2, 'needs bonus goals'); for (const b of bonuses) { assert.ok((b.money ?? 0) > 0, b.id + ' pays nothing'); assert.ok(b.line, b.id + ' has no praise'); }
  assert.ok(branches.length >= 2, 'needs reward branches'); assert.ok(branches.every((b) => (b.money ?? 0) > 0 && b.note), 'a branch needs money and a note');
  // Each flag of a branch is set by an answer, and another answer clears it, so that a retry cannot be paid for both.
  const flags = branches.flatMap((b) => flagsIn(b.when)), told = JSON.stringify(m.steps.map((s) => s.ask?.answers ?? []));
  assert.ok(flags.length >= 1, 'needs a branch on a choice');
  for (const f of flags) { assert.ok(told.includes('{"flag":{"name":"' + f + '"}}'), f + ' is never set by an answer'); assert.ok(told.includes('{"flag":{"name":"' + f + '","value":false}}'), f + ' is never cleared by an answer'); }
});
test('the signature stories use the object form of inside and name real places of the campus', () => {
  const text = JSON.stringify(SIGNATURE.map(of));
  assert.ok((text.match(/"inside":\{/g) ?? []).length >= 4);
  for (const place of ['참살이길', '다람쥐길', '중앙광장', '정후', '안암병원', '순환셔틀', '하나스퀘어', '인문사회관', '안암학사', '개운산', '제기동']) assert.ok(text.includes(place), place + ' is missing');
});

const defs = content().missions;
interface World { done: string[]; clock: number }
/** A state of the world in which a mission is offered, with everything that had to come before it. */
const suit = (c: Condition | undefined, o: World): World => {
  if (!c) return o; const [k, v] = Object.entries(c)[0] as [string, never];
  if (k === 'all') for (const x of v as Condition[]) suit(x, o);
  else if (k === 'done') { if (!o.done.includes(v)) { o.done.push(v); suit((defs.find((d) => d.id === v)?.params.mission as Mission | undefined)?.when, { ...o }); } }
  else if (k === 'night') o.clock = v ? 1290 : 780;
  return o;
};
const paidBy = new Map<string, string[]>();
for (const name of SIGNATURE) for (const [n, style] of STYLES.slice(0, 2).entries()) test(name + ' can be played to the end, ' + (n ? 'walking and with the last answers' : 'running and with the first answers'), async (t) => {
  const m = of(name), d = defs.find((x) => x.id === m.id)!, w = suit(m.when, { done: [], clock: 780 });
  // Automatic missions count as finished, so that the story does not start something else.
  const done = [...defs.filter((x) => (x.params.mission as Mission).auto).map((x) => x.id), ...w.done];
  const missions = { opening: { state: 'done', step: 10, best: 1 }, ...Object.fromEntries(done.map((id) => [id, { state: 'done', step: 0, best: 1 }])) };
  const p = onMissions(await player({ save: freeSave({ clockMinutes: w.clock, missions, player: { position: { x: d.at[0], y: 0, z: d.at[1] }, credits: 20, money: 20000 } }) as SaveV1 }));
  await p.h.api.step(5); await p.h.api.teleport({ x: d.at[0], z: d.at[1] });
  const r = await play(p as never, m.id, style, { prompt: m.prompt!, ...(name === 'town-cats' ? { order: ['회색', '노랑', '까망'] } : {}) }), res = r.look.hud.result;
  t.diagnostic(r.seconds.toFixed(0) + ' s, retries ' + r.retries + ', ' + JSON.stringify(res));
  assert.deepEqual(p.h.errors, []); assert.ok(res, "stuck at '" + r.look.hud.objective + "' (" + r.look.hud.hint + ') ' + JSON.stringify(p.h.api.state().player.position)); assert.notEqual(res.medal, 'fail', res.line);
  assert.deepEqual(m.steps.map((s) => s.objective!).filter((o) => !r.objectives.includes(o)), [], 'steps that were never shown');
  const notes = res.rewards.join('\n'); assert.match(notes, /보너스: /, 'no bonus goal was met');
  // The two ways to play give different answers, so together they have to be paid by different branches.
  const paid = (m.reward.branches ?? []).filter((b) => flagsIn(b.when).length > 0 && notes.includes(b.note!)).map((b) => b.note!); assert.ok(paid.length >= 1, 'no branch was paid');
  const before = paidBy.get(name); if (before) assert.notDeepEqual(paid, before, 'the choice changed nothing'); else paidBy.set(name, paid);
});

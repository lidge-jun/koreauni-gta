import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { lengthOf, SONGS } from '../../src/audio/busking.ts';
import { radioState, STATIONS } from '../../src/audio/cues.ts';
import { blendAt, kindOfEngine, RPM } from '../../src/audio/engines.ts';
import { CEILING, soft } from '../../src/audio/mixer.ts';
import { chaseLayers, moodOf, type Situation } from '../../src/audio/score.ts';
import { climb, render, SOUNDS, string, type MadeName } from '../../src/audio/synth.ts';
import { bedLevels } from '../../src/audio/surroundings.ts';
import { doppler } from '../../src/audio/voices.ts';
import { ARCHETYPES } from '../../src/contracts/archetypes.ts';
import { EntityKind } from '../../src/contracts/entity.ts';

test('the limiter never passes its ceiling and leaves quiet sound alone', () => { for (let x = -6; x <= 6; x += 0.01) { assert.ok(Math.abs(soft(x)) <= CEILING); if (Math.abs(x) <= 0.6) assert.equal(soft(x), x); assert.ok(soft(x + 0.01) >= soft(x)); } });
test('engine loops cross over without a hole in level', () => {
  for (const pts of Object.values(RPM)) for (let r = pts[0]; r <= pts[pts.length - 1]; r += 25) { const m = blendAt(pts, r); assert.ok(Math.abs(m.ga ** 2 + m.gb ** 2 - 1) < 1e-9); assert.ok(pts[m.a] <= r && r <= pts[m.b]); assert.ok(r / pts[m.a] < 2 && r / pts[m.b] > 0.5, 'no loop is pitched by more than an octave'); }
});
test('every vehicle a player can drive has an engine sound', () => { for (const [k, a] of Object.entries(ARCHETYPES)) if (a.kind === EntityKind.Vehicle) assert.ok(kindOfEngine(k), k); });
const calm: Situation = { screen: 'playing', warning: 0, timer: false, night: 0, driving: false, station: 1, onPhone: false };
test('danger is heard before the clock, the clock before the radio', () => {
  assert.equal(moodOf(calm), 'campus'); assert.equal(moodOf({ ...calm, night: 1 }), 'night'); assert.equal(moodOf({ ...calm, driving: true }), 'radio'); assert.equal(moodOf({ ...calm, driving: true, station: 0 }), 'campus');
  assert.equal(moodOf({ ...calm, driving: true, timer: true }), 'rush'); assert.equal(moodOf({ ...calm, driving: true, timer: true, warning: 1 }), 'chase');
});
test('the chase gets louder with every warning level', () => { let last = 0; for (let w = 0; w <= 5; w++) { const s = chaseLayers(w).reduce((a, b) => a + b, 0); assert.ok(w === 0 ? s === 0 : s > last, String(w)); last = s; } });
test('places sound different', () => {
  const at = { university: true, mainRoad: 200, water: 300, surface: 'grass', night: 0, rain: 0, covered: false }; assert.ok(bedLevels(at).campus > 0.9 && bedLevels(at).street === 0); assert.ok(bedLevels({ ...at, university: false, mainRoad: 5 }).street > 0.9); assert.ok(bedLevels({ ...at, night: 1 }).night > 0.9 && bedLevels({ ...at, night: 1 }).campus === 0); assert.equal(bedLevels({ ...at, surface: 'ice' }).rink, 1); assert.ok(bedLevels({ ...at, water: 10 }).stream > 0.9);
});
test('approaching sources rise and leaving ones fall', () => { assert.ok(doppler(15) > 1.04 && doppler(-15) < 0.96); assert.equal(doppler(0), 1); });
test('every sound the game asks for exists and matches the manifest', () => {
  const list = JSON.parse(readFileSync('public/assets/audio/manifest.json', 'utf8')) as { id: string; url: string; bytes: number; sha256: string; licence: string }[], ids = new Set(list.map((e) => e.id)), table = JSON.parse(readFileSync('public/assets/audio/sounds.json', 'utf8')) as { files: Record<string, { loop: unknown }>; shots: Record<string, unknown> };
  for (const e of list) { const data = readFileSync(`public/${e.url}`); assert.equal(data.length, e.bytes, e.id); assert.equal(createHash('sha256').update(data).digest('hex'), e.sha256, e.id); assert.equal(e.licence, 'project-original'); }
  for (const id of Object.keys(table.files)) assert.ok(ids.has(`audio.${id}`), id); for (const v of STATIONS) for (const s of v.songs) assert.ok(table.files[s.file] ?? SONGS[s.file], s.file); for (const [k, pts] of Object.entries(RPM)) for (const r of pts) for (const l of ['on', 'off']) assert.ok(table.files[`engine_${k}_${r}_${l}`]?.loop, `${k} ${r}`);
  const code = ['module', 'surroundings', 'score'].map((f) => readFileSync(`src/audio/${f}.ts`, 'utf8')).join('\n'), used = [...code.matchAll(/shots\.play\('([a-z_]+)'/g)].map((m) => m[1]); assert.ok(used.length > 8); for (const u of used) assert.ok(table.shots[u] ?? (u in SOUNDS || table.files[u]), u);
  for (const c of [...readFileSync('src/audio/cues.ts', 'utf8').matchAll(/export type Cue = ([^;]+);/g)][0][1].matchAll(/'(\w+)'/g)) assert.ok(table.shots[`ui_${c[1]}`] ?? `ui_${c[1]}` in SOUNDS, c[1]); assert.ok(existsSync('public/assets/ui/fonts/IBMPlexSansKR.OFL.txt'));
});
test('made sounds are clean: right peak, no offset, silent ends', () => {
  for (const name of Object.keys(SOUNDS) as MadeName[]) for (const sr of [44100, 48000]) {
    const d = render(name, sr), want = SOUNDS[name].peak; let top = 0, sum = 0, power = 0; for (const v of d) { assert.ok(Number.isFinite(v), name); top = Math.max(top, Math.abs(v)); sum += v; power += v * v; }
    assert.ok(Math.abs(top - want) < 1e-6 && top < 1, `${name} peak ${top}`); assert.ok(Math.abs(sum / d.length) < 0.004, `${name} offset ${sum / d.length}`); assert.ok(Math.abs(d[0]) < 1e-3 && Math.abs(d[d.length - 1]) < 1e-3, `${name} ends`); assert.ok(Math.sqrt(power / d.length) > 0.02, `${name} is silent`);
  }
});
test('strings are in tune and longer combos sound higher', () => {
  const sr = 48000, hz = 196, d = string(hz, 1, 0.2, sr); let best = 0, lag = 0; for (let k = Math.floor(sr / hz * 0.9); k < sr / hz * 1.1; k++) { let c = 0; for (let i = 4000; i < 12000; i++) c += d[i] * d[i + k]; if (c > best) { best = c; lag = k; } } assert.ok(Math.abs(sr / lag / hz - 1) < 0.012, String(sr / lag));
  for (let i = 1; i < 8; i++) assert.ok(climb(i) > climb(i - 1)); assert.equal(climb(50), climb(7)); assert.equal(climb(0), 1);
});
test('the busking songs are complete', () => { for (const [id, s] of Object.entries(SONGS)) { assert.equal(s.tune.length, s.bars.length * 8, id); assert.ok(s.tune.every((m) => m <= 0 || (m > 60 && m < 90)), id); assert.ok(id.startsWith('ident') ? lengthOf(s) < 8 : lengthOf(s) > 30, id); } });
test('the third station waits for its reward', () => {
  radioState.earn({}); assert.deepEqual(radioState.open.map((v) => v.id), [1, 2]); radioState.set({ station: 2 }); radioState.next(); assert.equal(radioState.now.station, 0);
  assert.deepEqual(radioState.earn({ 'flag.cap-radio3': 1 }).map((v) => v.id), [3]); assert.equal(radioState.earn({ 'flag.cap-radio3': 1 }).length, 0); radioState.set({ station: 2 }); radioState.next(); assert.equal(radioState.now.station, 3); radioState.earn({}); assert.equal(radioState.now.station, 1);
});

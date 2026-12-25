/**
 * What the shared files need so that the game loads this lane. The lane itself does not touch them: the parent applies
 * assets-src/landmarks/anam_front_district/patches/d3_wiring.patch, and pictures and tests apply the same changes in memory.
 * node tests/places/anam_front_district/wiring.mjs writes the patch.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const after = (code, line, add) => { if (!code.includes(line)) throw new Error('the shared file has changed: ' + line); return code.replace(line, () => line + add); };
export const CHANGES = {
  'src/app/modules.ts': (c) => after(c, "import { createModule as chamsariLife } from '../places/chamsari_life/module.ts';\n", "import { createModule as anamFrontDistrict } from '../places/anam_front_district/module.ts';\n").replace(/(\btripoHeroes, chamsariLife,)/, (m) => m + ' anamFrontDistrict,'),
  'src/contracts/place.ts': (c) => after(c, "  'x-og-47', // 팡이네분식\n", "  '91977db1-d0d5-4297-a739-a05989ac1c1a', // 닥터브이 코인노래연습장이 있는 상가\n  'vw20405-20313', // 안암책빵\n"),
  'src/ui/halls.ts': (c) => after(after(c, "  hall('shop_bunsik', '팡이네분식', ['shop_bunsik.door'], ['x-og-47']),\n", "  hall('chamsari_karaoke', '닥터브이 코인노래연습장', ['chamsari_karaoke.door'], ['91977db1-d0d5-4297-a739-a05989ac1c1a']),\n  hall('anam_bakery', '안암책빵', ['anam_bakery.door'], ['vw20405-20313']),\n"), "  shop_bunsik: { hall: '홀', end: '홀' },\n", "  chamsari_karaoke: { step: '입구', lounge: '코인노래방·PC 라운지' },\n  anam_bakery: { step: '입구', shop: '베이커리·북카페' },\n"),
  // The list of all places is written out in this test. The two new ones go through all its checks: doors that can be reached on foot, names of rooms, room for the names on the map.
  'tests/ui/halls.test.ts': (c) => [
    ["import { SITES as anamInteriors } from '../../src/places/anam_interiors/sites.ts';\n", "import { SITES as anamInteriors } from '../../src/places/anam_interiors/sites.ts';\nimport { ROOMS as anamFrontDistrict } from '../../src/places/anam_front_district/rooms.ts';\n"],
    ['...anamInteriors.map((s) => built(s, s.label)),', '...anamInteriors.map((s) => built(s, s.label)), ...anamFrontDistrict.map((s) => built(s, s.label)),'],
    ["'팡이네분식', '안암병원'", "'팡이네분식', '닥터브이 코인노래연습장', '안암책빵', '안암병원'"], ['all twenty-six places', 'all twenty-eight places'], ['marks.length, 26', 'marks.length, 28'],
    ["'아이스링크 · 빙판'],\n", "'아이스링크 · 빙판'],\n    ['chamsari_karaoke', 'chamsari_karaoke.counter', '닥터브이 코인노래연습장 · 코인노래방·PC 라운지'], ['anam_bakery', 'anam_bakery.counter', '안암책빵 · 베이커리·북카페'],\n"],
  ].reduce((t, [was, now]) => { if (!t.includes(was)) throw new Error('the shared file has changed: ' + was); return t.replace(was, () => now); }, c),
};
/** Changes a file while it is served. Already wired files stay as they are. */
export const wiring = { name: 'anam-front-district-wiring', enforce: 'pre', transform(code, id) { const k = Object.keys(CHANGES).find((f) => id.split('?')[0].endsWith('/' + f)); return k && !/anam_front_district|안암책빵/.test(code) ? { code: CHANGES[k](code), map: null } : null; } };
export function writePatch(root) {
  const dir = mkdtempSync(join(tmpdir(), 'd3-wiring-')); try { let out = ''; for (const [f, edit] of Object.entries(CHANGES)) { const was = readFileSync(join(root, f), 'utf8'), now = edit(was); if (now === was) throw new Error(f + ' did not change'); for (const [side, text] of [['a', was], ['b', now]]) { const p = join(dir, side, f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); } try { execFileSync('diff', ['-u', '--label', 'a/' + f, '--label', 'b/' + f, join('a', f), join('b', f)], { cwd: dir }); } catch (e) { out += 'diff --git a/' + f + ' b/' + f + '\n' + e.stdout.toString(); } } return out; } finally { rmSync(dir, { recursive: true, force: true }); }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const root = fileURLToPath(new URL('../../../', import.meta.url)), to = join(root, 'assets-src/landmarks/anam_front_district/patches/d3_wiring.patch'); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, writePatch(root)); console.log(to); }

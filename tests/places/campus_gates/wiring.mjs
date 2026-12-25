/**
 * The game as it will be after the merge: the lines of patches/*.patch and the map changes of ground/world_patch.py are applied while Vite serves the files.
 * Nothing in the checkout is touched. When the hall's lane has handed over its ground, its patch runs as well.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../../../', import.meta.url).pathname, own = root + 'assets-src/landmarks/campus_gates/', FILES = ['src/contracts/place.ts', 'src/app/modules.ts', 'src/ui/halls.ts', 'src/city/buildings/campus.ts'];
/** Files of the checkout with both patches applied, by path. Files that already carry them stay as they are. */
export function patched() {
  const dir = mkdtempSync(join(tmpdir(), 'campus-gates-')), out = {};
  try { execFileSync('sh', ['-c', 'cd "$1" && for f in ' + [...FILES, 'tests/city/campus.test.ts', 'tests/ui/halls.test.ts'].join(' ') + '; do mkdir -p "$2/$(dirname $f)" && cp $f "$2/$f"; done', 'sh', root, dir]); for (const p of ['wiring', 'ui_halls', 'law_facades']) { const file = own + 'patches/' + p + '.patch'; try { execFileSync('patch', ['-p1', '-R', '--dry-run', '-s', '-f', '-d', dir, '-i', file], { stdio: 'ignore' }); } catch { execFileSync('patch', ['-p1', '-s', '-d', dir, '-i', file]); } } for (const f of FILES) out[f] = readFileSync(join(dir, f), 'utf8'); } finally { rmSync(dir, { recursive: true }); }
  return out;
}
/** The ground above the back gate belongs to the lane of Jeonggyeong hall. HALL_GROUND names a folder with its patch as long as that is not merged. Null when there is none. */
export const hallPatch = () => [process.env.HALL_GROUND, root + 'assets-src/landmarks/media_jeonggyeong/ground'].map((d) => d && join(d, 'world_patch.py')).find((f) => f && existsSync(f)) ?? null;
/** world.json and nav.bin as they are after the merge. */
export function data() {
  const dir = mkdtempSync(join(tmpdir(), 'campus-gates-map-')), hall = hallPatch();
  try { if (hall) execFileSync('python3', [hall, '--data', root + 'public/data', '--out', dir], { stdio: 'ignore' }); const from = existsSync(join(dir, 'nav.bin')) ? dir : root + 'public/data'; execFileSync('python3', [own + 'ground/world_patch.py', '--world', join(from, 'world.json'), '--nav', join(from, 'nav.bin'), '--out', dir], { stdio: 'ignore' }); return { 'world.json': readFileSync(join(dir, 'world.json')), 'nav.bin': readFileSync(join(dir, 'nav.bin')) }; } finally { rmSync(dir, { recursive: true }); }
}
export const wiring = () => {
  const code = patched(), map = data();
  return {
    name: 'campus-gates-wiring', enforce: 'pre',
    configureServer(s) { s.middlewares.use((q, r, next) => { const n = /\/data\/(world\.json|nav\.bin)$/.exec(q.url?.split('?')[0] ?? ''); if (!n) { next(); return; } const b = map[n[1]]; r.setHeader('content-type', n[1] === 'world.json' ? 'application/json' : 'application/octet-stream'); r.setHeader('content-length', b.length); r.end(b); }); },
    transform(_, id) { const f = FILES.find((p) => id.split('?')[0].endsWith('/' + p)); return f ? code[f] : null; },
  };
};

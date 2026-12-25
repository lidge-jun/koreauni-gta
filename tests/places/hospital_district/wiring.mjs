/**
 * The game as it will be after the merge: patches/d1_wiring.patch is applied while Vite serves the files, so nothing in the checkout is touched.
 * Files that already carry the change stay as they are.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const root = new URL('../../../', import.meta.url).pathname;
const PATCHES = root + 'assets-src/landmarks/hospital_district/patches/';
/** The second one is optional: it keeps the city's grass off the paving and its trees out of the hall and the shop. */
export const PATCH = PATCHES + 'd1_wiring.patch', OPTIONAL = PATCHES + 'd1_city_clear.optional.patch', FILES = ['src/contracts/place.ts', 'src/app/modules.ts', 'src/ui/halls.ts', 'tests/ui/halls.test.ts', 'src/city/chunk.ts', 'src/city/props/plants.ts'];
/** Text of the shared files with the patch applied, by path. */
export function patched() {
  const dir = mkdtempSync(join(tmpdir(), 'hospital-district-'));
  try {
    for (const f of FILES) { mkdirSync(dirname(join(dir, f)), { recursive: true }); cpSync(root + f, join(dir, f)); }
    const merged = readFileSync(join(dir, 'src/app/modules.ts'), 'utf8').includes('hospitalDistrict');
    if (!merged) for (const p of [PATCH, OPTIONAL]) try { execFileSync('patch', ['-p1', '-R', '--dry-run', '-s', '-f', '-d', dir, '-i', p], { stdio: 'ignore' }); } catch { execFileSync('patch', ['-p1', '-s', '-f', '-d', dir, '-i', p]); }
    return Object.fromEntries(FILES.map((f) => [f, readFileSync(join(dir, f), 'utf8')]));
  } finally { rmSync(dir, { recursive: true }); }
}
export const wiring = () => { const code = patched(); return { name: 'hospital-district-wiring', enforce: 'pre', config: () => ({ worker: { plugins: () => [wiring()] } }), transform(_, id) { const f = FILES.find((p) => id.split('?')[0].endsWith('/' + p)); return f ? code[f] : null; } }; };

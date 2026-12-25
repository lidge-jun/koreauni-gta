// The three shared files as they are after the merge. They are made from assets-src/landmarks/beophu_district/patches/d2_wiring.patch, so the tests and the pictures prove the patch itself.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const root = new URL('../../../', import.meta.url).pathname;
export const PATCH = root + 'assets-src/landmarks/beophu_district/patches/d2_wiring.patch';
export const FILES = ['src/app/modules.ts', 'src/contracts/place.ts', 'src/ui/halls.ts'];
/** True once the patch is part of the tree. */
export const applied = () => readFileSync(root + FILES[0], 'utf8').includes('places/beophu_district/');
/** Text of every shared file after the merge, by its path. Throws when the patch no longer fits. */
export function merged() {
  const out = new Map(FILES.map((f) => [f, readFileSync(root + f, 'utf8')])); if (applied() || !existsSync(PATCH)) return out;
  const dir = mkdtempSync(join(tmpdir(), 'beophu-wiring-'));
  try {
    for (const f of FILES) { mkdirSync(dirname(join(dir, f)), { recursive: true }); cpSync(root + f, join(dir, f)); }
    execFileSync('git', ['init', '-q', dir]); const r = spawnSync('git', ['-C', dir, 'apply', '--whitespace=nowarn', PATCH], { encoding: 'utf8' }); if (r.status !== 0) throw new Error('d2_wiring.patch does not fit: ' + r.stderr);
    for (const f of FILES) out.set(f, readFileSync(join(dir, f), 'utf8'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return out;
}
/** Vite plugin that serves the merged files. */
export function wiring(only = '') { const files = [...merged()].filter(([f]) => f.includes(only)); return { name: 'beophu-district-merged', enforce: 'pre', load(id) { for (const [f, code] of files) if (id.split('?')[0] === root + f) return code; return null; } }; }

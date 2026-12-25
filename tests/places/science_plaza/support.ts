import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WorldFile } from '../../../src/world/data.ts';

export const root = new URL('../../../', import.meta.url);
export const at = (p: string): Buffer => readFileSync(new URL(p, root));
export const bytes = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
export const base = 'public/assets/landmarks/science_plaza/';
export interface MapFiles { world: WorldFile; nav: ArrayBuffer }
const read = (dir: string): MapFiles => ({ world: JSON.parse(readFileSync(join(dir, 'world.json'), 'utf8')) as WorldFile, nav: bytes(readFileSync(join(dir, 'nav.bin'))) });
const SCRIPT = new URL('assets-src/landmarks/science_plaza/ground/world_patch.py', root).pathname, DATA = new URL('public/data', root).pathname;
export const isPatched = (): boolean => { try { execFileSync('python3', [SCRIPT, '--check'], { stdio: 'pipe' }); return true; } catch { return false; } };
/** The map as it is in public/data. */
export const present = (): MapFiles => read(DATA);
/** The map with the plaza: public/data itself after the merge, a patched copy before it. */
export function patched(): MapFiles {
  if (isPatched()) return present();
  const dir = mkdtempSync(join(tmpdir(), 'science-plaza-'));
  try { execFileSync('python3', [SCRIPT, '--out', dir], { stdio: 'pipe' }); return read(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

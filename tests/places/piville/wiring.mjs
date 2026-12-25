/**
 * Puts the house into the running game without touching shared files: the lines the parent adds to place.ts and modules.ts, and the opening
 * of ground/holes.json, are applied while Vite serves them. Does nothing once the parent has added them.
 */
import { readFileSync } from 'node:fs';
import { patched } from '../../../assets-src/landmarks/piville/ground/world_patch.mjs';

const root = new URL('../../../', import.meta.url), ID = '469055523';
/** The two edits of the parent. Returns null when a file is not one of them or already has the line. */
export function edit(code, file) {
  if (file.endsWith('/src/contracts/place.ts') && !code.includes(ID)) { const at = 'PLACE_BUILDING_IDS: readonly string[] = ['; if (!code.includes(at)) throw new Error('place.ts has changed'); return code.replace(at, at + "'" + ID + "', "); }
  if (file.endsWith('/src/app/modules.ts') && !code.includes('places/piville/')) { const at = 'mediaJeonggyeong,'; if (!code.includes(at)) throw new Error('modules.ts has changed'); return "import { createModule as piville } from '../places/piville/module.ts';\n" + code.replace(at, at + ' piville,'); }
  return null;
}
export const wiring = () => ({
  name: 'piville-wiring', enforce: 'pre',
  configureServer(s) { s.middlewares.use((q, r, next) => { if (!q.url?.split('?')[0].endsWith('/data/world.json')) { next(); return; } const b = Buffer.from(patched(readFileSync(new URL('public/data/world.json', root), 'utf8'))); r.setHeader('content-type', 'application/json'); r.setHeader('content-length', b.length); r.end(b); }); },
  transform: (code, id) => edit(code, id.split('?')[0]),
});

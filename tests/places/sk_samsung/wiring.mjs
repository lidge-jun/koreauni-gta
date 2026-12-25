/**
 * Puts both landmarks into the running game without touching shared files: the lines the parent adds to place.ts and modules.ts, and the
 * lowered ground of ground_pads.json, are applied while Vite serves them. Does nothing once the parent has added them.
 */
import { readFileSync } from 'node:fs';
import { applyPads, terrainOf } from '../../../assets-src/landmarks/sk_samsung/ground.mjs';

const root = new URL('../../../', import.meta.url), IDS = ['744727180', '435326229'];
export const pads = () => JSON.parse(readFileSync(new URL('assets-src/landmarks/sk_samsung/ground_pads.json', root), 'utf8')).pads;
/** nav.bin with the ground under the rooms lowered. */
export function paddedNav() { const b = readFileSync(new URL('public/data/nav.bin', root)), copy = new Uint8Array(b.length); copy.set(b); const nav = Buffer.from(copy.buffer); applyPads(terrainOf(nav).h, pads()); return nav; }
export const wiring = ({ ground = true } = {}) => ({
  name: 'sk-samsung-wiring', enforce: 'pre',
  configureServer(s) { if (ground) s.middlewares.use((q, r, next) => { if (!q.url?.split('?')[0].endsWith('/data/nav.bin')) { next(); return; } const b = paddedNav(); r.setHeader('content-type', 'application/octet-stream'); r.setHeader('content-length', b.length); r.end(b); }); },
  transform(code, id) {
    const file = id.split('?')[0];
    if (file.endsWith('/src/contracts/place.ts') && !code.includes(IDS[0])) { const at = 'PLACE_BUILDING_IDS: readonly string[] = ['; if (!code.includes(at)) throw new Error('place.ts has changed'); return code.replace(at, at + IDS.map((i) => "'" + i + "', ").join('')); }
    if (file.endsWith('/src/app/modules.ts') && !code.includes('sk_samsung')) { if (!code.includes('city, campus,')) throw new Error('modules.ts has changed'); return "import { createModule as skSamsung } from '../places/sk_samsung/module.ts';\n" + code.replace('city, campus,', 'city, campus, skSamsung,'); }
    return null;
  },
});

/**
 * Puts the three buildings into the running game without touching shared files: the lines the parent adds to place.ts and modules.ts, and the lowered ground of
 * ground_pads.json, are applied while Vite serves them. Does nothing once the parent has added them.
 */
import { readFileSync } from 'node:fs';
import { applyPads, storedPads, terrainOf } from '../../../assets-src/landmarks/biz_inchon/ground.mjs';
import { LINK_IDS, PLACES } from '../../../assets-src/landmarks/biz_inchon/sites.mjs';

const root = new URL('../../../', import.meta.url), IDS = [...PLACES.map((p) => p.building), ...LINK_IDS];
/** nav.bin with the ground under the rooms lowered. */
export function paddedNav() { const b = readFileSync(new URL('public/data/nav.bin', root)), copy = new Uint8Array(b.length); copy.set(b); const nav = Buffer.from(copy.buffer); applyPads(terrainOf(nav).h, storedPads()); return nav; }
export const wiring = ({ ground = true } = {}) => ({
  name: 'biz-inchon-wiring', enforce: 'pre',
  configureServer(s) { if (ground) s.middlewares.use((q, r, next) => { if (!q.url?.split('?')[0].endsWith('/data/nav.bin')) { next(); return; } const b = paddedNav(); r.setHeader('content-type', 'application/octet-stream'); r.setHeader('content-length', b.length); r.end(b); }); },
  transform(code, id) {
    const file = id.split('?')[0];
    if (file.endsWith('/src/contracts/place.ts')) { const missing = IDS.filter((i) => !code.includes("'" + i + "'")), at = 'PLACE_BUILDING_IDS: readonly string[] = ['; if (!missing.length) return null; if (!code.includes(at)) throw new Error('place.ts has changed'); return code.replace(at, at + missing.map((i) => "'" + i + "', ").join('')); }
    if (file.endsWith('/src/app/modules.ts') && !code.includes('biz_inchon')) { if (!code.includes('city, campus,')) throw new Error('modules.ts has changed'); return "import { createModule as bizInchon } from '../places/biz_inchon/module.ts';\n" + code.replace('city, campus,', 'city, campus, bizInchon,'); }
    return null;
  },
});

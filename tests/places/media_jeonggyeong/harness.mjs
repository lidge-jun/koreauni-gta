/**
 * The game with this lane switched on, without touching files of other lanes: three sources are changed on their way to the browser.
 * They are the changes the coordinator has to make: src/contracts/place.ts, src/app/modules.ts and src/city/chunk.ts.
 */
const swap = (code, from, to, where) => { if (!code.includes(from)) throw new Error(where + ' no longer contains: ' + from); return code.replace(from, to); };
export const IDS = ['468227413', 'vw17232-21529', '172669887'];
export function patch(code, id) {
  if (id.endsWith('/src/contracts/place.ts') && !code.includes("'468227413'")) return swap(code, 'readonly string[] = [', 'readonly string[] = [' + IDS.map((i) => "'" + i + "', ").join(''), id);
  if (id.endsWith('/src/app/modules.ts') && !code.includes('media_jeonggyeong')) return swap("import { createModule as mediaJeonggyeong } from '../places/media_jeonggyeong/module.ts';\n" + code, 'campus, actors', 'campus, mediaJeonggyeong, actors', id);
  if (id.endsWith('/src/city/chunk.ts') && !code.includes('PLACE_BUILDING_IDS')) return swap("import { PLACE_BUILDING_IDS } from '../contracts/place.ts';\n" + code, "chunk: chunkOf(cx, cz), owner: 'city'", "chunk: chunkOf(cx, cz), owner: PLACE_BUILDING_IDS.includes(b.id) ? 'place' : 'city'", id);
  return null;
}
export const lane = () => ({ name: 'media-jeonggyeong-lane', enforce: 'pre', transform: (code, id) => patch(code, id.split('?')[0]) });


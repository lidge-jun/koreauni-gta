/**
 * Puts 인문사회관 into the running game without touching shared files: the lines the parent adds to place.ts, modules.ts and halls.ts, and the patched map of ground.mjs,
 * are applied while Vite serves them. Does nothing once the parent has added them.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { PLACE } from '../../../assets-src/landmarks/humanities_hall/sites.mjs';

const root = new URL('../../../', import.meta.url).pathname;
/** Folder with nav.bin and world.json as they are after ground.mjs --apply. */
export function mergedData(dir = root + 'out/humanities_hall_data/') { mkdirSync(dir, { recursive: true }); for (const f of ['nav.bin', 'world.json']) copyFileSync(root + 'public/data/' + f, dir + f); execFileSync('node', [root + 'assets-src/landmarks/humanities_hall/ground.mjs', '--apply', dir], { stdio: 'pipe' }); return dir; }
const swap = (code, from, to) => { if (!code.includes(from)) throw new Error('the merge changes are out of date: no "' + from + '"'); return code.replace(from, to); };
export const ROOM_NAMES = "  humanities_hall: { lobby: '1층 로비', atrium: '아트리움', cafe: '1층 카페', lounge: '1층 학생 라운지', hall_back: '대강의실', hall_tier: '대강의실', hall_front: '대강의실', stage_step: '대강의실 무대', stage: '대강의실 무대', stair: '계단', seat: '아트리움 계단석', student_lounge: '2층 학생 라운지', gallery_l: '2층 회랑', gallery_r: '2층 회랑', gallery_back: '2층 회랑', reading: '2층 열람실', corridor: '2층 복도', classroom: '201 강의실', seminar: '202 세미나실' },\n";
/** The text of a shared file after the merge, or null when nothing has to change. */
export function merged(file, code) {
  if (file.endsWith('/src/contracts/place.ts') && !code.includes("'" + PLACE.building + "'")) return swap(code, 'PLACE_BUILDING_IDS: readonly string[] = [', 'PLACE_BUILDING_IDS: readonly string[] = [' + "\n  '" + PLACE.building + "', // 인문사회관");
  if (file.endsWith('/src/app/modules.ts') && !code.includes('humanities_hall')) return swap(swap(code, 'import { createModule as medice }', "import { createModule as humanitiesHall } from '../places/humanities_hall/module.ts';\nimport { createModule as medice }"), ', actors, ui', ', humanitiesHall, actors, ui');
  if (file.endsWith('/src/ui/halls.ts') && !code.includes('humanities_hall')) return swap(swap(code, "  hall('hana_square',", "  hall('humanities_hall', '인문사회관', ['humanities_hall.front'], ['" + PLACE.building + "']),\n  hall('hana_square',"), '  hana_square: {', ROOM_NAMES + '  hana_square: {');
  return null;
}
export const wiring = () => { const dir = mergedData(); return {
  name: 'humanities-hall-wiring', enforce: 'pre', transform: (code, id) => merged(id.split('?')[0], code),
  configureServer(s) { s.middlewares.use((q, r, next) => { const n = /\/data\/(world\.json|nav\.bin)$/.exec(q.url?.split('?')[0] ?? ''); if (!n) { next(); return; } const b = readFileSync(dir + n[1]); r.setHeader('content-type', n[1] === 'world.json' ? 'application/json' : 'application/octet-stream'); r.setHeader('content-length', b.length); r.end(b); }); },
}; };

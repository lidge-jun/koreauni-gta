import type { AreaInfo, BuildingInfo, PoiInfo } from '../contracts/world.ts';

/** People with a model of their own. The names are those of the assets, npc.<role>. */
export const ROLES = ['student_m', 'student_f', 'student_padding', 'professor', 'guard', 'doctor', 'nurse', 'shopkeeper', 'rider'] as const;
export type Role = (typeof ROLES)[number];
export type Quarter = 'hospital' | 'campus' | 'shops' | 'street';

type Ring = readonly (readonly [number, number])[];
/** The parts of the map that say who is likely to walk where. */
export interface TownMap { readonly buildings?: readonly Pick<BuildingInfo, 'name' | 'ring'>[]; readonly areas?: readonly Pick<AreaInfo, 'kind' | 'name' | 'ring'>[]; readonly pois?: readonly Pick<PoiInfo, 'kind' | 'position'>[] }

/** Metres around the wards and around the schools of medicine where staff is met. */
const WARD = 45, SCHOOL = 15;
/** A street of shops has this many of them within this distance, metres. */
const SHOPS = 2, SHOPS_M = 24;
const SELLS = /restaurant|cafe|coffee|bakery|bar$|pub$|food|dessert|convenience|supermarket|grocery|ice_cream|tea_shop|shopping|_store$|_shop$|salon|bookstore|stationery|laundry/;

export function inside(ring: Ring, x: number, z: number): boolean {
  let odd = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, az] = ring[i]!, [bx, bz] = ring[j]!; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd; } return odd;
}
/** Metres to an outline, 0 inside it. */
export function gap(ring: Ring, x: number, z: number): number {
  if (inside(ring, x, z)) return 0; let least = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, az] = ring[j]!, dx = ring[i]![0] - ax, dz = ring[i]![1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); least = Math.min(least, Math.hypot(ax + dx * t - x, az + dz * t - z)); }
  return least;
}

/** Tells hospital, campus and streets of shops apart. A stage without a map is a plain street. */
export function quarters(map: TownMap): (x: number, z: number) => Quarter {
  const wards: { ring: Ring; within: number }[] = [], shops: { x: number; z: number }[] = [];
  for (const b of map.buildings ?? []) { const n = b.name ?? ''; if (/장례/.test(n)) continue; if (/안암병원/.test(n)) wards.push({ ring: b.ring, within: WARD }); else if (/의과대학|의학도서관/.test(n)) wards.push({ ring: b.ring, within: SCHOOL }); }
  const campus = (map.areas ?? []).filter((a) => a.kind === 'university' && /고려대/.test(a.name ?? '')).map((a) => a.ring); for (const p of map.pois ?? []) if (SELLS.test(p.kind)) shops.push({ x: p.position.x, z: p.position.z });
  return (x, z) => {
    for (const w of wards) if (gap(w.ring, x, z) <= w.within) return 'hospital'; for (const r of campus) if (inside(r, x, z)) return 'campus';
    let n = 0; for (const s of shops) if ((s.x - x) ** 2 + (s.z - z) ** 2 < SHOPS_M * SHOPS_M && ++n >= SHOPS) return 'shops'; return 'street';
  };
}

export interface Who {
  /** archetype of the person */ readonly key: string; /** 0..1, stays with the person */ readonly seed: number;
  /** marks of the entity, null for people of the simulation without any */ readonly tags: ReadonlySet<string> | null;
  /** archetype of what the person sits on, null on foot */ readonly vehicle: string | null;
  readonly quarter: Quarter;
  /** what the crowd dressed the person in, when it already did */ readonly wears: { readonly top: string; readonly quilt: boolean } | null;
}
/** What the name of somebody in a story says about them, the first that fits. Null: none of the models looks like that, the crowd has better people. */
const NAMED: readonly (readonly [RegExp, Role | null])[] = [
  [/할머니|할아버지|어르신|노부부|노인|아이$|아이들|꼬마|환자|휠체어|로봇|기계|의자|인형|(호랑이|탈)$/, null],
  [/간호/, 'nurse'], [/의사|레지던트|전공의/, 'doctor'], [/교수|학과장|총장|학장|면접관|사감/, 'professor'], [/조교|경비|보안|수위|관리인/, 'guard'], [/배달|라이더|퀵|택배/, 'rider'], [/사장|이모|점주|직원|바리스타|아주머니/, 'shopkeeper'],
];
const nameOf = (tags: ReadonlySet<string> | null): string | null => { if (tags) for (const t of tags) if (t.startsWith('name:')) return t.slice(5); return null; };
/** Independent draws from the one number a person has. */
export const draw = (seed: number, salt: number): number => { const s = Math.sin((seed + 0.137) * 9187.31 + salt * 78.233) * 43758.5453; return s - Math.floor(s); };
export const isWoman = (key: string): boolean => key === 'studentB' || key === 'studentD';
const student = (w: Who): Role => (w.wears ? w.wears.quilt || w.wears.top === 'top.padded' || (w.wears.top === 'top.coat' && draw(w.seed, 1) < 0.5) : draw(w.seed, 1) < 0.34) ? 'student_padding' : isWoman(w.key) ? 'student_f' : 'student_m';

/** Who somebody is. The same person at the same place always gets the same answer; null leaves them to the crowd. */
export function roleOf(w: Who): Role | null {
  if (w.vehicle !== null) return w.vehicle === 'scooter' ? 'rider' : w.vehicle === 'patrolCart' ? 'guard' : w.vehicle === 'kickboard' ? student({ ...w, wears: null }) : null;
  const name = nameOf(w.tags); if (name) for (const [fits, role] of NAMED) if (fits.test(name)) return role;
  if (w.tags?.has('professor')) return 'professor'; if (w.tags?.has('tout')) return 'shopkeeper';
  if (w.key === 'assistant') return 'guard'; if (w.key === 'shopkeeper') return 'shopkeeper';
  const people = w.key.startsWith('student') ? 'student' : w.key === 'resident' ? 'resident' : null, r = draw(w.seed, 2); if (!people) return null;
  // Somebody with a part in a story is what the story says, wherever it happens.
  if (!name && w.quarter === 'hospital') { if (people === 'resident') { if (r < 0.5) return r < 0.25 ? 'doctor' : 'nurse'; } else if (isWoman(w.key) ? r < 0.6 : r < 0.5) return isWoman(w.key) ? 'nurse' : 'doctor'; }
  if (people === 'student') return !name && w.quarter === 'shops' && !isWoman(w.key) && r < 0.12 ? 'rider' : student(w);
  if (!name && w.quarter === 'campus') { if (r < 0.5) return 'professor'; if (r < 0.62) return 'guard'; }
  if (!name && w.quarter === 'shops') { if (r < 0.3) return 'shopkeeper'; if (r < 0.52) return 'rider'; }
  // A long down coat is what anybody wears in the street in December; the others stay as varied as the crowd is.
  return r > 0.72 ? 'student_padding' : null;
}
/** Another model that passes for a missing one, or null. */
export const standIn = (role: Role, key: string): Role | null => (role === 'student_padding' && key.startsWith('student') ? (isWoman(key) ? 'student_f' : 'student_m') : null);

import type { AreaInfo, BuildingInfo, PoiInfo } from '../contracts/world.ts';

/** People with a model of their own. The names are those of the assets, npc.<role>. */
export const ROLES = [
  'student_m', 'student_f', 'student_padding', 'professor', 'guard', 'doctor', 'nurse', 'shopkeeper', 'rider',
  'cheerleader', 'graduate', 'barista', 'ta',
] as const;
export type Role = (typeof ROLES)[number];
export type Quarter = 'hospital' | 'campus' | 'shops' | 'street';
export type Spot = 'cheer' | 'photo' | 'cafe' | 'lecture';
export interface SpotFlags {
  readonly cheer: boolean;
  readonly photo: boolean;
  readonly cafe: boolean;
  readonly lecture: boolean;
}
export const NO_SPOTS: SpotFlags = Object.freeze({ cheer: false, photo: false, cafe: false, lecture: false });

type Ring = readonly (readonly [number, number])[];
/** The parts of the map that say who is likely to walk where. */
export interface TownMap {
  readonly buildings?: readonly Pick<BuildingInfo, 'name' | 'ring'>[];
  readonly areas?: readonly Pick<AreaInfo, 'kind' | 'name' | 'ring'>[];
  readonly pois?: readonly (Pick<PoiInfo, 'kind' | 'position'> & { readonly name?: string })[];
}

/** Metres around the wards and around the schools of medicine where staff is met. */
const WARD = 45, SCHOOL = 15;
/** A street of shops has this many of them within this distance, metres. */
const SHOPS = 2, SHOPS_M = 24;
/** Metres around iconic KU landmarks and Anam cafes for specialised role placement. */
const CHEER_BLDG_M = 65, CHEER_AREA_M = 55, CHEER_POI_M = 75;
const PHOTO_BLDG_M = 65, PHOTO_AREA_M = 55, PHOTO_POI_M = 75;
const LECTURE_M = 40, CAFE_M = 26;
/** Afternoon and evening window (12:00..22:00) when cheer squads gather at plazas/outdoor stage. */
const CHEER_START_MIN = 12 * 60, CHEER_END_MIN = 22 * 60;

const SELLS = /restaurant|cafe|coffee|bakery|bar$|pub$|food|dessert|convenience|supermarket|grocery|ice_cream|tea_shop|shopping|_store$|_shop$|salon|bookstore|stationery|laundry/;
const CAFE_KIND = /cafe|coffee|tea_shop|bakery/;
const CAFE_NAME = /카페|커피|바리스타|스타벅스|cafe|coffee|starbucks/i;
const CHEER_BLDG = /민주광장|중앙광장|노천극장|4\.18기념관|대강당|학생회관|SK미래관/;
const CHEER_AREA = /민주광장|중앙광장|노천극장|자연계\s*중앙광장/;
const CHEER_POI = /중앙광장|민주광장|노천극장/;
const PHOTO_BLDG = /(?:^|\s)본관|본관부속|인촌기념관|백주년기념|중앙광장/;
const PHOTO_AREA = /본관|인촌기념관|(?<!자연계\s)중앙광장/;
const PHOTO_POI = /중앙광장|본관|인촌/;
const LECTURE_BLDG = /강의|교양|공학|이학|과학|정보|로봇|생명|화공|창의|하나과학|하나스퀘어|대학원|정경|법학|경영|문과|사범|국제관|미디어관|SK미래관|도서관/;
const LECTURE_AREA = /하나|Hana|자연계|애기능|이공/i;
const MEDICAL_OR_FUNERAL = /병원|의학|의과|장례/;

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

/** Locates iconic KU sub-zones (cheer plazas, graduation photo spots, Anam cafes, lecture/science halls). */
export function spots(map: TownMap): (x: number, z: number) => SpotFlags {
  const cheerRings: { ring: Ring; within: number }[] = [];
  const photoRings: { ring: Ring; within: number }[] = [];
  const lectureRings: { ring: Ring; within: number }[] = [];
  const cheerPts: { x: number; z: number }[] = [];
  const photoPts: { x: number; z: number }[] = [];
  const cafePts: { x: number; z: number }[] = [];

  for (const b of map.buildings ?? []) {
    const n = b.name ?? '';
    if (!n || MEDICAL_OR_FUNERAL.test(n)) continue;
    if (CHEER_BLDG.test(n)) cheerRings.push({ ring: b.ring, within: CHEER_BLDG_M });
    if (PHOTO_BLDG.test(n)) photoRings.push({ ring: b.ring, within: PHOTO_BLDG_M });
    if (LECTURE_BLDG.test(n)) lectureRings.push({ ring: b.ring, within: LECTURE_M });
  }
  for (const a of map.areas ?? []) {
    const n = a.name ?? '';
    if (CHEER_AREA.test(n) || a.kind === 'bleachers') cheerRings.push({ ring: a.ring, within: CHEER_AREA_M });
    if (n && PHOTO_AREA.test(n) && !/자연계/.test(n)) photoRings.push({ ring: a.ring, within: PHOTO_AREA_M });
    if (n && LECTURE_AREA.test(n)) lectureRings.push({ ring: a.ring, within: LECTURE_M });
  }
  for (const p of map.pois ?? []) {
    const n = p.name ?? '', { x, z } = p.position;
    if (n && CHEER_POI.test(n)) cheerPts.push({ x, z });
    if (n && PHOTO_POI.test(n)) photoPts.push({ x, z });
    if (CAFE_KIND.test(p.kind) || (n && CAFE_NAME.test(n))) cafePts.push({ x, z });
  }

  const nearRing = (list: readonly { ring: Ring; within: number }[], x: number, z: number): boolean => {
    for (const item of list) if (gap(item.ring, x, z) <= item.within) return true;
    return false;
  };
  const nearPt = (list: readonly { x: number; z: number }[], r2: number, x: number, z: number): boolean => {
    for (const pt of list) if ((pt.x - x) ** 2 + (pt.z - z) ** 2 <= r2) return true;
    return false;
  };

  return (x, z) => ({
    cheer: nearRing(cheerRings, x, z) || nearPt(cheerPts, CHEER_POI_M * CHEER_POI_M, x, z),
    photo: nearRing(photoRings, x, z) || nearPt(photoPts, PHOTO_POI_M * PHOTO_POI_M, x, z),
    cafe: nearPt(cafePts, CAFE_M * CAFE_M, x, z),
    lecture: nearRing(lectureRings, x, z),
  });
}

/** True during afternoon/evening (12:00..22:00) or when clockMinutes is omitted. */
export function isCheerHours(clockMinutes?: number): boolean {
  if (clockMinutes === undefined || !Number.isFinite(clockMinutes)) return true;
  const m = ((clockMinutes % 1440) + 1440) % 1440;
  return m >= CHEER_START_MIN && m < CHEER_END_MIN;
}

export interface Who {
  /** archetype of the person */ readonly key: string; /** 0..1, stays with the person */ readonly seed: number;
  /** marks of the entity, null for people of the simulation without any */ readonly tags: ReadonlySet<string> | null;
  /** archetype of what the person sits on, null on foot */ readonly vehicle: string | null;
  readonly quarter: Quarter;
  /** what the crowd dressed the person in, when it already did */ readonly wears: { readonly top: string; readonly quilt: boolean } | null;
  /** optional landmark proximity flags around the person's position */ readonly spots?: Partial<SpotFlags> | null;
  /** optional game clock in minutes since midnight (0..1440) */ readonly clockMinutes?: number;
}
/** What the name of somebody in a story says about them, the first that fits. Null: none of the models looks like that, the crowd has better people. */
const NAMED: readonly (readonly [RegExp, Role | null])[] = [
  [/할머니|할아버지|어르신|노부부|노인|아이$|아이들|꼬마|환자|휠체어|로봇|기계|의자|인형|(호랑이|탈)$/, null],
  [/간호/, 'nurse'],
  [/의사|레지던트|전공의/, 'doctor'],
  [/응원|단장|치어|입실렌티|고연전/, 'cheerleader'],
  [/졸업|학사모|석사|박사/, 'graduate'],
  [/바리스타|카페/, 'barista'],
  [/교수|학과장|총장|학장|면접관|사감/, 'professor'],
  [/구\s*조교|경비|보안|수위|관리인/, 'guard'],
  [/조교|대학원/, 'ta'],
  [/배달|라이더|퀵|택배/, 'rider'],
  [/사장|이모|점주|직원|아주머니/, 'shopkeeper'],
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
  const sp = w.spots;
  const cheer = !name && w.quarter === 'campus' && Boolean(sp?.cheer) && isCheerHours(w.clockMinutes);
  const photo = !name && w.quarter === 'campus' && Boolean(sp?.photo);
  const lecture = !name && w.quarter === 'campus' && Boolean(sp?.lecture);
  const cafe = !name && w.quarter === 'shops' && Boolean(sp?.cafe);
  if (people === 'student') {
    if (!name && w.quarter === 'shops') {
      if (!isWoman(w.key) && r < 0.12) return 'rider';
      if (cafe && r >= 0.12 && r < 0.34) return 'barista';
    }
    if (!name && w.quarter === 'campus') {
      const s = draw(w.seed, 3);
      if (cheer && s < 0.26) return 'cheerleader';
      if (photo && s >= 0.26 && s < 0.48) return 'graduate';
      if (lecture && s >= 0.48 && s < 0.66) return 'ta';
    }
    return student(w);
  }
  if (!name && w.quarter === 'campus') {
    if (r < 0.5) return 'professor';
    if (r < 0.62) return 'guard';
    const s = draw(w.seed, 3);
    if (lecture && s < 0.65) return 'ta';
    if (photo && s >= 0.65 && s < 0.92) return 'graduate';
    if (photo && !lecture && s < 0.55) return 'graduate';
    if (cheer && !lecture && s >= 0.55 && s < 0.9) return 'cheerleader';
  }
  if (!name && w.quarter === 'shops') {
    if (r < 0.3) return 'shopkeeper';
    if (r < 0.52) return 'rider';
    if (cafe && r < 0.78) return 'barista';
  }
  // A long down coat is what anybody wears in the street in December; the others stay as varied as the crowd is.
  return r > 0.72 ? 'student_padding' : null;
}
/** Another model that passes for a missing one, or null. */
export const standIn = (role: Role, key: string): Role | null => {
  if (role === 'student_padding' && key.startsWith('student')) return isWoman(key) ? 'student_f' : 'student_m';
  if (role === 'cheerleader') return 'student_f';
  if (role === 'graduate') return isWoman(key) ? 'student_f' : 'student_m';
  if (role === 'barista') return 'shopkeeper';
  if (role === 'ta') return 'student_m';
  return null;
};

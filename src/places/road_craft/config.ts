/** Numbers and places of road_craft. Lengths in metres, times in seconds, positions as x, z of world.json. */
export type P2 = readonly [number, number];

export const MODULE_NAME = 'road_craft';
export const MAX_DRAW_CALLS = 8;
/** Horizontal distance from the camera beyond which nothing is drawn. */ export const CULL_DISTANCE = 140;
/** Height of the paint above the ground. The city paints its own lines at 0.012. */ export const PAINT_LIFT = 0.045;
/** Free ground between any post or plate and the nearest carriageway. */ export const ROAD_CLEARANCE = 1.6;
/** Free width that has to remain for people beside a post. */ export const PASSAGE = 1.8;
/** One round of the lights for people, seconds of the game clock: half green, half red. A game minute lasts one real second. */ export const SIGNAL_CYCLE = 30;
/** Seconds at the end of the green half in which the walking man blinks. */ export const SIGNAL_BLINK = 7;
/** Narrow way from Anam junction into Chamsari-gil. Nothing may stand here. */
export const NARROW_ENTRANCE = { minX: -425, maxX: -395, minZ: 570, maxZ: 620 } as const;
export const inNarrowEntrance = (x: number, z: number, margin = 0): boolean =>
  x > NARROW_ENTRANCE.minX - margin && x < NARROW_ENTRANCE.maxX + margin && z > NARROW_ENTRANCE.minZ - margin && z < NARROW_ENTRANCE.maxZ + margin;

/** Sunshades of anam_front_district beside the crossings of 안암역: x, z and the distance that posts keep from them. */
export const KEEP_OFF: readonly (readonly [x: number, z: number, r: number])[] = [[-428.83, 201.29, 2.2], [-423.5, 232.77, 2.2], [-416.39, 201.85, 2.2], [-413.54, 226.6, 2.2]];

export const PLATES = [
  { name: '안암로', roman: 'Anam-ro' },
  { name: '고려대로', roman: 'Goryeodae-ro' },
  { name: '인촌로', roman: 'Inchon-ro' },
  { name: '참살이길', roman: 'Chamsari-gil' },
  { name: '종암로', roman: 'Jongam-ro' },
] as const;
export type PlateName = (typeof PLATES)[number]['name'];

export interface SiteSpec {
  readonly id: string; readonly label: string;
  /** Name of the road in world.json that is crossed. */ readonly road: string;
  /** Near the junction. The junction itself is looked up in the road graph. */ readonly at: P2;
  /** What the street sign says. */ readonly plate?: PlateName;
  /** Drivers are asked to slow down before this crossing. */ readonly slow?: boolean;
}
/**
 * world.json has neither 인촌로 nor 참살이길. 참살이길 is what everybody calls 고려대로24길, as in src/ui/format.ts.
 * 인촌로 is the former name of 고려대로 and stands on its western stretch towards 보문역.
 */
export const SITES: readonly SiteSpec[] = [
  { id: 'anam_ogeori', label: '안암오거리', road: '안암로', at: [-377, 576], plate: '안암로', slow: true },
  { id: 'anam_ogeori_west', label: '안암오거리 서측', road: '안암로', at: [-482, 679], plate: '안암로' },
  { id: 'chamsari_south', label: '안암로9길 사거리', road: '안암로', at: [-349, 535], plate: '안암로' },
  { id: 'anam_market', label: '안암로 약령시로2길', road: '안암로', at: [-273, 429], plate: '안암로' },
  { id: 'woosin_hospital', label: '우신향병원 앞', road: '안암로', at: [-218, 350], plate: '안암로' },
  { id: 'jegi_junction', label: '고려대로·안암로 교차로', road: '안암로', at: [-115, 199], plate: '안암로' },
  { id: 'main_gate', label: '고대 정문 앞', road: '안암로', at: [50, -5], plate: '안암로', slow: true },
  { id: 'anam24', label: '안암로24길 입구', road: '안암로', at: [85, -47], plate: '안암로', slow: true },
  { id: 'ku_station_south', label: '고대앞 삼거리', road: '안암로', at: [140, -120], plate: '안암로' },
  { id: 'ku_station', label: '고려대역 사거리', road: '종암로', at: [197, -329], plate: '종암로' },
  { id: 'jongam_bugaksan', label: '종암로·북악산로 교차로', road: '종암로', at: [197, -464], plate: '종암로' },
  { id: 'jongam_wolgok', label: '종암로·월곡로 교차로', road: '종암로', at: [191, -535], plate: '종암로' },
  { id: 'gaeunsa', label: '개운사입구', road: '고려대로', at: [-421, 214], plate: '고려대로', slow: true },
  { id: 'chamsari_north', label: '참살이길 북측 입구', road: '고려대로24길', at: [-421, 214], plate: '참살이길', slow: true },
  { id: 'jeonggyeong_gate', label: '정경대 후문', road: '고려대로', at: [-303, 209], plate: '고려대로', slow: true },
  { id: 'anam_hospital', label: '안암병원 앞', road: '고려대로', at: [-591, 221], plate: '고려대로', slow: true },
  { id: 'science_campus', label: '이공대 앞', road: '고려대로', at: [-759, 223], plate: '고려대로' },
  { id: 'inchon_west', label: '인촌로(고려대로) 대광고 방면', road: '고려대로', at: [-821, 216], plate: '인촌로' },
  { id: 'beophu', label: '법후 입구', road: '북악산로', at: [-112, -340], slow: true },
  { id: 'beophu_alley', label: '법후 먹자골목 입구', road: '북악산로', at: [96, -458], slow: true },
];
/** Streets whose bus stops get the BUS marking. */
export const BUS_STREETS: ReadonlySet<string> = new Set(['안암로', '고려대로', '종암로', '북악산로']);

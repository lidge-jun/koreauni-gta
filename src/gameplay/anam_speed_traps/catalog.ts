/**
 * 안암동·고려대 과속 단속 카메라 6곳: where the gates and poles are, what the stars need and pay, and how SaveV1 remembers them.
 *
 * Every position was searched on public/data/world.json and among the trees, lamps and stands the city draws. tests/gameplay/anam_speed_traps.test.ts
 * checks all of them against the map again. The sandbox has five older speed cameras ('trap.<id>', src/gameplay/sandbox/traps.ts), which hand
 * out warning points. The gates here stay at least 60 m away from them and never touch their records.
 */
export const MODULE_NAME = 'anam_speed_traps';

export type P2 = readonly [x: number, z: number];

export interface SpeedTrap {
  /** The record is SaveV1.progress['speedtrap.<id>']. */
  readonly id: string;
  readonly name: string;
  /** Road of world.json whose centreline runs through the gate, and its width between the kerbs, metres. */
  readonly roadId: string;
  readonly roadWidth: number;
  /** Middle of the gate, on the centreline. */
  readonly at: P2;
  /** Unit vector along the road, in the direction the camera watches. The gate itself counts both ways. */
  readonly along: P2;
  /** Foot of the pole, on the pavement to the right of that direction and a few metres behind the gate. */
  readonly pole: P2;
  /** Raised pavement above the terrain, metres. */
  readonly lift: number;
  /** km/h for one, two and three stars. */
  readonly starsKmh: readonly [number, number, number];
}

/** Height of the drawn pavement beside main roads, KERB_HEIGHT of src/city/core/data.ts. */
const KERB = 0.13;

export const SPEED_TRAPS: readonly SpeedTrap[] = [
  { id: 'goryeodaero', name: '고려대로 정문 직선', roadId: '518705249', roadWidth: 20.2, at: [-206.752, 204.428], along: [0.9989, -0.0479], pole: [-194.17, 216.25], lift: KERB, starsKmh: [45, 60, 75] },
  { id: 'anamro_plaza', name: '안암로 중앙광장 앞', roadId: '218975372', roadWidth: 20, at: [-34.716, 100.039], along: [0.6297, -0.7768], pole: [-19.17, 101.03], lift: KERB, starsKmh: [45, 58, 72] },
  { id: 'ogeori_station', name: '안암오거리→안암역 대로', roadId: '183895331', roadWidth: 20.2, at: [-334.672, 515.569], along: [0.5836, -0.8121], pole: [-318.19, 513.9], lift: KERB, starsKmh: [45, 60, 75] },
  // The map carries the present name of 인촌로, 고려대로. This is its climb from 안암역 to the science campus.
  { id: 'inchonro_hill', name: '인촌로 자연계 오르막', roadId: '1463443081', roadWidth: 20.2, at: [-570.573, 219.744], along: [-0.9989, 0.0478], pole: [-580.17, 207.79], lift: KERB, starsKmh: [40, 52, 65] },
  { id: 'jongamro_beophu', name: '종암로 법후 앞 직선', roadId: '1496591684', roadWidth: 20, at: [196.808, -384.484], along: [-0.0113, 0.9999], pole: [184.33, -372.22], lift: KERB, starsKmh: [45, 60, 75] },
  { id: 'gaeunsa_curve', name: '개운사길 커브 탈출', roadId: '172670186', roadWidth: 7.4, at: [-435.074, -71.625], along: [0.0434, 0.9991], pole: [-440.75, -64.36], lift: 0, starsKmh: [38, 50, 62] },
];
export const TRAP_COUNT = SPEED_TRAPS.length;
export const MAX_STARS = 3;
export const TOTAL_STARS = TRAP_COUNT * MAX_STARS;

/** Added to the width of the road, half of it on each side, metres. */
export const GATE_EXTRA_M = 2;
export const COOLDOWN_S = 10;
export const CARD_S = 3.8;
export const FLASH_S = 0.25;

export const STAR_REWARDS_WON = [1000, 2000, 3500] as const;
export const COMPLETE_BONUS_WON = 15000;
export const COMPLETE_TITLE = '안암의 전설 드라이버';
export const STAR_REASON = 'speed_trap';
export const COMPLETE_REASON = 'speed_trap_complete';

export const recordKey = (id: string): string => 'speedtrap.' + id;
/** 1 after the bonus for all six was paid. */
export const COMPLETE_KEY = 'speedtrap.complete';

/** Nothing on these streets drives faster. A higher value is a jolt of the physics or an edited save, km/h. */
export const MAX_KMH = 300;

/** Speed in m/s as a record: whole tenths of a km/h. Null for anything that is no speed. */
export function tenthsOf(metresPerSecond: number): number | null {
  const kmh = metresPerSecond * 3.6;
  return kmh >= 0 && kmh <= MAX_KMH ? Math.round(kmh * 10) : null;
}

/** Stars are read from the rounded record, so the card, the save and the reward can never disagree. */
export function starsFor(trap: SpeedTrap, tenths: number): number {
  let stars = 0;
  while (stars < MAX_STARS && tenths >= trap.starsKmh[stars]! * 10) stars++;
  return stars;
}

/** Won for the stars above 'from', up to and including 'to'. */
export function rewardFor(from: number, to: number): number {
  let sum = 0;
  for (let i = from; i < to; i++) sum += STAR_REWARDS_WON[i] ?? 0;
  return sum;
}

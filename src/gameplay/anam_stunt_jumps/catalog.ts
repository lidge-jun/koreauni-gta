/**
 * 안암 스턴트 점프대 8곳: where the ramps stand, how they are shaped, what a jump needs and pays, and how SaveV1 remembers it.
 *
 * Every ramp stands beside the carriageways and the ways of the walkers of public/data/world.json, so that no traffic has to pass it, with a straight
 * run-up in front and an open landing behind. tests/gameplay/anam_stunt_jumps.test.ts measures each of them and drives a real car over all eight.
 */
export const MODULE_NAME = 'anam_stunt_jumps';

export type JumpId = 'main_gate' | 'science_north' | 'anam_ogeori' | 'green_field' | 'bugaksan_hill' | 'aegineung' | 'gosanja_stream' | 'jongam_road';

export interface StuntJump {
  /** The record is SaveV1.progress['stuntjump.<id>'] in tenths of a metre. */
  readonly id: JumpId;
  readonly name: string;
  readonly place: string;
  /** Middle of the ramp on the ground, metres. */
  readonly x: number;
  readonly z: number;
  /** Direction of the jump, degrees clockwise from north. */
  readonly headingDeg: number;
  /** Metres on the ground plane that a jump needs, measured with a sedan that starts 36 m before the ramp. */
  readonly goalM: number;
}

/** The order is the order of the bits in SaveV1.progress['stuntjump.mask'], so new ramps go to the end. */
export const STUNT_JUMPS: readonly StuntJump[] = [
  { id: 'main_gate', name: '정문 잔디 점프대', place: '고려대 정문 앞 잔디광장', x: -196, z: 88, headingDeg: 130, goalM: 14 },
  { id: 'science_north', name: '이공계 북문 점프대', place: '고려대로 이공계캠퍼스 북문 안', x: -554.5, z: 261.5, headingDeg: 97.5, goalM: 13 },
  { id: 'anam_ogeori', name: '안암오거리 공터 점프대', place: '안암로와 약령시로 사이 공터', x: -214.3, z: 517.7, headingDeg: 230, goalM: 14 },
  { id: 'green_field', name: '녹지운동장 빅 점프', place: '이공계 녹지운동장', x: -788.8, z: -350.8, headingDeg: 235, goalM: 14 },
  { id: 'bugaksan_hill', name: '북악산로 언덕 점프대', place: '북악산로 이공계 북쪽 외곽', x: -786.5, z: -615, headingDeg: 45, goalM: 12.5 },
  { id: 'aegineung', name: '애기능 점프대', place: '애기능 생활관 앞 풀밭', x: -539.8, z: 477.2, headingDeg: 175, goalM: 11 },
  { id: 'gosanja_stream', name: '고산자로 천변 점프대', place: '고산자로 정릉천변', x: 244.7, z: 63.2, headingDeg: 35, goalM: 14 },
  { id: 'jongam_road', name: '종암로 점프대', place: '종암로 길가 공터', x: 148, z: -640, headingDeg: 165, goalM: 13.5 },
];
export const JUMP_COUNT = STUNT_JUMPS.length;
export const FULL_MASK = (1 << JUMP_COUNT) - 1;

/** Shape of every ramp, metres and degrees. The slope grows from the first to the second angle over the first metres, so that no bumper hits it. */
export const RAMP_LENGTH_M = 7.4;
export const RAMP_WIDTH_M = 4.2;
export const LIP_M = 0.02;
export const ENTRY_DEG = 2;
export const LAUNCH_DEG = 14.5;
export const EASE_M = 5;
/** Beside the deck: thickness and height of the rails. */
export const RAIL_WIDTH_M = 0.12;
export const RAIL_HEIGHT_M = 0.52;

/** Straight ground without obstacles before the ramp and behind it, metres. */
export const RUN_UP_M = 36;
export const LANDING_M = 36;

/** Won for the first jump that reaches the goal, and for a later one that beats the record by RECORD_STEP_DM or more. */
export const FIRST_WON = 3000;
export const RECORD_WON = 500;
export const RECORD_STEP_DM = 5;
export const COMPLETE_WON = 15_000;
export const COMPLETE_TITLE = '안암 스턴트 마스터';
/** Points of fame for each ramp and for all of them. They are counted from the mask, so nothing can bring them twice. */
export const FIRST_FAME = 10;
export const COMPLETE_FAME = 20;
/** Seconds the result stays on screen. */
export const RESULT_S = 6;

export const recordKey = (id: JumpId): string => 'stuntjump.' + id;
/** One bit for every ramp whose goal was reached. */
export const MASK_KEY = 'stuntjump.mask';
/** Tenths of a metre. No jump comes near this. A higher record is an edited save. */
export const MAX_DM = 1500;

/** Tenths of a metre, rounded down, so that the card, the goal and the save can never disagree. */
export const decimetres = (metres: number): number => Math.floor(metres * 10 + 1e-6);
export const goalDm = (jump: Pick<StuntJump, 'goalM'>): number => Math.round(jump.goalM * 10);
/** Best jump in a save in tenths of a metre, or 0. Anything that is no distance counts as none. */
export const recordOf = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.min(MAX_DM, Math.floor(value)) : 0);
export const maskOf = (value: unknown): number => (typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= FULL_MASK ? value : 0);
export function clearedOf(mask: number): number {
  let n = 0;
  for (let i = 0; i < JUMP_COUNT; i++) n += (mask >> i) & 1;
  return n;
}
export const fameOf = (mask: number): number => clearedOf(mask) * FIRST_FAME + (mask === FULL_MASK ? COMPLETE_FAME : 0);

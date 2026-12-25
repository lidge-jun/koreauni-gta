/**
 * Anam spatial soundscape mix calculator, Line 6 subway envelope,
 * Chamsari/Ogeori night pocha window, KU Main Hall hourly clock chime tracker,
 * Anam Hospital ER siren zone, and indoor muffling curve.
 * Pure finite math — no Web Audio or Three.js runtime dependencies.
 */

import type { WorldQuery } from '../../contracts/world.ts';
import { LANDMARKS } from '../../world/landmarks.ts';
import { safeClamp, safeFinite } from './safe_param.ts';

export interface Point2D {
  readonly x: number;
  readonly z: number;
}

export interface Segment2D {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
}

export interface SubwayStationAnchor {
  readonly id: 'anam' | 'korea_univ';
  readonly index: number;
  readonly points: readonly Point2D[];
}

export interface AnamAnchors {
  readonly subwayStations: readonly SubwayStationAnchor[];
  readonly nightAlleySegments: readonly Segment2D[];
  readonly nightAlleyHubs: readonly Point2D[];
  readonly clockTowerPoints: readonly Point2D[];
  readonly hospitalErPoints: readonly Point2D[];
  readonly campusLeafPoints: readonly Point2D[];
}

/** Radius in metres around Anam Station & Korea Univ. Station where Line 6 underground rumble is heard. */
export const SUBWAY_RADIUS_M = 45;
export const NIGHT_ALLEY_INNER_M = 35;
export const NIGHT_ALLEY_OUTER_M = 105;
export const CLOCK_TOWER_RADIUS_M = 210;
export const HOSPITAL_ER_RADIUS_M = 135;
export const CAMPUS_LEAF_RADIUS_M = 190;

/** Default verified Anam map anchors derived from landmarks and placed station exits. */
export const DEFAULT_ANAM_ANCHORS: AnamAnchors = {
  subwayStations: [
    {
      id: 'anam',
      index: 0,
      points: [
        { x: -430.0, z: 214.0 }, // 안암역 중심
        { x: -479.84, z: 202.68 }, // 안암역 1번 출구
        { x: -394.55, z: 200.65 }, // 안암역 2번 출구
        { x: -388.56, z: 231.24 }, // 안암역 3번 출구
        { x: -485.34, z: 233.63 }, // 안암역 4번 출구
      ],
    },
    {
      id: 'korea_univ',
      index: 1,
      points: [
        { x: 180.0, z: -172.0 }, // 고려대역 중심
        { x: 129.82, z: -164.37 }, // 고려대역 1번 출구
        { x: 166.12, z: -209.19 }, // 고려대역 2번 출구
        { x: 214.58, z: -247.95 }, // 고려대역 3번 출구
        { x: 222.39, z: -169.58 }, // 고려대역 4번 출구
        { x: 193.07, z: -121.66 }, // 고려대역 5번 출구
        { x: 152.51, z: -116.75 }, // 고려대역 6번 출구
      ],
    },
  ],
  nightAlleySegments: [
    // 참살이길 (고려대로24길) 남북 축 -> 안암오거리
    { ax: -415, az: 260, bx: LANDMARKS.chamsari.x, bz: LANDMARKS.chamsari.z },
    { ax: LANDMARKS.chamsari.x, az: LANDMARKS.chamsari.z, bx: -406, bz: 565 },
    { ax: -406, az: 565, bx: LANDMARKS.ogeoriDrive.x, bz: LANDMARKS.ogeoriDrive.z },
  ],
  nightAlleyHubs: [
    { x: LANDMARKS.chamsari.x, z: LANDMARKS.chamsari.z },
    { x: LANDMARKS.ogeoriDrive.x, z: LANDMARKS.ogeoriDrive.z },
  ],
  clockTowerPoints: [
    { x: -153.17, z: -136.62 }, // 본관 시계탑
    { x: LANDMARKS.mainHall.x, z: LANDMARKS.mainHall.z },
    { x: LANDMARKS.centralPlaza.x, z: LANDMARKS.centralPlaza.z },
    { x: -29.5, z: -28.5 }, // 중앙광장 중심
  ],
  hospitalErPoints: [
    { x: LANDMARKS.ambulanceBay.x, z: LANDMARKS.ambulanceBay.z },
    { x: LANDMARKS.hospitalRespawn.x, z: LANDMARKS.hospitalRespawn.z },
  ],
  campusLeafPoints: [
    { x: LANDMARKS.centralPlaza.x, z: LANDMARKS.centralPlaza.z },
    { x: LANDMARKS.mainHall.x, z: LANDMARKS.mainHall.z },
    { x: LANDMARKS.mainGate.x, z: LANDMARKS.mainGate.z },
    { x: LANDMARKS.sciencePlaza.x, z: LANDMARKS.sciencePlaza.z },
  ],
};

function isValidPoint(p: { x: number; z: number } | null | undefined): p is Point2D {
  return Boolean(p && Number.isFinite(p.x) && Number.isFinite(p.z));
}

function distToPoint(x: number, z: number, p: Point2D): number {
  return Math.hypot(x - p.x, z - p.z);
}

function distToSegment(x: number, z: number, s: Segment2D): number {
  const vx = s.bx - s.ax;
  const vz = s.bz - s.az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 1e-9) return Math.hypot(x - s.ax, z - s.az);
  const t = Math.max(0, Math.min(1, ((x - s.ax) * vx + (z - s.az) * vz) / lenSq));
  return Math.hypot(x - (s.ax + t * vx), z - (s.az + t * vz));
}

function minDistPoints(x: number, z: number, points: readonly Point2D[]): number {
  let best = Infinity;
  for (const p of points) {
    const d = distToPoint(x, z, p);
    if (d < best) best = d;
  }
  return best;
}

/** Enriches default Anam anchors with dynamic map points when a WorldQuery is available. */
export function buildAnamAnchors(world?: Pick<WorldQuery, 'points' | 'roads' | 'findByName'> | null): AnamAnchors {
  if (!world) return DEFAULT_ANAM_ANCHORS;
  const anamPts: Point2D[] = [...DEFAULT_ANAM_ANCHORS.subwayStations[0].points];
  const kuPts: Point2D[] = [...DEFAULT_ANAM_ANCHORS.subwayStations[1].points];
  for (const pt of world.points ?? []) {
    if (pt.kind === 'subway_entrance' && isValidPoint(pt.position)) {
      if (pt.position.x < -150) anamPts.push({ x: pt.position.x, z: pt.position.z });
      else kuPts.push({ x: pt.position.x, z: pt.position.z });
    }
  }

  const hospitalPts: Point2D[] = [...DEFAULT_ANAM_ANCHORS.hospitalErPoints];
  const hospitalBuildings = world.findByName?.('고려대학교 안암병원') ?? [];
  for (const b of hospitalBuildings) {
    if (!b.ring?.length) continue;
    let cx = 0;
    let cz = 0;
    for (const [rx, rz] of b.ring) {
      cx += rx / b.ring.length;
      cz += rz / b.ring.length;
    }
    if (Number.isFinite(cx) && Number.isFinite(cz)) hospitalPts.push({ x: cx, z: cz });
  }

  const alleySegs: Segment2D[] = [...DEFAULT_ANAM_ANCHORS.nightAlleySegments];
  for (const road of world.roads ?? []) {
    if (!road.name || !/고려대로24길|참살이/.test(road.name) || road.points.length < 2) continue;
    for (let i = 0; i + 1 < road.points.length; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      if (isValidPoint(a) && isValidPoint(b)) {
        alleySegs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z });
      }
    }
  }

  return {
    subwayStations: [
      { id: 'anam', index: 0, points: anamPts },
      { id: 'korea_univ', index: 1, points: kuPts },
    ],
    nightAlleySegments: alleySegs,
    nightAlleyHubs: DEFAULT_ANAM_ANCHORS.nightAlleyHubs,
    clockTowerPoints: DEFAULT_ANAM_ANCHORS.clockTowerPoints,
    hospitalErPoints: hospitalPts,
    campusLeafPoints: DEFAULT_ANAM_ANCHORS.campusLeafPoints,
  };
}

export interface SubwayTrainEnvelope {
  /** 0..1 underground train rumble intensity. */
  readonly level: number;
  /** 34..64 Hz subtle Doppler pitch contour for approach -> pass -> departure. */
  readonly pitchHz: number;
  /** 0..1 tunnel air-rush noise level. */
  readonly rush: number;
  readonly active: boolean;
}

export const LINE6_PERIOD_A_S = 72;
export const LINE6_PERIOD_B_S = 88;
export const LINE6_PASS_DURATION_S = 14;

/**
 * Periodic underground Line 6 train approach/departure rumble envelope.
 * Models two opposing tracks (Bonghwasan / Eungam) so passes feel organic.
 */
export function subwayTrainEnvelope(timeS: number, stationIndex: number): SubwayTrainEnvelope {
  const t = Math.max(0, safeFinite(timeS, 0));
  const idx = Math.floor(Math.max(0, safeFinite(stationIndex, 0)));

  const track = (shift: number, period: number): { level: number; norm: number } => {
    const phase = (((t + shift) % period) + period) % period;
    if (phase >= LINE6_PASS_DURATION_S) return { level: 0, norm: 0 };
    const norm = phase / LINE6_PASS_DURATION_S; // 0 approach -> 0.5 pass -> 1 depart
    // Smooth asymmetric rise and slightly longer departure tail
    const shaped = Math.sin(Math.PI * Math.pow(norm, 0.88));
    return { level: Math.pow(Math.max(0, shaped), 1.35), norm };
  };

  const a = track(idx * 23, LINE6_PERIOD_A_S);
  const b = track(34 + idx * 19, LINE6_PERIOD_B_S);
  const dominant = a.level >= b.level ? a : b;
  const level = safeClamp(a.level + 0.78 * b.level, 0, 1, 0);
  // Subtle pitch swell on approach (high) -> settling lower on departure
  const dopplerOffset = (0.5 - dominant.norm) * 14;
  const pitchHz = safeClamp(44 + dopplerOffset + level * 6, 32, 66, 44);
  const rush = safeClamp(level * (0.55 + 0.45 * Math.sin(Math.PI * dominant.norm)), 0, 1, 0);

  return { level, pitchHz, rush, active: level > 0.02 };
}

/**
 * Nightlife window for 참살이길 & 안암오거리 pocha sizzle and alley murmur:
 * Full strength from 18:00 (1080m) through 01:00 (60m), with 15-minute smooth fade edges.
 */
export function nightPochaFactor(clockMinutes: number): number {
  if (typeof clockMinutes !== 'number' || !Number.isFinite(clockMinutes)) return 0;
  const m = ((clockMinutes % 1440) + 1440) % 1440;
  // Core active window: 18:00..24:00 and 00:00..01:00
  if (m >= 18 * 60 || m < 1 * 60) return 1;
  // Smooth fade-in: 17:45..18:00
  if (m >= 17 * 60 + 45) {
    const t = (m - (17 * 60 + 45)) / 15;
    return t * t * (3 - 2 * t);
  }
  // Smooth fade-out: 01:00..01:15
  if (m < 1 * 60 + 15) {
    const t = 1 - (m - 60) / 15;
    return t * t * (3 - 2 * t);
  }
  return 0;
}

export interface IndoorMuffleProfile {
  /** Low-pass filter cutoff frequency in Hz (18000 outdoors -> 460 deep indoors). */
  readonly cutoffHz: number;
  /** Outdoor soundscape attenuation multiplier (1.0 outdoors -> 0.32 deep indoors). */
  readonly gain: number;
  /** Clamped 0..1 enclosure factor. */
  readonly shut: number;
}

/** Maps indoor enclosure (0 outdoors .. 1 deep indoors) to low-pass cutoff and gain attenuation. */
export function indoorMuffleProfile(indoorShut: number): IndoorMuffleProfile {
  const shut = safeClamp(indoorShut, 0, 1, 0);
  const cutoffHz = safeClamp(18000 * Math.pow(460 / 18000, shut), 420, 18000, 18000);
  const gain = safeClamp(1 - 0.68 * shut, 0.25, 1, 1);
  return { cutoffHz, gain, shut };
}

export interface SoundscapeInput {
  readonly x: number;
  readonly y?: number;
  readonly z: number;
  readonly clockMinutes: number;
  readonly rain: number;
  readonly wetness?: number;
  readonly indoorShut: number;
  readonly timeS: number;
}

export interface SoundscapeMix {
  /** Nearest station id if within 45m, else null. */
  readonly subwayStation: 'anam' | 'korea_univ' | null;
  /** 0..1 spatial proximity inside 45m of 안암역/고려대역. */
  readonly subwayProximity: number;
  /** Periodic Line 6 underground train rumble output (proximity * train envelope). */
  readonly subwayRumble: number;
  readonly subwayPitchHz: number;
  readonly subwayRush: number;
  /** 0..1 spatial proximity to 참살이길 / 안암오거리. */
  readonly chamsariProximity: number;
  /** 0..1 night-time pocha grilling/sizzle gain. */
  readonly pochaSizzle: number;
  /** 0..1 night-time Korean alley crowd murmur gain. */
  readonly alleyMurmur: number;
  /** 0..1 audibility of KU Main Hall / Central Plaza clock tower chimes. */
  readonly clockTowerAudibility: number;
  /** 0..1 proximity to Anam Hospital ER / ambulance bay. */
  readonly hospitalErProximity: number;
  /** 0..1 proximity to leafy campus zones (Central Plaza / Main Hall / Science Plaza). */
  readonly campusLeafProximity: number;
  /** Indoor lowpass + attenuation profile. */
  readonly indoor: IndoorMuffleProfile;
}

/** Computes all Anam spatial soundscape crossfade weights with 100% finite output. */
export function computeSoundscapeMix(
  input: SoundscapeInput,
  anchors: AnamAnchors = DEFAULT_ANAM_ANCHORS,
): SoundscapeMix {
  const x = safeFinite(input.x, 0);
  const z = safeFinite(input.z, 0);
  const rain = safeClamp(input.rain, 0, 1, 0);
  const indoor = indoorMuffleProfile(input.indoorShut);

  // 1) 안암역 · 고려대역 반경 45m 지하 6호선 전동차 울림
  let bestStation: SubwayStationAnchor | null = null;
  let bestSubwayDist = Infinity;
  for (const st of anchors.subwayStations) {
    const d = minDistPoints(x, z, st.points);
    if (d < bestSubwayDist) {
      bestSubwayDist = d;
      bestStation = st;
    }
  }
  const withinSubway = bestStation !== null && bestSubwayDist < SUBWAY_RADIUS_M;
  const subwayProximity = withinSubway
    ? safeClamp(Math.pow(1 - bestSubwayDist / SUBWAY_RADIUS_M, 1.25), 0, 1, 0)
    : 0;
  const env = subwayTrainEnvelope(input.timeS, bestStation?.index ?? 0);
  const subwayRumble = safeClamp(subwayProximity * env.level, 0, 1, 0);
  const subwayRush = safeClamp(subwayProximity * env.rush, 0, 1, 0);

  // 2) 참살이길 · 안암오거리 야간 (18:00~01:00) 포차 지글거림 + 골목 웅성거림
  let alleyDist = minDistPoints(x, z, anchors.nightAlleyHubs);
  for (const seg of anchors.nightAlleySegments) {
    const d = distToSegment(x, z, seg);
    if (d < alleyDist) alleyDist = d;
  }
  const chamsariProximity = alleyDist >= NIGHT_ALLEY_OUTER_M
    ? 0
    : alleyDist <= NIGHT_ALLEY_INNER_M
      ? 1
      : safeClamp(
          Math.pow(1 - (alleyDist - NIGHT_ALLEY_INNER_M) / (NIGHT_ALLEY_OUTER_M - NIGHT_ALLEY_INNER_M), 1.4),
          0,
          1,
          0,
        );
  const nightFactor = nightPochaFactor(input.clockMinutes);
  const weatherDamp = 1 - rain * 0.35;
  const pochaSizzle = safeClamp(chamsariProximity * nightFactor * weatherDamp, 0, 1, 0);
  const alleyMurmur = safeClamp(chamsariProximity * nightFactor * (1 - rain * 0.45), 0, 1, 0);

  // 3) 캠퍼스 중앙광장 · 본관 시계탑 종소리 가청도
  const clockDist = minDistPoints(x, z, anchors.clockTowerPoints);
  const clockTowerAudibility = clockDist >= CLOCK_TOWER_RADIUS_M
    ? 0
    : safeClamp(Math.pow(1 - clockDist / CLOCK_TOWER_RADIUS_M, 1.2), 0, 1, 0);

  // 4) 안암병원 응급실 구역 원거리 구급차 2-tone 사이렌
  const erDist = minDistPoints(x, z, anchors.hospitalErPoints);
  const hospitalErProximity = erDist >= HOSPITAL_ER_RADIUS_M
    ? 0
    : safeClamp(Math.pow(1 - erDist / HOSPITAL_ER_RADIUS_M, 1.3), 0, 1, 0);

  // 5) 캠퍼스 낙엽 구역 근접도 (발소리 낙엽 바스락 연동)
  const leafDist = minDistPoints(x, z, anchors.campusLeafPoints);
  const campusLeafProximity = leafDist >= CAMPUS_LEAF_RADIUS_M
    ? 0
    : safeClamp(1 - leafDist / CAMPUS_LEAF_RADIUS_M, 0, 1, 0);

  return {
    subwayStation: withinSubway && bestStation ? bestStation.id : null,
    subwayProximity,
    subwayRumble,
    subwayPitchHz: env.pitchHz,
    subwayRush,
    chamsariProximity,
    pochaSizzle,
    alleyMurmur,
    clockTowerAudibility,
    hospitalErProximity,
    campusLeafProximity,
    indoor,
  };
}

/**
 * Tracks sharp-hour transitions (`clockMinutes % 60 === 0` or crossing an hour boundary)
 * so the Korea University Main Hall clock tower chimes exactly once per sharp hour.
 */
export class ClockChimeTracker {
  #prevHour: number | null = null;
  #prevMinuteInHour = 0;
  #lastChimedHour: number | null = null;

  /**
   * Returns the sharp hour (0..23) when a chime should trigger, or null otherwise.
   * Safe against NaN/Infinity inputs.
   */
  update(clockMinutes: number): number | null {
    if (typeof clockMinutes !== 'number' || !Number.isFinite(clockMinutes)) return null;
    const norm = ((clockMinutes % 1440) + 1440) % 1440;
    const hour = Math.floor(norm / 60) % 24;
    const minuteInHour = norm - hour * 60;
    const exactTopOfHour = minuteInHour < 0.05 || Math.abs(minuteInHour - 60) < 1e-6;

    let trigger: number | null = null;

    if (this.#prevHour === null) {
      if (exactTopOfHour) {
        trigger = hour;
        this.#lastChimedHour = hour;
      }
    } else {
      const crossedHour = hour !== this.#prevHour;
      const rewoundToSharpHour = !crossedHour && this.#prevMinuteInHour > 5 && exactTopOfHour;
      if ((crossedHour && minuteInHour < 5) || (exactTopOfHour && this.#lastChimedHour !== hour) || rewoundToSharpHour) {
        trigger = hour;
        this.#lastChimedHour = hour;
      }
    }

    this.#prevHour = hour;
    this.#prevMinuteInHour = minuteInHour;
    return trigger;
  }

  reset(): void {
    this.#prevHour = null;
    this.#prevMinuteInHour = 0;
    this.#lastChimedHour = null;
  }
}

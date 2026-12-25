import type { BanterZone } from './types.ts';

export interface ZoneShape {
  readonly zone: BanterZone;
  /** Middle line on the ground, x and z in metres. Both ends are equal for a round zone. */
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
  readonly radius: number;
}

const round = (zone: BanterZone, x: number, z: number, radius: number): ZoneShape => ({ zone, from: [x, z], to: [x, z], radius });

/** Positions follow public/data/world.json. tests/actors/campus_banter.test.ts compares them with the named buildings and streets. */
export const ZONE_SHAPES: readonly ZoneShape[] = [
  round('main_gate', 0, 0, 52),
  round('central_plaza', -60, -45, 52),
  round('main_hall', -150, -132, 66),
  { zone: 'minju', from: [-90, 108], to: [-155, 118], radius: 48 },
  { zone: 'chamsari', from: [-412, 300], to: [-412, 515], radius: 58 },
  round('ogeori', -412, 595, 78),
  { zone: 'godaeap', from: [84, 40], to: [140, -120], radius: 48 },
  { zone: 'beophu', from: [100, -560], to: [-60, -470], radius: 78 },
  round('hospital', -690, 120, 125),
  round('hospital', -585, -15, 70),
  { zone: 'science', from: [-690, 355], to: [-690, 625], radius: 140 },
];
/** The rest of the campus around the squares. */
const CAMPUS = { x: -135, z: -75, radius: 295 } as const;

/** The zone the point lies deepest in. Broken numbers count as the neighbourhood in general. */
export function banterZoneAt(x: number, z: number): BanterZone {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 'anam';
  let best: BanterZone | null = null;
  let depth = 1;
  for (const { zone, from, to, radius } of ZONE_SHAPES) {
    const dx = to[0] - from[0];
    const dz = to[1] - from[1];
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - from[0]) * dx + (z - from[1]) * dz) / len2));
    const d = Math.hypot(x - from[0] - dx * t, z - from[1] - dz * t) / radius;
    if (d < depth) {
      depth = d;
      best = zone;
    }
  }
  return best ?? (Math.hypot(x - CAMPUS.x, z - CAMPUS.z) <= CAMPUS.radius ? 'campus' : 'anam');
}

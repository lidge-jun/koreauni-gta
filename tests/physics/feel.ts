/** What each ride should feel like, fixed before tuning. [low, high] ranges; degrees, metres, seconds, m/s. */
export type Range = readonly [number, number];
export const TARGETS = {
  scooter: {
    leanDeg: [30, 33], /** time to 80% of full lean at 10 m/s */ leanInS: [0.1, 0.3], /** first movement of the front wheel, against the turn */ counterSteerDeg: [1, 5],
    radiusAt10: [9, 14], radiusAt3: [1, 3], wheelieDeg: [12, 20], wheelieS: [0.4, 1], hopM: [0.55, 0.66], hopS: [0.5, 0.7],
    /** speed kept after 12 stairs entered at 8 m/s */ stairsOut: [6.5, 14], wobbleDeg: [0, 3], /** wall speed that does not throw, and one that does */ safeHit: 5.5, throwHit: 9,
  },
  kickboard: {
    leanDeg: [23, 26], leanInS: [0.08, 0.25], counterSteerDeg: [0.5, 5], radiusAt6: [4, 7.5], radiusAt3: [0.8, 3], hopM: [0.55, 0.66], hopS: [0.5, 0.7], /** entered at 6 m/s */ stairsOut: [4.5, 11], wobbleDeg: [0, 3], /** turn in one hop */ spinDeg: [90, 200], safeHit: 4, throwHit: 7,
  },
  tiger: {
    walk: [8.9, 9.1], gallop: [18.8, 19.1], accel: [14, 17], turnSlowDeg: [210, 225], turnFastDeg: [100, 115], leapM: [3.1, 3.3], leapLengthM: [19, 23], /** sideways change of path in one leap */ airSteerM: [2.5, 7],
    wallKickM: [1.6, 2.6], climbDeg: 50, refuseDeg: 57, skidM: [7, 11], strideHz: [3, 4.5], shock: [9, 14],
  },
  chair: { pushTop: [4.5, 5.6], coastM: [20, 45], slopeTop: [15, 16.1], flatNeverAbove: 5.6, driftDeg: [15, 60], /** full lock at 12 m/s until it goes over */ tipS: [0.6, 1.8], hitTip: 7 },
  skate: { top: [10.6, 11.1], toSevenS: [1, 2.2], /** loss in 2 s without input from 9 m/s */ glideLoss: [0.4, 1.8], carveRadiusAt8: [5, 9], hockeyStopM: [3.5, 6], checkKeeps: [0.8, 1], strokeHz: [1.8, 2.8] },
  resurfacer: { top: [4.6, 5.1], toTopS: [3.5, 8], stopM: [2.5, 6.5], uTurnWidthM: [6, 14], driftDeg: [12, 40] },
  bus: { rollDeg: [3, 8], calmComfort: [0.85, 1], roughComfort: [0, 0.4] },
  shuttle: { rollDeg: [3, 8], calmComfort: [0.85, 1], roughComfort: [0, 0.4] },
  /** Second pass for the two rides that had the least to do. */
  surge: { kickboard: { slideDeg: [12, 45], chargeS: [0.6, 1.6], top: [10, 12] }, resurfacer: { slideDeg: [15, 60], chargeS: [1.5, 3.5], top: [6, 8.2] } },
  ram: { /** ambulance at 15 m/s into a parked sedan */ keeps: [0.55, 0.8], victimSpeed: [7, 16], victimSpinDeg: [40, 400], rammerYawDeg: [0, 15], propUpM: [1, 6], propSpeedRatio: [1, 1.6], carKeeps: [0.96, 1.01] },
} as const;
export const within = (x: number, [lo, hi]: Range): boolean => x >= lo && x <= hi;

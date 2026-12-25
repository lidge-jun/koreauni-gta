/**
 * Named points on the finished map. x and z are metres; y comes from WorldQuery.ground().
 * yaw follows contracts/math.ts: 0 faces north (-z), positive turns left.
 * 'drive' points lie on a lane and face along it, 'walk' points are clear of buildings.
 * tests/world/landmarks.test.ts proves that every point is outside buildings and reachable from the main gate.
 */
export type LandmarkKey =
  | 'mainGate' | 'chamsari' | 'ogeoriDrive' | 'hospitalRespawn' | 'ambulanceBay' | 'rinkDoor' | 'mainHall' | 'sciencePlaza'
  | 'centralPlaza' | 'hanaSquare';

export interface Landmark { x: number; z: number; yaw: number; mode: 'walk' | 'drive' }

export const LANDMARKS: Record<LandmarkKey, Landmark> = {
  /** Middle of the main gate, looking up the central plaza. The gate outline surrounds this point; only its pillars are solid. */
  mainGate: { x: 0, z: 0, yaw: 0.83, mode: 'walk' },
  /** Chamsari-gil main street (Goryeodae-ro 24-gil), one-way for cars from south to north. */
  chamsari: { x: -415, z: 410, yaw: 0.04, mode: 'walk' },
  /** Southbound lane of Muhak-ro just below Anam ogeori. Arrival radius 8 m. */
  ogeoriDrive: { x: -393.5, z: 735.7, yaw: -2.96, mode: 'drive' },
  /** Lawn beside the ambulance bay, more than 2 m from any lane, facing the hospital. */
  hospitalRespawn: { x: -660, z: 207, yaw: 0.2, mode: 'walk' },
  /** Ambulance drop-off on the hospital service road, facing the hospital. */
  ambulanceBay: { x: -651.8, z: 203, yaw: 0.17, mode: 'drive' },
  /** Outside the south-east side of the ice rink, facing the building. */
  rinkDoor: { x: -691, z: -541, yaw: 0.45, mode: 'walk' },
  /** In front of the main hall, facing it. */
  mainHall: { x: -140, z: -128, yaw: 0.79, mode: 'walk' },
  /** Open middle of the science campus central plaza. */
  sciencePlaza: { x: -594, z: 542, yaw: 0, mode: 'walk' },
  /** Lawn of the central plaza inside the main gate. */
  centralPlaza: { x: -60, z: -45, yaw: 0.83, mode: 'walk' },
  /** Hana Square on the science campus. */
  hanaSquare: { x: -716, z: 372, yaw: 0, mode: 'walk' },
};

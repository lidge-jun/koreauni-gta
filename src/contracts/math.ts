export interface Vec3 { x: number; y: number; z: number }
/** Metres. x = east, y = up, z = south. Yaw is radians about +y; yaw 0 faces -z (north), positive turns left. */
export const forward = (yaw: number): Vec3 => ({ x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) });
export const yawOf = (x: number, z: number): number => Math.atan2(-x, -z);

/** The map as the game has it, the shipped files, and the numbers of the hospital model that this district must not touch. */
import { readFileSync } from 'node:fs';
import { placeSite } from '../../../src/places/medice/layout.ts';
import type { SiteMeta } from '../../../src/places/medice/layout.ts';
import { toWorld } from '../../../src/places/medice/ground.ts';
import { readCollision, toGame } from '../../../src/places/campus/landmark.ts';
import { KINDS, PROPS, SITES } from '../../../src/places/hospital_district/generated/district.ts';
import { mediceRamp } from '../../../src/places/hospital_district/seat.ts';
import type { DistrictSite } from '../../../src/places/hospital_district/types.ts';
import { file, navBuffer } from '../../world/load.ts';
import { createWorld } from '../../../src/world/world.ts';

export { KINDS, PROPS, SITES };
export type P2 = readonly [number, number];
export const folder = new URL('../../../public/assets/landmarks/hospital_district/', import.meta.url);
export const bytes = (name: string): Buffer => readFileSync(new URL(name, folder));
export const site = (id: string): DistrictSite => SITES.find((s) => s.id === id)!;
export const collision = (id: string): { vertices: Float32Array; indices: Uint32Array } => { const b = bytes(id + '/collision.bin'); return readCollision(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); };
export const game = (s: DistrictSite, x: number, z: number): [number, number] => toGame(s, x, z);
export const local = (s: DistrictSite, gx: number, gz: number): [number, number] => { const dx = gx - s.origin[0]!, dz = gz - s.origin[2]!, n = Math.sin(s.yaw), c = Math.cos(s.yaw); return [dx * c - dz * n, dx * n + dz * c]; };
/** Copy of public/assets/medice/hospital.site.json: the public repository has no assets of other lanes. */
export const hospital = JSON.parse(readFileSync(new URL('medice_hospital.fixture.json', import.meta.url), 'utf8')) as SiteMeta;
export const world = createWorld(file, navBuffer()), placed = placeSite(world, hospital), ramp = mediceRamp(world, hospital);
for (const f of placed.floors) world.registerFloor('medice-hospital', f);
export const hospitalRing: P2[] = hospital.footprint.map(([x, z]) => toWorld(placed.frame, x, z));
export const inside = (x: number, z: number, r: readonly (readonly number[])[]): boolean => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [ax, az] = r[i] as unknown as P2, [bx, bz] = r[j] as unknown as P2; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c; } return c; };
/** Metres from a point to a stretch of a line. */
export const toSegment = (p: P2, a: P2, b: P2): number => { const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l)) : 0; return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t); };

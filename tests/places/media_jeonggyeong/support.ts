import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PLACE_BUILDING_IDS } from '../../../src/contracts/place.ts';
import { toGame } from '../../../src/places/campus/landmark.ts';
import type { Hall } from '../../../src/places/media_jeonggyeong/landmark.ts';
import { BUILDING_IDS } from '../../../src/places/media_jeonggyeong/module.ts';
import type { WorldFile } from '../../../src/world/data.ts';
import { createWorld } from '../../../src/world/world.ts';

export const GROUND = new URL('../../../assets-src/landmarks/media_jeonggyeong/ground/world_patch.py', import.meta.url).pathname;
/** The map with the ground of Sangnam hall, as the coordinator puts it into public/data. A map that has it already stays as it is. */
export function patchedMap(): { world: string; nav: Buffer } {
  const out = mkdtempSync(join(tmpdir(), 'sangnam-'));
  try { execFileSync('python3', [GROUND, '--out', out], { stdio: ['ignore', 'ignore', 'inherit'] }); return { world: readFileSync(join(out, 'world.json'), 'utf8'), nav: readFileSync(join(out, 'nav.bin')) }; } finally { rmSync(out, { recursive: true }); }
}
/** The real map with this lane's buildings and ground handed over, as the coordinator will do. */
export function handedOver() {
  const list = PLACE_BUILDING_IDS as string[]; for (const id of BUILDING_IDS) if (!list.includes(id)) list.push(id);
  const { world, nav } = patchedMap(); return createWorld(JSON.parse(world) as WorldFile, buffer(nav));
}
export const PUBLIC = new URL('../../../public/', import.meta.url);
export const file = (h: Hall, name: string): Buffer => readFileSync(new URL('assets/landmarks/media_jeonggyeong/' + h.folder + '/' + name, PUBLIC));
export const buffer = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
export const game = (h: Hall, x: number, z: number): [number, number] => toGame(h.site, x, z);
export function local(h: Hall, gx: number, gz: number): [number, number] { const dx = gx - h.site.origin[0]!, dz = gz - h.site.origin[2]!, s = Math.sin(h.site.yaw), c = Math.cos(h.site.yaw); return [dx * c - dz * s, dx * s + dz * c]; }


import { readFileSync } from 'node:fs';
import { patched } from '../../../assets-src/landmarks/piville/ground/world_patch.mjs';
import type { Surface } from '../../../src/contracts/world.ts';
import { PLACE_BUILDING_IDS } from '../../../src/contracts/place.ts';
import { readCollision, toGame } from '../../../src/places/campus/landmark.ts';
import { site } from '../../../src/places/piville/generated/piville.ts';
import { BUILDING_IDS } from '../../../src/places/piville/module.ts';
import type { WorldFile } from '../../../src/world/data.ts';
import { createWorld } from '../../../src/world/world.ts';
import type { World } from '../../../src/world/world.ts';

export const ROOT = new URL('../../../', import.meta.url), DIR = new URL('public/assets/landmarks/piville/', ROOT);
export const bytes = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
/** The real map as it is after the merge: the house handed over and the yard opened. */
export function merged(): World {
  const list = PLACE_BUILDING_IDS as string[]; for (const id of BUILDING_IDS) if (!list.includes(id)) list.push(id);
  return createWorld(JSON.parse(patched(readFileSync(new URL('public/data/world.json', ROOT), 'utf8'))) as WorldFile, bytes(readFileSync(new URL('public/data/nav.bin', ROOT))));
}
export const collision = (): ReturnType<typeof readCollision> => readCollision(bytes(readFileSync(new URL('collision.bin', DIR))));
export const UP = site.origin[1]!, game = (x: number, z: number): [number, number] => toGame(site, x, z);
export const local = (gx: number, gz: number): [number, number] => { const a = gx - site.origin[0]!, b = gz - site.origin[2]!, s = Math.sin(site.yaw), c = Math.cos(site.yaw); return [a * c - b * s, a * s + b * c]; };
export const floorsOf = () => site.floors.map((f) => ({ id: site.id + '.' + f.id, y: f.y + UP, surface: f.surface as Surface, ceilingY: f.ceilingY + UP, ring: f.ring.map((p) => game(p[0]!, p[1]!)) }));

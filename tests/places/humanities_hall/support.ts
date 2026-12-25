/** The map as it is once the parent has taken over the building and the patched ground, for the tests of this place. */
import { readFileSync } from 'node:fs';
import { applyPads, bothGrounds, heightAt, storedPads, terrainOf } from '../../../assets-src/landmarks/humanities_hall/ground.mjs';
import type { BuildingInfo, WorldQuery } from '../../../src/contracts/world.ts';
import { readCollision, toGame } from '../../../src/places/campus/landmark.ts';
import { site } from '../../../src/places/humanities_hall/generated/humanities_hall.ts';
import { createWorld } from '../../../src/world/world.ts';
import { file, navBuffer } from '../../world/load.ts';

export { site };
export const up = site.origin[1]!, folder = new URL('../../../public/assets/landmarks/humanities_hall/', import.meta.url);
export const bytes = (name: string): Buffer => readFileSync(new URL(name, folder));
export const collision = (() => { const b = bytes('collision.bin'); return readCollision(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); })();
export const game = (x: number, z: number): [number, number] => toGame(site as never, x, z);
export const local = (gx: number, gz: number): [number, number] => { const dx = gx - site.origin[0]!, dz = gz - site.origin[2]!, sin = Math.sin(site.yaw), cos = Math.cos(site.yaw); return [dx * cos - dz * sin, dx * sin + dz * cos]; };
export function finishedWorld(): WorldQuery {
  const nav = navBuffer(); applyPads(terrainOf(Buffer.from(nav)).h, storedPads());
  const world = createWorld(file, nav), buildings = world.buildings.map((b): BuildingInfo => (b.id === site.building ? { ...b, owner: 'place' } : b)); return { ...world, buildings };
}
/** How far the change of the map lowers the ground at a game position. */
export const lowered = (() => { const { t, raw, h } = bothGrounds(); return (x: number, z: number): number => heightAt(t, raw, x, z) - heightAt(t, h, x, z); })();

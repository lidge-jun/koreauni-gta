import type { Services } from '../../src/contracts/loop.ts';
import type { Surface } from '../../src/contracts/world.ts';

const HALF: Record<string, [number, number]> = { ice: [30, 15], water: [14, 14] };
/** A flat floor above the open field, standing in for a room that its own lane has not finished. */
export const slab = (id: string, surface: Surface, x: number, z: number) => (s: Services): void => {
  const [a, b] = HALF[surface]; let y = -Infinity;
  for (let i = -a; i <= a; i += 4) for (let j = -b; j <= b; j += 3) y = Math.max(y, s.world.terrainHeight(x + i, z + j));
  y += 0.5;
  s.physics.addStatic(id, { shape: 'box', half: { x: a + 3, y: 0.2, z: b + 3 } }, { x, y: y - 0.2, z }, 0, surface);
  // Boards around the edge, as in the real hall.
  for (const [hx, hz, dx, dz] of [[a + 3, 0.2, 0, b + 0.6], [a + 3, 0.2, 0, -b - 0.6], [0.2, b + 3, a + 0.6, 0], [0.2, b + 3, -a - 0.6, 0]]) s.physics.addStatic(id, { shape: 'box', half: { x: hx, y: 0.6, z: hz } }, { x: x + dx, y: y + 0.6, z: z + dz }, 0, 'indoor');
  s.places.register({ id, label: id, buildingIds: [], center: { x, y, z }, preloadRadius: 60, activeRadius: 50, anchors: [], floors: [{ id: 'floor', y, surface, ring: [[x - a, z - b], [x + a, z - b], [x + a, z + b], [x - a, z + b]], ceilingY: y + 8 }], load: () => Promise.resolve(), unload() {} });
};

/** What campus_arch_detail has on the roofs of university buildings: solar panels, their stands and machine boxes. */
import type { WorldQuery } from '../../contracts/world.ts';
import { classifyCampusBuildings } from '../campus_arch_detail/classify.ts';
import { buildModernDetails } from '../campus_arch_detail/modern.ts';
import { MIN_HEIGHT } from './layout.ts';

export interface KeepOut {
  /** Buildings that campus_arch_detail dresses. */ readonly dressed: readonly string[];
  /** Occupied circles on their roofs. */ readonly spots: readonly (readonly [x: number, z: number, radius: number])[];
}

/** Half diagonal of a tilted panel of 1.95 by 1.15 m. */ const PANEL_RADIUS = 1.15;
export function campusKeepOut(world: WorldQuery): KeepOut {
  const all = classifyCampusBuildings(world), tall = all.filter((b) => b.idiom !== 'gothic' && b.roofStyle === 'flat' && b.roofY - b.streetY >= MIN_HEIGHT - 1);
  const { solarPanels, mechBoxes } = buildModernDetails(tall, world);
  // The first three columns of the matrix hold the size of the box.
  const radius = (m: readonly number[]): number => Math.hypot(Math.hypot(m[0], m[2]), Math.hypot(m[8], m[10])) / 2;
  return {
    dressed: all.map((b) => b.id),
    spots: [...solarPanels.map((r) => [r.worldX, r.worldZ, PANEL_RADIUS] as const), ...mechBoxes.map((r) => [r.worldX, r.worldZ, radius(Array.from(r.matrix.elements)) + 0.15] as const)],
  };
}

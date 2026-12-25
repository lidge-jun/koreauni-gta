import type { ModuleFactory } from '../../contracts/loop.ts';
import { createMissionBeacons } from './index.ts';

/**
 * Independent 3D world-space mission beacon & route chevron module.
 * Register right after 'anamAtmosphere' in src/app/modules.ts.
 */
export const createModule: ModuleFactory = (s) => createMissionBeacons(s);

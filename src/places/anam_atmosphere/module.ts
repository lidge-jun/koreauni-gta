import type { ModuleFactory } from '../../contracts/loop.ts';
import { createAnamAtmosphere } from './index.ts';

/**
 * Independent seasonal & real-time weather atmosphere module for Anam & Korea University campus.
 * Register after 'world', 'physics', 'sim', 'actors', and 'worldImpacts' in src/app/modules.ts.
 */
export const createModule: ModuleFactory = (s) => createAnamAtmosphere(s);

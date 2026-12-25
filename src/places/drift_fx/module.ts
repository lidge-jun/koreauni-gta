/**
 * Independent GameModule 'drift_fx': smoke, rubber on the road and the sound of the tyres while the player drifts or brakes hard on asphalt.
 * Register right after 'campusLivingFx' in src/app/modules.ts (patches/w11_drift_fx_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import type { SkidAudioOptions } from './audio.ts';
import { MODULE_NAME } from './config.ts';
import { DriftFxSystem } from './system.ts';

export interface DriftFxModule extends GameModule {
  readonly system: DriftFxSystem | null;
}

export function createDriftFx(s: Services, options: SkidAudioOptions = {}): DriftFxModule {
  let system: DriftFxSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() { return system; },
    async init() { system ??= new DriftFxSystem(s, options); },
    frame: { animate({ frameDt, alpha }) { system?.update(frameDt, alpha); } },
    reset() { system?.reset(); },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createDriftFx(s);

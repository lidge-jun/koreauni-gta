/**
 * Independent GameModule 'ku_signature_props': guard booths, crimson food trucks, postboxes and guide kiosks around the Anam campus.
 * Register between anamParkedFleet and ui in src/app/modules.ts (see patches/w18_ku_signature_props_wiring.patch).
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { MODULE_NAME } from './sites.ts';
import { SignaturePropsSystem } from './system.ts';

export interface KuSignaturePropsModule extends GameModule {
  readonly system: SignaturePropsSystem | null;
}

export function createKuSignatureProps(s: Services): KuSignaturePropsModule {
  let system: SignaturePropsSystem | null = null;
  return {
    name: MODULE_NAME,
    get system() {
      return system;
    },
    async init() {
      if (system) return;
      system = new SignaturePropsSystem(s);
      // The start of the game does not wait for street decoration.
      void system.load();
    },
    frame: {
      stream() {
        system?.updateCulling();
      },
    },
    reset() {
      system?.updateCulling();
    },
    dispose() {
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createKuSignatureProps(s);

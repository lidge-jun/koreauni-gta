import { PointLight } from 'three/webgpu';
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { createMaterials } from './materials.ts';
import type { HeroMaterials } from './materials.ts';
import { STANDS } from './sites.ts';
import { createShelf, createStand } from './stand.ts';
import type { Standing } from './stand.ts';

/** Candela of the lamp of a cart and metres it reaches. */
const LAMP = 26, REACH = 11;
/** Metres in front of the cart and above its feet. Closer to the counter the food burns out to white. */
export const LEAN = 1.15, HUNG = 2.15;

/** 호상, the squirrel statue of 다람쥐길 and three food carts. Register this module after 'physics' and 'city' in src/app/modules.ts. */
export const createModule: ModuleFactory = (s): GameModule => {
  // One lamp for all carts: every further light would make every surface of the game dearer. The carts themselves glow in their own material.
  const lamp = new PointLight(0xffb766, 0, REACH, 1.6);
  let mats: HeroMaterials | null = null, list: Standing[] = [], at: Standing | null = null;
  return {
    name: 'tripo_heroes',
    async init() {
      const m = mats = createMaterials(), shelf = createShelf(s, m);
      list = STANDS.map((q) => createStand(s, m, shelf, q));
      for (const l of list) if (l.place) s.places.register(l.place);
      lamp.name = 'cart lamp'; lamp.position.set(0, -999, 0); s.scene.add(lamp);
      await Promise.all(list.map((l) => l.addCollision()));
    },
    frame: {
      stream() {
        const { x, z } = s.camera.position; let first: unknown = null;
        // One model that does not arrive does not hold up the others.
        for (const l of list) try { l.update(x, z); } catch (e) { first ??= e; }
        if (first !== null) throw first;
      },
      animate({ frameDt }) {
        mats?.update(s.environment);
        const { x, z } = s.camera.position, night = s.environment.night; let best: Standing | null = null, d = 90;
        if (night > 0.02) for (const l of list) if (l.stand.lit) { const e = Math.hypot(l.stand.x - x, l.stand.z - z); if (e < d) { d = e; best = l; } }
        // The lamp goes out before it moves to another cart.
        const goal = best && best === at ? LAMP * night : 0; lamp.intensity += (goal - lamp.intensity) * (1 - Math.exp(-frameDt / 0.2)); if (goal === 0 && lamp.intensity < 0.05) lamp.intensity = 0;
        if (best !== at && lamp.intensity === 0) { at = best; if (at) { const q = at.stand; lamp.position.set(q.x + Math.sin(q.turn) * LEAN, at.y + HUNG, q.z + Math.cos(q.turn) * LEAN); lamp.updateMatrixWorld(); } }
      },
    },
    dispose() { for (const l of list) l.dispose(); s.scene.remove(lamp); lamp.dispose(); mats?.dispose(); list = []; mats = null; at = null; },
  };
};

import { BoxGeometry, Matrix4, Mesh, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameModule, ModuleFactory } from '../../contracts/loop.ts';
import { createCrowd, frameOf } from './crowd.ts';
import type { Crowd, Placed } from './crowd.ts';
import { BASE, seat } from './ground.ts';
import { createLamps } from './lamps.ts';
import { createMaterials } from './materials.ts';
import type { LifeMaterials } from './materials.ts';
import { KINDS, sizeOf, STANDS } from './sites.ts';
import type { ModelName } from './sites.ts';

const OWNER = 'chamsari_life';
/** Scooters, tables, signs, machines and stalls of the streets around the campus: 참살이길, 안암오거리, 고대앞 and 정후. Register this module after 'physics' and 'city' in src/app/modules.ts. */
export const createModule: ModuleFactory = (s): GameModule => {
  let mats: LifeMaterials | null = null, crowds: Crowd[] = [], lamps: ReturnType<typeof createLamps> | null = null, bases: Mesh | null = null;
  return {
    name: OWNER,
    async init() {
      const m = mats = createMaterials(), height = (x: number, z: number): number => s.world.ground(x, z)?.y ?? s.world.terrainHeight(x, z), placed: Placed[] = STANDS.map((q) => { const g = seat(height, q); return { q, seat: g, matrix: frameOf(q, g) }; });
      crowds = (Object.keys(KINDS) as ModelName[]).map((k) => createCrowd(s, m, k, placed.filter((p) => p.q.model === k))).filter((c) => c.list.length); lamps = createLamps(s, placed);
      const blocks = placed.filter((p) => p.seat.base > 0).map(({ q, seat: g, matrix }) => { const [hx, hz] = sizeOf(q.model); return new BoxGeometry((hx + BASE.rim) * 2, g.base, (hz + BASE.rim) * 2).translate(0, -g.base / 2 + 0.002, 0).applyMatrix4(matrix); });
      if (blocks.length) { bases = new Mesh(mergeGeometries(blocks), m.concrete()); bases.name = OWNER + '.bases'; bases.castShadow = bases.receiveShadow = true; bases.matrixAutoUpdate = false; s.scene.add(bases); for (const b of blocks) b.dispose(); }
      // Solid from the start, so that nobody walks through a table that is still on its way.
      const at = new Vector3(), turned = new Matrix4(); for (const { q, matrix } of placed) { const [hx, hz, tall] = sizeOf(q.model), k = KINDS[q.model], h = tall * k.solid[1] / 2; at.set(0, h, 0).applyMatrix4(turned.copy(matrix)); s.physics.addStatic(OWNER, { shape: 'box', half: { x: hx * k.solid[0], y: h, z: hz * k.solid[2] } }, { x: at.x, y: at.y, z: at.z }, q.turn, k.surface); }
    },
    frame: {
      stream() {
        const { x, z } = s.camera.position; let first: unknown = null;
        // One model that does not arrive does not hold up the others.
        for (const c of crowds) try { c.update(x, z); } catch (e) { first ??= e; }
        if (first !== null) throw first;
      },
      animate({ frameDt }) { mats?.update(s.environment); lamps?.update(s.camera.position.x, s.camera.position.z, s.environment.night, frameDt); },
    },
    dispose() { for (const c of crowds) c.dispose(); lamps?.dispose(); if (bases) { s.scene.remove(bases); bases.geometry.dispose(); } s.physics.removeOwner(OWNER); mats?.dispose(); crowds = []; lamps = null; bases = null; mats = null; },
  };
};

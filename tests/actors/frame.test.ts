/** The whole module in Node, without a renderer: it starts, draws a full street and leaves little for the garbage collector. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PerspectiveCamera, Scene, Texture } from 'three/webgpu';
import { loadGlb } from './load.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createModule } from '../../src/actors/module.ts';
import { readNav } from '../../src/world/nav.ts';
import { createStandIn } from './stand_in_sim.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
Object.assign(globalThis, { location: { search: '' }, window: globalThis });
const file = readFileSync(new URL('../../public/data/nav.bin', import.meta.url)), nav = readNav(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer), sim = createStandIn(nav, 280, 3); sim.setDensity(80, 200);
const entities = createEntityStore(), camera = new PerspectiveCamera(60, 16 / 9, 0.1, 2000), focus = { x: -415, z: 408 }; entities.spawn(EntityKind.Player, { authority: 'physics', archetype: 'player', position: { x: -415, y: 0, z: 408 } } as never);
const paths: Record<string, string> = { 'people.crowd.m': 'actors/crowd/crowd_m', 'people.crowd.f': 'actors/crowd/crowd_f', 'people.hero': 'actors/hero/hero', 'vehicle.scooter': 'actors/vehicles/scooter' };
const manifest = JSON.parse(readFileSync(new URL('../../public/assets/core/manifest.json', import.meta.url), 'utf8')) as { id: string; url: string; type: string }[];
const assets = { entry: (id: string) => ({ lods: paths[id] ? [1, 2] : [] }), has: (id: string) => id in paths || manifest.some((m) => m.id === id), load: async (id: string, lod = 0) => { if (paths[id]) return loadGlb(paths[id] + '.lod' + lod + '.glb'); const m = manifest.find((x) => x.id === id); if (m && m.type === 'glb') return loadGlb(m.url.replace(/^assets\//, '')); return new Texture(); } };
const ground = { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, distance: 0.5, entity: null, surface: 'asphalt' };
const s = { entities, events: createEventBus((w, e) => { throw new Error(w + ' ' + String(e)); }), assets, environment: { night: 1, rain: 0, wetness: 0, sunDirection: { x: 0, y: 1, z: 0 } }, scene: new Scene(), camera, quality: { current: { tier: 'high' }, onChange: () => () => {} }, input: { value: () => 0, pressed: () => false }, world: { ground: () => null }, physics: { raycast: () => ground, character: () => null, vehicle: () => null }, sim } as never;
test('a full street at night is drawn without errors and with little garbage', async () => {
  const m = createModule(s), sizes: number[] = []; await m.init();
  for (let i = 0; i < 1900; i++) {
    sim.step(1 / 60, focus, 0); const y = sim.currF32[1]!; camera.position.set(-413, y + 2, 414); camera.lookAt(-416, y + 1, 378); camera.updateMatrixWorld();
    const before = process.memoryUsage().heapUsed; m.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: i } as never); if (i >= 1500) sizes.push(process.memoryUsage().heapUsed - before);
  }
  // Numbers handed from function to function are boxed by the engine; arrays and objects made for every agent would show here.
  const kb = sizes.sort((a, b) => a - b)[200]! / 1024; console.log('garbage of a frame', kb.toFixed(1), 'KB'); assert.ok(kb < 80, kb.toFixed(1) + ' KB'); m.dispose?.();
});

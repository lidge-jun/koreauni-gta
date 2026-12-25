import type { ModuleFactory } from '../contracts/loop.ts';
import type { WorldFile } from './data.ts';
import { createWorld } from './world.ts';

async function load(path: string): Promise<Response> {
  const url = new URL(path, document.baseURI), r = await fetch(url);
  if (!r.ok) throw new Error(`${url.pathname}: HTTP ${r.status}`);
  return r;
}

/** Loads the map and publishes services.world. Register it before every module that reads the world in init(). */
export const createModule: ModuleFactory = (services) => ({
  name: 'world',
  async init() {
    const [json, nav] = await Promise.all([
      load('data/world.json').then((r) => r.json() as Promise<WorldFile>), load('data/nav.bin').then((r) => r.arrayBuffer()),
    ]);
    services.world = createWorld(json, nav);
  },
  dispose() {},
});

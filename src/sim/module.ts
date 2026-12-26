import type { PerspectiveCamera } from 'three/webgpu';
import type { GameModule, ModuleFactory } from '../contracts/loop.ts';
import { createSimBridge } from './bridge.ts';
import type { SimBridge, SimWasm, ViewInput } from './bridge.ts';
import init, { Sim } from './pkg/anam_sim.js';

export interface SimOptions {
  /** Defaults to data/nav.bin next to the page. */ readonly navUrl?: string;
  /** Tests pass bytes or a compiled module instead of a URL. */ readonly wasm?: Parameters<typeof init>[0];
  readonly seed?: number;
}

export async function loadSimWasm(source?: SimOptions['wasm']): Promise<SimWasm> {
  const raw = await init(source);
  return {
    memory: raw.memory as { readonly buffer: ArrayBuffer },
    abiVersion: () => Sim.abi_version(),
    archetypeHash: () => Sim.archetype_hash() >>> 0,
    create: (seed, agents, obstacles, commands) => new Sim(seed, agents, obstacles, commands),
  };
}
async function loadNav(url: string): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

/** Direction and half angle of the picture on the ground plane. */
export function viewOf(c: PerspectiveCamera): ViewInput {
  const m = c.matrixWorld.elements;
  // The camera looks along its negative z axis. Yaw 0 faces north, which is negative z.
  const dx = -m[8]!, dz = -m[10]!;
  return { x: m[12]!, y: m[13]!, z: m[14]!, yaw: Math.atan2(-dx, -dz), half: Math.atan(Math.tan((c.fov * Math.PI) / 360) * c.aspect) };
}

/** Traffic, crowd and pursuit. Fills services.sim during init and never falls back to an empty simulation. */
export function createSimModule(o: SimOptions = {}): ModuleFactory {
  return (s): GameModule => {
    let bridge: SimBridge | null = null;
    /** Counts starts and stops: a start that was overtaken while it loaded does not go on. */
    let turn = 0;
    const stop = (): void => { turn++; bridge?.dispose(); bridge = null; };
    return {
      name: 'sim',
      async init() {
        stop();
        const mine = turn;
        const [wasm, nav] = await Promise.all([loadSimWasm(o.wasm), loadNav(o.navUrl ?? new URL('data/nav.bin', document.baseURI).href)]);
        if (mine !== turn) return;
        bridge = createSimBridge(wasm, nav, (o.seed ?? 1) >>> 0, s);
        s.sim = bridge;
      },
      tick: { sim: (c) => bridge?.step(c.tick, viewOf(s.camera), s.environment.rain) },
      reset: (seed) => bridge?.reset(seed),
      dispose: stop,
    };
  };
}

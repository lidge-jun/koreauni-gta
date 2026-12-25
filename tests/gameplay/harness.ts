/** The real game without a screen: map, physics, entities, input, player control, camera, events and the test interface, in Node. */
import { readFileSync } from 'node:fs';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import type { AssetPort } from '../../src/contracts/assets.ts';
import type { GameEvents } from '../../src/contracts/events.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { MaterialPort } from '../../src/contracts/materials.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import type { SimPort } from '../../src/contracts/sim.ts';
import type { GameTestApi } from '../../src/contracts/test.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import { createCamera } from '../../src/app/camera.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createLoop } from '../../src/app/loop.ts';
import type { Loop } from '../../src/app/loop.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createPlayer } from '../../src/app/player.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import { createSave } from '../../src/app/save.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as physicsModule } from '../../src/physics/module.ts';
import { createTestApi } from '../../src/testing/api.ts';
import { LANDMARKS } from '../../src/world/landmarks.ts';
import { createWorld } from '../../src/world/world.ts';
import { createSimModule } from '../../src/sim/module.ts';
import { file, navBuffer } from '../world/load.ts';
import { holePlaces, rink } from './rink.ts';

(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (f: (t: number) => void): number => { setImmediate(() => { f(0); }); return 0; };

const simWasm = (): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL('../../src/sim/pkg/anam_sim_bg.wasm', import.meta.url)));
export interface Harness {
  s: Services; api: GameTestApi; loop: Loop; storage: Map<string, string>; errors: { source: string; message: string }[];
  events: { k: keyof GameEvents; e: unknown; tick: number }[];
  seen(k: keyof GameEvents): number;
}
export interface HarnessOptions { module?: (s: Services) => GameModule; sim?: SimPort; storage?: Map<string, string>; /** Real traffic, crowd and pursuit instead of empty streets. */ live?: boolean; save?: SaveV1 | null; before?: (s: Services) => void; seed?: number }

export async function harness(o: HarnessOptions = {}): Promise<Harness> {
  const seed = o.seed ?? 1234, random = createRandom(seed), storage = o.storage ?? new Map<string, string>();
  // The same error at every tick counts once: a comparison of many thousands of them once took all the memory of the test machine.
  const known = new Set<string>(), errors: Harness['errors'] = [], add = (source: string, e: unknown, where = ''): void => {
    const message = `${where}: ${e instanceof Error ? e.stack : String(e)}`, kind = message.replace(/\d+/g, '#'); if (known.has(kind) || errors.length >= 50) return; known.add(kind); errors.push({ source, message });
  };
  const input = createInput(), entities = createEntityStore(), events = createEventBus((w, e) => { add('module', e, w); }), environment = createEnvironment();
  const none = <T>(name: string): T => new Proxy({}, { get(_, k) { throw new Error(`${name}.${String(k)} is not available without a screen`); } }) as T;
  const places = createPlaces(() => s, (w, e) => { add('module', e, w); });
  const s: Services = {
    world: createWorld(file, navBuffer()), physics: none('physics'), sim: o.sim ?? createEmptySim(), materials: none<MaterialPort>('materials'), environment: environment.port,
    entities, events, input: input.port, assets: none<AssetPort>('assets'), places: places.registry, quality: createQuality('low'),
    save: createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } }), hud: emptyHud(),
    scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), random: (n) => random.stream(n),
  };
  const cam = createCamera(s, () => { input.frame(); }), player = createPlayer(s, cam.rig);
  const housekeeping: GameModule = {
    name: 'places', init: async () => {}, dispose() {},
    tick: { resolve({ tick }) { if (tick % 15 === 0) { const p = entities.get(entities.playerId); if (p) places.update(p.position.x, p.position.y, p.position.z); } } },
  };
  const live = o.live ?? (o.sim === undefined && process.env.LIVE === '1'), modules: GameModule[] = [environment.module, physicsModule(s), ...(live ? [createSimModule({ wasm: simWasm(), navUrl: 'data:application/octet-stream;base64,' + Buffer.from(navBuffer()).toString('base64'), seed })(s)] : []), ...(o.module ? [o.module(s)] : []), player.module, housekeeping, cam.module];
  const loop = createLoop(modules, { beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { events.flush(); }, onError(m, phase, e) { add('module', e, `${m}/${phase}`); } });
  const log: Harness['events'] = [];
  for (const k of ['mission.changed', 'money.changed', 'credits.changed', 'warning.changed', 'pursuit.changed', 'player.caught', 'player.respawned', 'entity.downed', 'entity.damaged', 'crime.reported', 'crowd.startled', 'vehicle.collided', 'vehicle.entered', 'vehicle.exited'] as const) events.on(k, (e) => { log.push({ k, e, tick: loop.tick }); });
  await modules[1].init();
  o.before?.(s);
  if (!s.places.all().some((p) => p.floors.some((f) => f.surface === 'ice'))) rink(s);
  holePlaces(s);
  for (const m of modules) if (m !== modules[1]) await m.init();
  const start = LANDMARKS.mainGate, g = s.world.ground(start.x, start.z)!;
  player.control.spawn({ x: start.x, y: g.y + 0.02, z: start.z }, start.yaw);
  const api = createTestApi({
    s, loop, input, player: player.control, rig: cam.rig, random, seed, begin() { s.hud.screen = 'playing'; input.port.setContext('foot'); },
    view: { perf: () => ({ frames: 0, cpuP50: 0, cpuP95: 0, cpuP99: 0, gpuP50: null, gpuP95: null, drawCalls: 0, triangles: 0 }), resetPerf() {} },
    errors: { list: errors as never, add: add as never, attach() {} }, assets: { pending: 0 }, places,
  });
  // The test interface looks for a new way at every call. Asked every second, it can turn back to the same junction for ever; a person keeps to the chosen way.
  let way: { x: number; z: number; path: { x: number; z: number }[]; i: number; tick: number; best: number; bestTick: number } | null = null, side = 1;
  api.moveTo = async (x, z, q = {}) => {
    const began = loop.tick, radius = q.radius ?? 1.5, limit = q.timeoutTicks ?? 36000, me = () => entities.get(entities.playerId)!, gap = (): number => Math.hypot(x - me().position.x, z - me().position.z), to = (p: { x: number; z: number }): number => Math.hypot(p.x - me().position.x, p.z - me().position.z);
    const result = (ok: boolean, reason: 'arrived' | 'timeout' | 'noRoute' | 'stuck' | 'downed') => ({ ok, reason, ticks: loop.tick - began, distance: gap(), at: { ...me().position } });
    if (!way || Math.hypot(way.x - x, way.z - z) > 1 || loop.tick - way.tick > 240 || loop.tick < way.tick || Math.min(to(way.path[way.i]), to(way.path[Math.max(0, way.i - 1)])) > 9) {
      const path = s.world.route(me().position, { x, y: 0, z }, 'walk'); if (!path) { way = null; return result(false, 'noRoute'); }
      way = { x, z, path: [...path, { x, z }], i: 0, tick: loop.tick, best: Infinity, bestTick: loop.tick };
    }
    const w = way; w.path[w.path.length - 1] = { x, z };
    for (;;) {
      if (me().downedS > 0) return result(false, 'downed'); if (gap() <= radius) return result(true, 'arrived');
      while (w.i < w.path.length - 1 && to(w.path[w.i]) < 1.2) w.i++;
      let left = to(w.path[w.i]); for (let k = w.i; k < w.path.length - 1; k++) left += Math.hypot(w.path[k + 1].x - w.path[k].x, w.path[k + 1].z - w.path[k].z);
      if (left < w.best - 0.5) { w.best = left; w.bestTick = loop.tick; } if (loop.tick - w.bestTick > 150) {
        // Something stands in the way, a parked car for example: round it, the other side next time.
        side = -side; const from = cam.rig.yaw; for (let k = 0; k < 60; k++) { cam.rig.yaw = from + side * 1.4; input.port.inject('moveForward', 1, 1); loop.runTicks(1); } way = null; return result(false, 'stuck');
      } if (loop.tick - began > limit) return result(false, 'timeout');
      const t = w.path[w.i], p = me().position; cam.rig.yaw = Math.atan2(-(t.x - p.x), -(t.z - p.z)); input.port.inject('moveForward', 1, 1); if (q.sprint) input.port.inject('sprint', 1, 1);
      loop.runTicks(1); w.tick = loop.tick; if (loop.tick % 4 === 0) { loop.runFrame(4 / 60, 1); await new Promise((r) => { setImmediate(r); }); }
    }
  };
  // Asked for a new way every few seconds, a driver circles a one-way block for ever. Who notices that keeps to one way to its end.
  const drive = api.driveTo.bind(api); let trip = { x: NaN, z: NaN, best: Infinity, since: 0 };
  api.driveTo = (x, z, q = {}) => {
    const p = entities.get(entities.playerId)!.position, d = Math.hypot(x - p.x, z - p.z); if (Math.hypot(x - trip.x, z - trip.z) > 3 || loop.tick < trip.since) trip = { x, z, best: Infinity, since: loop.tick };
    if (d < trip.best - 5) { trip.best = d; trip.since = loop.tick; }
    const circling = loop.tick - trip.since > 1500; if (circling) trip.since = loop.tick; return drive(x, z, circling ? { ...q, timeoutTicks: Math.max(q.timeoutTicks ?? 54000, 2400) } : q);
  };
  await api.start({ seed, ...(o.save !== undefined ? { save: o.save } : {}) });
  return { s, api, loop, storage, errors, events: log, seen: (k) => log.filter((x) => x.k === k).length };
}

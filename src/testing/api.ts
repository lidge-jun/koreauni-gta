import { ARCHETYPES } from '../contracts/archetypes.ts';
import { EntityKind } from '../contracts/entity.ts';
import type { GameEvents } from '../contracts/events.ts';
import type { Services } from '../contracts/loop.ts';
import { yawOf } from '../contracts/math.ts';
import type { Vec3 } from '../contracts/math.ts';
import type { GameTestApi, TestResult } from '../contracts/test.ts';
import type { CameraRig } from '../app/camera.ts';
import type { ErrorLog } from '../app/errors.ts';
import type { Loop } from '../app/loop.ts';
import type { PlayerControl } from '../app/player.ts';

export interface TestDeps {
  s: Services; loop: Loop; player: PlayerControl; rig: CameraRig; errors: ErrorLog; seed: number; begin(): void;
  input: { clear(): void };
  view: { perf(): Omit<ReturnType<GameTestApi['perf']>, 'droppedTicks'>; resetPerf(): void };
  random: { reset(seed: number): void; digest(): number };
  assets: { readonly pending: number }; places: { readonly pending: number; currentId(): string | null; update(x: number, y: number, z: number): void };
}
interface CityStats { loadedChunks: number; pendingLoads: number }
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const nextFrame = (): Promise<void> => new Promise((r) => { requestAnimationFrame(() => { r(); }); });

export function createTestApi(d: TestDeps): GameTestApi {
  const { s, loop, rig } = d;
  let seed = d.seed;
  const me = () => { const p = s.entities.get(s.entities.playerId); if (!p) throw new Error('there is no player'); return p; };
  const city = (): CityStats => (s.scene.userData.cityStats as CityStats | undefined) ?? { loadedChunks: 0, pendingLoads: 0 };
  const run = async (n: number): Promise<void> => {
    // Draw every few ticks so that streaming and rendering stay part of the test.
    for (let left = n; left > 0; left -= 4) { loop.runTicks(Math.min(4, left)); loop.runFrame(Math.min(4, left) / 60, 1); await nextFrame(); }
  };
  const settled = async (): Promise<void> => {
    for (let i = 0; i < 1800; i++) { loop.runFrame(1 / 60, 1); await nextFrame(); if (i > 5 && city().pendingLoads + d.assets.pending + d.places.pending === 0) return; }
    throw new Error(`still loading after 30 s: ${JSON.stringify({ city: city(), assets: d.assets.pending, places: d.places.pending })}`);
  };
  /** Follows a path with real input. steer() presses the actions for one tick and returns the current speed goal. */
  const follow = async (path: readonly Vec3[], radius: number, reach: number, timeout: number, steer: (to: Vec3, distance: number, ahead: number) => void): Promise<TestResult> => {
    const end = path[path.length - 1]!, began = loop.tick;
    let i = 0, best = Infinity, bestTick = loop.tick;
    const result = (ok: boolean, reason: TestResult['reason'], distance: number): TestResult => ({ ok, reason, ticks: loop.tick - began, distance, at: { ...me().position } });
    for (;;) {
      const p = me().position, left = Math.hypot(end.x - p.x, end.z - p.z);
      if (me().downedS > 0) return result(false, 'downed', left);
      if (left <= radius) return result(true, 'arrived', left);
      while (i < path.length - 1 && Math.hypot(path[i]!.x - p.x, path[i]!.z - p.z) < reach) i++;
      let remaining = Math.hypot(path[i]!.x - p.x, path[i]!.z - p.z);
      const near = remaining;
      for (let k = i; k < path.length - 1; k++) remaining += Math.hypot(path[k + 1]!.x - path[k]!.x, path[k + 1]!.z - path[k]!.z);
      if (remaining < best - 0.5) { best = remaining; bestTick = loop.tick; }
      if (loop.tick - bestTick > 480) return result(false, 'stuck', left);
      if (loop.tick - began > timeout) return result(false, 'timeout', left);
      const a = path[Math.min(i + 1, path.length - 1)]!, b = path[i]!;
      steer(b, near, i < path.length - 1 ? Math.abs(wrap(yawOf(a.x - b.x, a.z - b.z) - yawOf(b.x - p.x, b.z - p.z))) : 0);
      loop.runTicks(1);
      if (loop.tick % 4 === 0) { loop.runFrame(4 / 60, 1); await nextFrame(); }
    }
  };
  const api: GameTestApi = {
    version: 1,
    ready: settled,
    async start(o = {}) {
      loop.mode = 'manual';
      seed = o.seed ?? seed; d.random.reset(seed);
      if (o.quality) s.quality.set(o.quality);
      if (o.clockMinutes !== undefined) s.environment.setClock(o.clockMinutes);
      if (o.weather) s.environment.setWeather(o.weather, 0);
      if (o.save) s.save.write(o.save); else if (o.save === null) s.save.clear();
      d.input.clear(); d.begin(); d.view.resetPerf();
      await settled();
    },
    setClock(mode) { loop.mode = mode; },
    step: run,
    async press(a, ticks, value = 1) { s.input.inject(a, value, ticks); await run(ticks); },
    async moveTo(x, z, o = {}) {
      const from = me().position, path = s.world.route(from, { x, y: 0, z }, 'walk');
      if (!path || path.length === 0) return { ok: false, reason: 'noRoute', ticks: 0, distance: Math.hypot(x - from.x, z - from.z), at: { ...from } };
      return follow([...path, { x, y: 0, z }], o.radius ?? 1.5, 1.2, o.timeoutTicks ?? 36000, (to) => {
        const p = me().position;
        rig.yaw = yawOf(to.x - p.x, to.z - p.z);
        s.input.inject('moveForward', 1, 1);
        if (o.sprint) s.input.inject('sprint', 1, 1);
      });
    },
    async driveTo(x, z, o = {}) {
      const vehicle = me().vehicle;
      if (vehicle === null) throw new Error('driveTo needs the player in a vehicle');
      const from = me().position, path = s.world.route(from, { x, y: 0, z }, 'drive'), c = s.physics.vehicle(vehicle)!;
      if (!path || path.length === 0) return { ok: false, reason: 'noRoute', ticks: 0, distance: Math.hypot(x - from.x, z - from.z), at: { ...from } };
      const max = o.maxSpeed ?? 11;
      let reversing = 0, slow = 0;
      return follow(path, o.radius ?? 8, 5, o.timeoutTicks ?? 54000, (to, distance, turn) => {
        const v = s.entities.get(vehicle)!, off = wrap(yawOf(to.x - v.position.x, to.z - v.position.z) - v.yaw);
        slow = Math.abs(c.speed) < 0.4 ? slow + 1 : 0;
        if (slow > 90) { reversing = 80; slow = 0; }
        const back = reversing-- > 0, steer = Math.min(1, Math.abs(off) * 1.8);
        s.input.inject(off > 0 !== back ? 'steerLeft' : 'steerRight', steer, 1);
        const goal = Math.min(max, 3 + (max - 3) * Math.max(0, 1 - Math.abs(off) / 0.9), Math.sqrt(Math.max(9, (3.5 + 5 * Math.max(0, 1 - turn / 1.2)) ** 2 + 2 * 4 * Math.max(0, distance - 4))));
        if (back) s.input.inject('brake', 0.7, 1);
        else if (c.speed < goal) s.input.inject('throttle', Math.min(1, 0.25 + (goal - c.speed) * 0.3), 1);
        else if (c.speed > goal + 0.8) s.input.inject('brake', Math.min(1, (c.speed - goal) * 0.25), 1);
      });
    },
    async teleport(t) {
      let to: Vec3, yaw: number;
      if ('place' in t) {
        const a = s.places.get(t.place)?.anchors.find((q) => q.id === t.anchor);
        if (!a) throw new Error(`no anchor ${t.place}/${t.anchor}`);
        to = a.position; yaw = a.yaw;
      } else {
        const g = s.world.ground(t.x, t.z, t.y);
        if (!g) throw new Error(`no ground at ${t.x}, ${t.z}`);
        to = { x: t.x, y: t.y ?? g.y, z: t.z }; yaw = t.yaw ?? me().yaw;
      }
      to = { x: to.x, y: to.y + 0.05, z: to.z };
      const p = me();
      if (p.vehicle !== null) s.physics.vehicle(p.vehicle)!.teleport({ ...to, y: to.y + 0.5 }, yaw); else s.physics.character(p.id)!.teleport(to, yaw);
      rig.yaw = yaw; rig.snap();
      loop.runTicks(1); d.places.update(to.x, to.y, to.z);
      await settled();
      await run(30);
    },
    look(yaw, pitch) { rig.yaw = yaw; rig.pitch = pitch; rig.snap(); },
    freeCamera(pose) { rig.fixed = pose; if (!pose) rig.snap(); },
    async enterNearestVehicle() {
      const v = d.player.nearestVehicle(3);
      if (v === null) return null;
      s.input.inject('interact', 1, 2); await run(4);
      return me().vehicle;
    },
    async spawnVehicle(archetype) {
      const p = me(), [l, w] = ARCHETYPES[archetype].size, road = s.world.nearestRoad(p.position.x, p.position.z, { drivable: true, mainComponentOnly: true, maxDistance: 60 });
      if (!road) throw new Error('no road within 60 m');
      const yaw = yawOf(road.tangent.x, road.tangent.z), at = { x: road.point.x, y: road.point.y + 0.6, z: road.point.z };
      const id = s.entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype, position: at, yaw });
      s.physics.createVehicle(id, archetype, at, yaw);
      void l; void w;
      await run(60);
      return id;
    },
    async startMission(id) { s.events.emit('mission.changed', { id, state: 'offered', step: 0 }); await run(2); },
    waitFor<K extends keyof GameEvents>(e: K, timeoutTicks: number): Promise<GameEvents[K]> {
      let got: GameEvents[K] | null = null;
      const off = s.events.on(e, (v) => { got ??= v as GameEvents[K]; });
      return (async () => {
        try { for (let t = 0; t < timeoutTicks && got === null; t += 4) await run(4); } finally { off(); }
        if (got === null) throw new Error(`${e} did not happen within ${timeoutTicks} ticks`);
        return got;
      })();
    },
    state() {
      const p = me(), v = p.vehicle !== null ? s.physics.vehicle(p.vehicle) : null, c = city();
      const count = (k: EntityKind): number => { let n = 0; for (const e of s.entities.all(k)) if (e) n++; return n; };
      return {
        tick: loop.tick, seed, clockMinutes: s.environment.clockMinutes, player: { ...p, position: { ...p.position }, velocity: { ...p.velocity } },
        surface: s.world.ground(p.position.x, p.position.z, p.position.y)?.surface ?? null, placeId: d.places.currentId(),
        vehicle: v ? { id: v.id, speed: v.speed, wheelsOnGround: v.wheels.filter((w) => w.contact).length } : null,
        warning: s.hud.warning, money: s.hud.money, credits: s.hud.credits, missions: {},
        counts: { vehicles: count(EntityKind.Vehicle), peds: count(EntityKind.Ped), pursuers: count(EntityKind.Pursuer), loadedChunks: c.loadedChunks, pendingLoads: c.pendingLoads + d.assets.pending + d.places.pending },
      };
    },
    errors: () => d.errors.list,
    perf: () => ({ ...d.view.perf(), droppedTicks: loop.droppedTicks }),
    hash: () => ((s.entities as unknown as { digest(): number }).digest() ^ d.random.digest() ^ s.sim.stateHash() ^ loop.tick).toString(16),
  };
  return api;
}

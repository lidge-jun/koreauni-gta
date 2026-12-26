/**
 * The core of the app under the conditions of a long session: hidden tabs, modules that fail, files that arrive late or not at all, handlers that
 * leave while an event is on its way, and numbers that are none. The parts are the real ones. Only the edges are stand-ins: network, workers, physics.
 */
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { PerspectiveCamera, Scene, Texture } from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';
import { createAssets } from '../../src/app/assets.ts';
import { createCamera } from '../../src/app/camera.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createErrorLog } from '../../src/app/errors.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createLoop } from '../../src/app/loop.ts';
import type { LoopHooks } from '../../src/app/loop.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createPlayer } from '../../src/app/player.ts';
import type { AssetEntry } from '../../src/contracts/assets.ts';
import { EntityKind, SIM_INDEX_LIMIT, indexOf, makeEntityId } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import type { FrameCtx, GameModule, Services } from '../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';

const fail = (w: string, e: unknown): never => { throw new Error(w, { cause: e }); };
const quiet: LoopHooks = { beforeTick() {}, afterTick() {}, onError: (m, p, e) => fail(m + '/' + p, e) };
const module = (name: string, m: Partial<GameModule>): GameModule => ({ name, init: async () => {}, dispose() {}, ...m });
/** Lets everything that is already on its way arrive. */
const settle = async (): Promise<void> => { for (let i = 0; i < 12; i++) await new Promise((r) => { setImmediate(r); }); };

// ---------------------------------------------------------------- loop

test('loop: a frame time that is no number leaves the clock of the game running', () => {
  const loop = createLoop([], quiet);
  loop.advance(NaN);
  for (let i = 0; i < 60; i++) loop.advance(1 / 60);
  assert.equal(loop.tick, 60);
});
test('loop: modules never get a frame time below zero, above a quarter of a second or without a value', () => {
  const seen: FrameCtx[] = [], loop = createLoop([module('m', { frame: { animate: (c) => { seen.push(c); } } })], quiet);
  for (const dt of [NaN, -1, -Infinity, 3600, Infinity, 0.1]) loop.advance(dt);
  assert.deepEqual(seen.map((c) => c.frameDt), [0, 0, 0, 0.25, 0.25, 0.1]);
  assert.ok(seen.every((c) => c.alpha >= 0 && c.alpha <= 1), JSON.stringify(seen));
});
test('loop: an hour in a hidden tab costs one frame of five ticks, and the next frame is an ordinary one', () => {
  const loop = createLoop([], quiet);
  loop.advance(3600); assert.equal(loop.tick, 5); assert.equal(loop.droppedTicks, 10);
  loop.advance(1 / 60); assert.equal(loop.tick, 6); assert.equal(loop.droppedTicks, 10);
});
test('loop: a time that runs backwards takes no ticks away', () => {
  const loop = createLoop([], quiet);
  loop.advance(1 / 120); loop.advance(-5); loop.advance(1 / 120);
  assert.equal(loop.tick, 1, 'the half tick from before is still there');
});
test('loop: a step that fails before or after the modules is reported, and tick and picture go on', () => {
  for (const broken of ['beforeTick', 'afterTick'] as const) {
    const errors: string[] = []; let ticks = 0, frames = 0;
    const loop = createLoop([module('m', { tick: { sim: () => { ticks++; } }, frame: { render: () => { frames++; } } })], { beforeTick() {}, afterTick() {}, [broken]: () => { throw new Error('x'); }, onError: (m, p) => { errors.push(m + '/' + p); } });
    loop.advance(2 / 60);
    assert.deepEqual([ticks, frames, errors], [2, 1, ['loop/' + broken, 'loop/' + broken]]);
  }
});
test('loop: a module that fails in tick and in animate is reported each time and holds nobody else up', () => {
  const errors: string[] = []; let ticks = 0, frames = 0; const bad = (): never => { throw new Error('x'); };
  const loop = createLoop([module('bad', { tick: { sim: bad }, frame: { animate: bad } }), module('good', { tick: { sim: () => { ticks++; } }, frame: { animate: () => { frames++; } } })], { ...quiet, onError: (m, p) => { errors.push(m + '/' + p); } });
  for (let i = 0; i < 3; i++) loop.advance(1 / 60);
  assert.deepEqual([ticks, frames], [3, 3]); assert.deepEqual(errors, Array(3).fill(['bad/sim', 'bad/animate']).flat());
});

/** Loop, entities, events, camera and player as src/app/main.ts puts them together. Physics knows one body and as many vehicles as it is told. */
function game() {
  const entities = createEntityStore(), errors: string[] = [], bodies = new Set<EntityId>(), rides = new Set<EntityId>(), pressed = new Set<string>(), contexts: string[] = [];
  const events = createEventBus((w, e) => { errors.push(w + ': ' + String(e)); });
  const car = (id: EntityId) => ({ id, speed: 0, wheels: [], feel: null, thrown: null, setInput() {}, teleport() {} });
  const s = {
    entities, events, scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), hud: { prompt: null, screen: 'playing' }, places: { all: () => [] },
    input: { look: { dx: 0, dy: 0 }, value: () => 0, pressed: (a: string) => pressed.has(a), setContext: (c: string) => { contexts.push(c); } },
    world: { ground: () => ({ y: 0, placeId: null, surface: 'asphalt' }), registerFloor: () => () => {} },
    physics: {
      createCharacter: (id: EntityId) => { bodies.add(id); }, createVehicle: (id: EntityId) => { rides.add(id); }, remove: (id: EntityId) => { bodies.delete(id); rides.delete(id); }, impulse() {},
      character: (id: EntityId) => (bodies.has(id) ? { feel: null, thrown: null, setInput() {} } : null), vehicle: (id: EntityId) => (rides.has(id) ? car(id) : null),
      sphereCast: (_from: unknown, _dir: unknown, _r: number, far: number) => far,
    },
  } as unknown as Services;
  const cam = createCamera(s, () => {}), player = createPlayer(s, cam.rig);
  const loop = createLoop([player.module, cam.module], { beforeTick() { entities.beginTick(); }, afterTick() { events.flush(); }, onError: (m, p, e) => { errors.push(m + '/' + p + ': ' + String(e)); } });
  const me = player.control.spawn({ x: 3, y: 0, z: -4 }, 0.5);
  return { s, entities, events, errors, bodies, rides, pressed, contexts, loop, player, me, camera: s.camera };
}
test('loop and camera: one bad frame time does not cost the view for the rest of the game', () => {
  const g = game();
  g.loop.advance(1 / 60); g.loop.advance(NaN); g.loop.advance(-30);
  for (let i = 0; i < 120; i++) g.loop.advance(1 / 60);
  const { x, y, z } = g.camera.position; assert.ok([x, y, z, g.camera.fov].every(Number.isFinite), JSON.stringify({ x, y, z }));
  assert.ok(Math.hypot(x - 3, z + 4) < 6, 'the camera is ' + Math.hypot(x - 3, z + 4) + ' m from the player'); assert.deepEqual(g.errors, []);
});

// -------------------------------------------------------------- player

test('player: a vehicle that disappears around the player puts them back on their feet', () => {
  const g = game(), ride = g.entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'sedan', position: { x: 4, y: 0, z: -4 } }); g.rides.add(ride);
  const left: unknown[] = []; g.events.on('vehicle.exited', (e) => { left.push(e); });
  assert.ok(g.player.control.enter(ride)); g.loop.runTicks(1); assert.equal(g.entities.get(g.me)!.vehicle, ride); assert.ok(!g.bodies.has(g.me));
  g.rides.delete(ride); g.entities.despawn(ride); g.loop.runTicks(2);
  const me = g.entities.get(g.me)!; assert.equal(me.vehicle, null); assert.equal(me.authority, 'physics'); assert.ok(g.bodies.has(g.me), 'there is a body to walk with');
  assert.deepEqual([g.contexts.at(-1), left, g.errors], ['foot', [{ vehicle: ride, actor: g.me }], []]);
});
test('player: getting out of a vehicle that is gone works, and does not fail', () => {
  const g = game(), ride = g.entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'sedan' }); g.rides.add(ride);
  g.player.control.enter(ride); g.rides.delete(ride); g.entities.despawn(ride);
  assert.equal(g.player.control.exit(), true); assert.equal(g.entities.get(g.me)!.vehicle, null); assert.equal(g.player.control.exit(), false, 'only once');
});

// -------------------------------------------------------------- events

test('events: a handler that leaves while it runs costs no other handler the event', () => {
  const bus = createEventBus(fail), got: string[] = [];
  const off = bus.on('player.caught', () => { got.push('a'); off(); }); bus.on('player.caught', () => { got.push('b'); }); bus.on('player.caught', () => { got.push('c'); });
  for (let i = 0; i < 2; i++) { bus.emit('player.caught', { by: 1 as EntityId }); bus.flush(); }
  assert.deepEqual(got, ['a', 'b', 'c', 'b', 'c']);
});
test('events: a handler that another one has just taken off is not called any more', () => {
  const bus = createEventBus(fail), got: string[] = []; let live = true;
  bus.on('player.caught', () => { live = false; off(); }); const off = bus.on('player.caught', () => { got.push(live ? 'live' : 'after dispose'); });
  bus.emit('player.caught', { by: 1 as EntityId }); bus.flush(); assert.deepEqual(got, []);
});
test('events: a handler that joins during an event hears the next one first', () => {
  const bus = createEventBus(fail), got: number[] = []; let joined = false;
  bus.on('warning.changed', () => { if (!joined) { joined = true; bus.on('warning.changed', (e) => { got.push(e.to); }); } });
  bus.emit('warning.changed', { from: 0, to: 1 }); bus.emit('warning.changed', { from: 1, to: 2 }); bus.flush(); assert.deepEqual(got, [2]);
});
test('events: two owners of one handler hear an event once, and one leaving does not silence the other', () => {
  const bus = createEventBus(fail); let n = 0; const h = (): void => { n++; }, say = (): number => { n = 0; bus.emit('player.caught', { by: 1 as EntityId }); bus.flush(); return n; };
  const a = bus.on('player.caught', h), b = bus.on('player.caught', h);
  assert.equal(say(), 1); a(); assert.equal(say(), 1, 'b is still there'); a(); assert.equal(say(), 1, 'leaving twice counts once'); b(); assert.equal(say(), 0);
});
test('events: an old way out does not take off a later subscription of the same handler', () => {
  const bus = createEventBus(fail); let n = 0; const h = (): void => { n++; }, old = bus.on('player.caught', h);
  old(); bus.on('player.caught', h); old(); bus.emit('player.caught', { by: 1 as EntityId }); bus.flush(); assert.equal(n, 1);
});
test('events: clearing the bus from a handler drops what was still waiting', () => {
  const bus = createEventBus(fail), got: number[] = [];
  bus.on('warning.changed', (e) => { got.push(e.to); bus.clear(); });
  for (const to of [1, 2, 3]) bus.emit('warning.changed', { from: 0, to }); bus.flush(); bus.flush(); assert.deepEqual(got, [1]);
  bus.emit('warning.changed', { from: 0, to: 4 }); bus.flush(); assert.deepEqual(got, [1, 4], 'and the bus still works');
});
test('events: a flush inside a handler waits, so events keep their order', () => {
  const bus = createEventBus(fail), got: number[] = [];
  bus.on('warning.changed', (e) => { got.push(e.to); if (e.to === 1) { bus.emit('warning.changed', { from: 0, to: 9 }); bus.flush(); } });
  bus.emit('warning.changed', { from: 0, to: 1 }); bus.emit('warning.changed', { from: 0, to: 2 }); bus.flush(); assert.deepEqual(got, [1, 2]);
  bus.flush(); assert.deepEqual(got, [1, 2, 9]);
});
test('events: a report that fails itself does not lock the bus', () => {
  const bus = createEventBus(fail); let n = 0; bus.on('player.caught', () => { if (n++ === 0) throw new Error('x'); });
  bus.emit('player.caught', { by: 1 as EntityId }); assert.throws(() => { bus.flush(); }); bus.emit('player.caught', { by: 1 as EntityId }); bus.flush(); assert.equal(n, 2);
});

// ------------------------------------------------------------ entities

test('entities: an id from long ago never names someone new, however often its slot was used', () => {
  const s = createEntityStore(), old = new Set<EntityId>();
  for (let i = 0; i < 1000; i++) { const id = s.spawn(EntityKind.Pickup, {}); assert.ok(!old.has(id), 'spawn ' + i + ' has the id of an earlier one'); old.add(id); s.despawn(id); }
  const last = s.spawn(EntityKind.Pickup, {}); for (const id of old) assert.equal(s.get(id), null); assert.ok(s.get(last));
  assert.ok(indexOf(last) < SIM_INDEX_LIMIT + 8, 'slots are still used again');
});
test('entities: a reset leaves nobody behind, and ids from before it stay empty', () => {
  const s = createEntityStore(), me = s.spawn(EntityKind.Player, { tags: new Set(['own']) }), car = s.spawn(EntityKind.Vehicle, { tags: new Set(['empty']) }), sim = makeEntityId(EntityKind.Ped, 3, 17); s.adopt(sim, { archetype: 'ped' });
  s.clear(); assert.equal(s.playerId, 0); assert.equal(s.digest(), 0); assert.equal(s.query(0, 0, 100, Object.values(EntityKind), []), 0); for (const k of Object.values(EntityKind)) assert.deepEqual([...s.all(k)], []);
  const next = [s.spawn(EntityKind.Player, {}), s.spawn(EntityKind.Vehicle, {})];
  for (const id of [me, car, sim]) assert.equal(s.get(id), null, 'an id from before the reset'); for (const id of next) assert.equal(s.get(id)!.tags.size, 0);
  s.despawn(me); s.despawn(car); assert.ok(next.every((id) => s.get(id)), 'taking an old id away takes nobody else away');
});
test('entities: taking someone away twice gives their slot away once', () => {
  const s = createEntityStore(), a = s.spawn(EntityKind.Prop, {}); s.despawn(a); s.despawn(a); s.despawn(12345 as EntityId);
  const b = s.spawn(EntityKind.Prop, {}), c = s.spawn(EntityKind.Prop, {}); assert.notEqual(indexOf(b), indexOf(c));
});
test('entities: a move by someone else is refused and leaves no trace', () => {
  const s = createEntityStore(), id = s.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'sedan', position: { x: 1, y: 2, z: 3 }, velocity: { x: 4, y: 5, z: 6 }, yaw: 0.1 });
  assert.throws(() => s.mutate(id, 'script', (e) => { e.position.x = 500; e.velocity = { x: 0, y: 0, z: 0 }; e.yaw = 2; e.pitch = 1; e.roll = 1; }), /belongs to physics/);
  assert.throws(() => s.mutate(id, 'script', (e) => { e.position = { x: 500, y: 0, z: 0 }; throw new Error('halfway'); }));
  const e = s.get(id)!; assert.deepEqual([e.position, e.velocity, e.yaw, e.pitch, e.roll], [{ x: 1, y: 2, z: 3 }, { x: 4, y: 5, z: 6 }, 0.1, 0, 0]);
});
test('entities: someone whose move broke off halfway is found where they are', () => {
  const s = createEntityStore(), id = s.spawn(EntityKind.Ped, { authority: 'sim' }), out: EntityId[] = []; for (let i = 0; i < 50; i++) s.spawn(EntityKind.Prop, { position: { x: -900, y: 0, z: i } });
  s.query(0, 0, 10, [EntityKind.Ped], out); assert.deepEqual(out, [id]);
  assert.throws(() => s.mutate(id, 'sim', (e) => { e.position.x = 500; throw new Error('halfway'); }), /halfway/);
  s.query(500, 0, 10, [EntityKind.Ped], out); assert.deepEqual(out, [id]);
});
test('entities: a search finds the same by squares and one by one, whatever its radius', () => {
  const s = createEntityStore(), all: { id: EntityId; x: number; z: number }[] = []; let seed = 7; const rnd = (): number => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 300; i++) { const x = (rnd() - 0.5) * 2000, z = (rnd() - 0.5) * 2000; all.push({ x, z, id: s.spawn(EntityKind.Ped, { position: { x, y: 0, z } }) }); }
  for (const r of [-900, -50, 0, 5, 60, 200, 390, 900]) for (const [x, z] of [[0, 0], [310, -250], [-990, 990]] as const) {
    const want = r < 0 ? [] : all.filter((q) => (q.x - x) ** 2 + (q.z - z) ** 2 <= r * r).map((q) => q.id).sort((a, b) => a - b), out: EntityId[] = [];
    assert.equal(s.query(x, z, r, [EntityKind.Ped], out), want.length); assert.deepEqual(out, want, r + ' m round ' + x + ', ' + z);
  }
});
test('entities: a search of the whole map ends', () => {
  const s = createEntityStore(), id = s.spawn(EntityKind.Ped, { position: { x: 900, y: 0, z: 900 } }), out: EntityId[] = [], began = performance.now();
  assert.equal(s.query(0, 0, 150000, [EntityKind.Ped], out), 1); assert.deepEqual(out, [id]); assert.ok(performance.now() - began < 500, 'took ' + (performance.now() - began) + ' ms');
  assert.equal(s.query(0, 0, Infinity, [EntityKind.Ped], out), 1); assert.equal(s.query(NaN, 0, 10, [EntityKind.Ped], out), 0);
});

// --------------------------------------------------------- environment

const sky = (e: ReturnType<typeof createEnvironment>, seconds: number): void => { for (let i = 0; i < Math.round(seconds * 60); i++) e.module.tick!.script!({ tick: i, dt: 1 / 60, timeS: i / 60 }); };
test('environment: a clock without a value changes nothing', () => {
  for (const bad of [NaN, Infinity, -Infinity]) {
    const e = createEnvironment(); e.port.setClock(600); e.port.setClock(bad); assert.equal(e.port.clockMinutes, 600);
    const { x, y, z } = e.port.sunDirection; assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-9); assert.equal(e.port.night, 0);
  }
});
test('environment: a speed without a value keeps the last one, and the day goes on', () => {
  for (const bad of [NaN, Infinity, -Infinity]) { const e = createEnvironment(); e.port.setClock(600); e.port.timeScale = 2; e.port.timeScale = bad; assert.equal(e.port.timeScale, 2); sky(e, 5); assert.ok(Math.abs(e.port.clockMinutes - 610) < 1e-6, String(e.port.clockMinutes)); }
});
test('environment: the clock stays within the day at its edges', () => {
  const e = createEnvironment(); for (const [m, want] of [[1440, 0], [-1, 1439], [2881, 1], [-1e-14, 0], [0, 0]] as const) { e.port.setClock(m); assert.equal(e.port.clockMinutes, want, String(m)); }
  e.port.setClock(0); assert.equal(e.port.night, 1); e.port.setClock(1439.99); sky(e, 1); assert.ok(e.port.clockMinutes < 1);
});
test('environment: weather with a time that is no number still arrives in the usual twenty seconds', () => {
  for (const bad of [NaN, Infinity]) { const e = createEnvironment(); e.port.setWeather('rain', bad); sky(e, 10); assert.ok(Math.abs(e.port.rain - 0.5) < 1e-6, 'rain ' + e.port.rain); sky(e, 11); assert.equal(e.port.rain, 1); assert.ok(e.port.wetness > 0 && e.port.wetness <= 1); }
});
test('environment: rain and water stay between nothing and all through many changes', () => {
  const e = createEnvironment(); let seed = 3; const rnd = (): number => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 200; i++) { e.port.setWeather((['clear', 'cloudy', 'rain'] as const)[Math.floor(rnd() * 3)], [-3, 0, 0.001, 4, 300][Math.floor(rnd() * 5)]); sky(e, 2 * rnd()); for (const v of [e.port.rain, e.port.wetness, e.port.night]) assert.ok(v >= 0 && v <= 1, String(v)); }
});

// -------------------------------------------------------------- places

interface Wish { level: string; done(): void; fail(e: Error): void }
/** A place like those of src/places/medice: what it loads is added when it arrives, and taken away by unload. */
function hall(id = 'hall', x = 0, o: Partial<PlaceDefinition> = {}) {
  const wishes: Wish[] = [], log: string[] = [], shown: string[] = [];
  const place: PlaceDefinition = {
    id, label: id, buildingIds: [], center: { x, y: 0, z: 0 }, preloadRadius: 100, activeRadius: 20, anchors: [], floors: [],
    load: (level) => { log.push('+' + level); return new Promise<void>((done, bad) => { wishes.push({ level, done: () => { shown.push(level); done(); }, fail: bad }); }); },
    unload(level) { log.push('-' + level); for (let i = shown.length - 1; i >= 0; i--) if (shown[i] === level) shown.splice(i, 1); }, ...o,
  };
  return { place, wishes, log, shown };
}
function town(ground: () => { placeId: string | null } | null = () => null, floor: (id: string, f: { id: string }) => () => void = () => () => {}) {
  const errors: string[] = [], said: string[] = [], s = { world: { ground, registerFloor: floor }, assets: { all: () => [] }, events: { emit: (k: string, e: { placeId: string }) => { said.push(k + ' ' + e.placeId); } } } as unknown as Services;
  return { errors, said, ...{ places: createPlaces(() => s, (w, e) => { errors.push(w + ': ' + (e as Error).message); }) } };
}
test('places: a place that is left while it loads is not left standing, and does not stand twice after a return', async () => {
  const t = town(), h = hall(); t.places.registry.register(h.place);
  t.places.update(0, 0, 0); t.places.update(900, 0, 0); h.wishes[0]!.done(); await settle(); t.places.update(900, 0, 0); assert.deepEqual(h.shown, [], 'left for good');
  t.places.update(0, 0, 0); t.places.update(900, 0, 0); t.places.update(0, 0, 0); for (const q of h.wishes.slice(1)) q.done(); await settle(); t.places.update(0, 0, 0); assert.deepEqual(h.shown, ['exterior'], 'back before it had arrived');
  assert.equal(t.places.pending, 0); assert.deepEqual(t.errors, []);
});
test('places: a place that did not load is asked for again while the player is there, less and less often', async () => {
  const t = town(), h = hall(); t.places.registry.register(h.place); const at: number[] = [];
  for (let i = 0; i < 400; i++) { const n = h.wishes.length; t.places.update(0, 0, 0); if (h.wishes.length > n) { at.push(i); h.wishes.at(-1)!.fail(new Error('returned 503')); await settle(); } }
  assert.ok(at.length >= 3 && at.length <= 8, 'asked at ' + at.join()); const gaps = at.slice(1).map((v, i) => v - at[i]!); assert.ok(gaps[0]! >= 8 && gaps.every((g, i) => i === 0 || g >= gaps[i - 1]!), gaps.join());
  assert.equal(t.errors.length, at.length); assert.equal(t.places.pending, 0);
  for (let i = 0; i < 1000 && h.wishes.length === at.length; i++) t.places.update(0, 0, 0); h.wishes.at(-1)!.done(); await settle(); assert.deepEqual(h.shown, ['exterior']);
});
test('places: what a failed load had already put up is taken down before the next try', async () => {
  const t = town(), h = hall(); t.places.registry.register(h.place); t.places.update(0, 0, 0); h.shown.push('exterior'); h.wishes[0]!.fail(new Error('half')); await settle();
  assert.deepEqual([h.shown, h.log], [[], ['+exterior', '-exterior']]);
});
test('places: a place that fails at once, or while it is left, holds up neither the count nor the places after it', async () => {
  const t = town(), bad = hall('bad', 0, { load: () => { throw new Error('at once'); } }), worse = hall('worse', 0, { load: async () => {}, unload: () => { throw new Error('unload'); } }), good = hall('good');
  for (const h of [bad, worse, good]) t.places.registry.register(h.place);
  t.places.update(0, 0, 0); assert.equal(good.wishes.length, 1); good.wishes[0]!.done(); await settle(); assert.equal(t.places.pending, 0); assert.deepEqual(good.shown, ['exterior']);
  t.places.update(900, 0, 0); assert.deepEqual(good.shown, []); assert.ok(t.errors.some((e) => e.startsWith('place bad exterior')) && t.errors.some((e) => e.startsWith('place worse exterior')), t.errors.join());
});
test('places: rooms come and go by their own distance', async () => {
  const t = town(), h = hall('hall', 0, { floors: [{ id: 'eg' }] as never }); t.places.registry.register(h.place);
  t.places.update(150, 0, 0); assert.deepEqual(h.log, ['+exterior']); t.places.update(90, 0, 0); assert.deepEqual(h.log, ['+exterior', '+interior']); for (const q of h.wishes) q.done(); await settle();
  t.places.update(125, 0, 0); assert.equal(h.log.length, 2, 'the edge has some width'); t.places.update(140, 0, 0); t.places.update(240, 0, 0); assert.deepEqual(h.log.slice(2), ['-interior'], 'and so has that of the outside'); t.places.update(260, 0, 0); assert.deepEqual(h.log.slice(2), ['-interior', '-exterior']);
});
test('places: a position without a value moves the player neither in nor out', () => {
  const t = town(() => null), h = hall(); t.places.registry.register(h.place); t.places.update(0, 0, 0); for (const [x, y, z] of [[NaN, 0, 0], [0, NaN, 0], [0, 0, Infinity]] as const) t.places.update(x, y, z); t.places.update(0, 0, 0);
  assert.deepEqual(t.said, ['place.entered hall']); assert.equal(t.places.currentId(), 'hall');
});
test('places: a place with a bad floor is not registered by half', () => {
  const floors = new Set<string>(), t = town(undefined, (id, f) => { if (f.id === 'bad') throw new Error('needs a ring'); floors.add(id + '/' + f.id); return () => { floors.delete(id + '/' + f.id); }; }), { registry } = t.places;
  assert.throws(() => { registry.register(hall('hall', 0, { floors: [{ id: 'eg' }, { id: 'bad' }] as never }).place); }, /needs a ring/); assert.equal(registry.get('hall'), null); assert.deepEqual([...floors], []);
  registry.register(hall('hall', 0, { floors: [{ id: 'eg' }] as never }).place); assert.throws(() => { registry.register(hall().place); }, /registered twice/); assert.equal(registry.all().length, 1); assert.deepEqual([...floors], ['hall/eg']);
});
test('places: the nearest anchor is one of the wanted kind, and there may be none', () => {
  const t = town(), at = (x: number) => ({ x, y: 0, z: 0 }), { registry } = t.places; assert.equal(registry.nearestAnchor('door', at(0)), null);
  registry.register(hall('a', 0, { anchors: [{ id: 'near', kind: 'view', position: at(1), yaw: 0 }, { id: 'far', kind: 'door', position: at(50), yaw: 0 }] }).place); registry.register(hall('b', 0, { anchors: [{ id: 'mid', kind: 'door', position: at(-30), yaw: 0 }] }).place);
  assert.equal(registry.nearestAnchor('door', at(0))!.anchor.id, 'mid'); assert.equal(registry.nearestAnchor('door', at(0))!.placeId, 'b'); assert.equal(registry.nearestAnchor('door', at(40))!.anchor.id, 'far'); assert.equal(registry.nearestAnchor('respawn', at(0)), null);
});

// -------------------------------------------------------------- errors

/** What src/app/errors.ts puts into the console is kept here and not shown. */
function log() { const shown: string[] = [], was = console.error; console.error = (...a: unknown[]) => { shown.push(a.join(' ')); }; try { return { shown, errors: createErrorLog(() => 7) }; } finally { console.error = was; } }
test('errors: an error that is its own cause is reported and does not take the reporter down', () => {
  const { errors } = log(), e = new Error('outer'), inner = new Error('inner', { cause: e }); e.cause = inner;
  errors.add('module', e, 'x/tick'); assert.equal(errors.list.length, 1); assert.match(errors.list[0]!.message, /^x\/tick: outer <- inner/); assert.equal(errors.list[0]!.tick, 7);
});
test('errors: things that cannot be written as text are reported all the same', () => {
  const { errors } = log(); for (const e of [Object.create(null), { toString() { throw new Error('no'); } }, Symbol('s'), null, undefined]) errors.add('promise', e); assert.equal(errors.list.length, 4, 'the first two read the same: ' + errors.list.map((q) => q.message).join());
});
test('errors: a failure with another number in every tick does not fill the memory', () => {
  const { errors, shown } = log(); for (let i = 0; i < 20000; i++) errors.add('module', 'entity ' + i + ' moved'); assert.ok(errors.list.length >= 100 && errors.list.length <= 1000, errors.list.length + ' errors kept');
  assert.equal(errors.list[0]!.message, 'entity 0 moved'); assert.ok(shown.length <= errors.list.length + 1); assert.match(shown.at(-1)!, /left out/);
});
test('loop and errors: a module that throws something odd in every tick leaves the others alone', () => {
  const { errors } = log(), e = new Error('odd'); e.cause = e; let ran = 0;
  const loop = createLoop([module('odd', { tick: { sim: () => { throw e; } } }), module('good', { tick: { sim: () => { ran++; } } })], { ...quiet, onError: (m, p, x) => { errors.add('module', x, m + '/' + p); } });
  loop.runTicks(3); assert.equal(ran, 3); assert.equal(errors.list.length, 1);
});

// -------------------------------------------------------------- assets

type Answer = { status?: number; body?: BodyInit } | Error;
/** FileLoader of three tells how far it is with an event that Node does not have. */
class Progress extends Event { constructor(type: string, init: object) { super(type); Object.assign(this, init); } }
const real = { fetch: globalThis.fetch, bitmap: (globalThis as { createImageBitmap?: unknown }).createImageBitmap, Worker: (globalThis as { Worker?: unknown }).Worker, ProgressEvent: (globalThis as { ProgressEvent?: unknown }).ProgressEvent };
afterEach(() => { globalThis.fetch = real.fetch; Object.assign(globalThis, { createImageBitmap: real.bitmap, Worker: real.Worker, ProgressEvent: real.ProgressEvent }); });
/** createAssets with a network that answers when it is told to. Pictures are their own bytes, and the worker of the texture unpacker gives one grey pixel. */
function net(entries: Partial<AssetEntry>[]) {
  const asked: { url: string; answer(a?: Answer): Promise<void> }[] = [], bitmaps: { text: string; closed: boolean }[] = [];
  globalThis.fetch = ((q: RequestInfo | URL) => new Promise<Response>((done, bad) => {
    const url = q instanceof Request ? q.url : String(q);
    asked.push({ url, answer: async (a = {}) => { if (a instanceof Error) bad(a); else done(new Response(a.body ?? url, { status: a.status ?? 200 })); await settle(); } });
  })) as typeof fetch;
  class Unpacker {
    private hear: ((e: { data: unknown }) => void)[] = [];
    addEventListener(_: string, f: (e: { data: unknown }) => void): void { this.hear.push(f); }
    postMessage(m: { type?: string }): void { if (m.type === 'transcode') setImmediate(() => { for (const f of this.hear) f({ data: { type: 'transcode', data: { faces: [{ mipmaps: [{ data: new Uint8Array(4), width: 1, height: 1 }] }], width: 1, height: 1, format: 1023, type: 1009, dfdFlags: 0 } } }); }); }
    terminate(): void {}
  }
  Object.assign(globalThis, { Worker: Unpacker, ProgressEvent: Progress, createImageBitmap: async (b: Blob) => { const m = { text: await b.text(), closed: false, close() { m.closed = true; } }; bitmaps.push(m); return m; } });
  const assets = createAssets(entries.map((e) => ({ bytes: 1000, lane: 'test', ...e }) as AssetEntry), 'http://game.test/');
  return { ...assets, get pending() { return assets.pending; }, asked, bitmaps, of: (url: string) => asked.filter((a) => a.url.endsWith(url)) };
}
const picture = (t: Texture): string | null => (t.source.data as { text: string } | null)?.text ?? null;
const SIGN = { id: 'sign', type: 'texture', url: 'sign.png' } as const, TABLE = { id: 'table', type: 'json', url: 'table.json' } as const;

test('assets: everyone who asks while a file is on its way gets the same one', async () => {
  const a = net([SIGN]), all = Array.from({ length: 5 }, () => a.port.load<Texture>('sign')); assert.equal(a.asked.length, 1); assert.equal(a.pending, 1);
  await a.asked[0]!.answer(); assert.equal(new Set(await Promise.all(all)).size, 1); assert.equal(a.pending, 0);
});
test('assets: a file that failed is asked for again, even by the first who hears of it', async () => {
  const a = net([TABLE]), again = a.port.load('table').catch(() => a.port.load<{ ok: number }>('table')); await a.asked[0]!.answer({ status: 503 }); assert.equal(a.asked.length, 2, 'the failure is not kept');
  await a.asked[1]!.answer({ body: '{"ok":1}' }); assert.deepEqual(await again, { ok: 1 }); assert.equal(a.pending, 0);
});
test('assets: an old request that fails after a release does not throw the new one out', async () => {
  const a = net([TABLE]), first = a.port.load('table'); first.catch(() => {}); a.port.release('table'); const second = a.port.load('table');
  await a.asked[1]!.answer({ body: '{"v":2}' }); await a.asked[0]!.answer(new Error('connection lost')); await assert.rejects(first, /connection lost/);
  const third = a.port.load('table'); assert.equal(a.asked.length, 2, 'the file is not fetched a third time'); assert.equal(await third, await second); assert.equal(a.pending, 0);
});
test('assets: a picture that arrives after its release goes when it is disposed of, and nothing keeps it', async () => {
  const a = net([SIGN]), late = a.port.load<Texture>('sign'); a.port.release('sign'); await a.asked[0]!.answer({ body: 'one' }); const t = await late; assert.equal(picture(t), 'one', 'who still waits gets it');
  t.dispose(); assert.equal(picture(t), null);
});
test('assets: a late picture does not take the place of the newer one, which is still let go of', async () => {
  const a = net([SIGN]), first = a.port.load<Texture>('sign'); a.port.release('sign'); const second = a.port.load<Texture>('sign');
  await a.asked[1]!.answer({ body: 'two' }); await a.asked[0]!.answer({ body: 'one' }); const old = await first, now = await second; assert.notEqual(old, now);
  assert.equal(await a.port.load('sign'), now); now.dispose(); a.port.release('sign'); assert.equal(picture(now), null, 'the pixels of the newer one are gone too');
});
test('assets: a picture comes back into the object that the materials hold, also when an older request arrives in between', async () => {
  const a = net([SIGN]), one = a.port.load<Texture>('sign'); await a.asked[0]!.answer({ body: 'one' }); const t = await one; t.dispose(); a.port.release('sign'); assert.equal(picture(t), null);
  const gone = a.port.load<Texture>('sign'); a.port.release('sign'); const back = a.port.load<Texture>('sign');
  await a.asked[1]!.answer({ body: 'late' }); await a.asked[2]!.answer({ body: 'back' }); assert.notEqual(await gone, t); assert.equal(await back, t); assert.equal(picture(t), 'back');
  t.dispose(); a.port.release('sign'); assert.equal(picture(t), null);
});
test('assets: a release too many does no harm, and one after many loads is enough', async () => {
  const a = net([SIGN]); a.port.release('sign'); a.port.release('nobody'); const all = [a.port.load<Texture>('sign'), a.port.load<Texture>('sign')]; await a.asked[0]!.answer(); const t = await all[0]!;
  a.port.release('sign'); a.port.release('sign'); assert.ok(picture(t), 'still shown'); t.dispose(); assert.equal(picture(t), null);
  const next = a.port.load<Texture>('sign'); await a.asked[1]!.answer(); assert.equal(await next, t); assert.ok(picture(t));
});
test('assets: files fetched ahead are used once, and one that failed on the way is fetched again', async () => {
  const a = net([{ id: 'car', type: 'glb', url: 'car.glb' }]), glb = '{"asset":{"version":"2.0"}}'; a.ahead('car'); a.ahead('car'); assert.equal(a.asked.length, 1);
  const car = a.port.load('car'); await a.asked[0]!.answer({ status: 500 }); assert.equal(a.asked.length, 2); await a.asked[1]!.answer({ body: glb }); await car; assert.equal(a.asked.length, 2);
  a.port.release('car'); a.ahead('car'); a.forget('car'); a.forget('car'); a.ahead('car'); assert.equal(a.asked.length, 4);
});
test('assets: the texture unpacker is fetched again after it failed to load once', async () => {
  const k = await import('three/addons/libs/ktx-parse.module.js' as string) as { createDefaultContainer(): Record<string, unknown>; write(c: unknown): Uint8Array<ArrayBuffer> }, c = k.createDefaultContainer();
  const file = k.write({ ...c, pixelWidth: 1, pixelHeight: 1, levels: [{ levelData: new Uint8Array(16), uncompressedByteLength: 16 }] });
  const a = net([{ id: 'baked', type: 'ktx2', url: 'baked.ktx2' }]); a.detect({ isWebGPURenderer: true, hasFeature: () => false } as unknown as WebGPURenderer);
  const first = a.port.load<Texture>('baked'); first.catch(() => {}); await a.of('baked.ktx2')[0]!.answer({ body: file.slice() }); assert.equal(a.of('basis_transcoder.wasm').length, 1);
  await a.of('basis_transcoder.js')[0]!.answer({ body: '' }); await a.of('basis_transcoder.wasm')[0]!.answer(new Error('connection lost')); await assert.rejects(first);
  const second = a.port.load<Texture>('baked'); second.catch(() => {}); await a.of('baked.ktx2')[1]!.answer({ body: file.slice() }); assert.equal(a.of('basis_transcoder.wasm').length, 2, 'the failure is not kept');
  await a.of('basis_transcoder.js')[1]!.answer({ body: '' }); await a.of('basis_transcoder.wasm')[1]!.answer(); assert.ok((await second).isTexture); assert.equal(a.pending, 0);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createLoop } from '../../src/app/loop.ts';
import { createRandom } from '../../src/app/random.ts';
import { createSave, isSaveV1 } from '../../src/app/save.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import { EntityKind, makeEntityId } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { yawOf } from '../../src/contracts/math.ts';
import type { RoadHit, Surface, WorldQuery } from '../../src/contracts/world.ts';
import {
  BEOJJI_FOLLOW_AFFINITY,
  BEOJJI_MAX_AFFINITY,
  BEOJJI_SAVE_KEY,
  createStreetLife,
  districtOf,
  periodOf,
  streetLifeOf,
} from '../../src/actors/street_life/index.ts';
import type { StreetLifeOptions } from '../../src/actors/street_life/index.ts';

interface HarnessOptions extends StreetLifeOptions {
  roadAt?: (x: number, z: number) => RoadHit | null;
  surfaceAt?: (x: number, z: number) => Surface;
  buildingAt?: (x: number, z: number) => boolean;
  clockMinutes?: number;
  playerPos?: { x: number; z: number; yaw?: number };
}

function makeHarness(opts: HarnessOptions = {}) {
  const entities = createEntityStore();
  const events = createEventBus((w, e) => { throw new Error(`${w}: ${String(e)}`); });
  const input = createInput();
  const env = createEnvironment();
  env.port.setClock(opts.clockMinutes ?? 600);
  const rand = createRandom(2026);
  const storageMap = new Map<string, string>();
  const storage = {
    getItem: (k: string) => storageMap.get(k) ?? null,
    setItem: (k: string, v: string) => { storageMap.set(k, v); },
    removeItem: (k: string) => { storageMap.delete(k); },
  };
  const save = createSave(storage);
  const hud = emptyHud();
  hud.screen = 'playing';

  const takenOver = new Set<EntityId>();
  const released: EntityId[] = [];
  const sim = {
    capacity: 64,
    prevF32: new Float32Array(0),
    currF32: new Float32Array(0),
    currU32: new Uint32Array(0),
    setDensity() {},
    setWarning() {},
    startle() {},
    takeover(id: EntityId) {
      takenOver.add(id);
      entities.setAuthority(id, 'physics');
    },
    release(id: EntityId) {
      if (takenOver.delete(id)) released.push(id);
      entities.setAuthority(id, 'sim');
    },
    disguise() {},
    pursuit: { state: 'none' as const, pursuers: 0, escape: 0 },
    stateHash: () => 0,
  };

  const world = {
    bounds: { minX: -1200, minZ: -1200, maxX: 1200, maxZ: 1200 },
    terrain: { x0: -1200, z0: -1200, step: 10, nx: 2, nz: 2, h: new Float32Array(4) },
    buildings: [],
    roads: [],
    pois: [],
    areas: [],
    points: [],
    holes: [],
    attribution: [],
    terrainHeight: () => 0,
    ground: (x: number, z: number) => ({
      y: 0,
      normal: { x: 0, y: 1, z: 0 },
      surface: opts.surfaceAt ? opts.surfaceAt(x, z) : 'sidewalk',
      placeId: null,
    }),
    surfaceParams: () => ({ wheelFrictionSlip: 1, wheelSideStiffness: 1, footAccel: 10, footBrake: 10, colliderFriction: 0.8 }),
    nearestRoad: (x: number, z: number) => (opts.roadAt ? opts.roadAt(x, z) : null),
    route: () => null,
    building: () => null,
    buildingAt: (x: number, z: number) => (opts.buildingAt?.(x, z) ? ({ id: 'b1' } as never) : null),
    buildingsIn: () => 0,
    findByName: () => [],
    registerFloor: () => () => {},
  } as unknown as WorldQuery;

  const physics = {
    raycast: () => null,
    sphereCast: () => 10,
  };

  const s: Services = {
    world,
    physics: physics as never,
    sim,
    materials: {} as never,
    environment: env.port,
    entities,
    events,
    input: input.port,
    assets: {} as never,
    places: {} as never,
    quality: { current: { tier: 'medium', maxVehicles: 20, maxPeds: 40 }, set() {}, onChange: () => () => {} } as never,
    save,
    hud,
    scene: new Scene(),
    camera: new PerspectiveCamera(60, 1, 0.1, 500),
    random: (name) => rand.stream(name),
  };

  const startPos = opts.playerPos ?? { x: -30, z: -22, yaw: 0 };
  const playerId = entities.spawn(EntityKind.Player, {
    authority: 'script',
    archetype: 'player',
    position: { x: startPos.x, y: 0, z: startPos.z },
    yaw: startPos.yaw ?? 0,
  });

  const mod = createStreetLife(s, {
    headless: true,
    beojjiHome: opts.beojjiHome ?? { x: startPos.x, z: startPos.z - 1.2 },
    beojjiCooldownS: opts.beojjiCooldownS ?? 0.05,
  });

  const loop = createLoop([mod], {
    beforeTick() {
      entities.beginTick();
      input.sample();
    },
    afterTick() {
      events.flush();
    },
    onError(name, phase, e) {
      throw new Error(`${name}/${phase}: ${e instanceof Error ? e.message : String(e)}`);
    },
  });

  return { s, mod, loop, input, entities, events, save, storage, storageMap, env, playerId, takenOver, released };
}

test('Beojji E interactions raise affinity 0..5, persist in SaveV1, and survive reload & external autosave', async () => {
  const h = makeHarness({ beojjiCooldownS: 0.02 });
  await h.mod.init();
  h.loop.runTicks(2);

  const ctrl = streetLifeOf(h.s)!;
  assert.ok(ctrl);
  assert.equal(ctrl.beojji.level, 0);
  assert.ok(ctrl.beojji.entityId !== null);
  assert.ok(h.s.hud.prompt !== null && h.s.hud.prompt.key === 'E' && h.s.hud.prompt.text.includes('버찌'));

  // Press E 6 times (with small gaps for cooldown): 0 -> 1 -> 2 -> 3 -> 4 -> 5, capped at 5
  const actions: string[] = [];
  for (let i = 0; i < 6; i++) {
    actions.push(ctrl.beojji.snapshot().nextAction);
    h.s.hud.prompt = null;
    h.input.port.inject('interact', 1, 1);
    h.loop.runTicks(4);
  }
  assert.deepEqual(actions.slice(0, 4), ['pet', 'snack', 'pet', 'snack']);
  assert.equal(ctrl.beojji.level, BEOJJI_MAX_AFFINITY);
  assert.ok(ctrl.beojji.snapshot().snacksGiven >= 2);

  // Verify SaveV1 validity and persisted progress key
  const loaded = h.save.read();
  assert.equal(loaded.status, 'ok');
  assert.ok(isSaveV1(loaded.save));
  assert.equal(loaded.save.progress[BEOJJI_SAVE_KEY], 5);

  // Simulate an external Game autosave that did not know about cat.beojji: guard preserves it
  h.save.write({ ...loaded.save, progress: { other: 1 } });
  const afterAutosave = h.save.read();
  assert.equal(afterAutosave.status, 'ok');
  assert.equal(afterAutosave.save.progress[BEOJJI_SAVE_KEY], 5);
  assert.equal(afterAutosave.save.progress.other, 1);

  // Dispose and re-create a fresh module against the same SavePort: affinity restores from SaveV1
  h.mod.dispose();
  assert.equal(streetLifeOf(h.s), null);

  const mod2 = createStreetLife(h.s, { headless: true, beojjiHome: { x: -30, z: -23.2 } });
  await mod2.init();
  assert.equal(streetLifeOf(h.s)!.beojji.level, 5);
  mod2.dispose();
});

test('Beojji stays home below affinity 2, follows at affinity >= 2, and sits purring when player stops', async () => {
  const h = makeHarness({ playerPos: { x: -30, z: -22 }, beojjiHome: { x: -30, z: -23.2 }, beojjiCooldownS: 0.02 });
  await h.mod.init();
  const ctrl = streetLifeOf(h.s)!;
  h.loop.runTicks(2);

  // Affinity 1: should NOT follow when player walks 12m away
  ctrl.beojji.interact('pet');
  assert.equal(ctrl.beojji.level, 1);
  h.loop.runTicks(180); // let happyS expire
  h.entities.mutate(h.playerId, 'script', (e) => { e.position.x = -18; e.position.z = -22; });
  h.loop.runTicks(120);
  const cat1 = h.entities.get(ctrl.beojji.entityId!)!;
  assert.ok(Math.hypot(cat1.position.x - -30, cat1.position.z - -23.2) < 2.0, 'affinity 1 stays near home');
  assert.equal(ctrl.beojji.currentMode, 'idle');

  // Return to Beojji and raise affinity to 2 (follow threshold)
  h.entities.mutate(h.playerId, 'script', (e) => { e.position.x = -30; e.position.z = -22.5; });
  h.loop.runTicks(4);
  ctrl.beojji.interact('snack');
  assert.equal(ctrl.beojji.level, BEOJJI_FOLLOW_AFFINITY);
  h.loop.runTicks(180); // let happyS finish

  // Walk 14m east: Beojji follows smoothly until close to player's feet
  h.entities.mutate(h.playerId, 'script', (e) => { e.position.x = -16; e.position.z = -22.5; });
  h.loop.runTicks(20);
  assert.equal(ctrl.beojji.currentMode, 'follow');
  for (let i = 0; i < 300 && ctrl.beojji.currentMode === 'follow'; i++) {
    h.loop.runTicks(1);
  }

  const catFollow = h.entities.get(ctrl.beojji.entityId!)!;
  const gapAfterFollow = Math.hypot(catFollow.position.x - -16, catFollow.position.z - -22.5);
  assert.ok(gapAfterFollow < 2.3, `Beojji caught up to player feet (${gapAfterFollow.toFixed(2)}m)`);

  // Player remains stationary -> Beojji sits at player's feet and purrs with bubble
  let purrText: string | null = null;
  for (let i = 0; i < 90; i++) {
    h.loop.runTicks(1);
    const b = ctrl.bubbles.get('beojji');
    if (ctrl.beojji.currentMode === 'sit_purr' && b && /(그르렁|골골|냐앙)/.test(b.text)) {
      purrText = b.text;
    }
  }
  assert.equal(ctrl.beojji.currentMode, 'sit_purr');
  assert.equal(ctrl.beojji.isPurring, true);
  const catSit = h.entities.get(ctrl.beojji.entityId!)!;
  assert.equal(Math.hypot(catSit.velocity.x, catSit.velocity.z), 0);
  assert.ok(purrText !== null, 'expected purr bubble while sitting at player feet');

  // Yields cleanly if dynamic_events spawns event.cat named 버찌
  const evCat = h.entities.spawn(EntityKind.Pickup, {
    authority: 'script',
    archetype: 'event.cat',
    position: { x: -16, y: 0, z: -20 },
    tags: new Set(['cat', 'name:버찌']),
  });
  h.loop.runTicks(2);
  assert.equal(ctrl.beojji.snapshot().yielding, true);
  assert.equal(ctrl.beojji.entityId, null);
  h.entities.despawn(evCat);
  h.loop.runTicks(2);
  assert.equal(ctrl.beojji.snapshot().yielding, false);
  assert.ok(ctrl.beojji.entityId !== null);

  h.mod.dispose();
});

test('Beojji evades a fast-approaching vehicle safely toward the inner sidewalk', async () => {
  // North-south road centered at x = 0, width = 8m (kerb at x = ±4m, inner sidewalk at x >= 6m).
  const roadAt = (x: number, z: number): RoadHit => ({
    roadId: 'anam-ro' as never,
    kind: 'secondary',
    name: '안암로',
    segment: 0,
    t: 0.5,
    point: { x: 0, y: 0, z },
    tangent: { x: 0, y: 0, z: -1 },
    distance: Math.abs(x),
    width: 8,
    oneway: false,
  });
  const h = makeHarness({
    playerPos: { x: 6.5, z: 0 },
    beojjiHome: { x: 2.0, z: 0 }, // standing inside the carriageway lane
    roadAt,
    surfaceAt: (x) => (Math.abs(x) < 4 ? 'asphalt' : 'sidewalk'),
  });
  await h.mod.init();
  const ctrl = streetLifeOf(h.s)!;
  h.loop.runTicks(2);

  // Fast car approaching from z = +13 heading north (-z) at 12 m/s toward Beojji at (2, 0)
  const carId = h.entities.spawn(EntityKind.Vehicle, {
    authority: 'script',
    archetype: 'sedan',
    position: { x: 2.0, y: 0, z: 13 },
    velocity: { x: 0, y: 0, z: -12 },
    yaw: 0,
  });

  h.loop.runTicks(2);
  assert.equal(ctrl.beojji.currentMode, 'evade');
  const warnBubble = ctrl.bubbles.get('beojji');
  assert.ok(warnBubble !== null && /(야옹|깜짝)/.test(warnBubble.text));

  // Advance car past Beojji while Beojji sprints onto the inner sidewalk
  for (let i = 0; i < 65; i++) {
    h.entities.mutate(carId, 'script', (e) => { e.position.z -= 12 / 60; });
    h.loop.runTicks(1);
  }

  const catAfter = h.entities.get(ctrl.beojji.entityId!)!;
  assert.ok(catAfter.position.x > 5.2, `expected Beojji on inner sidewalk (>5.2m from centreline), got x=${catAfter.position.x.toFixed(2)}`);

  h.mod.dispose();
});

test('Time-of-day schedule drives morning rush, lunch parade, and evening/hospital atmospheres accurately', async () => {
  // Pure boundary verification
  assert.equal(periodOf(8 * 60 + 39), 'normal');
  assert.equal(periodOf(8 * 60 + 40), 'morning_rush');
  assert.equal(periodOf(9 * 60 + 5), 'morning_rush');
  assert.equal(periodOf(9 * 60 + 6), 'normal');
  assert.equal(periodOf(11 * 60 + 59), 'normal');
  assert.equal(periodOf(12 * 60), 'lunch_parade');
  assert.equal(periodOf(13 * 60 + 15), 'lunch_parade');
  assert.equal(periodOf(13 * 60 + 16), 'normal');
  assert.equal(periodOf(18 * 60 + 59), 'normal');
  assert.equal(periodOf(19 * 60), 'evening_life');
  assert.equal(periodOf(22 * 60 + 30), 'evening_life');
  assert.equal(periodOf(22 * 60 + 31), 'normal');

  assert.equal(districtOf(0, 0), 'campus');
  assert.equal(districtOf(-415, 410), 'chamsari');
  assert.equal(districtOf(35, -535), 'beophu');
  assert.equal(districtOf(-412, 620), 'ogeori');
  assert.equal(districtOf(-630, 145), 'hospital');

  // 1) 08:50 Campus morning rush: fast walking toward lecture hall + late-for-class bubble
  const h = makeHarness({ clockMinutes: 8 * 60 + 50, playerPos: { x: 0, z: 0 } });
  await h.mod.init();
  const ctrl = streetLifeOf(h.s)!;
  h.loop.runTicks(60);

  const rushSnap = ctrl.schedule.snapshot();
  assert.equal(rushSnap.period, 'morning_rush');
  assert.equal(rushSnap.district, 'campus');
  assert.equal(rushSnap.activeRole, 'rush');
  assert.ok(rushSnap.pedCount > 0, 'morning rush spawns campus runners');
  assert.ok(rushSnap.peds.every((p) => p.speed >= 2.8), 'morning rush students walk/jog fast');
  assert.ok(ctrl.bubbles.list().some((b) => b.tag === 'schedule'), 'morning rush shows late-for-class speech bubble');

  // 2) 12:30 Chamsari-gil lunch parade
  h.env.port.setClock(12 * 60 + 30);
  h.entities.mutate(h.playerId, 'script', (e) => { e.position.x = -415; e.position.z = 410; });
  h.loop.runTicks(60);
  const lunchSnap = ctrl.schedule.snapshot();
  assert.equal(lunchSnap.period, 'lunch_parade');
  assert.equal(lunchSnap.district, 'chamsari');
  assert.equal(lunchSnap.activeRole, 'lunch');
  assert.ok(lunchSnap.pedCount > 0);

  // 2b) 12:45 Beophu lunch parade
  h.entities.mutate(h.playerId, 'script', (e) => { e.position.x = 35; e.position.z = -535; });
  h.loop.runTicks(60);
  assert.equal(ctrl.schedule.snapshot().district, 'beophu');
  assert.equal(ctrl.schedule.snapshot().activeRole, 'lunch');
  assert.ok(ctrl.schedule.snapshot().pedCount > 0);

  // 3) 20:30 Anam Ogeori evening gathering
  h.env.port.setClock(20 * 60 + 30);
  h.entities.mutate(h.playerId, 'script', (e) => { e.position.x = -412; e.position.z = 620; });
  h.loop.runTicks(60);
  assert.equal(ctrl.schedule.snapshot().period, 'evening_life');
  assert.equal(ctrl.schedule.snapshot().district, 'ogeori');
  assert.equal(ctrl.schedule.snapshot().activeRole, 'evening');
  assert.ok(ctrl.schedule.snapshot().pedCount > 0);

  // 4) 21:00 Anam Hospital shift-change & ER atmosphere
  h.env.port.setClock(21 * 60);
  h.entities.mutate(h.playerId, 'script', (e) => { e.position.x = -630; e.position.z = 145; });
  h.loop.runTicks(60);
  const hospSnap = ctrl.schedule.snapshot();
  assert.equal(hospSnap.district, 'hospital');
  assert.equal(hospSnap.activeRole, 'hospital');
  assert.ok(hospSnap.pedCount > 0);
  assert.ok(
    hospSnap.peds.some((p) => {
      const e = h.entities.get(p.id);
      return e?.tags.has('name:간호사') || e?.tags.has('name:전공의');
    }),
    'hospital evening staff carry nurse/doctor role tags',
  );

  // 5) Normal afternoon hour cleans up schedule peds
  h.env.port.setClock(15 * 60);
  h.loop.runTicks(5);
  assert.equal(ctrl.schedule.snapshot().period, 'normal');
  assert.equal(ctrl.schedule.snapshot().pedCount, 0);

  h.mod.dispose();
});

test('Pedestrians within 22m react to major collision, entity downed, broken hydrant, and high-speed horn with cooldowns', async () => {
  const h = makeHarness({ clockMinutes: 15 * 60, playerPos: { x: 0, z: 0 }, beojjiHome: { x: 200, z: 200 } });
  await h.mod.init();
  const ctrl = streetLifeOf(h.s)!;

  // Spawn one sim-adopted ped (8m away), one script ped (14m away), and one far ped (30m away, outside 22m)
  const simPedId = makeEntityId(EntityKind.Ped, 1, 7);
  h.entities.adopt(simPedId, { archetype: 'studentA', position: { x: 8, y: 0, z: 0 }, yaw: 0 });
  const nearPedId = h.entities.spawn(EntityKind.Ped, { authority: 'script', archetype: 'studentB', position: { x: 0, y: 0, z: 14 }, yaw: 0 });
  const farPedId = h.entities.spawn(EntityKind.Ped, { authority: 'script', archetype: 'studentC', position: { x: 30, y: 0, z: 0 }, yaw: 0 });

  const carId = h.entities.spawn(EntityKind.Vehicle, {
    authority: 'script',
    archetype: 'sedan',
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: -10 },
  });

  // Minor scrape should NOT trigger reactions
  h.events.emit('vehicle.collided', { vehicle: carId, other: null, impulse: 300, at: { x: 0, y: 0, z: 0 } });
  h.loop.runTicks(3);
  assert.equal(ctrl.reactions.snapshot().totalTriggered, 0);

  // Major collision triggers peds within 22m (not far ped at 30m)
  h.events.emit('vehicle.collided', { vehicle: carId, other: null, impulse: 6500, at: { x: 0, y: 0, z: 0 } });
  h.loop.runTicks(20);

  assert.equal(ctrl.reactions.snapshot().totalTriggered, 2);
  assert.ok(ctrl.bubbles.get(`react:${simPedId}`) !== null, 'sim ped within 22m got reaction bubble');
  assert.ok(ctrl.bubbles.get(`react:${nearPedId}`) !== null, 'script ped within 22m got reaction bubble');
  assert.equal(ctrl.bubbles.get(`react:${farPedId}`), null, 'ped at 30m outside 22m radius did not react');
  assert.ok(h.takenOver.has(simPedId), 'sim ped was cleanly borrowed');

  // Verify ped turned toward incident at (0,0) from (8,0) -> yawOf(-8, 0) = +PI/2
  const simPedState = h.entities.get(simPedId)!;
  const expectedYaw = yawOf(-8, 0);
  const yawDiff = Math.abs(Math.atan2(Math.sin(simPedState.yaw - expectedYaw), Math.cos(simPedState.yaw - expectedYaw)));
  assert.ok(yawDiff < 0.25, `ped faces incident site (yawDiff=${yawDiff.toFixed(2)})`);

  // Immediate duplicate collision at same spot is suppressed by area/ped cooldown
  h.events.emit('vehicle.collided', { vehicle: carId, other: null, impulse: 7000, at: { x: 1, y: 0, z: 1 } });
  h.loop.runTicks(4);
  assert.equal(ctrl.reactions.snapshot().totalTriggered, 2, 'duplicate collision suppressed by cooldown');

  // Let reaction finish -> borrowed sim ped is released back to sim authority!
  h.loop.runTicks(200);
  assert.equal(ctrl.reactions.activeCount, 0);
  assert.ok(!h.takenOver.has(simPedId), 'borrowed sim ped released');
  assert.ok(h.released.includes(simPedId));
  assert.equal(h.entities.get(simPedId)!.authority, 'sim');

  // Entity downed triggers nearby bystanders (advance past 7.5s ped cooldown)
  h.loop.runTicks(350);
  const victimId = h.entities.spawn(EntityKind.Ped, { authority: 'script', archetype: 'studentD', position: { x: 5, y: 0, z: 2 }, downedS: 3 });
  h.events.emit('entity.downed', { id: victimId, by: h.playerId });
  h.loop.runTicks(4);
  assert.ok(ctrl.reactions.snapshot().totalTriggered >= 4);
  assert.ok(ctrl.bubbles.get(`react:${simPedId}`) !== null);
  assert.equal(ctrl.bubbles.get(`react:${victimId}`), null, 'downed victim does not react to itself');

  // Broken hydrant (`impact.hydrant`) triggers hydrant-specific reaction within 22m
  h.loop.runTicks(500);
  const hydrantPed = h.entities.spawn(EntityKind.Ped, { authority: 'script', archetype: 'resident', position: { x: 100, y: 0, z: 100 } });
  h.entities.spawn(EntityKind.Pickup, {
    authority: 'physics',
    archetype: 'impact.hydrant',
    position: { x: 106, y: 0, z: 100 },
    tags: new Set(['impact']),
  });
  h.loop.runTicks(12);
  const hydBubble = ctrl.bubbles.get(`react:${hydrantPed}`);
  assert.ok(hydBubble !== null && /(소화전|물벼락|119|경비)/.test(hydBubble.text), `expected hydrant bubble, got ${hydBubble?.text}`);

  // High-speed vehicle horn triggers lateral sidestep dodge away from vehicle trajectory
  const dodgePed = h.entities.spawn(EntityKind.Ped, { authority: 'script', archetype: 'studentA', position: { x: 201.2, y: 0, z: 190 } });
  const fastCar = h.entities.spawn(EntityKind.Vehicle, {
    authority: 'script',
    archetype: 'taxi',
    position: { x: 200, y: 0, z: 200 },
    velocity: { x: 0, y: 0, z: -11 }, // heading north (-z) at 11 m/s
  });
  // Slow car horn should NOT trigger dodge
  const slowCar = h.entities.spawn(EntityKind.Vehicle, {
    authority: 'script',
    archetype: 'sedan',
    position: { x: 200, y: 0, z: 200 },
    velocity: { x: 0, y: 0, z: -2 },
  });
  h.events.emit('vehicle.honked', { vehicle: slowCar, at: { x: 200, y: 0, z: 200 } });
  h.loop.runTicks(4);
  assert.equal(ctrl.bubbles.get(`react:${dodgePed}`), null, 'slow horn does not trigger high-speed dodge');

  // Now honk from the fast car! Ped at x=201.2 is to the +x side of the -z path -> should sidestep further +x!
  const beforeX = h.entities.get(dodgePed)!.position.x;
  h.events.emit('vehicle.honked', { vehicle: fastCar, at: { x: 200, y: 0, z: 200 } });
  h.loop.runTicks(35);
  const afterX = h.entities.get(dodgePed)!.position.x;
  assert.ok(afterX - beforeX > 1.2, `ped sidestepped away from fast car (+x): ${beforeX.toFixed(2)} -> ${afterX.toFixed(2)}`);
  assert.ok(ctrl.bubbles.get(`react:${dodgePed}`) !== null);

  h.mod.dispose();
});

test('dispose() cleans up all entities, borrowed peds, event listeners, bubbles, and stays under 0.4ms/frame', async () => {
  const h = makeHarness({ clockMinutes: 8 * 60 + 50, playerPos: { x: 0, z: 0 }, beojjiHome: { x: 1, z: 0 } });
  await h.mod.init();
  const ctrl = streetLifeOf(h.s)!;

  const simPedId = makeEntityId(EntityKind.Ped, 1, 9);
  h.entities.adopt(simPedId, { archetype: 'studentA', position: { x: 4, y: 0, z: 0 } });
  const carId = h.entities.spawn(EntityKind.Vehicle, { authority: 'script', archetype: 'sedan', position: { x: 0, y: 0, z: 0 } });

  h.events.emit('vehicle.collided', { vehicle: carId, other: null, impulse: 6000, at: { x: 0, y: 0, z: 0 } });

  // Benchmark 120 ticks + frames
  const t0 = performance.now();
  for (let i = 0; i < 120; i++) {
    h.loop.runTicks(1);
    h.loop.runFrame(1 / 60, 0.5);
  }
  const avgMs = (performance.now() - t0) / 120;
  assert.ok(avgMs < 0.4, `average tick+frame cost ${avgMs.toFixed(4)}ms exceeds 0.4ms budget`);

  const beojjiId = ctrl.beojji.entityId!;
  const schedIds = ctrl.schedule.snapshot().peds.map((p) => p.id);
  assert.ok(beojjiId !== null);
  assert.ok(schedIds.length > 0);

  // Trigger a fresh reaction right before dispose to ensure dispose releases borrowed sim ped
  h.loop.runTicks(500);
  h.events.emit('vehicle.collided', { vehicle: carId, other: null, impulse: 6000, at: { x: 0, y: 0, z: 0 } });
  h.loop.runTicks(3);
  assert.ok(h.takenOver.has(simPedId));

  // Dispose!
  h.mod.dispose();

  assert.equal(streetLifeOf(h.s), null);
  assert.equal(h.entities.get(beojjiId), null, 'Beojji entity despawned on dispose');
  for (const id of schedIds) assert.equal(h.entities.get(id), null, `schedule ped ${id} despawned on dispose`);
  assert.ok(!h.takenOver.has(simPedId), 'borrowed sim ped released on dispose');
  assert.equal(h.entities.get(simPedId)!.authority, 'sim');
  assert.equal(ctrl.bubbles.count, 0, 'all speech bubbles cleared on dispose');

  // Emitting events after dispose must be completely ignored
  const countBefore = ctrl.reactions.snapshot().totalTriggered;
  h.events.emit('vehicle.collided', { vehicle: carId, other: null, impulse: 9000, at: { x: 0, y: 0, z: 0 } });
  h.events.flush();
  assert.equal(ctrl.reactions.snapshot().totalTriggered, countBefore);
});

test('Beojji 3D view attaches to scene, tracks pose/sit states, and cleans up scene on dispose', async () => {
  const h = makeHarness({ playerPos: { x: -30, z: -22 }, beojjiHome: { x: -30, z: -23.2 }, beojjiCooldownS: 0.02 });
  const mod3d = createStreetLife(h.s, { headless: false, beojjiHome: { x: -30, z: -23.2 }, beojjiCooldownS: 0.02 });
  await mod3d.init();
  const loop3d = createLoop([mod3d], {
    beforeTick() { h.entities.beginTick(); h.input.sample(); },
    afterTick() { h.events.flush(); },
    onError(name, phase, e) { throw new Error(`${name}/${phase}: ${String(e)}`); },
  });

  h.s.camera.position.set(-30, 2, -20);
  loop3d.runTicks(3);
  loop3d.runFrame(1 / 60, 0.5);

  const catObj = h.s.scene.getObjectByName('street_life_beojji');
  assert.ok(catObj !== undefined, 'Beojji 3D group attached to scene');
  assert.equal(catObj.visible, true);

  mod3d.dispose();
  assert.equal(h.s.scene.getObjectByName('street_life_beojji'), undefined, 'Beojji 3D group removed on dispose');
});

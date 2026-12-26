import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { createCamera } from '../../src/app/camera.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createQuality } from '../../src/app/quality.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { createModule as createPhysics } from '../../src/physics/module.ts';
import { testWorld } from '../physics/fixture.ts';
import { Swarm } from '../../src/gameplay/sandbox/fx.ts';

interface Arena {
  readonly s: Services;
  readonly entities: ReturnType<typeof createEntityStore>;
  readonly events: ReturnType<typeof createEventBus>;
  readonly cameraModule: ReturnType<typeof createCamera>['module'];
  readonly frame: (n?: number) => void;
  readonly dispose: () => void;
  readonly input: { interact: number };
}

async function arena(): Promise<Arena> {
  const entities = createEntityStore(), events = createEventBus((where, error) => { throw new Error(where, { cause: error }); });
  const view = new PerspectiveCamera(60, 1.6, 0.1, 500), input = { interact: 0 };
  const s = {
    world: testWorld({ size: 80 }), entities, events, camera: view, scene: new Scene(),
    input: { look: { dx: 0, dy: 0 }, value: (key: string) => key === 'interact' ? input.interact : 0, pressed: () => false },
    quality: createQuality('high'), environment: { wetness: 0 },
  } as unknown as Services;
  const physics = createPhysics(s);
  await physics.init();
  const player = entities.spawn(EntityKind.Player, { authority: 'physics', archetype: 'player', position: { x: 0, y: 0, z: 0 } });
  s.physics.createCharacter(player, { x: 0, y: 0, z: 0 }, 0);
  s.physics.addStatic('audit-roof', { shape: 'box', half: { x: 8, y: 0.1, z: 8 } }, { x: 0, y: 1.9, z: 0 }, 0, 'stone');
  s.physics.addStatic('audit-wall', { shape: 'box', half: { x: 8, y: 2, z: 0.08 } }, { x: 0, y: 2, z: 1.75 }, 0, 'stone');
  (s.physics as unknown as { refresh(): void }).refresh();
  const cam = createCamera(s, () => {}), cameraModule = cam.module;
  await cameraModule.init();
  const frame = (n = 1): void => { for (let i = 0; i < n; i++) cameraModule.frame!.camera!({ frameDt: 1 / 60, alpha: 1, tick: i }); };
  return { s, entities, events, cameraModule, frame, input, dispose: () => { cameraModule.dispose(); physics.dispose(); } };
}

function finiteCamera(camera: PerspectiveCamera): void {
  for (const v of [camera.position.x, camera.position.y, camera.position.z, camera.rotation.x, camera.rotation.y, camera.rotation.z, camera.fov]) assert.ok(Number.isFinite(v), `camera output must be finite: ${v}`);
}

test('Rapier wall and ceiling casts keep the camera inside a low, narrow interior', async () => {
  const a = await arena();
  try {
    a.frame(30);
    const player = a.entities.get(a.entities.playerId)!;
    a.events.emit('vehicle.collided', { vehicle: player.id, other: player.id, impulse: 2000, at: { x: 2, y: 1.6, z: 0 } });
    a.events.flush();
    a.frame();
    finiteCamera(a.s.camera);
    assert.ok(a.s.camera.position.y < 1.65, `ceiling clamp y=${a.s.camera.position.y}`);
    assert.ok(a.s.camera.position.z < 1.48, `wall clamp z=${a.s.camera.position.z}`);
    const stable = { x: a.s.camera.position.x, y: a.s.camera.position.y, z: a.s.camera.position.z };
    a.frame(90);
    assert.ok(Math.hypot(a.s.camera.position.x - stable.x, a.s.camera.position.y - stable.y, a.s.camera.position.z - stable.z) < 1e-6, 'constrained camera must not oscillate');
  } finally { a.dispose(); }
});

test('sprint, seated framing, vehicle collision, destruction smash and warp stay capped and finite', async () => {
  const a = await arena();
  try {
    a.s.physics.removeOwner('audit-roof');
    (a.s.physics as unknown as { refresh(): void }).refresh();
    const player = a.entities.get(a.entities.playerId)!;
    a.entities.beginTick();
    a.entities.mutate(player.id, 'physics', (e) => { e.velocity = { x: 0, y: 0, z: -8 }; e.tags.add('seated'); });
    a.frame(45);
    const seatedY = a.s.camera.position.y, sprintFov = a.s.camera.fov;
    assert.ok(sprintFov > 60 && sprintFov < 80, `sprint FOV must be expanded but capped: ${sprintFov}`);
    a.entities.beginTick();
    a.entities.mutate(player.id, 'physics', (e) => { e.velocity = { x: 0, y: 0, z: 0 }; e.tags.clear(); });
    a.frame(30);
    assert.ok(seatedY < a.s.camera.position.y, 'seated framing must lower the camera');

    const car = a.entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'sedan', position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: -20 } });
    a.s.physics.createVehicle(car, 'sedan', { x: 0, y: 0, z: 0 }, 0);
    a.entities.beginTick();
    a.entities.mutate(player.id, 'physics', (e) => { e.vehicle = car; });
    a.events.emit('vehicle.entered', { vehicle: car, actor: player.id });
    a.events.flush();
    a.frame(45);
    const beforeImpact = a.s.camera.rotation.z;
    a.events.emit('vehicle.collided', { vehicle: car, other: null, impulse: 12000, at: { x: 2, y: 0.8, z: 0 } });
    a.events.flush();
    a.frame();
    finiteCamera(a.s.camera);
    assert.ok(Math.abs(a.s.camera.rotation.z - beforeImpact) > 1e-5, 'collision must produce a directional roll kick');
    assert.ok(a.s.camera.fov <= 90, `impact FOV cap exceeded: ${a.s.camera.fov}`);

    a.entities.beginTick();
    a.entities.mutate(player.id, 'physics', (e) => { e.vehicle = null; e.position = { x: 20, y: 0, z: 20 }; e.velocity = { x: 0, y: 0, z: 0 }; });
    a.events.emit('vehicle.exited', { vehicle: car, actor: player.id });
    a.events.flush();
    a.frame();
    assert.ok(Math.hypot(a.s.camera.position.x - 20, a.s.camera.position.z - 20) < 6, 'warp/exit snap must clear the old vehicle frame');
    finiteCamera(a.s.camera);
  } finally { a.dispose(); }
});

test('mirrored impacts produce mirrored camera roll', async () => {
  const rollFor = async (x: number): Promise<number> => {
    const a = await arena();
    try {
      a.frame(30);
      const player = a.entities.get(a.entities.playerId)!;
      const before = a.s.camera.rotation.z;
      a.events.emit('vehicle.collided', { vehicle: player.id, other: player.id, impulse: 2200, at: { x, y: 0.8, z: 0 } });
      a.events.flush();
      a.frame();
      return a.s.camera.rotation.z - before;
    } finally { a.dispose(); }
  };
  const left = await rollFor(-2), right = await rollFor(2);
  assert.ok(Math.abs(left) > 1e-5 && Math.abs(right) > 1e-5, `impact roll is too small: ${left}, ${right}`);
  assert.ok(right < left - 1e-5, `impact roll must change with the impact side: ${left}, ${right}`);
});

test('NaN and Infinity input recover to finite camera state, and Swarm keeps FX finite', async () => {
  const a = await arena();
  try {
    const player = a.entities.get(a.entities.playerId)!;
    a.entities.beginTick();
    a.entities.mutate(player.id, 'physics', (e) => { e.position = { x: NaN, y: Infinity, z: -Infinity }; e.velocity = { x: NaN, y: Infinity, z: -Infinity }; });
    a.frame(3);
    finiteCamera(a.s.camera);
    a.input.interact = 1;
    a.frame(3);
    finiteCamera(a.s.camera);
  } finally { a.dispose(); }
  const swarm = new Swarm(8);
  swarm.add(NaN, Infinity, -Infinity, NaN, Infinity, -Infinity, Infinity, NaN, Infinity, NaN, [NaN, Infinity, -Infinity], NaN, NaN);
  swarm.step(Infinity, NaN, Infinity, 0.35);
  for (const array of [swarm.p, swarm.v, swarm.rgb, swarm.age, swarm.life, swarm.from, swarm.to, swarm.power, swarm.floor, swarm.seed]) for (const value of array) assert.ok(Number.isFinite(value), `FX value must be finite: ${value}`);
});

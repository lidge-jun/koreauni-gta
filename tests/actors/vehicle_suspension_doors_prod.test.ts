/** Production GLBs, the city road surface and the actual Rapier and simulation ports. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three/webgpu';
import { Agents } from '../../src/actors/agents.ts';
import { Beams } from '../../src/actors/beams.ts';
import { Frustum } from '../../src/actors/lod.ts';
import { NEW_FORMAT } from '../../src/actors/registry.ts';
import { seatOf, seatPoint } from '../../src/actors/riders.ts';
import { Traffic, brakeLamp } from '../../src/actors/traffic.ts';
import type { Drive } from '../../src/actors/traffic.ts';
import { CAR_REC } from '../../src/actors/vehicle_material.ts';
import { Joint, readVehicle } from '../../src/actors/vehicle_model.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import { FIXED_DT } from '../../src/contracts/loop.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { createModule } from '../../src/physics/module.ts';
import { createSimBridge } from '../../src/sim/bridge.ts';
import { loadSimWasm } from '../../src/sim/module.ts';
import { cityWorld, straights } from '../physics/city.ts';
import { loadGlb } from './load.ts';

const entities = createEntityStore(), events = createEventBus((_, e) => { throw e; });
const wasm = await loadSimWasm({ module_or_path: readFileSync(new URL('../../src/sim/pkg/anam_sim_bg.wasm', import.meta.url)) });
const sim = createSimBridge(wasm, readFileSync(new URL('../../public/data/nav.bin', import.meta.url)), 42, { entities, events });
const world = cityWorld(), scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.1, 500), environment = createEnvironment().port;
const ports: Partial<Services> = { entities, events, sim, world, scene, camera, environment };
const services = ports as Services;
const physics = createModule(services);
await physics.init();
const agents = new Agents(), traffic = new Traffic(scene), beams = new Beams(services, traffic), frustum = new Frustum();
agents.onEnter = (v) => { if (v.kind === EntityKind.Vehicle) traffic.enter(v); };
agents.onLeave = (v) => traffic.leave(v);
const keys = ['sedan', 'bus', 'taxi', 'scooter', 'kickboard'] as const;
for (const key of keys) {
  const dir = key === 'kickboard' ? 'vehicles-special' : 'vehicles';
  const files = await Promise.all([0, 1, 2].map(i => loadGlb(`actors/${dir}/${key}.lod${i}.glb`)));
  const model = readVehicle(files.map(f => f.scene), NEW_FORMAT, 160, () => { throw new Error('missing LOD'); });
  traffic.add(key, { key, asset: 'vehicle.' + key, format: NEW_FORMAT, borrowed: false }, model);
}
after(() => { agents.clear(); beams.dispose(); traffic.dispose(); physics.dispose(); sim.dispose(); });
const road = straights(world, 100)[0];
let tick = 0;
function stage(key: typeof keys[number], physical = false) {
  const id = entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: key, position: road.a, yaw: road.yaw });
  const controller = physical ? services.physics.createVehicle(id, key, road.a, road.yaw) : null;
  const drive: Drive = { controller, occupied: true, braking: 0, dark: false, wet: 0 };
  agents.update(sim, entities, 1, FIXED_DT);
  const v = agents.get(id)!, c = traffic.stateOf(v)!, m = traffic.kit(key)!.model;
  v.distance = 5;
  camera.position.set(v.x, v.y + 2, v.z + 5); camera.lookAt(v.x, v.y, v.z); camera.updateMatrixWorld(); frustum.set(camera);
  function frame(n = 1, dt = FIXED_DT): void {
    for (let i = 0; i < n; i++) {
      if (controller) {
        entities.beginTick();
        physics.tick!.physics!({ tick: ++tick, dt: FIXED_DT, timeS: tick * FIXED_DT });
        agents.update(sim, entities, 1, FIXED_DT);
      }
      traffic.begin(); traffic.place(v, drive, dt, frustum, 1); traffic.end();
    }
  }
  function release(): void {
    if (controller) services.physics.remove(id);
    entities.despawn(id); agents.update(sim, entities, 1, FIXED_DT);
  }
  const word = (i: number): number => traffic.record.array[c.slot * CAR_REC * 4 + i];
  return { v, c, m, drive, frame, release, word };
}

test('Rapier drives lift, dive, wheel phases, steering and outside roll on a city road', () => {
  const { c, drive, frame, release, word } = stage('sedan', true), car = drive.controller!;
  try {
    frame(30);
    const phase = c.front, spin = (car.wheels[0].spin + car.wheels[1].spin) / 2;
    car.setInput({ throttle: 1, brake: 0, steer: 0, handbrake: false }); frame(105);
    assert.ok(car.speed > 5 && c.dive > 0.015, `speed ${car.speed}, lift ${c.dive}`);
    assert.ok(Math.abs(c.front - phase - ((car.wheels[0].spin + car.wheels[1].spin) / 2 - spin)) < 0.02);
    car.setInput({ throttle: 0.6, brake: 0, steer: -0.5, handbrake: false }); frame(24);
    assert.ok(word(10) > 0.04 && c.sway < -0.008, `steer ${word(10)}, sway ${c.sway}`);
    drive.braking = 1;
    car.setInput({ throttle: 0, brake: 1, steer: 0, handbrake: false }); frame(25);
    assert.ok(c.dive < -0.02 && word(34) > 0.95, `dive ${c.dive}`);
  } finally { release(); }
});

test('a real landing compresses the body once, rebounds and settles over its wheels', () => {
  const { v, drive, frame, release, word } = stage('sedan', true);
  try {
    frame(35); services.physics.impulse(v.id, { x: 0, y: 6500, z: 0 });
    let airborne = false, shock = 0, low = 0, high = 0;
    for (let i = 0; i < 210; i++) {
      frame();
      const feel = drive.controller!.feel;
      if (feel.airS > 0.15) airborne = true;
      if (airborne && !feel.airS) {
        shock = Math.max(shock, feel.shock);
        low = Math.min(low, word(1) - v.y);
        if (low < -0.01) high = Math.max(high, word(1) - v.y);
      }
    }
    assert.ok(airborne && shock > 2 && low < -0.012 && high > 0.001, `shock ${shock}, body ${low}..${high}`);
    assert.ok(Math.abs(word(1) - v.y) < 0.001);
  } finally { release(); }
});

test('bus load transfer follows the real hubs, including their unequal distances from the origin', () => {
  const { v, c, m, frame, word, release } = stage('bus');
  v.pitch = v.roll = v.yaw = 0; v.ahead = v.speed = 8; v.turn = 0.7; v.accel = -7;
  frame(40);
  assert.ok(c.dive < -0.015 && c.sway < -0.01 && word(34) > 0.85);
  const q = new Quaternion(word(4), word(5), word(6), word(7));
  for (let i = 0; i < 4; i++) {
    const hub = i < 2 ? m.hubFront : m.hubRear, p = hub.clone();
    if (i % 2) p.x *= -1;
    p.y += word(12 + i); p.applyQuaternion(q);
    assert.ok(Math.abs(p.y + word(1) - v.y - hub.y) < 0.001, `hub ${i} off by ${p.y - hub.y}`);
  }
  release();
});

test('signed motion rolls both axles backwards, reverses the steering geometry and lights reverse', () => {
  const { v, c, m, frame, word, release } = stage('taxi');
  v.speed = 3; v.ahead = -3; v.turn = 0.32; v.moved = -0.05;
  const front = c.front, rear = c.rear;
  frame(60);
  assert.ok(Math.abs(word(8) - front + 3 / m.wheelRadius) < 1e-5 && Math.abs(word(9) - rear + 3 / m.wheelRadius) < 1e-5);
  assert.ok(word(10) < -0.15 && word(35) > 0.99 && word(34) < 0.01);
  release();
});

for (const key of ['scooter', 'kickboard'] as const) test(key + ' leans with its rider, follows the fork and never doubles a simulated bank', () => {
  const { v, c, m, frame, word, release } = stage(key);
  v.yaw = v.pitch = v.roll = 0; v.speed = v.ahead = 6; v.turn = 0.55; frame(60);
  assert.ok(m.twoWheeler && m.grips && word(10) > 0.05);
  const p = seatPoint(c, seatOf(key).move, new Vector3());
  p.y += 1.25;
  const rider = traffic.toWorld(v, c, p, new Vector3());
  assert.ok(rider.x < v.x - 0.15 && c.sway > 0.15, `bank ${c.sway}`);
  v.roll = 0.34; frame(60);
  assert.ok(Math.abs(c.sway) < 0.02);
  v.roll = 0; v.turn = -0.55; frame(60);
  assert.ok(c.sway < -0.15 && word(10) < -0.05);
  v.turn = v.speed = v.ahead = 0; frame(100);
  assert.ok(Math.abs(c.sway) < 0.002 && Math.abs(c.steer) < 0.002);
  release();
});

test('night beams follow the kickboard handlebar but the scooter lamp is fixed to the fairing', () => {
  environment.setClock(0);
  for (const key of ['kickboard', 'scooter'] as const) {
    const { v, c, drive, frame, word, release } = stage(key);
    v.yaw = v.pitch = v.roll = 0; v.speed = v.ahead = 3; v.turn = 0.9; drive.dark = true;
    for (let i = 0; i < 60; i++) { frame(); beams.begin(); beams.car(v, c, true); beams.end(FIXED_DT); }
    const { light } = beams.lamps()[0];
    assert.ok(light.intensity > 500 && word(32) > 0.99 && word(33) > 0.99);
    const dx = light.target.position.x - light.position.x;
    assert.ok(key === 'kickboard' ? dx < -1 : Math.abs(dx) < 0.01, `${key} beam x ${dx}`);
    drive.dark = false; frame(45);
    assert.ok(word(32) < 0.01 && word(33) < 0.01);
    release();
  }
});

test('hazards take over a flashing turn in phase and stale turns stop on exit', () => {
  const { v, drive, frame, word, release } = stage('sedan');
  v.speed = v.ahead = 6; v.turn = 0.45; frame(10);
  assert.ok(word(36) > 0.9 && word(37) < 0.01);
  drive.hazard = true; frame();
  assert.equal(word(36), word(37));
  frame(25); assert.ok(word(36) < 0.1 && word(37) < 0.1);
  drive.hazard = false; v.turn = -0.5; frame(8);
  assert.ok(word(37) > 0.9 && word(36) < 0.05);
  drive.occupied = false; frame(32);
  assert.ok(word(37) < 0.01 && word(36) < 0.01);
  release();
});

test('a boarding request swings only hinged panels, over time, on both entry and exit', () => {
  for (const key of keys) {
    const { c, drive, frame, word, release } = stage(key);
    drive.occupied = false; frame();
    for (const occupied of [true, false]) {
      drive.occupied = occupied;
      c.door = 1.05; frame();
      if (key === 'kickboard' || key === 'scooter') { assert.equal(word(3), 0); continue; }
      assert.ok(word(3) > 0 && word(3) < 0.3, `${key} first step ${word(3)}`);
      const first = word(3); c.door = 1.05; frame();
      assert.equal(word(19), first);
      for (let i = 0; i < 22; i++) { c.door = 1.05; frame(); }
      assert.ok(word(3) > 0.9);
      c.door = 0; frame(60);
      assert.ok(word(3) < 0.001);
    }
    release();
  }
});

test('the two bus entrance leaves are separate moving joints on opposite hinges', () => {
  const bus = traffic.kit('bus')!.model, hinges = new Map<number, number>();
  for (const b of bus.levels[0]) {
    const parts = b.geometry.getAttribute('aPart'), pivots = b.geometry.getAttribute('aPivot');
    for (let i = 0; i < parts.count; i++) {
      if (parts.getX(i) !== Joint.Body && pivots.getX(i) > 1.15 && pivots.getZ(i) < -3.5) hinges.set(parts.getX(i), pivots.getZ(i));
    }
  }
  assert.equal(hinges.size, 2);
  assert.ok(Math.max(...hinges.values()) - Math.min(...hinges.values()) > 1.1);
});

test('road step, load and steering agree at 30/60/120 Hz and a recycled slot starts level', () => {
  const run = (hz: number): number[] => {
    const { v, c, frame, word, release } = stage('taxi');
    assert.deepEqual([c.dive, c.sway, c.steer], [0, 0, 0]);
    v.speed = v.ahead = 8; v.turn = 0.4; v.accel = 4; frame(hz / 2, 1 / hz);
    v.y += 0.08; frame(1, 1 / hz); v.py = v.y;
    frame(hz / 10 - 1, 1 / hz);
    const y = word(1) - v.y;
    assert.ok(y < -0.008 && y > -0.09, `${hz} Hz, bump ${y}`);
    const p = traffic.toWorld(v, c, new Vector3(), new Vector3());
    assert.ok(Math.abs(word(1) - p.y) < 0.0001);
    const result = [c.dive, c.sway, c.steer, y];
    release(); return result;
  };
  const ref = run(60);
  for (const hz of [30, 120]) run(hz).forEach((n, i) => assert.ok(Math.abs(n - ref[i]) < 0.0002));
});

test('bad samples cannot poison persistent angles, lamps or the next frame', () => {
  const { v, c, drive, frame, word, release } = stage('sedan');
  frame(); v.turn = Infinity; v.accel = v.moved = drive.braking = NaN; drive.wet = Infinity;
  c.door = Infinity; frame(1, NaN); frame();
  v.turn = v.accel = v.moved = drive.braking = drive.wet = 0; c.door = 0; frame();
  for (let i = 0; i < CAR_REC * 4; i++) assert.ok(Number.isFinite(word(i)), 'word ' + i);
  assert.equal(brakeLamp(4, 0, NaN), 0);
  release();
});

test('Rapier drift locks the rear axle while the front rolls and the bus and taxi lean out', () => {
  for (const key of ['bus', 'taxi'] as const) {
    const { c, drive, frame, release, word } = stage(key, true), car = drive.controller!;
    try {
      frame(20);
      car.setInput({ throttle: 1, brake: 0, steer: 0, handbrake: false }); frame(120);
      assert.ok(c.dive > 0.01);
      car.setInput({ throttle: 0.6, brake: 0, steer: -0.6, handbrake: false }); frame(30);
      car.setInput({ throttle: 1, brake: 0, steer: -0.92, handbrake: true }); frame(8);
      const front = word(8), rear = word(9);
      frame(6);
      assert.ok(car.feel.slide > 0.5 && c.sway < -0.01 && word(10) > 0);
      assert.ok(word(8) - front > 0.4 && Math.abs(word(9) - rear) < 0.001, key + ' axle slip');
    } finally { release(); }
  }
});

test('the actual two-wheel controllers supply one bank and steer both grips around the tilted fork', () => {
  for (const key of ['kickboard', 'scooter'] as const) {
    const { v, m, c, drive, frame, release, word } = stage(key, true), car = drive.controller!;
    try {
      frame(20);
      car.setInput({ throttle: 1, brake: 0, steer: 0, handbrake: false }); frame(120);
      car.setInput({ throttle: 0.6, brake: 0, steer: -0.6, handbrake: false }); frame(30);
      assert.ok(v.roll > 0.18 && Math.abs(c.sway) < 0.01);
      assert.ok(word(10) > 0.02 && Math.abs(word(10) - car.wheels[0].steer) < 1e-5);
      const q = new Quaternion(word(4), word(5), word(6), word(7));
      assert.ok(m.grips);
      for (const grip of m.grips) {
        const local = traffic.toWorld(v, c, grip, new Vector3()).sub(new Vector3(v.x, v.y, v.z)).applyQuaternion(q.clone().invert());
        const expected = grip.clone().sub(m.fork.pivot).applyAxisAngle(m.fork.axis, car.wheels[0].steer).add(m.fork.pivot);
        assert.ok(local.distanceTo(expected) < 0.0001);
      }
    } finally { release(); }
  }
});

test('hazards crossing a blink edge and a part-open door are time based, with reused upload ranges', () => {
  const run = (hz: number): number[] => {
    const { v, c, drive, frame, word, release } = stage('sedan');
    drive.hazard = true; v.distance = 12;
    const mesh = traffic.kit('sedan')!;
    const attr = mesh.meshes[0].mesh.geometry.getAttribute('aSlot');
    let range: { start: number; count: number } | undefined;
    for (let i = 0; i < hz * 0.4; i++) {
      if (i >= hz * 0.3) c.door = 1.05;
      frame(1, 1 / hz);
      if (word(3) > 0 && 'updateRanges' in attr) {
        assert.ok(mesh.meshes[0].mesh.visible);
        range ??= attr.updateRanges[0];
        assert.equal(attr.updateRanges[0], range);
      }
    }
    assert.ok(range && word(3) > 0.2 && word(3) < 0.6 && word(36) > 0.15 && word(36) < 0.4);
    const values = [word(3), word(36), word(37)];
    release(); return values;
  };
  const ref = run(60);
  for (const hz of [30, 120]) run(hz).forEach((n, i) => assert.ok(Math.abs(n - ref[i]) < 1e-5));
});

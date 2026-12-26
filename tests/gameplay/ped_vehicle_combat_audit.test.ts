/** Fixed-step Rapier scenes. No city downloads, render loop or wall clock required. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { PerspectiveCamera } from 'three/webgpu';
import { heroAction } from '../../src/actors/hero_moves.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createQuality } from '../../src/app/quality.ts';
import { KERB_HEIGHT } from '../../src/city/core/data.ts';
import { EntityKind, makeEntityId } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import type { GameEvents } from '../../src/contracts/events.ts';
import { FIXED_DT as DT } from '../../src/contracts/loop.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { Body } from '../../src/gameplay/body.ts';
import { Cast } from '../../src/gameplay/cast.ts';
import { Combat, SAFE_LANDING, SWEEP, TACKLE } from '../../src/gameplay/combat.ts';
import { Feel } from '../../src/gameplay/feel.ts';
import type { Kit } from '../../src/gameplay/kit.ts';
import { Reactions } from '../../src/gameplay/sandbox/reactions.ts';
import { Voice } from '../../src/gameplay/voice.ts';
import { createInput } from '../../src/input/keyboard.ts';
import type { Character } from '../../src/physics/character.ts';
import { createModule } from '../../src/physics/module.ts';
import { STILL, testWorld } from '../physics/fixture.ts';

const RUN = { ...STILL, moveZ: -1, sprint: true };
const flat = (v: { x: number; z: number }): number => Math.hypot(v.x, v.z);
const close = (a: number, b: number, tolerance = 0.02): void => assert.ok(Math.abs(a - b) < tolerance, `${a} follows ${b}`);

/** Use the game's order of writers, including the one-tick delay on collision reports. */
async function scene(t: TestContext, world = testWorld({ size: 80 })) {
  const entities = createEntityStore(), events = createEventBus((_, e) => { throw e; }), input = createInput();
  const released: EntityId[] = [], damage: GameEvents['entity.damaged'][] = [], crashes: GameEvents['vehicle.collided'][] = [];
  const sim = { ...createEmptySim(), release(id: EntityId) { released.push(id); } };
  const s = { entities, events, world, sim, input: input.port, quality: createQuality('low'), camera: new PerspectiveCamera(), environment: { night: 0, wetness: 0 } } as unknown as Services;
  const physics = createModule(s);
  await physics.init();
  const id = entities.spawn(EntityKind.Player, { authority: 'physics', archetype: 'player' });
  const c = s.physics.createCharacter(id, { x: 0, y: 0.04, z: 0 }, 0) as Character;
  const body = new Body(s), cast = new Cast(s), feel = new Feel(s), offences: string[] = [];
  let tick = 0, slot = 0;
  const kit = {
    s, body, cast, feel, voice: new Voice(), get tick() { return tick; }, get timeS() { return tick * DT; },
    rng: () => 0.9, has: () => false, crime(kind: string) { offences.push(kind); },
    content: { map: { lines: { 'hit.car': ['조심!'], 'shove.down': ['어!'], shove: ['앗!'] } } },
    hurt(amount: number, cause: GameEvents['entity.damaged']['cause'], source: EntityId | null) { events.emit('entity.damaged', { target: id, source, amount, cause }); },
  } as unknown as Kit;
  const combat = new Combat(kit), reactions = new Reactions(kit);
  combat.reset();
  t.after(() => { combat.reset(); reactions.dispose(); physics.dispose(); });
  events.on('vehicle.collided', (e) => { crashes.push(e); combat.collided(e); reactions.collided(e); });
  events.on('entity.damaged', (e) => { damage.push(e); combat.damaged(e); });
  function step(n = 1, each?: () => void): void {
    for (let i = 0; i < n; i++) {
      entities.beginTick(); input.sample(); tick++;
      entities.mutate(id, 'script', (e) => { e.downedS = Math.max(0, e.downedS - DT); });
      reactions.tick(DT); cast.tick(DT); combat.tick(DT); body.control(DT);
      physics.tick!.physics!({ tick, timeS: tick * DT, dt: DT });
      const car = body.me().vehicle;
      if (car !== null) entities.mutate(id, 'script', (e) => {
        const v = entities.get(car)!; e.position = { ...v.position }; e.velocity = { ...v.velocity }; e.yaw = v.yaw;
      });
      feel.tick(body.me(), tick, DT); combat.resolve(); reactions.resolve(); events.flush();
      each?.();
    }
  }
  function person(x: number, z: number, y = 0): EntityId {
    const ped = makeEntityId(EntityKind.Ped, 1, ++slot);
    entities.adopt(ped, { archetype: 'studentA', position: { x, y, z } });
    s.physics.addProxy(ped, { shape: 'capsule', halfHeight: 0.6, radius: 0.26 });
    return ped;
  }
  function car(speed: number, own = true, z = 0): EntityId {
    const position = { x: 0, y: 0.2, z };
    const v = entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'sedan', position, velocity: { x: 0, y: 0, z: -speed } });
    s.physics.createVehicle(v, 'sedan', position, 0);
    if (own) body.sit(v);
    return v;
  }
  function box(face: number, height: number, depth: number, base = 0, x = 0, width = 8): void {
    s.physics.addStatic('audit', { shape: 'box', half: { x: width / 2, y: height / 2, z: depth / 2 } },
      { x, y: base + height / 2, z: face - depth / 2 }, 0, 'stone');
  }
  step(10);
  return { s, c, combat, reactions, cast, body, step, person, car, box, released, damage, crashes, offences, get: (who: EntityId) => entities.get(who)! };
}

test('kerb and short stair treads support a sprint in both directions without a false landing', async (t) => {
  const { c, step, box, damage } = await scene(t);
  assert.equal(KERB_HEIGHT, 0.13);
  box(-4, KERB_HEIGHT, 2);
  for (let j = 0; j < 10; j++) box(-6 - j * 0.28, KERB_HEIGHT + (j + 1) * 0.18, 0.28);
  box(-8.8, KERB_HEIGHT + 1.8, 12);
  for (const dir of [-1, 1]) {
    c.setInput({ ...RUN, moveZ: dir }); step(dir < 0 ? 35 : 38);
    let y = c.drawnPosition().y;
    step(75, () => {
      assert.ok(c.grounded && flat(c.velocity) > 6.5);
      assert.ok(Math.abs(c.drawnPosition().y - y) < 0.13);
      y = c.drawnPosition().y; assert.equal(c.slam, null);
    });
    close(c.position().y, dir < 0 ? 1.93 : 0, 0.06);
  }
  assert.equal(damage.length, 0);
});

test('a shallow spawn penetration is corrected before walking on the streamed floor', async (t) => {
  const { c, step, box } = await scene(t);
  box(3, 0.05, 18, 0.6); c.teleport({ x: 0, y: 0.58, z: 0 }, 0);
  step(3); close(c.position().y, 0.65); assert.ok(c.grounded);
  c.setInput(RUN); step(80); assert.ok(c.position().z < -7); close(c.position().y, 0.65);
});

test('a walkable incline holds a stationary runner and allows a grounded descent', async (t) => {
  const { c, step } = await scene(t, testWorld({ size: 80, height: (_x, z) => -0.7 * z }));
  c.teleport({ x: 0, y: 0.5, z: 0 }, 0); step(30);
  const at = c.position(); step(300); close(c.position().z, at.z, 0.002);
  c.setInput(RUN); step(90); assert.ok(c.position().y > 4);
  c.setInput({ ...RUN, moveZ: 1 }); step(110, () => assert.ok(c.grounded));
  assert.ok(c.position().y < 2);
});

test('a shallow glance sheds the blocked component and an inside corner releases immediately', async (t) => {
  const { c, box, step } = await scene(t);
  box(-2, 4, 1, 0, 0, 50); box(10, 4, 15, 0, 11, 1);
  c.setInput({ ...RUN, moveX: 1, moveZ: -0.3 }); step(84);
  assert.equal(c.slam, null); assert.ok(c.velocity.x > 6); close(c.velocity.z, 0, 0.08);
  step(60); assert.ok(c.position().x < 10.5 && c.position().z > -2);
  c.setInput({ ...RUN, moveX: -1, moveZ: 1 }); step(55);
  assert.ok(c.position().x < 8 && c.position().z > 0);
});

test('a narrow rail supports the hand, the vault clears it and a later real fall still hurts', async (t) => {
  const { c, box, step, damage, combat } = await scene(t);
  box(-8, 1.1, 0.05); c.setInput(RUN); step(67); c.setInput({ ...RUN, jump: true }); step();
  const v = c.vault; assert.ok(v);
  assert.ok(v.z <= -8 && v.z >= -8.05, 'hand lies on the rail at ' + v.z); close(v.top, 1.1);
  c.setInput(RUN); step(55); assert.ok(c.grounded && c.position().z < -11 && c.landingSpeed < SAFE_LANDING);
  assert.equal(combat.fx.heard.hand, 1); assert.equal(damage.length, 0);
  c.setInput(STILL); c.teleport({ x: 0, y: 6, z: 0 }, 0); step(70);
  assert.deepEqual(damage.map((e) => e.cause), ['fall']);
});

test('a solid wall gives one rebound, then blocks repeated sprint drain while pinned', async (t) => {
  const { c, box, step, combat } = await scene(t);
  box(-6, 4, 1); c.setInput(RUN);
  let rebound = false; step(130, () => { if (c.dazedS > 0 && c.velocity.z > 1) rebound = true; });
  assert.ok(rebound && c.grounded); const stamina = c.stamina;
  step(120); assert.ok(c.stamina >= stamina);
  assert.equal(combat.fx.heard.slam, 1); assert.ok(c.position().z > -6);
});

test('slide recovers under clearance, carves cost speed, and a stagger cancels a buffered leap', async (t) => {
  const { c, step, box } = await scene(t);
  box(-6.8, 0.3, 3, 1.32); c.setInput(RUN); step(52);
  c.setInput({ ...RUN, crouch: true }); step(12); assert.ok(c.sweep);
  c.setInput(RUN); step(33); assert.ok(c.collider.halfHeight() < 0.4); assert.equal(c.sweep, null);
  step(75); assert.ok(c.collider.halfHeight() > 0.5 && c.grounded);
  c.setInput({ ...RUN, moveX: 1, moveZ: 0 }); step(8); assert.ok(flat(c.velocity) < 6.2);
  c.hold(3 * DT); c.setInput({ ...RUN, jump: true }); step(); c.setInput(RUN);
  c.stagger(1, 0, 3); step(5); assert.ok(c.grounded && c.dazedS > 0);
});

test('near misses on both sides dodge outward once, recover and leave a mission actor alone', async (t) => {
  const { car, person, cast, get, step, released, crashes, offences, damage, combat } = await scene(t);
  const left = person(-1.45, -8), right = person(1.45, -10), far = person(4, -9);
  const mission = cast.add('race', 'studentA', 1.45, -14), brain = mission.brain;
  car(14); let hop = 0;
  step(145, () => {
    hop = Math.max(hop, get(left).position.y);
    for (const id of [left, right]) assert.ok(get(id).position.y >= 0 && get(id).downedS === 0);
  });
  assert.ok(get(left).position.x < -2 && get(right).position.x > 2);
  assert.ok(hop > 0.08 && hop < 0.5); close(get(left).position.y, 0);
  assert.deepEqual(released, [left, right]); assert.equal(get(far).authority, 'sim');
  assert.equal(mission.brain, brain); close(get(mission.id).position.x, 1.45);
  assert.equal(combat.fx.heard.whoosh, 2); assert.equal(crashes.length + offences.length + damage.length, 0);
});

test('a wall, a drop, a different level and a slow car cannot provoke an unsafe dive', async (t) => {
  const world = testWorld({ size: 80 }), floor = world.ground;
  world.ground = (x, z, y) => x < -1.8 ? null : floor(x, z, y);
  const { car, person, box, get, step } = await scene(t, world);
  box(-4, 2, 12, 0, 2.05, 0.2);
  const wall = person(1.5, -7), edge = person(-1.5, -10), above = person(1.5, -13, 1.8);
  car(14); step(120);
  close(get(wall).position.x, 1.5); close(get(edge).position.x, -1.5); close(get(above).position.y, 1.8);
  const slow = await scene(t), id = slow.person(1.5, -4);
  slow.car(3); slow.step(130); assert.equal(slow.get(id).authority, 'sim'); assert.deepEqual(slow.released, []);
});

test('a real sedan impact sends a pedestrian along the road, then bounces and returns control once', async (t) => {
  const { car, person, get, step, reactions, released, crashes, offences, combat } = await scene(t);
  const ped = person(0, -9); car(14);
  let peak = 0, first = 0, still = 0, roll = 0, forward = 0;
  step(310, () => {
    const e = get(ped), p = e.position;
    assert.ok(Number.isFinite(p.x + p.y + p.z + e.yaw) && p.y >= 0 && p.y < 1.1);
    peak = Math.max(peak, p.y); roll = Math.max(roll, Math.abs(e.yaw));
    if (e.downedS > 0 && !first) first = e.downedS;
    if (p.y > 0.2) forward = Math.max(forward, -e.velocity.z);
    if (e.downedS > 0 && p.z === -9) still++;
  });
  t.diagnostic(`Travel ${(-9 - get(ped).position.z).toFixed(2)} m, peak ${peak.toFixed(3)} m, down ${first.toFixed(2)} s`);
  assert.ok(forward > 7); assert.equal(combat.fx.heard.slam ?? 0, 0);
  assert.ok(peak > 0.3 && roll > 1.5 && first > 1.5); assert.equal(still, 3);
  assert.ok(crashes.some((e) => e.other === ped && e.impulse > 500));
  close(get(ped).position.x, 0, 0.08); assert.ok(get(ped).position.z < -12);
  assert.equal(combat.fx.heard.tackle, 1); assert.ok((combat.fx.heard.land ?? 0) >= 1);
  assert.equal(get(ped).downedS, 0); close(get(ped).position.y, 0);
  assert.deepEqual(offences, ['assault']); assert.deepEqual(released, [ped]); assert.equal(reactions.knocked.tumbles.size, 0);
});

test('the same car speed gives different throws for different contact impulses, including a glancing touch', async (t) => {
  const { car, person, combat, step, get } = await scene(t);
  const v = car(15, false, 20), ids = [person(0, -5), person(0, -10), person(0, -15)];
  for (const [i, speed] of [1.5, 6, 15].entries()) {
    const other = ids[i]; combat.collided({ vehicle: v, other, impulse: speed * 70, at: { ...get(other).position, y: 0.8 } });
  }
  step();
  assert.equal(get(ids[0]).downedS, 0);
  assert.ok(get(ids[1]).downedS > 1 && get(ids[1]).downedS < get(ids[2]).downedS);
  step(12); assert.ok(get(ids[1]).position.y < get(ids[2]).position.y);
  assert.ok(Math.abs(get(ids[1]).velocity.z) < Math.abs(get(ids[2]).velocity.z));
});

test('a player struck on foot takes one hit, falls, stands and can sprint again', async (t) => {
  const { car, c, step, body, damage, combat } = await scene(t);
  car(12, false, 9); let down = 0, peak = 0;
  step(220, () => {
    down = Math.max(down, body.me().downedS); peak = Math.max(peak, -c.velocity.z);
    assert.ok(c.position().y > -0.03 && Number.isFinite(c.position().z));
  });
  assert.ok(down > 0.8 && peak > 8 && c.grounded && body.me().downedS === 0 && body.stumbleS === 0);
  assert.deepEqual(damage.map((e) => e.cause), ['vehicle']); assert.equal(combat.fx.heard.tackle, 1);
  c.setInput({ ...RUN, moveX: 1, moveZ: 0 }); step(40); assert.ok(c.velocity.x > 6.8);
});

for (const strike of [TACKLE, SWEEP]) test(strike.move + ' holds both bodies, hits once and releases the target after a roll', async (t) => {
  const { step, person, c, s, damage, released, combat, get } = await scene(t);
  const id = person(0, -9);
  c.setInput(RUN); step(62);
  if (strike === TACKLE) s.input.inject('shove', 1, 1);
  else c.setInput({ ...RUN, crouch: true });
  let frozen = 0, peak = 0;
  step(40, () => {
    if (heroAction.rate === 0) { frozen++; close(get(id).position.z, -9); }
    peak = Math.max(peak, get(id).position.y);
  });
  assert.equal(frozen, strike.stop + 1); assert.ok(peak > 0.15);
  c.setInput(STILL); step(260);
  assert.equal(combat.fx.heard[strike.sound], 1); assert.equal(damage.length, 1);
  assert.deepEqual(released, [id]); close(get(id).position.y, 0); assert.equal(get(id).downedS, 0);
});

test('a thrown body stops at a missing floor and never strands its lift or gains time from repeated splats', async (t) => {
  const world = testWorld({ size: 80 }), floor = world.ground;
  world.ground = (x, z, y) => z < -5.9 ? null : floor(x, z, y);
  const { car, person, combat, step, released, get } = await scene(t, world);
  const v = car(14, false, 30), id = person(0, -5);
  combat.collided({ vehicle: v, other: id, impulse: 980, at: { x: 0, y: 1, z: -5 } });
  step(270, () => { assert.ok(get(id).position.z >= -5.9); });
  assert.deepEqual(released, [id]); close(get(id).position.y, 0);
  assert.equal(combat.fx.heard.slam ?? 0, 0, 'a void is not a wall');
});

test('non-finite contact data cannot poison the player, a target, or the particle buffers', async (t) => {
  const { car, person, combat, step, get, c } = await scene(t);
  const v = car(10, false, 20), ped = person(2, -5);
  combat.collided({ vehicle: v, other: ped, impulse: NaN, at: { x: 0, y: 0, z: 0 } });
  const fx = combat.fx;
  fx.impact({ at: { x: 0, y: NaN, z: 0 }, dir: { x: 1, z: 0 }, power: 1, step: 0, sound: 'cross' }, true);
  step(); assert.equal(get(ped).authority, 'sim'); assert.equal(fx.heard.cross, undefined);
  assert.ok(fx.sparks.data.every((a) => a.every(Number.isFinite)));
  assert.throws(() => c.impulse({ x: NaN, y: 0, z: 0 })); assert.ok(Number.isFinite(flat(c.velocity)));
});

test('a gap with no geometry returns the runner to solid support, but a lower floor is landable', async (t) => {
  for (const lower of [false, true]) {
    const world = testWorld({ size: 80, holes: [{ id: 'opening', ring: [[-15, -28], [15, -28], [15, -8], [-15, -8]] }] });
    const { c, box, step, damage } = await scene(t, world);
    if (lower) box(-7.9, 0.2, 21, -2.2);
    c.setInput(RUN);
    let low = 0;
    step(180, () => { low = Math.min(low, c.position().y); if (low < -0.1) c.setInput(STILL); });
    assert.ok(c.grounded && low > (lower ? -2.03 : -0.4));
    close(c.position().y, lower ? -2 : 0); assert.equal(damage.length, 0);
    assert.equal(c.position().z < -8, lower);
  }
});

test('a vault rejects an unsafe drop and cancelling a rising vault cannot launch the player', async (t) => {
  const high = await scene(t);
  high.box(4, 2.8, 12); high.box(-8, 3.8, 0.2);
  high.c.teleport({ x: 0, y: 2.82, z: 0 }, 0); high.step(10);
  high.c.setInput(RUN); high.step(67); high.c.setInput({ ...RUN, jump: true }); high.step();
  assert.equal(high.c.vault, null);
  const a = await scene(t); a.box(-8, 1.1, 0.25); a.c.setInput(RUN); a.step(67);
  a.c.setInput({ ...RUN, jump: true }); a.step(); assert.ok(a.c.vault && a.c.velocity.y > 0);
  a.c.stagger(1, 0, 3); a.step(); assert.equal(a.c.vault, null); assert.ok(a.c.velocity.y <= 0);
  a.step(50); assert.ok(a.c.grounded); assert.equal(a.damage.length, 0);
});

test('partial analogue walking conserves stamina and a full sprint still exhausts and refills on time', async (t) => {
  const { c, step } = await scene(t);
  c.setInput({ ...RUN, moveZ: -0.45 }); step(100); close(c.stamina, 1, 0.001);
  c.setInput({ ...RUN, moveZ: -5.9 / 7.2 }); step(120); close(c.stamina, 0.875, 0.001);
  c.setInput(STILL); step(40);
  c.setInput(RUN); step(480); close(c.stamina, 0, 0.001);
  c.setInput(STILL); step(120); close(c.stamina, 0.5); step(120); close(c.stamina, 1);
});

test('a push on skates respects the target direction and never repeats while held', async (t) => {
  const { c, s, step, person, damage, get } = await scene(t);
  c.setProfile('skate'); c.teleport({ x: 0, y: 0.02, z: 0 }, 0.4); step(3);
  const id = person(0, -1.2);
  s.input.inject('shove', 1, 50); step(8);
  close(get(id).velocity.x, 0); assert.ok(get(id).velocity.z < -1);
  step(55); assert.equal(damage.length, 1); assert.equal(get(id).downedS, 0);
});

test('if a floor unloads during flight the body finishes its arc and releases at its last supported height', async (t) => {
  const world = testWorld({ size: 80 }), floor = world.ground;
  const { car, person, combat, step, get, released } = await scene(t, world);
  const v = car(13, false, 35), id = person(0, -6);
  combat.collided({ vehicle: v, other: id, impulse: 910, at: { x: 0, y: 1, z: -6 } });
  step(16); assert.ok(get(id).position.y > 0.3);
  world.ground = (x, z, y) => z < -4 ? null : floor(x, z, y);
  step(250); close(get(id).position.y, 0); assert.deepEqual(released, [id]);
});

test('the source car may carry a body, a second solid wall still stops it and sounds once', async (t) => {
  const { car, person, box, get, step, combat, released } = await scene(t);
  const id = person(0, -7);
  box(-9, 5, 0.1); car(13);
  let travel = 0;
  step(320, () => {
    const p = get(id).position;
    travel = Math.max(travel, -7 - p.z);
    assert.ok(p.z > -9 && p.y >= 0);
  });
  assert.ok(travel > 0.9); assert.equal(combat.fx.heard.slam, 1);
  assert.equal(get(id).downedS, 0); assert.deepEqual(released, [id]);
});

test('a car reversing past a pedestrian sends the dodge away from its side, not along its heading', async (t) => {
  const { car, person, get, step, released, damage } = await scene(t);
  const id = person(1.55, 6);
  car(-10); step(150);
  assert.ok(get(id).position.x > 2); close(get(id).position.z, 6);
  assert.deepEqual(released, [id]); assert.equal(damage.length, 0);
});

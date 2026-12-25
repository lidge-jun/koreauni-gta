import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import type { MoveProfile } from '../../src/contracts/physics.ts';
import type { Range } from './feel.ts';
import { TARGETS, within } from './feel.ts';
import type { Rig, TestWorldOptions } from './fixture.ts';
import { COAST, rig, STILL, testWorld } from './fixture.ts';

const DEG = 180 / Math.PI;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Collects measurements, prints them all and only then fails, so that one miss does not hide the others. */
const sheet = (t: TestContext) => {
  const bad: string[] = [];
  return {
    in(name: string, x: number, r: Range): void { const ok = within(x, r); t.diagnostic(`${ok ? ' ' : '!'} ${name}: ${x.toFixed(2)} [${r[0]}, ${r[1]}]`); if (!ok) bad.push(name); },
    ok(name: string, ok: boolean, detail = ''): void { t.diagnostic(`${ok ? ' ' : '!'} ${name} ${detail}`); if (!ok) bad.push(name); },
    done(): void { assert.deepEqual(bad, []); },
  };
};
const mount = (r: Rig, id: EntityId): void => { const me = r.entities.get(r.entities.playerId)!; me.vehicle = id; me.authority = 'script'; };
const push = (r: Rig, id: EntityId, vx: number, vz: number): void => { const v = r.physics.vehicle(id)!; v.body.setLinvel({ x: vx, y: 0, z: vz }, true); };
const drive = async (archetype: string, o: TestWorldOptions = {}, z = 0, ridden = true) => {
  const r = await rig(testWorld({ size: 500, ...o })), id = r.vehicle(archetype, { x: 0, y: (o.height ?? (() => 0))(0, z), z }), v = r.physics.vehicle(id)!, e = r.entities.get(id)!;
  if (ridden) mount(r, id);
  v.setInput(COAST); r.step(20);
  return { r, id, v, e };
};
const ride = async (profile: MoveProfile, o: TestWorldOptions = {}, at = { x: 0, z: 0 }) => {
  const r = await rig(testWorld({ size: 500, ...o })), kind = profile === 'tiger' ? EntityKind.Animal : EntityKind.Prop;
  const id = profile === 'skate' ? r.entities.playerId : r.entities.spawn(kind, { archetype: profile === 'tiger' ? 'tiger' : 'officeChair' });
  const c = r.physics.createCharacter(id, { x: at.x, y: (o.height ?? (() => 0))(at.x, at.z) + 0.05, z: at.z }, 0) as NonNullable<ReturnType<typeof r.physics.character>>, e = r.entities.get(id)!;
  if (profile === 'skate') c.setProfile('skate'); else mount(r, id);
  r.step(20);
  return { r, id, c, e, speed: () => Math.hypot(c.velocity.x, c.velocity.z) };
};
/** Radius of a steady turn from speed and change of direction. */
const radiusOf = (r: Rig, id: EntityId, ticks: number, each: () => void): number => {
  const e = r.entities.get(id)!; let turned = 0, path = 0; each(); r.step(2); let last = Math.atan2(-e.velocity.x, -e.velocity.z);
  r.step(ticks, () => { each(); const d = Math.atan2(-e.velocity.x, -e.velocity.z); turned += Math.abs(wrap(d - last)); last = d; path += Math.hypot(e.velocity.x, e.velocity.z) / 60; });
  return path / Math.max(turned, 1e-3);
};
const stairs = (r: Rig, z: number, n: number): void => { for (let k = 0; k < n; k++) r.physics.addStatic('stairs', { shape: 'box', half: { x: 5, y: (n - k) * 0.08, z: 0.15 } }, { x: 0, y: (n - k) * 0.08, z: z - 0.15 - k * 0.3 }, 0, 'stairs'); r.physics.addStatic('stairs', { shape: 'box', half: { x: 5, y: n * 0.08, z: 10 } }, { x: 0, y: n * 0.08, z: z + 10 }, 0, 'stone'); };

for (const [name, fast, stairSpeed] of [['scooter', 10, 8], ['kickboard', 6, 6]] as const) test(`${name}: leans, hops, takes stairs and throws the rider only above its limit`, async (t) => {
  const T = TARGETS[name], s = sheet(t);
  {
    const { r, id, v, e } = await drive(name); push(r, id, 0, -fast); r.step(5);
    let lean80 = 0, most = 0, flick = 0, n = 0;
    const hold = () => v.setInput({ ...COAST, throttle: v.speed < fast ? 0.7 : 0, steer: 1 });
    r.step(90, () => { hold(); n++; const l = -v.feel.lean * DEG; most = Math.max(most, l); if (!lean80 && l > T.leanDeg[0] * 0.8) lean80 = n / 60; if (n <= 8) flick = Math.max(flick, v.wheels[0].steer * DEG); });
    s.in('lean, degrees', most, T.leanDeg); s.in('time to lean, s', lean80, T.leanInS); s.in('front wheel against the turn first, degrees', flick, T.counterSteerDeg);
    s.in(`turn radius at ${fast} m/s`, radiusOf(r, id, 120, hold), 'radiusAt10' in T ? T.radiusAt10 : T.radiusAt6);
    s.ok('turned right', e.position.x > 0); r.dispose();
  }
  {
    const { r, id, v } = await drive(name); push(r, id, 0, -3);
    s.in('turn radius at 3 m/s', radiusOf(r, id, 90, () => v.setInput({ ...COAST, throttle: v.speed < 3 ? 0.5 : 0, steer: 1 })), T.radiusAt3); r.dispose();
  }
  if ('wheelieDeg' in T) {
    const { r, v } = await drive(name); let peak = 0, up = 0;
    v.setInput({ ...COAST, throttle: 1 }); r.step(90, () => { peak = Math.max(peak, v.feel.wheelie * DEG); if (!v.wheels[0].contact) up++; });
    s.in('wheelie, degrees', peak, T.wheelieDeg); s.in('front wheel in the air, s', up / 60, T.wheelieS); s.ok('speed after 1.5 s', v.speed > 6, v.speed.toFixed(1)); r.dispose();
  }
  {
    const { r, id, v, e } = await drive(name); push(r, id, 0, -fast * 0.8); r.step(3); let top = 0, air = 0, before = e.yaw;
    v.setInput({ ...COAST, hop: true }); r.step(1); v.setInput({ ...COAST }); r.step(60, () => { top = Math.max(top, e.position.y); if (v.feel.airS > 0) air++; });
    s.in('hop, m', top, T.hopM); s.in('time in the air, s', air / 60, T.hopS); s.ok('lands on its wheels', v.feel.state === 'ground' && v.thrown === null, v.feel.state);
    if ('spinDeg' in T) { before = e.yaw; v.setInput({ ...COAST, steer: 1, hop: true }); r.step(38); s.in('turn in one hop, degrees', Math.abs(wrap(e.yaw - before)) * DEG, T.spinDeg); }
    r.dispose();
  }
  {
    const { r, id, v, e } = await drive(name, {}, 5); stairs(r, 0, 12); r.step(1);
    v.teleport({ x: 0, y: 12 * 0.16, z: 2.5 }, 0); v.setInput(COAST); r.step(10); push(r, id, 0, -stairSpeed); let slowest = 99;
    let n = 0; while (e.position.z > -6 && n++ < 400) { r.step(); if (e.position.z < 1) slowest = Math.min(slowest, v.speed); }
    s.in('speed after 12 stairs', v.speed, T.stairsOut); s.ok('no dead stop on the stairs', slowest > stairSpeed * 0.6, slowest.toFixed(1)); s.ok('rider stays on', v.thrown === null); r.dispose();
  }
  {
    const { r, v, id } = await drive(name); push(r, id, 0, -1); let wobble = 0;
    r.step(300, () => { v.setInput({ ...COAST, throttle: v.speed < 1 ? 0.3 : 0 }); wobble = Math.max(wobble, Math.abs(v.feel.lean) * DEG); });
    s.in('wobble at 1 m/s, degrees', wobble, T.wobbleDeg); s.ok('keeps walking pace', v.speed > 0.6 && v.speed < 1.6, v.speed.toFixed(2)); r.dispose();
  }
  for (const [speed, thrown] of [[T.safeHit, false], [T.throwHit, true]] as const) {
    const { r, v, id, e } = await drive(name, { buildings: [{ x: 0, z: -20, w: 40, d: 20, h: 8 }] }); push(r, id, 0, -speed);
    let flew = v.thrown; r.step(120, () => { v.setInput({ ...COAST, throttle: v.speed < speed && !flew ? 0.6 : 0 }); flew ??= v.thrown; });
    s.ok(`${speed} m/s into a wall ${thrown ? 'throws' : 'does not throw'}`, (flew !== null) === thrown, flew ? `blow ${flew.impact.toFixed(1)}` : '');
    if (thrown) { s.ok('lies on its side', Math.abs(e.roll) > 1.1, (e.roll * DEG).toFixed(0)); v.setInput(COAST); r.entities.get(r.entities.playerId)!.vehicle = null; r.step(60); mount(r, id); r.step(90); s.ok('stands up when mounted again', Math.abs(e.roll) < 0.2, (e.roll * DEG).toFixed(0)); }
    r.dispose();
  }
  s.done();
});

for (const [name, surface, speed] of [['kickboard', 'asphalt', 7], ['resurfacer', 'ice', 4.4]] as const) test(`${name}: a held slide pays back as a surge`, async (t) => {
  const s = sheet(t), T = TARGETS.surge[name], { r, id, v, e } = await drive(name, { surface: () => surface }, 300); push(r, id, 0, -speed); r.step(2);
  let n = 0, wide = 0; while (v.feel.charge < 0.95 && n++ < 400) { v.setInput({ ...COAST, throttle: 1, steer: 1, handbrake: true }); r.step(); wide = Math.max(wide, Math.abs(wrap(e.yaw - Math.atan2(-e.velocity.x, -e.velocity.z))) * DEG); }
  s.in('slide angle, degrees', wide, T.slideDeg); s.in('full charge after, s', n / 60, T.chargeS); let top = 0; r.step(150, () => { v.setInput({ ...COAST, throttle: 1 }); top = Math.max(top, v.speed); }); s.in('speed after letting go', top, T.top); s.ok('rider stays on', v.thrown === null);
  r.step(400); s.ok('back to normal afterwards', v.speed < top - 1.5, v.speed.toFixed(1)); r.dispose(); s.done();
});

test('tiger: gallops, leaps, kicks off walls, climbs and skids', async (t) => {
  const T = TARGETS.tiger, s = sheet(t);
  {
    const { r, c, id, e, speed } = await ride('tiger', {}, { x: 0, z: 400 }); assert.equal(c.profile, 'tiger');
    c.setInput({ ...STILL, moveZ: -1 }); r.step(30); s.in('acceleration', speed() / 0.5, T.accel); r.step(60); s.in('trot', speed(), T.walk);
    const yaw0 = e.yaw; c.setInput({ ...STILL, moveX: 1 }); c.teleport({ x: 0, y: 0.05, z: 400 }, 0); r.step(3); const y1 = e.yaw; r.step(15); s.in('turn when slow, degrees/s', Math.abs(wrap(e.yaw - y1)) * DEG * 4, T.turnSlowDeg); void yaw0;
    c.teleport({ x: 0, y: 0.05, z: 400 }, 0); c.setInput({ ...STILL, moveZ: -1, sprint: true }); r.step(120); s.in('gallop', speed(), T.gallop); s.in('strides per second', c.feel.strideHz, T.strideHz);
    const y2 = e.yaw; let a = 0; r.step(30, () => { a -= 0.08; c.setInput({ ...STILL, moveX: -Math.sin(e.yaw - 0.7), moveZ: -Math.cos(e.yaw - 0.7), sprint: true }); });
    s.in('turn at a gallop, degrees/s', Math.abs(wrap(e.yaw - y2)) * DEG * 2, T.turnFastDeg); t.diagnostic(`  turn radius at a gallop ${radiusOf(r, id, 60, () => c.setInput({ ...STILL, moveX: -Math.sin(e.yaw - 0.7), moveZ: -Math.cos(e.yaw - 0.7), sprint: true })).toFixed(1)} m`); r.dispose();
  }
  for (const steer of [0, 1]) {
    const { r, c, e } = await ride('tiger', {}, { x: 0, z: 400 }); c.setInput({ ...STILL, moveZ: -1, sprint: true }); r.step(130);
    const z = e.position.z, x = e.position.x; let top = 0, n = 0, shock = 0; c.setInput({ ...STILL, moveX: steer, moveZ: -1, sprint: true, jump: true });
    do { r.step(); n++; top = Math.max(top, e.position.y); shock = Math.max(shock, c.feel.shock); } while (!c.grounded && n < 120);
    if (!steer) { s.in('leap height, m', top, T.leapM); s.in('leap length, m', z - e.position.z, T.leapLengthM); s.in('landing shock, m/s', shock, T.shock); } else s.in('steered sideways in one leap, m', e.position.x - x, T.airSteerM);
    r.dispose();
  }
  {
    const { r, c, e } = await ride('tiger', { buildings: [{ x: 0, z: -30, w: 80, d: 20, h: 14 }] }, { x: 0, z: 10 });
    c.setInput({ ...STILL, moveZ: -1, sprint: true }); while (e.position.z > -12) r.step();
    c.setInput({ ...STILL, moveZ: -1, sprint: true, jump: true }); r.step(); c.setInput({ ...STILL, moveZ: -1, sprint: true });
    let n = 0; while (e.position.z > -19.3 && n++ < 60) r.step(); const y = e.position.y; r.step(3);
    c.setInput({ ...STILL, moveX: 1, jump: true }); r.step(); const away = c.velocity.z; let top = 0; r.step(40, () => { top = Math.max(top, e.position.y); });
    s.in('wall kick rises, m', top - y, T.wallKickM); s.ok('leaves the wall', away > 6, away.toFixed(1)); r.dispose();
  }
  for (const [deg, climbs] of [[T.climbDeg, true], [T.refuseDeg, false]] as const) {
    const { r, c, e } = await ride('tiger', { height: (_x, z) => Math.max(0, -z - 8) * Math.tan(deg / DEG) }); c.setInput({ ...STILL, moveZ: -1, sprint: true }); r.step(180);
    s.ok(`${deg} degree slope ${climbs ? 'climbed' : 'refused'}`, climbs ? e.position.y > 12 : e.position.y < 5, `y ${e.position.y.toFixed(1)} m`); r.dispose();
  }
  for (const reverse of [false, true]) {
    const { r, c, e, speed } = await ride('tiger', {}, { x: 0, z: 400 }); c.setInput({ ...STILL, moveZ: -1, sprint: true }); r.step(120); const z = e.position.z; let n = 0, low = z, slid = 0;
    c.setInput(reverse ? { ...STILL, moveZ: 1, sprint: true } : STILL); while (n++ < 180 && (reverse ? c.velocity.z < 0 : speed() > 0.1)) { r.step(); low = Math.min(low, e.position.z); if (c.feel.state === 'slide') slid++; }
    s.in(reverse ? 'skid into a U-turn, m' : 'skid to a stop, m', z - low, T.skidM); s.ok('skid is reported', slid > 20, `${slid} ticks, ${(n / 60).toFixed(2)} s`); r.dispose();
  }
  {
    const { r, c, e, speed } = await ride('tiger', {}, { x: 0, z: 60 }), ped = r.entities.spawn(EntityKind.Ped, { authority: 'sim', archetype: 'studentA', position: { x: 0, y: 0, z: 20 } });
    r.physics.addProxy(ped, { shape: 'capsule', halfHeight: 0.6, radius: 0.27 }); const box = r.entities.spawn(EntityKind.Prop, { archetype: 'box' }); r.physics.addDynamic(box, { shape: 'box', half: { x: 0.3, y: 0.3, z: 0.3 } }, { x: 1.5, y: 0.3, z: -15 }, 12, 'stone');
    c.setInput({ ...STILL, moveZ: -1, sprint: true }); while (e.position.z > 5) r.step(); s.ok('runs through a crowd', speed() > 16 && r.events.collisions().some((h) => h.other === ped), speed().toFixed(1));
    c.setInput({ ...STILL, moveZ: -1, sprint: true, jump: true }); let up = 0; r.step(110, () => { up = Math.max(up, r.entities.get(box)!.position.y); }); s.ok('landing makes loose things jump', up > 0.5, up.toFixed(2)); r.dispose();
  }
  s.done();
});

test('office chair: pushes, coasts, drifts, tips over and is fast only downhill', async (t) => {
  const T = TARGETS.chair, s = sheet(t);
  {
    const { r, c, e, speed } = await ride('chair', {}, { x: 0, z: 200 }); let top = 0; c.setInput({ ...STILL, moveZ: -1, sprint: true }); r.step(300, () => { top = Math.max(top, speed()); });
    s.in('top speed by pushing', top, T.pushTop); s.ok('never faster on the flat', top <= T.flatNeverAbove);
    const z = e.position.z; c.setInput(STILL); r.step(1500); s.in('coasts, m', z - e.position.z, T.coastM); r.dispose();
  }
  {
    const { r, c, e, speed } = await ride('chair', { height: (_x, z) => z * 0.143 }, { x: 0, z: 400 }); c.setInput({ ...STILL, moveZ: -1, sprint: true }); let n = 0; while (speed() < 12 && n++ < 1200) r.step(); const z12 = 400 - e.position.z; r.step(500);
    s.in('top speed on a 14.3% hill', speed(), T.slopeTop); t.diagnostic(`  12 m/s after ${(n / 60).toFixed(1)} s and ${z12.toFixed(0)} m`); r.dispose();
  }
  {
    const { r, c, e, speed } = await ride('chair', {}, { x: 0, z: 300 }); c.velocity = { x: 0, y: 0, z: -12 }; let drift = 0, over = 0, warned = 0; c.setInput({ ...STILL, moveX: 1 });
    r.step(180, (i) => { const d = Math.abs(wrap(e.yaw - Math.atan2(-c.velocity.x, -c.velocity.z))) * DEG; if (!over && speed() > 3) drift = Math.max(drift, d); if (!warned && c.feel.tip > 0.3) warned = i; if (!over && c.thrown) over = i; });
    s.in('drift angle, degrees', drift, T.driftDeg); s.in('full lock at 12 m/s tips after, s', over / 60, T.tipS); s.ok('the seat warns before it goes', warned > 0 && over - warned > 10, `${over - warned} ticks earlier`); r.dispose();
  }
  {
    const { r, c } = await ride('chair', {}, { x: 0, z: 300 }); c.velocity = { x: 0, y: 0, z: -12 }; r.step(150, (i) => c.setInput({ ...STILL, moveX: i % 50 < 25 ? 0.7 : -0.7, moveZ: -0.7 })); s.ok('careful slalom at 12 m/s stays up', c.thrown === null, `tip ${c.feel.tip.toFixed(2)}`); r.dispose();
  }
  {
    const { r, c } = await ride('chair', { buildings: [{ x: 0, z: -20, w: 40, d: 20, h: 8 }] }); c.velocity = { x: 0, y: 0, z: -T.hitTip }; c.setInput({ ...STILL, moveZ: -1 }); r.step(150); s.ok('a wall at 7 m/s throws the rider', c.thrown !== null, c.thrown?.impact.toFixed(1)); r.dispose();
  }
  s.done();
});

test('skates: strokes, glides, carves, hockey stops and body checks', async (t) => {
  const T = TARGETS.skate, s = sheet(t), ice = { surface: () => 'ice' as const };
  {
    const { r, c, id, e, speed } = await ride('skate', ice, { x: 0, z: 200 }); c.setInput({ ...STILL, moveZ: -1, sprint: true }); let n = 0; while (speed() < 7 && n++ < 400) r.step(); s.in('0 to 7 m/s, s', n / 60, T.toSevenS); s.in('strokes per second', c.feel.strideHz, T.strokeHz); r.step(300); s.in('top speed', speed(), T.top);
    const z = e.position.z; c.setInput({ ...STILL, moveZ: 1 }); n = 0; let across = 0; while (speed() > 0.6 && n++ < 200) { r.step(); if (speed() > 3) across = Math.max(across, Math.abs(Math.sin(e.yaw))); } s.in('hockey stop from full speed, m', z - e.position.z, T.hockeyStopM); s.ok('blades across the path', across > 0.95); void id; r.dispose();
  }
  {
    const { r, c, speed } = await ride('skate', ice); c.velocity = { x: 0, y: 0, z: -9 }; c.setInput(STILL); r.step(120); s.in('lost in 2 s of gliding', 9 - speed(), T.glideLoss); r.dispose();
  }
  {
    const { r, c, id, speed } = await ride('skate', ice); c.velocity = { x: 0, y: 0, z: -8 }; const v0 = speed(); s.in('carving radius at 8 m/s', radiusOf(r, id, 60, () => { const a = Math.atan2(-c.velocity.x, -c.velocity.z) - 1.2; c.setInput({ ...STILL, moveX: -Math.sin(a), moveZ: -Math.cos(a), sprint: true }); }), T.carveRadiusAt8); s.ok('carving keeps the speed', speed() > v0 * 0.85, speed().toFixed(1)); r.dispose();
  }
  {
    const { r, c, e, speed } = await ride('skate', ice, { x: 0, z: 20 }), ped = r.entities.spawn(EntityKind.Ped, { authority: 'sim', archetype: 'studentA', position: { x: 0.2, y: 0, z: 0 } }); r.physics.addProxy(ped, { shape: 'capsule', halfHeight: 0.6, radius: 0.27 });
    c.velocity = { x: 0, y: 0, z: -9 }; c.setInput({ ...STILL, moveZ: -1, sprint: true }); let before = 9; while (e.position.z > -2) { if (e.position.z > 1.5) before = speed(); r.step(); } const hit = r.events.collisions().find((h) => h.other === ped);
    s.in('speed kept after a body check', speed() / before, T.checkKeeps); s.ok('the check is reported', hit !== undefined, `${hit?.impulse.toFixed(0)} kg m/s`); r.dispose();
  }
  s.done();
});

test('ice resurfacer: heavy, slow and sideways', async (t) => {
  const T = TARGETS.resurfacer, s = sheet(t), { r, id, v, e } = await drive('resurfacer', { surface: () => 'ice' });
  v.setInput({ ...COAST, throttle: 1 }); let n = 0; while (v.speed < 4.5 && n++ < 900) r.step(); s.in('0 to 4.5 m/s, s', n / 60, T.toTopS); r.step(200); s.in('top speed', v.speed, T.top);
  let drift = 0, left = 0, right = 0, turned = 0, last = e.yaw; const x0 = e.position.x;
  while (turned < Math.PI && n++ < 3000) { v.setInput({ ...COAST, throttle: 0.8, steer: 1, handbrake: turned < 1.2 }); r.step(); turned += Math.abs(wrap(e.yaw - last)); last = e.yaw; left = Math.min(left, e.position.x - x0); right = Math.max(right, e.position.x - x0); if (v.speed > 1.5) drift = Math.max(drift, Math.abs(wrap(e.yaw - Math.atan2(-e.velocity.x, -e.velocity.z))) * DEG); }
  s.in('U-turn width, m', right - left, T.uTurnWidthM); s.in('drift, degrees', drift, T.driftDeg);
  v.setInput({ ...COAST, throttle: 1 }); r.step(400); const p = { ...e.position }; v.setInput({ ...COAST, brake: 1 }); n = 0; while (v.speed > 0.05 && n++ < 600) r.step(); s.in('stops in, m', Math.hypot(e.position.x - p.x, e.position.z - p.z), T.stopM);
  void id; r.dispose(); s.done();
});

test('bus and shuttle: lean in corners and passengers notice the driving', async (t) => {
  const s = sheet(t);
  for (const name of ['bus', 'shuttle'] as const) for (const rough of [false, true]) {
    const T = TARGETS[name], { r, v, e } = await drive(name, {}, 450); let roll = 0, down = 4;
    r.step(1500, (i) => {
      const phase = (i % 500) / 500, want = rough ? 13 : 8, corner = phase > 0.5;
      if (rough) v.setInput({ ...COAST, throttle: phase < 0.45 ? 1 : 0, brake: phase > 0.9 ? 1 : 0, steer: corner ? (Math.floor(i / 500) % 2 ? 1 : -1) : 0 });
      else v.setInput({ ...COAST, throttle: clamp01((want - v.speed) * 0.35), steer: corner ? Math.min(0.28, (phase - 0.5) * 1.2, (1 - phase) * 1.2) * (Math.floor(i / 500) % 2 ? 1 : -1) : 0 });
      roll = Math.max(roll, Math.abs(e.roll) * DEG); down = Math.min(down, v.wheels.filter((w) => w.contact).length);
    });
    s.in(`${name}, ${rough ? 'rough' : 'calm'} driving: comfort`, v.feel.comfort, rough ? T.roughComfort : T.calmComfort);
    if (rough) { s.in(`${name}: body roll, degrees`, roll, T.rollDeg); s.ok(`${name}: wheels stay down`, down >= 3, String(down)); }
    r.dispose();
  }
  s.done();
});
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

test('ramming: heavy vehicles plough on, victims spin, light things fly', async (t) => {
  const T = TARGETS.ram, s = sheet(t);
  for (const offset of [0, 1.3]) {
    const { r, id, v, e } = await drive('ambulance', {}, 25), victim = r.vehicle('sedan', { x: offset, y: 0, z: 0 }, 0), w = r.entities.get(victim)!; r.step(30); push(r, id, 0, -15); let fast = 0, spin = 0, last = w.yaw, after = 0, sway = 0, shock = 0;
    r.step(150, () => { v.setInput({ ...COAST, throttle: 0.6 }); const h = Math.hypot(w.velocity.x, w.velocity.z); if (!after && h > 1) after = r.ticks; if (after && r.ticks === after + 6) t.diagnostic(`  ambulance keeps ${v.speed.toFixed(1)} m/s`); if (!offset && after && r.ticks === after + 6) s.in('share of speed kept', v.speed / 15, T.keeps); fast = Math.max(fast, h); spin += Math.abs(wrap(w.yaw - last)); last = w.yaw; sway = Math.max(sway, Math.abs(wrap(e.yaw)) * DEG); shock = Math.max(shock, v.feel.shock); });
    if (!offset) s.in('victim leaves at', fast, T.victimSpeed); else { s.in('victim spins, degrees', spin * DEG, T.victimSpinDeg); s.in('ambulance yaw, degrees', sway, T.rammerYawDeg); } s.ok('the driver feels it', shock > (offset ? 1.5 : 3), shock.toFixed(1)); r.dispose();
  }
  {
    const { r, id, v, e } = await drive('sedan', {}, 20), props: EntityId[] = []; for (let k = 0; k < 6; k++) { const p = r.entities.spawn(EntityKind.Prop, { archetype: 'cone' }), at = { x: -0.8 + (k % 3) * 0.8, y: 0.35, z: k < 3 ? 0 : -2 }; r.physics.addDynamic(p, { shape: 'box', half: { x: 0.2, y: 0.35, z: 0.2 } }, at, k % 2 ? 18 : 5, 'stone'); props.push(p); }
    r.step(20); push(r, id, 0, -14); let up = 0, fast = 0, before = 14, after = 0; const tops = new Map<EntityId, number>();
    r.step(200, () => { v.setInput({ ...COAST, throttle: v.speed < 14 ? 0.35 : 0 }); if (e.position.z > 4) before = v.speed; if (!after && e.position.z < -7) after = v.speed; for (const p of props) { const q = r.entities.get(p)!; tops.set(p, Math.max(tops.get(p) ?? 0, q.position.y)); fast = Math.max(fast, Math.hypot(q.velocity.x, q.velocity.z)); } });
    up = Math.min(...tops.values()); s.in('lowest of six props flies up to, m', up, T.propUpM); s.in('fastest prop against the car', fast / before, T.propSpeedRatio); s.in('car keeps', after / before, T.carKeeps); r.dispose();
  }
  s.done();
});

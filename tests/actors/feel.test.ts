/** What the player sees of weight: rare vehicles are drawn the moment they are boarded, bodies sway, wrecks blink, a tumble stays above the ground. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PerspectiveCamera, Scene, Texture, Vector3 } from 'three/webgpu';
import type { Bone, Object3D } from 'three/webgpu';
import { loadGlb } from './load.ts';
import { createStandIn } from './stand_in_sim.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createModule } from '../../src/actors/module.ts';
import type { Visual } from '../../src/actors/agents.ts';
import { CAR_REC } from '../../src/actors/vehicle_material.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import { calmFeel } from '../../src/physics/feel.ts';
import { readNav } from '../../src/world/nav.ts';

Object.assign(globalThis, { location: { search: '?test=1' }, window: globalThis });
const RARE = ['suv', 'van', 'bus', 'shuttle', 'ambulance', 'patrolCart', 'kickboard', 'resurfacer', 'officeChair'] as const;
const read = (p: string) => JSON.parse(readFileSync(new URL('../../public/assets/' + p, import.meta.url), 'utf8')) as { id: string; url: string; type?: string }[];
const files = new Map([...read('core/manifest.json'), ...read('actors/vehicles/manifest.json'), ...read('actors/creatures/manifest.json')].map((m) => [m.id, m.url.replace(/^assets\//, '')]));
const PEOPLE: Record<string, string> = { 'people.crowd.m': 'actors/crowd/crowd_m', 'people.crowd.f': 'actors/crowd/crowd_f', 'people.hero': 'actors/hero/hero' };
/** The same moves are checked on the model of the player and on the one that stands in when its file is missing. */
const BODIES = { student: 'the student', earlier: 'the earlier player' } as const, isHip = /^(pelvis|mixamorigHips)$/;
const file = readFileSync(new URL('../../public/data/nav.bin', import.meta.url)), nav = readNav(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);

/** The actors in Node with an empty street; `models` keeps the order in which vehicle models were asked for. */
async function stage(body_: keyof typeof BODIES = 'student', broken = false) {
  const models: string[] = [], held = new Set<string>(), sim = createStandIn(nav, 4, 1), entities = createEntityStore(), camera = new PerspectiveCamera(60, 16 / 9, 0.1, 2000), scene = new Scene(); sim.setDensity(0, 0);
  const body = { profile: 'foot', grounded: true, stamina: 1, velocity: { x: 0, y: 0, z: 0 }, feel: calmFeel(), surface: 'asphalt', landingSpeed: 0, thrown: null }, cars = new Map<EntityId, unknown>(), mounts = new Map<EntityId, unknown>(), me = entities.spawn(EntityKind.Player, { authority: 'physics', archetype: 'player' });
  const assets = {
    entry: (id: string) => ({ lods: PEOPLE[id] || files.get(id)?.includes('.lod0.') ? [{}, {}] : [] }), has: (id: string) => (id === 'people.student' ? body_ === 'student' : id in PEOPLE || files.has(id)),
    load: async (id: string, lod = 0) => { if (id === 'people.student') { if (broken) throw new Error('no such file'); return loadGlb('actors/player/ku_student.glb'); } if (id.startsWith('vehicle') && lod === 0) models.push(id); if (PEOPLE[id]) return loadGlb(`${PEOPLE[id]}.lod${lod}.glb`); const url = files.get(id); return url?.endsWith('.glb') ? loadGlb(url.replace('.lod0.', `.lod${lod}.`)) : new Texture(); },
  };
  const s = { entities, events: createEventBus((w, e) => { throw new Error(w + ' ' + String(e)); }), assets, environment: { night: 0, rain: 0, wetness: 0, sunDirection: { x: 0, y: 1, z: 0 } }, scene, camera, quality: { current: { tier: 'high' }, onChange: () => () => {} }, input: { value: (a: string) => (held.has(a) ? 1 : 0), pressed: () => false }, world: { ground: () => null }, physics: { raycast: () => null, character: (id: EntityId) => mounts.get(id) ?? (id === me && entities.get(me)!.vehicle === null ? body : null), vehicle: (id: EntityId) => cars.get(id) ?? null }, sim } as never;
  const m = createModule(s); await m.init(); camera.position.set(4, 2, 6); camera.lookAt(0, 0.8, 0); camera.updateMatrixWorld();
  const frame = (dt = 1 / 60): void => m.frame!.animate!({ frameDt: dt, alpha: 1, tick: 0 } as never), traffic = window.__actors!.traffic, visual = (id: EntityId): Visual => window.__actors!.agents().find((a) => a.id === id)!;
  return { m, models, held, entities, camera, scene, me, body, cars, mounts, traffic, frame, visual };
}
const quiet = async <T>(run: () => Promise<T>): Promise<T> => { const { error, warn } = console; console.error = console.warn = () => {}; try { return await run(); } finally { console.error = error; console.warn = warn; } };

test('every rare vehicle is ready before the first one appears, and is drawn on the first frame of boarding', async () => {
  await quiet(async () => {
    const g = await stage(); g.frame(); assert.equal(g.entities.query(0, 0, 1e4, [EntityKind.Vehicle], []), 0);
    for (let i = 0; i < 1200 && !RARE.every((k) => g.traffic.has(k)); i++) await new Promise((r) => setTimeout(r, 25));
    assert.deepEqual(RARE.filter((k) => !g.traffic.has(k)), [], 'still not loaded'); const asked = g.models.length;
    for (const k of ['suv', 'van', 'bus', 'shuttle', 'ambulance', 'patrolCart', 'resurfacer'] as const) {
      const id = g.entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: k, position: { x: 0, y: 0, z: 0 } }); g.entities.mutate(g.me, 'physics', (e) => { e.vehicle = id; }); g.frame();
      const c = g.traffic.stateOf(g.visual(id)); assert.ok(c?.kit && c.slot >= 0, `${k} has no body on its first frame`); assert.equal(g.traffic.stats.vehicles, 1, `${k} is not drawn`);
      g.entities.mutate(g.me, 'physics', (e) => { e.vehicle = null; }); g.entities.despawn(id); g.frame();
    }
    assert.equal(g.models.length, asked, 'nothing is loaded while boarding'); g.m.dispose?.();
  });
});

test('the body lifts its nose under power, dives under the brakes, rolls in bends and settles; a wreck blinks on both sides', async () => {
  await quiet(async () => {
    const g = await stage(), id = g.entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'sedan', position: { x: 0, y: 0, z: 0 } }), feel = calmFeel(), wheel = () => ({ spin: 0, steer: 0, suspension: 0, slip: 0, contact: true });
    g.cars.set(id, { wheels: [wheel(), wheel(), wheel(), wheel()], feel, speed: 10, rpm: 0.5, input: {} }); const run = (n: number): void => { for (let i = 0; i < n; i++) g.frame(); }, c = () => g.traffic.stateOf(g.visual(id))!;
    run(5); feel.accelAhead = 5; run(60); const lift = c().dive; feel.accelAhead = -9; let low = 0; for (let i = 0; i < 60; i++) { g.frame(); low = Math.min(low, c().dive); } const held = c().dive; feel.accelAhead = 0; run(120);
    assert.ok(lift > 0.02, `lift ${lift}`); assert.ok(held < -0.035, `dive ${held}`); assert.ok(low < held - 0.003, 'the nose goes a little too far before it settles'); assert.ok(Math.abs(c().dive) < 0.002, 'level again');
    feel.accelSide = 7; run(60); const right = c().sway; feel.accelSide = -7; run(60); assert.ok(right * c().sway < 0 && Math.abs(right) > 0.03, `roll ${right} ${c().sway}`); feel.accelSide = 0;
    const lamps = (): [number, number] => { const rec = (g.traffic as unknown as { record: { array: Float32Array } }).record.array, o = c().slot * CAR_REC * 4; return [rec[o + 36]!, rec[o + 37]!]; };
    const count = (): { on: number; odd: number } => { let on = 0, odd = 0; for (let i = 0; i < 180; i++) { g.frame(); const [a, b] = lamps(); if (a !== b) odd++; else if (a > 0.5) on++; } return { on, odd }; };
    assert.deepEqual(count(), { on: 0, odd: 0 }); g.entities.mutate(id, 'physics', (e) => { e.tags.add('hazard'); }); const blink = count(); assert.equal(blink.odd, 0, 'both sides together'); assert.ok(blink.on > 45 && blink.on < 135, `on for ${blink.on} of 180 frames`); g.m.dispose?.();
  });
});

test('a car whose way stays blocked puts its hazard lights on, and the next car in its place starts without them', async () => {
  await quiet(async () => {
    const g = await stage(), put = (): EntityId => g.entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'sedan', position: { x: 0, y: 0, z: 0 } }), id = put(); g.entities.mutate(id, 'physics', (e) => { e.tags.add('driven'); }); g.frame(); const v = g.visual(id), c = g.traffic.stateOf(v)!, rec = (g.traffic as unknown as { record: { array: Float32Array } }).record.array;
    /** Frames of three seconds in which both blinkers are lit. The behaviour comes from the simulation, which this street does not have. */
    const drive = { controller: null, occupied: true, braking: 0, dark: false, wet: 0 }, all = { sees: () => true } as never, lit = (behaviour: number, frames: number): number => { let n = 0; for (let i = 0; i < frames; i++) { v.behaviour = behaviour; g.traffic.begin(); g.traffic.place(v, drive, 1 / 60, all, 1); g.traffic.end(); if (c.blinkL > 0.5 && c.blinkR > 0.5) n++; } return n; };
    assert.equal(lit(4, 200), 0, 'not at once'); lit(4, 60); assert.ok(lit(4, 180) > 45); lit(1, 30); assert.equal(lit(1, 120), 0, 'free again'); lit(4, 300); assert.ok(c.stuck > 4 && c.run > 0.9); assert.equal(rec[c.slot * CAR_REC * 4 + 47], Math.fround(c.run)); assert.equal(rec[c.slot * CAR_REC * 4 + 43], Math.fround(c.dirt), 'dirt has a place of its own');
    g.entities.despawn(id); g.frame(); const next = put(); g.frame(); const d = g.traffic.stateOf(g.visual(next))!; assert.equal(d, c, 'the state is used again'); assert.deepEqual([d.stuck, d.blinkL, d.blinkR, d.beacon], [0, 0, 0, 0]); assert.ok(d.run < 0.5); g.m.dispose?.();
  });
});

for (const who of ['student', 'earlier'] as const) test(BODIES[who] + ': the rider sits on the back of the tiger, at a stand and at a gallop, and gets there without a jump', async () => {
  await quiet(async () => {
    const g = await stage(who), feel = calmFeel(), tiger = g.entities.spawn(EntityKind.Animal, { authority: 'physics', archetype: 'tiger', position: { x: 0.8, y: 0, z: 0 } }), hip = g.scene.getObjectByName('player')!.getObjectsByProperty('isBone', true as never).find((o) => isHip.test(o.name))!, a = new Vector3(), b = new Vector3(); assert.ok(hip);
    for (let i = 0; i < 1200 && !g.scene.getObjectByName('seat_driver'); i++) { g.frame(); await new Promise((r) => setTimeout(r, 5)); } const seat = g.scene.getObjectByName('seat_driver')!; assert.ok(seat, 'the tiger is loaded'); g.mounts.set(tiger, { ...g.body, profile: 'mount', feel }); for (let i = 0; i < 30; i++) g.frame();
    const read = (): Vector3 => { g.scene.updateMatrixWorld(true); hip.getWorldPosition(a); seat.getWorldPosition(b); return a; }; const last = read().clone(); g.entities.mutate(g.me, 'physics', (e) => { e.vehicle = tiger; }); let jump = 0; for (let i = 0; i < 60; i++) { g.frame(); jump = Math.max(jump, read().distanceTo(last)); last.copy(a); } assert.ok(jump < 0.12, 'largest step while getting on ' + jump.toFixed(3) + ' m');
    let low = 9, high = -9, side = 0, rise = [9, -9]; for (const speed of [0, 15]) for (let i = 0; i < 90; i++) { g.entities.mutate(tiger, 'physics', (e) => { e.position = { x: e.position.x, y: 0, z: e.position.z - speed / 60 }; e.velocity = { x: 0, y: 0, z: -speed }; }); g.camera.position.z = g.entities.get(tiger)!.position.z + 6; g.frame(); read(); if (speed && i < 30) continue; low = Math.min(low, a.y - b.y); high = Math.max(high, a.y - b.y); side = Math.max(side, Math.hypot(a.x - b.x, a.z - b.z)); if (speed) rise = [Math.min(rise[0]!, a.y), Math.max(rise[1]!, a.y)]; }
    assert.ok(low > 0.03 && high < 0.2, 'hips between ' + low.toFixed(3) + ' and ' + high.toFixed(3) + ' m above the back'); assert.ok(side < 0.12, 'beside the seat by ' + side.toFixed(3)); assert.ok(rise[1]! - rise[0]! > 0.1, 'the rider goes up and down with it'); g.m.dispose?.();
  });
});

test('a car that rolls on by itself has no driver, and a rammed one keeps its driver at a standstill', async () => {
  await quiet(async () => {
    const g = await stage(), id = g.entities.spawn(EntityKind.Vehicle, { authority: 'physics', archetype: 'sedan', position: { x: 0, y: 0, z: 0 } }); let z = 0;
    /** People drawn after some frames at a speed; the street itself is empty. */
    const seated = (speed: number, tag: string | null): number => { g.entities.mutate(id, 'physics', (e) => { e.tags.clear(); if (tag) e.tags.add(tag); }); for (let i = 0; i < 40; i++) { z -= speed / 60; g.entities.mutate(id, 'physics', (e) => { e.position = { x: 0, y: 0, z }; e.velocity = { x: 0, y: 0, z: -speed }; }); g.camera.position.z = z + 6; g.frame(); } return window.__actors!.crowd.stats.people; };
    assert.deepEqual([seated(6, null), seated(6, 'empty'), seated(6, 'parked'), seated(0, 'driven'), seated(0, null)], [1, 0, 0, 1, 0]); g.m.dispose?.();
  });
});

for (const who of ['student', 'earlier'] as const) test(BODIES[who] + ': a tumble at speed is rolled up, turns over above the ground and ends flat on it', async () => {
  await quiet(async () => {
    const g = await stage(who), root = g.scene.getObjectByName('player')!, bones: Bone[] = [], at = new Vector3(); root.traverse((o: Object3D) => { if ((o as Bone).isBone && o.name !== 'Root') bones.push(o as Bone); });
    const span = (): [number, number] => { root.updateMatrixWorld(true); let low = 9, high = -9; for (const b of bones) { const y = b.getWorldPosition(at).y; low = Math.min(low, y); high = Math.max(high, y); } return [low, high]; };
    for (let i = 0; i < 10; i++) g.frame(); const [, tall] = span(); assert.ok(tall > 1.4);
    let speed = 11, z = 0, lowest = 9, highest = 0, turns = 0, before = 0; g.entities.mutate(g.me, 'physics', (e) => { e.downedS = 2; });
    for (let i = 0; i < 110; i++) {
      speed = Math.max(0, speed - 9 / 60); z -= speed / 60; g.entities.mutate(g.me, 'physics', (e) => { e.position = { x: 0, y: 0, z }; e.velocity = { x: 0, y: 0, z: -speed }; }); g.camera.position.z = z + 6; g.frame();
      const [low, high] = span(); if (i > 4) { lowest = Math.min(lowest, low); if (speed > 3) highest = Math.max(highest, high); } const x = root.rotation.x; if (x < before - 3) turns++; before = x;
    }
    assert.ok(lowest > -0.03, `a joint is ${(-lowest).toFixed(2)} m under the ground`); assert.ok(highest < 1.15, `rolled up, but ${highest.toFixed(2)} m high`); const [, end] = span(); assert.ok(end < 0.6, `ends lying, ${end.toFixed(2)} m high`); assert.ok(Math.abs(Math.sin(root.rotation.x / 2)) < 0.05, 'the last turn is finished'); assert.ok(turns >= 1, 'turned over at least once'); g.m.dispose?.();
  });
});

for (const who of ['student', 'earlier'] as const) test(BODIES[who] + ': planted feet reach ahead of low hips, and a slide goes down on the hip', async () => {
  await quiet(async () => {
    const g = await stage(who), root = g.scene.getObjectByName('player')!, find = (n: RegExp): Object3D => { let hit: Object3D | null = null; root.traverse((o) => { if (!hit && (o as Bone).isBone && n.test(o.name)) hit = o; }); assert.ok(hit, String(n)); return hit; };
    const hip = find(/pelvis|hips/i), feet = [find(/^foot_l|leftfoot$/i), find(/^foot_r|rightfoot$/i)], a = new Vector3(), b = new Vector3(), run = (n: number, v: number): void => { for (let i = 0; i < n; i++) { g.body.velocity.z = -v; g.entities.mutate(g.me, 'physics', (e) => { e.position = { x: 0, y: 0, z: e.position.z - v / 60 }; e.velocity = { x: 0, y: 0, z: -v }; }); g.camera.position.z = g.entities.get(g.me)!.position.z + 6; g.frame(); } root.updateMatrixWorld(true); };
    /** How far a foot is ahead of the hips along the way of the run, the body looking along -z. */ const ahead = (): number => { hip.getWorldPosition(a); return Math.max(...feet.map((f) => a.z - f.getWorldPosition(b).z)); };
    run(60, 7); const high = hip.getWorldPosition(a).y;
    g.body.feel.state = 'slide'; g.body.feel.tip = 0; run(20, 5); const planted = hip.getWorldPosition(a).y; assert.ok(planted < high - 0.05, `hips at ${planted.toFixed(2)} m, running at ${high.toFixed(2)} m`); assert.ok(ahead() > 0.35, `a foot is ${ahead().toFixed(2)} m ahead`);
    g.body.feel.tip = 1; run(30, 6); assert.ok(hip.getWorldPosition(a).y < 0.42, `sliding at ${a.y.toFixed(2)} m`); assert.ok(ahead() > 0.5);
    g.body.feel.state = 'ground'; g.body.feel.tip = 0; run(50, 7); assert.ok(hip.getWorldPosition(a).y > high - 0.08, 'up and running again'); g.m.dispose?.();
  });
});
test('the student is drawn from the first frame, and a file that does not load brings the earlier player instead', async () => {
  await quiet(async () => {
    for (const [broken, bone] of [[false, 'mixamorigHips'], [true, 'pelvis']] as const) { const g = await stage('student', broken); g.frame(); const root = g.scene.getObjectByName('player')!; assert.ok(root.visible && root.getObjectByName(bone), bone); let shadows = 0; root.traverse((o) => { if ((o as { isSkinnedMesh?: boolean }).isSkinnedMesh && o.castShadow && o.receiveShadow) shadows++; }); assert.ok(shadows > 0); g.m.dispose?.(); assert.equal(g.scene.getObjectByName('player'), undefined); }
  });
});

test('holding crouch lowers the body below the low ceilings it fits under, on planted feet, and letting go brings it up', async () => {
  await quiet(async () => {
    const g = await stage(), root = g.scene.getObjectByName('player')!, bone = (n: string): Object3D => (root.getObjectByName('mixamorig' + n) ?? (n === 'HeadTop_End' ? root.getObjectByName('mixamorigHead') : undefined))!, at = new Vector3(), y = (n: string): number => { root.updateMatrixWorld(true); return bone(n).getWorldPosition(at).y; }, run = (n: number, v = 0): void => { for (let i = 0; i < n; i++) { g.body.velocity.z = -v; g.entities.mutate(g.me, 'physics', (e) => { e.position = { x: 0, y: 0, z: e.position.z - v / 60 }; e.velocity = { x: 0, y: 0, z: -v }; }); g.frame(); } };
    run(40); const tall = y('HeadTop_End'), foot = y('LeftFoot'); g.held.add('crouch'); run(60); assert.ok(y('HeadTop_End') < tall - 0.38, 'stands ' + y('HeadTop_End').toFixed(2) + ' m tall'); assert.ok(Math.abs(y('LeftFoot') - foot) < 0.03);
    run(60, 2); assert.ok(y('HeadTop_End') < tall - 0.35, 'walks upright'); g.held.clear(); run(60); assert.ok(y('HeadTop_End') > tall - 0.04); g.m.dispose?.();
  });
});

/**
 * 'drift_fx': when tyres skid, smoke, rubber on the road, the sound, the budget (at most 2 draw calls, none on foot or at rest, no lights,
 * no colliders, 110 m), broken input, disposal and the wiring patch. Streets come from the real map, one test drives the real vehicle physics.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import type { EnvironmentPort } from '../../src/contracts/environment.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { RideFeel, VehicleInput, WheelState } from '../../src/contracts/physics.ts';
import type { Surface, WorldQuery } from '../../src/contracts/world.ts';
import {
  BRAKE_AHEAD_MPS, BRAKE_DECEL, CULL_DISTANCE_M, CardBatch, LOUDEST, MARK_FADE_S, MARK_LIFT_M, MAX_DRAW_CALLS, MAX_MARKS, MAX_SMOKE, MODULE_NAME, SMOKE_LIFE_S,
  classify, createDriftFx, createMarkMaterial, createModule, markFade, pieceLength, rearAxle, skidTone,
} from '../../src/places/drift_fx/index.ts';
import type { AudioContextLike, DriftFxSystem, Motion } from '../../src/places/drift_fx/index.ts';
import { calmFeel } from '../../src/physics/feel.ts';
import { DEFAULTS, settings } from '../../src/ui/settings.ts';
import { cityWorld } from '../physics/city.ts';
import { rig as physicsRig, testWorld } from '../physics/fixture.ts';

const ROOT = new URL('../../', import.meta.url), BAD = [NaN, Infinity, -Infinity, undefined as unknown as number];
let map: WorldQuery | null = null;
const realWorld = (): WorldQuery => (map ??= cityWorld());

// ---- a sound card that notes every number it is given

interface Call { param: string; method: string; value: number; time: number }
function soundCard() {
  const calls: Call[] = [], log = { calls, started: 0, stopped: 0, disconnected: 0, nodes: 0, closed: 0, now: 0, made: 0 };
  const param = (name: string) => ({
    value: 0,
    setValueAtTime(value: number, time: number) { calls.push({ param: name, method: 'set', value, time }); this.value = value; },
    setTargetAtTime(value: number, time: number, constant: number) { assert.ok(constant > 0 && Number.isFinite(constant)); calls.push({ param: name, method: 'target', value, time }); this.value = value; },
    cancelScheduledValues(time: number) { calls.push({ param: name, method: 'cancel', value: 0, time }); },
  });
  const node = <T extends object>(o: T): T & { connect(to: unknown): void; disconnect(): void } => { log.nodes++; return Object.assign(o, { connect() {}, disconnect() { log.disconnected++; } }); };
  let gains = 0;
  const names = ['out', 'hiss', 'squeal'], run = { start() { log.started++; }, stop() { log.stopped++; } };
  const ctx = {
    get currentTime() { return log.now; }, sampleRate: 8000, state: 'running', destination: { connect() {}, disconnect() {} },
    createGain: () => node({ gain: param(names[gains++] ?? 'gain') }),
    createBiquadFilter: () => node({ type: 'lowpass' as BiquadFilterType, frequency: param('filter'), Q: param('q') }),
    createOscillator: () => node({ type: 'sine' as OscillatorType, frequency: param('tone'), ...run }),
    createBuffer: (_: number, length: number) => { const d = new Float32Array(length); return { getChannelData: () => d }; },
    createBufferSource: () => node({ buffer: null, loop: false, ...run }),
    async close() { log.closed++; },
  } as unknown as AudioContextLike;
  return { ctx, log, create: (): AudioContextLike => { log.made++; return ctx; }, out: (): Call | undefined => calls.filter((c) => c.param === 'out' && c.method !== 'cancel').at(-1) };
}

// ---- a player in a car whose movement the test decides

type Loose<T> = { -readonly [K in keyof T]: T[K] };
interface Body { id: number; position: { x: number; y: number; z: number }; velocity: { x: number; y: number; z: number }; yaw: number; pitch: number; roll: number; vehicle: number | null; archetype: string; health: number; maxHealth: number }
const body = (id: number, archetype: string): Body => ({ id, position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0, vehicle: null, archetype, health: 100, maxHealth: 100 });
/** 고려대로24길 (참살이길), 안암로 and 고려대로, each in the middle of a long straight: x, z and the direction of the street, radians. */
const STREETS = { chamsari: [-413.5, 430, 0.03], anam: [-246.3, 387.8, -0.61], koreaUniv: [-273.2, 207, -1.53] } as const;

function rig(at: readonly [number, number, number] = STREETS.anam, archetype = 'sedan') {
  const w = realWorld(), scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.12, 5000), hud = emptyHud(), sound = soundCard();
  hud.screen = 'playing';
  const env: Loose<EnvironmentPort> = { clockMinutes: 840, sunDirection: { x: 0.3, y: 0.8, z: 0.5 }, night: 0, weather: 'clear', rain: 0, wetness: 0, timeScale: 1, setClock() {}, setWeather() {} };
  const me = body(1, 'player'), car = body(2, archetype), bodies = new Map([[1, me], [2, car]]), feel: Loose<RideFeel> = calmFeel(), keys: Record<string, number> = {}, changes: string[] = [];
  me.vehicle = 2;
  const wheels: Loose<WheelState>[] = Array.from({ length: rearAxle(archetype)?.halfWidth ? 4 : 2 }, () => ({ contact: true, surface: 'asphalt' as Surface, spin: 0, steer: 0, suspension: 0, slip: 0 }));
  const vehicle = { id: 2, speed: 0, rpm: 0, wheels, feel, thrown: null };
  const physics = new Proxy({}, { get: (_, k) => (k === 'vehicle' ? (id: number) => (id === 2 ? vehicle : null) : k === 'character' ? () => null : () => { changes.push(String(k)); return null; }) });
  const s = {
    world: w, scene, camera, environment: env, hud, physics, places: { all: () => [] }, quality: { current: { propDensity: 1 } }, input: { value: (k: string) => keys[k] ?? 0 },
    entities: { playerId: 1, get: (id: number) => bodies.get(id) ?? null }, random: () => { throw new Error('the seeded streams belong to the game'); },
  } as unknown as Services;
  const mod = createDriftFx(s, { createContext: sound.create });
  const seat = (): void => { car.position.y = w.ground(car.position.x, car.position.z)?.y ?? 0; Object.assign(me.position, car.position); };
  const look = (): void => { camera.position.set(car.position.x, car.position.y + 2.4, car.position.z + 7); };
  car.position.x = at[0]; car.position.z = at[1];
  seat(); look();
  const frame = (dt = 1 / 60): void => { sound.log.now += Number.isFinite(dt) ? dt : 0; mod.frame!.animate!({ frameDt: dt, alpha: 1, tick: 0 }); };
  /** ahead and side in m/s seen from the car. It moves along the street, turned to its way as far as it slides, and the camera follows. */
  const drive = (seconds: number, ahead: number, side = 0, dt = 1 / 60): void => {
    car.yaw = at[2] + Math.atan2(side, ahead);
    const sin = Math.sin(car.yaw), cos = Math.cos(car.yaw);
    car.velocity.x = -sin * ahead + cos * side; car.velocity.z = -cos * ahead - sin * side; vehicle.speed = ahead;
    for (let i = 0, n = Math.round(seconds / dt); i < n; i++) { car.position.x += car.velocity.x * dt; car.position.z += car.velocity.z * dt; seat(); look(); frame(dt); }
  };
  const drift = (seconds: number, ahead = 11, side = 4, dt = 1 / 60): void => { feel.state = 'slide'; feel.slide = 0.7; drive(seconds, ahead, side, dt); };
  const calm = (): void => { feel.state = 'ground'; feel.slide = 0; feel.accelAhead = 0; keys.brake = 0; };
  const start = async (): Promise<DriftFxSystem> => { await mod.init(); return mod.system!; };
  return { s, scene, camera, env, hud, me, car, bodies, wheels, feel, keys, vehicle, mod, sound, changes, frame, drive, drift, calm, seat, look, start };
}

interface Card { m: Matrix4; x: number; y: number; z: number; a: number; b: number; c: number; d: number }
function cards(batch: CardBatch): Card[] {
  const data = batch.mesh.geometry.getAttribute('aCard');
  return Array.from({ length: batch.mesh.count }, (_, i) => { const m = new Matrix4(); batch.mesh.getMatrixAt(i, m); return { m, x: m.elements[12], y: m.elements[13], z: m.elements[14], a: data.getX(i), b: data.getY(i), c: data.getZ(i), d: data.getW(i) }; });
}
const mean = (l: readonly number[]): number => l.reduce((n, v) => n + v, 0) / l.length;
function assertSound(h: ReturnType<typeof rig>, sys: DriftFxSystem, what: string): void {
  for (const b of [sys.smoke, sys.marks]) {
    assert.equal(b.mesh.visible, b.mesh.count > 0, what);
    for (const c of cards(b)) assert.ok(c.m.elements.every(Number.isFinite) && [c.a, c.b, c.c, c.d].every(Number.isFinite), what + ': ' + b.mesh.name);
  }
  for (const c of h.sound.log.calls) assert.ok(Number.isFinite(c.value) && c.value >= 0 && Number.isFinite(c.time) && c.time >= 0, what + ': ' + JSON.stringify(c));
  assert.ok(sys.visibleDrawCalls <= MAX_DRAW_CALLS);
}
const still: Motion = { drifting: false, ahead: 0, side: 0, slide: 0, brake: 0, decel: 0 };

// ---- the module and the rule

test('1. registers as independent GameModule drift_fx; a second init changes nothing', async () => {
  const h = rig(), mod = createModule(h.s);
  assert.equal(mod.name, 'drift_fx');
  await mod.init(); await mod.init();
  assert.equal(h.scene.children.filter((c) => c.name === MODULE_NAME).length, 1);
  mod.dispose();
});

test('2. drift: the rule of the speedometer, or 2.2 m/s sideways at 5 m/s forwards', () => {
  assert.equal(classify({ ...still, drifting: true, ahead: 5 }).kind, 'drift');
  for (const side of [2.2, -2.2]) assert.equal(classify({ ...still, ahead: 5, side }).kind, 'drift');
  assert.equal(classify({ ...still, ahead: 5, side: 2.19 }).kind, 'none');
  assert.equal(classify({ ...still, ahead: 4.99, side: 3 }).kind, 'none');
  assert.ok(classify({ ...still, ahead: 14, side: 7 }).power > classify({ ...still, ahead: 6, side: 2.3 }).power);
});

test('3. hard braking: pedal, 8 m/s^2 and 6 m/s, all three', () => {
  const hard: Motion = { ...still, brake: 1, decel: BRAKE_DECEL, ahead: BRAKE_AHEAD_MPS };
  assert.equal(classify(hard).kind, 'brake');
  assert.equal(classify({ ...hard, brake: 0 }).kind, 'none');
  assert.equal(classify({ ...hard, decel: 7.9 }).kind, 'none');
  assert.equal(classify({ ...hard, ahead: 5.9 }).kind, 'none');
  assert.ok(classify({ ...hard, decel: 12 }).power > classify(hard).power);
  for (const v of BAD) for (const k of ['ahead', 'side', 'slide', 'brake', 'decel'] as const) { const c = classify({ ...hard, [k]: v }); assert.ok(c.power >= 0 && c.power <= 1, k + ' ' + v); }
});

test('4. the rear tyres stand where physics has them, on the ground, on all three streets and for any heading', async () => {
  for (const [name, at] of Object.entries(STREETS)) for (const yaw of [0, 0.9, -2.2]) {
    const h = rig(at), sys = await h.start(), axle = rearAxle('sedan')!;
    h.feel.state = 'slide'; h.feel.slide = 0.7; h.car.yaw = yaw; h.car.velocity.x = 8; h.seat(); h.frame();
    assert.equal(sys.sense.kind, 'drift', name);
    const [l, r] = sys.sense.rear, p = h.car.position, right = [Math.cos(yaw), -Math.sin(yaw)], back = [Math.sin(yaw), Math.cos(yaw)];
    for (const [c, side] of [[l, -1], [r, 1]] as const) {
      const dx = c.x - p.x, dz = c.z - p.z;
      assert.ok(Math.abs(dx * right[0] + dz * right[1] - side * axle.halfWidth) < 1e-9 && Math.abs(dx * back[0] + dz * back[1] - axle.wheelBase / 2) < 1e-9, name);
      assert.ok(c.on && c.y === realWorld().ground(c.x, c.z)!.y, name);
    }
    h.mod.dispose();
  }
  assert.deepEqual([rearAxle('sedan')!.wheelBase, rearAxle('sedan')!.halfWidth], [2.8, 0.79]);
  assert.equal(rearAxle('player'), null);
  assert.equal(rearAxle('constructor'), null);
});

test('5. a drift gives smoke, marks and sound; so does hard braking; a calm drive gives nothing', async () => {
  const h = rig(), sys = await h.start();
  h.drive(1, 13);
  assert.equal(sys.visibleDrawCalls, 0);
  assert.equal(h.sound.log.made, 0, 'no sound card before the first skid');
  h.drift(0.6);
  assert.equal(sys.stats.kind, 'drift');
  assert.ok(sys.stats.smoke > 8 && sys.stats.marks > 8 && sys.stats.level > 0.1);
  h.mod.reset!(1); h.calm();
  h.keys.brake = 1; h.feel.accelAhead = -9.5;
  h.drive(0.6, 14);
  assert.equal(sys.stats.kind, 'brake');
  assert.ok(sys.stats.smoke > 5 && sys.stats.marks > 5 && sys.stats.level > 0.1);
  h.mod.dispose();
});

test('6. nothing on foot, behind a menu, indoors, in the air, on its side, on grass, or on a tiger', async () => {
  const cases: [string, (h: ReturnType<typeof rig>) => void][] = [
    ['on foot', (h) => { h.me.vehicle = null; }],
    ...(['title', 'paused', 'map', 'phone', 'credits'] as const).map((k): [string, (h: ReturnType<typeof rig>) => void] => [k, (h) => { h.hud.screen = k; }]),
    ['indoors', (h) => { (h.s as { world: WorldQuery }).world = { ...realWorld(), buildingAt: () => ({ id: 'b', roofY: 999 }) as never }; }],
    ['in the air', (h) => { h.feel.airS = 0.2; }],
    ['jumping', (h) => { h.feel.state = 'air'; h.feel.slide = 0.9; }],
    ['fallen over', (h) => { h.feel.state = 'down'; }],
    ['wheels up', (h) => { for (const w of h.wheels) w.contact = false; }],
    ['wheels on grass', (h) => { for (const w of h.wheels) w.surface = 'grass'; }],
    ['pavement', (h) => { const w = realWorld(); (h.s as { world: WorldQuery }).world = { ...w, ground: (x, z, y) => { const g = w.ground(x, z, y); return g && { ...g, surface: 'sidewalk' }; } }; }],
    ['on a tiger', (h) => { h.car.archetype = 'tiger'; }],
  ];
  for (const [what, set] of cases) {
    const h = rig(), sys = await h.start();
    h.feel.state = 'slide'; h.feel.slide = 0.8;
    set(h);
    h.drive(0.4, 11, 4);
    assert.equal(sys.sense.kind, 'none', what);
    assert.equal(sys.visibleDrawCalls, 0, what);
    assert.equal(sys.audio.level, 0, what);
    h.mod.dispose();
  }
});

// ---- smoke

test('7. smoke rises, spreads and thins out, starts at the rear tyres, and never exceeds 72 puffs', async () => {
  const h = rig(), sys = await h.start();
  h.drift(1 / 60 * 6);
  const p = h.car.position, back = rearAxle('sedan')!;
  for (const c of cards(sys.smoke)) assert.ok(Math.hypot(c.x - p.x, c.z - p.z) < Math.hypot(back.back, back.halfWidth) + 2.2);
  const size = (c: Card): number => new Vector3().setFromMatrixScale(c.m).x, before = cards(sys.smoke);
  h.calm(); h.car.velocity.x = h.car.velocity.z = 0;
  for (let i = 0; i < 30; i++) h.frame();
  const after = cards(sys.smoke), ground = p.y;
  assert.equal(after.length, before.length);
  assert.ok(mean(after.map((c) => c.y)) - ground > mean(before.map((c) => c.y)) - ground + 0.3, 'it rises');
  assert.ok(mean(after.map(size)) > mean(before.map(size)) * 1.5, 'it spreads');
  h.drift(5, 16, 7);
  assert.ok(sys.smoke.mesh.count > 40 && sys.smoke.mesh.count <= MAX_SMOKE && MAX_SMOKE === 72);
  assert.ok(cards(sys.smoke).every((c) => c.c > 0 && c.c < 0.5));
  h.mod.dispose();
});

test('8. when the tyres grip again the smoke is gone within its life, and with the marks the draw calls', async () => {
  const h = rig(), sys = await h.start();
  h.drift(1);
  assert.equal(sys.visibleDrawCalls, 2);
  h.calm(); h.car.velocity.x = h.car.velocity.z = 0;
  for (let t = 0; t < SMOKE_LIFE_S[1] + 0.05; t += 1 / 60) h.frame();
  assert.equal(sys.smoke.mesh.visible, false);
  assert.equal(sys.visibleDrawCalls, 1);
  for (let t = 0; t < MARK_FADE_S; t += 1 / 20) h.frame(1 / 20);
  assert.equal(sys.marks.mesh.visible, false);
  assert.equal(sys.visibleDrawCalls, 0);
  assert.equal(sys.root.visible, false);
  assert.deepEqual(sys.alive, { smoke: 0, marks: 0 });
  h.mod.dispose();
});

test('9. rain turns smoke into thin spray, pales the rubber and swaps the squeal for a hiss', async () => {
  const run = async (rain: number, wetness: number) => { const h = rig(), sys = await h.start(); h.env.rain = rain; h.env.wetness = wetness; h.drift(0.8); const r = { smoke: cards(sys.smoke), marks: cards(sys.marks), squeal: h.sound.log.calls.filter((c) => c.param === 'squeal').at(-1)!.value }; h.mod.dispose(); return r; };
  const dry = await run(0, 0);
  assert.ok(dry.smoke.every((c) => c.b === 0) && dry.squeal > 0.05);
  for (const [rain, wetness] of [[1, 1], [1, 0], [0, 1]]) {
    const wet = await run(rain, wetness);
    assert.ok(wet.smoke.length > 0 && wet.smoke.every((c) => c.b === 1), 'colour of spray');
    assert.ok(mean(wet.smoke.map((c) => c.c)) < mean(dry.smoke.map((c) => c.c)) * 0.6);
    assert.ok(Math.max(...wet.marks.map((c) => c.b)) < Math.max(...dry.marks.map((c) => c.b)) * 0.5);
    assert.equal(wet.squeal, 0);
  }
  const d = skidTone(0.8, 12, 0, 0), w = skidTone(0.8, 12, 1, 0);
  assert.ok(w.hiss > d.hiss * 2 && w.hissQ < d.hissQ && w.hissGain > 0.3 && w.squealGain === 0);
});

// ---- marks

test('10. marks lie 2.5 cm above the ground, along the slope, face up, and join without gaps', async () => {
  for (const at of Object.values(STREETS)) {
    const h = rig(at), sys = await h.start(), w = realWorld();
    h.drift(1.2, 10, 3);
    const l = cards(sys.marks);
    assert.ok(l.length > 12);
    for (const c of l) {
      const [x, y, z] = [new Vector3(), new Vector3(), new Vector3()]; c.m.extractBasis(x, y, z);
      const n = w.ground(c.x, c.z)!.normal;
      assert.ok(z.normalize().dot(new Vector3(n.x, n.y, n.z)) > 0.995, 'normal of the ground');
      for (const e of [-0.5, 0.5]) { const p = new Vector3(0, e, 0).applyMatrix4(c.m), over = p.y - w.ground(p.x, p.z)!.y; assert.ok(Math.abs(over - MARK_LIFT_M) < 0.012, 'lift ' + over); }
    }
    // Pieces are laid left, right, left, right. Every end needs a beginning, apart from the two at the front.
    const ends = l.map((c) => new Vector3(0, 0.5, 0).applyMatrix4(c.m)), starts = l.map((c) => new Vector3(0, -0.5, 0).applyMatrix4(c.m));
    assert.ok(ends.filter((e) => !starts.some((s) => s.distanceTo(e) < 0.03)).length <= 2);
    h.mod.dispose();
  }
});

test('11. marks follow both rear tyres up to where they are now, and run out softly', async () => {
  const h = rig(), sys = await h.start();
  h.drift(0.8, 10, 3);
  const ends = cards(sys.marks).map((c) => new Vector3(0, 0.5, 0).applyMatrix4(c.m));
  for (const t of sys.sense.rear) assert.ok(Math.min(...ends.map((e) => Math.hypot(e.x - t.x, e.z - t.z))) < 0.35);
  assert.equal(cards(sys.marks).filter((c) => c.a === 0).length, 2, 'both marks begin with nothing');
  h.calm(); h.drive(0.1, 10);
  assert.ok(cards(sys.marks).filter((c) => c.b === 0).length >= 1, 'and end with nothing');
  h.mod.dispose();
});

test('12. the ring holds 96 pieces; in a long drift the oldest make room', async () => {
  const h = rig(), sys = await h.start();
  h.drift(8, 18, 0.5);
  assert.equal(MAX_MARKS, 96);
  assert.ok(sys.marks.mesh.count > 80 && sys.marks.mesh.count <= 96, String(sys.marks.mesh.count));
  assert.ok(sys.alive.marks <= 96);
  assert.ok(pieceLength(0) > 0 && pieceLength(28) * 48 > 50);
  h.mod.dispose();
});

test('13. a mark fades steadily over 14 seconds', () => {
  assert.equal(MARK_FADE_S, 14);
  assert.equal(markFade(0), 1);
  assert.equal(markFade(14), 0);
  for (let t = 0.5; t <= 14; t += 0.5) assert.ok(markFade(t) < markFade(t - 0.5));
});

test('14. a teleport or another car draws no line across the map', async () => {
  const h = rig(), sys = await h.start(), longest = (): number => Math.max(...cards(sys.marks).map((c) => new Vector3().setFromMatrixScale(c.m).y));
  h.drift(0.5);
  h.car.position.z -= 40; h.seat();
  h.drift(0.5);
  assert.ok(longest() < 2, String(longest()));
  h.drift(1, 11, 4, 0.2);
  assert.ok(longest() < 2.5, 'five frames a second: ' + longest());
  h.mod.dispose();
});

test('15. a scooter leaves one narrow mark, a bus two wide ones', async () => {
  const width = async (archetype: string) => { const h = rig(STREETS.anam, archetype), sys = await h.start(); h.drift(0.6, 9, 2.5); const c = cards(sys.marks), r = { n: c.filter((k) => k.a === 0).length, w: new Vector3().setFromMatrixScale(c[0].m).x }; h.mod.dispose(); return r; };
  const scooter = await width('scooter'), sedan = await width('sedan'), bus = await width('bus');
  assert.equal(scooter.n, 1); assert.equal(sedan.n, 2); assert.equal(bus.n, 2);
  assert.ok(scooter.w < sedan.w && sedan.w < bus.w);
});

// ---- sound

test('16. louder with a harder skid, scaled by master times effects, never above the limit', async () => {
  const h = rig(), sys = await h.start(), was = { ...settings.now };
  const level = (slide: number, side: number): number => { h.feel.state = 'slide'; h.feel.slide = slide; h.drive(0.2, 10, side); return h.sound.out()!.value; };
  try {
    settings.set('master', 1); settings.set('effects', 1);
    const soft = level(0.4, 0), hard = level(1, 6);
    assert.ok(hard > soft && hard <= LOUDEST && soft > 0);
    settings.set('master', 0.5); settings.set('effects', 0.5);
    assert.ok(Math.abs(level(1, 6) - hard * 0.25) < 1e-6);
    settings.set('effects', 0);
    assert.equal(level(1, 6), 0);
    assert.equal(sys.audio.level, 0);
  } finally { settings.set('master', was.master ?? DEFAULTS.master); settings.set('effects', was.effects ?? DEFAULTS.effects); }
  h.mod.dispose();
});

test('17. silence in the same frame on pause, menu, on foot, reset and dispose', async () => {
  const cases: [string, (h: ReturnType<typeof rig>) => void][] = [
    ['paused', (h) => { h.hud.screen = 'paused'; h.frame(); }], ['map', (h) => { h.hud.screen = 'map'; h.frame(); }], ['title', (h) => { h.hud.screen = 'title'; h.frame(); }],
    ['on foot', (h) => { h.me.vehicle = null; h.frame(); }], ['reset', (h) => { h.mod.reset!(1); }], ['dispose', (h) => { h.mod.dispose(); }],
  ];
  for (const [what, act] of cases) for (const fading of [false, true]) {
    const h = rig(); await h.start();
    h.drift(0.3);
    if (fading) { h.calm(); h.drive(1 / 60, 10); }
    const n = h.sound.log.calls.length;
    act(h);
    const last = h.sound.log.calls.slice(n).filter((c) => c.param === 'out');
    assert.deepEqual(last.map((c) => [c.method, c.value, c.time]), [['cancel', 0, h.sound.log.now], ['set', 0, h.sound.log.now]], what + (fading ? ' while fading' : ''));
    h.mod.dispose();
  }
});

test('18. no sound card, or a broken one: the picture stays, nothing throws', async () => {
  const warn = console.warn; console.warn = () => {};
  try {
    for (const [create, state] of [[() => null, 'headless'], [() => { throw new Error('no device'); }, 'failed']] as const) {
      const h = rig(), mod = createDriftFx(h.s, { createContext: create });
      await mod.init();
      h.feel.state = 'slide'; h.feel.slide = 0.8; h.car.velocity.z = -10;
      for (let i = 0; i < 20; i++) { h.car.position.z -= 1 / 6; h.seat(); mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: i }); }
      assert.equal(mod.system!.stats.audio, state);
      assert.ok(mod.system!.smoke.mesh.count > 0);
      mod.dispose();
    }
  } finally { console.warn = warn; }
});

// ---- budget and safety

test('19. at most 2 instanced draw calls, no light, no shadow, no texture, no collider, no draw from the seeded streams', async () => {
  const h = rig(), sys = await h.start(); let most = 0, meshes = 0;
  for (let i = 0; i < 30; i++) { h.drift(0.1); most = Math.max(most, sys.visibleDrawCalls); }
  assert.equal(most, 2);
  assert.equal(MAX_DRAW_CALLS, 2);
  sys.root.traverse((o) => {
    assert.ok(!(o as { isLight?: boolean }).isLight);
    if (!(o instanceof Mesh)) return;
    meshes++;
    assert.ok(o instanceof InstancedMesh && !Array.isArray(o.material) && !o.castShadow && !o.receiveShadow);
    assert.equal(o.material.depthWrite, false);
    for (const v of Object.values(o.material)) assert.ok(!(v as { isTexture?: boolean } | null)?.isTexture);
  });
  assert.equal(meshes, 2);
  assert.equal(sys.stats.pointLights, 0);
  assert.deepEqual(h.changes, [], 'physics is only read');
  const m = createMarkMaterial(); assert.ok(m.polygonOffset && m.polygonOffsetFactor < 0 && m.transparent); m.dispose();
  h.mod.dispose();
});

test('20. on foot 0 draw calls in the same frame; marks that have not faded are back with the driver', async () => {
  const h = rig(), sys = await h.start();
  h.drift(0.8); h.calm();
  h.me.vehicle = null; h.frame();
  assert.equal(sys.visibleDrawCalls, 0);
  assert.equal(sys.alive.smoke, 0);
  for (let i = 0; i < 60; i++) h.frame();
  h.me.vehicle = 2; h.car.velocity.x = h.car.velocity.z = 0; h.frame();
  assert.ok(sys.marks.mesh.visible && !sys.smoke.mesh.visible);
  h.mod.dispose();
});

test('21. nothing is drawn or added farther than 110 m from the camera in plan, whatever the height', async () => {
  const h = rig(), sys = await h.start();
  h.drift(0.8);
  const { x, z } = h.car.position;
  h.camera.position.set(x + CULL_DISTANCE_M + 25, 0, z); h.frame();
  assert.equal(sys.visibleDrawCalls, 0);
  const n = sys.alive;
  for (let i = 0; i < 10; i++) { h.car.position.z -= 0.2; h.seat(); h.frame(); }
  assert.ok(sys.alive.smoke <= n.smoke && sys.alive.marks <= n.marks);
  h.camera.position.set(x, h.car.position.y + 300, z); h.frame();
  assert.ok(sys.marks.mesh.visible, 'height does not count');
  h.mod.dispose();
});

test('22. NaN and Infinity from any side: no exception, nothing broken on screen or in the sound, and the effect comes back', async () => {
  const h = rig(), sys = await h.start(), w = realWorld(), setWorld = (v: WorldQuery): void => { (h.s as { world: WorldQuery }).world = v; };
  for (const v of BAD) {
    const cases: [string, () => void, () => void][] = [
      ['frameDt', () => { h.frame(v); }, () => {}],
      ['alpha', () => { h.mod.frame!.animate!({ frameDt: 1 / 60, alpha: v, tick: 0 }); }, () => {}],
      ['rain', () => { h.env.rain = v; }, () => { h.env.rain = 0; }], ['wetness', () => { h.env.wetness = v; }, () => { h.env.wetness = 0; }], ['night', () => { h.env.night = v; }, () => { h.env.night = 0; }],
      ['camera', () => { h.camera.position.x = v; }, h.look], ['camera turn', () => { h.camera.quaternion.set(v, 0, 0, 1); }, () => { h.camera.quaternion.identity(); }],
      ['position', () => { h.car.position.x = v; }, () => { h.car.position.x = STREETS.anam[0]; h.seat(); }], ['height', () => { h.car.position.y = v; }, h.seat],
      ['velocity', () => { h.car.velocity.z = v; }, () => {}], ['yaw', () => { h.car.yaw = v; }, () => { h.car.yaw = 0; }], ['pitch', () => { h.car.pitch = v; }, () => { h.car.pitch = 0; }], ['roll', () => { h.car.roll = v; }, () => { h.car.roll = 0; }],
      ['slide', () => { h.feel.slide = v; }, () => {}], ['accel', () => { h.feel.accelAhead = v; h.keys.brake = v; }, h.calm], ['airS', () => { h.feel.airS = v; }, () => { h.feel.airS = 0; }],
      ['ground', () => { setWorld({ ...w, ground: () => ({ y: v, normal: { x: v, y: v, z: v }, surface: 'asphalt', placeId: null }) }); }, () => { setWorld(w); }],
      ['normal', () => { setWorld({ ...w, ground: (x, z, y) => { const g = w.ground(x, z, y); return g && { ...g, normal: { x: v, y: v, z: v } }; } }); }, () => { setWorld(w); }],
      ['no ground', () => { setWorld({ ...w, ground: () => null }); }, () => { setWorld(w); }],
      ['sound clock', () => { h.sound.log.now = v; }, () => { h.sound.log.now = 1; }],
      ['archetype', () => { h.car.archetype = 'nothing'; }, () => { h.car.archetype = 'sedan'; }],
      ['no car', () => { h.bodies.delete(2); }, () => { h.bodies.set(2, h.car); }], ['no player', () => { h.bodies.delete(1); }, () => { h.bodies.set(1, h.me); }],
    ];
    for (const [what, spoil, repair] of cases) {
      h.mod.reset!(1); h.drift(0.1);
      spoil();
      for (let i = 0; i < 5; i++) h.frame();
      assertSound(h, sys, what + ' = ' + v);
      repair(); h.car.position.x = STREETS.anam[0]; h.car.position.z = STREETS.anam[1];
      h.drift(0.3);
      assertSound(h, sys, 'after ' + what + ' = ' + v);
      assert.ok(sys.smoke.mesh.count > 0 && sys.marks.mesh.count > 0 && sys.audio.level > 0, 'nothing comes back after ' + what + ' = ' + v);
    }
  }
  for (const v of BAD) for (const t of [skidTone(v, 10, 0, 0), skidTone(1, v, 0, 0), skidTone(1, 10, v, 0), skidTone(1, 10, 0, v)]) assert.ok(Object.values(t).every((n) => Number.isFinite(n) && n >= 0) && t.hiss > 0 && t.squeal > 0 && t.hissQ > 0);
  h.mod.dispose();
});

test('23. reset() clears everything at once and may be repeated; the same drive gives the same picture', async () => {
  const play = async (): Promise<number[]> => { const h = rig(), sys = await h.start(); h.drift(1); const l = [...cards(sys.smoke), ...cards(sys.marks)].flatMap((c) => [c.x, c.y, c.z, c.a, c.b]); h.mod.reset!(1); h.mod.reset!(2); assert.equal(sys.visibleDrawCalls, 0); assert.deepEqual(sys.alive, { smoke: 0, marks: 0 }); h.mod.dispose(); return l; };
  assert.deepEqual(await play(), await play());
});

test('24. dispose() frees geometry, material, instance buffers and sound once, empties the scene, and may be called again', async () => {
  const h = rig(), sys = await h.start(), freed = new Map<object, number>();
  h.drift(0.5);
  for (const b of [sys.smoke, sys.marks]) for (const o of [b.mesh, b.mesh.geometry, b.mesh.material as object]) (o as { addEventListener(k: 'dispose', f: () => void): void }).addEventListener('dispose', () => freed.set(o, (freed.get(o) ?? 0) + 1));
  h.mod.dispose(); h.mod.dispose(); sys.dispose();
  assert.equal(freed.size, 6);
  assert.ok([...freed.values()].every((n) => n === 1));
  const { log } = h.sound;
  assert.deepEqual([log.made, log.closed, log.started, log.stopped], [1, 1, 3, 3]);
  assert.equal(log.disconnected, log.nodes);
  assert.equal(h.scene.children.length, 0);
  assert.equal(h.mod.system, null);
  const n = log.calls.length;
  h.frame(); sys.update(0.1); sys.reset(); h.mod.reset!(1);
  assert.equal(log.calls.length, n);
  assert.equal(sys.stats.disposed, true);
  await h.mod.init(); h.drift(0.3);
  assert.equal(h.mod.system!.visibleDrawCalls, 2, 'it can start again');
  h.mod.dispose();
});

test('25. the real vehicle physics: full braking and a handbrake turn set it off, driving and gentle bends do not', async (t) => {
  const world = { ...testWorld(), buildingAt: () => null }, r = await physicsRig(world), id = r.vehicle('sedan', { x: 0, y: 0, z: 150 }), me = r.entities.get(r.entities.playerId)!, car = r.entities.get(id)!;
  me.vehicle = id;
  const keys: Record<string, number> = {}, hud = emptyHud(), camera = new PerspectiveCamera(); hud.screen = 'playing';
  Object.assign(r.entities, { renderPose: undefined });
  Object.assign(r.services, { scene: new Scene(), camera, hud, input: { value: (k: string) => keys[k] ?? 0 } });
  const mod = createDriftFx(r.services, { createContext: () => null }); await mod.init(); const sys = mod.system!;
  const go = (ticks: number, i: VehicleInput): Record<string, number> => {
    const seen: Record<string, number> = { none: 0, drift: 0, brake: 0 }; keys.brake = i.brake; keys.handbrake = i.handbrake ? 1 : 0;
    r.physics.vehicle(id)!.setInput(i);
    for (let k = 0; k < ticks; k++) { r.step(); camera.position.set(car.position.x, 3, car.position.z + 7); mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: k }); seen[sys.sense.kind]++; }
    return seen;
  };
  go(30, { throttle: 0, brake: 0, steer: 0, handbrake: false });
  const away = go(300, { throttle: 1, brake: 0, steer: 0, handbrake: false }), bend = go(60, { throttle: 0.4, brake: 0, steer: 0.15, handbrake: false });
  assert.deepEqual([away.drift + away.brake, bend.drift + bend.brake], [0, 0]);
  go(30, { throttle: 1, brake: 0, steer: 0, handbrake: false });
  const stop = go(90, { throttle: 0, brake: 1, steer: 0, handbrake: false }), stopMarks = sys.marks.mesh.count;
  mod.reset!(1);
  go(260, { throttle: 1, brake: 0, steer: 0, handbrake: false });
  const turn = go(70, { throttle: 0.6, brake: 0, steer: 1, handbrake: true });
  t.diagnostic('braking ' + JSON.stringify(stop) + ' marks ' + stopMarks + ', handbrake turn ' + JSON.stringify(turn) + ' marks ' + sys.marks.mesh.count + ' smoke ' + sys.smoke.mesh.count);
  assert.ok(stop.brake > 20 && stopMarks > 5);
  assert.ok(turn.drift > 40 && sys.marks.mesh.count > 15 && sys.smoke.mesh.count > 15);
  mod.dispose(); r.dispose();
});

test('26. the wiring patch adds one import and one entry, right after campusLivingFx, and nothing else', () => {
  const lines = readFileSync(new URL('patches/w11_drift_fx_wiring.patch', ROOT), 'utf8').split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('+++ ')), ['+++ b/src/app/modules.ts']);
  const plus = lines.filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)), minus = lines.filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1)), line = "import { createModule as driftFx } from '../places/drift_fx/module.ts';";
  assert.equal(plus.length, 2);
  assert.equal(minus.length, 1);
  assert.equal(plus[0], line);
  assert.equal(plus[1], minus[0].replace('campusLivingFx, ', 'campusLivingFx, driftFx, '));
  assert.ok(lines[lines.indexOf('+' + line) - 1].includes('campus_living_fx/module.ts'));
  // Once the parent has applied it, the list has to hold the same order.
  const modules = readFileSync(new URL('src/app/modules.ts', ROOT), 'utf8');
  if (modules.includes('driftFx')) assert.match(modules, /campusLivingFx, driftFx,/);
});

/** Lamps, beacons, looks and the seat on the tiger: what the picture has to say about them, checked without a renderer. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import { Beams } from '../../src/actors/beams.ts';
import type { Visual } from '../../src/actors/agents.ts';
import { Creatures } from '../../src/actors/creatures.ts';
import { Frustum } from '../../src/actors/lod.ts';
import { difference, drawLook, writeLook } from '../../src/actors/looks.ts';
import { LOOK } from '../../src/actors/look_size.ts';
import { DYES_AT, Dye } from '../../src/actors/person_model.ts';
import { advance, createPerson, holding, resetPerson } from '../../src/actors/person.ts';
import { chooseModel } from '../../src/actors/registry.ts';
import { BEACON_S, Traffic, beaconAt, brakeLamp } from '../../src/actors/traffic.ts';
import type { CarState } from '../../src/actors/traffic.ts';
import { readVehicle } from '../../src/actors/vehicle_model.ts';
import type { VehicleModel } from '../../src/actors/vehicle_model.ts';
import { loadGlb, movesOf } from './load.ts';

const model = async (key: string, dir = 'vehicles'): Promise<VehicleModel> => { const files = await Promise.all([0, 1, 2].map((i) => loadGlb('actors/' + dir + '/' + key + '.lod' + i + '.glb'))); return readVehicle(files.map((f) => f.scene), chooseModel(key as never, { has: (id) => id.endsWith('.' + key) })!.format, 2, (i) => i); };

test('a beacon alternates between red and blue and flashes less than three times a second', () => {
  let flashes = 0, red = 0, blue = 0, before = 0; const n = 6000, seconds = BEACON_S * 20; for (let i = 0; i < n; i++) { const v = beaconAt((i / n) * seconds), a = Math.abs(v); assert.ok(a <= 1); if (a > 0.5 && before <= 0.5) flashes++; before = a; if (v > 0.5) red++; if (v < -0.5) blue++; }
  assert.ok(flashes / seconds < 3, flashes / seconds + ' flashes a second'); assert.ok(flashes / seconds > 1.5); assert.ok(red > 0 && Math.abs(red - blue) < red * 0.1, red + ' against ' + blue);
});
test('the brake lamps follow the pedal that really brakes', () => {
  assert.equal(brakeLamp(8, 0, 0.7), 0.7); assert.equal(brakeLamp(8, 1, 0), 0); assert.equal(brakeLamp(-3, 0, 1), 0, 'the brake pedal drives backwards'); assert.equal(brakeLamp(-3, 0.6, 0), 0.6); assert.equal(brakeLamp(0, 0, 0), 1, 'held at a standstill'); assert.equal(brakeLamp(0, 0.5, 0), 0); assert.equal(brakeLamp(0, 0, 1), 0, 'about to reverse');
});
test('blinkers, reversing lamps, beacons and the sign on a taxi are found where they are', async () => {
  const [sedan, bus, van, cart, taxi] = await Promise.all([model('sedan'), model('bus'), model('ambulance', 'vehicles-special'), model('patrolCart', 'vehicles-special'), model('taxi')]);
  for (const [name, m] of Object.entries({ sedan, bus, van, cart })) for (const [side, list] of [[-1, m.spots.left], [1, m.spots.right]] as const) { assert.deepEqual(list.map((p) => Math.sign(p.z)).sort(), [-1, 1], name + ' blinks in front and behind'); for (const p of list) { assert.equal(Math.sign(p.x), side, name); assert.ok(Math.abs(p.z) > m.span * 0.3, name + ' blinks in the middle, at ' + p.z.toFixed(2)); } }
  assert.equal(sedan.spots.frontSignals, false); assert.equal(bus.spots.frontSignals, true); assert.equal(sedan.spots.reverse.length, 2); assert.ok(sedan.spots.reverse.every((p) => p.z > 2)); for (const p of sedan.tailLamps) assert.ok(Math.abs(p.x) > 0.6 && p.z > 2);
  for (const m of [van, cart]) { assert.ok(m.spots.beacon.some((p) => p.x < 0) && m.spots.beacon.some((p) => p.x > 0)); for (const p of m.spots.beacon) assert.ok(p.y > 1.7, 'on the roof, not in the grille: ' + p.y); } assert.ok(taxi.spots.sign && taxi.spots.sign.y > 1.4); assert.equal(sedan.spots.sign, null);
});

/** Beams alone, with cars that only have what the lamps need. */
async function street() {
  const m = await model('ambulance', 'vehicles-special'), scene = new Scene(), camera = new PerspectiveCamera(60, 1.6, 0.1, 500); camera.position.set(0, 3, 30); camera.updateMatrixWorld(); const environment = { night: 1, rain: 0, wetness: 0 }, traffic = new Traffic(scene), beams = new Beams({ scene, camera, environment } as never, traffic);
  const car = (id: number, z: number): { v: Visual; c: CarState } => ({ v: { id, key: 'ambulance', x: 0, y: 0, z, yaw: 0, pitch: 0, roll: 0, distance: 30 - z, age: 1 } as Visual, c: { kit: { model: m }, head: 1, tail: 1, brake: 0, reverse: 0, blinkL: 0, blinkR: 0, beacon: 0, dive: 0, sway: 0 } as unknown as CarState });
  const run = (cars: readonly { v: Visual; c: CarState }[], n: number, each?: () => void): void => { for (let i = 0; i < n; i++) { beams.begin(); for (const q of cars) beams.car(q.v, q.c, false); beams.end(1 / 60); each?.(); } }; return { beams, car, run, environment, camera };
}
test('a lamp never jumps between vehicles or from headlamp to beacon, also by day', async () => {
  const g = await street(), cars = [0, 1, 2, 3, 4].map((i) => g.car(i + 1, 10 - i * 8)); g.run(cars, 60); const owners = (): number[] => g.beams.lamps().slice(1).filter((l) => l.power > 0.5).map((l) => l.owner).sort(); assert.deepEqual(owners(), [1, 2, 3, 4], 'the four nearest are lit');
  // The nearest one switches its beacon on.
  const last = g.beams.lamps()[4]!; let was = { x: last.light.position.x, y: last.light.position.y, z: last.light.position.z, role: last.role, lit: last.light.intensity }; cars[0]!.c.beacon = 1;
  g.run(cars, 90, () => { const p = last.light.position, moved = Math.hypot(p.x - was.x, p.y - was.y, p.z - was.z) > 0.5 || last.role !== was.role; if (moved) assert.ok(was.lit < 2200 * 0.03, 'moved while shining at ' + was.lit.toFixed(0) + ' cd'); was = { x: p.x, y: p.y, z: p.z, role: last.role, lit: last.light.intensity }; });
  assert.equal(last.role, 2); assert.equal(last.owner, 1); assert.deepEqual(owners(), [1, 1, 2, 3], 'three headlamps and the beacon'); assert.equal(g.beams.lamps().length, 5);
  for (const q of cars) q.c.head = q.c.tail = 0; g.environment.night = 0; g.run(cars, 60); assert.equal(last.role, 2, 'a beacon needs no headlamps'); assert.ok(last.light.intensity > 50); cars[0]!.c.beacon = 0; g.run(cars, 60); assert.ok(last.light.intensity < 1, 'and goes out');
});
test('stars and streaks stay inside their pools, and what is behind the camera takes no place', async () => {
  const g = await street(); g.environment.wetness = 1; const cars = Array.from({ length: 150 }, (_, i) => { const q = g.car(i + 1, 20 - i * 0.6); q.v.yaw = Math.PI; q.c.brake = q.c.blinkL = q.c.blinkR = q.c.reverse = q.c.beacon = 1; return q; }); g.run(cars, 1); const full = g.beams.counts(); assert.ok(full.glows <= 480 && full.patches <= 200, JSON.stringify(full)); assert.ok(full.glows > 300 && full.patches > 100, 'the street is lit: ' + JSON.stringify(full));
  const one = [cars[0]!]; g.run(one, 1); const wet = g.beams.counts(); g.environment.wetness = 0; g.run(one, 1); const dry = g.beams.counts(); assert.equal(dry.glows, wet.glows); assert.ok(dry.glows >= 6 && wet.patches >= dry.patches + 4, 'only a wet road mirrors the lamps: ' + JSON.stringify([wet, dry]));
  const behind = g.car(900, 60); g.run([behind], 1); assert.equal(g.beams.counts().glows, 0);
});

test('a lamp fades out without flaring up, and what has no lamps throws no light', async () => {
  const g = await street(), q = g.car(1, 10), bare = g.car(2, 12); q.c = { ...q.c, kit: { model: { ...q.c.kit!.model, twoWheeler: true } } } as unknown as CarState; bare.c = { ...bare.c, brake: 1, kit: { model: { ...bare.c.kit!.model, headlamps: [], tailLamps: [] } } } as unknown as CarState; g.run([q], 60);
  const lit = (): number => g.beams.lamps().reduce((n, l) => n + l.light.intensity, 0); let last = lit(); assert.ok(last > 1000); g.run([], 60, () => { const now = lit(); assert.ok(now <= last + 1e-6, last.toFixed(0) + ' to ' + now.toFixed(0)); last = now; }); assert.ok(last < 5); g.run([bare], 60); assert.ok(lit() < 5); assert.deepEqual(g.beams.counts(), { glows: 0, patches: 0 });
});

test('a down coat is a coat of its own, and its mark does not touch the colours', () => {
  const coats = Array.from({ length: 4000 }, (_, i) => drawLook(i % 2 ? 'studentA' : 'studentB', i / 4000)).filter((l) => l.top === 'top.coat'), down = coats.filter((l) => l.quilt); assert.ok(down.length > coats.length * 0.35 && down.length < coats.length * 0.7, down.length + ' of ' + coats.length); assert.ok(Array.from({ length: 500 }, (_, i) => drawLook('studentA', i / 500)).every((l) => !l.quilt || l.top === 'top.coat'));
  const a = down[0]!, b = { ...a, quilt: false }; assert.equal(difference(a, b), 1); assert.equal(difference(a, { ...a }), 0);
  const parts = [a.top, a.bottom, a.shoes, a.hair, 'head', 'hands', 'eyes', 'lash', 'legs', 'feet', 'watch', 'headphones', a.bag, a.glasses].filter(Boolean), x = new Uint32Array(LOOK), y = new Uint32Array(LOOK); writeLook(a, parts, x, 0); writeLook(b, parts, y, 0); const at = DYES_AT + Dye.Top; assert.equal(x[at]! >>> 24, 1); assert.equal(y[at]! >>> 24, 0); assert.equal(x[at]! & 0xffffff, y[at]! & 0xffffff);
});
test('students of the campus wear what is worn there', () => {
  const n = 6000, all = Array.from({ length: n }, (_, i) => drawLook(['studentA', 'studentB', 'studentC', 'studentD'][i % 4]!, (i * 0.61803) % 1)), share = (f: (l: (typeof all)[number]) => boolean): number => all.filter(f).length / n, near = (what: string, v: number, low: number, high: number): void => { assert.ok(v > low && v < high, what + ' ' + v.toFixed(3)); };
  near('jackets', share((l) => l.top === 'top.varsity'), 0.18, 0.30); near('hoodies', share((l) => l.top === 'top.hoodie'), 0.16, 0.28); near('backpacks', share((l) => l.bag === 'bag.back'), 0.42, 0.58); near('glasses', share((l) => l.glasses !== ''), 0.3, 0.46); near('headphones', share((l) => l.headphones), 0.13, 0.25);
  const jackets = all.filter((l) => l.top === 'top.varsity'), crimson = jackets.filter((l) => { const c = l.dye[Dye.Top]!; return (c >> 16 & 255) > 1.6 * (c >> 8 & 255); }).length / jackets.length; near('crimson among the jackets', crimson, 0.4, 0.7);
});
test('things appear in the hand half way through the movement', async () => {
  const { moves } = await movesOf('actors/crowd/crowd_m.lod0.glb'), p = createPerson(), v = { speed: 1.4, moved: 1.4 / 60, age: 1, flags: 1, behaviour: 16, downedS: 0, fromSim: true } as Visual; resetPerson(p, 0.1, 0.3); for (let i = 0; i < 60; i++) advance(p, v, moves, 0, 1 / 60); assert.equal(holding(p), 'walk'); v.flags |= 256; const seen: string[] = []; for (let i = 0; i < 60; i++) { advance(p, v, moves, 0, 1 / 60); seen.push(holding(p)); }
  const first = seen.indexOf('umbrella'); assert.ok(first > 8 && first < 20, 'after ' + first + ' frames'); assert.ok(seen.slice(first).every((m) => m === 'umbrella')); v.behaviour = 20; v.flags = 1 | 2; v.speed = 3.7; advance(p, v, moves, 0, 1 / 60); assert.equal(p.move, 'dodge', 'a scare does not wait');
  // The scare comes while the umbrella is still on its way: it never shows.
  resetPerson(p, 0.1, 0.3); v.flags = 1; v.behaviour = 16; v.speed = 1.4; for (let i = 0; i < 60; i++) advance(p, v, moves, 0, 1 / 60); v.flags = 1 | 256; for (let i = 0; i < 4; i++) advance(p, v, moves, 0, 1 / 60); assert.equal(p.move, 'umbrella'); v.behaviour = 20; v.flags = 1 | 2; v.speed = 3.7; const after: string[] = []; for (let i = 0; i < 20; i++) { advance(p, v, moves, 0, 1 / 60); after.push(holding(p)); } assert.deepEqual([...new Set(after)], ['walk', 'dodge']);
  p.stare = 1; for (let i = 0; i < 90; i++) advance(p, v, moves, 0, 1 / 60); assert.equal(p.stare, 0, 'interest fades far away as well');
});
test('the seat of the tiger moves with its back, off the screen as well', async () => {
  const files = await Promise.all([0, 1, 2].map((i) => loadGlb('actors/creatures/tiger.lod' + i + '.glb'))), creatures = new Creatures(new Scene()), camera = new PerspectiveCamera(60, 1.6, 0.1, 500), frustum = new Frustum(), at = new Vector3(); creatures.add('tiger', files);
  const v = { key: 'tiger', x: 3, y: 1, z: -4, yaw: 0.7, pitch: 0, roll: 0, distance: 5, speed: 15 } as Visual; creatures.enter(v); assert.equal(creatures.saddle(v, at), false, 'nothing is loaded yet');
  const ride = (n: number, look: number): { low: number; high: number; step: number } => { camera.position.set(3, 2, 4); camera.rotation.set(0, look, 0); camera.updateMatrixWorld(); frustum.set(camera); let low = 9, high = -9, step = 0, last = NaN; for (let i = 0; i < n; i++) { v.x += 0.2; creatures.place(v, 1 / 60, true, false, false, frustum); assert.ok(creatures.saddle(v, at)); assert.ok(Math.hypot(at.x - v.x, at.z - v.z) < 0.2, 'beside the animal'); low = Math.min(low, at.y); high = Math.max(high, at.y); if (!Number.isNaN(last)) step = Math.max(step, Math.abs(at.y - last)); last = at.y; } return { low, high, step }; };
  ride(20, 0); const seen = ride(60, 0), unseen = ride(60, Math.PI); for (const r of [seen, unseen]) { assert.ok(r.high - r.low > 0.12, 'the back rises ' + (r.high - r.low).toFixed(2) + ' m'); assert.ok(r.low > 1.8 && r.high < 2.25); assert.ok(r.step < 0.12, 'largest step ' + r.step.toFixed(3)); } creatures.dispose();
});

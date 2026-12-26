import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { Group, PerspectiveCamera, PointLight, RenderTarget, Scene, Texture } from 'three/webgpu';
import type { Node, Object3D, WebGPURenderer } from 'three/webgpu';
import { float, vec3 } from 'three/tsl';
import { createEnvironment } from '../../src/app/environment.ts';
import type { EnvironmentPort } from '../../src/contracts/environment.ts';
import * as ambient from '../../src/render/ambient.ts';
import * as lamps from '../../src/render/lamps.ts';
import type { LampRecord } from '../../src/render/lamps.ts';
import * as sky from '../../src/render/sky.ts';
import { U } from '../../src/render/uniforms.ts';
import * as weather from '../../src/render/weather.ts';

setFlagsFromString('--expose-gc'); const gc = runInNewContext('gc') as () => void;
const FRAME = 1 / 60;
const numbers = (k: ReturnType<typeof sky.skyState>): number[] => [...k.sun.toArray(), ...k.bounce.toArray(), ...k.fill.toArray(), ...k.fog.toArray(), k.exposure, k.sky, k.fogDensity];

// ---- sky and sun

test('no light jumps between two frames of a whole day, dry or wet', () => {
  const { port } = createEnvironment();
  for (const rain of [0, 0.5, 1]) {
    let before: number[] | null = null;
    for (let i = 0; i <= 1440 * 60; i++) {
      port.setClock(i / 60); const now = numbers(sky.skyState(port.sunDirection.y, port.night, rain)); assert.ok(now.every((v) => Number.isFinite(v) && v >= 0), 'minute ' + i / 60);
      if (before) for (const [k, v] of now.entries()) assert.ok(Math.abs(v - before[k]!) < 0.004, 'value ' + k + ' jumps by ' + Math.abs(v - before[k]!) + ' at minute ' + i / 60 + ', rain ' + rain); before = now;
    }
  }
});
test('sun and moon are both dark while the light changes direction, and the moon is up at night', () => {
  const total = (up: number, night: number): number => { const { sun } = sky.skyState(up, night, 0); return sun.r + sun.g + sun.b; };
  assert.ok(total(-0.0199, 0.42) < 1e-3); assert.ok(total(-0.0201, 0.42) < 1e-3); assert.ok(Math.abs(total(-0.3, 1) - 0.068) < 1e-6);
});
test('values that are not numbers or out of range never reach the picture', () => {
  for (const up of [NaN, Infinity, -Infinity, -3, 0.5]) for (const night of [NaN, -3, 0, 2, Infinity]) for (const rain of [NaN, -2, 0, 3, Infinity]) assert.ok(numbers(sky.skyState(up, night, rain)).every((v) => Number.isFinite(v) && v >= 0), [up, night, rain].join());
  assert.deepEqual(numbers(sky.skyState(0.5, 0, 3)), numbers(sky.skyState(0.5, 0, 1))); assert.deepEqual(numbers(sky.skyState(0.5, 2, 0)), numbers(sky.skyState(0.5, 1, 0)));
  for (const s of [sky.setWeights(NaN, 0.5, 0), sky.setWeights(700, NaN, 0), sky.setWeights(700, 0.5, NaN)]) assert.ok(s.toArray().every(Number.isFinite), s.toArray().join());
});
test('a result that is passed in is filled again without a trace of the last one', () => {
  const kept = sky.blankSky(), { sun } = kept; for (const [up, night, rain] of [[0.6, 0, 0], [-0.4, 1, 1], [0.05, 0.3, 0.4]] as const) { assert.equal(sky.skyState(up, night, rain, kept), kept); assert.equal(kept.sun, sun); assert.deepEqual(numbers(kept), numbers(sky.skyState(up, night, rain))); }
});

// ---- the stored picture of the sky

const at = (up: number, rain = 0, night = 0, clock = 1000) => ({ up, rain, night, clock });
test('the light picture follows dusk and rain in small steps and rests at night', () => {
  assert.equal(sky.outdated(at(0.05), at(0.048), 60), true, 'low sun'); assert.equal(sky.outdated(at(0.5), at(0.498), 60), false, 'high sun'); assert.equal(sky.outdated(at(0.5), at(0.493), 60), true);
  assert.equal(sky.outdated(at(0.5, 0.1), at(0.5, 0.115), 60), true, 'rain sets in'); assert.equal(sky.outdated(at(0.5, 0.75), at(0.5, 1), 60), false, 'nothing but cloud is left');
  assert.equal(sky.outdated(at(0.05), at(0.048), 1), false, 'small steps wait a few frames'); assert.equal(sky.outdated(at(0.05), at(0.5), 1), true, 'a new hour does not');
  assert.equal(sky.outdated(at(-0.3, 0, 1, 1300), at(-0.6, 0, 1, 1400), 9999), false, 'the night looks the same all night'); assert.equal(sky.outdated(at(NaN), at(0.5), 1), true);
});
interface Model { cloudSpeed: { value: number }; sunPosition: { value: { y: number } }; _noiseTexture: { dispose(): void } }
interface Inside { pmrem: { fromScene(...a: unknown[]): RenderTarget; dispose(): void }; model: Model; forLight: Model; box: { geometry: { addEventListener(t: 'dispose', f: () => void): void }; material: { addEventListener(t: 'dispose', f: () => void): void } }; target: RenderTarget | null }
/** The sky without a graphics card: pictures are counted and stay empty. */
const studio = (): { sky: sky.Sky; inside: Inside; drawn: () => number; target: RenderTarget } => { const s = new sky.Sky({} as WebGPURenderer), inside = s as unknown as Inside, target = new RenderTarget(4, 4); let n = 0; inside.pmrem.fromScene = () => { n++; return target; }; return { sky: s, inside, drawn: () => n, target }; };
test('a frame without a sun keeps the last good picture', () => {
  const s = studio(), { port } = createEnvironment(); s.sky.update(port, true); assert.equal(s.drawn(), 1); const y = s.inside.forLight.sunPosition.value.y;
  s.sky.update({ ...port, sunDirection: { x: NaN, y: NaN, z: NaN }, night: NaN, rain: 0, clockMinutes: 1030 } as EnvironmentPort, true); assert.equal(s.drawn(), 1); assert.equal(s.inside.forLight.sunPosition.value.y, y); s.sky.dispose();
});
test('clouds stand still in the light picture and drift in the sky', () => { const s = studio(); assert.equal(s.inside.forLight.cloudSpeed.value, 0); assert.ok(s.inside.model.cloudSpeed.value > 0); });
test('the sky frees everything it made', () => {
  const s = studio(), gone: string[] = [], { port } = createEnvironment(); s.sky.update(port, true); const box = s.inside.box as Inside['box'] | undefined; assert.ok(box, 'the box is kept to be freed');
  box.geometry.addEventListener('dispose', () => { gone.push('geometry'); }); box.material.addEventListener('dispose', () => { gone.push('material'); }); s.target.addEventListener('dispose', () => { gone.push('picture'); });
  for (const [name, m] of [['noise', s.inside.model], ['noise for light', s.inside.forLight]] as const) { const free = m._noiseTexture.dispose.bind(m._noiseTexture); m._noiseTexture.dispose = () => { gone.push(name); free(); }; }
  s.sky.dispose(); assert.deepEqual(gone.sort(), ['geometry', 'material', 'noise', 'noise for light', 'picture']); assert.throws(() => ambient.skyLight(vec3(0, 1, 0) as never, float(1) as never), /before it exists/); s.sky.dispose();
});
const reader = (): { value: Texture } => { const found: Node[] = []; (ambient.skyLight(vec3(0, 1, 0) as never, float(1) as never) as unknown as Node).traverse((n) => { if ((n as unknown as { type: string }).type === 'PMREMNode') found.push(n); }); return found[0] as unknown as { value: Texture }; };
test('materials in use get a new sky picture, and materials that are gone are not kept', async () => {
  const [a, b] = [new Texture(), new Texture()]; ambient.setSkyMap(a); const used = reader(), left = Array.from({ length: 200 }, () => new WeakRef(reader()));
  for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, 0)); gc(); } assert.ok(left.filter((r) => r.deref()).length < 5); ambient.setSkyMap(b); assert.equal(used.value, b);
});

// ---- street lamps

const lamp = (x: number, z: number, intensity = 100, kind: LampRecord['kind'] = 'street'): LampRecord => ({ x, y: 5, z, colour: [1, 0.8, 0.6], intensity, range: 20, kind });
const street = (records = [lamp(0, -10), lamp(5, -20)], count = 4) => {
  const scene = new Scene(), chunk = new Group(), camera = new PerspectiveCamera(), l = new lamps.Lamps(scene, count); chunk.name = 'city 0 0'; chunk.userData.lamps = records; camera.position.set(0, 2, 0); camera.updateMatrixWorld();
  const pool = scene.children[0]!.children as PointLight[], groups: Object3D[] = [chunk]; let baked = false; const isBaked = (): boolean => baked;
  return { scene, camera, l, pool, groups, bake: (v: boolean) => { baked = v; }, run: (n: number, night: number, dt = FRAME) => { for (let i = 0; i < n; i++) l.update(groups, isBaked, camera, night, dt); }, light: () => pool.map((p) => Math.round(p.intensity)) };
};
test('lamps come on at dusk and go out at dawn for someone who stands still', () => {
  const s = street(); s.run(120, 0); assert.equal(s.l.lit, 0); for (let i = 0; i <= 300; i++) s.run(1, i / 300); s.run(300, 1); assert.deepEqual(s.light(), [80, 80, 0, 0]);
  for (let i = 300; i >= 0; i--) s.run(1, i / 300); s.run(300, 0); assert.equal(s.l.lit, 0, 'by day no lamp costs anything'); assert.ok(s.pool.every((p) => p.intensity === 0));
});
test('one bad frame does not put the lamps out', () => {
  for (const dt of [NaN, -1, Infinity, 5]) { const s = street(); s.run(300, 1); s.run(1, 1, dt); assert.ok(s.pool.every((p) => p.intensity >= 0 && p.intensity <= 80.01), 'dt ' + dt); s.run(300, 1); assert.deepEqual(s.light(), [80, 80, 0, 0], 'dt ' + dt); }
  const night = street(); night.run(300, 1); night.run(60, NaN); assert.deepEqual(night.light(), [80, 80, 0, 0]);
  const lost = street(); lost.camera.position.x = NaN; lost.camera.updateMatrixWorld(); lost.run(1, 1); lost.camera.position.x = 0; lost.camera.updateMatrixWorld(); lost.run(300, 1); assert.deepEqual(lost.light(), [80, 80, 0, 0]);
  const odd = street([lamp(0, -10, NaN), lamp(5, -20)]); odd.run(300, 1); assert.deepEqual(odd.light().sort((a, b) => b - a), [80, 0, 0, 0]);
  const good = lamp(5, -20); assert.deepEqual(lamps.rank([lamp(0, -10, NaN), good], 0, 2, 0, 0, -1, 1, 110), [good], 'a broken record takes no place');
});
test('a drive at night keeps the same lights in the scene, and none moves while it shines', () => {
  const s = street(Array.from({ length: 60 }, (_, i) => lamp(i % 2 ? 8 : -8, -i * 12)), 8), same = [...s.pool]; let moved = 0; s.run(120, 1);
  for (let i = 0; i < 1500; i++) { const was = s.pool.map((p) => [p.position.z, p.intensity] as const); s.camera.position.z -= 0.4; s.camera.updateMatrixWorld(); s.run(1, 1); for (const [k, p] of s.pool.entries()) if (p.position.z !== was[k]![0]) { moved++; assert.ok(was[k]![1] <= 0.02, 'a lit lamp jumps'); } }
  assert.ok(moved > 20); assert.deepEqual(s.pool, same); assert.equal(s.scene.children.length, 1); s.l.dispose(); assert.equal(s.scene.children.length, 0);
});
test('lamps of a street hand over when its light is baked, and back', () => { const s = street(); s.run(300, 1); s.bake(true); s.run(300, 1); assert.equal(s.l.lit, 0); s.bake(false); s.run(300, 1); assert.equal(s.l.lit, 2); s.groups.length = 0; s.run(300, 1); assert.equal(s.l.lit, 0); });
test('the best lamps are the same as after sorting all of them', () => {
  let seed = 7; const next = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647, all = Array.from({ length: 400 }, () => lamp(next() * 300 - 150, next() * 300 - 150, 20 + Math.floor(next() * 4) * 50));
  const score = (l: LampRecord): number => l.intensity / (25 + (l.x - 3) ** 2 + (l.y - 2) ** 2 + (l.z - 4) ** 2), seen = all.filter((l) => { const d = Math.hypot(l.x - 3, l.y - 2, l.z - 4); return d <= 130 && (d < 26 || -(l.z - 4) / d > -0.2); }).sort((a, b) => score(b) - score(a));
  const kept: LampRecord[] = [lamp(0, 0)]; for (const limit of [1, 32, 192, 1000]) { assert.deepEqual(lamps.rank(all, 3, 2, 4, 0, -1, limit, 110), seen.slice(0, limit)); assert.equal(lamps.rank(all, 3, 2, 4, 0, -1, limit, 110, kept), kept); assert.deepEqual(kept, seen.slice(0, limit)); } assert.deepEqual(lamps.rank(all, 3, 2, 4, 0, -1, 0, 110), []);
});
test('lamps make next to no garbage while nothing changes', () => {
  const s = street([], 128); s.groups.splice(0, 1, ...Array.from({ length: 49 }, (_, i) => { const g = new Group(); g.name = 'city ' + i; g.userData.lamps = Array.from({ length: 60 }, (_, j) => lamp(i, -i - j)); return g; })); s.run(20000, 1);
  // The middle of several short rounds: one of them may meet the garbage collector or the compiler.
  const rounds = Array.from({ length: 9 }, () => { gc(); const before = process.memoryUsage().heapUsed; s.run(400, 1); return (process.memoryUsage().heapUsed - before) / 400; }).sort((a, b) => a - b); assert.ok(rounds[4]! < 1000, rounds.join(' ') + ' bytes per frame');
});

// ---- rain

test('the rain starts over without a visible seam', () => {
  const whole = (metres: number, box: number): void => { assert.ok(Math.abs(metres / box - Math.round(metres / box)) < 1e-6, metres + ' m in a box of ' + box); }, { RAIN_BOX: box, RAIN_DRIFT: drift, RAIN_LOOP_S: loop, RAIN_SPEED: speed } = weather;
  whole(drift[0] * loop, box[0]); whole(drift[1] * loop, box[2]); for (let i = 0; i < speed.steps; i++) whole((speed.least + i * speed.step) * loop, box[1]); assert.ok(speed.least + speed.steps * speed.step <= 9.81, 'drops fall 8 to 10 m/s');
  const r = new weather.Rain(() => vec3(1, 1, 1) as never), clock = (r as unknown as { now: { value: number; update(f: object): void } }).now, was = U.time.value; U.time.value = loop * 3 + 5; clock.update({}); assert.ok(Math.abs(clock.value - 5) < 1e-6); U.time.value = was; r.amount = 0; assert.equal(r.visible, false); r.amount = 0.5; assert.equal(r.visible, true); r.amount = NaN; assert.equal(r.visible, false); r.dispose();
});

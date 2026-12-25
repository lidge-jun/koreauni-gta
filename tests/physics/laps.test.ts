import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { Vec3 } from '../../src/contracts/math.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { Builder } from '../../src/city/core/geo.ts';
import { buildStairs } from '../../src/city/ground/markings.ts';
import { buildGround, chunkOrigin, NEAR } from '../../src/city/ground/mesh.ts';
import { cityWorld, straights } from './city.ts';
import type { Rig } from './fixture.ts';
import { COAST, rig, STILL } from './fixture.ts';

const world = cityWorld(), wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const at = (x: number, z: number): Vec3 => ({ x, y: world.terrainHeight(x, z), z });
const index = new CityIndex(cityData(world, []));
/** The raised sidewalks and stairs that the city lane adds near the camera, for every chunk along a path. */
function addWalkways(r: Rig, path: readonly Vec3[]): number {
  const keys = new Set<string>(); let triangles = 0;
  for (let i = 1; i < path.length; i++) for (let k = 0; k <= 8; k++) for (const [dx, dz] of [[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12]]) keys.add(chunkOf(path[i - 1].x + ((path[i].x - path[i - 1].x) * k) / 8 + dx, path[i - 1].z + ((path[i].z - path[i - 1].z) * k) / 8 + dz));
  for (const key of keys) {
    const [cx, cz] = key.split('_').map(Number), b = new Builder(chunkOrigin(index, cx, cz), true), walk = { vertices: [] as number[], indices: [] as number[] };
    buildGround(index, cx, cz, b, NEAR, walk); buildStairs(index, key as `${number}_${number}`, b, walk);
    if (walk.indices.length) { r.physics.addStatic(`city ${key}`, { shape: 'trimesh', vertices: new Float32Array(walk.vertices), indices: new Uint32Array(walk.indices) }, { x: 0, y: 0, z: 0 }, 0, 'sidewalk'); triangles += walk.indices.length / 3; }
  }
  return triangles;
}
interface Mount { r: Rig; id: number; pos: () => Vec3; vel: () => Readonly<Vec3>; yaw: () => number; thrown: () => boolean; airborne: () => boolean; steer(dir: number, fast: number, slow: boolean): void; stop(): void; jump(dir: number): void; place(p: Vec3, yaw: number): void; /** Holds a slide through a bend until the charge is worth releasing. */ slide(dir: number, on: boolean): boolean }
async function mountOf(kind: string): Promise<Mount> {
  const r = await rig(world), me = r.entities.playerId, start = at(0, 0);
  if (['tiger', 'officeChair', 'skates'].includes(kind)) {
    const id = kind === 'skates' ? me : r.entities.spawn(kind === 'tiger' ? EntityKind.Animal : EntityKind.Prop, { archetype: kind }), c = r.physics.createCharacter(id, start, 0) as NonNullable<ReturnType<typeof r.physics.character>>, e = r.entities.get(id)!;
    if (kind === 'skates') c.setProfile('skate'); else { r.entities.get(me)!.vehicle = id; r.entities.get(me)!.authority = 'script'; }
    const go = (dir: number, sprint: boolean, jump = false) => c.setInput({ ...STILL, moveX: -Math.sin(dir), moveZ: -Math.cos(dir), sprint, jump });
    return { r, id, pos: () => e.position, vel: () => c.velocity, yaw: () => e.yaw, thrown: () => c.thrown !== null, airborne: () => !c.grounded,
      steer(dir, fast) { const v = Math.hypot(c.velocity.x, c.velocity.z); if (v > fast + 2 && kind !== 'tiger') c.setInput({ ...STILL, moveX: -Math.sin(dir) * 0.7, moveZ: -Math.cos(dir) * 0.7, crouch: kind === 'officeChair' }); else go(dir, fast > (kind === 'tiger' ? 11 : 6)); },
      stop() { const v = c.velocity, h = Math.hypot(v.x, v.z) || 1; c.setInput(kind === 'tiger' ? STILL : { ...STILL, moveX: -v.x / h, moveZ: -v.z / h, crouch: true }); }, jump(dir) { go(dir, true, true); }, place(p, yaw) { c.teleport(p, yaw); }, slide: () => false };
  }
  const id = r.vehicle(kind, start, 0), v = r.physics.vehicle(id)!, e = r.entities.get(id)!; r.entities.get(me)!.vehicle = id; r.entities.get(me)!.authority = 'script';
  return { r, id, pos: () => e.position, vel: () => e.velocity, yaw: () => e.yaw, thrown: () => v.thrown !== null, airborne: () => v.feel.airS > 0.05,
    steer(dir, fast) { const off = wrap(dir - e.yaw), over = v.speed - fast; v.setInput({ throttle: over < 0 ? Math.min(1, -over * 0.6 + 0.15) : 0, brake: over > 1 ? Math.min(1, over * 0.25) : 0, steer: Math.max(-1, Math.min(1, -off * 2.2)), handbrake: false }); },
    stop() { v.setInput({ ...COAST, brake: v.speed > 0.2 ? 1 : 0 }); }, jump() { v.setInput({ ...COAST, throttle: 1, hop: true }); }, place(p, yaw) { v.teleport(p, yaw); v.setInput(COAST); },
    slide(dir, on) { const off = wrap(dir - e.yaw), hold = on ? v.feel.charge < 0.9 && off * v.wheels[0].steer > -0.05 && Math.abs(off) > 0.04 : Math.abs(off) > (kind === 'kickboard' ? 0.3 : 0.16) && v.feel.surge < 0.25; if (hold) v.setInput({ throttle: 1, brake: 0, steer: -Math.sign(off), handbrake: true }); return hold; } };
}
/** Points every 3 m along a polyline. */
const resample = (p: readonly Vec3[]): Vec3[] => { const out = [p[0]]; let rest = 3; for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], l = Math.hypot(b.x - a.x, b.z - a.z); let d = rest; while (d <= l) { out.push(at(a.x + ((b.x - a.x) * d) / l, a.z + ((b.z - a.z) * d) / l)); d += 3; } rest = d - l; } return out; };
interface Lap { kind: string; metres: number; seconds: number; average: number; top: number; radius: number; jumpM: number; stopS: number; stopM: number; falls: number; air: number; crashes: number; rescued: number; finished: boolean; shareFast: number; trouble: string[] }

async function lap(kind: string, route: readonly Vec3[], most: number, side: number, surface?: 'ice', skilled = false): Promise<Lap> {
  const m = await mountOf(kind), { r } = m, path = resample(route); let length = 0; for (let i = 1; i < path.length; i++) length += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
  if (surface === 'ice') r.physics.addStatic('rink', { shape: 'box', half: { x: 34, y: 0.5, z: 20 } }, { x: route[0].x, y: ICE_Y - 0.5, z: route[0].z + 12 }, 0, 'ice'); else addWalkways(r, path);
  const y = surface ? ICE_Y + 0.05 : path[0].y + 0.05;
  m.place({ ...path[0], y }, Math.atan2(-(path[1].x - path[0].x), -(path[1].z - path[0].z))); r.step(10);
  let skid = false, i = 0, near = 0, n = 0, top = 0, radius = 999, falls = 0, air = 0, fell = 0, before = 0, stuck = 0; const speeds: number[] = [];
  const limit = 60 * 400, trouble: string[] = [], recent: { path: number; turn: number }[] = [];
  let hits = 0;
  while (i < path.length - 2 && n < limit) {
    const p = m.pos(), v = m.vel(), speed = Math.hypot(v.x, v.z), look = 2.5 + speed * 0.45;
    while (i < path.length - 1 && Math.hypot(path[i].x - p.x, path[i].z - p.z) < look) i++;
    const dir = Math.atan2(-(path[i].x - p.x), -(path[i].z - p.z));
    // Slow down for the sharpest bend within braking distance.
    while (near < path.length - 2 && Math.hypot(path[near + 1].x - p.x, path[near + 1].z - p.z) <= Math.hypot(path[near].x - p.x, path[near].z - p.z)) near++;
    let fast = most;
    for (let k = near; k < Math.min(path.length - 3, near + 4 + Math.ceil((speed * speed) / 30)); k++) {
      const a = Math.atan2(-(path[k + 1].x - path[k].x), -(path[k + 1].z - path[k].z)), b = Math.atan2(-(path[k + 3].x - path[k + 2].x), -(path[k + 3].z - path[k + 2].z)), bend = Math.abs(wrap(b - a));
      if (bend > 0.05) fast = Math.min(fast, Math.sqrt((side * 6) / bend + 2 * side * 0.8 * Math.max(0, k - near - 2) * 3));
    }
    if (m.thrown()) { if (fell === 0) falls++; fell++; if (fell > 100) { r.entities.get(r.entities.playerId)!.vehicle = null; r.step(2); r.entities.get(r.entities.playerId)!.vehicle = m.id as never; m.place({ ...path[i], y: path[i].y + 0.05 }, dir); fell = 0; } }
    m.steer(dir, Math.max(1.5, fast), false);
    if (skilled) skid = m.slide(dir, skid);
    r.step(); n++;
    const now = Math.atan2(-m.vel().x, -m.vel().z);
    // The tightest turn held for half a second without touching anything.
    if (speed < 2.5 || m.airborne()) recent.length = 0; else recent.push({ path: speed / 60, turn: wrap(now - before) });
    before = now; if (recent.length > 30) recent.shift();
    const seen = r.events.collisions(); if (seen.length > hits) { recent.length = 0; for (const h of seen.slice(hits)) if (trouble.length < 8) trouble.push(`hit ${h.other ?? 'wall'} at (${h.at.x.toFixed(0)}, ${h.at.z.toFixed(0)}) at ${speed.toFixed(1)} m/s`); hits = seen.length; }
    if (recent.length === 30 && speed > 2 && !m.airborne()) radius = Math.min(radius, recent.reduce((s, q) => s + q.path, 0) / Math.max(1e-3, Math.abs(recent.reduce((s, q) => s + q.turn, 0))));
    top = Math.max(top, speed); if (m.airborne()) air++; speeds.push(speed);
    stuck = speed < 0.3 ? stuck + 1 : 0; if (stuck > 240) { trouble.push(`stuck at (${m.pos().x.toFixed(0)}, ${m.pos().z.toFixed(0)})`); recent.length = 0; m.place({ ...path[Math.min(path.length - 1, i + 1)], y: path[i].y + 0.05 }, dir); near = i; falls++; stuck = 0; }
  }
  const crashes = r.events.collisions().length;
  // Straight-line numbers on the longest straight of the map, or on the ice.
  const s = STRAIGHT, line = surface ? { a: { ...at(route[0].x - 30, route[0].z + 12), y: ICE_Y }, yaw: -Math.PI / 2 } : kind === 'officeChair' ? { a: path[0], yaw: Math.atan2(-(path[4].x - path[0].x), -(path[4].z - path[0].z)) } : { a: s.a, yaw: s.yaw };
  const run = (): void => { m.place({ ...line.a, y: line.a.y + 0.05 }, line.yaw); if (kind === 'tiger') { m.stop(); r.step(270); } let k = 0, before = -1; while (k++ < (surface ? 200 : 420)) { m.steer(line.yaw, most, false); r.step(); const v = Math.hypot(m.vel().x, m.vel().z); if (k > 90 && k % 30 === 0) { if (v - before < 0.05) break; before = v; } } };
  let jumpM = 0;
  if (['scooter', 'kickboard', 'tiger', 'officeChair', 'skates'].includes(kind)) { run(); const p = { ...m.pos() }; m.jump(line.yaw); let w = 0; do r.step(); while (!m.airborne() && w++ < 10); let k = 0; while (m.airborne() && k++ < 200) { m.steer(line.yaw, most, false); r.step(); } jumpM = Math.hypot(m.pos().x - p.x, m.pos().z - p.z); }
  run(); const q = { ...m.pos() }; let k = 0; while (Math.hypot(m.vel().x, m.vel().z) > 0.4 && k++ < 900) { m.stop(); r.step(); }
  const out: Lap = { kind: skilled ? `${kind}, slides` : kind, metres: length, seconds: n / 60, average: length / (n / 60), top, radius, jumpM, stopS: k / 60, stopM: Math.hypot(m.pos().x - q.x, m.pos().z - q.z), falls, air: air / 60, crashes, rescued: r.physics.stats.rescued, finished: n < limit, shareFast: speeds.filter((q) => q > top * 0.7).length / n, trouble };
  r.dispose();
  return out;
}
/** A wide, flat and clear stretch, entered 15 m after its start. */
const STRAIGHT = straights(world, 150).filter((q) => q.width >= 9 && Math.abs(q.a.y - q.b.y) / q.length < 0.025).map((q) => ({ ...q, a: at(q.a.x - Math.sin(q.yaw) * 15, q.a.z - Math.cos(q.yaw) * 15) })).find((q) => { for (let d = 0; d < q.length - 15; d += 4) if (world.buildingsIn(q.a.x - Math.sin(q.yaw) * d, q.a.z - Math.cos(q.yaw) * d, 3, []) > 0) return false; return true; })!;
const join = (...stops: [number, number][]): Vec3[] => stops.slice(1).flatMap((b, i) => { const a = stops[i], p = world.route(at(...a), at(...b), 'drive'); assert.ok(p, `no way from ${a} to ${b}`); return p; });
const FIELD = [-805, -363] as const;
let high = -99; for (let x = -36; x <= 36; x += 2) for (let z = -10; z <= 34; z += 2) high = Math.max(high, world.terrainHeight(FIELD[0] + x, FIELD[1] + z));
const ICE_Y = high + 0.15;
const oval: Vec3[] = []; for (let l = 0; l < 3; l++) for (let a = 0; a < 48; a++) { const t = (a / 48) * 2 * Math.PI; oval.push(at(FIELD[0] + Math.sin(t) * 24, FIELD[1] + 12 - Math.cos(t) * 12)); }

test('a scripted lap on the real map with every ride', async (t) => {
  // Back gate, Chamsari-gil, Anam five-way junction, Goryeodae-ro and back: the first streets a player rides.
  const town = join([-300, 214], [-405, 735], [-125, 200], [-300, 214]), hill = join([-569, -527], [-88, -343]), shuttle = join([-93, -347], [-346, -332], [-569, -527]);
  const laps = [await lap('sedan', town, 20, 7), await lap('scooter', town, 17, 7.5), await lap('kickboard', town, 8.5, 6), await lap('tiger', town, 19, 70), await lap('bus', shuttle, 14, 3), await lap('shuttle', shuttle, 15, 3.4), await lap('ambulance', town, 20, 6), await lap('officeChair', hill, 16, 6.5), await lap('skates', oval, 11, 8, 'ice'), await lap('resurfacer', oval, 5, 1.6, 'ice'), await lap('kickboard', town, 12, 6, undefined, true), await lap('resurfacer', oval, 8, 1.6, 'ice', true)];
  t.diagnostic(`straight: ${STRAIGHT.name}, ${STRAIGHT.length.toFixed(0)} m`);
  t.diagnostic('ride               | m    | s     | avg  | top  | min radius | jump m | stop s / m    | falls | air s | crashes | above 70% of top');
  for (const l of laps) t.diagnostic(`${l.kind.padEnd(18)} | ${l.metres.toFixed(0).padStart(4)} | ${l.seconds.toFixed(1).padStart(5)} | ${l.average.toFixed(1).padStart(4)} | ${l.top.toFixed(1).padStart(4)} | ${l.radius.toFixed(1).padStart(10)} | ${l.jumpM.toFixed(1).padStart(6)} | ${l.stopS.toFixed(2).padStart(5)} / ${l.stopM.toFixed(1).padStart(5)} | ${String(l.falls).padStart(5)} | ${l.air.toFixed(1).padStart(5)} | ${String(l.crashes).padStart(7)} | ${(l.shareFast * 100).toFixed(0)}%`);
  for (const l of laps) if (l.trouble.length) t.diagnostic(`${l.kind}: ${l.trouble.join('; ')}`);
  const time = (k: string): number => laps.find((l) => l.kind === k)!.seconds;
  for (const k of ['kickboard', 'resurfacer']) { const gain = 1 - time(`${k}, slides`) / time(k); t.diagnostic(`${k}: sliding well is ${(gain * 100).toFixed(1)}% faster`); assert.ok(gain > 0.05, `sliding does not pay on the ${k}`); }
  for (const l of laps) { assert.ok(l.finished, `${l.kind} did not finish`); assert.equal(l.rescued, 0); assert.ok(l.falls <= 2, `${l.kind} fell ${l.falls} times`); }
});

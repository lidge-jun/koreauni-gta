import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bakePoses, keepNearest } from '../../src/actors/crowd.ts';
import { MOVES, bonesOf, maskOf } from '../../src/actors/moves.ts';
import type { Move, MoveSet } from '../../src/actors/moves.ts';
import { advance, createPerson, evaluate, resetPerson } from '../../src/actors/person.ts';
import type { Visual } from '../../src/actors/agents.ts';
import { FACE_SHAPES, UPPER, cutAt, readPerson } from '../../src/actors/person_model.ts';
import { createFabrics } from '../../src/actors/fabrics.ts';
import { heroMaterial } from '../../src/actors/hero_look.ts';
import { readRig } from '../../src/actors/rig.ts';
import { blinkAt } from '../../src/actors/surface.ts';
import { drawLook, writeLook } from '../../src/actors/looks.ts';
import { LOOK } from '../../src/actors/look_size.ts';
import { BoxGeometry, BufferAttribute, Matrix4, Mesh, SkinnedMesh, Texture, Vector3 } from 'three/webgpu';
import type { Material } from 'three/webgpu';
import { chooseModel } from '../../src/actors/registry.ts';
import { seatPoint } from '../../src/actors/riders.ts';
import type { CarState } from '../../src/actors/traffic.ts';
import { readVehicle } from '../../src/actors/vehicle_model.ts';
import { glowShare } from '../../src/actors/beams.ts';
import { levelsFor } from '../../src/actors/traffic.ts';
import { selectLevel } from '../../src/actors/lod.ts';
import { createPose, forwardKinematics, qrot, reach, sample } from '../../src/actors/pose.ts';
import { loadGlb, movesOf } from './load.ts';

const bodies = await Promise.all(['m', 'f'].map(async (s) => ({ name: s, ...(await movesOf('actors/crowd/crowd_' + s + '.lod0.glb')) })));
/** Largest distance a planted foot travels on the ground during one step, metres, while the body moves at a speed. */
function slide(set: MoveSet, speed: (t: number) => number, seconds: number, seed = 0.4, behaviour = 16): { worst: number; moves: Set<Move>; when: string } {
  const p = createPerson(), v = { speed: 0, moved: 0, age: 0, flags: 1, behaviour, downedS: 0, fromSim: true } as Visual, pose = createPose(set.rig), b = bonesOf(set.rig), dt = 1 / 120, moves = new Set<Move>(); resetPerson(p, seed, 0.3); let z = 0, worst = 0, when = '';
  // What touches the ground is the ball and the heel, a point under and behind the ankle.
  const heel = new Float32Array(3), at4 = [b.l.ball, b.r.ball, b.l.foot, b.r.foot], contact = (i: number): readonly [number, number] => { const f = at4[i]!; if (i < 2) return [pose.wt[f * 3 + 1]!, pose.wt[f * 3 + 2]!]; const q = new Float32Array(4), local = new Float32Array(3), inv = [-set.rig.bindR[f * 4]!, -set.rig.bindR[f * 4 + 1]!, -set.rig.bindR[f * 4 + 2]!, set.rig.bindR[f * 4 + 3]!]; q.set(inv); qrot(local, 0, q, 0, 0, -set.rig.bindT[f * 3 + 1]! + 0.004, -0.045); qrot(heel, 0, pose.wr, f * 4, local[0]!, local[1]!, local[2]!, pose.wt[f * 3]!, pose.wt[f * 3 + 1]!, pose.wt[f * 3 + 2]!); return [heel[1]!, heel[2]!]; };
  const low = at4.map((_, i) => { let y = Infinity; for (let k = 0; k < 40; k++) { sample(pose, set.clips.walk, k / 40); forwardKinematics(set.rig, pose); y = Math.min(y, contact(i)[0]); } return y; }), from = at4.map(() => NaN);
  for (let t = 0; t < seconds; t += dt) {
    v.speed = speed(t); v.moved = v.speed * dt; v.age += dt; z += v.moved; advance(p, v, set, 0, dt); moves.add(p.move); evaluate(p, set, b, pose);
    at4.forEach((_, i) => { const [y, ahead] = contact(i), at = z + p.shift + ahead; if (y < low[i]! + 0.01) { if (Number.isNaN(from[i]!)) from[i] = at; const d = Math.abs(at - from[i]!); if (d > worst) { worst = d; when = t.toFixed(2) + ' s ' + ['left ball', 'right ball', 'left heel', 'right heel'][i] + ' ' + p.from + '>' + p.move; } } else from[i] = NaN; });
  }
  return { worst, moves, when };
}
for (const { name, moves } of bodies) {
  test('body ' + name + ': planted feet stay within 5 cm at walking and running speeds', () => {
    const report = [0.7, 1.1, 1.4, 1.7, 2.0, 3.0, 4.0, 5.0].map((s) => { const r = slide(moves, () => s, 8); return { speed: s, cm: +(r.worst * 100).toFixed(1), moves: [...r.moves].join(), when: r.when }; }); console.log(name, 'stride walk', moves.stride.walk.toFixed(2), 'jog', moves.stride.jog.toFixed(2), 'sprint', moves.stride.sprint.toFixed(2), JSON.stringify(report)); for (const r of report) assert.ok(r.cm < 5, r.cm + ' cm at ' + r.speed + ' m/s');
  });
  test('body ' + name + ': starting and stopping does not drag the feet', () => { const r = slide(moves, (t) => (t < 1 ? 0 : t < 4 ? Math.min(1.4, (t - 1) * 4) : Math.max(0, 1.4 - (t - 4) * 7)), 6); console.log(name, 'start and stop', (r.worst * 100).toFixed(1), 'cm', r.when); assert.ok(r.worst < 0.05, String(r.worst)); });
  test('body ' + name + ': every move is finite, stays above the ground and joins its ends', () => {
    const { data, first } = bakePoses({ model: { rig: moves.rig } as never, moves }); for (const x of data) assert.ok(Number.isFinite(x)); const p = createPose(moves.rig), b = bonesOf(moves.rig); for (const m of MOVES) { const c = moves.clips[m]; let low = Infinity, gap = 0; for (let f = 0; f < c.frames; f++) { sample(p, c, c.loop ? f / c.frames : f / (c.frames - 1)); forwardKinematics(moves.rig, p); for (const x of [b.l.foot, b.r.foot, b.head, b.hip]) low = Math.min(low, p.wt[x * 3 + 1]!); } if (c.loop) { const n = moves.rig.names.length; for (const k of [b.l.thigh, b.r.upperarm, b.head]) { let d = 0, step = 0; for (let j = 0; j < 4; j++) { d += c.r[k * 4 + j]! * c.r[((c.frames - 1) * n + k) * 4 + j]!; step += c.r[k * 4 + j]! * c.r[(n + k) * 4 + j]!; } gap = Math.max(gap, Math.acos(Math.min(1, Math.abs(d))) - 4 * Math.acos(Math.min(1, Math.abs(step)))); } } assert.ok(low > -0.02, m + ' goes down to ' + low.toFixed(3)); assert.ok(gap < 0.12, m + ' has a jump of ' + gap.toFixed(3) + ' rad at its end'); assert.ok(first[m] >= 0); }
  });
  test('body ' + name + ': the merged mesh in its rest pose equals the loaded one', async () => {
    const files = await Promise.all([0, 1, 2, 3].map((i) => loadGlb('actors/crowd/crowd_' + name + '.lod' + i + '.glb'))), m = readPerson(files.map((f) => f.scene), moves.grips, 4); m.levels.forEach((g) => { g.computeBoundingBox(); const b = g.boundingBox!; assert.ok(b.min.y > -0.12 && b.max.y < 2.3 && b.max.x < 1.1, JSON.stringify(b)); assert.ok(b.max.y > 1.55); }); assert.ok(m.parts.includes('phone') && m.parts.includes('umbrella')); for (let i = 1; i < 4; i++) assert.ok(m.triangles[i]! < m.triangles[i - 1]! * 0.5, m.triangles.join()); console.log(name, m.parts.length, 'parts', m.triangles.join());
    // A long coat is closed all around between the waist and the knee, at every level.
    const coat = m.parts.indexOf('top.coat'); m.levels.forEach((g, l) => { const at = g.getAttribute('position'), a = g.getAttribute('aPart'), seen = new Set<number>(), cloth = g.index!; for (let i = 0; i < cloth.count; i += 3) { if (a.getX(cloth.getX(i)) !== coat) continue; const t = [0, 1, 2].map((k) => cloth.getX(i + k)), low = Math.min(...t.map((k) => at.getY(k))), high = Math.max(...t.map((k) => at.getY(k))); if (low > 0.68 || high < 0.68) continue; const turn = t.map((k) => Math.atan2(at.getX(k), at.getZ(k))); let from = Math.min(...turn), to = Math.max(...turn); if (to - from > Math.PI) { [from, to] = [to, from + 2 * Math.PI]; } for (let q = Math.floor(from / 0.2618); q <= Math.floor(to / 0.2618); q++) seen.add(((q % 24) + 24) % 24); } assert.equal(seen.size, 24, 'body ' + name + ' level ' + l + ': the coat covers ' + seen.size + ' of 24 directions'); });
    // Every outfit that can be drawn must exist in the file; a part is never left out silently.
    const out = new Uint32Array(LOOK), used = new Set<number>(); for (const key of ['studentA', 'studentB', 'shopkeeper', 'resident', 'assistant']) for (let i = 0; i < 400; i++) { const l = drawLook(key, i / 400); if (l.body !== name) continue; writeLook(l, m.parts, out, 0); const worn = (i: number): number => (out[i >> 5]! >>> (i & 31)) & 1; assert.equal(out[2]! >>> 24, l.face); assert.equal(worn(m.parts.indexOf(l.bottom + UPPER)), l.top === 'top.coat' ? 0 : 1, 'legs under a coat are hidden, all others are whole'); for (let b = 0; b < m.parts.length; b++) if (worn(b)) used.add(b); } const unused = m.parts.filter((_, i) => !used.has(i)); assert.deepEqual(unused, ['phone', 'umbrella'], 'parts nobody wears');
  });
}
for (const { name, moves } of bodies) test('body ' + name + ': jumping out of the way of a car keeps the planted foot in place', () => {
  const r = slide(moves, () => 3.7, 3, 0.4, 20); assert.ok(r.moves.has('dodge'), [...r.moves].join()); assert.ok(r.worst < 0.05, r.worst + ' m ' + r.when);
});
test('the limb solver reaches a point and keeps the bone lengths', () => { const { moves } = bodies[0]!, b = bonesOf(moves.rig), p = createPose(moves.rig), d = (a: number, c: number): number => Math.hypot(...[0, 1, 2].map((i) => p.wt[a * 3 + i]! - p.wt[c * 3 + i]!)); sample(p, moves.clips.idle, 0); forwardKinematics(moves.rig, p); const l = d(b.l.upperarm, b.l.lowerarm), x = 0.25, y = 1.25, z = 0.3; reach(moves.rig, p, b.l.upperarm, b.l.lowerarm, b.l.hand, x, y, z, 1, -0.5, 0); assert.ok(Math.hypot(p.wt[b.l.hand * 3]! - x, p.wt[b.l.hand * 3 + 1]! - y, p.wt[b.l.hand * 3 + 2]! - z) < 0.002); assert.ok(Math.abs(d(b.l.upperarm, b.l.lowerarm) - l) < 1e-4); assert.equal(maskOf(moves.rig, [b.l.hand])[b.r.hand], 0); });
test('the delivery scooter has everything the drawing needs and the rider holds its bar', async () => {
  const files = await Promise.all([0, 1, 2].map((i) => loadGlb('actors/vehicles/scooter.lod' + i + '.glb'))), choice = chooseModel('scooter', { has: (id) => id === 'vehicle.scooter' })!, m = readVehicle(files.map((f) => f.scene), choice.format, 2, (i) => i);
  assert.ok(m.twoWheeler && m.seat && m.grips && m.signals && m.headlamps.length > 0 && m.tailLamps.length > 0); assert.ok(Math.abs(m.wheelRadius - 0.255) < 0.01 && Math.abs(m.wheelBase - 1.315) < 0.03, m.wheelRadius + ' ' + m.wheelBase); assert.equal(m.paints.length, 5); assert.ok(m.triangles[1]! < m.triangles[0]! && m.triangles[2]! < m.triangles[1]!);
  const at = seatPoint({ kit: { model: m } } as unknown as CarState, 'ride', new Vector3());
  for (const { name, moves } of bodies) { const p = createPose(moves.rig), b = bonesOf(moves.rig); sample(p, moves.clips.ride, 0); forwardKinematics(moves.rig, p); for (const [hand, grip] of [[b.l.hand, m.grips[0]], [b.r.hand, m.grips[1]]] as const) { // Bodies look along +z, vehicles along -z. The palm lies half way between the wrist and the knuckles.
    const palm = [0, 1, 2].map((i) => (p.wt[hand * 3 + i]! + p.wt[(hand + 1) * 3 + i]!) / 2), d = Math.hypot(at.x - palm[0]! - grip.x, at.y + palm[1]! - grip.y, at.z - palm[2]! - grip.z); assert.ok(d < 0.08, 'body ' + name + ': palm ' + (d * 100).toFixed(1) + ' cm from the grip'); } }
});

const RED = 'culturalibre_hair_01';
for (const name of ['m', 'f']) {
  test('body ' + name + ': four faces differ, lids close over the eyes, and hair and glasses follow the face', async () => {
    const files = await Promise.all([0, 1, 2, 3].map((i) => loadGlb('actors/crowd/crowd_' + name + '.lod' + i + '.glb'))), m = readPerson(files.map((f) => f.scene), null, 2); assert.deepEqual(m.faces.map((f) => f !== null), [true, true, false, false], 'only people close by have a face of their own');
    for (const level of [0, 1]) {
      const g = m.levels[level]!, info = g.getAttribute('aPart'), at = g.getAttribute('position'), f = m.faces[level]!, o = f.offsets.array as Float32Array, most = new Map<string, number[]>(), n = FACE_SHAPES.length;
      for (let v = 0; v < f.vertices; v++) { const part = m.parts[info.getX(v)]!, list = most.get(part) ?? [0, 0, 0, 0]; for (let k = 0; k < n; k++) list[k] = Math.max(list[k]!, Math.hypot(o[(v * n + k) * 4]!, o[(v * n + k) * 4 + 1]!, o[(v * n + k) * 4 + 2]!)); most.set(part, list); }
      for (let v = f.vertices; v < info.count; v++) assert.ok(!/^(head|hair|eyes|lash|glasses|headphones)/.test(m.parts[info.getX(v)]!), 'a part of the head does not follow the face');
      const head = most.get('head')!; for (let k = 0; k < 3; k++) assert.ok(head[k]! > 0.003 && head[k]! < 0.03, name + ' face ' + k + ' differs by ' + head[k]); assert.ok(head[3]! > 0.003 && head[3]! < 0.016, 'lids move ' + head[3]); assert.ok(most.get('lash')![3]! > 0.003); for (const p of ['eyes', ...m.parts.filter((q) => /^(hair|glasses)/.test(q))]) assert.ok(most.get(p)![3]! < 1e-3, p + ' moves with the lids'); void at;
    }
  });
  test('body ' + name + ': coats and jackets are one piece from the chest to the hem', async () => {
    const m = readPerson([(await loadGlb('actors/crowd/crowd_' + name + '.lod0.glb')).scene], null, 1), g = m.levels[0]!, at = g.getAttribute('position'), normal = g.getAttribute('normal'), info = g.getAttribute('aPart'), index = g.index!;
    for (const part of ['top.coat', 'top.varsity', 'top.hoodie', 'top.padded']) {
      const id = m.parts.indexOf(part), key = (i: number): string => [at.getX(i), at.getY(i), at.getZ(i)].map((v) => Math.round(v * 4000)).join(), sides = new Map<string, number>(), lean = new Map<string, Vector3[]>(); let low = Infinity;
      for (let i = 0; i < index.count; i += 3) { const t = [0, 1, 2].map((k) => index.getX(i + k)); if (info.getX(t[0]!) !== id) continue; for (let k = 0; k < 3; k++) { low = Math.min(low, at.getY(t[k]!)); const e = [key(t[k]!), key(t[(k + 1) % 3]!)].sort().join('|'); sides.set(e, (sides.get(e) ?? 0) + 1); } }
      for (let i = 0; i < at.count; i++) if (info.getX(i) === id) { const k = key(i), l = lean.get(k) ?? []; l.push(new Vector3().fromBufferAttribute(normal, i)); lean.set(k, l); }
      let open = 0, crease = 0; const inside = (y: number): boolean => y > low + 0.09 && y < 1.12; for (const [e, n] of sides) if (n === 1 && e.split('|').every((k) => { const p = k.split(','); return inside(+p[1]! / 4000) && Math.abs(+p[0]! / 4000) < 0.2; })) open++; for (const [k, l] of lean) if (inside(+k.split(',')[1]! / 4000)) for (const a of l) crease = Math.max(crease, a.angleTo(l[0]!)); assert.equal(open, 0, part + ' has open edges between chest and hem'); assert.ok(crease < 0.12, part + ' has a hard edge of ' + crease.toFixed(2) + ' rad');
    }
  });
}
test('the player has a body of his own with lids that close', async () => {
  const file = await loadGlb('actors/hero/hero.lod0.glb'), names: string[] = []; let triangles = 0, lids = 0; file.scene.traverse((o) => { if (!(o instanceof SkinnedMesh)) return; names.push((o.material as Material).name); triangles += o.geometry.index!.count / 3; if (o.morphTargetDictionary?.blink !== undefined) lids++; }); assert.deepEqual(names.sort(), ['bottom.jeans', 'eyes', 'hair.twoblock', 'hands', 'head', 'lash', 'shoes.sneaker', 'top.varsity', 'watch']); assert.ok(triangles > 25000 && triangles < 60000, String(triangles)); assert.ok(lids >= 3); readRig(file.scene);
  for (const n of names) assert.equal(heroMaterial(new Mesh(new BoxGeometry()), n, { colour: new Texture(), surface: new Texture(), fabrics: createFabrics() }).name, 'player ' + n);
});
test('people blink every few seconds, briefly, and not together', () => {
  const times = (seed: number): number[] => { const out: number[] = []; let shut = false; for (let t = 0; t < 120; t += 1 / 120) { const b = blinkAt(t, seed); assert.ok(b >= 0 && b <= 1); if (b > 0.5 && !shut) out.push(t); shut = b > 0.5; } return out; }, a = times(0.2), b = times(0.7); for (const l of [a, b]) { assert.ok(l.length > 18 && l.length < 60, l.length + ' in two minutes'); } assert.ok(a.filter((t) => b.some((u) => Math.abs(t - u) < 0.1)).length < 8); let longest = 0, now = 0; for (let t = 0; t < 120; t += 1 / 240) { now = blinkAt(t, 0.2) > 0.05 ? now + 1 / 240 : 0; longest = Math.max(longest, now); } assert.ok(longest < 0.3, String(longest));
});
test('patterns of cloth repeat without a seam and do not change the colour', () => {
  const t = createFabrics(), { data, width: n, depth } = t.image as { data: Uint8Array; width: number; depth: number }; assert.equal(depth, 7); for (let l = 0; l < depth; l++) { let mean = 0, step = 0, seam = 0; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = data[(l * n * n + y * n + x) * 4 + 2]!; mean += v / (n * n); const d = Math.abs(v - data[(l * n * n + y * n + ((x + 1) % n)) * 4 + 2]!); if (x === n - 1) seam += d / n; else step += d / (n * (n - 1)); } assert.ok(Math.abs(mean - 127.5) < 3, 'layer ' + l + ' has a mean of ' + mean); assert.ok(seam < step * 2.5 + 1, 'layer ' + l + ' has a seam: ' + seam.toFixed(1) + ' against ' + step.toFixed(1)); }
});
test('files of people name only sources that are clearly free', () => {
  for (const f of ['crowd', 'hero']) { const list = JSON.parse(readFileSync(new URL('../../public/assets/actors/' + f + '/manifest.json', import.meta.url), 'utf8')) as { id: string; licence: string; attribution: string; sha256: string; url: string }[]; assert.equal(list.length, f === 'crowd' ? 6 : 3); for (const e of list) { assert.equal(e.licence, 'CC0-1.0'); assert.ok(!e.attribution.includes(RED), e.id); assert.equal(createHash('sha256').update(readFileSync(new URL('../../public/' + e.url, import.meta.url))).digest('hex'), e.sha256); } }
  assert.ok(!readFileSync(new URL('../../src/actors/build/make_crowd.py', import.meta.url), 'utf8').includes(RED));
});
test('small machines glow little and large ones keep their details far away', async () => {
  const span = async (key: string): Promise<number> => { const files = await Promise.all([0, 1, 2].map((i) => loadGlb('actors/vehicles-special/' + key + '.lod' + i + '.glb'))); return readVehicle(files.map((f) => f.scene), chooseModel(key as never, { has: (id) => id.endsWith('.' + key) })!.format, 1, (i) => i).span; }, drone = await span('drone'), eagle = await span('eagle'), van = await span('ambulance');
  assert.ok(drone < 1.2 && eagle > 11 && van > 4, [drone, eagle, van].join()); assert.equal(glowShare(van), 1); const widest = (0.24 + 20 * 0.012) * 1.1 * glowShare(drone); assert.ok(widest < drone * 0.45, 'glow of ' + widest.toFixed(2) + ' m around a drone of ' + drone.toFixed(2) + ' m');
  const far = levelsFor(eagle), car = levelsFor(4.6); assert.deepEqual([30, 100, 900].map((d) => selectLevel(d, -1, far)), [0, 1, 2]); assert.deepEqual([30, 100, 900].map((d) => selectLevel(d, -1, car)), [1, 2, -1]); assert.equal(levelsFor(4.6, 800).end, 800);
});
test('legs are cut exactly at the height where a coat covers them', () => {
  const g = new BoxGeometry(0.2, 1, 0.2), n = g.getAttribute('position').count; g.setAttribute('skinIndex', new BufferAttribute(Uint8Array.from(Array.from({ length: n }, (_, i) => (g.getAttribute('position').getY(i) > 0 ? [1, 0, 0, 0] : [2, 0, 0, 0])).flat()), 4)); g.setAttribute('skinWeight', new BufferAttribute(Float32Array.from(Array.from({ length: n }, () => [1, 0, 0, 0]).flat()), 4));
  const area = (q: { getAttribute(n: string): { getX(i: number): number; getY(i: number): number; getZ(i: number): number }; index: { count: number; getX(i: number): number } | null }): number => { let s = 0; for (let i = 0; i < q.index!.count; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => { const v = q.index!.getX(i + k), p = q.getAttribute('position'); return new Vector3(p.getX(v), p.getY(v), p.getZ(v)); }) as [Vector3, Vector3, Vector3]; s += b.sub(a).cross(c.sub(a)).length() / 2; } return s; };
  const [low, high] = cutAt(g, new Matrix4(), 0.1); assert.ok(low && high); low.computeBoundingBox(); high.computeBoundingBox(); assert.ok(Math.abs(low.boundingBox!.max.y - 0.1) < 1e-6 && Math.abs(high.boundingBox!.min.y - 0.1) < 1e-6); assert.ok(Math.abs(area(low as never) + area(high as never) - area(g as never)) < 1e-6);
  for (const q of [low, high]) { const w = q.getAttribute('skinWeight'); for (let i = 0; i < w.count; i++) assert.ok(Math.abs(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) - 1) < 1e-6); }
});
test('the limit of the fine levels follows the nearest people', () => { const l = new Float64Array(4); let n = 0; for (const d of [9, 3, 7, 1, 8, 2, 30, 2.5]) n = keepNearest(l, n, d); assert.equal(n, 4); assert.deepEqual([...l], [1, 2, 2.5, 3]); });

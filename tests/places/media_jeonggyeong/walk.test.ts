/** Walks the player through both halls with the game's own physics, on the real terrain and beside the real neighbours. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readCollision } from '../../../src/places/campus/landmark.ts';
import type { Hall } from '../../../src/places/media_jeonggyeong/landmark.ts';
import { BUILDING_IDS, HALLS } from '../../../src/places/media_jeonggyeong/module.ts';
import { rig, STILL } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';
import { buffer, file, game, handedOver, local } from './support.ts';

type P3 = [number, number, number];
const world = handedOver(), [media, jeong] = HALLS as [Hall, Hall]; let r: Rig, me: ReturnType<Rig['physics']['createCharacter']>;
before(async () => {
  r = await rig(world);
  for (const h of HALLS) { const c = readCollision(buffer(file(h, 'collision.bin'))), [x, y, z] = h.site.origin as P3; r.physics.addStatic(h.folder, { shape: 'trimesh', ...c }, { x, y, z }, h.site.yaw, 'stone'); }
  me = r.physics.createCharacter(r.entities.playerId, { x: 0, y: 60, z: 0 }, 0);
});
after(() => { r.dispose(); });
const at = (h: Hall): P3 => { const p = r.entities.get(r.entities.playerId)!.position, [x, z] = local(h, p.x, p.z); return [x, p.y - h.site.origin[1]!, z]; };
/** from: x, height, z in the frame of the hall; null height starts on the ground. Returns the end point and the greatest jump in height between two ticks. */
function walk(h: Hall, from: [number, number | null, number], ...to: [number, number][]): { end: P3; jump: number } {
  const [gx, gz] = game(h, from[0], from[2]), y = from[1] === null ? world.terrainHeight(gx, gz) : from[1] + h.site.origin[1]!; me.teleport({ x: gx, y: y + 0.03, z: gz }, 0); me.setInput(STILL); r.step(20); let last = at(h)[1], jump = 0;
  for (const [x, z] of to) {
    const [tx, tz] = game(h, x, z);
    for (let i = 0; i < 1500; i++) { const p = r.entities.get(r.entities.playerId)!.position, dx = tx - p.x, dz = tz - p.z, l = Math.hypot(dx, dz); if (l < 0.1) break; const v = Math.min(1, l / 0.6) / l; me.setInput({ ...STILL, moveX: dx * v, moveZ: dz * v }); r.step(); const n = at(h)[1]; jump = Math.max(jump, Math.abs(n - last)); last = n; }
  }
  me.setInput(STILL); r.step(20); return { end: at(h), jump };
}
const reaches = (w: { end: P3; jump: number }, q: [number, number | null, number], what: string): void => { const { end: p } = w; assert.ok(Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.3 && (q[1] === null || Math.abs(p[1] - q[1]) < 0.1), what + ' ended at ' + p.map((v) => v.toFixed(2)).join(', ')); assert.ok(w.jump < 0.4, what + ' has a step of ' + w.jump.toFixed(2)); };

test('the map hands all three outlines to this lane', () => { for (const id of BUILDING_IDS) assert.equal(world.building(id as never)?.owner, 'place', id); });

/** Both on the side of the steps towards Woodang hall, clear of the handrail in the middle. */
const OUT: [number, number] = [28.75, 4.77], TOP: [number, number] = [22.33, -0.95];
test('media hall: from the street side up the steps, through the doors, round the lobby and out again', () => {
  const inwards = walk(media, [OUT[0], null, OUT[1]], TOP, [17.8, -1.25], [14.6, -1.25], [10.5, -4.6], [4.0, -10], [-6.0, -9.6]); reaches(inwards, [-6.0, 0, -9.6], 'way in');
  reaches(walk(media, inwards.end, [9.2, -1.6], [9.2, 4.0], [9.2, -1.6]), [9.2, 0, -1.6], 'lift hall and back');
  const lounge = walk(media, [9.2, 0, -1.6], [14.4, -1.0], [14.4, 7.4], [6.2, 9.95], [-0.5, 10.2]); reaches(lounge, [-0.5, 0, 10.2], 'lounge');
  const out = walk(media, lounge.end, [6.2, 9.95], [14.4, 7.4], [14.4, -4.05], [18.2, -4.05], TOP, OUT); assert.ok(Math.hypot(out.end[0] - OUT[0], out.end[2] - OUT[1]) < 0.3 && out.end[1] < -1.9, 'way out ended at ' + out.end.map((v) => v.toFixed(2)).join(', '));
});
test('media hall: both doors are at least 2.2 m wide and 2.4 m high', () => {
  for (const z of [-1.25, -4.05]) for (const dz of [-1.12, 0, 1.12]) for (const y of [0.2, 1.2, 2.42]) { const [x, w] = game(media, 18.0, z + dz), [ex, ez] = game(media, 14.4, z + dz), l = Math.hypot(ex - x, ez - w); assert.equal(r.physics.raycast({ x, y: y + media.site.origin[1]!, z: w }, { x: (ex - x) / l, y: 0, z: (ez - w) / l }, l), null, 'door at z ' + (z + dz) + ', height ' + y); }
});
test('media hall: the wooden stair leads to the second floor, the gallery and the balcony', () => {
  const up = walk(media, [6.0, 0, -1.05], [-6.2, -1.05]); reaches(up, [-6.2, 4.8, -1.05], 'stair'); reaches(walk(media, up.end, [-6.2, 5.3], [9, 5.3], [9, 1.4]), [9, 4.8, 1.4], 'balcony'); reaches(walk(media, [9, 4.8, 1.4], [9, 5.3], [-6.2, 5.3], [-6.2, -1.05], [6.0, -1.05]), [6.0, 0, -1.05], 'down again');
});
test('media hall: railings, glass and walls hold', () => {
  assert.ok(walk(media, [9, 4.8, 5.3], [9, 12]).end[2] < 6.5, 'gallery railing'); assert.ok(walk(media, [9, 4.8, 1.4], [9, -6]).end[2] > 0, 'balcony railing'); assert.ok(walk(media, [2.9, 0, 13], [2.9, 20]).end[2] < 16.3, 'lounge glass'); assert.ok(walk(media, [2, 0, -10], [8, -22]).end[1] > -0.1, 'wall towards Woodang hall');
});
test('media hall: the outdoor stair of the cinema trap can be climbed', () => { const f = media.site.floors.filter((q) => q.id.startsWith('trap_')), mid = (q: { ring: number[][] }): [number, number] => [q.ring.reduce((a, p) => a + p[0]! / 4, 0), q.ring.reduce((a, p) => a + p[1]! / 4, 0)], a = mid(f[0]!), b = mid(f.at(-1)!), c = mid(f.at(-2)!); const s: [number, number] = [a[0] * 2 - c[0], a[1] * 2 - c[1]], l = Math.hypot(a[0] - s[0], a[1] - s[1]), w = walk(media, [a[0] - (a[0] - s[0]) / l * 1.6, null, a[1] - (a[1] - s[1]) / l * 1.6], a, b); reaches(w, [b[0], 5.456, b[1]], 'outdoor stair'); });

/** Foot of the outer stair at the back gate, on the asphalt. */
const GATE: [number, number] = [7.4, -80.0], F1 = -4.4;
const wayUp: [number, number][] = [[4.6, -80.0], [-2.0, -80.0], [-2.95, -78.6], [-2.95, -73.0], [-3.0, -70.25], [-8.0, -70.25], [-8.0, -76.5], [-5.6, -76.5], [-5.6, -70.25], [-3.2, -70.25], [0.2, -66]];
test('Sangnam hall: from the back gate up the granite stair into the first floor, up the inner stair, and out through the arch on the second', () => {
  const door = walk(jeong, [GATE[0], null, GATE[1]], ...wayUp.slice(0, 4)); reaches(door, [-2.95, F1, -73.0], 'back gate to the first floor');
  const up = walk(jeong, door.end, ...wayUp.slice(4)); reaches(up, [0.2, 0, -66], 'stair to the second floor');
  const out = walk(jeong, up.end, [0.2, -59], [0.2, -22], [-1.0, -18.8], [-1.0, -4], [0, -2], [0, 5], [0, 12]); reaches(out, [0, -0.75, 12], 'out through the arch');
});
test('Sangnam hall: the whole way back down to the gate', () => {
  const back = walk(jeong, [0, -0.75, 12], [0, 5], [0, -2], [-1.0, -4], [-1.0, -18.8], [0.2, -22], [0.2, -59], ...[...wayUp].reverse(), GATE); assert.ok(Math.hypot(back.end[0] - GATE[0], back.end[2] - GATE[1]) < 0.3 && back.end[1] < -6.7, 'ended at ' + back.end.map((v) => v.toFixed(2)).join(', ')); assert.ok(back.jump < 0.4);
});
test('Sangnam hall: study room, glass room and the student corner of the first floor can be entered', () => {
  reaches(walk(jeong, [0.2, 0, -22], [0.2, -36], [3.35, -36]), [3.35, 0, -36], 'study room'); reaches(walk(jeong, [0.2, 0, -59], [0.2, -65.4], [3.3, -65.4]), [3.3, 0, -65.4], 'glass room');
  reaches(walk(jeong, [-2.95, F1, -73], [0.6, -72], [0.6, -65.0], [3.4, -65.0], [3.4, -67.4], [6.0, -67.4], [6.0, -71.0]), [6.0, F1, -71.0], 'student corner');
});
test('Sangnam hall: both doors are at least 2.2 m wide and 2.4 m high', () => {
  for (const [mid, base, z0, z1] of [[0, 0, 2, -2], [-3.02, F1, -79.5, -73.5]] as const) for (const x of [-1.1, 0, 1.1]) for (const y of [0.2, 1.2, 2.42]) { const [a, b] = game(jeong, mid + x, z0), [c, d] = game(jeong, mid + x, z1), l = Math.hypot(c - a, d - b); assert.equal(r.physics.raycast({ x: a, y: y + base + jeong.site.origin[1]!, z: b }, { x: (c - a) / l, y: 0, z: (d - b) / l }, l), null, 'door at x ' + (mid + x) + ', height ' + y); }
});
test('Sangnam hall: the front stair climbs on to the third floor', () => {
  const up = walk(jeong, [0.2, 0, -21.6], [-2.4, -21.6], [-8.0, -21.6]); reaches(up, [-8.0, 2.1, -21.6], 'landing'); reaches(walk(jeong, up.end, [-8.0, -25.35], [-2.4, -25.35], [-2.4, -21.4]), [-2.4, 4.2, -21.4], 'third floor'); reaches(walk(jeong, [-2.4, 4.2, -21.4], [-2.4, -25.35], [-8, -25.35], [-8, -21.6], [-2.4, -21.6], [0.2, -21.6]), [0.2, 0, -21.6], 'down again');
});
test('Sangnam hall: the path inside the back gate climbs to the court without a wall in the way', () => {
  const w = walk(jeong, [14, null, -87], [14, -60], [14, -30], [14, 2], [8.6, 9], [0, 11]); reaches(w, [0, -0.75, 11], 'path to the court');
  let steepest = 0; for (let z = -78; z < 6; z += 2) { const h = (q: number): number => world.terrainHeight(...game(jeong, 14, q)); steepest = Math.max(steepest, Math.abs(h(z + 2) - h(z)) / 2); } assert.ok(steepest < 0.16, 'slope ' + steepest.toFixed(3));
});
test('Sangnam hall: walls, glass and railings hold', () => {
  assert.ok(walk(jeong, [0, 0, -30], [-6, -30]).end[0] > -1.6, 'corridor wall'); assert.ok(walk(jeong, [0.2, 0, -30], [6, -30]).end[0] < 2.6, 'study glass'); assert.ok(walk(jeong, [-6, 0, -9], [-14, -9]).end[0] > -9.3, 'outer wall');
  assert.ok(walk(jeong, [0.2, 0, -72], [0.2, -84]).end[2] > -77.7, 'end wall of the second floor'); assert.ok(walk(jeong, [-8, 0, -70.2], [-8, -76]).end[1] > -0.1, 'rail over the inner stair'); assert.ok(walk(jeong, [-2.5, F1, -80], [-2.5, -86]).end[1] > F1 - 0.1, 'parapet of the outer landing'); assert.ok(walk(jeong, [6, F1, -76], [6, -82]).end[2] > -77.7, 'window of the student corner');
});

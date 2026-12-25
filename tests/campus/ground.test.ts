import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

type Point = { x: number; z: number; y: number; radius: number; source: string; confidence: number };
type Heights = { points: Point[]; pads: { ring: [number, number][]; y: number; blend: number }[]; holes: { id: string; ring: [number, number][] }[] };
const dir = new URL('../../assets-src/campus/ground/', import.meta.url);
const data = JSON.parse(readFileSync(new URL('survey_heights.json', dir), 'utf8')) as Heights;
const world = JSON.parse(readFileSync(new URL('../../public/data/world.json', import.meta.url), 'utf8')) as { bounds: [number, number, number, number] };
const near = (x: number, z: number): Point => data.points.reduce((a, b) => (Math.hypot(a.x - x, a.z - z) < Math.hypot(b.x - x, b.z - z) ? a : b));

test('survey points are complete and inside the map', () => {
  const [x0, z0, x1, z1] = world.bounds;
  assert.ok(data.points.length > 100);
  for (const p of data.points) {
    assert.ok(p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1, JSON.stringify(p));
    assert.ok(p.y > -3 && p.y < 28 && p.radius > 0 && p.confidence > 0 && p.confidence <= 1 && p.source.length > 0, JSON.stringify(p));
  }
});

test('heights follow the surveyed axis', () => {
  assert.equal(near(12, 7).y, 0);
  assert.equal(near(-149, -128).y, 11.5);
  assert.equal(near(-97, -86).y, 6.7);
});

const holds = (ring: [number, number][], x: number, z: number): boolean => {
  let hit = false;
  ring.forEach(([ax, az], i) => { const [bx, bz] = ring[(i + 1) % ring.length]!; if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit; });
  return hit;
};

test('pads agree with the survey points inside them, or lie between the nearest ones', () => {
  assert.ok(data.pads.length > 0);
  for (const pad of data.pads) {
    assert.ok(pad.ring.length >= 3 && pad.blend > 0);
    for (const p of data.points.filter((q) => holds(pad.ring, q.x, q.z))) assert.ok(Math.abs(p.y - pad.y) <= 0.6, 'pad ' + pad.y + ' against ' + p.y);
    const cx = pad.ring.reduce((s, c) => s + c[0], 0) / pad.ring.length, cz = pad.ring.reduce((s, c) => s + c[1], 0) / pad.ring.length;
    const close = [...data.points].sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz)).slice(0, 3).map((p) => p.y);
    assert.ok(pad.y >= Math.min(...close) - 0.6 && pad.y <= Math.max(...close) + 0.6, 'pad ' + pad.y + ' among ' + close.join(', '));
  }
});

test('sunken court floors stay out of the terrain points', () => {
  const marks = JSON.parse(readFileSync(new URL('survey_marks.json', dir), 'utf8')) as { sunken_floors: number[][]; marks: number[][] };
  assert.equal(marks.sunken_floors.length, 2);
  assert.equal(marks.marks.length, data.points.length);
});

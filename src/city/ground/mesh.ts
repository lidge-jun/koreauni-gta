/**
 * Ground of one chunk as a single partition of the terrain: every point belongs to exactly one surface, so nothing overlaps
 * and nothing can flicker. Distances to roads and areas are sampled on a grid that divides the terrain triangles evenly;
 * each small triangle is then cut along the zero lines, which keeps every vertex exactly on terrainHeight.
 */
import { Builder } from '../core/geo.ts';
import type { Rgb, V3 } from '../core/geo.ts';
import { rgb } from '../core/geo.ts';
import { acrossToWear, noise } from './noise.ts';
import { Grove, treesAround } from '../props/plants.ts';
import { chunkCells, inside, KERB_HEIGHT, KERB_WIDTH, PAVINGS, segDist } from '../core/data.ts';
import type { CityIndex, RoadSeg } from '../core/data.ts';
import { CHUNK } from '../../contracts/world.ts';
import type { RoadInfo, TerrainGrid, TerrainHole } from '../../contracts/world.ts';

const LAYERS = ['road', 'walkZone', 'foot', 'water', 'pitch', 'parking', 'paving', 'green', 'yard'] as const;
type Field = (typeof LAYERS)[number];
const F = LAYERS.length;
const AREA: Readonly<Record<string, Field>> = {
  fountain: 'water', water: 'water', pitch: 'pitch', sand: 'pitch', parking: 'parking', parking_space: 'parking', fuel: 'parking',
  construction: 'paving', commercial: 'paving', fitness_station: 'paving', bleachers: 'paving', track: 'paving',
  grass: 'green', park: 'green', garden: 'green', wood: 'green', forest: 'green', scrub: 'green', stadium: 'green', military: 'green',
};
interface Look { material: string; tint: Rgb; raised: boolean }
const look = (material: string, hex: number, raised = false): Look => ({ material, tint: rgb(hex), raised });
const LOOKS = {
  road: look('asphalt', 0xffffff), kerb: look('kerb', 0xf2efe9, true), walk: look('sidewalk', 0xffffff, true),
  foot: look('sidewalk', 0xf0ebe4), campusFoot: look('brickPaving', 0xffffff), /* stone band on both sides of a campus path */ pathRim: look('granite', 0xd9d4c9), water: look('water', 0xffffff), pitch: look('dirt', 0xffffff), parking: look('asphalt', 0xf4f4f4),
  paving: look('stonePaving', 0xffffff), green: look('grass', 0xffffff), campusYard: look('stonePaving', 0xf0eee8), /* alleys are paved from wall to wall */ yard: look('asphalt', 0xf6efe4), gutter: look('concrete', 0xb7b2a6),
} as const;
const EDGE: Rgb = rgb(0xc4beb2);
/** Width of the stone band, and the narrowest path the one-metre grid can cut cleanly, metres. */
const PATH_RIM = 0.17, NARROWEST = 0.9;
/** Surfaces on which fallen leaves show. */
const LEAFY = new Set(['grass', 'brickPaving', 'stonePaving', 'sidewalk']);
/** Traffic that leaves tracks, 0..1. */
const TRAFFIC: Readonly<Record<string, number>> = { trunk: 1, primary: 1, secondary: 1, tertiary: 0.9, residential: 0.6, living_street: 0.6, unclassified: 0.6, service: 0.5 };
const WALKS: readonly Look[] = PAVINGS.map((m) => look(m, 0xffffff, true));

const holeTouches = (t: TerrainGrid, ix: number, iz: number, h: TerrainHole): boolean => {
  const x0 = t.x0 + ix * t.step, z0 = t.z0 + iz * t.step, x1 = x0 + t.step, z1 = z0 + t.step;
  if (inside((x0 + x1) / 2, (z0 + z1) / 2, h.ring)) return true;
  // Liang-Barsky: any outline edge that enters the cell opens it, the same rule as the terrain collider.
  for (let i = 0, j = h.ring.length - 1; i < h.ring.length; j = i++) {
    const [ax, az] = h.ring[j], dx = h.ring[i][0] - ax, dz = h.ring[i][1] - az; let a = 0, b = 1, hit = true;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]]) {
      if (p === 0) { if (q <= 0) { hit = false; break; } } else { const r = q / p; if (p < 0) a = Math.max(a, r); else b = Math.min(b, r); if (a >= b) { hit = false; break; } }
    }
    if (hit) return true;
  }
  return false;
};

/** Where kerbs dip for people: 0 at a crossing, 1 away from it. */
const kerbFactor = (x: number, z: number, crossings: readonly { x: number; z: number }[]): number => {
  let k = 1; for (const c of crossings) { const d = Math.hypot(x - c.x, z - c.z); k = Math.min(k, 0.12 + 0.88 * Math.min(1, Math.max(0, (d - 9.5) / 1.5))); } return k;
};

/** Which way a road counts as forwards: one answer for its whole length, so that lanes do not swap sides in a bend. */
const heading = (r: RoadInfo): number => { const a = r.points[0], b = r.points[r.points.length - 1]; return (b.x - a.x) * 0.82 + (b.z - a.z) * 0.57 < 0 ? -1 : 1; };
/** Metres to the edge of the nearest footpath, up to 8. */
const toPath = (feet: readonly RoadSeg[], x: number, z: number, narrowest: number): number => { let d = 8; for (const s of feet) d = Math.min(d, segDist(x, z, s.ax, s.az, s.bx, s.bz) - Math.max(narrowest, s.half)); return d; };
interface Sample { f: Float32Array; y: number; lift: number; x: number; z: number; grime: number; pool: number; /** gutter width, 0 without a kerb */ gutter: number; paving: number; campus: boolean; /** metres to the edge of the campus, negative outside */ rim: number; /** like the last layer, as if on campus */ lawn: number; /** under a house, away from its walls */ deep: boolean; /** place across the road, see shade.ts */ across: number; /** traffic, 0 off the road and where roads meet */ traffic: number; /** cover and colour of fallen leaves, 0..1 */ litter: number; hue: number; feet: readonly RoadSeg[] }
/** Corner of a cut polygon: weights of the small triangle's corners. */
interface Cut { a: number; b: number; c: number; /** the edge that starts here lies on the kerb line or the back of the sidewalk */ rim: boolean }

export interface GroundOptions { /** terrain cells per block */ block: number; /** parts per block edge */ split: number; detail: boolean; /** low stone border where lawns meet paving */ edging?: boolean; /** stop after the lawns: the ground itself is not wanted */ dry?: boolean; /** called for every half-metre square that is lawn all over */ lawn?: (x: number, z: number, size: number, wild: number) => void }
export const NEAR: GroundOptions = { block: 1, split: 4, detail: true };
/** Beyond the detailed streets: same heights, no kerbs. */ export const MIDDLE: GroundOptions = { block: 1, split: 1, detail: false };
export const FAR: GroundOptions = { block: 2, split: 1, detail: false };

export function buildGround(ix: CityIndex, cx: number, cz: number, b: Builder, opt: GroundOptions, sidewalk?: { vertices: number[]; indices: number[] }): void {
  const t = ix.data.terrain, [i0, i1] = chunkCells(t, cx, 'x'), [j0, j1] = chunkCells(t, cz, 'z');
  if (i1 <= i0 || j1 <= j0) return;
  const { block, split } = opt, size = t.step * block, sub = size / split;
  const nx = Math.ceil((i1 - i0) / block), nz = Math.ceil((j1 - j0) / block), gx = nx * split + 1, gz = nz * split + 1, ox = t.x0 + i0 * t.step, oz = t.z0 + j0 * t.step;
  const lastX = t.x0 + (t.nx - 1) * t.step, lastZ = t.z0 + (t.nz - 1) * t.step;
  const x1 = ox + nx * size, z1 = oz + nz * size;
  const crossings = ix.data.points.filter((p) => p.kind === 'crossing' && p.position.x > ox - 15 && p.position.x < x1 + 15 && p.position.z > oz - 15 && p.position.z < z1 + 15).map((p) => p.position);
  const areas = ix.areas.filter((a) => a.maxX > ox - 8 && a.minX < x1 + 8 && a.maxZ > oz - 8 && a.minZ < z1 + 8);
  // Only the nearest ground shows leaves; the pass that asks for lawns throws the vertices away.
  const grove = opt.detail && !opt.dry ? new Grove(treesAround(ix, cx, cz)) : null, parks = areas.filter((a) => a.kind === 'park' && a.name);
  const campus = areas.filter((a) => a.kind === 'university'), river = ix.data.areas.filter((a) => a.kind === 'river');
  const fence = campus.flatMap((a) => a.ring.map((p, i) => [a.ring[(i || a.ring.length) - 1], p] as const)).filter(([p, q]) => Math.max(p[0], q[0]) > ox - 2 && Math.min(p[0], q[0]) < x1 + 2 && Math.max(p[1], q[1]) > oz - 2 && Math.min(p[1], q[1]) < z1 + 2);

  // Sample the distance fields. Queries are grouped into tiles so each point only looks at nearby segments.
  const S: Sample[] = new Array(gx * gz), TILE = 16;
  for (let tz = 0; tz < gz; tz += TILE) for (let tx = 0; tx < gx; tx += TILE) {
    const ax = ox + tx * sub, az = oz + tz * sub, bx = ax + TILE * sub, bz = az + TILE * sub;
    const drive = ix.drive.in(ax, az, bx, bz).sort((p, q) => p.chain - q.chain), feet = ix.foot.in(ax, az, bx, bz), prints = ix.footprints.in(ax - 9, az - 9, bx + 9, bz + 9);
    const near = areas.filter((a) => a.kind !== 'university' && AREA[a.kind] && a.maxX > ax - 8 && a.minX < bx + 8 && a.maxZ > az - 8 && a.minZ < bz + 8);
    for (let j = tz; j < Math.min(gz, tz + TILE); j++) for (let i = tx; i < Math.min(gx, tx + TILE); i++) {
      const x = Math.min(lastX, ox + i * sub), z = Math.min(lastZ, oz + j * sub), f = new Float32Array(F).fill(8);
      // Roads: plain minimum inside one street, rounded corner between different streets.
      let d = 99, dHalf = 0, k = 0, gutter = 0, paving = 0, across = 0, traffic = 0, nearest = 99, second = 99;
      while (k < drive.length) {
        const chain = drive[k].chain; let e = 99, eHalf = 0;
        for (; k < drive.length && drive[k].chain === chain; k++) { const s = drive[k], q = segDist(x, z, s.ax, s.az, s.bx, s.bz) - s.half; if (q < e) { e = q; eHalf = s.half; if (opt.detail && q < Math.min(nearest, 1)) { const vx = s.bx - s.ax, vz = s.bz - s.az, l = Math.hypot(vx, vz) || 1, way = heading(ix.data.roads[s.road]), lanes = Math.max(1, Math.round(s.half * 2 / 3.3)); across = way * ((z - s.az) * vx - (x - s.ax) * vz) / l + (lanes % 2 ? 1.55 : 0); traffic = TRAFFIC[ix.data.roads[s.road].kind] ?? 0; } } if (s.walk && q - s.walk < f[1]) { f[1] = q - s.walk; gutter = s.gutter; paving = s.paving; } }
        if (e < nearest) { second = nearest; nearest = e; } else second = Math.min(second, e);
        if (d === 99) { d = e; dHalf = eHalf; continue; }
        const r = Math.min(6, 1.2 + 0.5 * Math.min(dHalf, eHalf)), u = Math.max(0, r - d), v = Math.max(0, r - e);
        if (e < d) dHalf = eHalf;
        d = Math.max(r, Math.min(d, e)) - Math.hypot(u, v);
      }
      f[0] = Math.max(-8, Math.min(8, d));
      f[2] = Math.min(f[2], toPath(feet, x, z, opt.detail ? NARROWEST : 0));
      for (const a of near) {
        let e = 8; const n = a.ring.length; for (let p = 0, q = n - 1; p < n; q = p++) e = Math.min(e, segDist(x, z, a.ring[q][0], a.ring[q][1], a.ring[p][0], a.ring[p][1]));
        const at = LAYERS.indexOf(AREA[a.kind]); let v = inside(x, z, a.ring) ? -e : e;
        // The map still shows a finished building site over a park; the park is what is there.
        if (a.kind === 'construction' && v < 8) for (const q of parks) { let g = 8; const m = q.ring.length; for (let p = 0, w = m - 1; p < m; w = p++) g = Math.min(g, segDist(x, z, q.ring[w][0], q.ring[w][1], q.ring[p][0], q.ring[p][1])); v = Math.max(v, inside(x, z, q.ring) ? g : -g); }
        f[at] = Math.min(f[at], v);
      }
      for (const a of river) for (let p = 1; p < a.ring.length; p++) f[3] = Math.min(f[3], segDist(x, z, a.ring[p - 1][0], a.ring[p - 1][1], a.ring[p][0], a.ring[p][1]) - 5);
      let wall = 8; for (const p of prints) if (x > p.minX - 8 && x < p.maxX + 8 && z > p.minZ - 8 && z < p.maxZ + 8) for (let q = 0, r = p.ring.length - 1; q < p.ring.length; r = q++) wall = Math.min(wall, segDist(x, z, p.ring[r][0], p.ring[r][1], p.ring[q][0], p.ring[q][1]));
      // On campus the ground is lawn, paved close to buildings and paths.
      const onCampus = campus.some((a) => inside(x, z, a.ring)), lawn = Math.min(wall - 3.5, f[2] - 1.2, f[0] - 1.5); f[8] = onCampus ? lawn : -8; let rim = 8; for (const [p, q] of fence) rim = Math.min(rim, segDist(x, z, p[0], p[1], q[0], q[1])); rim = onCampus ? rim : -rim;
      const fallen = grove?.litter(x, z), bare = second < 2.5 ? Math.max(0, second / 2.5) : 1;
      const edge = Math.exp(-Math.abs(f[0]) / 0.35) * 0.75 + Math.exp(-wall / 0.4) * 0.6;
      S[j * gx + i] = { feet, across: acrossToWear(across), traffic: traffic * bare, litter: fallen?.cover ?? 0, hue: fallen?.hue ?? 0.3, f, x, z, gutter, paving, campus: onCampus, rim, lawn, deep: opt.detail && wall > 0.3 && prints.some((p) => p.info.owner === 'city' && p.info.kind !== 'roof' && x > p.minX && x < p.maxX && z > p.minZ && z < p.maxZ && inside(x, z, p.ring) && !p.holes.some((h) => inside(x, z, h))), y: ix.height(x, z), lift: opt.detail ? KERB_HEIGHT * kerbFactor(x, z, crossings) : 0, grime: Math.min(1, 0.15 + edge + noise(x * 0.35, z * 0.35) * 0.35), pool: noise(x * 0.16 + 40, z * 0.16) * 0.65 + noise(x * 0.6, z * 0.6 + 9) * 0.35 };
    }
  }
  const { holes } = ix.data;
  const openAt = (x: number, z: number): boolean => holes.some((h) => holeTouches(t, Math.floor((x - t.x0) / t.step), Math.floor((z - t.z0) / t.step), h));
  if (opt.lawn) {
    const free = (s: Sample): number => { let m = 8; for (let k = 0; k < 7; k++) m = Math.min(m, s.f[k]); return s.deep ? -1 : Math.min(m, s.campus || s.f[7] < 0 ? (s.f[7] < 0 ? 8 : s.f[8]) : -1); };
    for (let j = 0; j + 1 < gz; j++) for (let i = 0; i + 1 < gx; i++) { const q = [S[j * gx + i], S[j * gx + i + 1], S[(j + 1) * gx + i], S[(j + 1) * gx + i + 1]], m = Math.min(...q.map(free)); if (m <= 0.05 || openAt(q[0].x + sub / 2, q[0].z + sub / 2)) continue;
      // Thick and thin patches, taller along the edges where nobody mows.
      const { x, z } = q[0], thick = noise(x * 0.13, z * 0.13 + 50) * 0.6 + noise(x * 0.5 + 20, z * 0.5) * 0.4, times = thick < 0.34 ? 1 : thick < 0.5 ? 2 : thick < 0.62 ? 3 : 4; for (let n = 0; n < times; n++) opt.lawn(x, z, sub, n === 0 && (m < 0.7 || thick > 0.66) ? 1 : 0); }
  }
  if (opt.dry) return;
  const openBlock = (bi: number, bj: number): boolean => { for (let q = 0; q < block; q++) for (let p = 0; p < block; p++) { const ci = i0 + bi * block + p, cj = j0 + bj * block + q; if (ci < t.nx - 1 && cj < t.nz - 1 && holes.some((h) => holeTouches(t, ci, cj, h))) return true; } return false; };

  const chart = b.chart(nx * size, nz * size), shared = new Map<string, Map<number, number>>();
  const point = (l: Look, a: Sample, c: Sample, e: Sample, w: Cut, lift: number): number => {
    const x = a.x * w.a + c.x * w.b + e.x * w.c, z = a.z * w.a + c.z * w.b + e.z * w.c, y = a.y * w.a + c.y * w.b + e.y * w.c + lift;
    const kx = Math.round((x - ox) * 1024), kz = Math.round((z - oz) * 1024), key = kx * 262144 + kz, id = `${l.material}|${l.tint[0]}|${l.raised ? 1 : 0}`;
    let m = shared.get(id); if (!m) shared.set(id, m = new Map()); const old = m.get(key); if (old !== undefined) return old;
    const p = b.part(l.material), grime = a.grime * w.a + c.grime * w.b + e.grime * w.c, pool = a.pool * w.a + c.pool * w.b + e.pool * w.c;
    const road = l.material === 'asphalt', leafy = LEAFY.has(l.material), glow = l === LOOKS.road ? a.traffic * w.a + c.traffic * w.b + e.traffic * w.c : leafy ? a.litter * w.a + c.litter * w.b + e.litter * w.c : 0, spare = road ? a.across * w.a + c.across * w.b + e.across * w.c : leafy ? a.hue * w.a + c.hue * w.b + e.hue * w.c : 0;
    const v = b.vertex(p, [x, y, z], ix.normal(x, z), x, z, { tint: l.tint, grime, glow }, chart, x - ox, z - oz, pool, spare); m.set(key, v); return v;
  };
  const emit = (l: Look, a: Sample, c: Sample, e: Sample, poly: readonly Cut[]): void => {
    if (poly.length < 3) return;
    const lift = l.raised ? poly.map((w) => a.lift * w.a + c.lift * w.b + e.lift * w.c) : null, v = poly.map((w, i) => point(l, a, c, e, w, lift ? lift[i] : 0)), p = b.part(l.material);
    for (let i = 2; i < v.length; i++) if (v[0] !== v[i - 1] && v[i - 1] !== v[i] && v[i] !== v[0]) p.index.push(v[0], v[i - 1], v[i]);
    if (opt.edging && l === LOOKS.green) for (let i = 0; i < poly.length; i++) if (poly[i].rim) {
      const j = (i + 1) % poly.length, h = 0.055, W = 0.09, Q = (w: Cut): V3 => [a.x * w.a + c.x * w.b + e.x * w.c, a.y * w.a + c.y * w.b + e.y * w.c, a.z * w.a + c.z * w.b + e.z * w.c], p0 = Q(poly[i]), p1 = Q(poly[j]), dx = p1[0] - p0[0], dz = p1[2] - p0[2], n = Math.hypot(dx, dz); if (n < 0.02) continue;
      const ix2 = dz / n * W, iz2 = -dx / n * W, u0: V3 = [p0[0], p0[1] + h, p0[2]], u1: V3 = [p1[0], p1[1] + h, p1[2]], o = { tint: EDGE, grime: 0.65 }; b.mid(() => { b.quad('concrete', [p0[0], p0[1] - 0.05, p0[2]], [p1[0], p1[1] - 0.05, p1[2]], u1, u0, o); b.quad('concrete', u0, u1, [u1[0] + ix2, u1[1], u1[2] + iz2], [u0[0] + ix2, u0[1], u0[2] + iz2], o); });
    }
    if (!lift || !opt.detail) return;
    const at = (w: Cut): V3 => [a.x * w.a + c.x * w.b + e.x * w.c, a.y * w.a + c.y * w.b + e.y * w.c, a.z * w.a + c.z * w.b + e.z * w.c];
    for (let i = 0; i < poly.length; i++) if (poly[i].rim) {
      const j = (i + 1) % poly.length, p0 = at(poly[i]), p1 = at(poly[j]); if (Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) < 0.004) continue;
      b.quad('kerb', p0, p1, [p1[0], p1[1] + lift[j], p1[2]], [p0[0], p0[1] + lift[i], p0[2]], { tint: LOOKS.kerb.tint, grime: 0.7 });
      if (sidewalk) { const n = sidewalk.vertices.length / 3; sidewalk.vertices.push(...p0, ...p1, p1[0], p1[1] + lift[j], p1[2], p0[0], p0[1] + lift[i], p0[2]); sidewalk.indices.push(n, n + 1, n + 2, n, n + 2, n + 3); }
    }
    if (sidewalk) { const n = sidewalk.vertices.length / 3; poly.forEach((w, i) => { const q = at(w); sidewalk.vertices.push(q[0], q[1] + lift[i], q[2]); }); for (let i = 2; i < poly.length; i++) sidewalk.indices.push(n, n + i - 1, n + i); }
  };
  /** Splits a convex polygon where value = 0. The negative part comes first. exact: the value anywhere, for shapes too narrow to be read off the corners. */
  const cut = (poly: readonly Cut[], va: number, vb: number, vc: number, rim: boolean, exact?: (w: Cut) => number): [Cut[], Cut[]] => {
    const value = exact ?? ((w: Cut): number => va * w.a + vb * w.b + vc * w.c), neg: Cut[] = [], pos: Cut[] = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], fp = value(p), fq = value(q);
      if (fp < 0) neg.push(p); else pos.push(p);
      if (fp < 0 !== fq < 0) {
        const between = (s: number): Cut => ({ a: p.a + (q.a - p.a) * s, b: p.b + (q.b - p.b) * s, c: p.c + (q.c - p.c) * s, rim: false }); let s = fp / (fp - fq);
        if (exact) { let s0 = 0, s1 = 1, f0 = fp, f1 = fq; for (let k = 0; k < 6; k++) { const v = exact(between(s)); if (Math.abs(v) < 0.003) break; if (v < 0 === f0 < 0) { s0 = s; f0 = v; } else { s1 = s; f1 = v; } s = k % 2 ? (s0 + s1) / 2 : s0 + (s1 - s0) * f0 / (f0 - f1); } }
        const m = between(s);
        // The new edge along the cut starts where the outline leaves a side; the other piece keeps the old edge.
        neg.push({ ...m, rim: fp < 0 ? rim : p.rim }); pos.push({ ...m, rim: fp < 0 ? p.rim : rim });
      }
    }
    return [neg, pos];
  };
  const layers = (foot: Look, yard: Look): readonly (readonly [number, Look])[] => [[2, foot], [3, LOOKS.water], [4, LOOKS.pitch], [5, LOOKS.parking], [6, LOOKS.paving], [7, LOOKS.green], [8, yard]];
  const inTown = layers(LOOKS.foot, LOOKS.yard), inCampus = layers(LOOKS.campusFoot, LOOKS.campusYard);
  const triangle = (a: Sample, c: Sample, e: Sample): void => {
    if (a.deep && c.deep && e.deep) return;
    let poly: Cut[] = [{ a: 1, b: 0, c: 0, rim: false }, { a: 0, b: 1, c: 0, rim: false }, { a: 0, b: 0, c: 1, rim: false }], side: Cut[];
    [side, poly] = cut(poly, a.f[0], c.f[0], e.f[0], true); side = side.map((w) => ({ ...w, rim: false }));
    if (opt.detail && side.length > 2 && (a.gutter > 0 || c.gutter > 0 || e.gutter > 0)) { let strip: Cut[], open: Cut[]; [strip, side] = cut(side, -a.f[0] - a.gutter, -c.f[0] - c.gutter, -e.f[0] - e.gutter, false); [strip, open] = cut(strip, a.f[1], c.f[1], e.f[1], false); emit(LOOKS.gutter, a, c, e, strip); emit(LOOKS.road, a, c, e, open); }
    emit(LOOKS.road, a, c, e, side); if (poly.length < 3) return;
    let zone: Cut[]; [zone, poly] = cut(poly, a.f[1], c.f[1], e.f[1], true);
    if (zone.length > 2) {
      if (opt.detail) { const [kerb, walk] = cut(zone, a.f[0] - KERB_WIDTH, c.f[0] - KERB_WIDTH, e.f[0] - KERB_WIDTH, false); emit(LOOKS.kerb, a, c, e, kerb); emit(WALKS[a.paving], a, c, e, walk); }
      else emit({ ...LOOKS.walk, raised: false }, a, c, e, zone);
    }
    // The edge of the campus is cut like any other border: paving slabs inside, asphalt from wall to wall outside.
    const mixed = a.campus !== c.campus || c.campus !== e.campus, value = (q: Sample, k: number, inner: boolean): number => (k < 8 || !mixed ? q.f[k] : inner ? q.lawn : -1);
    const cover = (rest: Cut[], inner: boolean): void => { for (const [k, l] of inner ? inCampus : inTown) { if (rest.length < 3) return; const path = k === 2 && opt.detail ? (more: number) => (w: Cut): number => toPath(a.feet, a.x * w.a + c.x * w.b + e.x * w.c, a.z * w.a + c.z * w.b + e.z * w.c, NARROWEST) + more : null; [side, rest] = cut(rest, value(a, k, inner), value(c, k, inner), value(e, k, inner), opt.edging === true, path?.(0)); if (path && inner && side.length > 2) { let band: Cut[]; [side, band] = cut(side, 0, 0, 0, false, path(PATH_RIM)); emit(LOOKS.pathRim, a, c, e, band); } emit(l, a, c, e, side); } emit(LOOKS.green, a, c, e, rest); };
    if (!mixed) { cover(poly, a.campus); return; } const [outer, inner] = cut(poly, a.rim, c.rim, e.rim, false); cover(outer, false); cover(inner, true);
  };
  /** Index of the only surface of a triangle's samples, or -1 when a boundary may pass through it. */
  const single = (list: readonly Sample[]): number => {
    let k = 0; const deep = list.filter((s) => s.deep).length; if (deep && deep < list.length) return -1;
    for (; k < F; k++) { let neg = 0; for (const s of list) if (s.f[k] < 0) neg++; if (neg === list.length) break; if (neg) return -1; }
    if (k === 0 && list.some((s) => s.gutter > 0 && s.f[0] > -s.gutter - 0.01 && s.f[1] < 0.5)) return -1;
    if ((k === 2 || k === 8) && list.some((s) => s.campus !== list[0].campus)) return -1;
    if (k === 2 && opt.detail && list[0].campus && list.some((s) => s.f[2] > -PATH_RIM)) return -1;
    return k === 1 ? -1 : k;
  };
  const wholes: (readonly Sample[] | null)[] = [], kinds: number[] = [];
  const corner = (bi: number, bj: number, u: number, v: number): Sample => S[(bj * split + v) * gx + bi * split + u];
  for (let bj = 0; bj < nz; bj++) for (let bi = 0; bi < nx; bi++) for (let half = 0; half < 2; half++) {
    const list: Sample[] = [];
    for (let v = 0; v <= split; v++) for (let u = 0; u <= split; u++) if (half === 0 ? u + v <= split : u + v >= split) list.push(corner(bi, bj, u, v));
    const k = split > 1 ? single(list) : -1; wholes.push(k >= 0 ? list : null); kinds.push(k);
  }
  const isWhole = (bi: number, bj: number, half: number): boolean => bi >= 0 && bj >= 0 && bi < nx && bj < nz && wholes[(bj * nx + bi) * 2 + half] !== null;
  for (let bj = 0; bj < nz; bj++) for (let bi = 0; bi < nx; bi++) {
    if (holes.length && openBlock(bi, bj)) continue;
    for (let half = 0; half < 2; half++) {
      const id = (bj * nx + bi) * 2 + half;
      if (wholes[id]) {
        if (wholes[id]![0].deep) continue;
        // One surface: a single triangle, with extra points on edges whose neighbour is cut finer, so no gaps open.
        const s = split, g = (u: number, v: number): Sample => corner(bi, bj, u, v), l = kinds[id] === 0 ? LOOKS.road : kinds[id] === F ? LOOKS.green : (wholes[id]![0].campus ? inCampus : inTown)[kinds[id] - 2][1];
        const sides: readonly { from: P; to: P; fine: boolean }[] = half === 0
          ? [{ from: [0, 0], to: [0, s], fine: !isWhole(bi - 1, bj, 1) }, { from: [0, s], to: [s, 0], fine: !isWhole(bi, bj, 1) }, { from: [s, 0], to: [0, 0], fine: !isWhole(bi, bj - 1, 1) }]
          : [{ from: [s, 0], to: [0, s], fine: !isWhole(bi, bj, 0) }, { from: [0, s], to: [s, s], fine: !isWhole(bi, bj + 1, 0) }, { from: [s, s], to: [s, 0], fine: !isWhole(bi + 1, bj, 0) }];
        const loop: Sample[] = [];
        for (const e of sides) { loop.push(g(...e.from)); if (e.fine) for (let q = 1; q < s; q++) loop.push(g(e.from[0] + (e.to[0] - e.from[0]) * q / s, e.from[1] + (e.to[1] - e.from[1]) * q / s)); }
        const one: Cut = { a: 1, b: 0, c: 0, rim: false }, p = b.part(l.material), v = loop.map((q) => point(l, q, q, q, one, 0));
        if (v.length === 3) p.index.push(v[0], v[1], v[2]);
        else {
          const [A, B, C] = sides.map((e) => g(...e.from)), mid = point(l, A, B, C, { a: 1 / 3, b: 1 / 3, c: 1 / 3, rim: false }, 0);
          for (let q = 0; q < v.length; q++) p.index.push(mid, v[q], v[(q + 1) % v.length]);
        }
        continue;
      }
      for (let v = 0; v < split; v++) for (let u = 0; u < split; u++) {
        const a = corner(bi, bj, u, v), r = corner(bi, bj, u + 1, v), d = corner(bi, bj, u, v + 1), e = corner(bi, bj, u + 1, v + 1);
        if (half === 0 ? u + v < split : u + v >= split) triangle(a, d, r);
        if (half === 0 ? u + v < split - 1 : u + v >= split - 1) triangle(r, d, e);
      }
    }
  }
  if (opt.detail) {
    // A short apron closes the hairline between this mesh and the simplified far ground.
    for (const [n, get] of [[gx, (i: number) => S[i]], [gz, (i: number) => S[i * gx + gx - 1]], [gx, (i: number) => S[(gz - 1) * gx + gx - 1 - i]], [gz, (i: number) => S[(gz - 1 - i) * gx]]] as const)
      for (let i = split; i < n; i += split) { const p = get(i), q = get(i - split), mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2; if (openAt(mx - 0.1, mz - 0.1) || openAt(mx + 0.1, mz + 0.1)) continue; b.quad('concrete', [p.x, p.y - 1.5, p.z], [q.x, q.y - 1.5, q.z], [q.x, q.y, q.z], [p.x, p.y, p.z], { tint: LOOKS.yard.tint, chart, cuv: [0, 0, 0, 0, 0, 0, 0, 0] }); }
  }
}
type P = [number, number];

/** Lays a convex outline on the terrain, cut along the terrain triangles so that it keeps a constant height above them. */
export function drape(ix: CityIndex, b: Builder, m: string, outline: readonly P[], lift: number, tint: Rgb, uvOf?: (x: number, z: number) => P, o: { grime?: number; glow?: number } = {}): void {
  const t = ix.data.terrain; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of outline) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const clip = (poly: P[], f: (p: P) => number): P[] => {
    const out: P[] = [];
    for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], a = f(p), c = f(q); if (a >= 0) out.push(p); if (a >= 0 !== c >= 0) { const s = a / (a - c); out.push([p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s]); } }
    return out;
  };
  let sum = 0; for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) sum += outline[j][0] * outline[i][1] - outline[i][0] * outline[j][1];
  const ccw = sum > 0 ? [...outline].reverse() : [...outline], chart = b.chart(x1 - x0, z1 - z0), p = b.part(m);
  for (let j = Math.floor((z0 - t.z0) / t.step); j <= Math.floor((z1 - t.z0) / t.step); j++) for (let i = Math.floor((x0 - t.x0) / t.step); i <= Math.floor((x1 - t.x0) / t.step); i++) {
    const cx = t.x0 + i * t.step, cz = t.z0 + j * t.step;
    let cell = clip(clip(clip(clip(ccw, (q) => q[0] - cx), (q) => cx + t.step - q[0]), (q) => q[1] - cz), (q) => cz + t.step - q[1]);
    if (cell.length < 3) continue;
    for (const s of [1, -1]) {
      const poly = clip(cell, (q) => s * (t.step - (q[0] - cx) - (q[1] - cz))); if (poly.length < 3) continue;
      const v = poly.map(([x, z]) => { const [u, w] = uvOf ? uvOf(x, z) : [x, z]; return b.vertex(p, [x, ix.height(x, z) + lift, z], ix.normal(x, z), u, w, { tint, ...o }, chart, x - x0, z - z0, 0, 0); });
      for (let k = 2; k < v.length; k++) p.index.push(v[0], v[k - 1], v[k]);
    }
  }
}
export const chunkOrigin = (ix: CityIndex, cx: number, cz: number): V3 => { const x = (cx + 0.5) * CHUNK, z = (cz + 0.5) * CHUNK; return [x, Math.round(ix.height(x, z)), z]; };

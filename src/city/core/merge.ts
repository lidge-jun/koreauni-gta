/** Joins the parts of a chunk that can be drawn together, sorts their triangles by squares, and keeps one plain shape for shadows. */
import type { GeoData, PartData } from './geo.ts';
import { familyOf, surfaceIndex, SURFACE_ROWS } from './surface.ts';

/** Parts are shown and hidden in squares of this size, metres. */
export const TILE = 32;
/** Low and high corner in metres from the chunk's origin. */
export type Extent = readonly [number, number, number, number, number, number];
/** Triangles that are shown and hidden together. id: chunk, in the simplified city. */
export interface Block { tier: number; box: Extent; /** in the index */ start: number; count: number; id?: string }
/** tier is that of the nearest block. */
export interface MeshPart extends PartData { blocks: readonly Block[] }
export interface ShadowShape { position: Float32Array; index: Uint32Array; blocks: readonly Block[] }
export interface MergedGeo extends Omit<GeoData, 'parts'> { parts: MeshPart[]; shadow: ShadowShape | null }

interface Piece { p: PartData; /** corners, three per triangle */ corners: number[] | Uint16Array | Uint32Array; surface: number }
interface Group { tier: number; id?: string; pieces: Piece[] }
const SMALLEST_SHADOW = 0.3;
/** Number of the square and distance step in one key. */
const squareOf = (a: Float32Array, q: number, r: number, s: number, tier: number): number => ((Math.floor((a[q * 3] + a[r * 3] + a[s * 3]) / 3 / TILE) + 512) * 1024 + Math.floor((a[q * 3 + 2] + a[r * 3 + 2] + a[s * 3 + 2]) / 3 / TILE) + 512) * 4 + tier;

export function merge(g: GeoData, far = false): MergedGeo {
  const out = new Map<string, Map<number, Group>>();
  for (const p of g.parts) {
    const family = familyOf(p.material, p.tier, far), surface = family ? surfaceIndex(p.material)! : -1, material = family ?? p.material; let groups = out.get(material); if (!groups) out.set(material, groups = new Map()); const own = new Map<number, number[]>();
    for (let i = 0; i < p.index.length; i += 3) { const q = p.index[i], r = p.index[i + 1], s = p.index[i + 2], k = squareOf(p.position, q, r, s, p.tier); let c = own.get(k); if (!c) own.set(k, c = []); c.push(q, r, s); }
    for (const [k, corners] of own) { const e = groups.get(k), piece = { p, corners, surface }; if (e) e.pieces.push(piece); else groups.set(k, { tier: p.tier, pieces: [piece] }); }
  }
  const parts = [...out].map(([m, groups]) => join(m, [...groups].sort((a, b) => a[0] - b[0]).map((e) => e[1])));
  return { ...g, parts, triangles: parts.reduce((n, p) => n + p.index.length / 3, 0), shadow: shadowOf(g.parts) };
}

/** One mesh from the same part of many chunks; every chunk stays a block of its own. */
export const stack = (material: string, chunks: readonly { id: string; part: MeshPart }[]): MeshPart => join(material, chunks.map(({ id, part }) => ({ tier: 0, id, pieces: [{ p: part, corners: part.index, surface: -1 }] })));
function join(material: string, groups: readonly Group[]): MeshPart {
  const pieces = groups.flatMap((q) => q.pieces), tier = groups.reduce((n, q) => Math.min(n, q.tier), 3);
  // First pass: which vertices each piece needs.
  const maps = pieces.map(({ p, corners }) => { const map = new Int32Array(p.position.length / 3).fill(-1); let n = 0; for (let i = 0; i < corners.length; i++) if (map[corners[i]] < 0) map[corners[i]] = n++; return { map, n }; });
  const count = maps.reduce((n, m) => n + m.n, 0), corners = pieces.reduce((n, p) => n + p.corners.length, 0), first = pieces[0].p, short = first.uv1 instanceof Uint16Array;
  const position = new Float32Array(count * 3), normal = new Int8Array(count * 4), uv = new Float32Array(count * 2), uv1 = first.uv1 ? (short ? new Uint16Array(count * 2) : new Float32Array(count * 2)) : null, tint = new Uint8Array(count * 4), wear = new Uint8Array(count * 4);
  const light = pieces.some((q) => q.p.light) ? new Uint8Array(count * 4) : null, facade = first.facade ? new Float32Array(count * 4) : null, index = count < 65536 ? new Uint16Array(corners) : new Uint32Array(corners); let base = 0, at = 0;
  pieces.forEach(({ p, corners: c, surface }, k) => {
    const { map, n } = maps[k], m = surface < 0 ? null : SURFACE_ROWS[surface].colour;
    for (let v = 0; v < map.length; v++) {
      if (map[v] < 0) continue; const t = base + map[v];
      for (let i = 0; i < 3; i++) { position[t * 3 + i] = p.position[v * 3 + i]; normal[t * 4 + i] = p.normal[v * 4 + i]; tint[t * 4 + i] = m ? Math.round(p.tint[v * 4 + i] * m[i]) : p.tint[v * 4 + i]; }
      normal[t * 4 + 3] = surface < 0 ? p.normal[v * 4 + 3] : surface; tint[t * 4 + 3] = p.tint[v * 4 + 3];
      for (let i = 0; i < 2; i++) { uv[t * 2 + i] = p.uv[v * 2 + i]; if (uv1) uv1[t * 2 + i] = p.uv1![v * 2 + i]; }
      for (let i = 0; i < 4; i++) { wear[t * 4 + i] = p.wear[v * 4 + i]; if (light && p.light) light[t * 4 + i] = p.light[v * 4 + i]; if (facade) facade[t * 4 + i] = p.facade![v * 4 + i]; }
    }
    for (let i = 0; i < c.length; i++) index[at++] = base + map[c[i]]; base += n;
  });
  let from = 0; const blocks = groups.map((q): Block => { const n = q.pieces.reduce((k, p) => k + p.corners.length, 0), b = { tier: q.tier, start: from, count: n, box: extentOf(position, index, from, n), ...(q.id === undefined ? {} : { id: q.id }) }; from += n; return b; });
  return { material, shadow: false, tier, position, normal, uv, uv1, tint, wear, light, facade, index, blocks };
}

export function extentOf(a: Float32Array, index: Uint16Array | Uint32Array, start: number, count: number): Extent {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = start; i < start + count; i++) { const k = index[i] * 3, x = a[k], y = a[k + 1], z = a[k + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  return [x0, y0, z0, x1, y1, z1];
}

/** Everything that throws a shadow as one shape with shared corners. Pieces too small to show in a shadow map are left out. */
function shadowOf(parts: readonly PartData[]): ShadowShape | null {
  const ids = new Map<string, number>(), position: number[] = [], squares = new Map<number, number[]>();
  for (const p of parts) {
    if (!p.shadow || p.tier > 0 || p.material === 'glassClear') continue; const a = p.position, own = new Int32Array(a.length / 3).fill(-1);
    const corner = (v: number): number => { if (own[v] >= 0) return own[v]; const x = a[v * 3], y = a[v * 3 + 1], z = a[v * 3 + 2], k = `${Math.round(x * 200)} ${Math.round(y * 200)} ${Math.round(z * 200)}`; let i = ids.get(k); if (i === undefined) { ids.set(k, i = position.length / 3); position.push(x, y, z); } return own[v] = i; };
    const edge = (q: number, r: number): number => Math.hypot(a[q * 3] - a[r * 3], a[q * 3 + 1] - a[r * 3 + 1], a[q * 3 + 2] - a[r * 3 + 2]);
    for (let i = 0; i < p.index.length; i += 3) { const [q, r, s] = [p.index[i], p.index[i + 1], p.index[i + 2]]; if (Math.max(edge(q, r), edge(r, s), edge(s, q)) < SMALLEST_SHADOW) continue; const c = [corner(q), corner(r), corner(s)]; if (c[0] === c[1] || c[1] === c[2] || c[2] === c[0]) continue; const k = squareOf(a, q, r, s, 0), e = squares.get(k); if (e) e.push(...c); else squares.set(k, c); }
  }
  if (!squares.size) return null; const at = Float32Array.from(position), size = [...squares.values()].reduce((n, c) => n + c.length, 0), index = new Uint32Array(size); let to = 0; for (const c of squares.values()) { index.set(c, to); to += c.length; } let from = 0; return { position: at, index, blocks: [...squares.values()].map((c): Block => { const b = { tier: 0, start: from, count: c.length, box: extentOf(at, index, from, c.length) }; from += c.length; return b; }) };
}

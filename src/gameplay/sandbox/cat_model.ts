import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, Group, LineBasicMaterial, LineSegments, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, MeshStandardNodeMaterial, SphereGeometry, Vector3 } from 'three/webgpu';
import type { Material, Node, Object3D } from 'three/webgpu';
import { attribute, normalLocal, positionGeometry, positionLocal, vec3, vertexColor } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { StreetCat } from '../content.ts';

type Coat = StreetCat['coat'];
type At = readonly [number, number, number];
/** Coats seen on Korean streets: cheese tabby, mackerel tabby, tuxedo, three-coloured and black. */
const FURS: Readonly<Record<Coat, { base: string; dark: string; light: string; tabby: number; white: number; patches: boolean; iris: string; nose: string }>> = {
  orange: { base: '#c07a38', dark: '#8d4a1a', light: '#efdcc0', tabby: 0.75, white: 0.5, patches: false, iris: '#c08a2c', nose: '#c9857a' }, grey: { base: '#8a8171', dark: '#2f2b26', light: '#c9bfac', tabby: 0.95, white: 0.25, patches: false, iris: '#9aa53f', nose: '#9c5d50' },
  tuxedo: { base: '#1d1b1c', dark: '#121112', light: '#efebe2', tabby: 0, white: 0.8, patches: false, iris: '#b7b13d', nose: '#2a2223' }, calico: { base: '#efe9dd', dark: '#262120', light: '#c07232', tabby: 0, white: 0, patches: true, iris: '#b08d30', nose: '#d29a90' }, black: { base: '#1b191a', dark: '#0f0e0f', light: '#2b2728', tabby: 0.15, white: 0, patches: false, iris: '#c2a02e', nose: '#1a1617' },
};
/** Layers of fur, and its length in metres. */
const SHELLS = 9, FUR_M: Readonly<Record<Part, number>> = { body: 0.0075, sit: 0.0075, head: 0.0042, leg: 0.0036, tail: 0.0062 };
const blot = (x: number, y: number, z: number): number => 0.5 + 0.28 * Math.sin(x * 21 + Math.sin(z * 15.7) * 1.9 + 0.4) + 0.24 * Math.cos(y * 17.3 + z * 19.1 + x * 9 + 0.7);
const smooth = (a: number, b: number, v: number): number => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
type Part = 'body' | 'sit' | 'head' | 'leg' | 'tail';

/** Paints every corner by where it lies on the cat; at is the place of the part, which has its own origin when it moves. */
function dye(g: BufferGeometry, coat: Coat, part: Part, at: At): BufferGeometry {
  const f = FURS[coat], p = g.getAttribute('position'), out = new Float32Array(p.count * 3), base = new Color(f.base), dark = new Color(f.dark), light = new Color(f.light), c = new Color();
  for (let i = 0; i < p.count; i++) {
    const lx = p.getX(i), ly = p.getY(i), lz = p.getZ(i), x = lx + at[0], y = ly + at[1], z = lz + at[2]; c.copy(base);
    if (f.patches) { const b = blot(x, y, z * 0.9), low = part === 'leg' ? 0.35 : smooth(0.13, 0.2, y); if (b > 0.62) c.lerp(dark, smooth(0.62, 0.66, b) * low); else if (b < 0.4) c.lerp(light, smooth(0.4, 0.36, b) * low); }
    if (f.tabby > 0) {
      const wave = part === 'tail' ? Math.sin(Math.hypot(ly, lz) * 150) : part === 'leg' ? Math.sin(y * 170 + z * 25) * 0.8 : part === 'head' ? Math.sin(lx * 330 + Math.sign(lx) * ly * 60) * smooth(0.008, 0.03, ly) + smooth(0.034, 0.042, Math.abs(lx)) * Math.sin(ly * 260) * 0.8 : part === 'sit' ? Math.sin((z * 0.75 - y * 0.6) * 190 + Math.sin(y * 30) * 1.2) * smooth(-0.035, 0, z) : Math.sin(z * 185 + Math.sin(y * 34 + z * 9) * 1.5) * smooth(0.13, 0.19, y), spine = part === 'body' ? smooth(0.012, 0.004, Math.abs(x)) * smooth(0.24, 0.255, y) : 0;
      c.lerp(dark, Math.max(smooth(0.25, 0.8, wave) * 0.8, spine) * f.tabby); if (part === 'tail') c.lerp(dark, smooth(0.2, 0.25, Math.hypot(ly, lz)) * f.tabby * 0.8);
    }
    // Belly, bib, muzzle and socks.
    if (!f.patches && f.white > 0) {
      const belly = part === 'body' ? smooth(0.165, 0.135, y) : part === 'sit' ? Math.max(smooth(0.03, 0.02, y), smooth(0.07, 0.05, y) * smooth(-0.03, -0.045, z)) : 0, bib = part === 'body' ? smooth(-0.12, -0.17, z) * smooth(0.045, 0.02, Math.abs(x)) * smooth(0.262, 0.235, y) : part === 'sit' ? smooth(-0.03, -0.055, z) * smooth(0.034, 0.018, Math.abs(x)) * smooth(0.1, 0.13, y) : 0, sock = part === 'leg' ? smooth(0.075, 0.05, y) : 0, face = part === 'head' ? smooth(-0.022, -0.036, lz) * smooth(0.004, -0.008, ly) + smooth(-0.014, -0.026, ly) * 0.9 : 0;
      c.lerp(light, Math.min(1, Math.max(belly, bib, sock, face)) * (f.white > 0.6 ? 1 : f.white * 1.5));
    }
    // Fur is never one flat colour.
    c.multiplyScalar(0.88 + 0.24 * blot(x * 3.7, y * 3.1, z * 3.9)); out.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new BufferAttribute(out, 3)); return g;
}
function mesh(pos: number[], idx: number[]): BufferGeometry { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); g.computeVertexNormals(); return g; }
/** Rings around a line, each with its own half width and half height; both ends are closed. */
function loft(line: readonly At[], wide: readonly number[], high: readonly number[], rings: number, around: number): BufferGeometry {
  const curve = new CatmullRomCurve3(line.map((q) => new Vector3(...q))), pos: number[] = [], idx: number[] = [], up = new Vector3(), side = new Vector3(1, 0, 0), t = new Vector3(), p = new Vector3();
  const at = (r: readonly number[], u: number): number => { const f = u * (r.length - 1), i = Math.min(r.length - 2, Math.floor(f)), k = f - i, a = r[Math.max(0, i - 1)]!, b = r[i]!, c = r[i + 1]!, d = r[Math.min(r.length - 1, i + 2)]!; return b + 0.5 * k * (c - a + k * (2 * a - 5 * b + 4 * c - d + k * (3 * (b - c) + d - a))); };
  for (let i = 0; i <= rings; i++) {
    // Rounded ends: the first and last rings close quickly.
    const u = i / rings, end = Math.min(1, Math.sqrt(Math.max(0.0025, Math.min(u, 1 - u) * 11))); curve.getPoint(u, p); curve.getTangent(u, t); up.crossVectors(t, side).normalize(); if (up.lengthSq() < 0.5) up.set(0, 1, 0);
    for (let j = 0; j < around; j++) { const a = (j / around) * Math.PI * 2, w = Math.cos(a) * at(wide, u) * end, h = Math.sin(a) * at(high, u) * end; pos.push(p.x + w, p.y + up.y * h, p.z + up.z * h); }
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < around; j++) { const a = i * around + j, b = i * around + ((j + 1) % around); idx.push(a, a + around, b, b, a + around, b + around); }
  const g = mesh(pos, idx), n = g.getAttribute('normal'), q = g.getAttribute('position'); let out = 0; for (let j = 0; j < around; j++) { const k = Math.floor(rings / 2) * around + j; curve.getPoint(0.5, p); out += (q.getX(k) - p.x) * n.getX(k) + (q.getY(k) - p.y) * n.getY(k); }
  if (out < 0) { g.setIndex(idx.map((_, k) => idx[k - (k % 3) + (2 - (k % 3))]!)); g.computeVertexNormals(); } return g;
}
const ball = (x: number, y: number, z: number, rx: number, ry: number, rz: number, w = 20, h = 14): BufferGeometry => { const g = new SphereGeometry(1, w, h); g.scale(rx, ry, rz); g.computeVertexNormals(); g.translate(x, y, z); g.deleteAttribute('uv'); return g; };
/** A hollow ear: an outer shell and a paler inside. */
function ear(side: number): { fur: BufferGeometry; skin: BufferGeometry } {
  const make = (w: number, h: number, bulge: number, lift: number): BufferGeometry => { const pos: number[] = [], idx: number[] = [], n = 8, m = 7; for (let i = 0; i <= m; i++) for (let j = 0; j <= n; j++) { const v = i / m, u = (j / n) * 2 - 1, half = w * (1 - v ** 1.5) * (1 + 0.25 * v); pos.push(u * half, v * h, bulge * (1 - u * u) * (1 - v * 0.6) + lift); } for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j; idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); idx.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); } const g = mesh(pos, idx), nn = g.getAttribute('normal'); for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 0.3, lift > 0 ? 1 : -1); g.rotateX(0.12); g.rotateY(side * -0.35); g.rotateZ(side * -0.3); g.translate(side * 0.0275, 0.026, 0.004); return g; };
  return { fur: make(0.0185, 0.043, 0.012, 0.001), skin: make(0.0135, 0.034, 0.011, -0.0012) };
}
/** The same skin several times over; the layer number tells the shader how far out it lies. */
function shells(g: BufferGeometry, length: number): BufferGeometry {
  const count = g.getAttribute('position').count, from = g.getIndex()!, idx = new Uint32Array(from.count * SHELLS), fur = new Float32Array(count * SHELLS), out = new BufferGeometry();
  for (const name of ['position', 'normal', 'color'] as const) { const a = g.getAttribute(name).array as Float32Array, b = new Float32Array(a.length * SHELLS); for (let s = 0; s < SHELLS; s++) b.set(a, s * a.length); out.setAttribute(name, new BufferAttribute(b, 3)); }
  for (let s = 0; s < SHELLS; s++) { fur.fill(s / (SHELLS - 1), s * count, (s + 1) * count); for (let i = 0; i < from.count; i++) idx[s * from.count + i] = from.getX(i) + s * count; }
  out.setAttribute('hair', new BufferAttribute(new Float32Array(count * SHELLS).fill(length), 1)); out.setAttribute('fur', new BufferAttribute(fur, 1)); out.setIndex(new BufferAttribute(idx, 1)); g.dispose(); return out;
}
/** Hair by layers: each strand ends at its own height, is dark at the root and hangs a little. */
function furMaterial(): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ roughness: 0.92 }), h = attribute('fur', 'float') as unknown as Node<'float'>, p = positionGeometry.mul(vec3(760, 760, 420)), cell = p.floor(), rnd = cell.dot(vec3(127.1, 311.7, 74.7)).sin().mul(43758.5453).fract(), middle = p.fract().sub(0.5).length();
  const long = h.mul(attribute('hair', 'float') as unknown as Node<'float'>); m.positionNode = positionLocal.add(normalLocal.mul(long)).add(vec3(0, long.mul(h).mul(-0.3), long.mul(0.35)));
  m.colorNode = (vertexColor() as unknown as Node<'vec3'>).mul(h.mul(0.55).add(0.58)).mul(rnd.mul(0.22).add(0.9)) as never;
  m.maskNode = h.lessThan(0.01).or(rnd.greaterThan(h.mul(0.92)).and(middle.lessThan(h.mul(-0.42).add(0.86)))) as never; return m;
}
export interface CatSkins { fur: Material; pink: Map<Coat, Material>; iris: Map<Coat, Material>; pupil: Material; whisker: Material; ear: Material }
export const catSkins = (): CatSkins => ({
  fur: furMaterial(), pink: new Map(Object.entries(FURS).map(([k, f]) => [k as Coat, new MeshStandardMaterial({ color: f.nose, roughness: 0.5 })])), iris: new Map(Object.entries(FURS).map(([k, f]) => [k as Coat, new MeshPhysicalMaterial({ color: f.iris, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04 })])),
  pupil: new MeshStandardMaterial({ color: 0x050405, roughness: 0.12 }), whisker: new LineBasicMaterial({ color: 0xf2efe8, transparent: true, opacity: 0.55 }), ear: new MeshStandardMaterial({ color: 0xb98577, roughness: 0.8 }),
});

interface Leg { hip: Group; knee: Group; hock: Group | null; upper: number; lower: number; foot: number; at: At; front: boolean; phase: { walk: number; run: number } }
interface Head { root: Group; eyes: Object3D[] }
export interface CatMove { /** m/s */ speed: number; /** 0..1 being stroked */ happy: number; /** seconds, different for every cat */ time: number; dt: number; /** metres from the camera */ distance: number }

export class CatBody {
  readonly root = new Group();
  /** Seconds until the ground under it is looked at again, its height above the map, and the height shown. */ look = 0; lift = 0; shown = 0;
  private readonly stand = new Group(); private readonly sit = new Group(); private readonly trunk = new Group();
  private readonly legs: Leg[] = []; private readonly tail: Group[] = []; private readonly sitTail: Group[] = []; private readonly heads: Head[] = []; private readonly coats: Mesh[] = []; private chest: Mesh;
  private phase = 0; private pace = 0; private up = 0; private layers = 0; private shadows = true;
  constructor(coat: Coat, k: CatSkins) {
    const hair = (g: BufferGeometry, part: Part, at: At = [0, 0, 0]): Mesh => { const m = new Mesh(shells(dye(g, coat, part, at), FUR_M[part]), k.fur); m.castShadow = m.receiveShadow = true; this.coats.push(m); return m; };
    // Standing: deep chest, tucked belly, rounded rump.
    this.trunk.add(hair(loft([[0, 0.202, 0.205], [0, 0.206, 0.15], [0, 0.212, 0.07], [0, 0.203, -0.02], [0, 0.201, -0.1], [0, 0.222, -0.165], [0, 0.262, -0.215]], [0.03, 0.052, 0.049, 0.054, 0.05, 0.037, 0.031], [0.032, 0.061, 0.054, 0.066, 0.068, 0.047, 0.036], 66, 30), 'body')); this.stand.add(this.trunk);
    this.trunk.add(this.head(k, coat, hair, [0, 0.288, -0.243]));
    for (const [x, front] of [[-0.031, true], [0.031, true], [-0.033, false], [0.033, false]] as const) {
      const at: At = front ? [x, 0.185, -0.115] : [x, 0.198, 0.135], hip = new Group(), knee = new Group(), hock = front ? null : new Group(), upper = front ? 0.092 : 0.09, lower = front ? 0.088 : 0.086, foot = front ? 0 : 0.062, s = Math.sign(x); hip.position.set(...at); knee.position.y = -upper;
      hip.add(hair(loft([[0, 0.035, 0.004], [s * 0.004, 0, 0], [0, -upper * 0.55, 0], [0, -upper - 0.006, 0]], front ? [0.014, 0.022, 0.016, 0.012] : [0.016, 0.027, 0.021, 0.0135], front ? [0.022, 0.031, 0.021, 0.0135] : [0.028, 0.044, 0.031, 0.015], 20, 16), 'leg', at)); hip.add(knee);
      const paw = (g: BufferGeometry[], y: number): BufferGeometry[] => [...g, ball(0, y + 0.004, -0.011, 0.0135, 0.0105, 0.02, 14, 10), ...[-0.0075, 0, 0.0075].map((d) => ball(d, y + 0.0015, -0.026, 0.0052, 0.0068, 0.0075, 8, 6))];
      if (front) knee.add(hair(mergeGeometries(paw([loft([[0, 0.012, 0], [0, -0.03, 0.001], [0, -lower + 0.002, 0]], [0.012, 0.0115, 0.0098], [0.0135, 0.0125, 0.0105], 14, 14)], -lower)), 'leg', [x, at[1] - upper, at[2]]));
      else { knee.add(hair(loft([[0, 0.013, 0], [0, -0.03, 0.002], [0, -lower - 0.004, 0]], [0.0135, 0.0125, 0.0088], [0.0165, 0.0165, 0.0095], 14, 14), 'leg', [x, at[1] - upper, at[2]])); hock!.position.y = -lower; knee.add(hock!); hock!.add(hair(mergeGeometries(paw([loft([[0, 0.006, 0], [0, -0.03, 0], [0, -foot + 0.002, 0]], [0.0092, 0.0092, 0.0098], [0.0105, 0.01, 0.0105], 12, 12)], -foot)), 'leg', [x, foot, at[2]])); }
      this.trunk.add(hip); this.legs.push({ hip, knee, hock, upper, lower, foot, at, front, phase: { walk: (front ? 0.25 : 0) + (x > 0 ? 0.5 : 0), run: (front ? 0.45 : 0) + (x > 0 ? 0.1 : 0) } });
    }
    this.trunk.add(this.chain(hair, this.tail, 6, 0.048, [0, 0.222, 0.196], [0.0125, 0.0085]));
    // Sitting: weight on the haunches, front legs straight, tail around the feet.
    this.chest = hair(mergeGeometries([
      loft([[0, 0.03, 0.115], [0, 0.075, 0.095], [0, 0.135, 0.05], [0, 0.2, 0.002], [0, 0.252, -0.03], [0, 0.29, -0.052]], [0.034, 0.07, 0.064, 0.052, 0.042, 0.031], [0.03, 0.066, 0.066, 0.052, 0.04, 0.032], 54, 28),
      ball(-0.05, 0.062, 0.05, 0.029, 0.054, 0.066), ball(0.05, 0.062, 0.05, 0.029, 0.054, 0.066), ball(-0.056, 0.012, -0.018, 0.0155, 0.0115, 0.036), ball(0.056, 0.012, -0.018, 0.0155, 0.0115, 0.036),
      ...[-1, 1].flatMap((s) => [loft([[s * 0.024, 0.205, -0.022], [s * 0.026, 0.13, -0.045], [s * 0.022, 0.06, -0.053], [s * 0.021, 0.008, -0.055]], [0.02, 0.0165, 0.0125, 0.0115], [0.026, 0.019, 0.0135, 0.012], 20, 14), ball(s * 0.021, 0.011, -0.066, 0.014, 0.011, 0.021, 14, 10)]),
    ]), 'sit'); this.sit.add(this.chest, this.head(k, coat, hair, [0, 0.322, -0.078]));
    const wrap = new Group(); wrap.position.set(0.03, 0.02, 0.15); this.sit.add(wrap); wrap.add(this.chain(hair, this.sitTail, 6, 0.046, [0, 0, 0], [0.0125, 0.0085]));
    this.sitTail.forEach((t, i) => { t.rotation.set(i ? 0 : Math.PI / 2 - 0.02, 0, 0); if (i) t.rotation.z = 0.5; else t.rotation.z = -1.15; });
    this.root.add(this.stand, this.sit); this.root.scale.setScalar(1.1); this.detail(0);
  }
  /** A tail of short pieces, every one hanging on the one before. */
  private chain(hair: (g: BufferGeometry, part: Part, at?: At) => Mesh, list: Group[], n: number, length: number, at: At, r: readonly [number, number]): Group {
    let parent: Group | null = null, first!: Group;
    for (let i = 0; i < n; i++) { const g = new Group(), a = r[0] + (r[1] - r[0]) * (i / n), b = r[0] + (r[1] - r[0]) * ((i + 1) / n); g.add(hair(loft([[0, -a * 0.8, 0], [0, length * 0.5, 0], [0, length + b * 0.8, 0]], [a, (a + b) / 2, b], [a, (a + b) / 2, b], 9, 12), 'tail', [0, i * length, 0])); if (parent) { g.position.y = length; parent.add(g); } else { g.position.set(...at); first = g; } parent = g; list.push(g); } return first;
  }
  private head(k: CatSkins, coat: Coat, hair: (g: BufferGeometry, part: Part, at?: At) => Mesh, at: At): Group {
    const h = new Group(), ears = [ear(-1), ear(1)], plain = (g: BufferGeometry, m: Material): Mesh => { const q = new Mesh(g, m); q.receiveShadow = true; h.add(q); return q; }; h.position.set(...at);
    h.add(hair(mergeGeometries([ball(0, 0.002, 0.002, 0.0425, 0.0385, 0.0455, 28, 20), ball(0, 0.004, -0.024, 0.0275, 0.0235, 0.024, 18, 12), ball(-0.0235, -0.012, -0.012, 0.0215, 0.0205, 0.0255, 16, 12), ball(0.0235, -0.012, -0.012, 0.0215, 0.0205, 0.0255, 16, 12), ball(-0.0085, -0.0135, -0.0435, 0.0115, 0.0092, 0.0118, 14, 10), ball(0.0085, -0.0135, -0.0435, 0.0115, 0.0092, 0.0118, 14, 10), ball(0, -0.0225, -0.036, 0.0115, 0.0075, 0.0125, 12, 8), ball(0, -0.0045, -0.0435, 0.0068, 0.0085, 0.0125, 12, 8), ...ears.map((e) => e.fur)]), 'head', at));
    plain(mergeGeometries(ears.map((e) => e.skin)), k.ear); plain(mergeGeometries([ball(0, -0.0072, -0.0572, 0.0048, 0.0031, 0.0036, 12, 8), ball(0, -0.0102, -0.0562, 0.0012, 0.0032, 0.0022, 8, 6)]), k.pink.get(coat)!);
    const eyes = [-1, 1].map((s) => { const g = new Group(); g.position.set(s * 0.0182, 0.0065, -0.0415); g.rotation.set(-0.06, -s * 0.42, s * 0.2); g.add(new Mesh(ball(0, 0, 0, 0.0088, 0.0076, 0.0058, 16, 12), k.iris.get(coat)!), new Mesh(ball(0, 0, -0.0042, 0.0026, 0.0062, 0.0021, 12, 8), k.pupil)); h.add(g); return g; });
    const w: number[] = []; for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { const y = -0.0125 - i * 0.0014, a = (i - 1.6) * 0.17; w.push(s * 0.0145, y, -0.048, s * 0.041, y + a * 0.026 + 0.003, -0.049, s * 0.041, y + a * 0.026 + 0.003, -0.049, s * 0.063, y + a * 0.05, -0.043); } const lines = new BufferGeometry(); lines.setAttribute('position', new BufferAttribute(new Float32Array(w), 3)); h.add(new LineSegments(lines, k.whisker));
    this.heads.push({ root: h, eyes }); return h;
  }
  /** Fewer layers of hair far away, and none beyond the width of a street. */
  private detail(distance: number): void {
    const want = distance < 6 ? SHELLS : distance < 12 ? 6 : distance < 20 ? 3 : 1, shade = distance < 28; if (want === this.layers && shade === this.shadows) return; this.layers = want; this.shadows = shade;
    for (const m of this.coats) { m.geometry.setDrawRange(0, (m.geometry.getIndex()!.count / SHELLS) * want); m.castShadow = shade; }
  }
  /** Where the paw of a leg is in its cycle: ahead (negative z) and up, metres from its place at rest. */
  private step(l: Leg, stride: number, duty: number, run: number): { z: number; y: number } {
    const o = l.phase.walk + (l.phase.run - l.phase.walk) * run, u = (((this.phase + o) % 1) + 1) % 1, half = Math.min(0.11, (stride * duty) / 2);
    // On the ground the paw stays where it is, so it travels back under the body at exactly the speed of the cat.
    if (u < duty) return { z: -half + 2 * half * (u / duty), y: 0 }; const v = (u - duty) / (1 - duty), e = v * v * (3 - 2 * v); return { z: half - 2 * half * e, y: Math.sin(v * Math.PI) * (0.028 + 0.05 * run) };
  }
  private bend(l: Leg, z: number, y: number, drop: number, pitch: number): void {
    // The trunk tips about its middle; the ground does not.
    const hy = l.at[1] - drop - l.at[2] * Math.sin(pitch), lean = l.front ? 0 : 0.55, ty = y + 0.006 + l.foot * Math.cos(lean), tz = (l.front ? -0.004 : 0.03) + z + l.foot * Math.sin(lean) * 0.6, dy = hy - ty, d = Math.min((l.upper + l.lower) * 0.998, Math.max(0.03, Math.hypot(dy, tz))), way = Math.atan2(-tz, dy);
    const a = Math.acos(Math.max(-1, Math.min(1, (l.upper ** 2 + d * d - l.lower ** 2) / (2 * l.upper * d)))), b = Math.acos(Math.max(-1, Math.min(1, (l.upper ** 2 + l.lower ** 2 - d * d) / (2 * l.upper * l.lower)))), s = l.front ? -1 : 1;
    // Elbows point back, knees point forward.
    l.hip.rotation.x = way + s * a - pitch; l.knee.rotation.x = -s * (Math.PI - b); if (l.hock) l.hock.rotation.x = -(l.hip.rotation.x + l.knee.rotation.x) - pitch + (lean - y * 6) * 0.85 - 0.45;
  }
  pose(m: CatMove): void {
    this.detail(m.distance); const { dt, time: t, happy } = m, ease = (from: number, to: number, tau: number): number => to + (from - to) * Math.exp(-dt / tau); this.pace = ease(this.pace, m.speed, 0.08); const v = this.pace, go = Math.min(1, v / 0.35);
    this.up = ease(this.up, m.speed > 0.2 || happy > 0 ? 1 : 0, 0.12); this.stand.visible = this.up > 0.5; this.sit.visible = !this.stand.visible;
    const run = Math.max(0, Math.min(1, (v - 1.6) / 1.8)), stride = 0.26 + 0.15 * v, duty = 0.62 - 0.3 * run; this.phase = (this.phase + (v * dt) / (stride * this.root.scale.y)) % 1; const c = this.phase * Math.PI * 2;
    if (this.stand.visible) {
      // Rising from the haunches, bounding at a run, arching the back under a hand.
      const rise = (1 - this.up) * 2, bob = go * (run * 0.016 * Math.sin(c) + (1 - run) * 0.004 * Math.sin(c * 2)), pitch = run * 0.13 * Math.sin(c + 0.9) + rise * 0.35, drop = rise * 0.05 + run * 0.018 - bob - happy * 0.008 * (1 + Math.sin(t * 5)); this.trunk.position.y = -drop; this.trunk.rotation.set(pitch, 0, (1 - run) * go * 0.03 * Math.sin(c)); this.trunk.scale.z = 1 + run * 0.05 * Math.sin(c + 0.4);
      for (const l of this.legs) { const p = go > 0.02 ? this.step(l, stride, duty, run) : { z: 0, y: 0 }; this.bend(l, p.z * go, p.y * go, drop, pitch); }
      this.tail.forEach((g, i) => { const n = i / (this.tail.length - 1), lift = (0.55 + run * 0.75) * (1 - happy) - happy * 0.05; g.rotation.x = (i ? -0.17 * (1 - happy) * (1 - run) + happy * (i > 3 ? 0.42 : -0.07) : lift * 1.15 + 0.35 * (1 - happy)) + Math.sin(c + i * 0.7) * run * 0.09; g.rotation.z = Math.sin(t * (happy ? 11 : 1.6) - i * 0.65) * (happy ? 0.05 : 0.04 + 0.11 * n); });
    } else {
      this.chest.scale.set(1 + 0.012 * Math.sin(t * 2.4), 1, 1 + 0.012 * Math.sin(t * 2.4)); this.sitTail.forEach((g, i) => { if (i > 2) g.rotation.x = Math.max(0, Math.sin(t * 1.3 + 2)) ** 3 * -0.24 * (i - 2) * 0.5; });
    }
    // The head stays level, looks about, and pushes into the hand.
    const look = Math.sin(t * 0.43) * 0.6 + Math.sin(t * 1.13 + 1) * 0.25, blink = (t * 0.27) % 1 < 0.03 ? 0.08 : 1, lids = Math.min(blink, 1 - happy * 0.72);
    for (const h of this.heads) { h.root.rotation.set(-this.trunk.rotation.x * (h === this.heads[0] ? 0.9 : 0) - 0.22 * happy + Math.sin(t * 0.7) * 0.05, look * 0.7 * (1 - happy) * (1 - run), happy * Math.sin(t * 3) * 0.28); for (const e of h.eyes) e.scale.y = lids; }
  }
}

/** Shapes and drawing of everything this module shows: its own things while they stand, and every broken piece. Lamps, bollards and bins use the builders of src/city/props, so a piece looks like what stood there. */
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DataTexture, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Quaternion, SRGBColorSpace, Vector3 } from 'three/webgpu';
import type { Node, Texture } from 'three/webgpu';
import { attribute, float, mix, texture, uniform, uv } from 'three/tsl';
import type { Out } from '../../city/buildings/parts.ts';
import { at, Builder, rgb, seeded, standFrame } from '../../city/core/geo.ts';
import type { GeoData, V3 } from '../../city/core/geo.ts';
import { buildCampusLamp } from '../../city/props/street.ts';
import { buildProto } from '../../city/props/protos.ts';
import { bollard, litterBin } from '../../city/props/shapes.ts';
import { streetItem } from '../../city/shops/outside.ts';
import type { Drawing, SheetPort, UvRect } from '../../city/signs/sheet.ts';
import type { Services } from '../../contracts/loop.ts';
import type { Breakables, Thing } from './breakables.ts';
import { Grid, isOwn, KINDS, OWN_KINDS } from './kinds.ts';
import type { PropKind } from './kinds.ts';
import { POOL } from './breakables.ts';

/** Own things of one kind that are drawn at once, and how far they are seen, metres. */ const MOST = 160, SIGHT = 100;
const M = 'metalPainted', P = 'plaster', SIGN = 'sign';
export type ShapeName = Exclude<PropKind, 'pole' | 'mast'> | 'stump' | 'flange';
export const SHAPES: readonly ShapeName[] = ['lampPost', 'campusLamp', 'bollard', 'litterBin', ...OWN_KINDS, 'stump', 'flange'];
/** Pictures in a sheet of four by four squares. The last one is plain white. */
const CELLS = ['speed', 'parking', 'children', 'slow', 'menuA', 'menuB', 'menuC', 'hydrant', 'parcel'] as const;
const cell = (n: number): UvRect => { const x = n % 4, y = Math.floor(n / 4), e = 0.004; return [x / 4 + e, (y + 1) / 4 - e, (x + 1) / 4 - e, y / 4 + e]; }, WHITE: UvRect = [15.5 / 16 , 15.5 / 16, 15.5 / 16, 15.5 / 16];
const picture = (name: (typeof CELLS)[number]): UvRect => cell(CELLS.indexOf(name));

function paint(): Texture {
  if (typeof OffscreenCanvas === 'undefined') { const t = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; return t; }
  const c = new OffscreenCanvas(1024, 1024), g = c.getContext('2d')!, font = (px: number, w = 900): string => w + ' ' + px + 'px "Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", "Noto Sans CJK KR", sans-serif'; g.fillStyle = '#fff'; g.fillRect(0, 0, 1024, 1024); g.textAlign = 'center'; g.textBaseline = 'middle';
  const on = (n: (typeof CELLS)[number], f: () => void): void => { const i = CELLS.indexOf(n); g.save(); g.translate((i % 4) * 256, Math.floor(i / 4) * 256); g.beginPath(); g.rect(0, 0, 256, 256); g.clip(); f(); g.restore(); }, disc = (r: number, colour: string): void => { g.fillStyle = colour; g.beginPath(); g.arc(128, 128, r, 0, 7); g.fill(); }, line = (t: string, y: number, px: number, colour: string): void => { g.fillStyle = colour; g.font = font(px); g.fillText(t, 128, y, 236); };
  on('speed', () => { disc(181, '#c8202a'); disc(92, '#fff'); line('30', 134, 118, '#15171a'); });
  on('parking', () => { disc(181, '#c8202a'); disc(96, '#1d4fa0'); g.strokeStyle = '#c8202a'; g.lineWidth = 26; g.beginPath(); g.moveTo(58, 58); g.lineTo(198, 198); g.stroke(); line('주차금지', 128, 46, '#fff'); });
  on('children', () => { disc(181, '#f2c21a'); line('어린이', 96, 62, '#15171a'); line('보호구역', 160, 52, '#15171a'); });
  on('slow', () => { disc(181, '#c8202a'); disc(100, '#fff'); line('천천히', 116, 66, '#1d4fa0'); line('SLOW', 176, 40, '#1d4fa0'); });
  const board = (n: 'menuA' | 'menuB' | 'menuC', bg: string, head: string, ink: string, lines: readonly string[]): void => on(n, () => { g.fillStyle = bg; g.fillRect(0, 0, 256, 256); line(head, 40, 44, ink); g.fillStyle = ink; g.fillRect(28, 68, 200, 3); lines.forEach((t, i) => line(t, 102 + i * 42, 30, '#f4f1ea')); });
  board('menuA', '#20302a', '오늘의 메뉴', '#ffd34d', ['제육볶음 8.0', '김치찌개 7.5', '돈까스 9.0', '공기밥 무료']); board('menuB', '#3a1d18', '커피 할인', '#ff9f6b', ['아메리카노 2.0', '카페라떼 3.0', '학생증 -10%', '테이크아웃']); board('menuC', '#1c2440', '안암 포차', '#8fd0ff', ['파전 + 막걸리', '어묵탕 12.0', '단체 환영', '새벽 2시까지']);
  on('parcel', () => {
    g.fillStyle = '#fff3dc'; g.fillRect(0, 0, 256, 256); line('안암 직배송', 48, 40, '#283233');
    line('↑  취급주의  ↑', 116, 35, '#a32f21');
    g.fillStyle = '#302c29';
    for (let i = 22; i < 230; i += 7) g.fillRect(i, 166, 2 + (i * 13) % 5, 61);
  });
  on('hydrant', () => { g.fillStyle = '#b81d1d'; g.fillRect(0, 0, 256, 256); line('소화전', 128, 84, '#fff'); });
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.flipY = false; t.anisotropy = 4; return t;
}
/** Builders of the city ask for pictures by their text; menu boards get one of ours, everything else stays plain. */
const sheet: SheetPort = { white: WHITE, add: (d: Drawing) => (d.kind === 'poster' ? picture('menuA') : WHITE) };

function build(name: ShapeName): GeoData[] {
  const b = new Builder([0, 0, 0], false), o: Out = { b, sheet, fonts: new Map(), near: true, rich: true, props: {} }, g = standFrame(0, 0, 0, 0), r = seeded('impact shape ' + name), red = { tint: rgb(0xb81d1d), grime: 0.2 }, steel = { tint: rgb(0x9aa1a3), grime: 0.3 }; b.groundY = 0;
  switch (name) {
    case 'lampPost': return [buildProto('lampPost', 0)];
    // This spot is one where the city hangs no banner on the post.
    case 'campusLamp': { const p = lampPlace(); buildCampusLamp(o, { x: p, y: 0, z: 0, dx: 0, dz: -1, height: 9, transformer: false, lit: true }); const parts = [b.finish(), b.finish(true)]; for (const q of parts) for (const part of q.parts) for (let i = 0; i < part.position.length; i += 3) part.position[i]! -= p; return parts; }
    case 'bollard': bollard(o, 0, 0, 0); break; case 'litterBin': litterBin(o, g); break;
    case 'cone': streetItem(o, g, { kind: 'cone', flag: 'assumed', u: 0, out: 0 }, r); break; case 'trashBin': streetItem(o, g, { kind: 'bin', flag: 'assumed', u: 0, out: 0 }, r); break;
    case 'roadSign': {
      b.lathe(M, 0, 0, 0, [[0.032, 0], [0.032, 2.62], [0, 2.64]], 10, steel); b.lathe(M, 0, 0, 0, [[0.09, 0], [0.09, 0.015], [0.04, 0.03]], 10, steel); b.disc(SIGN, [0, 2.32, -0.045], [0, 0, -1], 0.3, 28, { tint: [1, 1, 1], grime: 0 }, picture('speed')); b.disc(M, [0, 2.32, -0.038], [0, 0, 1], 0.3, 28, steel); for (const v of [2.2, 2.44]) b.box(M, g, -0.05, 0.05, v - 0.02, v + 0.02, -0.03, 0.04, steel); break; }
    case 'deliveryBox': {
      const oak = { tint: rgb(0xa86b39), grime: 0.23 }, pine = { tint: rgb(0xd6a367), grime: 0.16 };
      b.box('wood', g, -0.26, 0.26, 0.02, 0.37, -0.18, 0.18, oak);
      for (const side of [-1, 1]) {
        const u = side * 0.265, w = side * 0.193;
        for (let row = 0; row < 3; row++) {
          const v = 0.01 + row * 0.13;
          b.box('wood', g, -0.26, 0.26, v, v + 0.118, w - 0.012, w + 0.012, row === 1 ? oak : pine);
        }
        b.box('wood', g, u - 0.024, u + 0.024, 0, 0.4, -0.21, 0.21, pine);
        b.box(M, g, u * 0.73 - 0.012, u * 0.73 + 0.012, 0, 0.4, -0.21, 0.21, steel);
      }
      for (let i = 0; i < 4; i++) b.box('wood', g, -0.24, 0.24, 0.37, 0.397, i * 0.1 - 0.2, i * 0.1 - 0.106, pine);
      b.face(SIGN, g, -0.103, 0.095, 0.103, 0.301, 0.208, { tint: [1, 1, 1], grime: 0, uv: picture('parcel') });
      break;
    }
    case 'planterPot': {
      const clay = { tint: rgb(0xbb5e39), grime: 0.17 }, lip = { tint: rgb(0xec9863), grime: 0.1 };
      b.lathe(P, 0, 0, 0, [[0.135, 0], [0.15, 0.018], [0.212, 0.31], [0.22, 0.32]], 16, clay);
      b.lathe(P, 0, 0, 0, [[0.217, 0.30], [0.238, 0.31], [0.24, 0.36], [0.23, 0.375], [0.205, 0.375], [0.2, 0.325]], 16, lip);
      b.lathe(P, 0, 0, 0, [[0.21, 0.33], [0, 0.335]], 16, { tint: rgb(0x473427) });
      for (let i = 0; i < 11; i++) {
        const a = i * 2.4, h = 0.44 + r() * 0.19, leaf = { tint: rgb(i % 2 ? 0x55783a : 0x83a447) };
        const x = Math.sin(a), z = Math.cos(a), d = 0.17 + r() * 0.075;
        const base: V3 = [0, 0.33, 0], tip: V3 = [d * x, h, d * z];
        const left: V3 = [0.12 * x - 0.052 * z, h - 0.055, 0.12 * z + 0.052 * x];
        const right: V3 = [0.12 * x + 0.052 * z, h - 0.055, 0.12 * z - 0.052 * x];
        b.quad(P, base, left, tip, right, leaf); b.quad(P, base, right, tip, left, leaf);
      }
      break;
    }
    case 'aBoard': {
      const W = 0.56, H = 1.02, wood = { tint: rgb(0x7a5230), grime: 0.2 }; for (const k of [1, -1]) { const w = (v: number): number => k * (0.23 - v * 0.19), q = (u: number, v: number, d: number): V3 => at(g, u, v, w(v) + k * d); b.quad(SIGN, q(-k * W / 2, 0.12, 0.014), q(k * W / 2, 0.12, 0.014), q(k * W / 2, H - 0.04, 0.014), q(-k * W / 2, H - 0.04, 0.014), { uv: picture('menuA'), tint: [1, 1, 1], grime: 0 }); b.quad(P, q(k * W / 2, 0.12, -0.006), q(-k * W / 2, 0.12, -0.006), q(-k * W / 2, H - 0.04, -0.006), q(k * W / 2, H - 0.04, -0.006), wood); for (const u of [-W / 2 - 0.02, W / 2 + 0.02]) b.tube('wood', [q(u, 0, 0), q(u, H, 0)], 0.02, 6, wood, true); for (const v of [0.1, H - 0.02]) b.tube('wood', [q(-W / 2, v, 0), q(W / 2, v, 0)], 0.017, 5, wood); } break; }
    case 'chair': {
      const t = { tint: [1, 1, 1] as V3, grime: 0.1 }; b.box(P, g, -0.21, 0.21, 0.42, 0.45, -0.2, 0.21, t); for (let i = 0; i < 4; i++) { const u = -0.17 + i * 0.113; b.quad(P, at(g, u - 0.045, 0.47, -0.19), at(g, u + 0.045, 0.47, -0.19), at(g, u + 0.045, 0.84, -0.27), at(g, u - 0.045, 0.84, -0.27), t); b.quad(P, at(g, u + 0.045, 0.47, -0.2), at(g, u - 0.045, 0.47, -0.2), at(g, u - 0.045, 0.84, -0.28), at(g, u + 0.045, 0.84, -0.28), t); } b.box(P, g, -0.215, 0.215, 0.8, 0.86, -0.29, -0.262, t);
      for (const u of [-1, 1]) { b.tube(P, [at(g, u * 0.23, 0, 0.23), at(g, u * 0.2, 0.43, 0.18)], 0.02, 6, t); b.tube(P, [at(g, u * 0.23, 0, -0.26), at(g, u * 0.2, 0.43, -0.18), at(g, u * 0.2, 0.84, -0.27)], 0.02, 6, t); b.tube(P, [at(g, u * 0.225, 0.43, 0.17), at(g, u * 0.235, 0.64, 0.15), at(g, u * 0.235, 0.66, -0.2)], 0.018, 6, t); } break; }
    case 'table': { const t = { tint: rgb(0xf1efe8), grime: 0.15 }; b.lathe(P, 0, 0, 0, [[0.36, 0.69], [0.4, 0.7], [0.41, 0.72], [0.4, 0.74], [0, 0.745]], 24, t); b.lathe(P, 0, 0, 0, [[0, 0.688], [0.36, 0.69]].reverse() as [number, number][], 24, t); for (const a of [0.8, 2.37, 3.94, 5.51]) b.tube(P, [[Math.cos(a) * 0.36, 0, Math.sin(a) * 0.36], [Math.cos(a) * 0.27, 0.69, Math.sin(a) * 0.27]], 0.022, 6, t); b.lathe(P, 0.12, 0.745, 0.06, [[0.03, 0], [0.038, 0.1], [0, 0.1]], 10, { tint: rgb(0xc9372c), grime: 0 }); break; }
    case 'hydrant': {
      const cap = { tint: rgb(0xd9b13a), grime: 0.15 }; b.lathe(M, 0, 0, 0, [[0.17, 0], [0.17, 0.05], [0.115, 0.07], [0.105, 0.5], [0.14, 0.52], [0.14, 0.56], [0.12, 0.6], [0.1, 0.7], [0.05, 0.77], [0.035, 0.78], [0.035, 0.83], [0, 0.835]], 18, red); for (const e of [1, -1]) { b.tube(M, [[0.08 * e, 0.44, 0], [0.19 * e, 0.44, 0]], 0.05, 12, red, true); b.tube(M, [[0.185 * e, 0.44, 0], [0.215 * e, 0.44, 0]], 0.062, 8, cap, true); }
      b.tube(M, [at(g, 0, 0.4, 0.08), at(g, 0, 0.4, 0.17)], 0.065, 12, red, true); b.tube(M, [at(g, 0, 0.4, 0.165), at(g, 0, 0.4, 0.195)], 0.078, 8, cap, true); b.face(SIGN, g, -0.075, 0.2, 0.075, 0.29, 0.118, { uv: picture('hydrant'), tint: [1, 1, 1], grime: 0 }); break; }
    // What stays in the ground: a torn collar with bent plates, and the open flange of a hydrant.
    case 'stump': { const t = { tint: rgb(0x474d4f), grime: 0.5 }; b.lathe(M, 0, 0, 0, [[0.17, 0], [0.17, 0.04], [0.1, 0.09], [0.1, 0.16]], 12, t); for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283, e = a + 0.75, h = 0.2 + r() * 0.13, q = 0.09 + r() * 0.06; b.quad(M, [Math.cos(e) * 0.1, 0.15, Math.sin(e) * 0.1], [Math.cos(a) * 0.1, 0.15, Math.sin(a) * 0.1], [Math.cos(a + 0.2) * q, h, Math.sin(a + 0.2) * q], [Math.cos(a + 0.5) * q, h, Math.sin(a + 0.5) * q], t); } for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.78; b.lathe(M, Math.cos(a) * 0.14, 0.04, Math.sin(a) * 0.14, [[0.018, 0], [0.018, 0.035], [0, 0.04]], 6, steel); } break; }
    case 'flange': b.lathe(M, 0, 0, 0, [[0.19, 0], [0.19, 0.035], [0.1, 0.04], [0.09, 0.02], [0, 0.015]], 16, { tint: rgb(0x5a2320), grime: 0.5 }); break;
  }
  return [b.finish(), b.finish(true)];
}
function lampPlace(): number { for (let x = 0; ; x += 1) if (seeded('lamp ' + x + ' 0')() >= 0.62) return x; }

/** One plain mesh out of the parts of a builder. dead: its lamps do not shine any more. */
export function shapeOf(name: ShapeName, dead = KINDS[name as PropKind]?.lamp !== null): BufferGeometry {
  const parts = build(name).flatMap((g) => g.parts), n = parts.reduce((k, p) => k + p.position.length / 3, 0), position = new Float32Array(n * 3), normal = new Float32Array(n * 3), uvs = new Float32Array(n * 2), colour = new Float32Array(n * 3), look = new Float32Array(n * 3), index: number[] = []; let base = 0;
  for (const p of parts) {
    const m = p.position.length / 3, printed = p.material === SIGN, metal = p.material === M; position.set(p.position, base * 3);
    for (let i = 0; i < m; i++) {
      const o = base + i, glow = p.tint[i * 4 + 3]! / 255, k = dead && glow > 0 ? 0.12 : 1 - p.wear[i * 4]! / 255 * 0.22; for (let q = 0; q < 3; q++) { normal[o * 3 + q] = p.normal[i * 4 + q]! / 127; colour[o * 3 + q] = p.tint[i * 4 + q]! / 255 * k; }
      uvs[o * 2] = printed ? p.uv[i * 2]! : WHITE[0]; uvs[o * 2 + 1] = printed ? p.uv[i * 2 + 1]! : WHITE[1]; look[o * 3] = metal ? 0.45 : printed ? 0.5 : 0.72; look[o * 3 + 1] = metal ? 0.35 : 0; look[o * 3 + 2] = dead ? 0 : glow;
    }
    for (const i of p.index) index.push(base + i); base += m;
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(position, 3)); g.setAttribute('normal', new BufferAttribute(normal, 3)); g.setAttribute('uv', new BufferAttribute(uvs, 2)); g.setAttribute('aColour', new BufferAttribute(colour, 3)); g.setAttribute('aSurface', new BufferAttribute(look, 3)); g.setIndex(index); g.computeBoundingSphere(); return g;
}

const CHAIRS = [0x2a5f9e, 0xc23b2c, 0xf0efe9, 0x2f7a4a], BINS = [0xffffff, 0xd9e2ee, 0xf2e6d2];
/** Road signs and menu boards share one shape; the picture moves with the instance. */
const PICTURES: Partial<Record<ShapeName, UvRect[]>> = {
  roadSign: [picture('speed'), picture('parking'), picture('children'), picture('slow')],
  aBoard: [picture('menuA'), picture('menuB'), picture('menuC')],
};

export class Stock {
  readonly root = new Group(); readonly meshes: Readonly<Record<ShapeName, InstancedMesh>>;
  private readonly s: Services; private readonly grid: Grid<Thing>; private readonly map: Texture; private readonly material: MeshStandardNodeMaterial; private readonly wet = uniform(0); private readonly night = uniform(0); private readonly m = new Matrix4(); private readonly q = new Quaternion(); private readonly at = new Vector3(); private readonly size = new Vector3(); private readonly up = new Vector3(0, 1, 0); private readonly paint = new Color(); private x = Infinity; private z = Infinity; private version = -1; private readonly standing = {} as Record<ShapeName, number>;
  constructor(s: Services, grid: Grid<Thing>) {
    this.s = s; this.grid = grid; this.root.name = 'world_impacts'; s.scene.add(this.root); this.map = paint();
    const m = this.material = new MeshStandardNodeMaterial(); m.name = 'world_impacts things'; const colour = attribute('aColour', 'vec3') as unknown as Node<'vec3'>, look = attribute('aSurface', 'vec3') as unknown as Node<'vec3'>, shift = attribute('aPicture', 'vec2') as unknown as Node<'vec2'>, printed = texture(this.map, uv().add(shift)).rgb, base = colour.mul(printed);
    m.colorNode = base.mul(mix(float(1), float(0.68), this.wet)) as never; m.roughnessNode = mix(look.x, float(0.18), this.wet.mul(0.8)) as never; m.metalnessNode = look.y as never; m.emissiveNode = base.mul(look.z).mul(mix(float(0.2), float(3), this.night)) as never;
    this.meshes = Object.fromEntries(SHAPES.map((n) => {
      const max = POOL + (n in KINDS && isOwn(n as PropKind) ? MOST : 0), g = shapeOf(n), shifts = new Float32Array(max * 2), mesh = new InstancedMesh(g, m, max); g.setAttribute('aPicture', new InstancedPicture(shifts)); mesh.name = 'world_impacts ' + n; mesh.instanceMatrix.setUsage(DynamicDrawUsage); mesh.setColorAt(0, this.paint.setRGB(1, 1, 1)); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0; mesh.visible = false; this.root.add(mesh); this.standing[n] = 0; return [n, mesh];
    })) as unknown as Record<ShapeName, InstancedMesh>;
  }
  private dress(mesh: InstancedMesh, i: number, n: ShapeName, seed: number): void {
    const list = PICTURES[n]; if (list) { const [u, , , v] = list[Math.floor(seed * 0.999 * list.length)]!, [u0, , , v0] = list[0]!, a = mesh.geometry.getAttribute('aPicture') as BufferAttribute; a.setXY(i, u - u0, v - v0); a.needsUpdate = true; }
    mesh.setColorAt(i, n === 'chair' ? this.paint.setHex(CHAIRS[Math.floor(seed * 3.999)]!) : n === 'trashBin' ? this.paint.setHex(BINS[Math.floor(seed * 2.999)]!) : this.paint.setRGB(1, 1, 1)); mesh.instanceColor!.needsUpdate = true;
  }
  private readonly stand = (t: Thing): void => {
    if (t.state !== 'up' || !isOwn(t.kind) || Math.hypot(t.x - this.x, t.z - this.z) > SIGHT) return; const n = t.kind as ShapeName, i = this.standing[n]; if (i >= MOST) return; this.standing[n] = i + 1; const mesh = this.meshes[n];
    mesh.setMatrixAt(i, this.m.compose(this.at.set(t.x, t.y, t.z), this.q.setFromAxisAngle(this.up, t.yaw), this.size.setScalar(t.scale))); mesh.instanceMatrix.needsUpdate = true; this.dress(mesh, i, n, t.seed);
  };
  /** Things that stand are listed again only after some steps or after one broke; broken pieces follow behind them in every frame. */
  frame(broken: Breakables, alpha: number): void {
    const c = this.s.camera.position; this.wet.value = this.s.environment.wetness; this.night.value = this.s.environment.night;
    if (this.version !== broken.version || Math.hypot(c.x - this.x, c.z - this.z) > 5) { this.version = broken.version; this.x = c.x; this.z = c.z; for (const n of SHAPES) this.standing[n] = 0; this.grid.around(c.x, c.z, SIGHT, this.stand); }
    for (const n of SHAPES) this.meshes[n].count = this.standing[n];
    for (const p of broken.pieces) {
      if (!p.thing) continue; const t = p.thing, n = t.kind as ShapeName, mesh = this.meshes[n], i = mesh.count++; mesh.setMatrixAt(i, broken.matrixOf(p, alpha, this.m)); mesh.instanceMatrix.needsUpdate = true; this.dress(mesh, i, n, t.seed);
      const foot = KINDS[t.kind].lamp && (p.sx !== 0 || p.sz !== 0 || p.angle > 0.25) ? 'stump' : t.kind === 'hydrant' ? 'flange' : null; if (foot) { const f = this.meshes[foot], k = f.count++; f.setMatrixAt(k, this.m.compose(this.at.set(t.x, t.y, t.z), this.q.identity(), this.size.setScalar(t.kind === 'campusLamp' ? 0.85 : 1))); f.instanceMatrix.needsUpdate = true; }
    }
    for (const n of SHAPES) this.meshes[n].visible = this.meshes[n].count > 0;
  }
  dispose(): void { for (const m of Object.values(this.meshes)) { m.geometry.dispose(); m.dispose(); } this.material.dispose(); this.map.dispose(); this.root.removeFromParent(); }
}
import { InstancedBufferAttribute } from 'three/webgpu';
class InstancedPicture extends InstancedBufferAttribute { constructor(a: Float32Array) { super(a, 2); this.setUsage(DynamicDrawUsage); } }

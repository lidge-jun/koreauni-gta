import { BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry, SRGBColorSpace, TorusGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { EntityId, Pose } from '../../contracts/entity.ts';
import type { FrameCtx, Services } from '../../contracts/loop.ts';
import type { StreetCat } from '../content.ts';
import { CatBody, catSkins } from '../sandbox/cat_model.ts';
import type { CatSkins } from '../sandbox/cat_model.ts';
import type { PropKind } from './catalog.ts';

/** Things of the events. The list says what there is and where; the drawing below it needs a screen, the rules and the tests do not. */
export type Look = PropKind | 'wheelchair' | 'cat';
export interface Prop {
  readonly key: number; readonly owner: string; readonly kind: Look;
  /** On the ground, or null while somebody holds it. */ at: { x: number; y: number; z: number; yaw: number } | null;
  held: EntityId | null; /** Written on signs. */ readonly label: string; readonly coat: StreetCat['coat'] | null; /** seconds of being stroked left */ happyS: number;
}
/** Half sizes of what stands in the way of people, metres. */
export const SOLID: Partial<Record<PropKind, readonly [x: number, y: number, z: number]>> = { amp: [0.3, 0.36, 0.2], bench: [0.8, 0.22, 0.24], sign: [0.3, 0.45, 0.24], movingbox: [0.26, 0.2, 0.22] };

export class PropList {
  readonly items: Prop[] = []; private next = 1; private readonly s: Services;
  constructor(s: Services) { this.s = s; }
  private put(owner: string, kind: Look, o: Partial<Pick<Prop, 'at' | 'held' | 'label' | 'coat'>>): Prop { const p: Prop = { key: this.next++, owner, kind, at: o.at ?? null, held: o.held ?? null, label: o.label ?? '', coat: o.coat ?? null, happyS: 0 }; this.items.push(p); return p; }
  stand(owner: string, kind: PropKind, x: number, z: number, yaw: number, label = '', solid = false): Prop {
    const g = this.s.world.ground(x, z); if (!g) throw new Error(`${owner}: no ground for ${kind} at ${x}, ${z}`);
    const half = solid ? SOLID[kind] : undefined; if (half) this.s.physics.addStatic(owner, { shape: 'box', half: { x: half[0], y: half[1], z: half[2] } }, { x, y: g.y + half[1], z }, yaw, 'stone');
    return this.put(owner, kind, { at: { x, y: g.y, z, yaw }, label });
  }
  hold(owner: string, kind: Look, by: EntityId, coat: Prop['coat'] = null): Prop { return this.put(owner, kind, { held: by, coat }); }
  remove(p: Prop): void { const i = this.items.indexOf(p); if (i >= 0) this.items.splice(i, 1); }
  clear(owner: string): void { for (let i = this.items.length - 1; i >= 0; i--) if (this.items[i].owner === owner) this.items.splice(i, 1); this.s.physics.removeOwner(owner); }
  of(owner: string): readonly Prop[] { return this.items.filter((p) => p.owner === owner); }
}

// ---- shapes: paint in the corners, so that everything shares two materials

type G = BufferGeometry;
const put = (g: G, colour: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): G => {
  if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); g.translate(x, y, z); const f = g.index ? g.toNonIndexed() : g; if (f !== g) g.dispose(); f.deleteAttribute('uv');
  const c = new Color(colour), n = f.getAttribute('position').count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); f.setAttribute('color', new BufferAttribute(a, 3)); return f;
};
const box = (w: number, h: number, d: number, colour: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): G => put(new BoxGeometry(w, h, d), colour, x, y, z, rx, ry, rz);
const rod = (r: number, h: number, colour: number, x = 0, y = 0, z = 0, rx = 0, rz = 0, r2 = r, n = 14): G => put(new CylinderGeometry(r2, r, h, n), colour, x, y, z, rx, 0, rz);
const ball = (r: number, colour: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1): G => { const g = new SphereGeometry(r, 16, 12); g.scale(sx, sy, sz); return put(g, colour, x, y, z); };
const ring = (r: number, t: number, colour: number, x = 0, y = 0, z = 0, ry = 0): G => put(new TorusGeometry(r, t, 8, 26), colour, x, y, z, 0, ry);
const limb = (a: readonly [number, number, number], b: readonly [number, number, number], r: number, colour: number): G => { const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz), g = new CapsuleGeometry(r, l, 3, 10); g.rotateX(Math.atan2(Math.hypot(dx, dz), dy)); g.rotateY(Math.atan2(dx, dz)); return put(g, colour, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); };
const RED = 0x8b1029, STEEL = 0x9aa0a6, BLACK = 0x17191c, PAPER = 0xf3efe4, CARD = 0xb98a55, WOOD = 0x9a6535;
/** Front towards -z, like every body in the game. solid: lit by the street. glow: lit by itself. */
interface Shape { solid: G[]; glow?: G[]; /** Place in the frame of whoever holds it: right, up, ahead. */ hold: readonly [number, number, number]; /** Blinks, seconds per blink. */ blink?: number; /** Sways like cloth, radians. */ sway?: number }
const box3 = (colour: number, tape: number): G[] => [box(0.46, 0.34, 0.4, colour, 0, 0.17, 0), box(0.07, 0.345, 0.405, tape, 0, 0.17, 0), box(0.2, 0.12, 0.004, PAPER, 0.1, 0.2, -0.202)];
const SHAPES: Readonly<Record<Exclude<Look, 'cat' | 'sign'>, () => Shape>> = {
  amp: () => ({ solid: [box(0.56, 0.68, 0.36, BLACK, 0, 0.36, 0), box(0.5, 0.5, 0.01, 0x3a3d40, 0, 0.3, -0.184), rod(0.17, 0.012, 0x24272a, 0, 0.28, -0.19, Math.PI / 2), rod(0.06, 0.016, STEEL, 0, 0.28, -0.194, Math.PI / 2), box(0.24, 0.03, 0.05, STEEL, 0, 0.72, 0), ...[-0.18, -0.09, 0, 0.09].map((x) => rod(0.017, 0.03, PAPER, x, 0.6, -0.195, Math.PI / 2))], glow: [ball(0.013, 0x57ff7a, 0.18, 0.6, -0.19)], hold: [0, 0.8, 0.4] }),
  mic: () => ({ solid: [rod(0.15, 0.025, BLACK, 0, 0.013, 0), rod(0.012, 1.4, STEEL, 0, 0.72, 0), rod(0.02, 0.16, BLACK, 0, 1.47, 0.03, 0.9), ball(0.036, 0x55595e, 0, 1.53, 0.1)], hold: [0.2, 0.2, 0.3] }),
  guitar: () => ({ solid: [ball(0.2, 0xb8692a, -0.12, 0, 0, 1, 0.95, 0.24), ball(0.15, 0xb8692a, 0.1, 0.05, 0, 1, 0.95, 0.27), rod(0.05, 0.01, BLACK, 0.02, 0.02, -0.052, Math.PI / 2), box(0.52, 0.045, 0.03, 0x4a2a17, 0.42, 0.13, -0.03, 0, 0, 0.24), box(0.13, 0.075, 0.03, BLACK, 0.72, 0.205, -0.03, 0, 0, 0.24)], hold: [0.02, 1.02, 0.2] }),
  tipcase: () => ({ solid: [box(1, 0.07, 0.38, BLACK, 0, 0.035, 0), box(0.94, 0.02, 0.32, 0x7c1f33, 0, 0.075, 0), box(1, 0.36, 0.05, BLACK, 0, 0.23, 0.2, 0.25), ...[[-0.3, 0.05], [-0.1, -0.06], [0.12, 0.04], [0.31, -0.03]].map(([x, z], i) => box(0.15, 0.004, 0.07, [0x7fa58a, 0x7aa2c8, 0xd9a15f, 0x7fa58a][i], x, 0.089 + i * 0.002, z, 0, i))], hold: [0, 0.8, 0.4] }),
  foodbox: () => ({ solid: [box(0.34, 0.2, 0.3, 0xe9e4d6, 0, 0.1, 0), box(0.35, 0.05, 0.31, RED, 0, 0.18, 0), box(0.16, 0.01, 0.05, 0xe9e4d6, 0, 0.21, 0)], hold: [0, 0.96, 0.36] }),
  flyers: () => ({ solid: [box(0.2, 0.07, 0.28, PAPER, 0, 0.04, 0), box(0.17, 0.002, 0.08, 0xd8442f, 0, 0.076, -0.07), box(0.17, 0.002, 0.04, BLACK, 0, 0.076, 0.03)], hold: [0.14, 1.02, 0.28] }),
  batter: () => ({ solid: [rod(0.14, 0.26, 0xe8dcc0, 0, 0.13, 0, 0, 0, 0.16), rod(0.165, 0.03, 0xc33b2b, 0, 0.27, 0), ring(0.13, 0.008, STEEL, 0, 0.3, 0)], hold: [0, 0.9, 0.36] }),
  treat: () => ({ solid: [box(0.12, 0.17, 0.03, 0xf0a33a, 0, 0.09, 0), box(0.08, 0.05, 0.032, PAPER, 0, 0.1, 0)], hold: [0.24, 0.85, 0.22] }),
  baton: () => ({ solid: [rod(0.017, 0.15, BLACK, 0, 0.07, 0)], glow: [rod(0.021, 0.36, 0xff3a24, 0, 0.32, 0)], hold: [0.3, 1.0, 0.24], blink: 0.7 }),
  flag: () => ({ solid: [rod(0.015, 2.3, 0xd9d6cc, 0, 0.95, 0), box(0.95, 0.62, 0.012, RED, 0.48, 1.76, 0), box(0.4, 0.06, 0.016, PAPER, 0.48, 1.8, 0), box(0.4, 0.06, 0.016, PAPER, 0.48, 1.68, 0)], hold: [0.26, 0.45, 0.2], sway: 0.22 }),
  suitcase: () => ({ solid: [box(0.42, 0.58, 0.26, 0x2f5a86, 0, 0.36, 0), ...[-0.12, 0, 0.12].map((x) => box(0.025, 0.56, 0.27, 0x274b70, x, 0.36, 0)), rod(0.01, 0.36, STEEL, -0.11, 0.82, 0.1), rod(0.01, 0.36, STEEL, 0.11, 0.82, 0.1), box(0.26, 0.03, 0.03, BLACK, 0, 1, 0.1), ...[-0.16, 0.16].map((x) => ball(0.035, BLACK, x, 0.035, 0))], hold: [0.42, 0, -0.1] }),
  umbrella: () => ({ solid: [rod(0.011, 0.95, STEEL, 0, 0.42, 0), put(new ConeGeometry(0.66, 0.3, 10, 1, true), RED, 0, 0.92, 0), rod(0.02, 0.1, BLACK, 0, -0.05, 0)], hold: [0.2, 1.12, 0.12] }),
  movingbox: () => ({ solid: box3(CARD, 0xd8c08c), hold: [0, 0.86, 0.42] }),
  parcel: () => ({ solid: [box(0.32, 0.22, 0.26, 0xc79a63, 0, 0.11, 0), box(0.05, 0.224, 0.264, 0xe9ddb8, 0, 0.11, 0), box(0.12, 0.002, 0.08, PAPER, 0.08, 0.222, 0)], hold: [0, 0.98, 0.34] }),
  coffee: () => ({ solid: [box(0.24, 0.05, 0.24, 0xa98a60, 0, 0.03, 0), ...[[-0.06, -0.06], [0.06, -0.06], [-0.06, 0.06], [0.06, 0.06]].flatMap(([x, z]) => [rod(0.034, 0.13, PAPER, x, 0.11, z, 0, 0, 0.042), rod(0.044, 0.015, BLACK, x, 0.18, z), rod(0.041, 0.04, 0x6b4326, x, 0.11, z)])], hold: [0, 0.98, 0.34] }),
  medicine: () => ({ solid: [box(0.2, 0.25, 0.09, PAPER, 0, 0.13, 0), box(0.09, 0.03, 0.094, 0x1f8a55, 0, 0.15, 0), box(0.03, 0.09, 0.094, 0x1f8a55, 0, 0.15, 0)], hold: [0.24, 0.72, 0.2] }),
  bloodbox: () => ({ solid: [box(0.42, 0.3, 0.3, 0xf2f3f1, 0, 0.16, 0), box(0.43, 0.05, 0.31, 0xc02032, 0, 0.32, 0), box(0.13, 0.04, 0.304, 0xc02032, 0, 0.17, 0), box(0.04, 0.13, 0.304, 0xc02032, 0, 0.17, 0), box(0.2, 0.02, 0.03, BLACK, 0, 0.37, 0)], hold: [0, 0.9, 0.38] }),
  triangle: () => ({ solid: [box(0.42, 0.02, 0.1, BLACK, 0, 0.01, 0), ...[-1, 1].map((s) => box(0.045, 0.46, 0.02, 0xe03a20, s * 0.108, 0.22, 0, 0, 0, s * 0.5)), box(0.44, 0.045, 0.02, 0xe03a20, 0, 0.045, 0)], hold: [0.2, 0.7, 0.3] }),
  beacon: () => ({ solid: [box(0.9, 0.05, 0.22, BLACK, 0, 0, 0)], glow: [box(0.34, 0.12, 0.2, 0xff2a1a, -0.24, 0.08, 0), box(0.34, 0.12, 0.2, 0x2f6bff, 0.24, 0.08, 0)], hold: [0, 2.72, 1.1], blink: 0.32 }),
  acorns: () => ({ solid: [ball(0.16, 0xa98155, 0, 0.14, 0, 1, 0.95, 0.9), rod(0.05, 0.08, 0xa98155, 0, 0.31, 0, 0, 0, 0.09), ring(0.055, 0.012, RED, 0, 0.29, 0), ...[-0.05, 0.02, 0.07].map((x, i) => ball(0.032, 0x7a4a20, x, 0.36 + i * 0.008, i * 0.02 - 0.02, 0.8, 1.1, 0.8))], hold: [0, 0.98, 0.3] }),
  camera: () => ({ solid: [...[0, 2.1, 4.2].map((a) => limb([0, 1.22, 0], [Math.sin(a) * 0.36, 0.02, Math.cos(a) * 0.36], 0.013, BLACK)), box(0.17, 0.12, 0.09, BLACK, 0, 1.32, 0), rod(0.045, 0.11, 0x2b2e31, 0, 1.32, -0.09, Math.PI / 2), box(0.06, 0.04, 0.06, BLACK, 0, 1.4, 0)], glow: [ball(0.008, 0xff3020, 0.06, 1.36, -0.048)], hold: [0, 0.2, 0.3] }),
  bench: () => ({ solid: [...[-0.13, 0, 0.13].map((z) => box(1.6, 0.045, 0.11, WOOD, 0, 0.42, z)), ...[-0.62, 0.62].map((x) => box(0.06, 0.4, 0.36, 0x4b4f53, x, 0.2, 0))], hold: [0, 0, 1] }),
  schoolbag: () => ({ solid: [box(0.32, 0.42, 0.16, 0x2b3550, 0, 0.21, 0), box(0.24, 0.17, 0.05, 0x374468, 0, 0.13, 0.1), box(0.1, 0.03, 0.03, BLACK, 0, 0.43, 0)], hold: [0, 0.98, -0.24] }),
  wheelchair: () => ({ solid: [
    ...[-0.29, 0.29].flatMap((x) => [ring(0.29, 0.022, BLACK, x, 0.31, 0.08, Math.PI / 2), ring(0.25, 0.008, STEEL, x * 1.08, 0.31, 0.08, Math.PI / 2), rod(0.03, 0.05, STEEL, x, 0.31, 0.08, 0, Math.PI / 2), ring(0.065, 0.016, BLACK, x * 0.85, 0.08, -0.38, Math.PI / 2), limb([x * 0.9, 0.46, 0.2], [x * 0.9, 0.96, 0.3], 0.013, STEEL), limb([x * 0.9, 0.96, 0.3], [x * 0.9, 0.96, 0.44], 0.018, BLACK), limb([x * 0.9, 0.46, -0.24], [x * 0.7, 0.14, -0.5], 0.012, STEEL), box(0.05, 0.03, 0.34, BLACK, x * 0.95, 0.68, 0.02)]),
    box(0.5, 0.05, 0.46, 0x24344f, 0, 0.47, 0), box(0.48, 0.48, 0.035, 0x24344f, 0, 0.72, 0.25, 0.18), box(0.4, 0.02, 0.17, STEEL, 0, 0.12, -0.52),
    // The one who sits in it, with a blanket over the knees.
    limb([0, 0.6, 0.12], [0, 0.94, 0.17], 0.15, 0x6d5a78), ball(0.105, 0xd9a98a, 0, 1.2, 0.12, 0.92, 1.12, 1), ball(0.112, 0xd8d8d4, 0, 1.24, 0.145, 0.96, 1, 1), ...[-1, 1].flatMap((k) => [limb([k * 0.19, 0.95, 0.17], [k * 0.23, 0.72, -0.02], 0.048, 0x6d5a78), limb([k * 0.23, 0.72, -0.02], [k * 0.08, 0.66, -0.18], 0.042, 0x6d5a78), ball(0.045, 0xd9a98a, k * 0.06, 0.655, -0.21), limb([k * 0.1, 0.55, 0.02], [k * 0.11, 0.55, -0.34], 0.085, 0x9b3f45), limb([k * 0.11, 0.52, -0.36], [k * 0.11, 0.2, -0.46], 0.062, 0x3b3f4a), box(0.09, 0.07, 0.22, 0x5a4636, k * 0.11, 0.165, -0.52)]),
  ], hold: [0, 0, 0] }),
};
const FONT = '"Plex KR", "Noto Sans KR", "Apple SD Gothic Neo", sans-serif';
interface Shown { root: Group; prop: Prop; glow: Mesh | null; cat: CatBody | null; board: MeshStandardMaterial | null; look: number; lift: number }
const FAR = 95, DOWN = { x: 0, y: -1, z: 0 } as const;

/** Draws the list. Shapes are made once and shared; a sign carries a picture of its own. */
export class PropView {
  private readonly s: Services; private readonly list: PropList; private readonly root = new Group(); private readonly shown = new Map<number, Shown>(); private readonly shapes = new Map<string, { solid: G; glow: G | null; shape: Shape }>();
  private readonly matte = new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: DoubleSide }); private readonly light = new MeshBasicMaterial({ vertexColors: true }); private skins: CatSkins | null = null; private time = 0;
  private readonly pose: Pose = { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0 };
  constructor(s: Services, list: PropList) { this.s = s; this.list = list; this.root.name = 'dynamic events'; s.scene.add(this.root); }
  get count(): number { return this.shown.size; }
  private shape(kind: Exclude<Look, 'cat' | 'sign'>): { solid: G; glow: G | null; shape: Shape } {
    let v = this.shapes.get(kind); if (v) return v; const shape = SHAPES[kind](), join = (l: G[]): G => { const g = mergeGeometries(l); if (!g) throw new Error(`events: the parts of ${kind} do not fit together`); for (const q of l) q.dispose(); return g; };
    v = { shape, solid: join(shape.solid), glow: shape.glow ? join(shape.glow) : null }; this.shapes.set(kind, v); return v;
  }
  private make(prop: Prop): Shown {
    const root = new Group(), out: Shown = { root, prop, glow: null, cat: null, board: null, look: 0, lift: 0 }; root.rotation.order = 'YXZ';
    if (prop.kind === 'cat') { this.skins ??= catSkins(); out.cat = new CatBody(prop.coat ?? 'calico', this.skins); root.add(out.cat.root); }
    else if (prop.kind === 'sign') {
      const c = document.createElement('canvas'); c.width = 320; c.height = 440; const g = c.getContext('2d')!; g.fillStyle = '#8b1029'; g.fillRect(0, 0, 320, 440); g.fillStyle = '#f6f1e4'; g.fillRect(14, 14, 292, 412); g.fillStyle = '#8b1029'; g.textAlign = 'center'; g.font = `800 34px ${FONT}`; g.fillText('안내', 160, 70); g.fillRect(40, 92, 240, 5); g.fillStyle = '#15171a'; g.font = `700 38px ${FONT}`;
      const words = prop.label.split(' '), rows: string[] = []; for (const w of words) { const last = rows.at(-1); if (last !== undefined && g.measureText(last + ' ' + w).width < 250) rows[rows.length - 1] = last + ' ' + w; else rows.push(w); } rows.slice(0, 5).forEach((r, i) => { g.fillText(r, 160, 165 + i * 54, 270); });
      const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; out.board = new MeshStandardMaterial({ map: t, roughness: 0.8 });
      for (const k of [0, Math.PI]) { const side = new Group(), m = new Mesh(new BoxGeometry(0.58, 0.84, 0.02), out.board); m.position.set(0, 0.45, 0.17); m.rotation.x = -0.24; m.castShadow = m.receiveShadow = true; side.rotation.y = k; side.add(m); root.add(side); }
    } else { const v = this.shape(prop.kind), m = new Mesh(v.solid, this.matte); m.castShadow = m.receiveShadow = true; root.add(m); if (v.glow) { out.glow = new Mesh(v.glow, this.light); root.add(out.glow); } }
    this.root.add(root); return out;
  }
  private drop(v: Shown): void { this.root.remove(v.root); if (v.board) { v.board.map?.dispose(); v.board.dispose(); v.root.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); }); } if (v.cat) v.root.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); }); }
  frame({ alpha, frameDt }: FrameCtx): void {
    if (typeof document === 'undefined') return; this.time += frameDt; const { entities, physics, camera } = this.s, live = new Set<number>();
    for (const p of this.list.items) {
      let v = this.shown.get(p.key); live.add(p.key); if (!v) this.shown.set(p.key, v = this.make(p)); const { root } = v, { pose } = this; let speed = 0;
      if (p.held !== null) {
        const e = entities.get(p.held); if (!e || !entities.renderPose(p.held, alpha, pose)) { root.visible = false; continue; } speed = Math.hypot(e.velocity.x, e.velocity.z);
        const own = p.kind === 'cat' && e.id !== entities.playerId, [rx, up, ahead] = p.kind === 'cat' ? (own ? [0, 0, 0] : [0, 1.02, 0.3]) : p.kind === 'sign' ? [0, 0.4, 0.4] : this.shape(p.kind).shape.hold, sin = Math.sin(pose.yaw), cos = Math.cos(pose.yaw);
        root.position.set(pose.position.x + rx * cos - ahead * sin, pose.position.y + up, pose.position.z - rx * sin - ahead * cos); root.rotation.set(pose.pitch, pose.yaw + (p.kind === 'cat' && !own ? Math.PI / 2 : 0), 0); root.visible = !(e.id === entities.playerId && e.vehicle !== null) && e.downedS <= 0;
      } else if (p.at) { root.position.set(p.at.x, p.at.y + v.lift, p.at.z); root.rotation.set(0, p.at.yaw, 0); root.visible = true; } else { root.visible = false; continue; }
      const away = Math.hypot(root.position.x - camera.position.x, root.position.z - camera.position.z); if (away > FAR) { root.visible = false; continue; }
      // Kerbs lie higher than the map says.
      if (p.at && away < 40 && (v.look -= frameDt) <= 0) { v.look = 1; const hit = physics.raycast({ x: p.at.x, y: p.at.y + 0.3, z: p.at.z }, DOWN, 0.5, entities.playerId); v.lift = hit && hit.entity === null && hit.normal.y > 0.6 ? Math.max(0, hit.point.y - p.at.y) : 0; }
      if (v.cat) v.cat.pose({ speed: p.held === entities.playerId ? 0 : speed, happy: Math.min(1, p.happyS * 2), time: this.time + p.key, dt: Math.min(0.1, frameDt), distance: away });
      else if (p.kind !== 'sign' && p.kind !== 'cat') { const { blink, sway } = this.shape(p.kind).shape; if (blink && v.glow) v.glow.visible = (this.time + p.key * 0.13) % blink < blink * 0.6; if (sway) root.rotation.z = Math.sin(this.time * 4.2 + p.key) * sway; }
    }
    for (const [k, v] of this.shown) if (!live.has(k)) { this.drop(v); this.shown.delete(k); }
  }
  dispose(): void { for (const v of this.shown.values()) this.drop(v); this.shown.clear(); for (const v of this.shapes.values()) { v.solid.dispose(); v.glow?.dispose(); } this.shapes.clear(); this.matte.dispose(); this.light.dispose(); this.s.scene.remove(this.root); }
}

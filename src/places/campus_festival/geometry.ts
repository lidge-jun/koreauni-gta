/** Shapes of the festival. The podium with drum and speakers becomes one single mesh. */
import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  TorusGeometry,
  Vector3,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CRIMSON, GOLD, IVORY } from './sites.ts';
import { RECTS, rectUv } from './textures.ts';
import type { RectName } from './textures.ts';

/** Triangle with its upper edge on the wire: 1 wide, 1 high, tip at y = -1. */
export function createPennantGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([-0.5, 0, 0, 0, -1, 0, 0.5, 0, 0], 3));
  g.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setAttribute('uv', new Float32BufferAttribute([0, 1, 0.5, 0, 1, 1], 2));
  return g;
}

/** Two cloths back to back, 1 by 1, so that the letters are the right way round from both sides. */
export function createBannerGeometry(): BufferGeometry {
  const front = new PlaneGeometry(1, 1, 1, 6).translate(0, 0, 0.012);
  const back = new PlaneGeometry(1, 1, 1, 6).rotateY(Math.PI).translate(0, 0, -0.012);
  const g = mergeGeometries([front, back])!;
  front.dispose();
  back.dispose();
  return g;
}

export const createRodGeometry = (): BufferGeometry => new CylinderGeometry(1, 1, 1, 8);
export const createConfettiGeometry = (): BufferGeometry => new PlaneGeometry(1, 1);

/** Top of the podium above its foot, and how far everything reaches down into sloping ground, metres. */
export const DECK_Y = 0.5;
export const SKIRT_M = 0.75;
export const SPEAKER_U = 3.1;
export const SPEAKER_TOP_Y = 1.95;

const WOOD = 0x6a3f27;
const DECK = 0x8a6a4a;
const CASE = 0x1b1c20;
const STEEL = 0x55585e;

/** Podium, cheering drum, microphone and two speaker stacks. Local +Z looks at the audience, y = 0 is the foot. */
export function createStageGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const color = new Color();
  const add = (g: BufferGeometry, hex: number, at: readonly [number, number, number], turn: readonly [number, number, number] = [0, 0, 0], picture: RectName = 'white'): void => {
    g.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(1, 1, 1)));
    const [u0, v0, u1, v1] = rectUv(RECTS[picture], picture === 'white' ? 20 : 2);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
    color.setHex(hex);
    const tint = new Float32Array(uv.count * 3);
    for (let i = 0; i < uv.count; i++) color.toArray(tint, i * 3);
    g.setAttribute('color', new Float32BufferAttribute(tint, 3));
    parts.push(g);
  };
  /** Box between two heights. */
  const block = (hex: number, u: number, v: number, w: number, d: number, y0: number, y1: number): void => {
    add(new BoxGeometry(w, y1 - y0, d), hex, [u, (y0 + y1) / 2, v]);
  };

  // Podium
  block(CRIMSON, 0, 0, 4.4, 2.4, -SKIRT_M, DECK_Y - 0.06);
  block(DECK, 0, 0, 4.52, 2.52, DECK_Y - 0.06, DECK_Y);
  block(GOLD, 0, 1.265, 4.52, 0.02, DECK_Y - 0.075, DECK_Y + 0.004);
  add(new PlaneGeometry(2.24, 0.42), 0xffffff, [-0.55, 0.21, 1.215], [0, 0, 0], 'fascia');
  block(IVORY, 1.55, 1.42, 1.05, 0.44, -SKIRT_M, DECK_Y / 2);
  block(GOLD, 1.55, 1.645, 1.05, 0.012, DECK_Y / 2 - 0.04, DECK_Y / 2);

  // Rail at the back
  for (const u of [-2.1, -0.7, 0.7, 2.1]) add(new CylinderGeometry(0.03, 0.03, 0.95, 8), GOLD, [u, DECK_Y + 0.475, -1.12]);
  add(new CylinderGeometry(0.035, 0.035, 4.26, 8), CRIMSON, [0, DECK_Y + 0.95, -1.12], [0, 0, Math.PI / 2]);

  // Drum: two halves that widen towards the middle, a skin with nails on both sides
  const drumY = DECK_Y + 1.12;
  const drumU = 0.95;
  const drumV = -0.25;
  const forward = [Math.PI / 2, 0, 0] as const;
  add(new CylinderGeometry(0.6, 0.69, 0.4, 24, 1, true), CRIMSON, [drumU, drumY, drumV + 0.2], forward);
  add(new CylinderGeometry(0.69, 0.6, 0.4, 24, 1, true), CRIMSON, [drumU, drumY, drumV - 0.2], forward);
  add(new CircleGeometry(0.6, 24), 0xffffff, [drumU, drumY, drumV + 0.402], [0, 0, 0], 'drum');
  add(new CircleGeometry(0.6, 24), 0xffffff, [drumU, drumY, drumV - 0.402], [0, Math.PI, 0], 'drum');
  for (const e of [1, -1]) add(new TorusGeometry(0.605, 0.028, 6, 24), GOLD, [drumU, drumY, drumV + e * 0.39]);
  for (const e of [1, -1]) {
    block(WOOD, drumU + e * 0.78, drumV, 0.1, 0.12, DECK_Y, drumY + 0.18);
    block(WOOD, drumU + e * 0.78, drumV, 0.12, 0.86, DECK_Y, DECK_Y + 0.1);
    add(new CylinderGeometry(0.022, 0.03, 0.62, 8), IVORY, [drumU + e * 0.2, drumY + 0.65, drumV + 0.06], [0.25, 0, e * 1.1]);
  }
  block(WOOD, drumU, drumV, 1.46, 0.12, DECK_Y + 0.1, DECK_Y + 0.22);

  // Microphone of the cheer leader
  add(new CylinderGeometry(0.2, 0.22, 0.04, 14), CASE, [-0.95, DECK_Y + 0.02, 0.5]);
  add(new CylinderGeometry(0.014, 0.014, 1.38, 8), STEEL, [-0.95, DECK_Y + 0.71, 0.5]);
  add(new CylinderGeometry(0.036, 0.022, 0.17, 10), CASE, [-0.95, DECK_Y + 1.45, 0.47], [-0.7, 0, 0]);

  // Speaker stacks
  for (const e of [1, -1]) {
    const u = e * SPEAKER_U;
    block(CRIMSON, u, 0.1, 0.94, 0.84, -SKIRT_M, 0.1);
    block(CASE, u, 0.1, 0.86, 0.76, 0.1, 1.06);
    block(CASE, u, 0.1, 0.78, 0.68, 1.09, SPEAKER_TOP_Y);
    block(GOLD, u, 0.1, 0.8, 0.7, 1.06, 1.09);
    add(new PlaneGeometry(0.78, 0.86), 0xffffff, [u, 0.58, 0.485], [0, 0, 0], 'grille');
    add(new PlaneGeometry(0.62, 0.62), 0xffffff, [u, 1.45, 0.445], [0, 0, 0], 'grille');
  }

  const merged = mergeGeometries(parts);
  if (!merged) throw new Error('campus_festival: the parts of the podium do not fit together');
  for (const p of parts) p.dispose();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

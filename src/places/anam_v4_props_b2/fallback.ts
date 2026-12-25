/**
 * Simple shapes that stand in for a model whose file is not there or cannot be read. Each kind is one geometry with colours in its corners, of the
 * size of the model, on y = 0 and with its front towards +z. The windows of the lantern are a second geometry, because they are lit at night.
 */
import { BoxGeometry, BufferAttribute, Color, ConeGeometry, CylinderGeometry } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PROPS } from './sites.ts';
import type { PropKind } from './sites.ts';

const CRIMSON = '#8b0029', CREAM = '#efe6d6', STEEL = '#4b4f55', GLASS = '#9fb7c0', WOOD = '#8a6239', GRANITE = '#a9a69e', DARK = '#23262b';

function painted(g: BufferGeometry, colour: string, x: number, y: number, z: number): BufferGeometry {
  const c = new Color(colour), n = g.getAttribute('position').count, colours = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colours, i * 3);
  g.setAttribute('color', new BufferAttribute(colours, 3));
  return g.translate(x, y, z);
}
/** A box from its middle on the ground plane, its lower edge and its size. */
const box = (colour: string, x: number, y: number, z: number, w: number, h: number, d: number): BufferGeometry => painted(new BoxGeometry(w, h, d), colour, x, y + h / 2, z);

function joined(parts: BufferGeometry[]): BufferGeometry {
  const out = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return out;
}

const BUILD: Readonly<Record<PropKind, () => BufferGeometry[]>> = {
  coffee_kiosk() {
    const { width: w, height: h, depth: d } = PROPS.coffee_kiosk, back = -d / 2, body = d - 0.7;
    return [
      box(CRIMSON, 0, 0, back + body / 2, w - 0.1, 1.05, body), box(CREAM, 0, 1.05, back + 0.05, w - 0.1, 1.1, 0.1),
      ...[-1, 1].map((e) => box(CREAM, e * (w / 2 - 0.1), 1.05, back + body / 2, 0.1, 1.1, body)),
      box(WOOD, 0, 1.05, back + body + 0.1, w - 0.1, 0.06, 0.4), box(STEEL, -0.5, 1.11, back + body - 0.4, 0.6, 0.45, 0.4),
      box(CREAM, 0, 2.15, back + body / 2, w, 0.1, body), box(CRIMSON, 0, 2.05, d / 2 - 0.35, w, 0.08, 0.7), box(CRIMSON, 0, 2.25, back + body - 0.1, w - 0.4, h - 2.25, 0.08),
    ];
  },
  recycling_station() {
    const { width: w, height: h, depth: d } = PROPS.recycling_station, cell = w / 4;
    return [
      box(STEEL, 0, 0, 0, w, 0.08, d), box(STEEL, 0, 0.08, -d / 2 + 0.02, w, h - 0.08, 0.04), box(CRIMSON, 0, h - 0.06, 0, w, 0.06, d),
      ...['#2f6fb0', '#3b8f4a', '#d6a52b', '#6b6f75'].flatMap((colour, i) => {
        const x = (i - 1.5) * cell;
        return [box(colour, x, 0.08, 0.02, cell - 0.06, 0.8, d - 0.1), box(DARK, x, 0.68, d / 2 - 0.03, 0.26, 0.1, 0.02)];
      }),
    ];
  },
  stone_lantern() {
    const { width: w, height: h } = PROPS.stone_lantern, posts = [-1, 1].flatMap((a) => [-1, 1].map((b) => box(GRANITE, a * 0.2, 1.3, b * 0.2, 0.1, 0.4, 0.1)));
    return [
      box(GRANITE, 0, 0, 0, w, 0.16, w), painted(new CylinderGeometry(0.3, 0.38, 0.16, 8), GRANITE, 0, 0.24, 0), painted(new CylinderGeometry(0.15, 0.18, 0.84, 8), GRANITE, 0, 0.74, 0),
      box(GRANITE, 0, 1.16, 0, 0.6, 0.14, 0.6), ...posts,
      painted(new ConeGeometry((w / 2) * Math.SQRT2, 0.36, 4).rotateY(Math.PI / 4), GRANITE, 0, 1.88, 0), painted(new CylinderGeometry(0.05, 0.1, h - 1.98, 8), GRANITE, 0, (h + 1.98) / 2, 0),
    ];
  },
  payphone_booth() {
    const { width: w, height: h, depth: d } = PROPS.payphone_booth, x = w / 2 - 0.04, z = d / 2 - 0.04;
    return [
      box(STEEL, 0, 0, 0, w, 0.08, d), box(CRIMSON, 0, h - 0.25, 0, w, 0.25, d),
      ...[-1, 1].flatMap((a) => [-1, 1].map((b) => box(CRIMSON, a * x, 0.08, b * z, 0.08, h - 0.33, 0.08))),
      ...[-1, 1].map((a) => box(GLASS, a * x, 0.3, 0, 0.02, h - 0.6, d - 0.16)), box(GLASS, 0, 0.3, -z, w - 0.16, h - 0.6, 0.02),
      box(STEEL, 0, 1.05, -z + 0.12, 0.34, 0.55, 0.2), box(DARK, -0.1, 1.15, -z + 0.24, 0.07, 0.3, 0.06),
    ];
  },
};

export const buildFallback = (kind: PropKind): BufferGeometry => joined(BUILD[kind]());
/** The light box behind the posts of the lantern. */
export const buildLanternWindows = (): BufferGeometry => new BoxGeometry(0.36, 0.4, 0.36).translate(0, 1.5, 0);

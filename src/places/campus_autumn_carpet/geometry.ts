/**
 * Shapes of 'campus_autumn_carpet': real outlines of a ginkgo and a maple leaf in five triangles each, and a patch of nine leaves on a
 * plate for older ones. Both layers of the module draw both species from one geometry: 'position' holds the ginkgo leaf, and 'aMaple'
 * leads each corner to its place in the maple leaf.
 */
import { BufferAttribute, BufferGeometry, Color } from 'three/webgpu';
import { AUTUMN_ORANGE, chance, DRY_BROWN, GINKGO_GOLD, LIE_LOW_M, MAPLE_CRIMSON, PATCH_RADIUS_M } from './sites.ts';

/** x and z in units of the size of the leaf, r from 0 at the stalk to 1 at the edge. */
export interface Corner { readonly x: number; readonly z: number; readonly r: number }

const corner = (x: number, z: number, r: number): Corner => ({ x, z, r });
/** Turned so that every triangle faces up. */
const upwards = (list: readonly Corner[]): Corner[] => {
  const out: Corner[] = [];
  for (let i = 0; i < list.length; i += 3) {
    const [a, b, c] = [list[i]!, list[i + 1]!, list[i + 2]!];
    out.push(...((b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z) > 0 ? [a, b, c] : [a, c, b]));
  }
  return out;
};

/** A round fan on a thin stalk, split in the middle into the two halves that give Ginkgo biloba its name. */
export const GINKGO_LEAF: readonly Corner[] = (() => {
  const foot = corner(0, -0.32, 0);
  const half = (side: number): Corner[] => {
    const [low, high, inner] = [corner(side * 0.57, 0.06, 0.9), corner(side * 0.38, 0.36, 1), corner(side * 0.07, 0.44, 0.95)];
    return [foot, low, high, foot, high, inner];
  };
  return upwards([...half(-1), ...half(1), corner(-0.035, -0.27, 0), corner(0.035, -0.27, 0), corner(0.07, -0.72, 0.1)]);
})();

/** Five pointed lobes. Their broad ends overlap in the middle, in one plane and one colour. */
export const MAPLE_LEAF: readonly Corner[] = upwards([[0, 0.68], [58, 0.62], [-58, 0.62], [122, 0.42], [-122, 0.42]].flatMap(([turn, length]) => {
  const a = (turn! * Math.PI) / 180;
  const heel = (side: number): Corner => corner(Math.sin(a + side * 1.75) * 0.21, Math.cos(a + side * 1.75) * 0.21, 0.25);
  return [corner(Math.sin(a) * length!, Math.cos(a) * length!, 1), heel(1), heel(-1)];
}));

export const LEAF_TRIANGLES = 5;
/** No corner of either leaf is farther than this from its middle, in units of its size. */
export const LEAF_REACH = Math.max(...[...GINKGO_LEAF, ...MAPLE_LEAF].map((c) => Math.hypot(c.x, c.z)));

/** An even plate below the leaves of a patch. The shader cuts smaller, older leaves out of it, so its corners are never seen. */
export const BED_CORNERS = 8;
export const LEAVES_PER_PATCH = 9;
export const PATCH_TRIANGLES = BED_CORNERS - 2 + LEAVES_PER_PATCH * LEAF_TRIANGLES;
/** Value of aGinkgoTint.w for the bed. Leaves have 0..1 there: the leaf is of a maple when the share of maple leaves is greater. */
export const BED_MARK = 2;

export type Rgb = readonly [number, number, number];
/** 0xRRGGBB sRGB to the linear colours of the shaders. */
export const linear = (hex: number): Rgb => {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
};
const [GOLD, CRIMSON, ORANGE, BROWN] = [GINKGO_GOLD, MAPLE_CRIMSON, AUTUMN_ORANGE, DRY_BROWN].map(linear) as [Rgb, Rgb, Rgb, Rgb];
const blend = (a: Rgb, b: Rgb, t: number, light = 1): Rgb => [0, 1, 2].map((i) => (a[i]! + (b[i]! - a[i]!) * t) * light) as unknown as Rgb;
/** Most ginkgo leaves are gold, most maple leaves crimson. Orange and dry brown ones lie among both. */
export const GINKGO_MIX = { main: 0.72, orange: 0.86 } as const;
export const MAPLE_MIX = { main: 0.58, orange: 0.86 } as const;
const ginkgoColour = (u: number): Rgb => (u < GINKGO_MIX.main ? GOLD : u < GINKGO_MIX.orange ? ORANGE : BROWN);
const mapleColour = (u: number): Rgb => (u < MAPLE_MIX.main ? CRIMSON : u < MAPLE_MIX.orange ? ORANGE : BROWN);

class Corners {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly maple: number[] = [];
  readonly ginkgoTint: number[] = [];
  readonly mapleTint: number[] = [];

  push(ginkgo: Rgb, maple: Rgb, normal: Rgb, ginkgoTint: Rgb, mapleTint: Rgb, mark: number): void {
    this.position.push(...ginkgo);
    this.maple.push(maple[0] - ginkgo[0], maple[1] - ginkgo[1], maple[2] - ginkgo[2]);
    const l = Math.hypot(...normal);
    this.normal.push(normal[0] / l, normal[1] / l, normal[2] / l);
    this.ginkgoTint.push(...ginkgoTint, mark);
    this.mapleTint.push(...mapleTint);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    const set = (name: string, list: readonly number[], size: number): unknown => g.setAttribute(name, new BufferAttribute(new Float32Array(list), size));
    set('position', this.position, 3);
    set('normal', this.normal, 3);
    set('aMaple', this.maple, 3);
    set('aGinkgoTint', this.ginkgoTint, 4);
    set('aMapleTint', this.mapleTint, 3);
    return g;
  }
}

/** One patch, flat on the plane y = 0. Heights are true metres, so instances are never stretched upwards. */
export function buildPatch(): BufferGeometry {
  const out = new Corners();
  const plate = Array.from({ length: BED_CORNERS }, (_, i): Rgb => {
    const a = (i / BED_CORNERS) * Math.PI * 2;
    return [Math.cos(a) * PATCH_RADIUS_M, LIE_LOW_M + 0.0006, -Math.sin(a) * PATCH_RADIUS_M];
  });
  for (let i = 2; i < BED_CORNERS; i++) for (const at of [plate[0]!, plate[i - 1]!, plate[i]!]) out.push(at, at, [0, 1, 0], GOLD, CRIMSON, BED_MARK);
  // The leaves, each a little higher than the one before and leaning its own way, so that no two share a plane.
  for (let i = 0; i < LEAVES_PER_PATCH; i++) {
    const size = 0.105 + chance(5, i) * 0.03;
    const away = i * 2.39996 + chance(6, i) * 0.6;
    const r = 0.31 * Math.sqrt((i + 0.35) / LEAVES_PER_PATCH);
    const turn = chance(7, i) * Math.PI * 2;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const [cx, cz] = [Math.cos(away) * r, Math.sin(away) * r];
    const lean = chance(8, i) * Math.PI * 2;
    const [gx, gz] = [Math.cos(lean) * 0.0095, Math.sin(lean) * 0.0095];
    const y = LIE_LOW_M + 0.0022 + i * 0.0004;
    const place = (q: Corner): Rgb => {
      const [x, z] = [(q.x * c + q.z * s) * size, (q.z * c - q.x * s) * size];
      return [cx + x, y + x * gx + z * gz, cz + z];
    };
    // Light shows the lean of a leaf more clearly than its few millimetres of height would.
    const normal: Rgb = [-Math.cos(lean) * 0.3, 1, -Math.sin(lean) * 0.3];
    // Steps of the golden section, so that even nine leaves have some of every colour.
    const [ginkgo, maple] = [ginkgoColour((0.1 + i * 0.382) % 1), mapleColour((0.35 + i * 0.382) % 1)];
    const light = 0.86 + chance(11, i) * 0.2;
    GINKGO_LEAF.forEach((g, k) => {
      const m = MAPLE_LEAF[k]!;
      out.push(place(g), place(m), normal, blend(ginkgo, BROWN, 0.22 * (1 - g.r), light * (0.8 + 0.2 * g.r)), blend(maple, BROWN, 0.12 * m.r, light * (0.72 + 0.28 * m.r)), (i + 0.5) / LEAVES_PER_PATCH);
    });
  }
  return out.build();
}

/** Width of a leaf in the wind and how far its sides bend up, metres. */
export const WIND_LEAF_M = 0.115;
export const WIND_LEAF_BEND = 0.32;

/** One leaf round the origin, its sides bent up. */
export function buildWindLeaf(): BufferGeometry {
  const out = new Corners();
  const place = (q: Corner): Rgb => [q.x * WIND_LEAF_M, Math.abs(q.x) * WIND_LEAF_BEND * WIND_LEAF_M, q.z * WIND_LEAF_M];
  const normal = (q: Corner): Rgb => [-Math.sign(q.x) * WIND_LEAF_BEND, 1, 0];
  GINKGO_LEAF.forEach((g, k) => {
    const m = MAPLE_LEAF[k]!;
    out.push(place(g), place(m), normal(g), blend(GOLD, BROWN, 0.2 * (1 - g.r), 0.82 + 0.18 * g.r), blend(CRIMSON, ORANGE, 0.45 * m.r, 0.78 + 0.22 * m.r), 0.5);
  });
  return out.build();
}

/** Shapes that are drawn many times: lamps, trees, shrubs, leaves, air conditioners. Origin on the ground, front towards -z. */
import { Builder, rgb, standFrame } from '../core/geo.ts';
import type { GeoData, Rgb } from '../core/geo.ts';
import { acUnit, glow, SIGN } from '../buildings/parts.ts';
import { blend, buildDrift, buildShrub, buildTree, isTree, TREES } from './trees.ts';
import type { Out } from '../buildings/parts.ts';
import { SignSheet } from '../signs/sheet.ts';
import type { ProtoName } from './street.ts';

/** lod 0 near, 1 middle, 2 far, 3 (trees only) a crossed picture for the skyline */
export function buildProto(name: ProtoName, lod: 0 | 1 | 2 | 3): GeoData {
  const b = new Builder([0, 0, 0], false), sheet = new SignSheet(256, 64), o: Out = { b, sheet, fonts: new Map(), near: lod === 0, rich: lod === 0, props: {} }, g = standFrame(0, 0, 0, 0), M = 'metalPainted'; b.groundY = 0;
  if (isTree(name)) { buildTree(o, name, lod); return b.finish(); }
  const n = lod === 0 ? 14 : lod === 1 ? 7 : 4;
  switch (name) {
    case 'shrub': buildShrub(o, lod); break;
    case 'leaves': buildDrift(o); break;
    case 'acWall': case 'acRoof': case 'acTall': acUnit(o, g, lod as 0 | 1 | 2, name === 'acTall', name === 'acWall'); break;
    case 'lampPost': { const t = { tint: rgb(0x5b6163), grime: 0.35 }; b.lathe(M, 0, 0, 0, [[0.16, 0], [0.16, 0.04], [0.1, 0.1], [0.095, 0.9], [0.075, 0.95], [0.06, 7.7]], n, t); b.tube(M, [[0, 7.5, 0], [0, 7.9, -0.35], [0, 8, -1.2], [0, 8, -1.6]], 0.035, Math.max(4, n - 5), t); b.box(M, g, -0.14, 0.14, 7.95, 8.05, 1.4, 2.1, t, 'b'); b.box(SIGN, g, -0.11, 0.11, 7.93, 7.95, 1.45, 2.05, glow(o, rgb(0xffdcaa), 1), 't'); if (lod === 0) b.box(M, g, -0.08, 0.08, 0.35, 0.75, 0.085, 0.1, { tint: rgb(0x444a4c) }, 'k'); break; }
  }
  return b.finish();
}
/** Leaf colour of one tree, from its seed; twig cards themselves are neutral. */
export const leafColour = (name: ProtoName, seed: number): Rgb | null => (isTree(name) ? blend(TREES[name].colours, seed) : name === 'shrub' ? blend(SHRUBS, seed) : name === 'leaves' ? blend(FALLEN, seed) : null);
/** Boxwood stays green, azalea and burning bush turn. */
const SHRUBS = [0x3f5a2a, 0x4c6a30, 0x5d7434, 0x46602c, 0x8a3a24, 0x4a662e];
/** Runs from ginkgo gold over brown to maple red, so that a drift can match the trees above it. */
const FALLEN = [0xe2ae2a, 0xd59a2c, 0xb97c2e, 0x9a5c2a, 0xa84320, 0xb0301e];
/** Shapes that are the same but for their size share one draw: which one stands in, at which level, and how much larger it is drawn. */
export function sameAs(n: ProtoName, level: number): readonly [name: ProtoName, level: number, scale: number] {
  // Distant crowns are one picture at the height of the tree, and distant air conditioners are plain boxes.
  if (level === 3 && (n === 'treeA' || n === 'treeC')) return ['treeB', 3, TREES[n].height / TREES.treeB.height];
  if (level === 3 && n === 'pine') return ['treeB', 3, 0.92];
  // From across a square the small round crowns look alike.
  if (level === 2 && (n === 'treeA' || n === 'treeBare')) return ['treeC', 2, TREES[n].height / TREES.treeC.height];
  if (n === 'leaves') return [n, 0, 1]; if (n === 'shrub' && level === 2) return [n, 1, 1];
  if (level === 2 && n === 'acRoof') return ['acWall', 2, 1];
  // These hardly get simpler with distance, so the second shape serves for both far steps.
  if (level === 2 && n === 'lampPost') return [n, 1, 1];
  return [n, level, 1];
}
export const PROTO_NAMES: readonly ProtoName[] = ['pine', 'shrub', 'leaves', 'lampPost', 'treeA', 'treeB', 'treeC', 'treeBare', 'acWall', 'acRoof', 'acTall'];

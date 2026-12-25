/**
 * Procedural multi-part BufferGeometry builders for `campus_monuments`:
 *   1. 4.18 기념탑 (6.80m stepped granite plinth + tapered obelisk + bronze relief + night uplight strips)
 *   2. Traditional Korean granite stone lantern (2.35m octagonal base/shaft/eaves/finial + warm glass core)
 *   3. Carved granite directional wayfinding stele (1.72m granite body + shared merged double-sided sign mesh)
 *
 * Every geometry rests cleanly with its feet at y = 0, uses vertex colors where appropriate,
 * and disposes all intermediate parts after merging.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MONUMENT_418_HEIGHT, STONE_LANTERN_HEIGHT, WAYFINDING_STELE_HEIGHT } from './sites.ts';
import { wayfindingCellUv } from './textures.ts';

const UP = new Vector3(0, 1, 0);

function paintVertexColor(raw: BufferGeometry, hex: number): BufferGeometry {
  const geo = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();
  if (geo.attributes.uv) geo.deleteAttribute('uv');
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const count = geo.attributes.position!.count;
  const col = new Color(hex);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  return geo;
}

function mergeStrict(parts: BufferGeometry[], label: string): BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error(`campus_monuments/geometry: failed to merge ${label}`);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function makeBox(w: number, h: number, d: number, x: number, yCenter: number, z: number, hex: number): BufferGeometry {
  const g = new BoxGeometry(w, h, d);
  g.translate(x, yCenter, z);
  return paintVertexColor(g, hex);
}

function makeCyl(
  rTop: number,
  rBot: number,
  h: number,
  seg: number,
  x: number,
  yCenter: number,
  z: number,
  hex: number,
  rotY = 0,
): BufferGeometry {
  const g = new CylinderGeometry(rTop, rBot, h, seg);
  if (rotY !== 0) g.rotateY(rotY);
  g.translate(x, yCenter, z);
  return paintVertexColor(g, hex);
}

export interface Monument418Geometries {
  /** Stepped granite plinth + tapered obelisk shaft + crown cap (exact height 6.80m). */
  readonly granite: BufferGeometry;
  /** Front & back bronze relief panels + decorative bronze collars (UV-mapped for plaque texture). */
  readonly bronze: BufferGeometry;
  /** Recessed granite base uplight emissive lenses & warm lower-shaft wash strips (0 PointLights). */
  readonly uplight: BufferGeometry;
}

/**
 * Multi-part procedural 4.18 기념탑 fallback (feet at y = 0, apex at y = 6.80m).
 * Produces 3 lightweight merged BufferGeometries (granite, bronze plaque, nighttime uplight glow).
 */
export function buildMonument418Geometries(): Monument418Geometries {
  const graniteParts: BufferGeometry[] = [];

  // 3-tier stepped Korean granite stylobate plinth (0.00 -> 0.96m)
  graniteParts.push(makeBox(2.80, 0.30, 2.80, 0, 0.15, 0, 0x9b968d));
  graniteParts.push(makeBox(2.28, 0.32, 2.28, 0, 0.46, 0, 0xb4afa5));
  graniteParts.push(makeBox(1.76, 0.34, 1.76, 0, 0.79, 0, 0xc7c2b8));

  // Carved pedestal core supporting the obelisk (0.96 -> 2.15m)
  graniteParts.push(makeBox(1.36, 1.19, 1.36, 0, 1.555, 0, 0xd1ccc2));
  // Pedestal cornice collar
  graniteParts.push(makeBox(1.48, 0.14, 1.48, 0, 2.22, 0, 0xbab4a9));

  // Tapered granite obelisk shaft (2.29 -> 6.26m, 4-sided chamfered pyramid frustum)
  graniteParts.push(makeCyl(0.46, 0.82, 3.97, 4, 0, 4.275, 0, 0xd8d3c9, Math.PI / 4));

  // Twin vertical granite buttress fins flanking left & right of the obelisk (symbolic upward surge)
  for (const side of [-1, 1] as const) {
    graniteParts.push(makeBox(0.18, 3.20, 0.62, side * 0.54, 3.89, 0, 0xc4bfb4));
    graniteParts.push(makeBox(0.14, 1.10, 0.44, side * 0.64, 2.84, 0, 0xb2ada3));
  }

  // Pyramidion apex cap reaching exactly y = MONUMENT_418_HEIGHT (6.26 -> 6.80m)
  const apexHeight = MONUMENT_418_HEIGHT - 6.26;
  const apex = new ConeGeometry(0.46, apexHeight, 4);
  apex.rotateY(Math.PI / 4);
  apex.translate(0, 6.26 + apexHeight / 2, 0);
  graniteParts.push(paintVertexColor(apex, 0xe0dbd1));

  const granite = mergeStrict(graniteParts, 'monument_418_granite');

  // Bronze relief plaque panels (front +Z and back -Z on pedestal face, UV mapped 0..1)
  const bronzeParts: BufferGeometry[] = [];
  const makePlaque = (zSign: 1 | -1): BufferGeometry => {
    const g = new PlaneGeometry(1.06, 1.02);
    if (zSign < 0) g.rotateY(Math.PI);
    g.translate(0, 1.56, zSign * 0.692);
    const nonIdx = g.index ? g.toNonIndexed() : g;
    if (nonIdx !== g) g.dispose();
    return nonIdx;
  };
  bronzeParts.push(makePlaque(1), makePlaque(-1));

  // Upper bronze memorial emblem strip on obelisk front & back
  for (const zSign of [1, -1] as const) {
    const band = new BoxGeometry(0.68, 0.18, 0.04);
    band.translate(0, 2.68, zSign * 0.56);
    const nonIdx = band.index ? band.toNonIndexed() : band;
    if (nonIdx !== band) band.dispose();
    bronzeParts.push(nonIdx);
  }
  const bronze = mergeStrict(bronzeParts, 'monument_418_bronze');

  // Nighttime granite uplight emissive lenses (4 recessed corner light fixtures + subtle shaft base halo)
  const uplightParts: BufferGeometry[] = [];
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      uplightParts.push(makeBox(0.28, 0.07, 0.28, sx * 0.86, 0.995, sz * 0.86, 0xffd28a));
    }
  }
  // Subtle perimeter linear uplight strips washing the pedestal base
  uplightParts.push(makeBox(1.24, 0.05, 0.08, 0, 0.985, 0.72, 0xffe0a6));
  uplightParts.push(makeBox(1.24, 0.05, 0.08, 0, 0.985, -0.72, 0xffe0a6));
  uplightParts.push(makeBox(0.08, 0.05, 1.24, 0.72, 0.985, 0, 0xffe0a6));
  uplightParts.push(makeBox(0.08, 0.05, 1.24, -0.72, 0.985, 0, 0xffe0a6));
  const uplight = mergeStrict(uplightParts, 'monument_418_uplight');

  return { granite, bronze, uplight };
}

export interface StoneLanternGeometries {
  /** Traditional Korean granite octagonal base, lotus pedestal, shaft, mullions, eaves, and finial (2.35m). */
  readonly body: BufferGeometry;
  /** Warm frosted inner glass panes inside the fire-box chamber (nighttime warm amber emissive only). */
  readonly glass: BufferGeometry;
}

/**
 * Multi-part traditional Korean campus granite stone lantern (석등, feet at y = 0, height 2.35m).
 * Designed for 2 InstancedMesh draw calls across all 16 campus stone lanterns.
 */
export function buildStoneLanternGeometries(): StoneLanternGeometries {
  const bodyParts: BufferGeometry[] = [];

  // Octagonal ground foundation slab (지대석: 0.00 -> 0.14m)
  bodyParts.push(makeCyl(0.42, 0.46, 0.14, 8, 0, 0.07, 0, 0x8e8980));
  // Lower lotus pedestal (하대석: 0.14 -> 0.34m)
  bodyParts.push(makeCyl(0.26, 0.38, 0.20, 8, 0, 0.24, 0, 0xb5b0a6));
  // Slender octagonal shaft pillar (간주석: 0.34 -> 1.12m)
  bodyParts.push(makeCyl(0.145, 0.165, 0.78, 8, 0, 0.73, 0, 0xcac5bb));
  // Mid-platform lotus cradle (중대석: 1.12 -> 1.30m)
  bodyParts.push(makeCyl(0.32, 0.19, 0.18, 8, 0, 1.21, 0, 0xbbb6ac));

  // Fire-box chamber corner stone mullions (화사석 기둥 4개: 1.30 -> 1.72m)
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    const r = 0.21;
    bodyParts.push(makeBox(0.068, 0.42, 0.068, Math.cos(a) * r, 1.51, Math.sin(a) * r, 0xc8c3b8));
  }

  // Lower cornice under roof eaves (1.72 -> 1.80m)
  bodyParts.push(makeCyl(0.34, 0.28, 0.08, 8, 0, 1.76, 0, 0xaba69c));

  // Sweeping octagonal Korean stone roof eaves (옥개석: 1.80 -> 2.16m)
  bodyParts.push(makeCyl(0.24, 0.48, 0.22, 8, 0, 1.91, 0, 0xbdb8ae));
  bodyParts.push(makeCyl(0.11, 0.26, 0.14, 8, 0, 2.09, 0, 0xc6c1b7));

  // Lotus-bud stone finial (보주: 2.16 -> 2.35m)
  bodyParts.push(makeCyl(0.08, 0.11, 0.06, 8, 0, 2.19, 0, 0xb2ada3));
  const finial = new SphereGeometry(0.068, 8, 6);
  finial.scale(1.0, 1.28, 1.0);
  finial.translate(0, STONE_LANTERN_HEIGHT - 0.085, 0);
  bodyParts.push(paintVertexColor(finial, 0xd1ccc2));

  const body = mergeStrict(bodyParts, 'stone_lantern_body');

  // Recessed warm frosted glass cylinder inside the fire-box chamber (1.32 -> 1.70m)
  const glassCyl = new CylinderGeometry(0.165, 0.165, 0.38, 8);
  glassCyl.translate(0, 1.51, 0);
  const glass = paintVertexColor(glassCyl, 0xffe4b3);
  glass.computeBoundingBox();
  glass.computeBoundingSphere();

  return { body, glass };
}

/**
 * Granite stele body geometry for all 6 wayfinding directional steles (1 InstancedMesh draw call).
 * Feet at y = 0, height 1.72m.
 */
export function buildWayfindingSteleBodyGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  // Stepped granite footing plinth
  parts.push(makeBox(1.18, 0.16, 0.44, 0, 0.08, 0, 0x8f8a81));
  // Main upright granite monolith slab
  parts.push(makeBox(1.04, 1.44, 0.30, 0, 0.88, 0, 0xd0cbc1));
  // KU Crimson granite crown inlay strip
  parts.push(makeBox(1.06, 0.07, 0.32, 0, 1.56, 0, 0x862633));
  // Chamfered granite top cap (top at WAYFINDING_STELE_HEIGHT = 1.72m)
  const capH = WAYFINDING_STELE_HEIGHT - 1.595;
  parts.push(makeBox(1.08, capH, 0.34, 0, 1.595 + capH / 2, 0, 0xbab5ab));
  // Dark bronze vertical side trim moldings
  for (const side of [-1, 1] as const) {
    parts.push(makeBox(0.04, 1.38, 0.32, side * 0.53, 0.86, 0, 0x2c2623));
  }
  return mergeStrict(parts, 'wayfinding_stele_body');
}

export interface SteleSignPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly cellIndex: number;
}

/**
 * Merges double-sided UV-mapped directional signage panels for all 6 steles into a single
 * world-space BufferGeometry (1 draw call total for all 6 unique Korean CanvasTexture signs).
 */
export function buildWayfindingSteleSignsGeometry(
  placements: readonly SteleSignPlacement[],
): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const mat = new Matrix4();
  const quat = new Quaternion();
  const pos = new Vector3();
  const one = new Vector3(1, 1, 1);

  for (const p of placements) {
    const [u0, v0, u1, v1] = wayfindingCellUv(p.cellIndex);
    mat.compose(pos.set(p.x, p.y, p.z), quat.setFromAxisAngle(UP, p.yaw), one);

    for (const zSign of [1, -1] as const) {
      const plane = new PlaneGeometry(0.88, 1.24);
      const uv = plane.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
      }
      uv.needsUpdate = true;

      if (zSign < 0) plane.rotateY(Math.PI);
      plane.translate(0, 0.88, zSign * 0.156);
      plane.applyMatrix4(mat);

      const nonIdx = plane.index ? plane.toNonIndexed() : plane;
      if (nonIdx !== plane) plane.dispose();
      parts.push(nonIdx);
    }
  }

  return mergeStrict(parts, 'wayfinding_stele_signs');
}

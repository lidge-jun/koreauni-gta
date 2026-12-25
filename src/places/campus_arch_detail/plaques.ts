import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DataTexture,
  Mesh,
  MeshStandardNodeMaterial,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
} from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { MIN_WALL_OFFSET, makeWallBoxMatrix, wallPoint } from './classify.ts';
import type { ClassifiedBuilding, InstanceRecord } from './classify.ts';

export interface PlaquePlacement {
  readonly buildingId: string;
  readonly text: string;
  readonly style: 'stone' | 'bronze';
  readonly width: number;
  readonly height: number;
  readonly wallOffset: number;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface PlaqueBuildResult {
  /** Instanced backing frames (1 draw call). */
  readonly frameInstances: InstanceRecord[];
  /** Merged quad mesh sharing 1 single atlas CanvasTexture (1 draw call). */
  readonly faceMesh: Mesh | null;
  readonly atlasTexture: Texture | null;
  readonly faceMaterial: MeshStandardNodeMaterial | null;
  readonly placements: PlaquePlacement[];
  readonly atlasSlots: { readonly cols: number; readonly rows: number; readonly count: number };
}

const ATLAS_COLS = 8;
const CELL_W = 256;
const CELL_H = 64;

function estimatePlaqueWidth(text: string, height: number, maxW: number): number {
  let units = 0;
  for (const ch of text) {
    units += /[가-힣]/.test(ch) ? 0.8 : ch === ' ' ? 0.35 : 0.52;
  }
  return Math.max(height * 2.6, Math.min(maxW, (units + 1.1) * height));
}

function createPlaqueAtlasTexture(placements: readonly PlaquePlacement[]): {
  texture: Texture;
  cols: number;
  rows: number;
} {
  const cols = ATLAS_COLS;
  const rows = Math.max(1, Math.ceil(placements.length / cols));

  if (typeof document === 'undefined') {
    // Headless Node fallback: valid 4x4 RGBA DataTexture so geometry & disposal work identically.
    const data = new Uint8Array(4 * 4 * 4);
    for (let i = 0; i < 16; i++) {
      data[i * 4] = 212;
      data[i * 4 + 1] = 200;
      data[i * 4 + 2] = 178;
      data[i * 4 + 3] = 255;
    }
    const tex = new DataTexture(data, 4, 4, RGBAFormat, UnsignedByteType);
    tex.colorSpace = SRGBColorSpace;
    tex.needsUpdate = true;
    return { texture: tex, cols, rows };
  }

  const canvas = document.createElement('canvas');
  canvas.width = cols * CELL_W;
  canvas.height = rows * CELL_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const fallback = new DataTexture(new Uint8Array(16), 2, 2, RGBAFormat, UnsignedByteType);
    fallback.needsUpdate = true;
    return { texture: fallback, cols, rows };
  }

  ctx.fillStyle = '#33261b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  placements.forEach((p, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x0 = col * CELL_W;
    const y0 = row * CELL_H;

    if (p.style === 'stone') {
      // Korea University carved granite plaque style (gothic halls)
      const grad = ctx.createLinearGradient(x0, y0, x0, y0 + CELL_H);
      grad.addColorStop(0, '#e3ddd0');
      grad.addColorStop(1, '#cfc7b7');
      ctx.fillStyle = grad;
      ctx.fillRect(x0 + 2, y0 + 2, CELL_W - 4, CELL_H - 4);

      ctx.strokeStyle = '#7b7365';
      ctx.lineWidth = 3;
      ctx.strokeRect(x0 + 5, y0 + 5, CELL_W - 10, CELL_H - 10);

      // Subtle KU crimson emblem accent bar on left
      ctx.fillStyle = '#8b1e2d';
      ctx.fillRect(x0 + 12, y0 + 14, 5, CELL_H - 28);

      ctx.fillStyle = '#23201c';
    } else {
      // Korea University brushed antique bronze & gold plaque style (modern/brick halls)
      const grad = ctx.createLinearGradient(x0, y0, x0 + CELL_W, y0 + CELL_H);
      grad.addColorStop(0, '#3a2b1e');
      grad.addColorStop(0.5, '#4b3826');
      grad.addColorStop(1, '#2f2218');
      ctx.fillStyle = grad;
      ctx.fillRect(x0 + 2, y0 + 2, CELL_W - 4, CELL_H - 4);

      ctx.strokeStyle = '#cfa968';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x0 + 5, y0 + 5, CELL_W - 10, CELL_H - 10);

      // KU crimson badge strip
      ctx.fillStyle = '#991f30';
      ctx.fillRect(x0 + 11, y0 + 13, 6, CELL_H - 26);

      ctx.fillStyle = '#f3dfa8';
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let fontSize = 26;
    ctx.font = `700 ${fontSize}px "NanumGothic", "Malgun Gothic", "Noto Sans KR", sans-serif`;
    const maxTextW = CELL_W - 36;
    while (fontSize > 13 && ctx.measureText(p.text).width > maxTextW) {
      fontSize -= 2;
      ctx.font = `700 ${fontSize}px "NanumGothic", "Malgun Gothic", "Noto Sans KR", sans-serif`;
    }
    ctx.fillText(p.text, x0 + CELL_W * 0.5 + 4, y0 + CELL_H * 0.5 + 1);
  });

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return { texture: tex, cols, rows };
}

/**
 * Builds Korea University stone/bronze building name plaques for named KNOWN_CAMPUS buildings.
 * All plaque text faces are packed into 1 single CanvasTexture atlas & merged into 1 single Mesh (1 draw call),
 * paired with 1 InstancedMesh for the 3D stone/bronze backing slabs.
 */
export function buildCampusPlaques(buildings: readonly ClassifiedBuilding[]): PlaqueBuildResult {
  const frameInstances: InstanceRecord[] = [];
  const placements: PlaquePlacement[] = [];

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const wallBackOffset = Math.max(MIN_WALL_OFFSET, 0.075);
  const slabDepth = 0.06;
  const faceOutward = wallBackOffset + slabDepth + 0.008;

  const eligible: Array<{
    b: ClassifiedBuilding;
    u: number;
    vCenter: number;
    width: number;
    height: number;
    style: 'stone' | 'bronze';
    text: string;
  }> = [];

  for (const b of buildings) {
    if (!b.name) continue;
    const w = b.frontWall;
    if (w.length < 3.0) continue;

    const style: 'stone' | 'bronze' = b.idiom === 'gothic' ? 'stone' : 'bronze';
    const height = 0.48;
    const maxW = Math.min(3.2, w.length - 0.8);
    if (maxW < 1.1) continue;
    const width = estimatePlaqueWidth(b.name, height, maxW);

    // Mount cleanly beside the entrance if space permits, otherwise centered above the entrance lintel.
    const sideOffset = 2.65;
    let u = b.doorU;
    let vCenter = Math.min(b.firstY - 0.55, b.streetY + 3.05);

    if (b.doorU + sideOffset + width * 0.5 < w.length - 0.55) {
      u = b.doorU + sideOffset;
      vCenter = b.streetY + 2.18;
    } else if (b.doorU - sideOffset - width * 0.5 > 0.55) {
      u = b.doorU - sideOffset;
      vCenter = b.streetY + 2.18;
    } else {
      u = Math.max(width * 0.5 + 0.3, Math.min(w.length - width * 0.5 - 0.3, b.doorU));
      vCenter = Math.max(b.streetY + 2.4, Math.min(b.roofY - 0.6, vCenter));
    }

    eligible.push({ b, u, vCenter, width, height, style, text: b.name });
  }

  if (eligible.length === 0) {
    return {
      frameInstances: [],
      faceMesh: null,
      atlasTexture: null,
      faceMaterial: null,
      placements: [],
      atlasSlots: { cols: ATLAS_COLS, rows: 1, count: 0 },
    };
  }

  const cols = ATLAS_COLS;
  const rows = Math.max(1, Math.ceil(eligible.length / cols));

  eligible.forEach((item, idx) => {
    const { b, u, vCenter, width, height, style, text } = item;
    const w = b.frontWall;

    const frameW = width + 0.1;
    const frameH = height + 0.1;
    const frameCenterOut = wallBackOffset + slabDepth * 0.5;
    const [fx, fy, fz] = wallPoint(w, u, vCenter, frameCenterOut);
    const frameColor = style === 'stone' ? 0xd8d2c5 : 0x473524;

    frameInstances.push({
      matrix: makeWallBoxMatrix(w, u, vCenter, frameCenterOut, frameW, frameH, slabDepth),
      color: frameColor,
      buildingId: b.id,
      chunk: b.chunk,
      centerX: b.centerX,
      centerZ: b.centerZ,
      worldX: fx,
      worldY: fy,
      worldZ: fz,
      minY: vCenter - frameH * 0.5,
      maxY: vCenter + frameH * 0.5,
      wallOffset: wallBackOffset,
    });

    placements.push({
      buildingId: b.id,
      text,
      style,
      width,
      height,
      wallOffset: faceOutward,
      worldX: fx,
      worldY: fy,
      worldZ: fz,
      minY: vCenter - height * 0.5,
      maxY: vCenter + height * 0.5,
    });

    // Append outward-facing quad to single merged plaque geometry
    const halfW = width * 0.5;
    const halfH = height * 0.5;
    const bl = wallPoint(w, u - halfW, vCenter - halfH, faceOutward);
    const br = wallPoint(w, u + halfW, vCenter - halfH, faceOutward);
    const tr = wallPoint(w, u + halfW, vCenter + halfH, faceOutward);
    const tl = wallPoint(w, u - halfW, vCenter + halfH, faceOutward);

    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const padU = 0.004;
    const padV = 0.015;
    const u0 = (col + padU) / cols;
    const u1 = (col + 1 - padU) / cols;
    const vTop = 1 - (row + padV) / rows;
    const vBottom = 1 - (row + 1 - padV) / rows;

    const baseVert = positions.length / 3;
    positions.push(
      bl[0], bl[1], bl[2],
      br[0], br[1], br[2],
      tr[0], tr[1], tr[2],
      tl[0], tl[1], tl[2],
    );
    for (let k = 0; k < 4; k++) normals.push(w.nx, 0, w.nz);
    uvs.push(
      u0, vBottom,
      u1, vBottom,
      u1, vTop,
      u0, vTop,
    );
    indices.push(baseVert, baseVert + 1, baseVert + 2, baseVert, baseVert + 2, baseVert + 3);
  });

  const { texture } = createPlaqueAtlasTexture(placements);

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const mat = new MeshStandardNodeMaterial({
    color: 0xffffff,
    map: texture,
    roughness: 0.42,
    metalness: 0.18,
  });
  mat.name = 'campus_arch_detail/plaque_atlas';

  const faceMesh = new Mesh(geo, mat);
  faceMesh.name = 'campus_arch_detail.plaque_faces';
  faceMesh.castShadow = false;
  faceMesh.receiveShadow = true;
  faceMesh.frustumCulled = true;
  faceMesh.matrixAutoUpdate = false;

  return {
    frameInstances,
    faceMesh,
    atlasTexture: texture,
    faceMaterial: mat,
    placements,
    atlasSlots: { cols, rows, count: placements.length },
  };
}

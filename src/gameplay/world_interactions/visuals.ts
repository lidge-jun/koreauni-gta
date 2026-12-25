import {
  Box3,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DataTexture,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
  Vector3,
} from 'three/webgpu';
import type { BufferGeometry, Material, Object3D, Texture } from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Services } from '../../contracts/loop.ts';
import { KIOSKS, MONUMENTS, SEATS, TRANSIT_SPOTS } from './catalog.ts';

export type VisualKind =
  | 'vending'
  | 'printer'
  | 'atm'
  | 'library_seat'
  | 'bench'
  | 'monument_plaque'
  | 'photo_booth'
  | 'snack_stall'
  | 'bike_rack'
  | 'bus_bit';

export const VISUAL_ASSET_IDS: Readonly<Record<VisualKind, string>> = {
  vending: 'props.ku_vending_machine',
  printer: 'props.ku_print_kiosk',
  atm: 'props.ku_atm_kiosk',
  library_seat: 'props.ku_library_kiosk',
  bench: 'props.ku_campus_bench',
  monument_plaque: 'props.ku_monument_plaque',
  photo_booth: 'props.ku_photo_booth',
  snack_stall: 'props.ku_bungeoppang_cart',
  bike_rack: 'props.ku_ddareungi_bike',
  bus_bit: 'props.ku_bus_bit_kiosk',
};

/** Horizontal distance culling ceiling (metres) for loaded 3D GLB prop instances. */
export const GLB_CULL_DISTANCE = 90;

/** Strict fallback draw-call budget ceiling across all world_interactions procedural InstancedMeshes. */
export const MAX_FALLBACK_DRAW_CALLS = 9;

export type GlbLoadStatus = 'absent' | 'loading' | 'loaded' | 'failed';

export interface VisualSpotPlacement {
  readonly id: string;
  readonly kind: VisualKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly tint?: number;
}

export interface WorldInteractionVisualsOptions {
  /** Optional extra spot placements (e.g. testing photo_booth, snack_stall, bike_rack, bus_bit, or custom spots). */
  readonly extraSpots?: readonly VisualSpotPlacement[];
  /** Override 90m GLB distance culling radius (metres). */
  readonly cullDistance?: number;
  /**
   * When true, also emit placements for `TRANSIT_SPOTS` marked `hasProp: true`
   * (useful for standalone grounding/visual verification without duplicating district props by default).
   */
  readonly includeExistingTransitProps?: boolean;
}

export type VisualServices = Pick<Services, 'scene' | 'world'> &
  Partial<Pick<Services, 'assets' | 'environment' | 'camera'>>;

interface AtlasRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface EmissiveProfile {
  readonly day: number;
  readonly night: number;
}

interface ProceduralAsset {
  readonly geometry: BufferGeometry;
  readonly material: MeshStandardMaterial;
  readonly textures: readonly Texture[];
  readonly emissive: EmissiveProfile;
}

interface FallbackEntry {
  readonly kind: VisualKind;
  readonly mesh: InstancedMesh;
  readonly material: MeshStandardMaterial;
  readonly textures: readonly Texture[];
  readonly emissive: EmissiveProfile;
}

interface GlbInstance {
  readonly spot: VisualSpotPlacement;
  readonly object: Object3D;
}

interface GlbEmissiveBinding {
  readonly material: MeshStandardMaterial;
  readonly baseIntensity: number;
}

interface GlbEntry {
  readonly kind: VisualKind;
  readonly assetId: string;
  readonly group: Group;
  readonly instances: readonly GlbInstance[];
  readonly geometries: ReadonlySet<BufferGeometry>;
  readonly materials: ReadonlySet<Material>;
  readonly textures: ReadonlySet<Texture>;
  readonly emissiveBindings: readonly GlbEmissiveBinding[];
}

const UP = new Vector3(0, 1, 0);
const BLACK = new Color(0x000000);
const TEX_SIZE = 512;
const FONT_STACK = '"Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

const ALL_KINDS: readonly VisualKind[] = [
  'vending',
  'printer',
  'atm',
  'library_seat',
  'bench',
  'monument_plaque',
  'photo_booth',
  'snack_stall',
  'bike_rack',
  'bus_bit',
];

const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'bumpMap',
  'lightMap',
] as const;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function merge(parts: BufferGeometry[]): BufferGeometry {
  const geo = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (!geo) throw new Error('world_interactions/visuals: failed to merge procedural geometry');
  return geo;
}

function mapAllUVs(geo: BufferGeometry, rect: AtlasRect, texW = TEX_SIZE, texH = TEX_SIZE, pad = 2): BufferGeometry {
  const uv = geo.getAttribute('uv');
  if (!uv) return geo;
  const u0 = (rect.x + pad) / texW;
  const u1 = (rect.x + rect.w - pad) / texW;
  const v0 = 1 - (rect.y + rect.h - pad) / texH;
  const v1 = 1 - (rect.y + pad) / texH;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Remaps per-face UVs on a 1x1x1 BoxGeometry into atlas pixel rects.
 * Face order in Three.js BoxGeometry: 0:+X, 1:-X, 2:+Y, 3:-Y, 4:+Z (front), 5:-Z (back).
 */
function mapBoxUVs(
  geo: BoxGeometry,
  faces: {
    readonly all: AtlasRect;
    readonly front?: AtlasRect;
    readonly back?: AtlasRect;
    readonly top?: AtlasRect;
    readonly bottom?: AtlasRect;
    readonly sides?: AtlasRect;
  },
  texW = TEX_SIZE,
  texH = TEX_SIZE,
  pad = 2,
): BoxGeometry {
  const uv = geo.getAttribute('uv');
  const order: readonly AtlasRect[] = [
    faces.sides ?? faces.all,
    faces.sides ?? faces.all,
    faces.top ?? faces.all,
    faces.bottom ?? faces.all,
    faces.front ?? faces.all,
    faces.back ?? faces.all,
  ];
  for (let f = 0; f < 6; f++) {
    const r = order[f]!;
    const u0 = (r.x + pad) / texW;
    const u1 = (r.x + r.w - pad) / texW;
    const v0 = 1 - (r.y + r.h - pad) / texH;
    const v1 = 1 - (r.y + pad) / texH;
    const base = f * 4;
    for (let k = 0; k < 4; k++) {
      const i = base + k;
      uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
    }
  }
  uv.needsUpdate = true;
  return geo;
}

function createCanvas2D(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx };
}

function makeSolidDataTexture(r: number, g: number, b: number, a = 255): DataTexture {
  const data = new Uint8Array(4 * 4 * 4);
  for (let i = 0; i < 16; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = a;
  }
  const tex = new DataTexture(data, 4, 4, RGBAFormat, UnsignedByteType);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function paintCanvasTexture(
  draw: (ctx: CanvasRenderingContext2D) => void,
  fallbackRgb: readonly [number, number, number],
): Texture {
  const pair = createCanvas2D(TEX_SIZE, TEX_SIZE);
  if (!pair) return makeSolidDataTexture(fallbackRgb[0], fallbackRgb[1], fallbackRgb[2]);
  draw(pair.ctx);
  const tex = new CanvasTexture(pair.canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function drawSpeckledStone(
  ctx: CanvasRenderingContext2D,
  r: AtlasRect,
  baseHex: string,
  darkHex: string,
  lightHex: string,
  seedOffset: number,
): void {
  ctx.fillStyle = baseHex;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  // Deterministic granite speckles (no Math.random)
  let s = (seedOffset * 2654435761) >>> 0;
  const next = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
  const count = Math.floor((r.w * r.h) / 36);
  for (let i = 0; i < count; i++) {
    const px = r.x + next() * r.w;
    const py = r.y + next() * r.h;
    const sz = 1 + next() * 2.4;
    ctx.fillStyle = next() > 0.45 ? darkHex : lightHex;
    ctx.fillRect(px, py, sz, sz);
  }
}

/* -------------------------------------------------------------------------- */
/*  1. Vending Machine (glass showcase + 3D cans + glowing buttons + marquee) */
/* -------------------------------------------------------------------------- */

function buildVendingAsset(): ProceduralAsset {
  const R = {
    body: { x: 0, y: 0, w: 192, h: 192 },
    header: { x: 192, y: 0, w: 320, h: 96 },
    window: { x: 0, y: 192, w: 256, h: 320 },
    panel: { x: 256, y: 96, w: 160, h: 320 },
    chute: { x: 256, y: 416, w: 256, h: 96 },
    canA: { x: 416, y: 96, w: 96, h: 80 },
    canB: { x: 416, y: 176, w: 96, h: 80 },
    canC: { x: 416, y: 256, w: 96, h: 80 },
    canD: { x: 416, y: 336, w: 96, h: 80 },
  } as const;

  const map = paintCanvasTexture(
    (ctx) => {
      // Crimson/charcoal metallic vending shell
      const bg = ctx.createLinearGradient(0, 0, 192, 192);
      bg.addColorStop(0, '#961f33');
      bg.addColorStop(0.5, '#7e1729');
      bg.addColorStop(1, '#5e1120');
      ctx.fillStyle = bg;
      ctx.fillRect(R.body.x, R.body.y, R.body.w, R.body.h);
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 3;
      ctx.strokeRect(10, 10, 172, 172);
      // Lower side ventilation louvers
      ctx.fillStyle = '#381018';
      for (let i = 0; i < 6; i++) ctx.fillRect(28, 130 + i * 8, 136, 4);

      // Top KU DRINK illuminated header marquee
      const hg = ctx.createLinearGradient(R.header.x, 0, R.header.x + R.header.w, 96);
      hg.addColorStop(0, '#a61e34');
      hg.addColorStop(0.5, '#c42942');
      hg.addColorStop(1, '#8b162a');
      ctx.fillStyle = hg;
      ctx.fillRect(R.header.x, R.header.y, R.header.w, R.header.h);
      ctx.strokeStyle = '#f7d996';
      ctx.lineWidth = 5;
      ctx.strokeRect(R.header.x + 10, R.header.y + 10, R.header.w - 20, R.header.h - 20);
      ctx.fillStyle = '#fff9ee';
      ctx.font = `900 34px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('KU DRINK 24H', R.header.x + R.header.w / 2, R.header.y + 52);
      ctx.fillStyle = '#ffe29a';
      ctx.font = `700 16px ${FONT_STACK}`;
      ctx.fillText('COLD BEVERAGES · 안암 자판기', R.header.x + R.header.w / 2, R.header.y + 76);

      // Chilled glass display showcase backdrop (icy LED lit shelves + price tags + glass sheen)
      const wg = ctx.createLinearGradient(R.window.x, R.window.y, R.window.x, R.window.y + R.window.h);
      wg.addColorStop(0, '#d8f1ff');
      wg.addColorStop(0.5, '#b6d9ee');
      wg.addColorStop(1, '#8eb6cf');
      ctx.fillStyle = wg;
      ctx.fillRect(R.window.x, R.window.y, R.window.w, R.window.h);
      // Interior shelf bays + price labels
      const shelfYs = [278, 376, 474];
      const prices = ['₩1,200', '₩1,300', '₩1,500'];
      for (let s = 0; s < 3; s++) {
        const sy = shelfYs[s]!;
        ctx.fillStyle = '#33414d';
        ctx.fillRect(R.window.x + 10, sy, R.window.w - 20, 18);
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 12px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        for (let c = 0; c < 4; c++) {
          const cx = R.window.x + 38 + c * 58;
          ctx.fillStyle = '#18242e';
          ctx.fillRect(cx - 22, sy + 2, 44, 14);
          ctx.fillStyle = '#ffe58f';
          ctx.fillText(prices[s]!, cx, sy + 13);
        }
      }
      // Subtle diagonal glass specular reflection streaks
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.beginPath();
      ctx.moveTo(R.window.x + 24, R.window.y + 12);
      ctx.lineTo(R.window.x + 76, R.window.y + 12);
      ctx.lineTo(R.window.x + 18, R.window.y + 210);
      ctx.lineTo(R.window.x + 10, R.window.y + 150);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#313a42';
      ctx.lineWidth = 8;
      ctx.strokeRect(R.window.x + 4, R.window.y + 4, R.window.w - 8, R.window.h - 8);

      // Right-hand control column: digital price display, glowing selection buttons, card reader
      ctx.fillStyle = '#20262d';
      ctx.fillRect(R.panel.x, R.panel.y, R.panel.w, R.panel.h);
      ctx.strokeStyle = '#6c7782';
      ctx.lineWidth = 4;
      ctx.strokeRect(R.panel.x + 4, R.panel.y + 4, R.panel.w - 8, R.panel.h - 8);
      // Red LED price display
      ctx.fillStyle = '#101417';
      ctx.fillRect(R.panel.x + 18, R.panel.y + 20, 124, 34);
      ctx.fillStyle = '#ff4b4b';
      ctx.font = `800 22px monospace`;
      ctx.textAlign = 'center';
      ctx.fillText('W 1300', R.panel.x + 80, R.panel.y + 44);
      // 3x4 glowing selection buttons
      const btnColors = ['#4ef2a1', '#54d8ff', '#ffd54f', '#ff7070'];
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 3; col++) {
          const bx = R.panel.x + 20 + col * 42;
          const by = R.panel.y + 72 + row * 34;
          ctx.fillStyle = '#11161b';
          ctx.fillRect(bx - 2, by - 2, 34, 24);
          ctx.fillStyle = btnColors[row]!;
          ctx.fillRect(bx, by, 30, 20);
        }
      }
      // Contactless card pad + coin slot
      ctx.fillStyle = '#1a3c5c';
      ctx.fillRect(R.panel.x + 22, R.panel.y + 224, 116, 48);
      ctx.strokeStyle = '#6ec6ff';
      ctx.lineWidth = 2;
      ctx.strokeRect(R.panel.x + 24, R.panel.y + 226, 112, 44);
      ctx.fillStyle = '#d9f2ff';
      ctx.font = `700 15px ${FONT_STACK}`;
      ctx.fillText('CARD / NFC', R.panel.x + 80, R.panel.y + 253);
      ctx.fillStyle = '#9aa6b2';
      ctx.fillRect(R.panel.x + 62, R.panel.y + 286, 36, 14);

      // Lower pickup chute flap
      ctx.fillStyle = '#191e23';
      ctx.fillRect(R.chute.x, R.chute.y, R.chute.w, R.chute.h);
      ctx.fillStyle = '#2d353e';
      ctx.fillRect(R.chute.x + 14, R.chute.y + 14, R.chute.w - 28, R.chute.h - 28);
      ctx.fillStyle = '#b9c4cf';
      ctx.font = `700 20px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('PUSH · 꺼내는 곳', R.chute.x + R.chute.w / 2, R.chute.y + 56);

      // 4 vibrant beverage can wraps
      const cans: readonly [AtlasRect, string, string, string][] = [
        [R.canA, '#d62839', '#ffffff', 'COLA'],
        [R.canB, '#1d8cd8', '#e6f6ff', 'ION'],
        [R.canC, '#26a66b', '#f2fff7', 'CIDER'],
        [R.canD, '#b57b2a', '#fff4d6', 'CAFE'],
      ];
      for (const [rect, main, band, txt] of cans) {
        ctx.fillStyle = main;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        ctx.fillStyle = '#d8dee4';
        ctx.fillRect(rect.x, rect.y, rect.w, 8);
        ctx.fillRect(rect.x, rect.y + rect.h - 8, rect.w, 8);
        ctx.fillStyle = band;
        ctx.fillRect(rect.x, rect.y + 26, rect.w, 26);
        ctx.fillStyle = main;
        ctx.font = `900 18px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        ctx.fillText(txt, rect.x + rect.w / 2, rect.y + 45);
      }
    },
    [152, 32, 52],
  );

  const emissiveMap = paintCanvasTexture(
    (ctx) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      // Glowing top header marquee
      ctx.fillStyle = '#ff6b78';
      ctx.fillRect(R.header.x + 10, R.header.y + 10, R.header.w - 20, R.header.h - 20);
      ctx.fillStyle = '#fff5dc';
      ctx.font = `900 34px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('KU DRINK 24H', R.header.x + R.header.w / 2, R.header.y + 52);
      // Glowing interior showcase backlight
      const wg = ctx.createLinearGradient(R.window.x, R.window.y, R.window.x, R.window.y + R.window.h);
      wg.addColorStop(0, '#c8eeff');
      wg.addColorStop(1, '#79bce0');
      ctx.fillStyle = wg;
      ctx.fillRect(R.window.x + 12, R.window.y + 12, R.window.w - 24, R.window.h - 24);
      // Glowing LED price display + selection buttons + NFC ring
      ctx.fillStyle = '#ff3b3b';
      ctx.fillRect(R.panel.x + 22, R.panel.y + 24, 116, 26);
      const btnGlow = ['#4ef2a1', '#54d8ff', '#ffd54f', '#ff7070'];
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 3; col++) {
          ctx.fillStyle = btnGlow[row]!;
          ctx.fillRect(R.panel.x + 20 + col * 42, R.panel.y + 72 + row * 34, 30, 20);
        }
      }
      ctx.strokeStyle = '#5cc8ff';
      ctx.lineWidth = 4;
      ctx.strokeRect(R.panel.x + 24, R.panel.y + 226, 112, 44);
    },
    [220, 235, 255],
  );

  const parts: BufferGeometry[] = [];
  // Plinth base
  const base = mapBoxUVs(new BoxGeometry(0.98, 0.1, 0.7), { all: R.chute });
  base.translate(0, 0.05, 0);
  parts.push(base);

  // Main rear cabinet body
  const cabinet = mapBoxUVs(new BoxGeometry(0.96, 1.62, 0.56), { all: R.body });
  cabinet.translate(0, 0.91, -0.05);
  parts.push(cabinet);

  // Top illuminated marquee header box
  const header = mapBoxUVs(new BoxGeometry(0.98, 0.2, 0.68), { all: R.body, front: R.header });
  header.translate(0, 1.82, 0.01);
  parts.push(header);

  // Recessed illuminated glass showcase backing plane (left two-thirds)
  const showcaseBack = mapBoxUVs(new BoxGeometry(0.62, 0.94, 0.04), { all: R.window, front: R.window });
  showcaseBack.translate(-0.13, 1.18, 0.23);
  parts.push(showcaseBack);

  // Aluminum showcase surround frame (left, right, top, bottom bars)
  const frameL = mapBoxUVs(new BoxGeometry(0.05, 0.98, 0.12), { all: R.body });
  frameL.translate(-0.46, 1.18, 0.28);
  const frameR = mapBoxUVs(new BoxGeometry(0.05, 0.98, 0.12), { all: R.body });
  frameR.translate(0.19, 1.18, 0.28);
  const frameT = mapBoxUVs(new BoxGeometry(0.7, 0.05, 0.12), { all: R.body });
  frameT.translate(-0.135, 1.66, 0.28);
  const frameB = mapBoxUVs(new BoxGeometry(0.7, 0.05, 0.12), { all: R.body });
  frameB.translate(-0.135, 0.7, 0.28);
  parts.push(frameL, frameR, frameT, frameB);

  // 3 interior shelves + 12 real 3D beverage cans behind the showcase window
  const canRects = [R.canA, R.canB, R.canC, R.canD] as const;
  const shelfHeights = [0.84, 1.12, 1.4];
  for (let s = 0; s < shelfHeights.length; s++) {
    const sy = shelfHeights[s]!;
    const shelf = mapBoxUVs(new BoxGeometry(0.6, 0.025, 0.1), { all: R.chute });
    shelf.translate(-0.13, sy, 0.27);
    parts.push(shelf);
    for (let c = 0; c < 4; c++) {
      const can = mapAllUVs(new CylinderGeometry(0.036, 0.036, 0.13, 8), canRects[(s + c) % 4]!);
      can.translate(-0.34 + c * 0.14, sy + 0.078, 0.275);
      parts.push(can);
    }
  }

  // Right-side glowing button & card-reader control column
  const panel = mapBoxUVs(new BoxGeometry(0.24, 0.98, 0.11), { all: R.body, front: R.panel });
  panel.translate(0.34, 1.18, 0.275);
  parts.push(panel);

  // Lower pickup chute box
  const chute = mapBoxUVs(new BoxGeometry(0.76, 0.28, 0.1), { all: R.chute, front: R.chute });
  chute.translate(-0.04, 0.36, 0.27);
  parts.push(chute);

  const material = new MeshStandardMaterial({
    color: 0xffffff,
    map,
    emissive: new Color(0xffffff),
    emissiveMap,
    emissiveIntensity: 0.25,
    roughness: 0.34,
    metalness: 0.22,
  });
  material.name = 'world_interactions/vending_fallback';

  return {
    geometry: merge(parts),
    material,
    textures: [map, emissiveMap],
    emissive: { day: 0.25, night: 1.85 },
  };
}

/* -------------------------------------------------------------------------- */
/*  2. Print / Copy Kiosk (scanner deck + ADF lid + angled touchscreen)       */
/* -------------------------------------------------------------------------- */

function buildPrinterAsset(): ProceduralAsset {
  const R = {
    body: { x: 0, y: 0, w: 224, h: 224 },
    trays: { x: 224, y: 0, w: 288, h: 224 },
    screen: { x: 0, y: 224, w: 256, h: 192 },
    scanner: { x: 256, y: 224, w: 256, h: 192 },
    header: { x: 0, y: 416, w: 512, h: 96 },
  } as const;

  const map = paintCanvasTexture(
    (ctx) => {
      // Clean warm office off-white shell
      ctx.fillStyle = '#dfe4ea';
      ctx.fillRect(R.body.x, R.body.y, R.body.w, R.body.h);
      ctx.strokeStyle = '#adb6c2';
      ctx.lineWidth = 4;
      ctx.strokeRect(R.body.x + 6, R.body.y + 6, R.body.w - 12, R.body.h - 12);
      // KU crimson accent stripe
      ctx.fillStyle = '#8b1e32';
      ctx.fillRect(R.body.x, R.body.y + 16, R.body.w, 16);

      // 3 horizontal paper drawers (A4 / A3 / B4)
      ctx.fillStyle = '#cfd6de';
      ctx.fillRect(R.trays.x, R.trays.y, R.trays.w, R.trays.h);
      const labels = ['TRAY 1 · A4', 'TRAY 2 · A4', 'TRAY 3 · A3'];
      for (let i = 0; i < 3; i++) {
        const ty = R.trays.y + 12 + i * 68;
        ctx.fillStyle = '#edf1f5';
        ctx.fillRect(R.trays.x + 14, ty, R.trays.w - 28, 56);
        ctx.strokeStyle = '#8d98a5';
        ctx.lineWidth = 2;
        ctx.strokeRect(R.trays.x + 14, ty, R.trays.w - 28, 56);
        // Dark grip handle recess
        ctx.fillStyle = '#333b44';
        ctx.fillRect(R.trays.x + 104, ty + 10, 80, 14);
        ctx.fillStyle = '#47525e';
        ctx.font = `700 14px ${FONT_STACK}`;
        ctx.textAlign = 'left';
        ctx.fillText(labels[i]!, R.trays.x + 26, ty + 44);
      }

      // Bright touchscreen UI
      ctx.fillStyle = '#1b2430';
      ctx.fillRect(R.screen.x, R.screen.y, R.screen.w, R.screen.h);
      ctx.fillStyle = '#f3f8ff';
      ctx.fillRect(R.screen.x + 12, R.screen.y + 12, R.screen.w - 24, R.screen.h - 24);
      // Top UI bar
      ctx.fillStyle = '#8b1e32';
      ctx.fillRect(R.screen.x + 12, R.screen.y + 12, R.screen.w - 24, 34);
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 17px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('KU 무인 출력 · 복사', R.screen.x + R.screen.w / 2, R.screen.y + 35);
      // 3 colored touch tiles
      const tiles: readonly [string, string][] = [
        ['#2979ff', 'PDF 출력'],
        ['#00a878', '복사'],
        ['#f08c28', '스캔'],
      ];
      for (let i = 0; i < 3; i++) {
        const tx = R.screen.x + 22 + i * 74;
        ctx.fillStyle = tiles[i]![0];
        ctx.fillRect(tx, R.screen.y + 60, 66, 72);
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 13px ${FONT_STACK}`;
        ctx.fillText(tiles[i]![1], tx + 33, R.screen.y + 101);
      }
      ctx.fillStyle = '#2d3748';
      ctx.font = `700 14px ${FONT_STACK}`;
      ctx.fillText('₩300 / 장 · 학생증 태그', R.screen.x + R.screen.w / 2, R.screen.y + 160);

      // Scanner bed & ADF feeder dark charcoal finish + green ready LED
      ctx.fillStyle = '#2c333c';
      ctx.fillRect(R.scanner.x, R.scanner.y, R.scanner.w, R.scanner.h);
      ctx.fillStyle = '#18222a';
      ctx.fillRect(R.scanner.x + 18, R.scanner.y + 18, R.scanner.w - 36, 108);
      ctx.strokeStyle = '#69b4ff';
      ctx.lineWidth = 3;
      ctx.strokeRect(R.scanner.x + 22, R.scanner.y + 22, R.scanner.w - 44, 100);
      ctx.fillStyle = '#48f08a';
      ctx.fillRect(R.scanner.x + 28, R.scanner.y + 148, 80, 14);
      ctx.fillStyle = '#cfd8e3';
      ctx.font = `700 14px ${FONT_STACK}`;
      ctx.textAlign = 'left';
      ctx.fillText('READY · SCAN', R.scanner.x + 118, R.scanner.y + 160);

      // Top KU PRINT illuminated sign banner
      ctx.fillStyle = '#d48628';
      ctx.fillRect(R.header.x, R.header.y, R.header.w, R.header.h);
      ctx.fillStyle = '#8b1e32';
      ctx.fillRect(R.header.x + 10, R.header.y + 10, 128, R.header.h - 20);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 34px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('KU', R.header.x + 74, R.header.y + 60);
      ctx.fillStyle = '#1b2026';
      ctx.font = `900 32px ${FONT_STACK}`;
      ctx.fillText('PRINT & COPY · 무인출력', R.header.x + 320, R.header.y + 59);
    },
    [220, 224, 230],
  );

  const emissiveMap = paintCanvasTexture(
    (ctx) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      // Touchscreen emits brightly
      ctx.fillStyle = '#d4ecff';
      ctx.fillRect(R.screen.x + 12, R.screen.y + 12, R.screen.w - 24, R.screen.h - 24);
      // Scanner ready green LED
      ctx.fillStyle = '#48f08a';
      ctx.fillRect(R.scanner.x + 28, R.scanner.y + 148, 80, 14);
      // Header sign warm amber backlight
      ctx.fillStyle = '#ffbe66';
      ctx.fillRect(R.header.x + 12, R.header.y + 12, R.header.w - 24, R.header.h - 24);
    },
    [210, 236, 255],
  );

  const parts: BufferGeometry[] = [];
  // Plinth caster base
  const base = mapBoxUVs(new BoxGeometry(0.84, 0.1, 0.64), { all: R.scanner });
  base.translate(0, 0.05, 0);
  parts.push(base);

  // Lower paper-tray cabinet
  const cabinet = mapBoxUVs(new BoxGeometry(0.82, 0.78, 0.6), { all: R.body, front: R.trays });
  cabinet.translate(0, 0.49, 0);
  parts.push(cabinet);

  // 3 protruding horizontal tray pull handles
  for (let i = 0; i < 3; i++) {
    const handle = mapBoxUVs(new BoxGeometry(0.26, 0.03, 0.04), { all: R.scanner });
    handle.translate(0, 0.24 + i * 0.24, 0.31);
    parts.push(handle);
  }

  // Mid recessed output catch alcove pillars + catch tray
  const leftPost = mapBoxUVs(new BoxGeometry(0.18, 0.22, 0.56), { all: R.body });
  leftPost.translate(-0.32, 0.99, -0.02);
  const backPost = mapBoxUVs(new BoxGeometry(0.82, 0.22, 0.2), { all: R.body });
  backPost.translate(0, 0.99, -0.2);
  const outTray = mapBoxUVs(new BoxGeometry(0.46, 0.03, 0.3), { all: R.scanner });
  outTray.rotateX(-0.14);
  outTray.translate(0.12, 0.92, 0.08);
  parts.push(leftPost, backPost, outTray);

  // Flatbed scanner deck + raised ADF scanner lid
  const scannerDeck = mapBoxUVs(new BoxGeometry(0.84, 0.1, 0.62), { all: R.scanner, front: R.scanner });
  scannerDeck.translate(0, 1.15, 0);
  const adfLid = mapBoxUVs(new BoxGeometry(0.76, 0.08, 0.52), { all: R.body, top: R.scanner });
  adfLid.translate(0, 1.24, -0.03);
  parts.push(scannerDeck, adfLid);

  // Angled touchscreen console + support arm
  const arm = mapBoxUVs(new BoxGeometry(0.12, 0.16, 0.08), { all: R.scanner });
  arm.translate(0.24, 1.24, 0.31);
  const touch = mapBoxUVs(new BoxGeometry(0.38, 0.26, 0.05), { all: R.scanner, front: R.screen });
  touch.rotateX(-0.52);
  touch.translate(0.24, 1.36, 0.35);
  parts.push(arm, touch);

  // Rear vertical KU PRINT kiosk signage header
  const poleL = mapBoxUVs(new BoxGeometry(0.05, 0.38, 0.05), { all: R.scanner });
  poleL.translate(-0.34, 1.44, -0.25);
  const poleR = mapBoxUVs(new BoxGeometry(0.05, 0.38, 0.05), { all: R.scanner });
  poleR.translate(0.34, 1.44, -0.25);
  const sign = mapBoxUVs(new BoxGeometry(0.82, 0.22, 0.07), { all: R.body, front: R.header, back: R.header });
  sign.translate(0, 1.66, -0.24);
  parts.push(poleL, poleR, sign);

  const material = new MeshStandardMaterial({
    color: 0xffffff,
    map,
    emissive: new Color(0xffffff),
    emissiveMap,
    emissiveIntensity: 0.2,
    roughness: 0.42,
    metalness: 0.16,
  });
  material.name = 'world_interactions/printer_fallback';

  return {
    geometry: merge(parts),
    material,
    textures: [map, emissiveMap],
    emissive: { day: 0.2, night: 1.55 },
  };
}

/* -------------------------------------------------------------------------- */
/*  3. Campus ATM Kiosk (privacy hood + banking display + metallic keypad)    */
/* -------------------------------------------------------------------------- */

function buildAtmAsset(): ProceduralAsset {
  const R = {
    body: { x: 0, y: 0, w: 192, h: 192 },
    header: { x: 192, y: 0, w: 320, h: 96 },
    screen: { x: 0, y: 192, w: 256, h: 192 },
    keypad: { x: 256, y: 96, w: 256, h: 192 },
    lower: { x: 256, y: 288, w: 256, h: 224 },
    hoodLight: { x: 0, y: 384, w: 256, h: 128 },
  } as const;

  const map = paintCanvasTexture(
    (ctx) => {
      // Emerald-teal & satin silver ATM shell
      const bg = ctx.createLinearGradient(0, 0, 192, 192);
      bg.addColorStop(0, '#1d6b54');
      bg.addColorStop(1, '#12493a');
      ctx.fillStyle = bg;
      ctx.fillRect(R.body.x, R.body.y, R.body.w, R.body.h);
      ctx.strokeStyle = '#c8d4db';
      ctx.lineWidth = 6;
      ctx.strokeRect(R.body.x + 6, R.body.y + 6, R.body.w - 12, R.body.h - 12);

      // Top ATM 24H illuminated bank fascia
      ctx.fillStyle = '#0f5c47';
      ctx.fillRect(R.header.x, R.header.y, R.header.w, R.header.h);
      ctx.fillStyle = '#89f5c8';
      ctx.fillRect(R.header.x + 12, R.header.y + 12, R.header.w - 24, 6);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 34px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('KU BANK · ATM', R.header.x + R.header.w / 2, R.header.y + 58);
      ctx.fillStyle = '#b4ffe0';
      ctx.font = `700 15px ${FONT_STACK}`;
      ctx.fillText('24H 현금자동입출금기', R.header.x + R.header.w / 2, R.header.y + 80);

      // Banking screen UI
      ctx.fillStyle = '#151b22';
      ctx.fillRect(R.screen.x, R.screen.y, R.screen.w, R.screen.h);
      ctx.fillStyle = '#e7fbf4';
      ctx.fillRect(R.screen.x + 12, R.screen.y + 12, R.screen.w - 24, R.screen.h - 24);
      ctx.fillStyle = '#166e56';
      ctx.fillRect(R.screen.x + 12, R.screen.y + 12, R.screen.w - 24, 34);
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 16px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('고려대 캠퍼스 ATM', R.screen.x + R.screen.w / 2, R.screen.y + 34);
      const btns = ['현금 출금', '잔액 조회', '계좌 이체', '학생증 금융'];
      for (let i = 0; i < 4; i++) {
        const bx = R.screen.x + 22 + (i % 2) * 110;
        const by = R.screen.y + 60 + Math.floor(i / 2) * 52;
        ctx.fillStyle = i === 0 ? '#188869' : '#2f728f';
        ctx.fillRect(bx, by, 102, 40);
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 14px ${FONT_STACK}`;
        ctx.fillText(btns[i]!, bx + 51, by + 25);
      }

      // Metallic PIN keypad + card slot bezel
      ctx.fillStyle = '#bcc6cf';
      ctx.fillRect(R.keypad.x, R.keypad.y, R.keypad.w, R.keypad.h);
      ctx.fillStyle = '#252d36';
      ctx.fillRect(R.keypad.x + 16, R.keypad.y + 20, 148, 148);
      const keys = ['1', '2', '3', 'X', '4', '5', '6', '<', '7', '8', '9', 'O', '*', '0', '#', ''];
      for (let i = 0; i < 16; i++) {
        const col = i % 4;
        const row = Math.floor(i / 4);
        const kx = R.keypad.x + 24 + col * 34;
        const ky = R.keypad.y + 28 + row * 34;
        ctx.fillStyle =
          col === 3
            ? row === 0
              ? '#d94848'
              : row === 1
                ? '#e3b32b'
                : row === 2
                  ? '#28a96c'
                  : '#54606d'
            : '#dde4ea';
        ctx.fillRect(kx, ky, 28, 28);
        ctx.fillStyle = col === 3 ? '#ffffff' : '#1b222a';
        ctx.font = `800 15px monospace`;
        ctx.textAlign = 'center';
        ctx.fillText(keys[i]!, kx + 14, ky + 19);
      }
      // Card insertion slot with glowing green arrow
      ctx.fillStyle = '#182028';
      ctx.fillRect(R.keypad.x + 178, R.keypad.y + 36, 62, 114);
      ctx.fillStyle = '#3ef59e';
      ctx.fillRect(R.keypad.x + 188, R.keypad.y + 52, 42, 12);
      ctx.fillStyle = '#090d12';
      ctx.fillRect(R.keypad.x + 186, R.keypad.y + 82, 46, 10);
      ctx.fillStyle = '#d7e3ec';
      ctx.font = `700 12px ${FONT_STACK}`;
      ctx.fillText('CARD', R.keypad.x + 209, R.keypad.y + 124);

      // Lower armored safe + cash dispenser shutter
      ctx.fillStyle = '#cfd7de';
      ctx.fillRect(R.lower.x, R.lower.y, R.lower.w, R.lower.h);
      ctx.fillStyle = '#202930';
      ctx.fillRect(R.lower.x + 36, R.lower.y + 28, 184, 52);
      ctx.strokeStyle = '#566470';
      ctx.lineWidth = 4;
      ctx.strokeRect(R.lower.x + 36, R.lower.y + 28, 184, 52);
      ctx.fillStyle = '#9aa8b4';
      ctx.font = `700 15px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('CASH · 현금출구', R.lower.x + 128, R.lower.y + 59);
      ctx.fillStyle = '#145845';
      ctx.fillRect(R.lower.x + 16, R.lower.y + 120, R.lower.w - 32, 82);

      // Privacy hood underside LED light bar
      ctx.fillStyle = '#1a3830';
      ctx.fillRect(R.hoodLight.x, R.hoodLight.y, R.hoodLight.w, R.hoodLight.h);
      ctx.fillStyle = '#e8fff7';
      ctx.fillRect(R.hoodLight.x + 24, R.hoodLight.y + 44, R.hoodLight.w - 48, 36);
    },
    [28, 108, 86],
  );

  const emissiveMap = paintCanvasTexture(
    (ctx) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      // Illuminated ATM fascia header
      ctx.fillStyle = '#5af0b4';
      ctx.fillRect(R.header.x + 10, R.header.y + 10, R.header.w - 20, R.header.h - 20);
      // Glowing ATM banking screen
      ctx.fillStyle = '#c8ffee';
      ctx.fillRect(R.screen.x + 12, R.screen.y + 12, R.screen.w - 24, R.screen.h - 24);
      // Backlit PIN keypad & green card slot indicator
      ctx.fillStyle = '#8ef5c8';
      ctx.fillRect(R.keypad.x + 24, R.keypad.y + 28, 130, 130);
      ctx.fillStyle = '#3ef59e';
      ctx.fillRect(R.keypad.x + 188, R.keypad.y + 52, 42, 12);
      // Hood underside downlight bar
      ctx.fillStyle = '#d4fff0';
      ctx.fillRect(R.hoodLight.x + 24, R.hoodLight.y + 44, R.hoodLight.w - 48, 36);
    },
    [160, 255, 220],
  );

  const parts: BufferGeometry[] = [];
  // Anchored base plinth
  const base = mapBoxUVs(new BoxGeometry(0.88, 0.12, 0.72), { all: R.body });
  base.translate(0, 0.06, 0);
  parts.push(base);

  // Lower armored safe body
  const safe = mapBoxUVs(new BoxGeometry(0.84, 0.84, 0.62), { all: R.body, front: R.lower });
  safe.translate(0, 0.54, -0.02);
  parts.push(safe);

  // Upper recessed bay rear cabinet
  const upperBack = mapBoxUVs(new BoxGeometry(0.84, 0.74, 0.4), { all: R.body });
  upperBack.translate(0, 1.33, -0.13);
  parts.push(upperBack);

  // Recessed tilted ATM screen
  const screen = mapBoxUVs(new BoxGeometry(0.56, 0.4, 0.06), { all: R.body, front: R.screen });
  screen.rotateX(-0.24);
  screen.translate(0, 1.38, 0.1);
  parts.push(screen);

  // Angled metallic PIN keypad shelf + raised keypad cluster
  const shelf = mapBoxUVs(new BoxGeometry(0.76, 0.09, 0.28), { all: R.lower, top: R.keypad, front: R.keypad });
  shelf.rotateX(0.28);
  shelf.translate(0, 1.0, 0.2);
  parts.push(shelf);

  // Privacy hood: left wing, right wing, overhanging canopy roof (underside lit!)
  const wingL = mapBoxUVs(new BoxGeometry(0.07, 0.8, 0.58), { all: R.body });
  wingL.translate(-0.415, 1.36, 0.09);
  const wingR = mapBoxUVs(new BoxGeometry(0.07, 0.8, 0.58), { all: R.body });
  wingR.translate(0.415, 1.36, 0.09);
  const canopy = mapBoxUVs(new BoxGeometry(0.9, 0.12, 0.76), { all: R.body, bottom: R.hoodLight });
  canopy.translate(0, 1.72, 0.06);
  parts.push(wingL, wingR, canopy);

  // Top illuminated bank fascia
  const fascia = mapBoxUVs(new BoxGeometry(0.88, 0.22, 0.68), { all: R.body, front: R.header, back: R.header });
  fascia.translate(0, 1.88, 0.02);
  parts.push(fascia);

  const material = new MeshStandardMaterial({
    color: 0xffffff,
    map,
    emissive: new Color(0xffffff),
    emissiveMap,
    emissiveIntensity: 0.25,
    roughness: 0.36,
    metalness: 0.28,
  });
  material.name = 'world_interactions/atm_fallback';

  return {
    geometry: merge(parts),
    material,
    textures: [map, emissiveMap],
    emissive: { day: 0.25, night: 1.75 },
  };
}

/* -------------------------------------------------------------------------- */
/*  4. Library Seat Reservation Kiosk (sleek pedestal + angled seat-map LCD)  */
/* -------------------------------------------------------------------------- */

function buildLibraryKioskAsset(): ProceduralAsset {
  const R = {
    body: { x: 0, y: 0, w: 192, h: 256 },
    screen: { x: 192, y: 0, w: 320, h: 256 },
    header: { x: 0, y: 256, w: 320, h: 128 },
    scanner: { x: 320, y: 256, w: 192, h: 128 },
    base: { x: 0, y: 384, w: 512, h: 128 },
  } as const;

  const map = paintCanvasTexture(
    (ctx) => {
      // Deep KU navy-slate pedestal with vertical crimson accent stripe
      ctx.fillStyle = '#203c62';
      ctx.fillRect(R.body.x, R.body.y, R.body.w, R.body.h);
      ctx.fillStyle = '#c8d2de';
      ctx.fillRect(R.body.x + 12, R.body.y, 16, R.body.h);
      ctx.fillStyle = '#991f35';
      ctx.fillRect(R.body.x + 32, R.body.y, 12, R.body.h);

      // Angled Library Seat-Map Touchscreen UI
      ctx.fillStyle = '#111824';
      ctx.fillRect(R.screen.x, R.screen.y, R.screen.w, R.screen.h);
      ctx.fillStyle = '#16253c';
      ctx.fillRect(R.screen.x + 12, R.screen.y + 12, R.screen.w - 24, R.screen.h - 24);
      ctx.fillStyle = '#2b5ca3';
      ctx.fillRect(R.screen.x + 12, R.screen.y + 12, R.screen.w - 24, 40);
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 18px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('KU 도서관 열람실 좌석배정', R.screen.x + R.screen.w / 2, R.screen.y + 39);
      // Interactive seat occupancy grid (green = free, crimson = taken)
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 8; col++) {
          const sx = R.screen.x + 28 + col * 33;
          const sy = R.screen.y + 66 + row * 28;
          const taken = ((row * 7 + col * 3) % 5) < 2;
          ctx.fillStyle = taken ? '#c93a4d' : '#3ee08f';
          ctx.fillRect(sx, sy, 25, 20);
        }
      }
      ctx.fillStyle = '#b9dcff';
      ctx.font = `700 14px ${FONT_STACK}`;
      ctx.fillText('잔여 좌석 24석 · 학생증 스캔', R.screen.x + R.screen.w / 2, R.screen.y + 228);

      // Top illuminated fin signage
      ctx.fillStyle = '#245291';
      ctx.fillRect(R.header.x, R.header.y, R.header.w, R.header.h);
      ctx.strokeStyle = '#7ec0ff';
      ctx.lineWidth = 4;
      ctx.strokeRect(R.header.x + 8, R.header.y + 8, R.header.w - 16, R.header.h - 16);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 32px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('LIBRARY KIOSK', R.header.x + R.header.w / 2, R.header.y + 62);
      ctx.fillStyle = '#a8d8ff';
      ctx.font = `700 18px ${FONT_STACK}`;
      ctx.fillText('열람실 좌석발권기', R.header.x + R.header.w / 2, R.header.y + 96);

      // Student ID / Barcode scanner pad
      ctx.fillStyle = '#19202b';
      ctx.fillRect(R.scanner.x, R.scanner.y, R.scanner.w, R.scanner.h);
      ctx.fillStyle = '#38c7ff';
      ctx.fillRect(R.scanner.x + 24, R.scanner.y + 52, R.scanner.w - 48, 12);
      ctx.fillStyle = '#c8e6ff';
      ctx.font = `700 16px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('ID SCAN', R.scanner.x + R.scanner.w / 2, R.scanner.y + 96);

      // Brushed metallic base plate
      ctx.fillStyle = '#6f7b87';
      ctx.fillRect(R.base.x, R.base.y, R.base.w, R.base.h);
      ctx.strokeStyle = '#9aa6b2';
      ctx.lineWidth = 6;
      ctx.strokeRect(R.base.x + 8, R.base.y + 8, R.base.w - 16, R.base.h - 16);
    },
    [42, 82, 138],
  );

  const emissiveMap = paintCanvasTexture(
    (ctx) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      // Glowing angled seat-map touchscreen
      ctx.fillStyle = '#a8d8ff';
      ctx.fillRect(R.screen.x + 12, R.screen.y + 12, R.screen.w - 24, R.screen.h - 24);
      // Glowing top status fin
      ctx.fillStyle = '#66b5ff';
      ctx.fillRect(R.header.x + 10, R.header.y + 10, R.header.w - 20, R.header.h - 20);
      // Cyan scanner laser slit
      ctx.fillStyle = '#38e4ff';
      ctx.fillRect(R.scanner.x + 24, R.scanner.y + 52, R.scanner.w - 48, 12);
    },
    [140, 210, 255],
  );

  const parts: BufferGeometry[] = [];
  // Weighted brushed steel base plate
  const base = mapBoxUVs(new BoxGeometry(0.64, 0.08, 0.54), { all: R.base });
  base.translate(0, 0.04, 0);
  parts.push(base);

  // Sleek vertical totem column + rear support rib
  const column = mapBoxUVs(new BoxGeometry(0.42, 1.06, 0.2), { all: R.body });
  column.translate(0, 0.61, -0.05);
  const sideTrimL = mapBoxUVs(new BoxGeometry(0.04, 1.06, 0.24), { all: R.base });
  sideTrimL.translate(-0.22, 0.61, -0.04);
  const sideTrimR = mapBoxUVs(new BoxGeometry(0.04, 1.06, 0.24), { all: R.base });
  sideTrimR.translate(0.22, 0.61, -0.04);
  parts.push(column, sideTrimL, sideTrimR);

  // Ergonomic 36-degree angled touchscreen lectern head
  const lectern = mapBoxUVs(new BoxGeometry(0.62, 0.46, 0.1), {
    all: R.body,
    front: R.screen,
    top: R.base,
  });
  lectern.rotateX(-0.62);
  lectern.translate(0, 1.26, 0.08);
  parts.push(lectern);

  // Student ID barcode/NFC scanner pod under screen
  const scanPod = mapBoxUVs(new BoxGeometry(0.24, 0.09, 0.14), { all: R.scanner, front: R.scanner, top: R.scanner });
  scanPod.translate(0, 0.98, 0.12);
  parts.push(scanPod);

  // Top illuminated header fin
  const fin = mapBoxUVs(new BoxGeometry(0.54, 0.16, 0.05), { all: R.body, front: R.header, back: R.header });
  fin.translate(0, 1.58, -0.07);
  parts.push(fin);

  const material = new MeshStandardMaterial({
    color: 0xffffff,
    map,
    emissive: new Color(0xffffff),
    emissiveMap,
    emissiveIntensity: 0.25,
    roughness: 0.34,
    metalness: 0.3,
  });
  material.name = 'world_interactions/library_kiosk_fallback';

  return {
    geometry: merge(parts),
    material,
    textures: [map, emissiveMap],
    emissive: { day: 0.25, night: 1.7 },
  };
}

/* -------------------------------------------------------------------------- */
/*  5. Campus Bench (warm wood slats + speckled granite stone legs + iron)    */
/* -------------------------------------------------------------------------- */

function buildBenchAsset(): ProceduralAsset {
  const R = {
    wood: { x: 0, y: 0, w: 512, h: 256 },
    granite: { x: 0, y: 256, w: 320, h: 256 },
    iron: { x: 320, y: 256, w: 192, h: 256 },
  } as const;

  const map = paintCanvasTexture(
    (ctx) => {
      // Rich cedar / teak wood plank grain
      const wg = ctx.createLinearGradient(0, 0, 0, 256);
      wg.addColorStop(0, '#a06c3f');
      wg.addColorStop(0.5, '#8c5a32');
      wg.addColorStop(1, '#754825');
      ctx.fillStyle = wg;
      ctx.fillRect(R.wood.x, R.wood.y, R.wood.w, R.wood.h);
      // Longitudinal wood grain streaks
      for (let y = 4; y < 256; y += 7) {
        ctx.fillStyle = y % 14 === 0 ? 'rgba(62, 34, 14, 0.22)' : 'rgba(210, 158, 102, 0.16)';
        ctx.fillRect(0, y, 512, 2 + (y % 3));
      }
      // Recessed carriage bolt heads near ends
      ctx.fillStyle = '#33373d';
      for (const bx of [54, 458]) {
        for (const by of [64, 192]) {
          ctx.beginPath();
          ctx.arc(bx, by, 7, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Korean Anam speckled granite stone pedestals
      drawSpeckledStone(ctx, R.granite, '#b6b3ac', 'rgba(62,62,64,0.45)', 'rgba(236,234,228,0.55)', 17);
      ctx.strokeStyle = 'rgba(72, 70, 68, 0.35)';
      ctx.lineWidth = 4;
      ctx.strokeRect(R.granite.x + 6, R.granite.y + 6, R.granite.w - 12, R.granite.h - 12);

      // Matte wrought-iron backrest brackets
      ctx.fillStyle = '#2a2e33';
      ctx.fillRect(R.iron.x, R.iron.y, R.iron.w, R.iron.h);
      ctx.strokeStyle = '#484f57';
      ctx.lineWidth = 3;
      ctx.strokeRect(R.iron.x + 6, R.iron.y + 6, R.iron.w - 12, R.iron.h - 12);
    },
    [150, 110, 74],
  );

  const parts: BufferGeometry[] = [];
  // Two sculpted heavy granite legs + stepped footings
  for (const sx of [-0.58, 0.58]) {
    const foot = mapBoxUVs(new BoxGeometry(0.18, 0.08, 0.56), { all: R.granite });
    foot.translate(sx, 0.04, 0);
    const leg = mapBoxUVs(new BoxGeometry(0.13, 0.36, 0.48), { all: R.granite });
    leg.translate(sx, 0.26, 0);
    // Wrought-iron upright backrest bracket + side armrest bar
    const post = mapBoxUVs(new BoxGeometry(0.04, 0.44, 0.05), { all: R.iron });
    post.rotateX(-0.18);
    post.translate(sx, 0.62, -0.22);
    const arm = mapBoxUVs(new BoxGeometry(0.045, 0.04, 0.44), { all: R.iron });
    arm.translate(sx, 0.6, -0.02);
    parts.push(foot, leg, post, arm);
  }

  // 4 distinct spaced wooden seat slats
  for (let i = 0; i < 4; i++) {
    const slat = mapBoxUVs(new BoxGeometry(1.56, 0.045, 0.1), { all: R.wood });
    slat.translate(0, 0.455, -0.17 + i * 0.115);
    parts.push(slat);
  }

  // 3 distinct angled wooden backrest slats
  for (let i = 0; i < 3; i++) {
    const backSlat = mapBoxUVs(new BoxGeometry(1.56, 0.09, 0.04), { all: R.wood });
    backSlat.rotateX(-0.18);
    backSlat.translate(0, 0.59 + i * 0.11, -0.2 - i * 0.02);
    parts.push(backSlat);
  }

  const material = new MeshStandardMaterial({
    color: 0xffffff,
    map,
    emissive: new Color(0x000000),
    emissiveIntensity: 0,
    roughness: 0.78,
    metalness: 0.08,
  });
  material.name = 'world_interactions/bench_fallback';

  return {
    geometry: merge(parts),
    material,
    textures: [map],
    emissive: { day: 0, night: 0 },
  };
}

/* -------------------------------------------------------------------------- */
/*  6. Monument Plaque (stepped granite pedestal + engraved bronze plaque)    */
/* -------------------------------------------------------------------------- */

function buildMonumentPlaqueAsset(): ProceduralAsset {
  const R = {
    granite: { x: 0, y: 0, w: 256, h: 256 },
    darkStone: { x: 256, y: 0, w: 256, h: 256 },
    bronze: { x: 0, y: 256, w: 384, h: 256 },
    rivet: { x: 384, y: 256, w: 128, h: 256 },
  } as const;

  const map = paintCanvasTexture(
    (ctx) => {
      // Light warm Korean granite for stepped plinth & column
      drawSpeckledStone(ctx, R.granite, '#c5c0b6', 'rgba(68,66,62,0.42)', 'rgba(246,244,238,0.52)', 31);
      ctx.strokeStyle = 'rgba(72,68,62,0.28)';
      ctx.lineWidth = 4;
      ctx.strokeRect(R.granite.x + 8, R.granite.y + 8, R.granite.w - 16, R.granite.h - 16);

      // Polished dark charcoal granite lectern cap
      drawSpeckledStone(ctx, R.darkStone, '#4a4d50', 'rgba(20,22,25,0.5)', 'rgba(130,134,138,0.35)', 73);

      // Patinated antique bronze plaque with double gold border & KU crimson crest
      const bg = ctx.createLinearGradient(R.bronze.x, R.bronze.y, R.bronze.x + R.bronze.w, R.bronze.y + R.bronze.h);
      bg.addColorStop(0, '#5a4129');
      bg.addColorStop(0.5, '#46321f');
      bg.addColorStop(1, '#362517');
      ctx.fillStyle = bg;
      ctx.fillRect(R.bronze.x, R.bronze.y, R.bronze.w, R.bronze.h);
      // Double engraved brass border
      ctx.strokeStyle = '#d7b364';
      ctx.lineWidth = 6;
      ctx.strokeRect(R.bronze.x + 12, R.bronze.y + 12, R.bronze.w - 24, R.bronze.h - 24);
      ctx.strokeStyle = '#a8833e';
      ctx.lineWidth = 2;
      ctx.strokeRect(R.bronze.x + 22, R.bronze.y + 22, R.bronze.w - 44, R.bronze.h - 44);
      // KU Crimson shield crest at top center
      ctx.fillStyle = '#8b1a2d';
      ctx.beginPath();
      ctx.arc(R.bronze.x + R.bronze.w / 2, R.bronze.y + 56, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e5c578';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#f8e2a6';
      ctx.font = `900 18px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('KU', R.bronze.x + R.bronze.w / 2, R.bronze.y + 62);
      // Engraved Korean monument inscription lines
      ctx.fillStyle = '#f2d48c';
      ctx.font = `800 22px ${FONT_STACK}`;
      ctx.fillText('고려대학교 기념 안내판', R.bronze.x + R.bronze.w / 2, R.bronze.y + 106);
      ctx.fillStyle = '#d8bc7a';
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(R.bronze.x + 54, R.bronze.y + 128 + i * 22, R.bronze.w - 108 - (i === 3 ? 64 : 0), 6);
      }

      // Polished brass rivets & trim
      ctx.fillStyle = '#cfa858';
      ctx.fillRect(R.rivet.x, R.rivet.y, R.rivet.w, R.rivet.h);
    },
    [156, 134, 102],
  );

  const emissiveMap = paintCanvasTexture(
    (ctx) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      // Subtle warm-gold engraved plaque highlight for night readability
      ctx.strokeStyle = '#e6c273';
      ctx.lineWidth = 5;
      ctx.strokeRect(R.bronze.x + 12, R.bronze.y + 12, R.bronze.w - 24, R.bronze.h - 24);
      ctx.fillStyle = '#f2d48c';
      ctx.font = `800 22px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('고려대학교 기념 안내판', R.bronze.x + R.bronze.w / 2, R.bronze.y + 106);
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(R.bronze.x + 54, R.bronze.y + 128 + i * 22, R.bronze.w - 108 - (i === 3 ? 64 : 0), 5);
      }
    },
    [220, 185, 110],
  );

  const parts: BufferGeometry[] = [];
  // Two-tier stepped granite plinth
  const step1 = mapBoxUVs(new BoxGeometry(0.64, 0.1, 0.48), { all: R.granite });
  step1.translate(0, 0.05, 0);
  const step2 = mapBoxUVs(new BoxGeometry(0.52, 0.1, 0.38), { all: R.granite });
  step2.translate(0, 0.15, 0);
  // Carved granite column pedestal
  const column = mapBoxUVs(new BoxGeometry(0.42, 0.78, 0.3), { all: R.granite });
  column.translate(0, 0.59, 0);
  // Angled dark granite lectern cap
  const cap = mapBoxUVs(new BoxGeometry(0.58, 0.09, 0.42), { all: R.darkStone });
  cap.rotateX(0.46);
  cap.translate(0, 1.0, 0.02);
  // Raised antique bronze commemorative plaque plate atop the cap
  const plate = mapBoxUVs(new BoxGeometry(0.5, 0.03, 0.34), { all: R.rivet, top: R.bronze });
  plate.rotateX(0.46);
  plate.translate(0, 1.055, 0.045);
  parts.push(step1, step2, column, cap, plate);

  // 4 decorative brass corner rivets on the bronze plate
  for (const [rx, rz] of [
    [-0.21, -0.13],
    [0.21, -0.13],
    [-0.21, 0.13],
    [0.21, 0.13],
  ] as const) {
    const rivet = mapBoxUVs(new BoxGeometry(0.022, 0.02, 0.022), { all: R.rivet });
    rivet.translate(rx, 0.018, rz);
    rivet.rotateX(0.46);
    rivet.translate(0, 1.055, 0.045);
    parts.push(rivet);
  }

  const material = new MeshStandardMaterial({
    color: 0xffffff,
    map,
    emissive: new Color(0xffffff),
    emissiveMap,
    emissiveIntensity: 0,
    roughness: 0.56,
    metalness: 0.32,
  });
  material.name = 'world_interactions/monument_plaque_fallback';

  return {
    geometry: merge(parts),
    material,
    textures: [map, emissiveMap],
    emissive: { day: 0, night: 0.32 },
  };
}

/* -------------------------------------------------------------------------- */
/*  7. Photo Booth (ready for any !hasProp spot + props.ku_photo_booth GLB)   */
/* -------------------------------------------------------------------------- */

function buildPhotoBoothAsset(): ProceduralAsset {
  const R = {
    body: { x: 0, y: 0, w: 224, h: 256 },
    header: { x: 224, y: 0, w: 288, h: 128 },
    curtain: { x: 224, y: 128, w: 288, h: 192 },
    samples: { x: 0, y: 256, w: 224, h: 256 },
    screen: { x: 224, y: 320, w: 288, h: 192 },
  } as const;

  const map = paintCanvasTexture(
    (ctx) => {
      ctx.fillStyle = '#f2e8dc';
      ctx.fillRect(R.body.x, R.body.y, R.body.w, R.body.h);
      ctx.fillStyle = '#9b1d34';
      ctx.fillRect(R.body.x, R.body.y, R.body.w, 24);

      // Glowing neon marquee header
      ctx.fillStyle = '#8b1a2d';
      ctx.fillRect(R.header.x, R.header.y, R.header.w, R.header.h);
      ctx.strokeStyle = '#ff9cb5';
      ctx.lineWidth = 6;
      ctx.strokeRect(R.header.x + 10, R.header.y + 10, R.header.w - 20, R.header.h - 20);
      ctx.fillStyle = '#fff5f7';
      ctx.font = `900 34px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('안암네컷 PHOTO', R.header.x + R.header.w / 2, R.header.y + 76);

      // Pleated curtain fabric
      ctx.fillStyle = '#332433';
      ctx.fillRect(R.curtain.x, R.curtain.y, R.curtain.w, R.curtain.h);
      for (let x = R.curtain.x; x < R.curtain.x + R.curtain.w; x += 24) {
        ctx.fillStyle = 'rgba(255,220,235,0.14)';
        ctx.fillRect(x, R.curtain.y, 8, R.curtain.h);
      }

      // Exterior 4-cut photo strips
      ctx.fillStyle = '#252028';
      ctx.fillRect(R.samples.x, R.samples.y, R.samples.w, R.samples.h);
      for (let s = 0; s < 3; s++) {
        const sx = R.samples.x + 18 + s * 66;
        ctx.fillStyle = '#fff5f8';
        ctx.fillRect(sx, R.samples.y + 20, 52, 212);
        for (let k = 0; k < 4; k++) {
          ctx.fillStyle = k % 2 === 0 ? '#d85b74' : '#5b8ed8';
          ctx.fillRect(sx + 6, R.samples.y + 28 + k * 48, 40, 40);
        }
      }

      // Side preview monitor
      ctx.fillStyle = '#1b1e28';
      ctx.fillRect(R.screen.x, R.screen.y, R.screen.w, R.screen.h);
      ctx.fillStyle = '#ffeef4';
      ctx.fillRect(R.screen.x + 16, R.screen.y + 16, R.screen.w - 32, R.screen.h - 32);
      ctx.fillStyle = '#9b1d34';
      ctx.font = `800 24px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('4-CUT · ₩2,000', R.screen.x + R.screen.w / 2, R.screen.y + 104);
    },
    [220, 180, 190],
  );

  const emissiveMap = paintCanvasTexture(
    (ctx) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      ctx.fillStyle = '#ff80a0';
      ctx.fillRect(R.header.x + 10, R.header.y + 10, R.header.w - 20, R.header.h - 20);
      ctx.fillStyle = '#ffe2ee';
      ctx.fillRect(R.screen.x + 16, R.screen.y + 16, R.screen.w - 32, R.screen.h - 32);
    },
    [255, 190, 210],
  );

  const parts: BufferGeometry[] = [];
  const shell = mapBoxUVs(new BoxGeometry(1.28, 1.88, 0.92), {
    all: R.body,
    front: R.curtain,
    sides: R.samples,
  });
  shell.translate(0, 0.94, 0);
  const marquee = mapBoxUVs(new BoxGeometry(1.32, 0.26, 0.96), {
    all: R.body,
    front: R.header,
    sides: R.header,
  });
  marquee.translate(0, 2.0, 0);
  const preview = mapBoxUVs(new BoxGeometry(0.42, 0.34, 0.08), { all: R.body, front: R.screen });
  preview.translate(0.4, 1.32, 0.48);
  parts.push(shell, marquee, preview);

  const material = new MeshStandardMaterial({
    color: 0xffffff,
    map,
    emissive: new Color(0xffffff),
    emissiveMap,
    emissiveIntensity: 0.3,
    roughness: 0.4,
    metalness: 0.12,
  });
  material.name = 'world_interactions/photo_booth_fallback';

  return {
    geometry: merge(parts),
    material,
    textures: [map, emissiveMap],
    emissive: { day: 0.3, night: 1.9 },
  };
}

/* -------------------------------------------------------------------------- */
/*  8. Street Snack Stall (crimson/cream awning + steel cart + warm showcase) */
/* -------------------------------------------------------------------------- */

function buildSnackStallAsset(): ProceduralAsset {
  const R = {
    awning: { x: 0, y: 0, w: 320, h: 160 },
    steel: { x: 320, y: 0, w: 192, h: 160 },
    showcase: { x: 0, y: 160, w: 256, h: 192 },
    sign: { x: 256, y: 160, w: 256, h: 192 },
    griddle: { x: 0, y: 352, w: 256, h: 160 },
    wheel: { x: 256, y: 352, w: 256, h: 160 },
  } as const;

  const map = paintCanvasTexture(
    (ctx) => {
      // KU Crimson & warm cream striped canvas awning
      const stripeW = 32;
      for (let sx = 0; sx < R.awning.w; sx += stripeW) {
        const isCrimson = Math.floor(sx / stripeW) % 2 === 0;
        ctx.fillStyle = isCrimson ? '#9b1d34' : '#f8efe0';
        ctx.fillRect(R.awning.x + sx, R.awning.y, stripeW, R.awning.h);
      }
      // Subtle fabric weave shading & gold lower valance accent
      const awShade = ctx.createLinearGradient(0, R.awning.y, 0, R.awning.y + R.awning.h);
      awShade.addColorStop(0, 'rgba(255,255,255,0.12)');
      awShade.addColorStop(0.78, 'rgba(0,0,0,0.08)');
      awShade.addColorStop(1, 'rgba(30,10,14,0.28)');
      ctx.fillStyle = awShade;
      ctx.fillRect(R.awning.x, R.awning.y, R.awning.w, R.awning.h);
      ctx.fillStyle = '#e8b95c';
      ctx.fillRect(R.awning.x, R.awning.y + R.awning.h - 14, R.awning.w, 6);

      // Brushed stainless steel cart body
      const st = ctx.createLinearGradient(R.steel.x, R.steel.y, R.steel.x + R.steel.w, R.steel.y + R.steel.h);
      st.addColorStop(0, '#d2dae2');
      st.addColorStop(0.5, '#b8c3ce');
      st.addColorStop(1, '#9ca8b5');
      ctx.fillStyle = st;
      ctx.fillRect(R.steel.x, R.steel.y, R.steel.w, R.steel.h);
      for (let y = 6; y < R.steel.h; y += 6) {
        ctx.fillStyle = y % 12 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(50,60,70,0.08)';
        ctx.fillRect(R.steel.x, R.steel.y + y, R.steel.w, 2);
      }
      ctx.strokeStyle = '#6c7782';
      ctx.lineWidth = 4;
      ctx.strokeRect(R.steel.x + 6, R.steel.y + 6, R.steel.w - 12, R.steel.h - 12);

      // Warm illuminated glass bungeoppang & hotteok showcase
      const sg = ctx.createLinearGradient(R.showcase.x, R.showcase.y, R.showcase.x, R.showcase.y + R.showcase.h);
      sg.addColorStop(0, '#ffe3a3');
      sg.addColorStop(0.55, '#f2b152');
      sg.addColorStop(1, '#c97c24');
      ctx.fillStyle = sg;
      ctx.fillRect(R.showcase.x, R.showcase.y, R.showcase.w, R.showcase.h);
      // Interior stainless shelf + golden bungeoppang rows
      for (const shelfY of [R.showcase.y + 84, R.showcase.y + 148]) {
        ctx.fillStyle = '#8d98a3';
        ctx.fillRect(R.showcase.x + 12, shelfY, R.showcase.w - 24, 8);
        for (let b = 0; b < 5; b++) {
          const bx = R.showcase.x + 36 + b * 44;
          ctx.fillStyle = '#c8731d';
          ctx.beginPath();
          ctx.ellipse(bx, shelfY - 12, 16, 9, -0.1, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#eab154';
          ctx.beginPath();
          ctx.ellipse(bx - 2, shelfY - 14, 11, 5, -0.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Diagonal glass specular streak & warm top lamp strip
      ctx.fillStyle = '#fff5d6';
      ctx.fillRect(R.showcase.x + 14, R.showcase.y + 12, R.showcase.w - 28, 12);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.beginPath();
      ctx.moveTo(R.showcase.x + 22, R.showcase.y + 14);
      ctx.lineTo(R.showcase.x + 64, R.showcase.y + 14);
      ctx.lineTo(R.showcase.x + 18, R.showcase.y + 168);
      ctx.lineTo(R.showcase.x + 12, R.showcase.y + 124);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#5f6b77';
      ctx.lineWidth = 8;
      ctx.strokeRect(R.showcase.x + 4, R.showcase.y + 4, R.showcase.w - 8, R.showcase.h - 8);

      // Front crimson & warm-cream menu signboard
      ctx.fillStyle = '#86162b';
      ctx.fillRect(R.sign.x, R.sign.y, R.sign.w, R.sign.h);
      ctx.fillStyle = '#fff5e0';
      ctx.fillRect(R.sign.x + 12, R.sign.y + 12, R.sign.w - 24, R.sign.h - 24);
      ctx.fillStyle = '#9b1d34';
      ctx.fillRect(R.sign.x + 12, R.sign.y + 12, R.sign.w - 24, 46);
      ctx.fillStyle = '#fff9ee';
      ctx.font = `900 24px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('안암 붕어빵 · 호떡', R.sign.x + R.sign.w / 2, R.sign.y + 44);
      ctx.fillStyle = '#4a1d14';
      ctx.font = `800 18px ${FONT_STACK}`;
      ctx.fillText('팥 · 슈크림 3마리 ₩1,000', R.sign.x + R.sign.w / 2, R.sign.y + 98);
      ctx.fillStyle = '#8b3e12';
      ctx.font = `800 18px ${FONT_STACK}`;
      ctx.fillText('꿀 씨앗호떡 ₩1,500', R.sign.x + R.sign.w / 2, R.sign.y + 132);
      ctx.fillStyle = '#9b1d34';
      ctx.font = `700 13px ${FONT_STACK}`;
      ctx.fillText('갓 구운 따끈한 길거리 간식', R.sign.x + R.sign.w / 2, R.sign.y + 164);

      // Cast-iron bungeoppang mold & hotteok griddle plate
      ctx.fillStyle = '#262a30';
      ctx.fillRect(R.griddle.x, R.griddle.y, R.griddle.w, R.griddle.h);
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 4; col++) {
          const mx = R.griddle.x + 34 + col * 58;
          const my = R.griddle.y + 42 + row * 66;
          ctx.fillStyle = '#15181c';
          ctx.beginPath();
          ctx.ellipse(mx, my, 20, 12, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#555d66';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
      // Subtle burner heat slit along front griddle edge
      ctx.fillStyle = '#e06324';
      ctx.fillRect(R.griddle.x + 28, R.griddle.y + R.griddle.h - 14, R.griddle.w - 56, 6);

      // Rubber cart wheel + spoked metallic hub
      ctx.fillStyle = '#1d2024';
      ctx.fillRect(R.wheel.x, R.wheel.y, R.wheel.w, R.wheel.h);
      const wcx = R.wheel.x + R.wheel.w / 2;
      const wcy = R.wheel.y + R.wheel.h / 2;
      ctx.strokeStyle = '#aeb8c2';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(wcx, wcy, 54, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 4;
      for (let a = 0; a < 6; a++) {
        const ang = (a * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(wcx - Math.cos(ang) * 52, wcy - Math.sin(ang) * 52);
        ctx.lineTo(wcx + Math.cos(ang) * 52, wcy + Math.sin(ang) * 52);
        ctx.stroke();
      }
      ctx.fillStyle = '#d4dce3';
      ctx.beginPath();
      ctx.arc(wcx, wcy, 14, 0, Math.PI * 2);
      ctx.fill();
    },
    [186, 84, 62],
  );

  const emissiveMap = paintCanvasTexture(
    (ctx) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      // Warm amber showcase interior glow (cozy night bungeoppang display!)
      const sg = ctx.createLinearGradient(R.showcase.x, R.showcase.y, R.showcase.x, R.showcase.y + R.showcase.h);
      sg.addColorStop(0, '#ffe8a8');
      sg.addColorStop(0.6, '#ffba52');
      sg.addColorStop(1, '#d97e24');
      ctx.fillStyle = sg;
      ctx.fillRect(R.showcase.x + 10, R.showcase.y + 10, R.showcase.w - 20, R.showcase.h - 20);
      // Warm backlit front menu signboard
      ctx.fillStyle = '#ffcf7d';
      ctx.fillRect(R.sign.x + 14, R.sign.y + 14, R.sign.w - 28, R.sign.h - 28);
      // Warm under-awning bulb glow band
      ctx.fillStyle = '#ffbe66';
      ctx.fillRect(R.awning.x + 12, R.awning.y + R.awning.h - 18, R.awning.w - 24, 12);
      // Faint warm burner slit under griddle
      ctx.fillStyle = '#ff6a22';
      ctx.fillRect(R.griddle.x + 28, R.griddle.y + R.griddle.h - 14, R.griddle.w - 56, 6);
    },
    [255, 198, 108],
  );

  const parts: BufferGeometry[] = [];
  // Two large cart wheels (radius 0.22m, center y = 0.22m -> grounded cleanly at y = 0)
  for (const wx of [-0.78, 0.78]) {
    const wheel = mapAllUVs(new CylinderGeometry(0.22, 0.22, 0.07, 12), R.wheel);
    wheel.rotateZ(Math.PI / 2);
    wheel.translate(wx, 0.22, -0.04);
    parts.push(wheel);
  }
  const axle = mapBoxUVs(new BoxGeometry(1.56, 0.04, 0.04), { all: R.steel });
  axle.translate(0, 0.22, -0.04);
  parts.push(axle);

  // Two front stabilizer legs (grounded at y = 0)
  for (const lx of [-0.64, 0.64]) {
    const leg = mapBoxUVs(new BoxGeometry(0.055, 0.24, 0.055), { all: R.steel });
    leg.translate(lx, 0.12, 0.34);
    parts.push(leg);
  }

  // Stainless steel cart cabinet + front illuminated menu apron
  const cartBody = mapBoxUVs(new BoxGeometry(1.48, 0.66, 0.78), {
    all: R.steel,
    front: R.sign,
  });
  cartBody.translate(0, 0.56, 0);
  parts.push(cartBody);

  // Stainless worktop counter overhang + side push bar
  const counter = mapBoxUVs(new BoxGeometry(1.58, 0.06, 0.86), { all: R.steel });
  counter.translate(0, 0.91, 0);
  const pushBar = mapBoxUVs(new BoxGeometry(0.04, 0.04, 0.62), { all: R.steel });
  pushBar.translate(-0.84, 0.94, 0);
  parts.push(counter, pushBar);

  // Cast-iron bungeoppang mold & hotteok griddle unit (right half)
  const griddle = mapBoxUVs(new BoxGeometry(0.62, 0.12, 0.48), {
    all: R.steel,
    top: R.griddle,
    front: R.griddle,
  });
  griddle.translate(0.36, 1.0, -0.04);
  parts.push(griddle);

  // Warm illuminated glass bungeoppang showcase (left/front)
  const showcase = mapBoxUVs(new BoxGeometry(0.76, 0.42, 0.44), {
    all: R.steel,
    front: R.showcase,
    sides: R.showcase,
    back: R.showcase,
  });
  showcase.translate(-0.32, 1.15, 0.1);
  parts.push(showcase);

  // 4 stainless canopy corner posts
  for (const [px, pz] of [
    [-0.73, -0.37],
    [0.73, -0.37],
    [-0.73, 0.37],
    [0.73, 0.37],
  ] as const) {
    const post = mapBoxUVs(new BoxGeometry(0.045, 1.04, 0.045), { all: R.steel });
    post.translate(px, 1.44, pz);
    parts.push(post);
  }

  // Sloped crimson/cream striped canvas awning + front scalloped valance + hanging sign
  const awningRoof = mapBoxUVs(new BoxGeometry(1.82, 0.09, 1.16), { all: R.awning });
  awningRoof.rotateX(0.14);
  awningRoof.translate(0, 2.04, 0.04);
  const valance = mapBoxUVs(new BoxGeometry(1.82, 0.22, 0.04), { all: R.awning });
  valance.translate(0, 1.88, 0.59);
  const headerSign = mapBoxUVs(new BoxGeometry(1.12, 0.22, 0.05), {
    all: R.steel,
    front: R.sign,
    back: R.sign,
  });
  headerSign.translate(0, 1.76, 0.39);
  parts.push(awningRoof, valance, headerSign);

  const material = new MeshStandardMaterial({
    color: 0xffffff,
    map,
    emissive: new Color(0xffffff),
    emissiveMap,
    emissiveIntensity: 0.18,
    roughness: 0.42,
    metalness: 0.32,
  });
  material.name = 'world_interactions/snack_stall_fallback';

  return {
    geometry: merge(parts),
    material,
    textures: [map, emissiveMap],
    emissive: { day: 0.18, night: 1.85 },
  };
}

/* -------------------------------------------------------------------------- */
/*  9. Seoul Ddareungi Bike Rack (white frames + emerald baskets/chain guard) */
/* -------------------------------------------------------------------------- */

function buildBikeRackAsset(): ProceduralAsset {
  const R = {
    whiteFrame: { x: 0, y: 0, w: 192, h: 192 },
    emerald: { x: 192, y: 0, w: 192, h: 192 },
    tire: { x: 384, y: 0, w: 128, h: 192 },
    dock: { x: 0, y: 192, w: 256, h: 192 },
    sign: { x: 256, y: 192, w: 256, h: 192 },
    saddle: { x: 0, y: 384, w: 512, h: 128 },
  } as const;

  const map = paintCanvasTexture(
    (ctx) => {
      // Crisp satin Seoul Ddareungi white frame tubing with signature green decal
      const wg = ctx.createLinearGradient(0, 0, 192, 192);
      wg.addColorStop(0, '#ffffff');
      wg.addColorStop(0.5, '#eef3f6');
      wg.addColorStop(1, '#dce4ea');
      ctx.fillStyle = wg;
      ctx.fillRect(R.whiteFrame.x, R.whiteFrame.y, R.whiteFrame.w, R.whiteFrame.h);
      ctx.fillStyle = '#0ca86b';
      ctx.fillRect(R.whiteFrame.x, R.whiteFrame.y + 84, R.whiteFrame.w, 18);

      // Signature emerald-green wire basket & chain cover
      const eg = ctx.createLinearGradient(R.emerald.x, R.emerald.y, R.emerald.x + R.emerald.w, R.emerald.y + R.emerald.h);
      eg.addColorStop(0, '#14b878');
      eg.addColorStop(0.5, '#0ca368');
      eg.addColorStop(1, '#088755');
      ctx.fillStyle = eg;
      ctx.fillRect(R.emerald.x, R.emerald.y, R.emerald.w, R.emerald.h);
      ctx.strokeStyle = 'rgba(220, 255, 240, 0.28)';
      ctx.lineWidth = 2;
      for (let gx = 16; gx < R.emerald.w; gx += 16) {
        ctx.beginPath();
        ctx.moveTo(R.emerald.x + gx, R.emerald.y);
        ctx.lineTo(R.emerald.x + gx, R.emerald.y + R.emerald.h);
        ctx.stroke();
      }
      for (let gy = 16; gy < R.emerald.h; gy += 16) {
        ctx.beginPath();
        ctx.moveTo(R.emerald.x, R.emerald.y + gy);
        ctx.lineTo(R.emerald.x + R.emerald.w, R.emerald.y + gy);
        ctx.stroke();
      }

      // Dark rubber bicycle tire & silver alloy rim
      ctx.fillStyle = '#1b2026';
      ctx.fillRect(R.tire.x, R.tire.y, R.tire.w, R.tire.h);
      const tcx = R.tire.x + R.tire.w / 2;
      const tcy = R.tire.y + R.tire.h / 2;
      ctx.strokeStyle = '#c4ced6';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(tcx, tcy, 44, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 2;
      for (let s = 0; s < 8; s++) {
        const ang = (s * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(tcx - Math.cos(ang) * 42, tcy - Math.sin(ang) * 42);
        ctx.lineTo(tcx + Math.cos(ang) * 42, tcy + Math.sin(ang) * 42);
        ctx.stroke();
      }

      // Charcoal steel smart-dock rail & bollard with green QR status LED
      ctx.fillStyle = '#313942';
      ctx.fillRect(R.dock.x, R.dock.y, R.dock.w, R.dock.h);
      ctx.strokeStyle = '#5e6b78';
      ctx.lineWidth = 4;
      ctx.strokeRect(R.dock.x + 6, R.dock.y + 6, R.dock.w - 12, R.dock.h - 12);
      ctx.fillStyle = '#0ca368';
      ctx.fillRect(R.dock.x + 24, R.dock.y + 24, R.dock.w - 48, 28);
      ctx.fillStyle = '#38f5a3';
      ctx.fillRect(R.dock.x + 48, R.dock.y + 32, R.dock.w - 96, 12);

      // Seoul Bike 따릉이 station signboard
      ctx.fillStyle = '#f5faf8';
      ctx.fillRect(R.sign.x, R.sign.y, R.sign.w, R.sign.h);
      ctx.fillStyle = '#0ca368';
      ctx.fillRect(R.sign.x, R.sign.y, R.sign.w, 56);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 26px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('따릉이', R.sign.x + R.sign.w / 2, R.sign.y + 39);
      ctx.fillStyle = '#0f6e49';
      ctx.font = `800 18px ${FONT_STACK}`;
      ctx.fillText('SEOUL BIKE', R.sign.x + R.sign.w / 2, R.sign.y + 92);
      // Simple emerald bicycle icon + QR rental hint
      ctx.strokeStyle = '#0ca368';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(R.sign.x + 92, R.sign.y + 132, 16, 0, Math.PI * 2);
      ctx.arc(R.sign.x + 164, R.sign.y + 132, 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#24303a';
      ctx.font = `700 14px ${FONT_STACK}`;
      ctx.fillText('QR 대여 · 반납 거치대', R.sign.x + R.sign.w / 2, R.sign.y + 174);

      // Matte charcoal saddle & handlebar grip hardware
      ctx.fillStyle = '#242a30';
      ctx.fillRect(R.saddle.x, R.saddle.y, R.saddle.w, R.saddle.h);
    },
    [32, 168, 114],
  );

  const emissiveMap = paintCanvasTexture(
    (ctx) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      // Smart dock green lock-ready LED bar
      ctx.fillStyle = '#38f5a3';
      ctx.fillRect(R.dock.x + 48, R.dock.y + 32, R.dock.w - 96, 12);
      // Station totem illuminated emerald header + subtle backlit info box
      ctx.fillStyle = '#42e8a0';
      ctx.fillRect(R.sign.x + 8, R.sign.y + 8, R.sign.w - 16, 44);
      ctx.fillStyle = '#b4ffe0';
      ctx.fillRect(R.sign.x + 20, R.sign.y + 66, R.sign.w - 40, 108);
    },
    [90, 235, 170],
  );

  const parts: BufferGeometry[] = [];
  // Grounded heavy base docking rail (min.y = 0)
  const dockRail = mapBoxUVs(new BoxGeometry(2.44, 0.07, 0.34), { all: R.dock });
  dockRail.translate(-0.06, 0.035, -0.56);
  parts.push(dockRail);

  // Right-side Seoul Bike station totem post + signboard (grounded at y = 0)
  const totemPost = mapBoxUVs(new BoxGeometry(0.14, 1.56, 0.14), { all: R.dock });
  totemPost.translate(1.16, 0.78, -0.56);
  const totemCap = mapBoxUVs(new BoxGeometry(0.24, 0.14, 0.18), { all: R.emerald });
  totemCap.translate(1.16, 1.61, -0.56);
  const totemSign = mapBoxUVs(new BoxGeometry(0.42, 0.56, 0.06), {
    all: R.emerald,
    front: R.sign,
    back: R.sign,
  });
  totemSign.translate(1.16, 1.24, -0.52);
  parts.push(totemPost, totemCap, totemSign);

  // 3 docked Seoul Ddareungi bikes (white step-through frame + emerald basket & chain cover)
  const bikeXs = [-0.82, -0.1, 0.62];
  for (const bx of bikeXs) {
    // Individual smart-lock docking bollard
    const bollard = mapBoxUVs(new BoxGeometry(0.12, 0.58, 0.14), { all: R.dock, front: R.dock, top: R.dock });
    bollard.translate(bx, 0.32, -0.6);
    parts.push(bollard);

    // Front & rear bicycle wheels (radius 0.29m, center y = 0.29m -> min.y = 0)
    const wheelF = mapAllUVs(new CylinderGeometry(0.29, 0.29, 0.055, 12), R.tire);
    wheelF.rotateZ(Math.PI / 2);
    wheelF.translate(bx, 0.29, -0.34);
    const wheelR = mapAllUVs(new CylinderGeometry(0.29, 0.29, 0.055, 12), R.tire);
    wheelR.rotateZ(Math.PI / 2);
    wheelR.translate(bx, 0.29, 0.48);
    parts.push(wheelF, wheelR);

    // Signature white step-through frame tubes
    const forkTube = mapBoxUVs(new BoxGeometry(0.05, 0.56, 0.055), { all: R.whiteFrame });
    forkTube.rotateX(-0.24);
    forkTube.translate(bx, 0.56, -0.28);
    const downTube = mapBoxUVs(new BoxGeometry(0.048, 0.055, 0.62), { all: R.whiteFrame });
    downTube.rotateX(0.42);
    downTube.translate(bx, 0.44, 0.02);
    const seatTube = mapBoxUVs(new BoxGeometry(0.048, 0.52, 0.048), { all: R.whiteFrame });
    seatTube.rotateX(-0.18);
    seatTube.translate(bx, 0.56, 0.24);
    const rearStay = mapBoxUVs(new BoxGeometry(0.07, 0.04, 0.36), { all: R.whiteFrame });
    rearStay.rotateX(0.35);
    rearStay.translate(bx, 0.38, 0.38);
    parts.push(forkTube, downTube, seatTube, rearStay);

    // Signature emerald-green front basket, chain guard & rear mudguard accent
    const basket = mapBoxUVs(new BoxGeometry(0.27, 0.21, 0.22), { all: R.emerald });
    basket.translate(bx, 0.78, -0.38);
    const chainGuard = mapBoxUVs(new BoxGeometry(0.075, 0.14, 0.44), { all: R.emerald });
    chainGuard.translate(bx + 0.02, 0.31, 0.31);
    const rearFender = mapBoxUVs(new BoxGeometry(0.065, 0.04, 0.3), { all: R.emerald });
    rearFender.translate(bx, 0.6, 0.48);
    parts.push(basket, chainGuard, rearFender);

    // Matte charcoal handlebar crossbar & saddle
    const handlebar = mapBoxUVs(new BoxGeometry(0.46, 0.036, 0.04), { all: R.saddle });
    handlebar.translate(bx, 0.9, -0.24);
    const saddle = mapBoxUVs(new BoxGeometry(0.14, 0.055, 0.22), { all: R.saddle });
    saddle.translate(bx, 0.84, 0.26);
    parts.push(handlebar, saddle);
  }

  const material = new MeshStandardMaterial({
    color: 0xffffff,
    map,
    emissive: new Color(0xffffff),
    emissiveMap,
    emissiveIntensity: 0.12,
    roughness: 0.46,
    metalness: 0.26,
  });
  material.name = 'world_interactions/bike_rack_fallback';

  return {
    geometry: merge(parts),
    material,
    textures: [map, emissiveMap],
    emissive: { day: 0.12, night: 1.15 },
  };
}

/* -------------------------------------------------------------------------- */
/*  10. Seoul Bus BIT Kiosk (charcoal pillar + Seoul Blue cap + LED arrivals) */
/* -------------------------------------------------------------------------- */

function buildBusBitAsset(): ProceduralAsset {
  const R = {
    charcoal: { x: 0, y: 0, w: 192, h: 256 },
    seoulBlue: { x: 192, y: 0, w: 320, h: 128 },
    ledScreen: { x: 192, y: 128, w: 320, h: 256 },
    lowerPanel: { x: 0, y: 256, w: 192, h: 256 },
    trim: { x: 192, y: 384, w: 320, h: 128 },
  } as const;

  const map = paintCanvasTexture(
    (ctx) => {
      // Matte dark charcoal Seoul BIT structural pillar
      const cg = ctx.createLinearGradient(0, 0, 192, 256);
      cg.addColorStop(0, '#2c323b');
      cg.addColorStop(0.5, '#22272f');
      cg.addColorStop(1, '#191d24');
      ctx.fillStyle = cg;
      ctx.fillRect(R.charcoal.x, R.charcoal.y, R.charcoal.w, R.charcoal.h);
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 3;
      ctx.strokeRect(R.charcoal.x + 8, R.charcoal.y + 8, R.charcoal.w - 16, R.charcoal.h - 16);

      // Iconic Seoul Bus Blue top cap & bus-stop header badge
      const bg = ctx.createLinearGradient(R.seoulBlue.x, R.seoulBlue.y, R.seoulBlue.x + R.seoulBlue.w, R.seoulBlue.y + R.seoulBlue.h);
      bg.addColorStop(0, '#2468c8');
      bg.addColorStop(0.5, '#1954ad');
      bg.addColorStop(1, '#12408a');
      ctx.fillStyle = bg;
      ctx.fillRect(R.seoulBlue.x, R.seoulBlue.y, R.seoulBlue.w, R.seoulBlue.h);
      ctx.fillStyle = '#8cc2ff';
      ctx.fillRect(R.seoulBlue.x + 12, R.seoulBlue.y + 12, R.seoulBlue.w - 24, 6);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 32px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('SEOUL BUS · BIT', R.seoulBlue.x + R.seoulBlue.w / 2, R.seoulBlue.y + 66);
      ctx.fillStyle = '#cfe5ff';
      ctx.font = `700 18px ${FONT_STACK}`;
      ctx.fillText('안암 · 고려대 정류소', R.seoulBlue.x + R.seoulBlue.w / 2, R.seoulBlue.y + 102);

      // High-contrast LED arrival display (amber & emerald-green Seoul BIT rows)
      ctx.fillStyle = '#141920';
      ctx.fillRect(R.ledScreen.x, R.ledScreen.y, R.ledScreen.w, R.ledScreen.h);
      ctx.fillStyle = '#080b0f';
      ctx.fillRect(R.ledScreen.x + 12, R.ledScreen.y + 12, R.ledScreen.w - 24, R.ledScreen.h - 24);
      // Top green LED header bar
      ctx.fillStyle = '#12261c';
      ctx.fillRect(R.ledScreen.x + 16, R.ledScreen.y + 16, R.ledScreen.w - 32, 32);
      ctx.fillStyle = '#48f290';
      ctx.font = `800 17px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('버스 도착 예정 정보 · 21:30', R.ledScreen.x + R.ledScreen.w / 2, R.ledScreen.y + 38);

      // 3 authentic Seoul bus arrival rows
      const rows: readonly [string, string, string, string, string][] = [
        ['#2672d6', '273', '곧 도착', '#ffb833', '여유'],
        ['#2672d6', '144', '4분 [2전]', '#ffb833', '보통'],
        ['#28a85c', '성북04', '2분 [1전]', '#4df28b', '곧'],
      ];
      for (let i = 0; i < rows.length; i++) {
        const [badgeBg, route, eta, etaColor, crowd] = rows[i]!;
        const ry = R.ledScreen.y + 60 + i * 48;
        ctx.fillStyle = '#11161d';
        ctx.fillRect(R.ledScreen.x + 18, ry, R.ledScreen.w - 36, 40);
        // Route number pill
        ctx.fillStyle = badgeBg;
        ctx.fillRect(R.ledScreen.x + 24, ry + 6, 76, 28);
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 17px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        ctx.fillText(route, R.ledScreen.x + 62, ry + 26);
        // Amber/green LED ETA text
        ctx.fillStyle = etaColor;
        ctx.font = `800 19px ${FONT_STACK}`;
        ctx.textAlign = 'left';
        ctx.fillText(eta, R.ledScreen.x + 112, ry + 27);
        // Right congestion badge
        ctx.fillStyle = '#4df28b';
        ctx.font = `700 15px ${FONT_STACK}`;
        ctx.textAlign = 'right';
        ctx.fillText(crowd, R.ledScreen.x + R.ledScreen.w - 28, ry + 26);
      }

      // Bottom amber LED ticker strip
      ctx.fillStyle = '#1c1509';
      ctx.fillRect(R.ledScreen.x + 18, R.ledScreen.y + 206, R.ledScreen.w - 36, 28);
      ctx.fillStyle = '#ffae2b';
      ctx.font = `700 14px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('저상버스 운행중 · 교통카드 태그', R.ledScreen.x + R.ledScreen.w / 2, R.ledScreen.y + 225);

      // Lower panel: backlit route strip + speaker louvers
      ctx.fillStyle = '#252b34';
      ctx.fillRect(R.lowerPanel.x, R.lowerPanel.y, R.lowerPanel.w, R.lowerPanel.h);
      ctx.fillStyle = '#d9e6f5';
      ctx.fillRect(R.lowerPanel.x + 22, R.lowerPanel.y + 24, R.lowerPanel.w - 44, 104);
      ctx.fillStyle = '#1b5bb8';
      ctx.fillRect(R.lowerPanel.x + 22, R.lowerPanel.y + 24, R.lowerPanel.w - 44, 24);
      ctx.fillStyle = '#28a85c';
      ctx.fillRect(R.lowerPanel.x + 36, R.lowerPanel.y + 68, R.lowerPanel.w - 72, 8);
      ctx.fillStyle = '#1b5bb8';
      ctx.fillRect(R.lowerPanel.x + 36, R.lowerPanel.y + 92, R.lowerPanel.w - 72, 8);
      // Speaker grille slits
      ctx.fillStyle = '#14181e';
      for (let i = 0; i < 7; i++) {
        ctx.fillRect(R.lowerPanel.x + 36, R.lowerPanel.y + 154 + i * 11, R.lowerPanel.w - 72, 5);
      }

      // Gunmetal bezel & bolted base trim
      ctx.fillStyle = '#3c444e';
      ctx.fillRect(R.trim.x, R.trim.y, R.trim.w, R.trim.h);
      ctx.strokeStyle = '#626d7a';
      ctx.lineWidth = 4;
      ctx.strokeRect(R.trim.x + 6, R.trim.y + 6, R.trim.w - 12, R.trim.h - 12);
    },
    [36, 48, 64],
  );

  const emissiveMap = paintCanvasTexture(
    (ctx) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
      // Illuminated Seoul Blue top cap fascia
      ctx.fillStyle = '#4a94ff';
      ctx.fillRect(R.seoulBlue.x + 12, R.seoulBlue.y + 12, R.seoulBlue.w - 24, R.seoulBlue.h - 24);
      // Bright amber & green LED arrival rows inside black matrix
      ctx.fillStyle = '#48f290';
      ctx.fillRect(R.ledScreen.x + 22, R.ledScreen.y + 20, R.ledScreen.w - 44, 24);
      const rowGlows = ['#ffb833', '#ffb833', '#4df28b'] as const;
      for (let i = 0; i < 3; i++) {
        const ry = R.ledScreen.y + 64 + i * 48;
        ctx.fillStyle = i < 2 ? '#4d98ff' : '#3ee082';
        ctx.fillRect(R.ledScreen.x + 24, ry + 2, 76, 28);
        ctx.fillStyle = rowGlows[i]!;
        ctx.fillRect(R.ledScreen.x + 110, ry + 6, 178, 22);
      }
      ctx.fillStyle = '#ffae2b';
      ctx.fillRect(R.ledScreen.x + 22, R.ledScreen.y + 210, R.ledScreen.w - 44, 20);
      // Gentle lower backlit route-map panel
      ctx.fillStyle = '#6898cc';
      ctx.fillRect(R.lowerPanel.x + 24, R.lowerPanel.y + 26, R.lowerPanel.w - 48, 100);
    },
    [255, 190, 80],
  );

  const parts: BufferGeometry[] = [];
  // Heavy bolted gunmetal plinth base (grounded at y = 0)
  const base = mapBoxUVs(new BoxGeometry(0.64, 0.12, 0.42), { all: R.trim });
  base.translate(0, 0.06, 0);
  parts.push(base);

  // Lower charcoal pillar with route diagram & speaker panel
  const lowerCol = mapBoxUVs(new BoxGeometry(0.46, 0.92, 0.24), {
    all: R.charcoal,
    front: R.lowerPanel,
    back: R.lowerPanel,
  });
  lowerCol.translate(0, 0.58, 0);
  parts.push(lowerCol);

  // Left & right vertical gunmetal structural side fins
  for (const sx of [-0.275, 0.275]) {
    const fin = mapBoxUVs(new BoxGeometry(0.05, 2.08, 0.28), { all: R.trim });
    fin.translate(sx, 1.16, 0);
    parts.push(fin);
  }

  // Upper dark charcoal LED arrival screen housing
  const displayBox = mapBoxUVs(new BoxGeometry(0.54, 1.06, 0.26), {
    all: R.charcoal,
    front: R.ledScreen,
    back: R.lowerPanel,
  });
  displayBox.translate(0, 1.57, 0);
  parts.push(displayBox);

  // Protective top visor hood & bottom screen bezel lip
  const visor = mapBoxUVs(new BoxGeometry(0.58, 0.05, 0.14), { all: R.charcoal });
  visor.translate(0, 2.09, 0.16);
  const lip = mapBoxUVs(new BoxGeometry(0.58, 0.04, 0.09), { all: R.trim });
  lip.translate(0, 1.05, 0.14);
  parts.push(visor, lip);

  // Iconic Seoul Blue top header cap + beveled crown + roof GPS antenna
  const blueCap = mapBoxUVs(new BoxGeometry(0.6, 0.28, 0.3), { all: R.seoulBlue });
  blueCap.translate(0, 2.24, 0);
  const crown = mapBoxUVs(new BoxGeometry(0.54, 0.07, 0.26), { all: R.seoulBlue });
  crown.translate(0, 2.415, 0);
  const antenna = mapAllUVs(new CylinderGeometry(0.018, 0.024, 0.14, 8), R.trim);
  antenna.translate(0.16, 2.5, -0.04);
  parts.push(blueCap, crown, antenna);

  const material = new MeshStandardMaterial({
    color: 0xffffff,
    map,
    emissive: new Color(0xffffff),
    emissiveMap,
    emissiveIntensity: 0.32,
    roughness: 0.38,
    metalness: 0.34,
  });
  material.name = 'world_interactions/bus_bit_fallback';

  return {
    geometry: merge(parts),
    material,
    textures: [map, emissiveMap],
    emissive: { day: 0.32, night: 2.05 },
  };
}

function createProceduralAsset(kind: VisualKind): ProceduralAsset {
  switch (kind) {
    case 'vending':
      return buildVendingAsset();
    case 'printer':
      return buildPrinterAsset();
    case 'atm':
      return buildAtmAsset();
    case 'library_seat':
      return buildLibraryKioskAsset();
    case 'bench':
      return buildBenchAsset();
    case 'monument_plaque':
      return buildMonumentPlaqueAsset();
    case 'photo_booth':
      return buildPhotoBoothAsset();
    case 'snack_stall':
      return buildSnackStallAsset();
    case 'bike_rack':
      return buildBikeRackAsset();
    case 'bus_bit':
      return buildBusBitAsset();
  }
}

/* -------------------------------------------------------------------------- */
/*  GLB inspection, shadow setup, and disposal helpers                        */
/* -------------------------------------------------------------------------- */

function safeHasAsset(assets: Services['assets'] | undefined, assetId: string): boolean {
  if (!assets) return false;
  try {
    return typeof assets.has === 'function' && assets.has(assetId);
  } catch {
    return false;
  }
}

function safeReleaseAsset(assets: Services['assets'] | undefined, assetId: string): void {
  if (!assets) return;
  try {
    if (typeof assets.release === 'function') assets.release(assetId);
  } catch {
    // Mock/unavailable AssetPort in unit tests may omit release().
  }
}

function collectObjectResources(root: Object3D): {
  geometries: Set<BufferGeometry>;
  materials: Set<Material>;
  textures: Set<Texture>;
  meshCount: number;
} {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  let meshCount = 0;

  root.traverse((child) => {
    const isMesh = child instanceof Mesh || Boolean((child as { isMesh?: boolean }).isMesh);
    if (!isMesh) return;
    const mesh = child as Mesh;
    meshCount++;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat) continue;
      materials.add(mat);
      const rec = mat as unknown as Record<string, unknown>;
      for (const slot of TEXTURE_SLOTS) {
        const tex = rec[slot] as Texture | null | undefined;
        if (tex && typeof tex.dispose === 'function') textures.add(tex);
      }
    }
  });

  return { geometries, materials, textures, meshCount };
}

function disposeResourceSets(
  geometries: ReadonlySet<BufferGeometry>,
  materials: ReadonlySet<Material>,
  textures: ReadonlySet<Texture>,
): void {
  for (const geo of geometries) geo.dispose();
  for (const mat of materials) mat.dispose();
  for (const tex of textures) tex.dispose();
}

function collectCatalogSpots(
  s: Pick<Services, 'world'>,
  extraSpots?: readonly VisualSpotPlacement[],
  includeExistingTransitProps = false,
): Map<VisualKind, VisualSpotPlacement[]> {
  const byKind = new Map<VisualKind, VisualSpotPlacement[]>();
  for (const k of ALL_KINDS) byKind.set(k, []);

  const groundY = (x: number, z: number): number =>
    s.world.ground(x, z)?.y ?? s.world.terrainHeight(x, z);

  const placeBehind = (
    id: string,
    kind: VisualKind,
    at: readonly [number, number],
    yaw: number,
    backOffset: number,
    tint?: number,
  ): void => {
    const px = at[0] - Math.sin(yaw) * backOffset;
    const pz = at[1] - Math.cos(yaw) * backOffset;
    const py = groundY(px, pz);
    const fallbackY = groundY(at[0], at[1]);
    byKind.get(kind)!.push({
      id,
      kind,
      x: px,
      y: Number.isFinite(py) ? py : fallbackY,
      z: pz,
      yaw,
      tint,
    });
  };

  for (const seat of SEATS) {
    if (seat.hasProp) continue;
    placeBehind(seat.id, 'bench', seat.at, seat.yaw, 0.55, seat.kind === 'steps' ? 0xf2eee7 : 0xffffff);
  }

  for (const k of KIOSKS) {
    if (k.hasProp) continue;
    placeBehind(k.id, k.kind, k.at, k.yaw, 0.7);
  }

  for (const mon of MONUMENTS) {
    if (mon.hasProp) continue;
    placeBehind(mon.id, 'monument_plaque', mon.at, mon.yaw, 0.65);
  }

  for (const t of TRANSIT_SPOTS) {
    if (t.hasProp && !includeExistingTransitProps) continue;
    switch (t.kind) {
      case 'photo_booth':
        placeBehind(t.id, 'photo_booth', t.at, t.yaw, 0.85);
        break;
      case 'snack_stall':
        placeBehind(t.id, 'snack_stall', t.at, t.yaw, 0.9);
        break;
      case 'bike':
        placeBehind(t.id, 'bike_rack', t.at, t.yaw, 0.9);
        break;
      case 'bit':
        placeBehind(t.id, 'bus_bit', t.at, t.yaw, 0.85);
        break;
    }
  }

  if (extraSpots) {
    for (const spot of extraSpots) {
      byKind.get(spot.kind)!.push(spot);
    }
  }

  return byKind;
}

/**
 * 3D visuals for `world_interactions` spots:
 * - Upgrades to real async GLB models (`props.ku_*`) whenever `s.assets.has(assetId)` is true,
 *   with 90m distance culling, `castShadow = false`, `receiveShadow = true`, and zero-leak dispose.
 * - Falls back to multi-part procedural CanvasTexture + EmissiveMap InstancedMeshes (strictly <= 9
 *   fallback draw calls, 0 PointLights) synchronized to `s.environment.night`.
 */
export class WorldInteractionVisuals {
  readonly meshes: readonly InstancedMesh[];
  private readonly s: VisualServices;
  private readonly cullDistanceSq: number;
  private readonly fallbacks = new Map<VisualKind, FallbackEntry>();
  private readonly glbEntries = new Map<VisualKind, GlbEntry>();
  private readonly glbStatuses = new Map<VisualKind, GlbLoadStatus>();
  private readonly pendingLoads: Promise<void>[] = [];
  private lastNight = -1;
  private disposed = false;

  constructor(s: VisualServices, headless = false, options: WorldInteractionVisualsOptions = {}) {
    this.s = s;
    const cull = options.cullDistance ?? GLB_CULL_DISTANCE;
    this.cullDistanceSq = cull * cull;
    for (const k of ALL_KINDS) this.glbStatuses.set(k, 'absent');

    if (headless) {
      this.meshes = [];
      return;
    }

    const byKind = collectCatalogSpots(s, options.extraSpots, options.includeExistingTransitProps ?? false);
    const created: InstancedMesh[] = [];
    const m = new Matrix4();
    const q = new Quaternion();
    const p = new Vector3();
    const one = new Vector3(1, 1, 1);
    const col = new Color();

    for (const kind of ALL_KINDS) {
      const spots = byKind.get(kind)!;
      if (spots.length === 0) continue;

      const asset = createProceduralAsset(kind);
      const mesh = new InstancedMesh(asset.geometry, asset.material, spots.length);
      mesh.name = `world_interactions.${kind}`;
      let hasCustomTint = false;
      for (let i = 0; i < spots.length; i++) {
        const spot = spots[i]!;
        m.compose(p.set(spot.x, spot.y, spot.z), q.setFromAxisAngle(UP, spot.yaw), one);
        mesh.setMatrixAt(i, m);
        if (spot.tint !== undefined && spot.tint !== 0xffffff) hasCustomTint = true;
      }
      if (hasCustomTint) {
        for (let i = 0; i < spots.length; i++) {
          mesh.setColorAt(i, col.setHex(spots[i]!.tint ?? 0xffffff));
        }
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      s.scene.add(mesh);
      created.push(mesh);

      this.fallbacks.set(kind, {
        kind,
        mesh,
        material: asset.material,
        textures: asset.textures,
        emissive: asset.emissive,
      });

      this.tryLoadGlb(kind, spots);
    }

    this.meshes = created;
    this.updateNight();
  }

  private tryLoadGlb(kind: VisualKind, spots: readonly VisualSpotPlacement[]): void {
    const assetId = VISUAL_ASSET_IDS[kind];
    if (!safeHasAsset(this.s.assets, assetId)) {
      this.glbStatuses.set(kind, 'absent');
      return;
    }

    this.glbStatuses.set(kind, 'loading');
    const task = this.s.assets!
      .load<GLTF>(assetId)
      .then((gltf) => {
        if (!gltf || !gltf.scene) {
          if (!this.disposed) this.glbStatuses.set(kind, 'failed');
          return;
        }
        const resources = collectObjectResources(gltf.scene);
        if (this.disposed) {
          disposeResourceSets(resources.geometries, resources.materials, resources.textures);
          safeReleaseAsset(this.s.assets, assetId);
          return;
        }
        if (resources.meshCount === 0) {
          this.glbStatuses.set(kind, 'failed');
          return;
        }

        // Ground-align template so feet rest cleanly at y=0 if the GLB origin is centered.
        gltf.scene.updateMatrixWorld(true);
        const bounds = new Box3().setFromObject(gltf.scene);
        const yLift = Number.isFinite(bounds.min.y) && Math.abs(bounds.min.y) > 0.001 ? -bounds.min.y : 0;

        const group = new Group();
        group.name = `world_interactions.glb.${kind}`;
        const instances: GlbInstance[] = [];

        for (const spot of spots) {
          const holder = new Group();
          holder.name = `world_interactions.glb.${kind}.${spot.id}`;
          const clone = gltf.scene.clone(true);
          if (yLift !== 0) clone.position.y += yLift;
          clone.traverse((child) => {
            const isMesh = child instanceof Mesh || Boolean((child as { isMesh?: boolean }).isMesh);
            if (!isMesh) return;
            const mesh = child as Mesh;
            mesh.castShadow = false;
            mesh.receiveShadow = true;
          });
          holder.add(clone);
          holder.position.set(spot.x, spot.y, spot.z);
          holder.rotation.y = spot.yaw;
          holder.updateMatrixWorld(true);
          group.add(holder);
          instances.push({ spot, object: holder });
        }

        // Track any GLB materials that already carry emissive properties for night coupling.
        const emissiveBindings: GlbEmissiveBinding[] = [];
        for (const mat of resources.materials) {
          const std = mat as MeshStandardMaterial;
          const hasEmissive =
            std.emissiveMap != null || (std.emissive instanceof Color && !std.emissive.equals(BLACK));
          if (hasEmissive && typeof std.emissiveIntensity === 'number') {
            emissiveBindings.push({
              material: std,
              baseIntensity: std.emissiveIntensity > 0 ? std.emissiveIntensity : 1,
            });
          }
        }

        this.s.scene.add(group);
        this.glbEntries.set(kind, {
          kind,
          assetId,
          group,
          instances,
          geometries: resources.geometries,
          materials: resources.materials,
          textures: resources.textures,
          emissiveBindings,
        });
        this.glbStatuses.set(kind, 'loaded');

        // Hide the procedural fallback InstancedMesh for this kind now that real GLB is active.
        const fb = this.fallbacks.get(kind);
        if (fb) fb.mesh.visible = false;

        this.updateCulling();
        this.applyNightToGlbEntry(this.glbEntries.get(kind)!, this.currentNight());
      })
      .catch(() => {
        if (this.disposed) return;
        this.glbStatuses.set(kind, 'failed');
        const fb = this.fallbacks.get(kind);
        if (fb) fb.mesh.visible = true;
      });

    this.pendingLoads.push(task);
  }

  private currentNight(): number {
    try {
      return clamp01(this.s.environment?.night ?? 0);
    } catch {
      return 0;
    }
  }

  private applyNightToGlbEntry(entry: GlbEntry, night: number): void {
    const scale = 0.25 + 1.35 * night;
    for (const b of entry.emissiveBindings) {
      b.material.emissiveIntensity = b.baseIntensity * scale;
    }
  }

  /** Number of currently visible fallback InstancedMesh draw calls (strictly <= 9). */
  get drawCalls(): number {
    let count = 0;
    for (const fb of this.fallbacks.values()) {
      if (fb.mesh.visible) count++;
    }
    return count;
  }

  get fallbackDrawCalls(): number {
    return this.drawCalls;
  }

  /** Strict budget guarantee: zero PointLights created by world_interactions visuals. */
  get pointLightCount(): number {
    return 0;
  }

  get glbGroups(): readonly Group[] {
    return [...this.glbEntries.values()].map((e) => e.group);
  }

  getFallbackMesh(kind: VisualKind): InstancedMesh | null {
    return this.fallbacks.get(kind)?.mesh ?? null;
  }

  getGlbGroup(kind: VisualKind): Group | null {
    return this.glbEntries.get(kind)?.group ?? null;
  }

  getGlbStatus(kind: VisualKind): GlbLoadStatus {
    return this.glbStatuses.get(kind) ?? 'absent';
  }

  /** Resolves once all triggered async GLB loads have settled (either loaded or fallen back). */
  async whenSettled(): Promise<void> {
    if (this.pendingLoads.length === 0) return;
    await Promise.all(this.pendingLoads);
  }

  /** Distance-culls loaded GLB instances beyond 90m (horizontal XZ distance from camera). */
  updateCulling(): void {
    if (this.disposed || this.glbEntries.size === 0) return;
    const camPos = this.s.camera?.position;
    if (!camPos) return;
    const cx = camPos.x;
    const cz = camPos.z;
    for (const entry of this.glbEntries.values()) {
      let anyVisible = false;
      for (const inst of entry.instances) {
        const dx = inst.spot.x - cx;
        const dz = inst.spot.z - cz;
        const visible = dx * dx + dz * dz <= this.cullDistanceSq;
        inst.object.visible = visible;
        if (visible) anyVisible = true;
      }
      entry.group.visible = anyVisible;
    }
  }

  /** Synchronizes fallback and GLB emissive intensities with `s.environment.night` (0 PointLights). */
  updateNight(nightOverride?: number): void {
    if (this.disposed) return;
    const night = nightOverride !== undefined ? clamp01(nightOverride) : this.currentNight();
    if (Math.abs(night - this.lastNight) <= 1e-4) return;
    this.lastNight = night;

    for (const fb of this.fallbacks.values()) {
      if (fb.emissive.day === 0 && fb.emissive.night === 0) continue;
      fb.material.emissiveIntensity = fb.emissive.day + (fb.emissive.night - fb.emissive.day) * night;
    }
    for (const entry of this.glbEntries.values()) {
      this.applyNightToGlbEntry(entry, night);
    }
  }

  /** Per-frame/tick visual sync (GLB 90m distance culling + night emissive). */
  update(): void {
    this.updateCulling();
    this.updateNight();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const fb of this.fallbacks.values()) {
      this.s.scene.remove(fb.mesh);
      fb.mesh.geometry.dispose();
      fb.material.dispose();
      for (const tex of fb.textures) tex.dispose();
      fb.mesh.dispose();
    }
    this.fallbacks.clear();

    for (const entry of this.glbEntries.values()) {
      this.s.scene.remove(entry.group);
      entry.group.clear();
      disposeResourceSets(entry.geometries, entry.materials, entry.textures);
      safeReleaseAsset(this.s.assets, entry.assetId);
    }
    this.glbEntries.clear();
  }
}

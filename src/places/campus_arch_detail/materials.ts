import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  DataTexture,
  DoubleSide,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
} from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import {
  abs,
  float,
  mix,
  mx_noise_float,
  positionWorld,
  smoothstep,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import type { EnvironmentPort } from '../../contracts/environment.ts';

// TSL node operator expressions use loose typing consistent with src/places/chamsari_life/materials.ts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface ArchMaterials {
  readonly gothicGranite: MeshStandardNodeMaterial;
  readonly gothicTrim: MeshStandardNodeMaterial;
  readonly gothicBattlement: MeshStandardNodeMaterial;
  readonly gothicIron: MeshStandardNodeMaterial;
  readonly modernLouver: MeshStandardNodeMaterial;
  readonly brickTrim: MeshStandardNodeMaterial;
  readonly canopySteel: MeshStandardNodeMaterial;
  readonly canopyGlass: MeshStandardNodeMaterial;
  readonly parapetCap: MeshStandardNodeMaterial;
  readonly mechLouverBox: MeshStandardNodeMaterial;
  readonly solarPanel: MeshStandardNodeMaterial;
  readonly solarMount: MeshStandardNodeMaterial;
  readonly plaqueFrame: MeshStandardNodeMaterial;
  readonly sconceBody: MeshStandardNodeMaterial;
  readonly sconceGlow: MeshStandardNodeMaterial;
  readonly uplightWash: MeshBasicNodeMaterial;
  readonly textures: readonly Texture[];
  update(env: EnvironmentPort, nightFactor: number): void;
  dispose(): void;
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

function makeFallbackTexture(r: number, g: number, b: number, a = 255): DataTexture {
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

/** Procedural photovoltaic solar cell grid texture (0 external bytes). */
function createSolarTexture(): Texture {
  const pair = createCanvas2D(256, 256);
  if (!pair) return makeFallbackTexture(28, 44, 72);
  const { canvas, ctx } = pair;

  // Deep photovoltaic blue-slate base
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#162540');
  grad.addColorStop(0.5, '#1d3154');
  grad.addColorStop(1, '#132038');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle cell grid lines + silver busbars
  const cols = 6;
  const rows = 10;
  const cw = 256 / cols;
  const ch = 256 / rows;
  ctx.strokeStyle = 'rgba(180, 204, 232, 0.42)';
  ctx.lineWidth = 2;
  for (let c = 0; c <= cols; c++) {
    ctx.beginPath();
    ctx.moveTo(c * cw, 0);
    ctx.lineTo(c * cw, 256);
    ctx.stroke();
  }
  for (let r = 0; r <= rows; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * ch);
    ctx.lineTo(256, r * ch);
    ctx.stroke();
  }

  // Thin metallic busbar filaments inside each column
  ctx.strokeStyle = 'rgba(210, 224, 240, 0.18)';
  ctx.lineWidth = 1;
  for (let c = 0; c < cols; c++) {
    const x1 = c * cw + cw * 0.33;
    const x2 = c * cw + cw * 0.67;
    ctx.beginPath();
    ctx.moveTo(x1, 0);
    ctx.lineTo(x1, 256);
    ctx.moveTo(x2, 0);
    ctx.lineTo(x2, 256);
    ctx.stroke();
  }

  // Outer anodized aluminum frame border
  ctx.strokeStyle = '#9aa4ad';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 248);

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural slatted mechanical room louver texture (0 external bytes). */
function createMechLouverTexture(): Texture {
  const pair = createCanvas2D(128, 128);
  if (!pair) return makeFallbackTexture(138, 144, 150);
  const { canvas, ctx } = pair;

  ctx.fillStyle = '#8b9298';
  ctx.fillRect(0, 0, 128, 128);

  for (let y = 0; y < 128; y += 8) {
    ctx.fillStyle = '#3d4349';
    ctx.fillRect(0, y, 128, 3);
    ctx.fillStyle = '#aeb5bc';
    ctx.fillRect(0, y + 3, 128, 2);
  }
  // Vertical louver mullions
  ctx.fillStyle = '#6c7379';
  ctx.fillRect(0, 0, 4, 128);
  ctx.fillRect(62, 0, 4, 128);
  ctx.fillRect(124, 0, 4, 128);

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates all shared PBR and emissive materials for campus_arch_detail.
 * Strictly zero external asset files; all textures are procedural canvas/data textures.
 */
export function createArchMaterials(): ArchMaterials {
  const wet = uniform(0);
  const night = uniform(0);
  const textures: Texture[] = [];
  const allMaterials: (MeshStandardNodeMaterial | MeshBasicNodeMaterial)[] = [];

  const registerMat = <T extends MeshStandardNodeMaterial | MeshBasicNodeMaterial>(m: T): T => {
    allMaterials.push(m);
    return m;
  };

  const makeStoneMat = (name: string, baseHex: number, roughness: number, grainStrength: number): MeshStandardNodeMaterial => {
    const m = registerMat(new MeshStandardNodeMaterial({ color: baseHex, roughness, metalness: 0.04 }));
    m.name = 'campus_arch_detail/' + name;
    const p = positionWorld as N;
    const fine = (mx_noise_float(p.mul(7.5)) as N).mul(grainStrength);
    const macro = (mx_noise_float(p.mul(0.85)) as N).mul(grainStrength * 0.8);
    const c = new Color(baseHex);
    const base = vec3(c.r, c.g, c.b);
    const weathered = base.mul(float(1).add(fine).add(macro)).mul(mix(float(1), float(0.76), wet));
    m.colorNode = weathered as N;
    m.roughnessNode = mix(float(roughness), float(0.38), wet.mul(0.75)) as N;
    return m;
  };

  // 1-4: Gothic stonework & wrought iron
  const gothicGranite = makeStoneMat('gothic_granite', 0xc9c2b4, 0.88, 0.09);
  const gothicTrim = makeStoneMat('gothic_trim', 0xd9d2c4, 0.84, 0.07);
  const gothicBattlement = makeStoneMat('gothic_battlement', 0xc2bbb0, 0.9, 0.1);
  const gothicIron = registerMat(new MeshStandardNodeMaterial({ color: 0x26292b, roughness: 0.48, metalness: 0.65 }));
  gothicIron.name = 'campus_arch_detail/gothic_iron';

  // 5-12: Modern & brick details
  const modernLouver = registerMat(new MeshStandardNodeMaterial({ color: 0x8e98a0, roughness: 0.36, metalness: 0.58 }));
  modernLouver.name = 'campus_arch_detail/modern_louver';

  const brickTrim = makeStoneMat('brick_trim', 0xd5ccc0, 0.82, 0.06);

  const canopySteel = registerMat(new MeshStandardNodeMaterial({ color: 0x3b4248, roughness: 0.38, metalness: 0.72 }));
  canopySteel.name = 'campus_arch_detail/canopy_steel';

  const canopyGlass = registerMat(new MeshStandardNodeMaterial({
    color: 0x9fc4d4,
    roughness: 0.08,
    metalness: 0.12,
    transparent: true,
    opacity: 0.42,
    side: DoubleSide,
    depthWrite: false,
  }));
  canopyGlass.name = 'campus_arch_detail/canopy_glass';

  const parapetCap = registerMat(new MeshStandardNodeMaterial({ color: 0x575d62, roughness: 0.44, metalness: 0.52 }));
  parapetCap.name = 'campus_arch_detail/parapet_cap';

  const mechTex = createMechLouverTexture();
  textures.push(mechTex);
  const mechLouverBox = registerMat(new MeshStandardNodeMaterial({
    color: 0xc2c8cc,
    map: mechTex,
    roughness: 0.54,
    metalness: 0.38,
  }));
  mechLouverBox.name = 'campus_arch_detail/mech_louver_box';

  const solarTex = createSolarTexture();
  textures.push(solarTex);
  const solarPanel = registerMat(new MeshStandardNodeMaterial({
    color: 0xffffff,
    map: solarTex,
    roughness: 0.2,
    metalness: 0.45,
  }));
  solarPanel.name = 'campus_arch_detail/solar_panel';

  const solarMount = registerMat(new MeshStandardNodeMaterial({ color: 0x8b9296, roughness: 0.46, metalness: 0.65 }));
  solarMount.name = 'campus_arch_detail/solar_mount';

  // 13: Plaque backing frame (KU antique bronze / carved granite tint via instanceColor)
  const plaqueFrame = registerMat(new MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.35 }));
  plaqueFrame.name = 'campus_arch_detail/plaque_frame';

  // 14-16: Night architectural lighting (0 PointLights; shared emissive + soft additive wash)
  const sconceBody = registerMat(new MeshStandardNodeMaterial({ color: 0x252627, roughness: 0.44, metalness: 0.72 }));
  sconceBody.name = 'campus_arch_detail/sconce_body';

  const sconceGlow = registerMat(new MeshStandardNodeMaterial({
    color: 0xfff2dc,
    emissive: 0xffd28e,
    emissiveIntensity: 0,
    roughness: 0.25,
    metalness: 0.05,
  }));
  sconceGlow.name = 'campus_arch_detail/sconce_glow';
  sconceGlow.emissiveNode = vec3(1.0, 0.8, 0.48).mul(night).mul(2.4) as N;

  const uplightWash = registerMat(new MeshBasicNodeMaterial({
    color: 0xffd9a0,
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
  }));
  uplightWash.name = 'campus_arch_detail/uplight_wash';
  uplightWash.fog = false;

  // Soft upward-expanding cone gradient in UV space (no hard edges, zero texture memory)
  const uCoord = uv() as N;
  const dx = abs(uCoord.x.sub(0.5)).mul(2.0);
  // Narrow bright core at bottom (uv.y=0) widening gently upward toward uv.y=1
  const halfWidth = mix(float(0.32), float(0.95), uCoord.y);
  const horizFade = smoothstep(halfWidth, float(0.0), dx);
  const bottomSoft = smoothstep(float(0.0), float(0.14), uCoord.y);
  const topFade = smoothstep(float(1.0), float(0.12), uCoord.y);
  const beam = horizFade.mul(horizFade).mul(bottomSoft).mul(topFade);
  uplightWash.colorNode = vec3(1.0, 0.84, 0.56) as N;
  uplightWash.opacityNode = beam.mul(night).mul(0.34) as N;

  return {
    gothicGranite,
    gothicTrim,
    gothicBattlement,
    gothicIron,
    modernLouver,
    brickTrim,
    canopySteel,
    canopyGlass,
    parapetCap,
    mechLouverBox,
    solarPanel,
    solarMount,
    plaqueFrame,
    sconceBody,
    sconceGlow,
    uplightWash,
    textures,
    update(env: EnvironmentPort, nightFactor: number): void {
      wet.value = Math.max(0, Math.min(1, env.wetness));
      const clampedNight = Math.max(0, Math.min(1, nightFactor));
      night.value = clampedNight;
      // Keep scalar material properties synchronized for deterministic inspection & fallback renderers.
      sconceGlow.emissiveIntensity = clampedNight * 2.4;
      uplightWash.opacity = clampedNight * 0.34;
    },
    dispose(): void {
      for (const m of allMaterials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}

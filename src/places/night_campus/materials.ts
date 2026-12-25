/**
 * WebGPU-native TSL / standard materials for `night_campus`.
 * Strictly zero PointLights, castShadow = false, and smooth dusk/night opacity & glow uniforms.
 */
import {
  AdditiveBlending,
  DoubleSide,
  MeshBasicNodeMaterial,
  MeshStandardMaterial,
  NormalBlending,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { attribute, exp, float, length, smoothstep, uniform, uv } from 'three/tsl';

export type FloatUniform = ReturnType<typeof uniform<'float'>>;

export interface GlowBulbMaterialBundle {
  readonly material: MeshBasicNodeMaterial;
  readonly intensityUniform: FloatUniform;
  readonly opacityUniform: FloatUniform;
}

export interface AmbientPanelMaterialBundle {
  readonly material: MeshBasicNodeMaterial;
  readonly intensityUniform: FloatUniform;
  readonly opacityUniform: FloatUniform;
}

/** Radial shape of a soft halo: alpha = peakAlpha * exp(-falloff * r^2), with r = 1 at the edge of the sprite. */
export interface SoftHaloProfile {
  readonly falloff: number;
  /** Alpha at the centre of the sprite at full night in dry weather. Rain raises it by up to 15 %. */
  readonly peakAlpha: number;
}

/** Tight, faint glows, so that the lanterns, fireflies and signs behind them stay readable. */
export const STREETLAMP_HALO_PROFILE: SoftHaloProfile = { falloff: 6.0, peakAlpha: 0.15 };
export const FAIRY_HALO_PROFILE: SoftHaloProfile = { falloff: 6.4, peakAlpha: 0.12 };

export interface SoftHaloMaterialBundle {
  readonly material: MeshBasicNodeMaterial;
  readonly opacityUniform: FloatUniform;
  readonly intensityUniform: FloatUniform;
}

export interface NightCampusMaterials {
  readonly wire: MeshStandardMaterial;
  readonly stringBulbs: GlowBulbMaterialBundle;
  readonly stageBulbs: GlowBulbMaterialBundle;
  readonly stagePanels: AmbientPanelMaterialBundle;
  readonly streetlampHalos: SoftHaloMaterialBundle;
  readonly fairyHalos: SoftHaloMaterialBundle;
  dispose(): void;
}

function createGlowBulbMaterial(name: string): GlowBulbMaterialBundle {
  const intensityUniform = uniform(0);
  const opacityUniform = uniform(0);

  const m = new MeshBasicNodeMaterial();
  m.name = name;
  m.transparent = true;
  m.depthWrite = true;
  m.blending = NormalBlending;
  m.fog = false;

  const aColor = attribute('aColor', 'vec3') as unknown as Node<'vec3'>;
  m.colorNode = aColor.mul(intensityUniform) as never;
  m.opacityNode = opacityUniform as never;

  return { material: m, intensityUniform, opacityUniform };
}

function createAmbientPanelMaterial(name: string): AmbientPanelMaterialBundle {
  const intensityUniform = uniform(0);
  const opacityUniform = uniform(0);

  const m = new MeshBasicNodeMaterial();
  m.name = name;
  m.transparent = true;
  m.depthWrite = false;
  m.side = DoubleSide;
  m.blending = NormalBlending;
  m.fog = false;

  // Soft architectural LED wash gradient: bright diffused centre fading gently toward edges.
  const p = uv().sub(0.5).mul(2) as unknown as Node<'vec2'>;
  const edgeX = smoothstep(float(1.0), float(0.72), p.x.abs());
  const edgeY = smoothstep(float(1.0), float(0.65), p.y.abs());
  const coreBoost = float(0.75).add(smoothstep(float(1.0), float(0.0), length(p)).mul(0.55));
  const aColor = attribute('aColor', 'vec3') as unknown as Node<'vec3'>;

  m.colorNode = aColor.mul(coreBoost).mul(intensityUniform) as never;
  m.opacityNode = edgeX.mul(edgeY).mul(opacityUniform).mul(0.88) as never;

  return { material: m, intensityUniform, opacityUniform };
}

function createSoftHaloMaterial(name: string, { falloff, peakAlpha }: SoftHaloProfile): SoftHaloMaterialBundle {
  const opacityUniform = uniform(0);
  const intensityUniform = uniform(0);

  const m = new MeshBasicNodeMaterial();
  m.name = name;
  m.transparent = true;
  m.depthWrite = false;
  m.side = DoubleSide;
  m.blending = AdditiveBlending;
  m.fog = false;

  const p = uv().sub(0.5).mul(2) as unknown as Node<'vec2'>;
  const r = length(p) as unknown as Node<'float'>;
  const gaussian = exp(r.mul(r).mul(float(-falloff))) as unknown as Node<'float'>;
  const edgeMask = smoothstep(float(1.0), float(0.12), r) as unknown as Node<'float'>;
  const aColor = attribute('aColor', 'vec3') as unknown as Node<'vec3'>;

  m.colorNode = aColor.mul(intensityUniform) as never;
  m.opacityNode = gaussian.mul(edgeMask).mul(opacityUniform).mul(float(peakAlpha)) as never;

  return { material: m, opacityUniform, intensityUniform };
}

export function createNightCampusMaterials(): NightCampusMaterials {
  const wire = new MeshStandardMaterial({
    name: 'night_campus.wire_material',
    color: 0x201e1c,
    roughness: 0.78,
    metalness: 0.25,
    transparent: true,
    opacity: 0,
  });

  const stringBulbs = createGlowBulbMaterial('night_campus.string_bulbs_material');
  const stageBulbs = createGlowBulbMaterial('night_campus.stage_festoon_bulbs_material');
  const stagePanels = createAmbientPanelMaterial('night_campus.stage_ambient_panels_material');
  const streetlampHalos = createSoftHaloMaterial('night_campus.streetlamp_halos_material', STREETLAMP_HALO_PROFILE);
  const fairyHalos = createSoftHaloMaterial('night_campus.fairy_glow_halos_material', FAIRY_HALO_PROFILE);

  return {
    wire,
    stringBulbs,
    stageBulbs,
    stagePanels,
    streetlampHalos,
    fairyHalos,
    dispose() {
      wire.dispose();
      stringBulbs.material.dispose();
      stageBulbs.material.dispose();
      stagePanels.material.dispose();
      streetlampHalos.material.dispose();
      fairyHalos.material.dispose();
    },
  };
}

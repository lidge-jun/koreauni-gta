/**
 * Shared Three.js WebGPU / TSL materials for `interior_life`.
 *
 * Strictly zero PointLights: all warmth, cooler lighting, bakery showcase glow,
 * reading desk lamp glow, and karaoke mirrorball/neon color pulses are driven
 * purely through lightweight emissive MeshStandardNodeMaterials.
 */
import { MeshStandardNodeMaterial } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import {
  attribute,
  cos,
  float,
  mix,
  sin,
  texture,
  uniform,
  uv,
  vec3,
} from 'three/tsl';

// TSL node operator expressions use loose typing consistent with campus_arch_detail/materials.ts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface InteriorLifeMaterials {
  readonly staticBoard: MeshStandardNodeMaterial;
  readonly frame: MeshStandardNodeMaterial;
  readonly glow: MeshStandardNodeMaterial;
  readonly glass: MeshStandardNodeMaterial;
  readonly hospitalQueue: MeshStandardNodeMaterial;
  readonly karaokeMirrorball: MeshStandardNodeMaterial;
  readonly karaokeNeon: MeshStandardNodeMaterial;
  readonly nightUniform: { value: number };
  readonly pulseTimeUniform: { value: number };
  updateEnvironment(night: number): void;
  updatePulseTime(seconds: number): void;
  dispose(): void;
}

export function createInteriorLifeMaterials(
  staticAtlas: Texture,
  hospitalQueueTexture: Texture,
): InteriorLifeMaterials {
  const nightUniform = uniform(0);
  const pulseTimeUniform = uniform(0);

  // 1. Static Korean signage atlas boards (1 InstancedMesh draw call across all interiors)
  const staticBoard = new MeshStandardNodeMaterial();
  staticBoard.name = 'interior_life/static_boards';
  const aUvRect: N = attribute('aUvRect', 'vec4');
  const aEmissive: N = attribute('aEmissive', 'vec4');
  const atlasUv: N = uv().mul(aUvRect.zw).add(aUvRect.xy);
  const sampled: N = texture(staticAtlas, atlasUv).rgb;
  staticBoard.colorNode = sampled;
  staticBoard.roughnessNode = float(0.36) as never;
  staticBoard.metalnessNode = float(0.06) as never;
  const nightBoost: N = mix(float(0.82), float(1.38), nightUniform);
  staticBoard.emissiveNode = sampled.mul(aEmissive.rgb).mul(aEmissive.w).mul(nightBoost);

  // 2. Wooden / metallic frames, lamp shades, showcase bases (uses InstancedMesh instanceColor)
  const frame = new MeshStandardNodeMaterial({
    color: 0xffffff,
    roughness: 0.56,
    metalness: 0.24,
  });
  frame.name = 'interior_life/frames';

  // 3. Emissive warm & cool glow bars (pastry cases, CU cooler strips, desk lamps, pharmacy strip)
  const glow = new MeshStandardNodeMaterial();
  glow.name = 'interior_life/glow_strips';
  const aGlow: N = attribute('aGlow', 'vec4');
  glow.colorNode = aGlow.rgb;
  glow.roughnessNode = float(0.18) as never;
  glow.metalnessNode = float(0.04) as never;
  glow.emissiveNode = aGlow.rgb.mul(aGlow.w).mul(mix(float(0.75), float(1.45), nightUniform));

  // 4. Semi-transparent pastry & beverage cooler glass showcase enclosures
  const glass = new MeshStandardNodeMaterial({
    color: 0xfff8ee,
    roughness: 0.09,
    metalness: 0.14,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  glass.name = 'interior_life/showcase_glass';

  // 5. Live clock-synced hospital atrium digital queue screen
  const hospitalQueue = new MeshStandardNodeMaterial();
  hospitalQueue.name = 'interior_life/hospital_queue';
  const queueRgb: N = texture(hospitalQueueTexture, uv()).rgb;
  hospitalQueue.colorNode = queueRgb;
  hospitalQueue.roughnessNode = float(0.22) as never;
  hospitalQueue.metalnessNode = float(0.08) as never;
  hospitalQueue.emissiveNode = queueRgb.mul(mix(float(0.85), float(1.22), nightUniform));

  // 6. Karaoke faceted mirrorball (pure emissive color-sparkle pulse, 0 PointLights)
  const karaokeMirrorball = new MeshStandardNodeMaterial();
  karaokeMirrorball.name = 'interior_life/karaoke_mirrorball';
  const phaseA: N = sin(pulseTimeUniform.mul(1.8)).mul(0.5).add(0.5);
  const phaseB: N = cos(pulseTimeUniform.mul(1.3)).mul(0.5).add(0.5);
  const magenta: N = vec3(1.0, 0.24, 0.84);
  const cyan: N = vec3(0.16, 0.91, 1.0);
  const violet: N = vec3(0.62, 0.34, 1.0);
  const ballTint: N = mix(mix(magenta, cyan, phaseA), violet, phaseB.mul(0.45));
  karaokeMirrorball.colorNode = vec3(0.92, 0.95, 1.0) as never;
  karaokeMirrorball.roughnessNode = float(0.12) as never;
  karaokeMirrorball.metalnessNode = float(0.88) as never;
  karaokeMirrorball.emissiveNode = ballTint.mul(mix(float(1.15), float(1.85), nightUniform));

  // 7. Karaoke ambient neon cove strips (smooth magenta/cyan/violet color pulse, 0 PointLights)
  const karaokeNeon = new MeshStandardNodeMaterial();
  karaokeNeon.name = 'interior_life/karaoke_neon';
  const aNeonPhase: N = attribute('aNeonPhase', 'float');
  const neonWave: N = sin(pulseTimeUniform.mul(2.1).add(aNeonPhase)).mul(0.5).add(0.5);
  const neonWave2: N = cos(pulseTimeUniform.mul(1.45).add(aNeonPhase.mul(1.7))).mul(0.5).add(0.5);
  const neonCol: N = mix(mix(magenta, cyan, neonWave), violet, neonWave2.mul(0.5));
  karaokeNeon.colorNode = neonCol;
  karaokeNeon.roughnessNode = float(0.16) as never;
  karaokeNeon.metalnessNode = float(0.05) as never;
  karaokeNeon.emissiveNode = neonCol.mul(mix(float(1.65), float(2.55), nightUniform));

  const allMaterials = [
    staticBoard,
    frame,
    glow,
    glass,
    hospitalQueue,
    karaokeMirrorball,
    karaokeNeon,
  ];

  return {
    staticBoard,
    frame,
    glow,
    glass,
    hospitalQueue,
    karaokeMirrorball,
    karaokeNeon,
    nightUniform,
    pulseTimeUniform,
    updateEnvironment(night: number) {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(night) ? night : 0));
      nightUniform.value = clamped;
    },
    updatePulseTime(seconds: number) {
      if (Number.isFinite(seconds)) {
        pulseTimeUniform.value = seconds;
      }
    },
    dispose() {
      for (const m of allMaterials) m.dispose();
    },
  };
}

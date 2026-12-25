/** Shaders of 'campus_skies'. Wings beat in the vertex shader, and all outlines and plumage are computed, so the module owns no texture. */
import { AdditiveBlending, DoubleSide, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Vector3 } from 'three/webgpu';
import type { Node, NodeBuilder } from 'three/webgpu';
import {
  abs, atan, attribute, cameraPosition, cos, exp, float, fract, length, max, min, mix, normalLocal, positionGeometry, positionLocal, positionPrevious, positionWorld, sin,
  smoothstep, step, uniform, uv, vec2, vec3,
} from 'three/tsl';
import { SHOULDER_M, WING_M, WRIST } from './geometry.ts';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type Slot = { assign(n: unknown): void };

/** aLook of a bird: beat of the wings (radians), strength of the beat (0..1), PIGEON or MAGPIE, spread of the tail (0..1). */
export const PIGEON = 0, MAGPIE = 1;
/** aLook of a light: FIREFLY or MOTH, and for a moth the beat of its wings (radians). */
export const FIREFLY = 0, MOTH = 1;
/** aLook of a leaf */
export const GINKGO = 0, MAPLE = 1;

export interface SkyMaterials {
  readonly bird: MeshStandardNodeMaterial;
  readonly fly: MeshBasicNodeMaterial;
  readonly leaf: MeshStandardNodeMaterial;
  /** night: 0..1. sun: unit vector towards the sun. */
  update(night: number, sunX: number, sunY: number, sunZ: number): void;
  dispose(): void;
}

const tint = (): V4 => attribute('aTint', 'vec4') as unknown as V4;
const look = (): V4 => attribute('aLook', 'vec4') as unknown as V4;
const part = (): V4 => attribute('aPart', 'vec4') as unknown as V4;
/** -1..1 over the card */
const across = (): V2 => uv().sub(0.5).mul(2) as unknown as V2;
const rgb = (r: number, g: number, b: number): V3 => vec3(r, g, b) as unknown as V3;

/** Bends the bird before three.js places the instance. A positionNode runs after that and could not turn the normals. */
class BirdMaterial extends MeshStandardNodeMaterial {
  override setupPosition(builder: NodeBuilder): Node<'vec3'> {
    const p = part(), l = look(), at = positionGeometry, side = p.x, span = p.y, beat = l.x, power = l.y;
    const isWing = step(0.5, p.w).mul(step(p.w, 1.5)), isTail = step(1.5, p.w);
    // The hand follows the arm a little later. A gliding bird holds its wings slightly raised.
    const arm = sin(beat).mul(power).mul(0.72).add(0.13), hand = arm.add(sin(beat.sub(1.15)).mul(power).mul(0.62)).sub(0.05);
    const inner = min(span, float(WRIST)).mul(WING_M), outer = max(span.sub(WRIST), float(0)).mul(WING_M), angle = mix(arm, hand, smoothstep(WRIST - 0.12, WRIST + 0.12, span));
    // On the way up the hand is drawn back and in.
    const lifted = max(cos(beat.sub(0.6)), float(0)).mul(power), reach = outer.mul(float(1).sub(lifted.mul(0.28)));
    const wing = vec3(
      side.mul(inner.mul(cos(arm)).add(reach.mul(cos(hand))).add(SHOULDER_M)),
      at.y.add(inner.mul(sin(arm))).add(reach.mul(sin(hand))),
      // The wings of a magpie are broader and rounder at the tip.
      at.z.sub(outer.mul(lifted).mul(0.45)).sub(l.z.mul(span).mul(p.z).mul(0.045)),
    );
    // The tail of a magpie is longer than its body.
    const fan = l.w.mul(0.7).add(1), tail = vec3(at.x.mul(mix(fan, fan.mul(0.72), l.z)), at.y, at.z.sub(l.z.mul(p.y).mul(0.15)));
    // The body sinks while the wings go up.
    const bent = mix(mix(at, wing, isWing), tail, isTail).sub(vec3(0, sin(beat).mul(power).mul(0.016), 0));
    (positionLocal as unknown as Slot).assign(bent);
    (normalLocal as unknown as Slot).assign(mix(normalLocal, vec3(side.mul(sin(angle)).negate(), cos(angle), 0), isWing));
    if ((builder as unknown as { needsPreviousData(): boolean }).needsPreviousData()) (positionPrevious as unknown as Slot).assign(bent);
    return super.setupPosition(builder) as Node<'vec3'>;
  }
  override customProgramCacheKey(): string { return super.customProgramCacheKey() + 'campus_skies.bird'; }
}

function createBirdMaterial(day: F): MeshStandardNodeMaterial {
  const m = new BirdMaterial(), p = part(), kind = look().z, at = positionGeometry, span = p.y, chord = p.z;
  m.name = 'campus_skies.soaring_birds';
  m.side = DoubleSide;
  m.metalness = 0;
  m.roughness = 0.62;
  const isWing = step(0.5, p.w).mul(step(p.w, 1.5)), isTail = step(1.5, p.w);
  // Pigeon: slate grey, darker head, green neck, two dark bars on the wing and a dark end of the tail.
  const bars = smoothstep(0.05, 0.02, abs(chord.sub(0.62))).add(smoothstep(0.05, 0.02, abs(chord.sub(0.86)))).mul(step(span, 0.62));
  const greyBody = mix(mix(rgb(0.3, 0.33, 0.38), rgb(0.075, 0.19, 0.14), smoothstep(0.045, 0.075, at.z)), rgb(0.13, 0.15, 0.19), smoothstep(0.09, 0.115, at.z));
  const greyWing = mix(mix(rgb(0.42, 0.45, 0.5), rgb(0.05, 0.055, 0.07), bars), rgb(0.09, 0.1, 0.12), smoothstep(0.72, 0.98, span.add(chord.mul(0.12))));
  const pigeon = mix(mix(greyBody, greyWing, isWing), mix(rgb(0.32, 0.35, 0.4), rgb(0.06, 0.065, 0.08), smoothstep(0.66, 0.78, p.y)), isTail);
  // Magpie: black with a white belly, white shoulders and white hands; blue and green gloss on wing and tail.
  const belly = smoothstep(0.012, -0.006, at.y).mul(smoothstep(0.035, 0.01, at.z)).mul(smoothstep(-0.125, -0.1, at.z));
  const shoulder = smoothstep(0.24, 0.18, span).mul(smoothstep(0.75, 0.6, chord)), fingers = smoothstep(0.5, 0.56, span).mul(smoothstep(0.98, 0.93, span)).mul(smoothstep(0.1, 0.18, chord)).mul(smoothstep(0.94, 0.86, chord));
  const white = rgb(0.78, 0.78, 0.76), pied = mix(mix(rgb(0.014, 0.014, 0.018), white, belly), mix(rgb(0.012, 0.022, 0.05), white, max(shoulder, fingers)), isWing), magpie = mix(pied, mix(rgb(0.012, 0.045, 0.05), rgb(0.02, 0.02, 0.06), p.y), isTail);
  // Dark beak
  const plumage = mix(mix(pigeon, magpie, kind), rgb(0.03, 0.028, 0.025), smoothstep(0.158, 0.166, at.z).mul(float(1).sub(isWing))).mul(tint().rgb);
  m.colorNode = plumage as never;
  // Feathers let some daylight through, otherwise every bird would be a black cut-out from below.
  m.emissiveNode = plumage.mul(day).mul(mix(float(0.1), float(0.24), max(isWing, isTail))) as never;
  return m;
}

function createFlyMaterial(): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial(), t = tint(), l = look(), p = across(), r = length(p);
  m.name = 'campus_skies.lantern_fireflies';
  m.transparent = true;
  m.depthWrite = false;
  m.side = DoubleSide;
  m.blending = AdditiveBlending;
  m.fog = false;
  // Firefly: a small bright core in a soft halo that ends before the edge of the card.
  const glow = exp(r.mul(r).mul(-60)).mul(1.5).add(exp(r.mul(r).mul(-7)).mul(0.34)).mul(smoothstep(1, 0.6, r));
  // Moth: two pairs of rounded wings around a slim body. Beating wings look narrower.
  const open = abs(cos(l.y)).mul(0.8).add(0.2), q = vec2(abs(p.x).div(open), p.y);
  const upper = smoothstep(1, 0.75, length(q.sub(vec2(0.44, 0.2)).div(vec2(0.46, 0.36)))), lower = smoothstep(1, 0.7, length(q.sub(vec2(0.3, -0.3)).div(vec2(0.3, 0.32))));
  const body = smoothstep(1, 0.6, length(p.div(vec2(0.1, 0.46)))), moth = max(max(upper, lower.mul(0.8)).mul(0.55), body.mul(0.8));
  m.colorNode = t.rgb as never;
  m.opacityNode = mix(glow, moth, step(0.5, l.x)).mul(t.a) as never;
  return m;
}

function createLeafMaterial(day: F, sun: V3): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial(), t = tint(), p = across();
  m.name = 'campus_skies.high_leaves';
  m.transparent = true;
  m.depthWrite = false;
  m.side = DoubleSide;
  m.metalness = 0;
  m.roughness = 0.75;
  // Ginkgo: a fan over a thin stalk with a notch in the middle and a wavy rim.
  const f = p.add(vec2(0, 0.45)), turn = atan(f.x, f.y), wide = abs(turn);
  const fan = smoothstep(1.32, 1.24, length(f).add(smoothstep(0.15, 0, wide).mul(0.32)).add(sin(turn.mul(17)).mul(0.02))).mul(smoothstep(1.1, 1, wide));
  // Maple: five pointed lobes that grow shorter towards the stalk. lobe is 1 on a tip and 0 in a notch.
  const q = p.add(vec2(0, 0.22)), angle = abs(atan(q.x, q.y)), lobe = abs(fract(angle.div(1.1).add(0.5)).sub(0.5)).mul(-2).add(1);
  const star = smoothstep(0.05, -0.05, length(q).sub(lobe.pow(1.5).mul(0.66).add(0.42).mul(mix(1.08, 0.62, smoothstep(0.5, 2.5, angle)))));
  const stalk = smoothstep(0.06, 0.025, abs(p.x)).mul(step(p.y, -0.3)).mul(step(-0.96, p.y)), kind = step(0.5, look().x);
  // Veins: fine rays of the fan, or one line along every lobe.
  const veins = mix(sin(turn.mul(46)).mul(0.06), smoothstep(0.9, 1, lobe).mul(-0.14), kind).add(1);
  const colour = t.rgb.mul(veins);
  m.colorNode = colour as never;
  // A leaf between the eye and the sun lights up.
  const through = max(positionWorld.sub(cameraPosition).normalize().dot(sun), 0).pow(5).mul(1.5);
  m.emissiveNode = colour.mul(day).mul(through.add(0.26)) as never;
  m.opacityNode = max(mix(fan, star, kind), stalk).mul(t.a) as never;
  return m;
}

export function createSkyMaterials(): SkyMaterials {
  const day = uniform(1), sun = uniform(new Vector3(0, 1, 0)), bird = createBirdMaterial(day as unknown as F), fly = createFlyMaterial(), leaf = createLeafMaterial(day as unknown as F, sun as unknown as V3);
  return {
    bird, fly, leaf,
    update(night, x, y, z) {
      day.value = 1 - 0.94 * night;
      if (Number.isFinite(x + y + z)) sun.value.set(x, y, z);
    },
    dispose() { for (const m of [bird, fly, leaf]) m.dispose(); },
  };
}

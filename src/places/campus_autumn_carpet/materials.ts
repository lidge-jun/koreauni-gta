/**
 * Shaders of 'campus_autumn_carpet'. Water, wind and time reach both layers through one uniform. There is no picture and no light of its own.
 */
import { DoubleSide, MeshStandardNodeMaterial, Vector4 } from 'three/webgpu';
import type { Node, NodeBuilder } from 'three/webgpu';
import {
  abs, atan, attribute, cos, cross, faceDirection, float, Fn, fract, fwidth, hash, length, max, min, mix, positionGeometry, positionLocal, positionPrevious, positionWorld, sin, smoothstep, step,
  transformNormalToView, uniform, varying, vec2, vec3,
} from 'three/tsl';
import { GINKGO_MIX, linear, MAPLE_MIX } from './geometry.ts';
import { AUTUMN_ORANGE, DRY_BROWN, GINKGO_GOLD, MAPLE_CRIMSON, MODULE_NAME } from './sites.ts';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** Soaked leaves lose this share of their height, their tumbling and their speed. */
export const WET_CALM = 0.96;
/** Share of the light that soaked leaves swallow, and how rough they are, dry and soaked. */
export const WET_DARKENING = 0.42;
export const DRY_ROUGHNESS = 0.88;
export const WET_ROUGHNESS = 0.34;

/** The wind repeats after this time. Everything turns a whole number of times in it, so nobody sees the seam. */
export const WIND_LOOP_S = 60;
/** Turns in one loop. A swirl adds 0, 1 or 2 to its first number, a leaf the same to the others. */
export const TURNS = { orbit: 9, rise: 7, pitch: 17, roll: 13, spin: 5 } as const;
/** Way of the middle of a leaf: radius of the swirl, and lowest and highest height above the ground, metres. */
export const SWIRL = { inner: 0.1, outer: 0.31, low: 0.15, high: 0.45, lying: 0.022 } as const;
/** Greatest lean of a leaf in the air, radians. */
export const TUMBLE = 0.85;

/** Anything that is not a number counts as nothing. */
export const share01 = (v: number | undefined): number => (v !== undefined && v > 0 ? Math.min(1, v) : 0);
/** Angle of the wind clock after another frame. Long pauses count as a tenth of a second, and wet leaves hardly move on. */
export function nextAngle(angle: number, frameDt: number, wet: number): number {
  const dt = frameDt > 0 ? Math.min(0.1, frameDt) : 0;
  const next = angle + (dt / WIND_LOOP_S) * Math.PI * 2 * (1 - WET_CALM * wet);
  return next >= Math.PI * 2 ? next - Math.PI * 2 : next;
}

export interface CarpetMaterials {
  readonly carpet: MeshStandardNodeMaterial;
  readonly wind: MeshStandardNodeMaterial;
  /** x: angle of the wind clock, y: water on the leaves, z: the angle one frame ago. Written in place, because a uniform of one number makes an object each time. */
  readonly air: Vector4;
  /** Place of a corner in the world, as the graphics card works it out. */
  readonly carpetPlace: V3;
  readonly windPlace: V3;
  dispose(): void;
}

/** The place of a corner now. The second one tells the passes that follow movement where it was, or it would seem to fly in from the other leaf. */
const placed = (now: V3, before: V3): V3 => Fn((_: never[], builder: NodeBuilder) => {
  const p = now.toVar();
  if ((builder as unknown as { needsPreviousData(): boolean }).needsPreviousData()) positionPrevious.assign(before as never);
  return p;
})() as unknown as V3;

/** Older leaves of the bed: three layers from the lowest to the highest. Each has squares of its own size and turn, with one leaf in a square. */
const PILE = [{ size: 0.094, turn: 0.35, shade: 0.6 }, { size: 0.108, turn: 1.27, shade: 0.8 }, { size: 0.099, turn: 2.41, shade: 0.98 }] as const;
/** The bed is thick up to the first distance from the middle of its patch and ends at the second, metres. */
const BED_THICK_M = 0.16;
const BED_END_M = 0.34;
/** How far the share of maple leaves in one patch may be from that of its carpet, both ways together. */
export const PATCH_SPREAD = 0.4;
const [GOLD, CRIMSON, ORANGE, BROWN] = [GINKGO_GOLD, MAPLE_CRIMSON, AUTUMN_ORANGE, DRY_BROWN].map((c) => vec3(...linear(c)) as unknown as V3) as [V3, V3, V3, V3];

/**
 * The leaves of the bed, cut out of its plate. Squares and colours follow from the place in the world alone, so the beds of neighbours go on in each
 * other. middle: of the patch. share: of maple leaves. thick: 0..1, how many squares are filled.
 */
function litter(middle: V2, share: F, thick: F): { covered: Node<'bool'>; colour: V3 } {
  // From far away the leaves are finer than the picture. They grow together and take a common colour.
  const far = smoothstep(0.004, 0.02, length(fwidth(positionWorld.xz))) as unknown as F;
  let covered = float(0) as unknown as F;
  let colour = BROWN;
  PILE.forEach(({ size, turn, shade }, n) => {
    const [c, s] = [Math.cos(turn) / size, Math.sin(turn) / size];
    const grid = (p: V2): V2 => vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c))) as unknown as V2;
    const at = grid(positionWorld.xz as unknown as V2);
    const square = at.floor() as unknown as V2;
    // Whole numbers, because the squares are counted in thousands and a sine of that would repeat.
    const id = square.x.add(30_000).toUint().add(square.y.add(30_000).toUint().mul(65_537)).add(n * 40_503);
    const some = (k: number): F => hash(id.add(k * 7_919)) as unknown as F;
    const own = square.add(0.5).add(vec2(some(1), some(2)).sub(0.5).mul(0.2)) as unknown as V2;
    const filled = step(some(3), smoothstep(BED_THICK_M, BED_END_M, length(own.sub(grid(middle))).mul(size)).oneMinus().mul(thick)) as unknown as F;
    // The leaf in its square, turned, with its stalk towards -y.
    const spin = some(4).mul(Math.PI * 2);
    const d = at.sub(own).mul(1.28);
    const q = vec2(d.x.mul(cos(spin)).sub(d.y.mul(sin(spin))), d.x.mul(sin(spin)).add(d.y.mul(cos(spin)))) as unknown as V2;
    const isMaple = step(some(5), share) as unknown as F;
    // Ginkgo: a fan round its foot with a notch. Maple: five points, the upper ones longer.
    const foot = q.add(vec2(0, 0.3)) as unknown as V2;
    const reach = length(foot) as unknown as F;
    const side = abs(atan(foot.x, foot.y)) as unknown as F;
    const fan = min(float(0.68).sub(smoothstep(0, 0.3, side).oneMinus().mul(0.16)).sub(reach), float(1).sub(side).mul(reach)) as unknown as F;
    const round = atan(q.x, q.y) as unknown as F;
    const point = abs(fract(round.mul(5 / (Math.PI * 2))).mul(2).sub(1)) as unknown as F;
    const star = mix(float(0.16), float(0.56), point.pow(1.8)).mul(cos(round).mul(0.2).add(0.8)).sub(length(q)) as unknown as F;
    const here = filled.mul(step(0, mix(fan, star, isMaple).add(far.mul(0.3)))) as unknown as F;
    const u = some(6);
    const tint = mix(
      mix(mix(GOLD, ORANGE, step(GINKGO_MIX.main, u)), BROWN, step(GINKGO_MIX.orange, u)),
      mix(mix(CRIMSON, ORANGE, step(MAPLE_MIX.main, u)), BROWN, step(MAPLE_MIX.orange, u)),
      isMaple,
    );
    const light = some(7).mul(0.3).add(0.7).mul(mix(reach.mul(0.45).add(0.72), length(q).mul(0.8).add(0.68), isMaple)).mul(shade);
    colour = mix(colour, tint.mul(light), here) as unknown as V3;
    covered = max(covered, here) as unknown as F;
  });
  const common = mix(mix(GOLD, BROWN, 0.3), mix(CRIMSON, ORANGE, 0.25), share).mul(0.72);
  return { covered: covered.greaterThan(0.5) as unknown as Node<'bool'>, colour: mix(colour, common, far.mul(0.6)) as unknown as V3 };
}

export function createMaterials(): CarpetMaterials {
  const air = new Vector4();
  const { x: angle, y: wet, z: angleBefore } = uniform(air).setName('autumnCarpetAir') as unknown as { x: F; y: F; z: F };

  // aAcross and aAlong: the x and z direction of the ground. In w the share of maple leaves, and the thickness of the bed or the seed.
  const across = attribute('aAcross', 'vec4') as unknown as V4;
  const along = attribute('aAlong', 'vec4') as unknown as V4;
  const up = cross(along.xyz as never, across.xyz as never).normalize() as unknown as V3;
  const toMaple = attribute('aMaple', 'vec3') as unknown as V3;
  const ginkgoTint = attribute('aGinkgoTint', 'vec4') as unknown as V4;
  const mapleTint = attribute('aMapleTint', 'vec3') as unknown as V3;
  /** From a direction on the ground to the world. */
  const laid = (v: V3): V3 => across.xyz.mul(v.x).add(up.mul(v.y)).add(along.xyz.mul(v.z)) as unknown as V3;
  const isBed = step(1.5, ginkgoTint.w) as unknown as F;

  const surface = (m: MeshStandardNodeMaterial, tint: V3): void => {
    // Water fills the leaf: it swallows light, the more the darker the colour is already, and lies on it as a film.
    m.colorNode = tint.mul(mix(vec3(1), tint.add(0.35).clamp(0, 1), wet.mul(0.5))).mul(float(1).sub(wet.mul(WET_DARKENING))) as never;
    m.roughnessNode = mix(float(DRY_ROUGHNESS), float(WET_ROUGHNESS), wet) as never;
  };

  // ---- the leaves on the ground

  const carpet = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.carpet', metalness: 0 });
  // Two centimetres are less than the depth buffer tells apart from far away.
  carpet.polygonOffset = true;
  carpet.polygonOffsetFactor = -1;
  carpet.polygonOffsetUnits = -1;
  const flat = positionGeometry as unknown as V3;
  // The share of the whole carpet comes before the point, that of the patch is spread round it by what comes after.
  const siteShare = across.w.floor().div(100) as unknown as F;
  const isMapleHere = step(ginkgoTint.w, siteShare.add(across.w.fract().sub(0.5).mul(PATCH_SPREAD))).mul(float(1).sub(isBed)) as unknown as F;
  const carpetPlace = (positionLocal as unknown as V3).add(laid(toMaple.mul(isMapleHere) as unknown as V3)) as unknown as V3;
  carpet.positionNode = placed(carpetPlace, carpetPlace) as never;
  const leaf = varying(mix(ginkgoTint.xyz, mapleTint, isMapleHere)) as unknown as V3;
  const bed = varying(isBed).greaterThan(0.5);
  const middle = varying((positionLocal as unknown as V3).sub(laid(flat)).xz) as unknown as V2;
  const pile = litter(middle, varying(siteShare) as unknown as F, varying(along.w) as unknown as F);
  carpet.maskNode = bed.not().or(pile.covered) as never;
  surface(carpet, bed.select(pile.colour, leaf) as unknown as V3);

  // ---- the leaves in the wind

  const wind = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.wind', metalness: 0, side: DoubleSide });
  const isMaple = step(ginkgoTint.w, across.w) as unknown as F;
  // The seed of a leaf: the whole part counts its swirl, the fraction is its own.
  const swirl = along.w.floor() as unknown as F;
  const own = along.w.fract() as unknown as F;
  const some = (k: number): F => fract(own.mul(k)) as unknown as F;
  const few = (v: F): F => v.mul(3).floor() as unknown as F;
  const TAU = Math.PI * 2;
  const calm = float(1).sub(wet.mul(WET_CALM)) as unknown as F;
  const shape = flat.add(toMaple.mul(isMaple)) as unknown as V3;
  /** Turns a direction of the leaf as it tumbles: it leans two ways and spins. */
  const tumbled = (v: V3, clock: F): V3 => {
    const pitch = sin(clock.mul(few(some(5.3)).add(TURNS.pitch)).add(own.mul(TAU))).mul(calm).mul(TUMBLE);
    const roll = sin(clock.mul(few(some(9.1)).add(TURNS.roll)).add(some(3.7).mul(TAU))).mul(calm).mul(TUMBLE);
    const spin = clock.mul(few(some(6.7)).add(TURNS.spin)).add(some(17.3).mul(TAU));
    const [y1, z1] = [v.y.mul(cos(pitch)).sub(v.z.mul(sin(pitch))), v.y.mul(sin(pitch)).add(v.z.mul(cos(pitch)))];
    const [x2, y2] = [v.x.mul(cos(roll)).sub(y1.mul(sin(roll))), v.x.mul(sin(roll)).add(y1.mul(cos(roll)))];
    return vec3(x2.mul(cos(spin)).add(z1.mul(sin(spin))), y2, z1.mul(cos(spin)).sub(x2.mul(sin(spin)))) as unknown as V3;
  };
  const flown = (clock: F): V3 => {
    const turn = clock.mul(few(fract(swirl.mul(0.381)) as unknown as F).add(TURNS.orbit)).add(own.mul(TAU));
    const radius = mix(float(SWIRL.inner), float(SWIRL.outer), some(7.9));
    const rise = sin(clock.mul(few(some(2.3)).add(TURNS.rise)).add(some(13.1).mul(TAU))).mul(0.5).add(0.5);
    const height = mix(float(SWIRL.lying), mix(float(SWIRL.low), float(SWIRL.high), rise), calm);
    return vec3(cos(turn).mul(radius), height, sin(turn).mul(radius)).add(tumbled(shape, clock)) as unknown as V3;
  };
  // Where the instance stands, without the corner itself.
  const foot = (positionLocal as unknown as V3).sub(laid(flat)) as unknown as V3;
  const windPlace = foot.add(laid(flown(angle))) as unknown as V3;
  wind.positionNode = placed(windPlace, foot.add(laid(flown(angleBefore))) as unknown as V3) as never;
  const lean = laid(tumbled(attribute('normal', 'vec3') as unknown as V3, angle));
  // Which side is seen is known only to the fragment shader, so that comes after the varying.
  wind.normalNode = transformNormalToView(lean.normalize() as never).toVarying().normalize().mul(faceDirection) as never;
  surface(wind, varying(mix(ginkgoTint.xyz, mapleTint, isMaple).mul(some(4.1).mul(0.25).add(0.85))) as unknown as V3);

  return { carpet, wind, air, carpetPlace, windPlace, dispose() { carpet.dispose(); wind.dispose(); } };
}

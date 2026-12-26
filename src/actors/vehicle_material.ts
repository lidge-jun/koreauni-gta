import { MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, StorageBufferAttribute } from 'three/webgpu';
import type { BufferGeometry, Material, Node, Texture } from 'three/webgpu';
import { Fn, If, attribute, float, interleavedGradientNoise, mix, mx_noise_float, normalGeometry, normalLocal, normalMap, normalView, normalViewGeometry, positionGeometry, positionPrevious, positionView, positionViewDirection, screenCoordinate, smoothstep, storage, texture, uniform, uv, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { setVertex } from './vertex.ts';
import { Coat, Joint, Lamp } from './vehicle_model.ts';
import type { Bucket, VehicleModel } from './vehicle_model.ts';

/**
 * vec4 values per vehicle: 0 place and door opening, 1 turn, 2 front spin, rear spin, steering, stand, 3 springs front left, front right,
 * rear left, rear right, 4 to 7 the same one frame earlier, 8 head, tail, brake, reverse, 9 signal left, signal right, beacon, wet,
 * 10 paint and dirt, 11 second paint, and 1 while somebody drives it.
 */
export const CAR_REC = 12;
type F = Node<'float'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>; type U = Node<'uint'>;
const set = (to: unknown, v: unknown): void => { (to as { assign(n: unknown): void }).assign(v); };
const LIGHT = { head: vec3(1, 0.93, 0.8), day: vec3(0.92, 0.96, 1), red: vec3(1, 0.02, 0.012), amber: vec3(1, 0.32, 0.01), white: vec3(1, 1, 1), blue: vec3(0.03, 0.13, 1), sign: vec3(1, 0.74, 0.34) };
/** Hash without a table, 0..1, for points on a grid. */
const grit = (p: V3): F => { const q = p.mul(vec3(0.1031, 0.103, 0.0973)).fract().toVar(), r = q.add(q.dot(q.yzx.add(33.33))).toVar(); return r.x.add(r.y).mul(r.z).fract() as unknown as F; };
/**
 * Rain that stands on wax and glass: round beads on a grid of 14 mm, each with its own place and size, seen from less than five metres.
 * Returns how the surface leans there, in view space, and nothing between the beads.
 */
const beads = (wet: F, n: V3): V3 => Fn(() => {
  // The two axes of the panel: the one the surface looks along is left out.
  const p = positionGeometry as unknown as V3, g = normalGeometry.abs(), flat = g.y.greaterThan(g.x.max(g.z)).select(p.xz, g.x.greaterThan(g.z).select(p.zy, p.xy)).div(0.014).toVar(), cell = flat.floor().toVar(), a = grit(vec3(cell, 1) as unknown as V3).toVar(), b = grit(vec3(cell, 7) as unknown as V3).toVar(), at = flat.fract().sub(0.5).sub(vec2(a, b).sub(0.5).mul(0.5)).toVar();
  const size = a.mul(b).mul(0.34).add(0.08), d = at.length().div(size).toVar(), inside = smoothstep(1, 0.8, d).mul(b.greaterThan(0.35).select(1, 0)).mul(wet).mul(smoothstep(5, 2, positionView.z.negate()));
  // The lean of a bead in screen axes, from how the grid runs across the picture.
  const x = flat.dFdx(), y = flat.dFdy(), lean = vec2(at.dot(x), at.dot(y).negate()).div(x.length().add(y.length()).max(1e-5)).div(size);
  return n.add(vec3(lean.mul(inside).mul(0.9), 0)).normalize();
})() as unknown as V3;

interface Part { model: VehicleModel; bucket: Bucket }
/** Which vehicle a mesh belongs to, by a list of corners that the visible mesh and the one for the shadow share. */
const parts = new WeakMap<object, Part>();
const partOf = (o: { geometry?: BufferGeometry }): Part | undefined => parts.get(o.geometry?.getAttribute('aPivot') ?? parts);
/** Materials in use, by the records they read and by what makes their shaders differ. */
const shared = new WeakMap<StorageBufferAttribute, Map<string, MeshStandardNodeMaterial>>();
/** What a shader and its sampler fix about a picture. */
const kindOf = (t: Texture | null): string => (t ? [t.colorSpace, t.type, t.format, t.magFilter, t.minFilter, t.wrapS, t.wrapT, t.anisotropy, t.channel, t.flipY, (t as { isCompressedTexture?: boolean }).isCompressedTexture === true].join(' ') : '');
/** Vehicles whose shaders are the same text have the same kind. */
export const kindOfPart = (b: Bucket, level: number, far: boolean): string => [level === 0, far, b.glass, b.coat && !far, kindOf(b.map), far ? '' : kindOf(b.normalMap), kindOf(b.surfaceMap)].join('|');
/**
 * level: 0 is the finest, the only one with drops and grain. far: the coarsest, without clear coat and small pictures.
 * three.js writes the shaders of every material anew, also when they come out the same. Each part of each vehicle had a material of its own, so all
 * parts of one kind wear one material here, which asks the mesh that is drawn for its measures and pictures.
 */
export function vehicleMaterial(record: StorageBufferAttribute, model: VehicleModel, b: Bucket, level: number, far: boolean, dent = false): MeshStandardNodeMaterial {
  parts.set(b.geometry.getAttribute('aPivot'), { model, bucket: b }); const kind = kindOfPart(b, level, far) + (dent ? '|d' : ''); let all = shared.get(record); if (!all) shared.set(record, all = new Map()); const old = all.get(kind); if (old) return old;
  const made = write(record, model, b, level, far), list = all, gone = (): void => { made.removeEventListener('dispose', gone); if (list.get(kind) === made) list.delete(kind); }; (made as Material).addEventListener('dispose', gone); all.set(kind, made); return made;
}
type Asked<T> = { onObjectUpdate(f: (e: { object: { geometry?: BufferGeometry } }) => T | undefined): unknown };
/** A value that each vehicle has for itself. */
const own = <T>(first: T, of: (p: Part) => T): unknown => (uniform(first as never) as unknown as Asked<T>).onObjectUpdate(({ object }) => { const p = partOf(object); return p && of(p); });
const picture = (first: Texture, of: (b: Bucket) => Texture | null): V4 => (texture(first, uv()) as unknown as Asked<Texture>).onObjectUpdate(({ object }) => { const p = partOf(object); return (p && of(p.bucket)) ?? undefined; }) as V4;
function write(record: StorageBufferAttribute, model: VehicleModel, b: Bucket, level: number, far: boolean): MeshStandardNodeMaterial {
  const m = b.coat && !far ? new MeshPhysicalNodeMaterial() : new MeshStandardNodeMaterial(), rec = storage(record, 'vec4').toReadOnly(), forkPivot = own(model.fork.pivot, (p) => p.model.fork.pivot), forkAxis = own(model.fork.axis, (p) => p.model.fork.axis), wheelPivot = own(model.steering.pivot, (p) => p.model.steering.pivot), wheelAxis = own(model.steering.axis, (p) => p.model.steering.axis);
  const radius = own(model.wheelRadius, (p) => p.model.wheelRadius) as F, axle = own(model.wheelBase / 2, (p) => p.model.wheelBase / 2) as F, /** 1 where the daytime lights blink for lack of others */ dayBlinks = own(model.spots.frontSignals ? 0 : 1, (p) => (p.model.spots.frontSignals ? 0 : 1)) as F;
  const lampA = varyingProperty('vec4', 'vCarLampA') as unknown as V4, lampB = varyingProperty('vec4', 'vCarLampB') as unknown as V4, paint = varyingProperty('vec4', 'vCarPaint') as unknown as V4, face = varyingProperty('vec4', 'vCarFace') as unknown as V4, fade = varyingProperty('vec3', 'vCarFade') as unknown as { x: F; y: F; z: F }, near = level === 0;
  setVertex(m, (builder) => {
    const word = attribute('aSlot', 'uint') as unknown as U, at = word.bitAnd(0xffff).mul(CAR_REC).toVar(), part = attribute('aPart', 'uvec4') as unknown as { x: U; y: U; z: U }, pivot = attribute('aPivot', 'vec3') as unknown as V3, joint = part.x, now = vec3(0).toVar(), then = vec3(0).toVar();
    set(lampA, rec.element(at.add(8))); set(lampB, rec.element(at.add(9))); const first = (rec.element(at.add(10)) as unknown as V4).toVar(); set(paint, vec4(part.z.equal(Coat.Paint2).select((rec.element(at.add(11)) as unknown as V4).rgb as never, first.rgb as never) as never, first.w as never)); set(face, vec4(float(part.y), float(part.z), positionGeometry.x as never, positionGeometry.z as never)); set(fade, vec4(float(word.shiftRight(16).bitAnd(255)).div(255), float(word.shiftRight(24).bitAnd(1)), (rec.element(at.add(11)) as unknown as V4).w as never, 0).xyz);
    const about = (v: V3, axis: V3, angle: F): V3 => { const c = angle.cos(), s = angle.sin(); return v.mul(c).add(axis.cross(v).mul(s)).add(axis.mul(axis.dot(v)).mul(c.oneMinus())) as unknown as V3; };
    const run = (o: number, out: unknown, outNormal: unknown): void => {
      const place = (rec.element(at.add(o)) as unknown as V4).toVar(), q = (rec.element(at.add(o + 1)) as unknown as V4).toVar(), move = (rec.element(at.add(o + 2)) as unknown as V4).toVar(), spring = (rec.element(at.add(o + 3)) as unknown as V4).toVar(), p = vec3(positionGeometry as never).toVar(), g = vec3(attribute('normal', 'vec3') as never).toVar(), X = vec3(1, 0, 0) as unknown as V3, Y = vec3(0, 1, 0) as unknown as V3;
      const both = (center: V3, axis: V3, angle: F): void => { p.assign(about(p.sub(center) as unknown as V3, axis, angle).add(center) as never); if (outNormal) g.assign(about(g as unknown as V3, axis, angle) as never); };
      If(joint.greaterThan(0), () => {
        If(joint.lessThanEqual(Joint.ForkWheel), () => {
          // Forward rolling turns the top of the wheel to -z.
          both(pivot, X, joint.equal(Joint.Wheel).select(move.y, move.x).negate() as unknown as F);
          If(joint.equal(Joint.SteeredWheel), () => { both(pivot, Y, move.z as unknown as F); });
          p.y.addAssign(pivot.z.lessThan(0).select(pivot.x.lessThan(0.001).select(spring.x, spring.y), pivot.x.lessThan(0.001).select(spring.z, spring.w)) as never);
        });
        If(joint.equal(Joint.Fork).or(joint.equal(Joint.ForkWheel)), () => { both(forkPivot as unknown as V3, forkAxis as unknown as V3, move.z as unknown as F); });
        If(joint.equal(Joint.SteeringWheel), () => { both(wheelPivot as unknown as V3, wheelAxis as unknown as V3, move.z.mul(9) as unknown as F); });
        // The driver door swings out to -x. Both leaves on the right of a bus fold inward, about opposite edges.
        If(joint.equal(Joint.DoorLeft).or(joint.equal(Joint.BusDoorFront)), () => { both(pivot, Y, place.w.negate() as unknown as F); });
        If(joint.equal(Joint.BusDoorRear), () => { both(pivot, Y, place.w as unknown as F); });
        If(joint.equal(Joint.Stand), () => { both(pivot, X, move.w as unknown as F); });
      });
      const turn = (v: V3): V3 => { const u = q.xyz.cross(v).add(v.mul(q.w)); return v.add(q.xyz.cross(u).mul(2)) as unknown as V3; };
      set(out, turn(p as unknown as V3).add(place.xyz)); if (outNormal) set(outNormal, turn(g as unknown as V3).normalize());
    };
    run(0, now, normalLocal); if (builder.needsPreviousData()) { run(4, then, null); set(positionPrevious, then); }
    return now;
  });

  const base = attribute('aBase', 'vec4') as unknown as V4, surface = attribute('aSurface', 'vec4') as unknown as V4, fixed = base.rgb.mul(base.rgb), map = b.map ? picture(b.map, (q) => q.map) : null, kind = face.x, isPaint = face.y.greaterThan(0.5), eq = (v: number) => kind.greaterThan(v - 0.5).and(kind.lessThan(v + 0.5));
  // Vehicle pictures hold a neutral tint in rgb and the share of clean paint in alpha; dirt keeps its own colour on dark cars.
  const dirt = vec3(0.147, 0.122, 0.1), wet = lampB.w, facing = normalView.dot(positionViewDirection).clamp().toVar(), body = positionGeometry as unknown as V3;
  // Road dirt sits low and behind the wheels, thrown up in tongues and not up to a line.
  const wheel = (z: unknown): F => smoothstep(2.1, 1.1, vec2(body.z.sub(z as F), body.y.sub(radius)).length().div(radius)) as unknown as F, patchy = near ? (mx_noise_float(body.mul(vec3(3, 7, 3))).mul(0.55).add(0.75).clamp(0, 1.3) as unknown as F) : float(0.75);
  const low = smoothstep(0.12, 0.62, body.y).oneMinus().mul(0.55).add(near ? wheel(axle.negate()).max(wheel(axle)).mul(0.4) : 0).mul(patchy).mul(paint.w).clamp(0, 0.75).toVar();
  // Metal flakes: paint turns darker at a flat angle, and from close by single flakes catch the light.
  const flake = near ? (grit(body.mul(900).floor() as unknown as V3).sub(0.5).mul(smoothstep(2.6, 0.8, positionView.z.negate())).mul(0.18).add(1) as unknown as F) : float(1), coloured = far ? paint.rgb : paint.rgb.mul(mix(float(0.66), float(1.06), facing.sqrt())).mul(flake);
  const painted = map ? mix(dirt, coloured.mul(map.rgb), map.a) : coloured, plain = map ? fixed.mul(map.rgb) : fixed;
  m.colorNode = mix(isPaint.select(painted, plain), dirt.mul(float(1).sub(wet.mul(0.45))), b.glass ? float(0) : low).mul(isPaint.select(float(1).sub(wet.mul(0.1)), float(1).sub(wet.mul(0.3)))) as never;
  const orm = b.surfaceMap ? picture(b.surfaceMap, (q) => q.surfaceMap) : null; m.roughnessNode = (orm ? surface.x.mul(orm.g) : surface.x).mul(float(1).sub(wet.mul(0.45))).add(low.mul(0.3).mul(float(1).sub(wet.mul(0.6)))).clamp(0.03, 1) as never; m.metalnessNode = (orm ? surface.y.mul(orm.b) : surface.y).mul(float(1).sub(low)) as never;
  if (m instanceof MeshPhysicalNodeMaterial) {
    m.clearcoatNode = surface.z.mul(float(1).sub(low.mul(float(1).sub(wet.mul(0.5))))) as never; m.clearcoatRoughnessNode = (orm ? float(0.09).mul(orm.g).add(0.012) : float(0.035)).mul(float(1).sub(wet.mul(0.5))) as never; m.clearcoat = 1;
    if (near) m.clearcoatNormalNode = beads(wet as unknown as F, normalView as unknown as V3) as never;
  }
  if (b.glass && near) m.normalNode = beads(wet as unknown as F, normalViewGeometry as unknown as V3) as never;
  if (b.normalMap && !far) m.normalNode = normalMap(picture(b.normalMap, (q) => q.normalMap) as never) as never;
  const outer = smoothstep(0.52, 0.6, face.z.abs()), left = face.z.lessThan(0), on = (v: number, light: unknown): V3 => eq(v).select(light as never, vec3(0)) as unknown as V3, lit = [
    on(Lamp.Head, LIGHT.head.mul(lampA.x.mul(26).add(0.25))), on(Lamp.Day, mix(LIGHT.day.mul(fade.z.mul(5).add(0.3)), LIGHT.amber.mul(8), outer.mul(left.select(lampB.x, lampB.y)).mul(dayBlinks))), on(Lamp.Tail, LIGHT.red.mul(lampA.y.mul(2.2).add(0.05))), on(Lamp.Brake, LIGHT.red.mul(lampA.z.mul(8).add(lampA.y.mul(0.5)).add(0.03))),
    on(Lamp.TailBrake, mix(LIGHT.red.mul(lampA.z.mul(7).add(lampA.y.mul(1.7)).add(0.06)), LIGHT.amber.mul(8), outer.mul(left.select(lampB.x, lampB.y)))), on(Lamp.SignalLeft, LIGHT.amber.mul(lampB.x.mul(9))), on(Lamp.SignalRight, LIGHT.amber.mul(lampB.y.mul(9))), on(Lamp.Reverse, LIGHT.white.mul(lampA.w.mul(9))),
    on(Lamp.Beacon, left.select(LIGHT.red, LIGHT.blue).mul(left.select(lampB.z.max(0), lampB.z.negate().max(0))).mul(15)), on(Lamp.Sign, LIGHT.sign.mul(lampA.y.mul(3.2).add(0.12))), on(Lamp.Screen, (map ? map.rgb : vec3(0.5)).mul(1.2)),
  ];
  m.emissiveNode = lit.reduce((p, q) => p.add(q) as unknown as V3) as never;
  if (b.glass) { m.transparent = true; m.depthWrite = false; m.opacityNode = (map ? base.a.mul(map.a) : mix(base.a, float(1), facing.oneMinus().pow2().pow2().mul(0.8))).mul(fade.y.greaterThan(0.5).select(fade.x.oneMinus(), fade.x)) as never; m.side = 0; } else { const noise = interleavedGradientNoise(screenCoordinate as never) as unknown as F; m.maskNode = fade.y.greaterThan(0.5).select(noise.greaterThanEqual(fade.x), noise.lessThan(fade.x)) as never; m.maskShadowNode = noise.greaterThanEqual(0) as never; }
  return m;
}

import { StorageBufferAttribute } from 'three/webgpu';
import type { DataArrayTexture, DataTexture, Node, Texture } from 'three/webgpu';
import { If, attribute, float, hash, interleavedGradientNoise, int, ivec2, mix, normalLocal, positionGeometry, positionPrevious, screenCoordinate, smoothstep, storage, texture, uint, uniform, varyingProperty, vec3, vec4, vertexIndex } from 'three/tsl';
import { LOOK } from './look_size.ts';
import { DYES_AT, Dye } from './person_model.ts';
import type { FaceShapes } from './person_model.ts';
import { BodyMaterial, Kind, QUILTED, dressMaterial } from './surface.ts';
import { setVertex } from './vertex.ts';

/** vec4 values per person: place and scale, turn, first move, second move, then the same four of the frame before. */
export const REC = 8;
/* The typings of storage nodes and assignments are looser than the language really is. */
type F = Node<'float'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>; type U = Node<'uint'>;

export interface CrowdBuffers { readonly record: StorageBufferAttribute; readonly look: StorageBufferAttribute; /** skinning matrices of people whose joints are computed one by one, two blocks: now and one frame earlier */ readonly live: StorageBufferAttribute; readonly liveStride: number }
export const createBuffers = (people: number, live: number, bones: number): CrowdBuffers => ({ record: new StorageBufferAttribute(new Float32Array(people * REC * 4), 4), look: new StorageBufferAttribute(new Uint32Array(people * LOOK), 1), live: new StorageBufferAttribute(new Float32Array(live * 2 * bones * 12), 4), liveStride: bones * 3 });
/** Seconds, for the lids. */
export const crowdTime = uniform(0);
export interface Pictures { readonly colour: Texture; readonly surface: Texture; readonly fabrics: DataArrayTexture }

/**
 * One material for a level of detail. poses: skinning matrices of all moves, one row per frame, three texels per bone.
 * influences: joints read per vertex. fine: normal map, cloth and soft light. faces: other faces and closed lids, or null.
 */
export function crowdMaterial(b: CrowdBuffers, poses: DataTexture, pictures: Pictures, influences: 1 | 2 | 4, fine: boolean, faces: FaceShapes | null): BodyMaterial {
  const m = new BodyMaterial(), rec = storage(b.record, 'vec4').toReadOnly(), look = storage(b.look, 'uint').toReadOnly(), live = storage(b.live, 'vec4').toReadOnly(), shapes = faces ? storage(faces.offsets, 'vec4').toReadOnly() : null, bones = texture(poses);
  const tint = varyingProperty('vec4', 'vCrowdTint') as unknown as V4, kind = varyingProperty('vec4', 'vCrowdKind') as unknown as V4, trim = varyingProperty('vec3', 'vCrowdTrim') as unknown as V3;
  const row = (y: F, joint: U, k: number): V4 => (bones as unknown as { load(at: Node): V4 }).load(ivec2(int(joint).mul(3).add(k) as never, int(y) as never) as never), colour = (w: U): V3 => { const c = vec3(w.shiftRight(16).bitAnd(255) as never, w.shiftRight(8).bitAnd(255) as never, w.bitAnd(255) as never).div(255); return c.mul(c) as unknown as V3; };
  setVertex(m, (builder) => {
    const slotWord = attribute('aSlot', 'uint') as unknown as U, slot = slotWord.bitAnd(0xffff).toVar(), at = slot.mul(REC).toVar(), part = attribute('aPart', 'uvec4') as unknown as { x: U; y: U; z: U; w: U }, joints = attribute('skinIndex', 'uvec4') as unknown as { x: U; y: U; z: U; w: U }, weights = attribute('skinWeight', 'vec4') as unknown as V4;
    const J = [joints.x, joints.y, joints.z, joints.w].slice(0, influences), W0 = [weights.x, weights.y, weights.z, weights.w].slice(0, influences) as unknown as F[], total = W0.reduce((a, w) => a.add(w) as unknown as F).toVar(), W = W0.map((w) => w.div(total) as unknown as F);
    const p = vec3(0).toVar(), before = vec3(0).toVar(), shape = vec3(positionGeometry).toVar(), what = part.w.bitAnd(7).toVar();
    const base = slot.mul(LOOK).toVar(), mask = look.element(base.add(part.x.shiftRight(5))) as unknown as U, extra = (look.element(base.add(2)) as unknown as U).toVar(), hair = look.element(base.add(DYES_AT + Dye.Hair)) as unknown as U;
    tint.assign(vec4(colour(look.element(base.add(DYES_AT).add(part.y)) as unknown as U), float(slotWord.shiftRight(16).bitAnd(255)).div(255))); trim.assign(what.equal(Kind.Skin).select(colour(hair) as never, colour(extra) as never) as never);
    kind.assign(vec4(float(what), float(part.z).div(16).sub(6).exp2(), float(slotWord.shiftRight(24).bitAnd(1)), float(part.w.shiftRight(3)).add(part.y.equal(Dye.Top).and((look.element(base.add(DYES_AT + Dye.Top)) as unknown as U).shiftRight(24).greaterThan(0) as never).select(QUILTED, 0) as never)));
    /** Position, and normal when asked for, in world space for one point in time. o: 0 now, 4 one frame earlier. */
    const place = (o: number, out: V3, outNormal: V3 | null): void => {
      const a = (rec.element(at.add(o + 2)) as unknown as V4).toVar(), s = (rec.element(at.add(o + 3)) as unknown as V4).toVar(), rows = [0, 1, 2].map(() => vec4(0).toVar());
      If(s.w.greaterThanEqual(0), () => {
        const from = uint(s.w).mul(b.liveStride).add(o ? b.live.count / 2 : 0).toVar(); rows.forEach((r, k) => { r.assign(J.map((j, i) => (live.element(from.add(j.mul(3)).add(k)) as unknown as V4).mul(W[i]!)).reduce((x, y) => x.add(y) as unknown as typeof x)); });
      }).Else(() => {
        rows.forEach((r, k) => { r.assign(J.map((j, i) => mix(row(a.x as never, j, k), row(a.y as never, j, k), a.z).mul(W[i]!)).reduce((x, y) => x.add(y) as unknown as typeof x)); });
        If(a.w.greaterThan(0), () => { rows.forEach((r, k) => { r.assign(mix(r, J.map((j, i) => mix(row(s.x as never, j, k), row(s.y as never, j, k), s.z).mul(W[i]!)).reduce((x, y) => x.add(y) as unknown as typeof x), a.w)); }); });
      });
      const g = vec4(shape, 1), t = (rec.element(at.add(o)) as unknown as V4).toVar(), q = (rec.element(at.add(o + 1)) as unknown as V4).toVar(), wide = (rec.element(at.add(4)) as unknown as V4).w;
      const turn = (v: V3): V3 => { const u = q.xyz.cross(v).add(v.mul(q.w)); return v.add(q.xyz.cross(u).mul(2)) as unknown as V3; };
      const local = vec3(rows[0]!.dot(g), rows[1]!.dot(g), rows[2]!.dot(g)).mul(vec3(wide, 1, wide)).mul(t.w).toVar(); (out as unknown as { assign(v: Node): void }).assign(turn(local as unknown as V3).add(t.xyz) as unknown as Node);
      if (outNormal) { const gn = attribute('normal', 'vec3') as unknown as V3; (outNormal as unknown as { assign(v: Node): void }).assign(turn(vec3(rows[0]!.xyz.dot(gn), rows[1]!.xyz.dot(gn), rows[2]!.xyz.dot(gn)).normalize() as unknown as V3) as unknown as Node); }
    };
    // First use has to be out here: a normalLocal that starts inside the condition is set back to the unposed normal after it.
    (normalLocal as unknown as { assign(v: Node): void }).assign(attribute('normal', 'vec3') as unknown as Node);
    If(mask.shiftRight(part.x.bitAnd(31)).bitAnd(1).equal(1), () => {
      if (shapes && faces) If(vertexIndex.lessThan(uint(faces.vertices)), () => {
        const face = extra.shiftRight(24).toVar(), from = vertexIndex.mul(4).toVar(); If(face.greaterThan(0), () => { shape.addAssign((shapes.element(from.add(face).sub(1)) as unknown as V4).xyz); });
        // The same rhythm as blinkAt, with the place in the list as the seed.
        const own = hash(slot.add(7)), period = own.mul(2.8).add(2.4).toVar(), time = crowdTime.add(hash(slot.add(911)).mul(60)).toVar(), turnOf = time.div(period).floor().toVar(), x = time.sub(turnOf.mul(period)).sub(hash(uint(turnOf).add(slot.mul(131))).mul(period.sub(0.4))).toVar();
        shape.addAssign((shapes.element(from.add(3)) as unknown as V4).xyz.mul(smoothstep(0, 0.07, x).mul(smoothstep(0.10, 0.25, x).oneMinus())));
      });
      place(0, p as unknown as V3, normalLocal as unknown as V3); if (builder.needsPreviousData()) place(4, before as unknown as V3, null);
    });
    if (builder.needsPreviousData()) (positionPrevious as unknown as { assign(v: Node): void }).assign(before as unknown as Node);
    return p;
  });
  const { alpha, cut } = dressMaterial(m, { ...pictures, tint: tint.rgb as unknown as V3, trim, kind: kind.x as unknown as F, scale: kind.y as unknown as F, fabric: kind.w as unknown as F, fine, rest: positionGeometry as unknown as V3 });
  const noise = interleavedGradientNoise(screenCoordinate as never) as unknown as F, seen = kind.z.greaterThan(0.5).select(noise.greaterThanEqual(tint.w), noise.lessThan(tint.w)), solid = (cut as unknown as { select(a: unknown, b: unknown): Node }).select(alpha.greaterThan(fine ? 0.38 : 0.26), true);
  m.maskNode = seen.and(solid as never) as never; m.maskShadowNode = solid as never; return m;
}

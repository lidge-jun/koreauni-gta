import { BufferAttribute, CapsuleGeometry, Color, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3, BoxGeometry } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FrameCtx, Services } from '../../contracts/loop.ts';
import type { Frame } from './interiors.ts';
import { PLACES } from './rooms_plan.ts';

type P3 = readonly [x: number, y: number, z: number];
const UP = new Vector3(0, 1, 0), TOPS = [0x8b1f2b, 0x2d3a55, 0xd9d4c8, 0x4b5a4a, 0x6f7480, 0xc9b38c, 0x27292e, 0x9fb3c8] as const;
/** Most seats that can be filled at once: two neighbouring buildings. */
const MOST = 32;
const tint = (g: BufferGeometry, colour: number): BufferGeometry => { const c = new Color(colour), n = g.getAttribute('position').count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); g.setAttribute('color', new BufferAttribute(a, 3)); return g; };
/** A limb from one joint to the next. */
const limb = (a: P3, b: P3, radius: number, wide = 1): BufferGeometry => {
  const p = new Vector3(...a), d = new Vector3(...b).sub(p), l = d.length(), g = new CapsuleGeometry(radius, l, 3, 9); g.scale(wide, 1, 1);
  g.applyQuaternion(new Quaternion().setFromUnitVectors(UP, d.normalize())); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); return g;
};
const ball = (at: P3, r: P3): BufferGeometry => { const g = new SphereGeometry(1, 14, 10); g.scale(...r); g.translate(...at); return g; };
const both = (f: (side: 1 | -1) => BufferGeometry[]): BufferGeometry[] => [...f(1), ...f(-1)];
const join = (list: BufferGeometry[]): BufferGeometry => { const g = mergeGeometries(list); if (!g) throw new Error('sitters: the parts of the figure do not fit together'); for (const q of list) q.dispose(); return g; };

/** Somebody who bends over a desk, 1.3 m high, facing +z. The top takes the colour of the instance, the rest has its own. */
export function figure(): { top: BufferGeometry; rest: BufferGeometry } {
  const top = join([limb([0, 0.62, -0.03], [0, 0.98, 0.07], 0.125, 1.28), ...both((s) => [limb([s * 0.185, 0.98, 0.07], [s * 0.225, 0.79, 0.2], 0.05), limb([s * 0.225, 0.79, 0.2], [s * 0.1, 0.795, 0.4], 0.04)])]);
  const skin = 0xd9a98a, hair = 0x1d1816, cloth = 0x2b303a, shoe = 0xe4e2dc;
  const rest = join([
    tint(limb([0, 1.06, 0.09], [0, 1.13, 0.115], 0.047), skin), tint(ball([0, 1.225, 0.145], [0.083, 0.108, 0.097]), skin), tint(ball([0, 1.25, 0.122], [0.095, 0.107, 0.106]), hair),
    ...both((s) => [tint(ball([s * 0.075, 0.79, 0.45], [0.036, 0.024, 0.05]), skin), tint(limb([s * 0.09, 0.53, 0], [s * 0.105, 0.52, 0.4], 0.072), cloth), tint(limb([s * 0.105, 0.5, 0.41], [s * 0.105, 0.12, 0.36], 0.052), cloth), tint(ball([s * 0.105, 0.05, 0.42], [0.046, 0.05, 0.125]), shoe)]),
  ].concat(((): BufferGeometry => { const g = new BoxGeometry(0.34, 0.018, 0.23); g.translate(0, 0.765, 0.5); return tint(g, 0xf0ede4); })()));
  return { top, rest };
}

/** Students on the chairs of the models. They are pictures without a body in the world: two draw calls for all of them, and no work while nobody comes or goes. */
export class Sitters {
  readonly meshes: readonly InstancedMesh[]; private readonly s: Pick<Services, 'scene'>; private shown = '';
  constructor(s: Pick<Services, 'scene'>) {
    this.s = s; const { top, rest } = figure();
    this.meshes = [new InstancedMesh(top, new MeshStandardMaterial({ roughness: 0.88 }), MOST), new InstancedMesh(rest, new MeshStandardMaterial({ roughness: 0.72, vertexColors: true }), MOST)];
    const c = new Color(); for (let i = 0; i < MOST; i++) this.meshes[0].setColorAt(i, c.setHex(TOPS[(i * 5 + 1) % TOPS.length]));
    for (const m of this.meshes) { m.name = 'sitters'; m.count = 0; m.visible = false; m.castShadow = false; m.receiveShadow = true; s.scene.add(m); }
  }
  get count(): number { return this.meshes[0].count; }
  frame(_c: Pick<FrameCtx, 'alpha'>, live: Iterable<{ readonly id: string; readonly frame: Frame; readonly people: unknown }>): void {
    const open = [...live].filter((p) => p.people !== null), key = open.map((p) => p.id).join(); if (key === this.shown) return; this.shown = key;
    const m = new Matrix4(), q = new Quaternion(), at = new Vector3(), size = new Vector3(); let n = 0;
    for (const { id, frame: f } of open) for (const [i, [x, y, z, turn]] of PLACES[id].sitters.entries()) {
      if (n >= MOST) break; const c = Math.cos(f.yaw), s = Math.sin(f.yaw), k = 0.97 + (i * 7 % 5) * 0.015;
      m.compose(at.set(f.x + x * c + z * s, f.y + y, f.z - x * s + z * c), q.setFromAxisAngle(UP, f.yaw + turn + (i % 3 - 1) * 0.06), size.set(k, k, k)); for (const o of this.meshes) o.setMatrixAt(n, m); n++;
    }
    for (const o of this.meshes) { o.count = n; o.visible = n > 0; o.instanceMatrix.needsUpdate = true; if (n > 0) o.computeBoundingSphere(); }
  }
  dispose(): void { for (const m of this.meshes) { this.s.scene.remove(m); m.geometry.dispose(); (m.material as MeshStandardMaterial).dispose(); m.dispose(); } }
}


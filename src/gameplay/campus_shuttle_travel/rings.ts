import { BoxGeometry, BufferGeometry, CircleGeometry, Color, Float32BufferAttribute, Group, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, RingGeometry, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Services } from '../../contracts/loop.ts';
import { STOPS } from './catalog.ts';

export const CRIMSON = 0x8b0029;
export const IVORY = 0xf7f4ee;
/** Outer edge of the ring, metres. It lies on the pavement on every stop, so it is smaller than the reach of E. */
export const RING_RADIUS_M = 1.5;
/** Horizontal distance from the camera beyond which a stop is left out, metres. */
export const CULL_M = 120;
export const MAX_DRAW_CALLS = 2;
const LIFT_M = 0.05;
const UP = new Vector3(0, 1, 0);
const PULSE_S = 3.2;

const tinted = (g: BufferGeometry, hex: number, y = 0): BufferGeometry => {
  const flat = g.index ? g.toNonIndexed() : g, n = flat.getAttribute('position').count, c = new Color(hex), colours = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colours, i * 3);
  flat.setAttribute('color', new Float32BufferAttribute(colours, 3));
  flat.deleteAttribute('uv');
  flat.translate(0, y, 0);
  if (flat !== g) g.dispose();
  return flat;
};
const band = (inner: number, outer: number): BufferGeometry => new RingGeometry(inner, outer, 64, 1).rotateX(-Math.PI / 2);
const slab = (w: number, d: number, x: number, z: number): BufferGeometry => new BoxGeometry(w, 0.004, d).translate(x, 0, z);

/** Two bands and the front of a bus in the middle, as on a painted stop. */
function signGeometry(): BufferGeometry {
  const parts = [
    tinted(band(1.28, RING_RADIUS_M), CRIMSON), tinted(band(1.14, 1.22), IVORY),
    tinted(slab(0.62, 0.7, 0, 0), IVORY, 0.004), tinted(slab(0.48, 0.26, 0, -0.12), CRIMSON, 0.01),
    tinted(slab(0.12, 0.09, -0.18, 0.2), CRIMSON, 0.01), tinted(slab(0.12, 0.09, 0.18, 0.2), CRIMSON, 0.01),
    tinted(slab(0.13, 0.12, -0.2, 0.4), IVORY, 0.004), tinted(slab(0.13, 0.12, 0.2, 0.4), IVORY, 0.004),
  ];
  const all = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return all;
}

/**
 * The marks of the six stops: one draw call for the painted signs and one for the faint light inside them. No lights, no shadows and no
 * colliders. Stops that are far away are not even sent to the graphics card, and with none near by nothing is drawn.
 */
export class StopRings {
  readonly root = new Group();
  readonly sign: InstancedMesh;
  readonly glow: InstancedMesh;
  readonly #s: Services;
  readonly #at: Matrix4[] = [];
  #shown = '';
  #clock = 0;
  #gone = false;

  constructor(s: Services) {
    this.#s = s;
    this.sign = new InstancedMesh(signGeometry(), new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.82, depthWrite: false }), STOPS.length);
    this.glow = new InstancedMesh(new CircleGeometry(1.14, 48).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: CRIMSON, transparent: true, opacity: 0.16, depthWrite: false }), STOPS.length);
    this.root.name = 'campus_shuttle_travel.rings';
    [this.glow, this.sign].forEach((mesh, i) => {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      // The instances lie hundreds of metres apart, so one box around all of them would say nothing.
      mesh.frustumCulled = false;
      mesh.renderOrder = i + 1;
      mesh.count = 0;
      this.root.add(mesh);
    });
    this.root.visible = false;
    s.scene.add(this.root);
  }

  /** Draw calls that this module adds to a frame. */
  get drawCalls(): number { return this.root.visible ? this.root.children.length : 0; }
  /** Ids of the stops that are drawn. */
  get shown(): readonly string[] { return this.#shown === '' ? [] : this.#shown.split(','); }

  #settle(): void {
    for (const { at: [x, z], yaw } of STOPS) {
      const g = this.#s.world.ground(x, z), tilt = new Quaternion(), turn = new Quaternion().setFromAxisAngle(UP, yaw);
      if (g) tilt.setFromUnitVectors(UP, new Vector3(g.normal.x, g.normal.y, g.normal.z).normalize());
      this.#at.push(new Matrix4().compose(new Vector3(x, (g?.y ?? 0) + LIFT_M, z), tilt.multiply(turn), new Vector3(1, 1, 1)));
    }
  }

  frame(dt: number): void {
    if (this.#gone) return;
    const { x, z } = this.#s.camera.position, near = STOPS.map((_, i) => i).filter((i) => Math.hypot(STOPS[i]!.at[0] - x, STOPS[i]!.at[1] - z) <= CULL_M), key = near.map((i) => STOPS[i]!.id).join();
    if (key !== this.#shown) {
      this.#shown = key;
      if (this.#at.length === 0) this.#settle();
      for (const mesh of [this.sign, this.glow]) {
        near.forEach((i, k) => { mesh.setMatrixAt(k, this.#at[i]!); });
        mesh.count = near.length;
        mesh.instanceMatrix.needsUpdate = true;
      }
      this.root.visible = near.length > 0;
    }
    if (!this.root.visible) return;
    this.#clock = (this.#clock + (Number.isFinite(dt) ? Math.max(0, dt) : 0)) % PULSE_S;
    (this.glow.material as MeshBasicMaterial).opacity = 0.16 + 0.07 * Math.sin((this.#clock / PULSE_S) * Math.PI * 2);
  }

  dispose(): void {
    if (this.#gone) return;
    this.#gone = true;
    this.root.visible = false;
    this.#shown = '';
    this.#s.scene.remove(this.root);
    for (const mesh of [this.sign, this.glow]) {
      mesh.geometry.dispose();
      (mesh.material as MeshBasicMaterial).dispose();
      mesh.dispose();
    }
    this.root.clear();
  }
}

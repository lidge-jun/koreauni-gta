import { Color, CylinderGeometry, DoubleSide, Group, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, TorusGeometry, Vector3 } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import { SPRINT } from './catalog.ts';

const CRIMSON = new Color(0x8b0029);
const PAPER = new Color(0xf6f1e7);
const LIFT_M = 0.14;
const SHAFT_M = 2.6;
const UP = new Vector3(0, 1, 0);

/**
 * The four rings of the sprint. One draw call for the rings and one for the soft wall over the next ring.
 * Without a sprint the group is invisible and costs nothing. No lights, no shadows, no colliders.
 */
export class SprintRings {
  readonly root = new Group();
  readonly rings: InstancedMesh;
  readonly shaft: InstancedMesh;
  private readonly s: Services;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly p = new Vector3();
  private readonly n = new Vector3();
  private readonly one = new Vector3();
  private readonly rest: { at: Vector3; tilt: Quaternion }[] = [];
  private shown = -1;
  private clock = 0;
  private gone = false;

  // forceSinglePass: three.js would otherwise draw the see-through wall twice, back and front.
  constructor(s: Services) {
    this.s = s;
    const flat = new TorusGeometry(SPRINT.ringRadius, 0.075, 8, 56);
    flat.rotateX(Math.PI / 2);
    const wall = new CylinderGeometry(SPRINT.ringRadius, SPRINT.ringRadius, SHAFT_M, 40, 1, true);
    wall.translate(0, SHAFT_M / 2, 0);
    this.rings = new InstancedMesh(flat, new MeshBasicMaterial({ color: 0xffffff }), SPRINT.rings.length);
    this.shaft = new InstancedMesh(wall, new MeshBasicMaterial({ color: CRIMSON, transparent: true, opacity: 0.2, depthWrite: false, side: DoubleSide, forceSinglePass: true }), 1);
    this.root.name = 'campus_sports.rings';
    for (const mesh of [this.rings, this.shaft]) {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      this.root.add(mesh);
    }
    this.root.visible = false;
    s.scene.add(this.root);
  }

  /** Draw calls that this module adds to a frame. */
  get drawCalls(): number {
    return this.root.visible ? Number(this.rings.visible) + Number(this.shaft.visible) : 0;
  }

  /** next: index of the ring to run to, or null without a sprint. */
  show(next: number | null): void {
    if (this.gone) return;
    if (next === null || next < 0 || next >= SPRINT.rings.length) {
      this.root.visible = false;
      this.shown = -1;
      return;
    }
    if (this.shown === next) return;
    // Heights are read for every run, because floors of the campus can arrive after the start.
    if (this.shown < 0) this.settle();
    this.shown = next;
    this.rest.forEach(({ at, tilt }, i) => {
      // Rings that are done vanish. The last ring shares its place with the start, so it waits until its turn is near.
      const on = i === next || i === next + 1;
      this.rings.setMatrixAt(i, this.m.compose(at, tilt, this.one.setScalar(on ? 1 : 0)));
      this.rings.setColorAt(i, i === next ? CRIMSON : PAPER);
    });
    this.rings.instanceMatrix.needsUpdate = true;
    if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
    this.pulse();
    this.root.visible = true;
  }

  private settle(): void {
    this.rest.length = 0;
    for (const [x, z] of SPRINT.rings) {
      const g = this.s.world.ground(x, z);
      const tilt = new Quaternion();
      if (g) tilt.setFromUnitVectors(UP, this.n.set(g.normal.x, g.normal.y, g.normal.z).normalize());
      this.rest.push({ at: new Vector3(x, (g?.y ?? 0) + LIFT_M, z), tilt });
    }
  }

  private pulse(): void {
    const { at } = this.rest[this.shown]!;
    const height = 0.86 + 0.14 * Math.sin(this.clock * 4);
    this.shaft.setMatrixAt(0, this.m.compose(this.p.copy(at), this.q.identity(), this.one.set(1, height, 1)));
    this.shaft.instanceMatrix.needsUpdate = true;
  }

  frame(dt: number): void {
    if (this.gone || !this.root.visible) return;
    this.clock += Number.isFinite(dt) ? dt : 0;
    this.pulse();
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.root.visible = false;
    this.s.scene.remove(this.root);
    for (const mesh of [this.rings, this.shaft]) {
      mesh.geometry.dispose();
      (mesh.material as MeshBasicMaterial).dispose();
      mesh.dispose();
    }
    this.root.clear();
  }
}

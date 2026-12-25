/** Draws a skyline layout: six InstancedMeshes, no point light, no shadow casting, no collider. */
import { Box3, Color, DataTexture, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Sphere, Vector3 } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import { SHAPES } from './geometry.ts';
import type { RoofItem, RoofKind, SkylineLayout } from './layout.ts';

export const MODULE_NAME = 'skyline_craft';
export const MAX_DRAW_CALLS = 6;
/** Nothing further away than this on the ground plane is drawn, metres. */ export const CULL_DISTANCE = 240;
/** The camera may move this far before the visible set is worked out again, metres. */ export const CULL_STEP = 3;
/** Emissive strength of the obstacle lights at full night. */ export const BEACON_GLOW = 6;
/** Seconds from flash to flash. */ export const BEACON_PERIOD = 2;
export const KINDS = ['penthouse', 'hvac', 'cooling_tower', 'water_tank', 'roof_edge', 'beacon'] as const satisfies readonly RoofKind[];

export type SkylineServices = Pick<Services, 'scene' | 'camera' | 'environment'>;
export interface SkylineStats { readonly drawCalls: number; readonly visibleDrawCalls: number; readonly instances: number; readonly visibleInstances: number; readonly visibleTriangles: number; readonly glow: number }
interface Layer { readonly kind: RoofKind; readonly items: readonly RoofItem[]; readonly mesh: InstancedMesh; readonly matrices: Float32Array; readonly colours: Float32Array; readonly shown: Uint8Array; readonly box: Box3; readonly reach: number }

const UP = new Vector3(0, 1, 0);

export class SkylineSystem {
  readonly root = new Group();
  readonly layout: SkylineLayout;
  private readonly s: SkylineServices;
  private readonly layers: Layer[] = [];
  private readonly mask: DataTexture;
  private readonly concrete: MeshStandardMaterial;
  private readonly steel: MeshStandardMaterial;
  private readonly lamp: MeshStandardMaterial;
  private seenX = Infinity;
  private seenZ = Infinity;
  private time = 0;
  private closed = false;

  constructor(s: SkylineServices, layout: SkylineLayout) {
    this.s = s; this.layout = layout; this.root.name = MODULE_NAME;
    // Left half dark, right half bright: only the lens takes its texture coordinates from the right.
    this.mask = new DataTexture(new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255]), 2, 1); this.mask.needsUpdate = true;
    this.concrete = new MeshStandardMaterial({ name: MODULE_NAME + '.concrete', vertexColors: true, roughness: 0.92, metalness: 0 });
    this.steel = new MeshStandardMaterial({ name: MODULE_NAME + '.steel', vertexColors: true, roughness: 0.46, metalness: 0.35 });
    this.lamp = new MeshStandardMaterial({ name: MODULE_NAME + '.lamp', vertexColors: true, roughness: 0.4, metalness: 0, emissive: 0xff1408, emissiveMap: this.mask, emissiveIntensity: 0 });
    for (const kind of KINDS) this.addLayer(kind, layout.items.filter((i) => i.kind === kind));
    s.scene.add(this.root); this.animate(0); this.cull();
  }

  private addLayer(kind: RoofKind, items: readonly RoofItem[]): void {
    const n = items.length; if (!n) return;
    const mesh = new InstancedMesh(SHAPES[kind](), kind === 'penthouse' ? this.concrete : kind === 'beacon' ? this.lamp : this.steel, n), matrices = new Float32Array(n * 16), colours = new Float32Array(n * 3);
    const m = new Matrix4(), turn = new Quaternion(), at = new Vector3(), size = new Vector3(), tone = new Color(); let stretch = 1;
    items.forEach((q, i) => { m.compose(at.set(q.x, q.y, q.z), turn.setFromAxisAngle(UP, q.yaw), size.set(q.sx, q.sy, q.sz)).toArray(matrices, i * 16); tone.setHex(q.tint).toArray(colours, i * 3); stretch = Math.max(stretch, q.sx, q.sy, q.sz); });
    mesh.name = MODULE_NAME + '.' + kind; mesh.castShadow = false; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    mesh.instanceMatrix = new InstancedBufferAttribute(matrices.slice(), 16); mesh.instanceColor = new InstancedBufferAttribute(colours.slice(), 3); mesh.count = 0; mesh.visible = false;
    const ball = mesh.geometry.boundingSphere!; mesh.boundingBox = new Box3(); mesh.boundingSphere = new Sphere();
    this.layers.push({ kind, items, mesh, matrices, colours, shown: new Uint8Array(n), box: mesh.boundingBox, reach: (ball.center.length() + ball.radius) * stretch });
    this.root.add(mesh);
  }

  /** Follows the camera. Buffers are written only when the visible set changes. */
  cull(): void {
    const { x, z } = this.s.camera.position; if (this.closed || !Number.isFinite(x) || !Number.isFinite(z) || Math.hypot(x - this.seenX, z - this.seenZ) < CULL_STEP) return;
    this.seenX = x; this.seenZ = z;
    // The margin keeps the limit true until the next pass.
    const far = (CULL_DISTANCE - CULL_STEP) ** 2, at = new Vector3();
    for (const l of this.layers) {
      let changed = false; l.items.forEach((q, i) => { const on = (q.x - x) ** 2 + (q.z - z) ** 2 <= far ? 1 : 0; if (on !== l.shown[i]) { l.shown[i] = on; changed = true; } }); if (!changed) continue;
      const matrices = l.mesh.instanceMatrix.array as Float32Array, colours = l.mesh.instanceColor!.array as Float32Array; let n = 0; l.box.makeEmpty();
      l.items.forEach((q, i) => { if (!l.shown[i]) return; matrices.set(l.matrices.subarray(i * 16, i * 16 + 16), n * 16); colours.set(l.colours.subarray(i * 3, i * 3 + 3), n * 3); n++; l.box.expandByPoint(at.set(q.x, q.y, q.z)); });
      l.mesh.count = n; l.mesh.visible = n > 0; l.mesh.instanceMatrix.needsUpdate = true; l.mesh.instanceColor!.needsUpdate = true;
      if (n) { l.box.expandByScalar(l.reach); l.box.getBoundingSphere(l.mesh.boundingSphere!); }
    }
  }

  /** Obstacle lights: dark by day, a slow red pulse at night. */
  animate(dt: number): void {
    if (this.closed) return; this.time = (this.time + (Number.isFinite(dt) ? Math.max(0, dt) : 0)) % BEACON_PERIOD;
    const raw = this.s.environment.night, night = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0, pulse = 0.5 + 0.5 * Math.cos((this.time / BEACON_PERIOD) * Math.PI * 2);
    this.lamp.emissiveIntensity = BEACON_GLOW * night * (0.35 + 0.65 * pulse);
  }

  get meshes(): readonly InstancedMesh[] { return this.layers.map((l) => l.mesh); }
  get isDisposed(): boolean { return this.closed; }
  /** Items that are drawn at the moment. */
  visible(): RoofItem[] { return this.layers.flatMap((l) => l.items.filter((_, i) => l.shown[i])); }
  stats(): SkylineStats {
    const on = this.layers.filter((l) => l.mesh.visible), sum = (list: readonly Layer[], f: (l: Layer) => number): number => list.reduce((n, l) => n + f(l), 0);
    return { drawCalls: this.layers.length, visibleDrawCalls: on.length, instances: sum(this.layers, (l) => l.items.length), visibleInstances: sum(on, (l) => l.mesh.count), visibleTriangles: sum(on, (l) => l.mesh.count * l.mesh.geometry.index!.count / 3), glow: this.lamp.emissiveIntensity };
  }

  dispose(): void {
    if (this.closed) return; this.closed = true;
    for (const { mesh } of this.layers) { mesh.geometry.dispose(); mesh.dispose(); }
    this.layers.length = 0; for (const m of [this.concrete, this.steel, this.lamp]) m.dispose(); this.mask.dispose(); this.root.clear(); this.root.removeFromParent();
  }
}

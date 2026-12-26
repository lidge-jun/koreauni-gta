/** Runtime for the independent warm string-light module. */
import { BufferAttribute, DynamicDrawUsage, Group, Mesh, MeshStandardNodeMaterial, Sphere, Vector3, Vector4 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, float, mix, positionLocal, sin, uniform, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { buildStringLights } from './craft.ts';
import type { LayerGeometry } from './craft.ts';
import { BULB_DROP_M, CULL_DISTANCE_M, GLOW_FULL, GLOW_FROM, MAX_TRIANGLES, MODULE_NAME, SPAN_SITES, SWAY, glowOf, placeSpans } from './sites.ts';
import type { PlacedSpan, SpanSite } from './sites.ts';

export type StringLightServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface StringLightStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly spans: number;
  readonly visibleSpans: number;
  readonly bulbs: number;
  readonly totalTriangles: number;
  readonly visibleTriangles: number;
  readonly vertexBuffers: number;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  readonly glow: number;
  readonly disposed: boolean;
}

interface Layer {
  readonly mesh: Mesh<BufferGeometry, MeshStandardNodeMaterial>;
  readonly runs: readonly { readonly start: number; readonly count: number }[];
  readonly all: Uint32Array;
}

const share = (v: number | undefined): number => v !== undefined && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;

export class AnamAlleyStringLightsSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedSpan[];
  readonly hardwareMaterial: MeshStandardNodeMaterial;
  readonly bulbMaterial: MeshStandardNodeMaterial;

  private readonly s: StringLightServices;
  private readonly layers: Layer[] = [];
  private readonly active: Uint8Array;
  private readonly sphere = new Sphere(new Vector3(), 0);
  /** x phase, y wind multiplier, z smooth night glow, w wetness. */
  private readonly now = uniform(new Vector4(0, 1, 0, 0));
  private clock = 0;
  private disposed = false;

  constructor(s: StringLightServices, spans: readonly SpanSite[] = SPAN_SITES) {
    this.s = s;
    this.root.name = MODULE_NAME;
    this.root.position.set(0, 0, 0);
    this.root.matrixAutoUpdate = false;
    this.root.updateMatrix();
    this.placements = placeSpans(s.world, spans);
    this.active = new Uint8Array(this.placements.length).fill(1);
    this.hardwareMaterial = this.paintHardware();
    this.bulbMaterial = this.paintBulbs();
    if (this.placements.length > 0) {
      const geometry = buildStringLights(this.placements);
      this.addLayer('hardware', geometry.hardware, this.hardwareMaterial);
      this.addLayer('bulbs', geometry.bulbs, this.bulbMaterial);
    }
    s.scene.add(this.root);
    this.reset();
  }

  private swayPosition(): Node<'vec3'> {
    const sway = attribute<'vec4'>('aSway', 'vec4');
    const wave = sin(this.now.x.mul(SWAY.turns).add(sway.z));
    const gust = wave.mul(SWAY.amplitude).mul(this.now.y).mul(sway.w);
    return positionLocal.add(vec3(sway.x.mul(gust), 0, sway.y.mul(gust))) as unknown as Node<'vec3'>;
  }

  private paintHardware(): MeshStandardNodeMaterial {
    const material = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.hardware' });
    const paint = attribute<'vec4'>('aPaint', 'vec4');
    material.positionNode = this.swayPosition();
    material.colorNode = paint.xyz;
    material.metalnessNode = paint.w;
    material.roughnessNode = mix(float(0.78), float(0.34), paint.w);
    return material;
  }

  private paintBulbs(): MeshStandardNodeMaterial {
    const material = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.bulbs', metalness: 0.05, roughness: 0.2 });
    const paint = attribute<'vec4'>('aPaint', 'vec4');
    const sway = attribute<'vec4'>('aSway', 'vec4');
    const variation = float(0.94).add(sin(sway.z.mul(4.7)).mul(0.06));
    material.positionNode = this.swayPosition();
    // The glass stays visible as an amber opaque glass tone by day, then becomes emissive smoothly.
    material.colorNode = paint.xyz.mul(mix(float(0.42), float(1), this.now.z)) as Node<'vec3'>;
    material.emissiveNode = paint.xyz.pow(float(1.35)).mul(this.now.z).mul(2.6).mul(variation) as Node<'vec3'>;
    return material;
  }

  private addLayer(name: string, layer: LayerGeometry, material: MeshStandardNodeMaterial): void {
    const index = layer.geometry.getIndex() as BufferAttribute;
    index.setUsage(DynamicDrawUsage);
    layer.geometry.boundingSphere = this.sphere;
    const mesh = new Mesh(layer.geometry, material);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.matrixAutoUpdate = false;
    this.layers.push({ mesh, runs: layer.runs, all: (index.array as Uint32Array).slice() });
    this.root.add(mesh);
  }

  update(dt = 0): void {
    if (this.disposed) return;
    if (dt > 0 && Number.isFinite(dt)) this.clock = (this.clock + dt) % SWAY.loopS;
    this.updateNight();
    this.updateCulling();
  }

  /** Updates the shared uniform only. It does not create nodes, vectors, materials or arrays. */
  updateNight(): void {
    if (this.disposed) return;
    const environment = this.s.environment;
    const now = this.now.value;
    now.x = (this.clock / SWAY.loopS) * Math.PI * 2;
    now.y = 1 + SWAY.gust * share(environment?.rain);
    now.z = glowOf(environment?.night);
    now.w = share(environment?.wetness);
  }

  /** Updates the active span mask and index draw ranges without allocating when the camera remains in place. */
  updateCulling(force = false): void {
    if (this.disposed) return;
    const camera = this.s.camera;
    const known = camera !== undefined && Number.isFinite(camera.position.x) && Number.isFinite(camera.position.z);
    if (!known && !force) return;
    const camX = known ? camera.position.x : 0;
    const camZ = known ? camera.position.z : 0;
    let changed = force;
    for (let i = 0; i < this.placements.length; i++) {
      const placement = this.placements[i]!;
      const dx = camX - placement.site.a[0];
      const dz = camZ - placement.site.a[1];
      const along = Math.max(0, Math.min(placement.length, dx * placement.dir[0] + dz * placement.dir[1]));
      const px = dx - placement.dir[0] * along;
      const pz = dz - placement.dir[1] * along;
      const on = !known || px * px + pz * pz <= CULL_DISTANCE_M * CULL_DISTANCE_M ? 1 : 0;
      if (on === this.active[i]) continue;
      this.active[i] = on;
      changed = true;
    }
    if (changed) this.show();
  }

  private show(): void {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < this.placements.length; i++) {
      if (this.active[i] !== 1) continue;
      const placement = this.placements[i]!;
      const site = placement.site;
      x0 = Math.min(x0, site.a[0], site.b[0]);
      x1 = Math.max(x1, site.a[0], site.b[0]);
      z0 = Math.min(z0, site.a[1], site.b[1]);
      z1 = Math.max(z1, site.a[1], site.b[1]);
      y0 = Math.min(y0, placement.y - site.sag - BULB_DROP_M - SWAY.amplitude);
      y1 = Math.max(y1, placement.y + SWAY.amplitude);
    }
    const near = x1 >= x0;
    this.sphere.center.set(near ? (x0 + x1) / 2 : 0, near ? (y0 + y1) / 2 : 0, near ? (z0 + z1) / 2 : 0);
    this.sphere.radius = near ? Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 0.35 : -1;
    for (let k = 0; k < this.layers.length; k++) {
      const layer = this.layers[k]!;
      const index = layer.mesh.geometry.index!;
      const target = index.array as Uint32Array;
      let count = 0;
      for (let i = 0; i < layer.runs.length; i++) {
        if (this.active[i] !== 1) continue;
        const run = layer.runs[i]!;
        for (let j = 0; j < run.count; j++) target[count + j] = layer.all[run.start + j]!;
        count += run.count;
      }
      layer.mesh.geometry.drawRange.start = 0;
      layer.mesh.geometry.drawRange.count = count;
      layer.mesh.visible = count > 0;
      if (count > 0) index.needsUpdate = true;
    }
  }

  reset(): void {
    if (this.disposed) return;
    this.clock = 0;
    this.updateNight();
    this.updateCulling(true);
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  get meshes(): readonly Mesh<BufferGeometry, MeshStandardNodeMaterial>[] {
    return this.layers.map((layer) => layer.mesh);
  }

  visibleSpans(): readonly SpanSite[] {
    const out: SpanSite[] = [];
    for (let i = 0; i < this.placements.length; i++) if (this.active[i] === 1) out.push(this.placements[i]!.site);
    return out;
  }

  stats(): StringLightStats {
    let pointLightCount = 0;
    let vertexBuffers = 0;
    let totalTriangles = 0;
    this.root.traverse((object) => {
      if ((object as { isPointLight?: boolean }).isPointLight) pointLightCount++;
      if ((object as { isMesh?: boolean }).isMesh) {
        const mesh = object as Mesh<BufferGeometry, MeshStandardNodeMaterial>;
        vertexBuffers = Math.max(vertexBuffers, Object.keys(mesh.geometry.attributes).length);
        totalTriangles += mesh.geometry.index ? mesh.geometry.getIndex()!.count / 3 : 0;
      }
    });
    const visible = this.visibleSpans().length;
    let visibleTriangles = 0;
    let visibleDrawCalls = 0;
    for (const layer of this.layers) if (layer.mesh.visible) {
      visibleDrawCalls++;
      visibleTriangles += layer.mesh.geometry.drawRange.count / 3;
    }
    return {
      drawCalls: this.layers.length,
      visibleDrawCalls,
      spans: this.placements.length,
      visibleSpans: visible,
      bulbs: this.placements.length * 5,
      totalTriangles,
      visibleTriangles,
      vertexBuffers,
      pointLightCount,
      colliderCount: 0,
      glow: this.now.value.z,
      disposed: this.disposed,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const layer of this.layers) layer.mesh.geometry.dispose();
    this.layers.length = 0;
    this.hardwareMaterial.dispose();
    this.bulbMaterial.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}

export const NIGHT_THRESHOLDS = { from: GLOW_FROM, full: GLOW_FULL } as const;
export const TRIANGLE_BUDGET = MAX_TRIANGLES;

/**
 * Runtime of 'anam_night_lanterns': two merged meshes for all strings, one for cables and metal, one for everything that shines.
 * Decoration only: no lights, no shadow casting and nothing to bump into. Far strings are taken out of the index buffer. update() creates no objects.
 */
import { BufferAttribute, DynamicDrawUsage, Group, Mesh, MeshStandardNodeMaterial, Sphere, Vector3, Vector4 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { abs, attribute, exp, float, fract, fwidth, length, mix, normalView, positionLocal, positionViewDirection, sin, smoothstep, step, uniform, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { buildSpans } from './geometry.ts';
import type { Run, SpanGeometry } from './geometry.ts';
import { CULL_DISTANCE_M, glowOf, HANG_SIZE, LANTERN_SPANS, MAX_SWAY_M, MODULE_NAME, placeSpans, SWAY, SWAY_LOOP_S } from './sites.ts';
import type { LanternSpan, PlacedSpan } from './sites.ts';

export type LanternServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface LanternStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly spans: number;
  readonly visibleSpans: number;
  readonly lanterns: number;
  readonly bulbs: number;
  readonly visibleTriangles: number;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  /** 0 by day, 1 at full night strength. */ readonly glow: number;
  readonly wetness: number;
  readonly disposed: boolean;
}

/** Light of paper, glass and bulbs at night, as a multiple of their own colour. */
export const GLOW_STRENGTH = 1.2;
/** The light through paper and glass is deeper than their colour by day. The picture of the game pales bright colours, so without this amber looks white. */
export const GLOW_DEPTH = 1.7;

interface Layer {
  readonly mesh: Mesh<BufferGeometry, MeshStandardNodeMaterial>;
  readonly runs: readonly Run[];
  /** The whole index, from which the near runs are copied. */ readonly all: Uint32Array;
}

const share = (v: number | undefined): number => (v !== undefined && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

export class AnamNightLanternSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedSpan[];
  readonly frameMaterial: MeshStandardNodeMaterial;
  readonly lightMaterial: MeshStandardNodeMaterial;

  private readonly s: LanternServices;
  private readonly layers: Layer[] = [];
  /** 1 for every string that is drawn at the moment. */ private readonly active: Uint8Array;
  private readonly sphere = new Sphere(new Vector3(), 0);
  /**
   * All that changes from frame to frame: x angle of the slowest wave, one turn in SWAY_LOOP_S, y strength of the wind, z glow, w wetness.
   * One vector for all, because writing a number into a uniform of its own would allocate it anew in every frame.
   */
  private readonly now = uniform(new Vector4(0, 1, 0, 0));
  private clock = 0;
  private disposed = false;

  constructor(s: LanternServices, spans: readonly LanternSpan[] = LANTERN_SPANS) {
    this.s = s;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    this.placements = placeSpans(s.world, spans);
    this.active = new Uint8Array(this.placements.length).fill(1);
    this.frameMaterial = this.paintFrame();
    this.lightMaterial = this.paintLights();
    if (this.placements.length > 0) {
      const { frame, lights } = buildSpans(this.placements);
      this.addLayer('frame', frame, this.frameMaterial);
      this.addLayer('lights', lights, this.lightMaterial);
    }
    s.scene.add(this.root);
    this.reset();
  }

  /** The place of a vertex in the wind. MAX_SWAY_M is the farthest that it can go, and the ends of a cable never move. */
  private swaying(): Node<'vec3'> {
    const s = attribute<'vec4'>('aSway', 'vec4');
    const wave = (turns: number, phase: Node<'float'>) => sin(this.now.x.mul(turns).add(phase));
    const cable = wave(SWAY.slowTurns, s.z).mul(SWAY.slow).add(wave(SWAY.quickTurns, s.z.mul(1.7)).mul(SWAY.quick));
    // Lanterns along one string swing a little out of step.
    const swing = wave(SWAY.swingTurns, s.z.add(length(s.xy).mul(9))).mul(SWAY.swing).mul(s.w);
    const way = cable.add(swing).mul(this.now.y);
    return positionLocal.add(vec3(s.x.mul(way), 0, s.y.mul(way))) as unknown as Node<'vec3'>;
  }

  private paintFrame(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.frame' });
    const paint = attribute<'vec4'>('aPaint', 'vec4');
    m.positionNode = this.swaying();
    m.colorNode = paint.xyz.mul(float(1).sub(this.now.w.mul(0.2))) as Node<'vec3'>;
    m.metalnessNode = paint.w;
    m.roughnessNode = mix(float(0.78), float(0.42), paint.w).mul(float(1).sub(this.now.w.mul(0.5)));
    return m;
  }

  private paintLights(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.lights', metalness: 0 });
    const paint = attribute<'vec4'>('aPaint', 'vec4');
    const shade = attribute<'vec2'>('aShade', 'vec2');
    const paper = step(0.5, shade.y);
    // Bamboo rings behind the paper. They fade before they become finer than the picture.
    const at = shade.x.mul(shade.y);
    const ring = float(1).sub(smoothstep(0.02, 0.2, abs(fract(at).sub(0.5)))).mul(paper).mul(float(1).sub(smoothstep(0.2, 0.6, fwidth(at))));
    const base = paint.xyz.mul(float(1).sub(ring.mul(0.22)));
    m.positionNode = this.swaying();
    // Wet paper turns a little darker, and paper and glass begin to shine.
    m.colorNode = base.mul(float(1).sub(this.now.w.mul(paper).mul(0.22))) as Node<'vec3'>;
    m.roughnessNode = mix(float(0.3), float(0.92), paper).mul(float(1).sub(this.now.w.mul(0.5)));
    // The flame sits a little below the middle, and the light falls off towards the outline.
    const off = shade.x.sub(0.44).div(0.34);
    const core = exp(off.mul(off).negate()).mul(0.95).add(0.4);
    const facing = normalView.dot(positionViewDirection).clamp(0, 1).mul(0.75).add(0.35);
    m.emissiveNode = base.pow(GLOW_DEPTH).mul(paint.w).mul(core).mul(facing).mul(this.now.z).mul(GLOW_STRENGTH) as Node<'vec3'>;
    return m;
  }

  private addLayer(name: string, { geometry, runs }: SpanGeometry, material: MeshStandardNodeMaterial): void {
    const index = geometry.getIndex() as BufferAttribute;
    index.setUsage(DynamicDrawUsage);
    geometry.boundingSphere = this.sphere;
    const mesh = new Mesh(geometry, material);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.matrixAutoUpdate = false;
    this.layers.push({ mesh, runs, all: (index.array as Uint32Array).slice() });
    this.root.add(mesh);
  }

  /** Call once per frame, after the camera. Buffers are written only when the set of near strings changes. */
  update(dt = 0): void {
    if (this.disposed) return;
    const { camera, environment } = this.s;
    if (dt > 0 && Number.isFinite(dt)) this.clock = (this.clock + dt) % SWAY_LOOP_S;
    const now = this.now.value;
    now.x = (this.clock / SWAY_LOOP_S) * Math.PI * 2;
    now.y = 1 + SWAY.rainGust * share(environment?.rain);
    now.z = glowOf(environment?.night);
    now.w = share(environment?.wetness);
    if (camera) this.cull(camera.position.x, camera.position.z, false);
  }

  /** Keeps strings of which some part lies within CULL_DISTANCE_M on the ground plane. A camera without a place changes nothing unless force is set. */
  private cull(camX: number, camZ: number, force: boolean): void {
    const known = Number.isFinite(camX) && Number.isFinite(camZ);
    if (!known && !force) return;
    let changed = force;
    for (let i = 0; i < this.placements.length; i++) {
      const { span, dir, length: l } = this.placements[i];
      const dx = camX - span.a[0];
      const dz = camZ - span.a[1];
      const along = Math.max(0, Math.min(l, dx * dir[0] + dz * dir[1]));
      const px = dx - dir[0] * along;
      const pz = dz - dir[1] * along;
      const on = !known || px * px + pz * pz <= CULL_DISTANCE_M * CULL_DISTANCE_M ? 1 : 0;
      if (on === this.active[i]) continue;
      this.active[i] = on;
      changed = true;
    }
    if (changed) this.show();
  }

  /** Copies the index runs of the near strings to the front and fits the bounds around them. */
  private show(): void {
    let x0 = Infinity;
    let y0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < this.placements.length; i++) {
      if (this.active[i] !== 1) continue;
      const { span, y } = this.placements[i];
      x0 = Math.min(x0, span.a[0], span.b[0]);
      x1 = Math.max(x1, span.a[0], span.b[0]);
      z0 = Math.min(z0, span.a[1], span.b[1]);
      z1 = Math.max(z1, span.a[1], span.b[1]);
      y0 = Math.min(y0, y - span.sag - HANG_SIZE.hanji.drop);
      y1 = Math.max(y1, y);
    }
    const near = x1 >= x0;
    this.sphere.center.set(near ? (x0 + x1) / 2 : 0, near ? (y0 + y1) / 2 : 0, near ? (z0 + z1) / 2 : 0);
    // Brackets, shades and the wind reach a little past the cable.
    this.sphere.radius = near ? Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 0.3 + MAX_SWAY_M : -1;
    for (let k = 0; k < this.layers.length; k++) {
      const { mesh, runs, all } = this.layers[k];
      const index = mesh.geometry.index!;
      const to = index.array;
      let n = 0;
      for (let i = 0; i < runs.length; i++) {
        if (this.active[i] !== 1) continue;
        const { start, count } = runs[i];
        for (let j = 0; j < count; j++) to[n + j] = all[start + j];
        n += count;
      }
      mesh.geometry.drawRange.start = 0;
      mesh.geometry.drawRange.count = n;
      mesh.visible = n > 0;
      if (n > 0) index.needsUpdate = true;
    }
  }

  /** Back to the state after the start, for the present camera and weather. May be repeated. */
  reset(): void {
    if (this.disposed) return;
    this.clock = 0;
    this.update();
    const eye = this.s.camera?.position;
    this.cull(eye?.x ?? Number.NaN, eye?.z ?? Number.NaN, true);
  }

  get isDisposed(): boolean {
    return this.disposed;
  }
  get meshes(): readonly Mesh<BufferGeometry, MeshStandardNodeMaterial>[] {
    return this.layers.map((l) => l.mesh);
  }
  visibleSpans(): LanternSpan[] {
    return this.layers.length === 0 ? [] : this.placements.filter((_, i) => this.active[i] === 1).map((p) => p.span);
  }

  stats(): LanternStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    const shown = this.layers.filter((l) => l.mesh.visible);
    const hangs = this.placements.flatMap((p) => p.hangs);
    const bulbs = hangs.filter((h) => h.kind === 'bulb').length;
    return {
      drawCalls: this.layers.length,
      visibleDrawCalls: shown.length,
      spans: this.placements.length,
      visibleSpans: this.visibleSpans().length,
      lanterns: hangs.length - bulbs,
      bulbs,
      visibleTriangles: shown.reduce((n, l) => n + l.mesh.geometry.drawRange.count / 3, 0),
      pointLightCount,
      colliderCount: 0,
      glow: this.now.value.z,
      wetness: this.now.value.w,
      disposed: this.disposed,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const { mesh } of this.layers) mesh.geometry.dispose();
    this.layers.length = 0;
    this.frameMaterial.dispose();
    this.lightMaterial.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}

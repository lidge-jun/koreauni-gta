/**
 * Runtime of 'anam_rooftop_signs': one InstancedMesh of boxes for steel and cases, one of sheets for the lit fronts. Everything is placed once.
 * After that a frame only decides which signs are near and how strongly the sheets shine. Decoration only: no lights, no shadow casting and
 * nothing for the physics. updateCulling() and updateGlow() make no objects.
 */
import { Box3, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Sphere, Vector2, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, float, luminance, texture, uniform, uv, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { cellOf, createAtlas, layoutAtlas } from './craft.ts';
import type { Atlas } from './craft.ts';
import { faceOf, memberGeometry, membersOf, putColor, sheetGeometry, signMatrix } from './sign.ts';
import { CULL_DISTANCE_M, glowOf, LIFT_M, MODULE_NAME, pointOf, ROOF_SIGNS, STAND } from './sites.ts';
import type { RoofSign } from './sites.ts';

export type RooftopServices = Pick<Services, 'scene'> & Partial<Pick<Services, 'camera' | 'environment'>>;

/** Emissive strength of the sheets at full night. */
export const GLOW_STRENGTH = 2.1;
/** The light through the sheet is deeper than its colour by day. The picture of the game pales bright colours, so without this crimson looks pink. */
export const GLOW_DEPTH = 1.45;
/** Bright grounds shine by this share less than dark ones, so that ivory sheets do not outshine their writing. */
export const BRIGHT_CALM = 0.45;

export interface RooftopStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly signs: number;
  readonly visibleSigns: number;
  readonly triangles: number;
  readonly visibleTriangles: number;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  /** 0 by day, 1 at full night. */ readonly glow: number;
  readonly disposed: boolean;
}

type SignMesh = InstancedMesh<BufferGeometry, MeshStandardNodeMaterial>;
interface Layer {
  readonly mesh: SignMesh;
  /** Matrices of all signs, whatever is drawn, and with them the numbers of the second list. */
  readonly matrices: Float32Array;
  readonly values: Float32Array;
  readonly shown: InstancedBufferAttribute;
  /** First instance of each sign, and the end of the last one. */ readonly starts: Uint16Array;
}

export class RooftopSignsSystem {
  readonly root = new Group();
  readonly signs: readonly RoofSign[];
  readonly atlas: Atlas;
  readonly frameMaterial: MeshStandardNodeMaterial;
  readonly faceMaterial: MeshStandardNodeMaterial;
  readonly #s: RooftopServices;
  readonly #layers: Layer[] = [];
  readonly #boxes: readonly Box3[];
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  /** x: glow. A vector, because writing into a uniform of one number would make an object each time. */
  readonly #now = uniform(new Vector2());
  /** Bit n is set while sign n is drawn. */
  #shown = 0;
  /** The hour for which the glow was worked out. */
  #night: number | undefined = undefined;
  #disposed = false;

  constructor(s: RooftopServices, signs: readonly RoofSign[] = ROOF_SIGNS) {
    if (signs.length > 31) throw new Error('anam_rooftop_signs keeps one bit for each sign, so 31 is the most');
    this.#s = s;
    this.signs = signs;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    this.#boxes = signs.map((q) => {
      const box = new Box3();
      for (const u of [-q.width / 2, q.width / 2]) for (const z of [-STAND.front, -STAND.back]) {
        const [x, y] = pointOf(q, u, z);
        for (const h of [0, LIFT_M + q.height]) box.expandByPoint(new Vector3(x, q.roofY + h, y));
      }
      return box;
    });
    this.atlas = createAtlas(signs);

    this.frameMaterial = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.frames', roughness: 0.56, metalness: 0.35 });
    this.faceMaterial = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.faces', roughness: 0.4, metalness: 0 });
    const cell = attribute<'vec4'>('aCell', 'vec4');
    const picture = vec3(texture(this.atlas.texture, cell.xy.add(uv().mul(cell.zw))).rgb);
    this.faceMaterial.colorNode = picture;
    const calm = float(1).sub(luminance(picture).mul(BRIGHT_CALM));
    this.faceMaterial.emissiveNode = picture.pow(GLOW_DEPTH).mul(vec3(1, 0.95, 0.87)).mul(calm).mul(this.#now.x).mul(GLOW_STRENGTH) as Node<'vec3'>;

    const members = signs.map(membersOf);
    this.#build('frames', memberGeometry(), this.frameMaterial, members.map((l) => l.map((m) => m.matrix)), 3, (i, k, to, at) => { putColor(members[i]![k]!.color, to, at); });
    const cells = layoutAtlas(signs).map(cellOf);
    this.#build('faces', sheetGeometry(), this.faceMaterial, signs.map((q) => [faceOf(q)]), 4, (i, _k, to, at) => { to.set(cells[i]!, at); });
    s.scene.add(this.root);
    this.reset();
  }

  /** size: numbers of the second list for each instance, 3 for a colour and 4 for a place in the picture. */
  #build(name: string, geometry: BufferGeometry, material: MeshStandardNodeMaterial, parts: readonly (readonly Matrix4[])[], size: 3 | 4, write: (sign: number, part: number, to: Float32Array, at: number) => void): void {
    const n = parts.reduce((sum, l) => sum + l.length, 0);
    const matrices = new Float32Array(n * 16);
    const values = new Float32Array(n * size);
    const starts = new Uint16Array(parts.length + 1);
    const m = new Matrix4();
    let at = 0;
    parts.forEach((list, i) => {
      const place = signMatrix(this.signs[i]!);
      starts[i] = at;
      list.forEach((part, k) => {
        m.multiplyMatrices(place, part).toArray(matrices, at * 16);
        write(i, k, values, at * size);
        at++;
      });
    });
    starts[parts.length] = at;
    const mesh: SignMesh = new InstancedMesh(geometry, material, Math.max(1, n));
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    const shown = new InstancedBufferAttribute(new Float32Array(Math.max(1, n) * size), size);
    shown.setUsage(DynamicDrawUsage);
    if (size === 3) mesh.instanceColor = shown;
    else geometry.setAttribute('aCell', shown);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    this.#layers.push({ mesh, matrices, values, shown, starts });
    this.root.add(mesh);
  }

  /** Moves the signs in the mask to the front of the lists. */
  #show(mask: number): void {
    this.#shown = mask;
    this.#box.makeEmpty();
    for (let i = 0; i < this.signs.length; i++) if (mask & (1 << i)) this.#box.union(this.#boxes[i]!);
    if (mask !== 0) this.#box.getBoundingSphere(this.#sphere);
    for (let k = 0; k < this.#layers.length; k++) {
      const { mesh, matrices, values, shown, starts } = this.#layers[k]!;
      const toMatrix = mesh.instanceMatrix.array;
      const toValue = shown.array;
      const size = shown.itemSize;
      let n = 0;
      for (let i = 0; i < this.signs.length; i++) {
        if (!(mask & (1 << i))) continue;
        const from = starts[i]!;
        const count = starts[i + 1]! - from;
        for (let j = 0; j < count * 16; j++) toMatrix[n * 16 + j] = matrices[from * 16 + j]!;
        for (let j = 0; j < count * size; j++) toValue[n * size + j] = values[from * size + j]!;
        n += count;
      }
      mesh.count = n;
      mesh.visible = n > 0;
      if (n === 0) continue;
      mesh.instanceMatrix.needsUpdate = true;
      shown.needsUpdate = true;
    }
  }

  /** Draws only signs within CULL_DISTANCE_M of the camera on the ground plane. A broken camera keeps the last picture. */
  updateCulling(): void {
    const camera = this.#s.camera;
    if (this.#disposed || !camera) return;
    const { x, z } = camera.position;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    let mask = 0;
    for (let i = 0; i < this.signs.length; i++) {
      const s = this.signs[i]!;
      // Squares, because Math.hypot makes an array in every call.
      if ((s.x - x) ** 2 + (s.z - z) ** 2 <= CULL_DISTANCE_M ** 2) mask |= 1 << i;
    }
    if (mask !== this.#shown) this.#show(mask);
  }

  /** The sheets begin to shine at dusk. */
  updateGlow(): void {
    const night = this.#s.environment?.night;
    if (this.#disposed || night === this.#night) return;
    this.#night = night;
    this.#now.value.x = glowOf(night);
  }

  /** Back to the state after the start, for the present camera and hour. May be repeated. */
  reset(): void {
    if (this.#disposed) return;
    this.updateGlow();
    this.#show(2 ** this.signs.length - 1);
    this.updateCulling();
  }

  get meshes(): readonly SignMesh[] {
    return this.#layers.map((l) => l.mesh);
  }
  get glowUniform(): unknown {
    return this.#now;
  }
  get visibleSigns(): readonly RoofSign[] {
    return this.#disposed ? [] : this.signs.filter((_, i) => this.#shown & (1 << i));
  }
  get isDisposed(): boolean {
    return this.#disposed;
  }

  stats(): RooftopStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isLight?: boolean }).isLight) pointLightCount++; });
    const triangles = (count: (l: Layer) => number): number => this.#layers.reduce((n, l) => n + (l.mesh.geometry.index!.count / 3) * count(l), 0);
    const shown = this.#layers.filter((l) => l.mesh.visible).length;
    return {
      drawCalls: this.#layers.length,
      visibleDrawCalls: shown,
      signs: this.signs.length,
      visibleSigns: this.visibleSigns.length,
      triangles: triangles((l) => l.starts[this.signs.length]!),
      visibleTriangles: triangles((l) => l.mesh.count),
      pointLightCount,
      colliderCount: 0,
      glow: this.#now.value.x,
      disposed: this.#disposed,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const { mesh } of this.#layers) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.#layers.length = 0;
    this.frameMaterial.dispose();
    this.faceMaterial.dispose();
    this.atlas.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}

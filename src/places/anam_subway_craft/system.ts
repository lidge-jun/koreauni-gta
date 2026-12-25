/**
 * Draws the poles, their light boxes, the paving for blind people and the bollards of the ten exits: four instanced meshes, no lights, no shadows cast
 * and no colliders. Everything is placed once. After that a frame only decides which exits are near enough and how strongly the signs glow. Buffers are
 * written when the set of near exits changes.
 */
import { Group, InstancedBufferAttribute, InstancedMesh, MeshStandardNodeMaterial } from 'three/webgpu';
import type { BufferGeometry, Matrix4, Node } from 'three/webgpu';
import { attribute, float, mix, normalMap, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { BARS_RECT, createSubwayAtlas, DOTS_RECT, faceShift } from './atlas.ts';
import type { SubwayAtlas } from './atlas.ts';
import { CULL_DISTANCE_M, glowOf, MODULE_NAME, SIGN_GLOW } from './config.ts';
import { buildBollard, buildPole, buildSignBox, buildTile } from './geometry.ts';
import { bollardMatrix, poleMatrix, tileMatrix, tilesOf } from './layout.ts';
import { EXIT_SITES } from './sites.ts';

type SubwayServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;
export interface SubwayCraftStats {
  readonly exits: number; readonly visibleExits: number; readonly drawCalls: number; readonly poles: number; readonly tiles: number; readonly bollards: number;
  readonly glow: number; readonly pointLights: number; readonly colliders: number; readonly disposed: boolean;
}
/** One instance: the exit it belongs to, its place, and the part of the picture it shows. */
interface Item { readonly exit: number; readonly matrix: Matrix4; readonly cell?: readonly number[] }

/** One mesh that shows the instances of those exits whose bit is set. Its items are sorted by exit. */
class Layer {
  readonly mesh: InstancedMesh<BufferGeometry, MeshStandardNodeMaterial>;
  readonly #exits: Uint8Array; readonly #places: Float32Array; readonly #cells: Float32Array | null = null; readonly #cell: InstancedBufferAttribute | null = null; readonly #size: number = 0;
  constructor(name: string, geometry: BufferGeometry, material: MeshStandardNodeMaterial, items: readonly Item[]) {
    const n = items.length, mesh = (this.mesh = new InstancedMesh(geometry, material, n)), first = items[0]!.cell;
    this.#exits = Uint8Array.from(items, (q) => q.exit); this.#places = new Float32Array(n * 16);
    items.forEach((q, i) => { q.matrix.toArray(this.#places, i * 16); });
    if (first) {
      this.#size = first.length; this.#cells = Float32Array.from(items.flatMap((q) => [...q.cell!]));
      this.#cell = new InstancedBufferAttribute(new Float32Array(n * first.length), first.length); geometry.setAttribute('aCell', this.#cell);
    }
    material.name = mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    // The exits lie up to 700 m apart, so one sphere around all of them would say nothing. The distance decides.
    mesh.frustumCulled = false;
  }
  /** Called when the set changes, and creates nothing. */
  show(mask: number): void {
    const { mesh } = this, to = mesh.instanceMatrix.array, from = this.#places, size = this.#size;
    let n = 0;
    for (let i = 0; i < this.#exits.length; i++) {
      if ((mask & (1 << this.#exits[i]!)) === 0) continue;
      for (let k = 0; k < 16; k++) to[n * 16 + k] = from[i * 16 + k]!;
      if (this.#cell && this.#cells) for (let k = 0; k < size; k++) this.#cell.array[n * size + k] = this.#cells[i * size + k]!;
      n++;
    }
    mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = true;
    if (this.#cell) this.#cell.needsUpdate = true;
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); }
}

export class SubwayCraftSystem {
  readonly root = new Group();
  readonly #s: SubwayServices; readonly #atlas: SubwayAtlas; readonly #layers: readonly Layer[]; readonly #glow = uniform(0); readonly #wet = uniform(0);
  /** Bit i belongs to EXIT_SITES[i]. */
  #near = 0;
  #disposed = false;

  constructor(s: SubwayServices) {
    this.#s = s; this.root.name = MODULE_NAME; this.root.matrixAutoUpdate = false; this.#atlas = createSubwayAtlas();
    const { colour, glow } = this.#atlas, wet = this.#wet as unknown as Node<'float'>, tint = attribute('color', 'vec3') as unknown as Node<'vec3'>;

    const post = (): MeshStandardNodeMaterial => {
      const m = new MeshStandardNodeMaterial(), finish = attribute('aFinish', 'vec2') as unknown as Node<'vec2'>;
      m.colorNode = tint; m.roughnessNode = finish.x.mul(mix(float(1), float(0.7), wet)); m.metalnessNode = finish.y; return m;
    };
    const signs = new MeshStandardNodeMaterial({ metalness: 0 }), shift = attribute('aCell', 'vec2') as unknown as Node<'vec2'>, face = attribute('aFace', 'float') as unknown as Node<'float'>, at = uv().add(shift.mul(face));
    signs.colorNode = vec3(texture(colour, at).rgb).mul(tint); signs.roughnessNode = float(0.85);
    signs.emissiveNode = vec3(texture(glow, at).rgb).mul(face).mul(this.#glow as unknown as Node<'float'>).mul(SIGN_GLOW);

    const paving = new MeshStandardNodeMaterial({ metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), cell = attribute('aCell', 'vec4') as unknown as Node<'vec4'>, on = cell.xy.add(uv().mul(cell.zw));
    paving.colorNode = vec3(texture(colour, on).rgb).mul(mix(float(1), float(0.72), wet)); paving.roughnessNode = mix(float(0.8), float(0.42), wet);
    paving.normalNode = normalMap(vec3(texture(glow, on).rgb), vec2(0.9, 0.9));

    const { world } = s, tileCell = ([u0, v0, u1, v1]: readonly [number, number, number, number]): readonly number[] => [u0, v0, u1 - u0, v1 - v0], dots = tileCell(DOTS_RECT), bars = tileCell(BARS_RECT);
    const poles = EXIT_SITES.map((q, exit): Item => ({ exit, matrix: poleMatrix(world, q.pole), cell: faceShift(exit) }));
    this.#layers = [
      new Layer('poles', buildPole(), post(), poles.map(({ exit, matrix }) => ({ exit, matrix }))),
      new Layer('sign_boxes', buildSignBox(), signs, poles),
      new Layer('tactile_paving', buildTile(), paving, EXIT_SITES.flatMap((q, exit) => tilesOf(q).map((t): Item => ({ exit, matrix: tileMatrix(world, t), cell: t.dots ? dots : bars })))),
      new Layer('bollards', buildBollard(), post(), EXIT_SITES.flatMap((q, exit) => q.bollards.map((b): Item => ({ exit, matrix: bollardMatrix(world, b) })))),
    ];
    for (const l of this.#layers) this.root.add(l.mesh);
    // Without a usable camera everything is there.
    this.#show((1 << EXIT_SITES.length) - 1);
    s.scene.add(this.root); this.frame();
  }

  #show(mask: number): void { this.#near = mask; for (let i = 0; i < this.#layers.length; i++) this.#layers[i]!.show(mask); }

  /** Call every frame, after the camera. A camera without a place keeps the last picture. */
  frame(): void {
    if (this.#disposed) return;
    const { camera, environment } = this.#s;
    if (camera) {
      const { x, z } = camera.position;
      if (Number.isFinite(x) && Number.isFinite(z)) {
        let mask = 0;
        for (let i = 0; i < EXIT_SITES.length; i++) {
          const p = EXIT_SITES[i]!.pole, dx = p.x - x, dz = p.z - z;
          if (dx * dx + dz * dz <= CULL_DISTANCE_M * CULL_DISTANCE_M) mask |= 1 << i;
        }
        if (mask !== this.#near) this.#show(mask);
      }
    }
    if (environment) {
      this.#glow.value = glowOf(environment.night);
      const w = environment.wetness; this.#wet.value = w > 0 ? Math.min(1, w) : 0;
    }
  }

  get disposed(): boolean { return this.#disposed; }
  stats(): SubwayCraftStats {
    const count = (i: number): number => (this.#disposed ? 0 : this.#layers[i]!.mesh.count);
    let visibleExits = 0, pointLights = 0;
    if (!this.#disposed) for (let i = 0; i < EXIT_SITES.length; i++) if (this.#near & (1 << i)) visibleExits++;
    this.root.traverse((o) => { if ((o as { isLight?: boolean }).isLight) pointLights++; });
    return {
      exits: EXIT_SITES.length, visibleExits, drawCalls: this.#disposed ? 0 : this.#layers.filter((l) => l.mesh.visible).length, poles: count(0), tiles: count(2), bollards: count(3),
      glow: this.#glow.value, pointLights, colliders: 0, disposed: this.#disposed,
    };
  }
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const l of this.#layers) l.dispose();
    this.#atlas.dispose(); this.root.removeFromParent(); this.root.clear();
  }
}

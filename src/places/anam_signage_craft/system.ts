/**
 * Draws the hanging signs and the folding boards.
 *
 * Four instanced meshes that share one picture. No lights, no shadows, no colliders. Everything is placed once. After that a frame only decides
 * which sites are near enough and how strongly the light boxes glow. Buffers are written when the set of near sites changes.
 */
import { Color, Group, InstancedBufferAttribute, InstancedMesh, MeshStandardNodeMaterial } from 'three/webgpu';
import type { BufferGeometry, Matrix4, Node } from 'three/webgpu';
import { attribute, materialEmissive, texture, uv, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import type { SignAtlas } from './atlas.ts';
import { bladeCell, createAtlas, posterCell } from './atlas.ts';
import type { Cell } from './atlas.ts';
import { BLADE_GLOW, BLADE_REACH, BOARD, CULL_DISTANCE, glowOf, MODULE_NAME, POSTER_GLOW } from './config.ts';
import { buildBladeFaces, buildBladeFrame, buildBoardBody, buildBoardPosters } from './geometry.ts';
import { bladeMatrix, boardMatrix } from './layout.ts';
import { BLADES, BOARDS, LOOKS, WOODS } from './sites.ts';

type SignServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;
interface Item { readonly x: number; readonly z: number; readonly radius: number; readonly matrix: Matrix4; readonly tint: Color; readonly cell: Cell }
export interface SignageStats { readonly drawCalls: number; readonly instances: number; readonly pointLights: number; readonly colliders: number; readonly disposed: boolean }

/** One mesh that shows those of its items whose index is on the list. */
class Layer {
  readonly mesh: InstancedMesh<BufferGeometry, MeshStandardNodeMaterial>;
  readonly #items: readonly Item[]; readonly #cells: InstancedBufferAttribute | null;
  constructor(name: string, geometry: BufferGeometry, material: MeshStandardNodeMaterial, items: readonly Item[], printed: boolean) {
    this.#items = items;
    const mesh = (this.mesh = new InstancedMesh(geometry, material, items.length));
    this.#cells = printed ? new InstancedBufferAttribute(new Float32Array(items.length * 4), 4) : null;
    if (this.#cells) geometry.setAttribute('aCell', this.#cells);
    material.name = mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false; mesh.receiveShadow = !printed; mesh.matrixAutoUpdate = false; mesh.count = 0; mesh.visible = false;
  }
  show(near: readonly number[]): void {
    const { mesh } = this;
    near.forEach((item, n) => {
      const q = this.#items[item]!;
      mesh.setMatrixAt(n, q.matrix);
      if (this.#cells) this.#cells.set(q.cell, n * 4); else mesh.setColorAt(n, q.tint);
    });
    mesh.count = near.length; mesh.visible = near.length > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    if (this.#cells) this.#cells.needsUpdate = true;
    // three.js measures it again for the instances that are shown now.
    mesh.boundingSphere = null;
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); }
}

export class AnamSignageSystem {
  readonly root = new Group();
  readonly #s: SignServices; readonly #atlas: SignAtlas;
  readonly #groups: readonly { readonly items: readonly Item[]; readonly layers: readonly Layer[]; near: string }[];
  readonly #boxes: MeshStandardNodeMaterial; readonly #posters: MeshStandardNodeMaterial;
  #disposed = false;

  constructor(s: SignServices) {
    this.#s = s; this.root.name = MODULE_NAME; this.root.matrixAutoUpdate = false;
    const blades = BLADES.map((q, i): Item => ({ x: q.x, z: q.z, radius: BLADE_REACH, matrix: bladeMatrix(s.world, q), tint: new Color(LOOKS[q.look].rim), cell: bladeCell(i) }));
    const boards = BOARDS.map((q): Item => ({ x: q.x, z: q.z, radius: BOARD.halfWidth, matrix: boardMatrix(s.world, q), tint: new Color(WOODS[q.wood]), cell: posterCell(q.theme) }));
    this.#atlas = createAtlas();
    const cell = attribute('aCell', 'vec4') as unknown as Node<'vec4'>, picture = vec3(texture(this.#atlas.texture, cell.xy.add(uv().mul(cell.zw))).rgb);
    const printed = (roughness: number): MeshStandardNodeMaterial => {
      const m = new MeshStandardNodeMaterial({ roughness, metalness: 0, emissive: 0xffffff, emissiveIntensity: 0 });
      m.colorNode = picture; m.emissiveNode = picture.mul(materialEmissive); return m;
    };
    const painted = (roughness: number, metalness: number): MeshStandardNodeMaterial => new MeshStandardNodeMaterial({ vertexColors: true, roughness, metalness });
    this.#boxes = printed(0.38); this.#posters = printed(0.62);
    this.#groups = [
      { items: blades, near: '-', layers: [new Layer('blade_frames', buildBladeFrame(), painted(0.45, 0.4), blades, false), new Layer('blade_faces', buildBladeFaces(), this.#boxes, blades, true)] },
      { items: boards, near: '-', layers: [new Layer('board_bodies', buildBoardBody(), painted(0.68, 0), boards, false), new Layer('board_posters', buildBoardPosters(), this.#posters, boards, true)] },
    ];
    for (const g of this.#groups) for (const l of g.layers) this.root.add(l.mesh);
    s.scene.add(this.root); this.frame();
  }

  /** Call every frame, after the camera. */
  frame(): void {
    if (this.#disposed) return;
    const { camera, environment } = this.#s, eye = camera?.position;
    for (const g of this.#groups) {
      const near = g.items.flatMap((q, i) => (!eye || Math.hypot(q.x - eye.x, q.z - eye.z) + q.radius <= CULL_DISTANCE ? [i] : [])), key = near.join();
      if (key !== g.near) { g.near = key; for (const l of g.layers) l.show(near); }
    }
    const glow = glowOf(environment?.night ?? 0);
    this.#boxes.emissiveIntensity = glow * BLADE_GLOW; this.#posters.emissiveIntensity = glow * POSTER_GLOW;
  }

  get disposed(): boolean { return this.#disposed; }
  stats(): SignageStats {
    const meshes = this.#disposed ? [] : this.#groups.flatMap((g) => g.layers.map((l) => l.mesh)).filter((m) => m.visible);
    let pointLights = 0; this.root.traverse((o) => { if ((o as { isLight?: boolean }).isLight) pointLights++; });
    return { drawCalls: meshes.length, instances: meshes.reduce((n, m) => n + m.count, 0), pointLights, colliders: 0, disposed: this.#disposed };
  }
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const g of this.#groups) for (const l of g.layers) l.dispose();
    this.#atlas.dispose(); this.root.removeFromParent(); this.root.clear();
  }
}

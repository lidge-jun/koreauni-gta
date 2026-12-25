/** One instanced mesh of small cards: matrix, colour with opacity, and one number for the shader per instance. */
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, PlaneGeometry } from 'three/webgpu';
import type { BufferGeometry, Material, Matrix4, Object3D } from 'three/webgpu';
import { MODULE_NAME } from './sites.ts';

export class CardBatch {
  readonly mesh: InstancedMesh;
  readonly capacity: number;
  private readonly tint: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;
  private n = 0;

  constructor(parent: Object3D, name: string, geometry: BufferGeometry, material: Material, capacity: number, order: number) {
    this.capacity = capacity;
    this.tint = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.look = new InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.tint.setUsage(DynamicDrawUsage);
    this.look.setUsage(DynamicDrawUsage);
    geometry.setAttribute('aTint', this.tint);
    geometry.setAttribute('aLook', this.look);
    const mesh = this.mesh = new InstancedMesh(geometry, material, capacity);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    // The instances move every frame, so a stored bounding sphere would be wrong.
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    parent.add(mesh);
    this.clear();
  }

  begin(): void { this.n = 0; }

  /** Adds one card. A card with a number that is not finite is left out, so nothing broken ever reaches the GPU. */
  push(m: Matrix4, r: number, g: number, b: number, opacity: number, look: number): void {
    if (this.n >= this.capacity || !(opacity > 0.002) || !Number.isFinite(r + g + b + opacity + look)) return;
    for (let i = 0; i < 16; i++) if (!Number.isFinite(m.elements[i])) return;
    this.mesh.setMatrixAt(this.n, m);
    this.tint.setXYZW(this.n, r, g, b, opacity);
    this.look.setX(this.n++, look);
  }

  /** Shows what was added since begin(). An empty batch is hidden and costs no draw call. */
  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n > 0) this.mesh.instanceMatrix.needsUpdate = this.tint.needsUpdate = this.look.needsUpdate = true;
  }

  clear(): void {
    this.begin();
    this.end();
  }

  dispose(): void {
    this.clear();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

/** Upright card of one by one metre. */
export const createCard = (): BufferGeometry => new PlaneGeometry(1, 1);

/** The same card with a slight curl, so that a leaf catches light while it turns. */
export function createLeafCard(): BufferGeometry {
  const g = new PlaneGeometry(1, 1, 2, 1), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setZ(i, 0.4 * p.getX(i) ** 2);
  g.computeVertexNormals();
  return g;
}

/** One instanced mesh of cards of one by one metre: a matrix and four numbers for the shader per card. */
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, PlaneGeometry } from 'three/webgpu';
import type { Material, Matrix4, Object3D } from 'three/webgpu';
import { MODULE_NAME } from './config.ts';

export class CardBatch {
  readonly mesh: InstancedMesh;
  readonly capacity: number;
  private readonly data: InstancedBufferAttribute;
  private n = 0;

  constructor(parent: Object3D, name: string, material: Material, capacity: number, order: number) {
    const geometry = new PlaneGeometry(1, 1);
    this.capacity = capacity;
    this.data = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.data.setUsage(DynamicDrawUsage);
    geometry.setAttribute('aCard', this.data);
    const mesh = this.mesh = new InstancedMesh(geometry, material, capacity);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    // The cards follow the vehicle, so a stored bounding sphere would be wrong.
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    parent.add(mesh);
    this.clear();
  }

  begin(): void { this.n = 0; }

  /** Adds one card. A card with a number that is not finite is left out, so nothing broken reaches the GPU. */
  push(m: Matrix4, a: number, b: number, c: number, d: number): void {
    if (this.n >= this.capacity || !Number.isFinite(a + b + c + d)) return;
    for (let i = 0; i < 16; i++) if (!Number.isFinite(m.elements[i])) return;
    this.mesh.setMatrixAt(this.n, m);
    this.data.setXYZW(this.n++, a, b, c, d);
  }

  /** Shows what was added since begin(). An empty batch is hidden and costs no draw call. */
  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n > 0) this.mesh.instanceMatrix.needsUpdate = this.data.needsUpdate = true;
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

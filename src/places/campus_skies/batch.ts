/** One instanced mesh. Every instance has a matrix and two vec4: aTint (colour and opacity) and aLook (numbers for the shader). */
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh } from 'three/webgpu';
import type { BufferGeometry, Material, Matrix4, Object3D } from 'three/webgpu';
import { MODULE_NAME } from './sites.ts';

export class SkyBatch {
  readonly mesh: InstancedMesh;
  readonly capacity: number;
  private readonly tint: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;
  private n = 0;

  constructor(parent: Object3D, name: string, geometry: BufferGeometry, material: Material, capacity: number, order: number) {
    this.capacity = capacity;
    this.tint = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.look = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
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

  /** Adds one instance. One with a number that is not finite is left out, so nothing broken ever reaches the GPU. */
  push(m: Matrix4, r: number, g: number, b: number, opacity: number, l0: number, l1: number, l2: number, l3: number): void {
    if (this.n >= this.capacity || !(opacity > 0.002) || !Number.isFinite(r + g + b + opacity + l0 + l1 + l2 + l3)) return;
    for (let i = 0; i < 16; i++) if (!Number.isFinite(m.elements[i])) return;
    this.mesh.setMatrixAt(this.n, m);
    this.tint.setXYZW(this.n, r, g, b, opacity);
    this.look.setXYZW(this.n++, l0, l1, l2, l3);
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

import { InstancedBufferAttribute, InstancedBufferGeometry, Mesh } from 'three/webgpu';
import type { Material, Object3D } from 'three/webgpu';

/** Level whose outline is good enough for the shadow of something drawn at a level. */
export const shadowLevel = (level: number, levels: number): number => Math.min(level + 1, levels - 1);

/**
 * Throws shadows and is never seen. The sun draws everything once per cascade, so shadows come from a coarser level than the picture,
 * and nothing is drawn twice while two levels fade into each other. It shares all vertex data with the visible mesh of its level.
 */
export class ShadowMesh {
  readonly mesh: Mesh; private readonly geometry = new InstancedBufferGeometry(); private readonly slots: InstancedBufferAttribute; private readonly list: Uint32Array; private count = 0;
  constructor(of: InstancedBufferGeometry, material: Material, name: string, parent: Object3D) {
    for (const [n, a] of Object.entries(of.attributes)) if (n !== 'aSlot') this.geometry.setAttribute(n, a); this.geometry.setIndex(of.index);
    this.list = new Uint32Array((of.getAttribute('aSlot').array as Uint32Array).length); this.slots = new InstancedBufferAttribute(this.list, 1); this.geometry.setAttribute('aSlot', this.slots); this.geometry.instanceCount = 0;
    const m = this.mesh = new Mesh(this.geometry, material); m.name = name + ' shadow'; m.frustumCulled = false; m.castShadow = true; m.visible = false; m.matrixAutoUpdate = false; parent.add(m);
    // Outside the shadow passes there are no instances and the renderer skips the mesh.
    m.onBeforeShadow = () => { this.geometry.instanceCount = this.count; }; m.onAfterShadow = () => { this.geometry.instanceCount = 0; };
  }
  begin(): void { this.count = 0; }
  push(slot: number): void { if (this.count < this.list.length) this.list[this.count++] = (slot | (255 << 16)) >>> 0; }
  end(): boolean { const n = this.count; this.mesh.visible = n > 0; if (n > 0) { this.slots.clearUpdateRanges(); this.slots.addUpdateRange(0, n); this.slots.needsUpdate = true; } return n > 0; }
  dispose(): void { this.geometry.dispose(); }
}

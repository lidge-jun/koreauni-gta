import type { Material, Mesh, Node, Texture } from 'three/webgpu';

interface Sheet { isTextureNode?: boolean; value: Texture; onObjectUpdate(f: (e: { object: Mesh }) => Texture | undefined): unknown }
const sheetOf = (m: Material): Sheet | null => { let found: Sheet | null = null; (m as { colorNode?: Node | null }).colorNode?.traverse((n) => { const t = n as unknown as Sheet; if (t.isTextureNode) found ??= t; }); return found; };
/**
 * The city paints one sheet of signs for each square and makes a material for it. The materials differ in nothing but the picture, and three.js
 * wrote and looked up their shaders again for every square that came into reach. Here all signs wear one material that asks each mesh for its sheet.
 */
export class Signs {
  private shared: Material | null = null;
  /** Call with a new mesh of signs before it is first drawn. */
  dress(mesh: Mesh): void {
    const own = mesh.material as Material, sheet = sheetOf(own); if (!sheet || own === this.shared) return; mesh.userData.sheet = sheet.value;
    // A copy, because the first square takes its own material along when it goes.
    if (!this.shared) { sheet.onObjectUpdate(({ object }) => object.userData.sheet as Texture | undefined); this.shared = own.clone(); this.shared.name = own.name; }
    mesh.material = this.shared;
  }
  dispose(): void { this.shared?.dispose(); this.shared = null; }
}

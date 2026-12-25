/** Runtime of 'water_craft': shows the sites near the camera and hands time and light to the shaders. */
import { Group, Mesh } from 'three/webgpu';
import type { BufferGeometry, Material } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import { buildWaterGeometry } from './geometry.ts';
import type { WaterGeometry } from './geometry.ts';
import { createWaterMaterials } from './materials.ts';
import type { WaterMaterials } from './materials.ts';
import type { Range } from './mesh.ts';
import { MODULE_NAME, SITES, createWaterLight, finite, inReach, readWaterLight } from './sites.ts';

/** The shaders repeat their time after an hour, so that it stays precise enough for the waves, seconds. */
const TURN_S = 3600;

export interface WaterStats {
  readonly visibleDrawCalls: number;
  readonly totalDrawCalls: number;
  readonly pointLights: number;
  readonly triangles: number;
  /** ids of the sites that are drawn */ readonly sites: readonly string[];
  readonly disposed: boolean;
}

export class WaterCraftSystem {
  readonly root = new Group();
  readonly geometry: WaterGeometry;
  readonly materials: WaterMaterials;
  readonly meshes: { readonly stone: Mesh; readonly surface: Mesh; readonly falls: Mesh; readonly spray: Mesh };

  private readonly s: Services;
  private readonly parts: readonly (readonly [Mesh, readonly Range[]])[];
  private readonly light = createWaterLight();
  private timeS = 0;
  /** First and last site that is drawn; -1 when there is none. */
  private first = -1;
  private last = -1;
  private disposed = false;

  constructor(s: Services) {
    this.s = s;
    this.root.name = MODULE_NAME;
    this.root.matrixAutoUpdate = false;
    this.geometry = buildWaterGeometry(s.world);
    this.materials = createWaterMaterials();
    const { geometry: g, materials: m } = this, make = (name: string, geometry: BufferGeometry, material: Material, order: number): Mesh => {
      const mesh = new Mesh(geometry, material);
      mesh.name = MODULE_NAME + '.' + name;
      mesh.castShadow = false;
      mesh.receiveShadow = name === 'stone' || name === 'surface';
      mesh.renderOrder = order;
      mesh.visible = false;
      mesh.matrixAutoUpdate = false;
      this.root.add(mesh);
      return mesh;
    };
    this.meshes = { stone: make('stone', g.stone, m.stone, 0), surface: make('surface', g.surface, m.surface, 2), falls: make('falls', g.falls, m.falls, 3), spray: make('spray', g.spray, m.spray, 4) };
    this.parts = [[this.meshes.stone, g.ranges.stone], [this.meshes.surface, g.ranges.surface], [this.meshes.falls, g.ranges.falls], [this.meshes.spray, g.ranges.spray]];
    s.scene.add(this.root);
    this.update(0);
  }

  // ---- frame

  /** Draws the sites from first to last. They are neighbours in every mesh, so one draw call shows them all. */
  private show(first: number, last: number): void {
    if (first === this.first && last === this.last) return;
    this.first = first;
    this.last = last;
    for (const [mesh, ranges] of this.parts) {
      let count = 0;
      const sphere = mesh.geometry.boundingSphere!.makeEmpty();
      for (let i = first; i >= 0 && i <= last; i++) { count += ranges[i].count; const own = ranges[i].sphere; if (own) if (sphere.isEmpty()) sphere.copy(own); else sphere.union(own); }
      mesh.visible = count > 0;
      mesh.geometry.setDrawRange(count > 0 ? ranges[first].start : 0, count);
    }
    this.root.visible = this.parts.some(([mesh]) => mesh.visible);
  }

  update(frameDt: number): void {
    if (this.disposed) return;
    const { camera, environment } = this.s, { x, z } = camera.position;
    this.timeS = (this.timeS + Math.min(0.25, Math.max(0, finite(frameDt, 0)))) % TURN_S;
    let first = -1, last = -1;
    // Without a camera there is no distance to judge, and nothing is drawn.
    if (Number.isFinite(x + z)) for (let i = 0; i < SITES.length; i++) if (this.geometry.shapes[i] && inReach(SITES[i].x, SITES[i].z, x, z)) { if (first < 0) first = i; last = i; }
    this.show(first, last);
    if (first >= 0) this.materials.update(readWaterLight(environment, this.light), this.timeS);
    this.root.visible = first >= 0;
  }

  // ---- inspection

  get isDisposed(): boolean { return this.disposed; }
  get stats(): WaterStats {
    let pointLights = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLights++; });
    return {
      visibleDrawCalls: this.root.visible ? this.parts.filter(([mesh]) => mesh.visible).length : 0, totalDrawCalls: this.parts.length, pointLights, triangles: this.geometry.triangles,
      sites: this.first < 0 ? [] : SITES.slice(this.first, this.last + 1).map((p) => p.id), disposed: this.disposed,
    };
  }

  reset(): void {
    if (this.disposed) return;
    this.timeS = 0;
    this.update(0);
  }

  dispose(): void {
    if (this.disposed) return;
    this.show(-1, -1);
    this.disposed = true;
    for (const [mesh] of this.parts) { mesh.removeFromParent(); mesh.geometry.dispose(); }
    this.materials.dispose();
    this.root.visible = false;
    this.root.removeFromParent();
  }
}

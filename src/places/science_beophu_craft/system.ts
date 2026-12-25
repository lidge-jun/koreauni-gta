/**
 * Runtime of `science_beophu_craft`: ten InstancedMeshes over two atlas materials and one glass.
 * Decoration only: no point lights, no shadow casting and nothing for the physics.
 */
import { Box3, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Quaternion, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Node } from 'three/webgpu';
import { attribute, float, mix, texture, uniform, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import type { BuildingId } from '../../contracts/world.ts';
import { ATLAS_H, ATLAS_W, bladeCell, createBeophuAtlas, createScienceAtlas, fasciaCell, totemCell } from './atlas.ts';
import type { Atlas, Rect } from './atlas.ts';
import {
  buildAcUnit,
  buildAwning,
  buildBalustradeFrame,
  buildBalustradeGlass,
  buildBladeSign,
  buildFasciaSign,
  buildLouverFin,
  buildSolarTable,
  buildSunshade,
  buildTotem,
} from './geometry.ts';
import { CRAFT_SITES, CULL_DISTANCE_M, EXTENTS, MODULE_NAME } from './sites.ts';
import type { CraftKind, CraftSite } from './sites.ts';

export type CraftServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;
export interface PlacedCraft { readonly site: CraftSite; /** height of its lower edge above sea level, metres */ readonly y: number }
export interface CraftStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly instances: number;
  readonly visibleInstances: number;
  readonly visibleTriangles: number;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  readonly night: number;
  readonly emissiveStrength: number;
  readonly disposed: boolean;
}

type Surface = 'science' | 'glass' | 'beophu';
interface LayerSpec { readonly name: string; readonly kind: CraftKind; readonly surface: Surface; readonly build: () => BufferGeometry; readonly cell?: (i: number) => Rect }
const LAYERS: readonly LayerSpec[] = [
  { name: 'totem', kind: 'totem', surface: 'science', build: buildTotem, cell: totemCell },
  { name: 'solar_table', kind: 'solar', surface: 'science', build: buildSolarTable },
  { name: 'louver_fin', kind: 'louver', surface: 'science', build: buildLouverFin },
  { name: 'sunshade', kind: 'shade', surface: 'science', build: buildSunshade },
  { name: 'balustrade_frame', kind: 'balustrade', surface: 'science', build: buildBalustradeFrame },
  { name: 'balustrade_glass', kind: 'balustrade', surface: 'glass', build: buildBalustradeGlass },
  { name: 'fascia_sign', kind: 'fascia', surface: 'beophu', build: buildFasciaSign, cell: fasciaCell },
  { name: 'blade_sign', kind: 'blade', surface: 'beophu', build: buildBladeSign, cell: bladeCell },
  { name: 'ac_unit', kind: 'ac_unit', surface: 'beophu', build: buildAcUnit },
  { name: 'awning', kind: 'awning', surface: 'beophu', build: buildAwning },
];

/** One list of per-instance numbers: everything as placed, and what the graphics card gets. */
interface Column { readonly size: number; readonly all: Float32Array; readonly shown: InstancedBufferAttribute }
interface CraftLayer {
  readonly mesh: InstancedMesh;
  readonly placed: readonly PlacedCraft[];
  readonly columns: readonly Column[];
  /** 1 for every instance that is drawn at the moment */
  readonly active: Uint8Array;
  readonly box: Box3;
  readonly sphere: Sphere;
}

/** Strength of the lit parts by day and in the middle of the night. */
export const EMISSIVE_DAY = 0.04;
export const EMISSIVE_NIGHT = 1.5;
const UP = new Vector3(0, 1, 0);
const TMP = new Vector3();

export class ScienceBeophuCraftSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedCraft[];
  readonly atlases: { readonly science: Atlas; readonly beophu: Atlas };
  readonly materials: Readonly<Record<Surface, MeshStandardNodeMaterial>>;

  private readonly s: CraftServices;
  private readonly layers: CraftLayer[] = [];
  private readonly night = uniform(0);
  private disposed = false;

  constructor(s: CraftServices) {
    this.s = s;
    this.root.name = MODULE_NAME;
    this.placements = CRAFT_SITES.flatMap((site) => {
      const y = this.footHeight(site);
      return y === null ? [] : [{ site, y }];
    });
    this.atlases = { science: createScienceAtlas(), beophu: createBeophuAtlas() };
    this.materials = { science: this.painted('science', this.atlases.science), beophu: this.painted('beophu', this.atlases.beophu), glass: this.glass() };
    for (const spec of LAYERS) this.layers.push(this.buildLayer(spec));
    s.scene.add(this.root);
    this.updateEnvironment();
    this.updateCulling();
  }

  /** Null when the map no longer has the building that should carry it. */
  private footHeight(site: CraftSite): number | null {
    const { world } = this.s;
    if (site.y !== undefined) return site.y;
    if (site.kind === 'solar') return world.building(site.host as BuildingId)?.roofY ?? null;
    // A pillar stands on the highest ground below it. Its footing reaches down to the rest.
    const { halfW, front } = EXTENTS[site.kind];
    const sin = Math.sin(site.yaw);
    const cos = Math.cos(site.yaw);
    let y = -Infinity;
    for (const u of [-halfW, 0, halfW]) {
      for (const v of [-front, 0, front]) {
        const x = site.x + u * cos + v * sin;
        const z = site.z - u * sin + v * cos;
        y = Math.max(y, world.ground(x, z)?.y ?? world.terrainHeight(x, z));
      }
    }
    return Number.isFinite(y) ? y : null;
  }

  /** Surface that reads its colours from an atlas. What shines at night comes from the second picture. */
  private painted(name: string, atlas: Atlas): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial({ name: `${MODULE_NAME}.${name}` });
    const map = attribute<'vec4'>('aMap', 'vec4');
    const paint = attribute<'vec4'>('aPaint', 'vec4');
    const at = map.xy.add(attribute<'vec2'>('aCell', 'vec2').mul(map.w));
    m.colorNode = texture(atlas.colour, at).rgb.mul(paint.xyz) as Node<'vec3'>;
    m.roughnessNode = paint.w;
    m.metalnessNode = map.z;
    m.emissiveNode = texture(atlas.glow, at).rgb.mul(mix(float(EMISSIVE_DAY), float(EMISSIVE_NIGHT), this.night)) as Node<'vec3'>;
    return m;
  }

  private glass(): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial({ name: `${MODULE_NAME}.glass`, color: 0xa9cfca, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.3, depthWrite: false });
    // The strip of light in the shoe catches the lower edge of the pane.
    m.emissiveNode = vec3(1, 0.86, 0.66).mul(this.night.mul(0.07));
    return m;
  }

  private buildLayer(spec: LayerSpec): CraftLayer {
    const placed = this.placements.filter((p) => p.site.kind === spec.kind);
    const n = placed.length;
    const geometry = spec.build();
    const mesh = new InstancedMesh(geometry, this.materials[spec.surface], n);
    mesh.name = `${MODULE_NAME}.${spec.name}`;
    mesh.castShadow = false;
    mesh.receiveShadow = spec.surface !== 'glass';
    mesh.matrixAutoUpdate = false;
    if (spec.surface === 'glass') mesh.renderOrder = 3;

    const matrices = new Float32Array(n * 16);
    const colours = new Float32Array(n * 3);
    const cells = new Float32Array(n * 2);
    const matrix = new Matrix4();
    const turn = new Quaternion();
    const scale = new Vector3();
    const colour = new Color();
    const first = spec.cell?.(0);
    placed.forEach(({ site, y }, i) => {
      matrix.compose(TMP.set(site.x, y, site.z), turn.setFromAxisAngle(UP, site.yaw), scale.set(site.scaleX, site.scaleY, 1)).toArray(matrices, i * 16);
      colour.setHex(site.tint).toArray(colours, i * 3);
      if (!spec.cell || !first) return;
      const c = spec.cell(site.cell);
      cells[i * 2] = (c.x - first.x) / ATLAS_W;
      cells[i * 2 + 1] = (c.y - first.y) / ATLAS_H;
    });
    const column = (all: Float32Array, size: number): Column => ({ all, size, shown: new InstancedBufferAttribute(all.slice(), size) });
    const columns = [column(matrices, 16), column(colours, 3), column(cells, 2)] as const;
    mesh.instanceMatrix = columns[0].shown;
    mesh.instanceColor = columns[1].shown;
    geometry.setAttribute('aCell', columns[2].shown);

    const box = new Box3();
    const sphere = new Sphere();
    mesh.boundingBox = box;
    mesh.boundingSphere = sphere;
    const layer: CraftLayer = { mesh, placed, columns, active: new Uint8Array(n).fill(1), box, sphere };
    this.fitBounds(layer);
    this.root.add(mesh);
    return layer;
  }

  private fitBounds(layer: CraftLayer): void {
    layer.box.makeEmpty();
    layer.placed.forEach(({ site, y }, i) => {
      if (!layer.active[i]) return;
      const e = EXTENTS[site.kind];
      const r = Math.hypot(e.halfW * site.scaleX, Math.max(e.back, e.front)) + 0.1;
      layer.box.expandByPoint(TMP.set(site.x - r, y - 0.5, site.z - r));
      layer.box.expandByPoint(TMP.set(site.x + r, y + e.height * site.scaleY + 0.1, site.z + r));
    });
    if (!layer.box.isEmpty()) layer.box.getBoundingSphere(layer.sphere);
  }

  /** Keeps what stands within CULL_DISTANCE_M on the ground plane. Buffers change only when that set does. */
  updateCulling(camX = this.s.camera?.position.x, camZ = this.s.camera?.position.z): void {
    if (this.disposed || camX === undefined || camZ === undefined || !Number.isFinite(camX) || !Number.isFinite(camZ)) return;
    for (const layer of this.layers) {
      const { mesh, placed, active, columns } = layer;
      let changed = false;
      for (let i = 0; i < placed.length; i++) {
        const { x, z } = placed[i]!.site;
        const on = (x - camX) ** 2 + (z - camZ) ** 2 <= CULL_DISTANCE_M ** 2 ? 1 : 0;
        if (on === active[i]) continue;
        active[i] = on;
        changed = true;
      }
      if (!changed) continue;
      let count = 0;
      for (let i = 0; i < placed.length; i++) {
        if (!active[i]) continue;
        for (const { size, all, shown } of columns) for (let k = 0; k < size; k++) shown.array[count * size + k] = all[i * size + k]!;
        count++;
      }
      mesh.count = count;
      mesh.visible = count > 0;
      for (const { shown } of columns) shown.needsUpdate = true;
      this.fitBounds(layer);
    }
  }

  /** Signs and lamps come on with the night. */
  updateEnvironment(night = this.s.environment?.night ?? 0): void {
    if (this.disposed) return;
    this.night.value = Number.isFinite(night) ? Math.max(0, Math.min(1, night)) : 0;
  }

  get nightFactor(): number {
    return this.night.value;
  }
  get emissiveStrength(): number {
    return EMISSIVE_DAY + (EMISSIVE_NIGHT - EMISSIVE_DAY) * this.night.value;
  }
  get isDisposed(): boolean {
    return this.disposed;
  }
  get meshes(): readonly InstancedMesh[] {
    return this.layers.map((l) => l.mesh);
  }

  /** What is drawn at the moment, once each even where two meshes share a placement. */
  visiblePlacements(): PlacedCraft[] {
    const out = new Set<PlacedCraft>();
    for (const l of this.layers) l.placed.forEach((p, i) => { if (l.active[i]) out.add(p); });
    return [...out];
  }

  stats(): CraftStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    const shown = this.layers.filter((l) => l.mesh.visible && l.mesh.count > 0);
    return {
      drawCalls: this.layers.length,
      visibleDrawCalls: shown.length,
      instances: this.layers.reduce((n, l) => n + l.placed.length, 0),
      visibleInstances: shown.reduce((n, l) => n + l.mesh.count, 0),
      visibleTriangles: shown.reduce((n, l) => n + (l.mesh.count * l.mesh.geometry.index!.count) / 3, 0),
      pointLightCount,
      colliderCount: 0,
      night: this.nightFactor,
      emissiveStrength: this.emissiveStrength,
      disposed: this.disposed,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const { mesh } of this.layers) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.layers.length = 0;
    for (const m of Object.values(this.materials)) m.dispose();
    for (const a of Object.values(this.atlases)) {
      a.colour.dispose();
      a.glow.dispose();
    }
    this.root.clear();
    this.root.removeFromParent();
  }
}

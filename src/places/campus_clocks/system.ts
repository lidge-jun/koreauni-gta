/**
 * The four clocks in the world: four instanced meshes, no light, no shadow casting, nothing for the physics.
 * update*() allocate nothing: every matrix is written straight into the instance buffers.
 */
import { Box3, Color, DynamicDrawUsage, Group, InstancedMesh, MeshStandardMaterial, MeshStandardNodeMaterial, Sphere } from 'three/webgpu';
import type { BufferGeometry, Material, Node, Texture } from 'three/webgpu';
import { attribute, float, uniform } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { buildBody, buildDial, buildHourHand, buildMinuteHand, CLOCK_HEIGHT_M, createDialTexture, DIAL_Y_M, DIAL_Z_M, FOUNDATION_M } from './geometry.ts';
import { CLOCK_SITES, CULL_DISTANCE_M, dialGlow, hourAngle, minuteAngle, MODULE_NAME, PLINTH_HALF_M, wrapMinutes } from './sites.ts';
import type { ClockSite } from './sites.ts';

export type CampusClocksServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;

export interface PlacedClock {
  readonly site: ClockSite;
  /** Height of the upper edge of the ground below the plinth, metres. */
  readonly y: number;
  readonly sin: number;
  readonly cos: number;
}
export interface CampusClocksStats {
  readonly drawCalls: number;
  readonly visibleDrawCalls: number;
  readonly visibleClocks: number;
  readonly triangles: number;
  readonly pointLightCount: number;
  readonly colliderCount: number;
  /** Minutes since midnight that the hands show, or -1 before the first time was known. */
  readonly shownMinutes: number;
  readonly glow: number;
  readonly disposed: boolean;
}

const WARM = 0xffe3b3;
const CULL_SQ = CULL_DISTANCE_M ** 2;
const share = (v: number | undefined): number => (v !== undefined && v > 0 ? Math.min(1, v) : 0);

/** Stands on the highest ground below the plinth; the foundation reaches down to the lowest. Null without solid ground. */
function placeClock(world: Services['world'], site: ClockSite): PlacedClock | null {
  const sin = Math.sin(site.yaw);
  const cos = Math.cos(site.yaw);
  let y = -Infinity;
  for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) {
    const x = site.x + (u * cos + v * sin) * PLINTH_HALF_M;
    const z = site.z + (v * cos - u * sin) * PLINTH_HALF_M;
    const h = world.ground(x, z)?.y ?? world.terrainHeight(x, z);
    if (!Number.isFinite(h)) return null;
    y = Math.max(y, h);
  }
  return Number.isFinite(site.x + site.z + sin) ? { site, y, sin, cos } : null;
}

/**
 * Writes one matrix. The local x axis points to the right of somebody who reads the dial, y upwards and z towards the reader.
 * side is 1 for the front and -1 for the back. A positive angle turns clockwise for the reader.
 */
function write(out: { [n: number]: number }, slot: number, p: PlacedClock, up: number, ahead: number, side: number, angle: number): void {
  const at = slot * 16;
  const rx = p.cos * side;
  const rz = -p.sin * side;
  const nx = p.sin * side;
  const nz = p.cos * side;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  out[at] = c * rx;
  out[at + 1] = -s;
  out[at + 2] = c * rz;
  out[at + 3] = 0;
  out[at + 4] = s * rx;
  out[at + 5] = c;
  out[at + 6] = s * rz;
  out[at + 7] = 0;
  out[at + 8] = nx;
  out[at + 9] = 0;
  out[at + 10] = nz;
  out[at + 11] = 0;
  out[at + 12] = p.site.x + nx * ahead;
  out[at + 13] = p.y + up;
  out[at + 14] = p.site.z + nz * ahead;
  out[at + 15] = 1;
}

export class CampusClocksSystem {
  readonly root = new Group();
  readonly placements: readonly PlacedClock[];
  readonly dialTexture: Texture;
  readonly body: InstancedMesh;
  readonly dials: InstancedMesh;
  readonly hourHands: InstancedMesh;
  readonly minuteHands: InstancedMesh;
  readonly dialMaterial: MeshStandardMaterial;
  readonly castMaterial: MeshStandardNodeMaterial;

  readonly #s: CampusClocksServices;
  readonly #meshes: readonly InstancedMesh[];
  readonly #box = new Box3();
  readonly #sphere = new Sphere();
  readonly #wet = uniform(0);
  /** Bit n is set while clock n is drawn. */
  #shown = -1;
  #minutes = -1;
  #handsDue = true;
  #disposed = false;

  constructor(s: CampusClocksServices, sites: readonly ClockSite[] = CLOCK_SITES) {
    this.#s = s;
    this.root.name = MODULE_NAME;
    this.placements = sites.map((site) => placeClock(s.world, site)).filter((p) => p !== null);
    this.dialTexture = createDialTexture();

    const cast = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.cast' });
    const surface = attribute<'vec2'>('aSurface', 'vec2');
    cast.colorNode = attribute<'vec3'>('aColour', 'vec3').mul(float(1).sub(this.#wet.mul(0.18))) as Node<'vec3'>;
    cast.roughnessNode = surface.x.mul(float(1).sub(this.#wet.mul(0.4)));
    cast.metalnessNode = surface.y;
    this.castMaterial = cast;
    this.dialMaterial = new MeshStandardMaterial({
      name: MODULE_NAME + '.dial', map: this.dialTexture, roughness: 0.5, metalness: 0,
      emissive: new Color(WARM), emissiveMap: this.dialTexture, emissiveIntensity: 0,
    });

    const n = this.placements.length;
    this.body = this.#mesh('body', buildBody(), cast, n);
    this.dials = this.#mesh('dials', buildDial(), this.dialMaterial, n * 2);
    this.hourHands = this.#mesh('hour_hands', buildHourHand(), cast, n * 2);
    this.minuteHands = this.#mesh('minute_hands', buildMinuteHand(), cast, n * 2);
    this.hourHands.instanceMatrix.setUsage(DynamicDrawUsage);
    this.minuteHands.instanceMatrix.setUsage(DynamicDrawUsage);
    this.#meshes = [this.body, this.dials, this.hourHands, this.minuteHands];
    s.scene.add(this.root);
    this.reset();
  }

  #mesh(name: string, geometry: BufferGeometry, material: Material, count: number): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, count);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.boundingBox = this.#box;
    mesh.boundingSphere = this.#sphere;
    this.root.add(mesh);
    return mesh;
  }

  /** Keeps the clocks within CULL_DISTANCE_M on the ground plane. A broken camera keeps the last picture. */
  updateCulling(): void {
    if (this.#disposed) return;
    const at = this.#s.camera?.position;
    if (at && !Number.isFinite(at.x + at.z)) return;
    let mask = 0;
    for (let i = 0; i < this.placements.length; i++) {
      const { site } = this.placements[i]!;
      if (!at || (site.x - at.x) ** 2 + (site.z - at.z) ** 2 <= CULL_SQ) mask |= 1 << i;
    }
    if (mask !== this.#shown) this.#show(mask);
  }

  #show(mask: number): void {
    this.#shown = mask;
    this.#handsDue = true;
    this.#box.makeEmpty();
    let n = 0;
    for (let i = 0; i < this.placements.length; i++) {
      if (!(mask & (1 << i))) continue;
      const p = this.placements[i]!;
      write(this.body.instanceMatrix.array, n, p, 0, 0, 1, 0);
      write(this.dials.instanceMatrix.array, n * 2, p, DIAL_Y_M, DIAL_Z_M, 1, 0);
      write(this.dials.instanceMatrix.array, n * 2 + 1, p, DIAL_Y_M, DIAL_Z_M, -1, 0);
      const { min, max } = this.#box;
      min.set(Math.min(min.x, p.site.x - 0.75), Math.min(min.y, p.y - FOUNDATION_M), Math.min(min.z, p.site.z - 0.75));
      max.set(Math.max(max.x, p.site.x + 0.75), Math.max(max.y, p.y + CLOCK_HEIGHT_M), Math.max(max.z, p.site.z + 0.75));
      n++;
    }
    if (n > 0) this.#box.getBoundingSphere(this.#sphere);
    else this.#sphere.makeEmpty();
    for (const mesh of this.#meshes) {
      mesh.count = mesh === this.body ? n : n * 2;
      mesh.visible = n > 0;
    }
    this.body.instanceMatrix.needsUpdate = true;
    this.dials.instanceMatrix.needsUpdate = true;
  }

  /** Turns all hands to environment.clockMinutes. A broken clock keeps the last time. */
  updateHands(): void {
    if (this.#disposed) return;
    const now = wrapMinutes(this.#s.environment?.clockMinutes ?? 0);
    // False for NaN.
    if (now >= 0 && now !== this.#minutes) {
      this.#minutes = now;
      this.#handsDue = true;
    }
    if (!this.#handsDue || this.#shown === 0) return;
    this.#handsDue = false;
    const minutes = Math.max(0, this.#minutes);
    const hour = hourAngle(minutes);
    const minute = minuteAngle(minutes);
    let slot = 0;
    for (let i = 0; i < this.placements.length; i++) {
      if (!(this.#shown & (1 << i))) continue;
      const p = this.placements[i]!;
      for (let side = 1; side >= -1; side -= 2) {
        write(this.hourHands.instanceMatrix.array, slot, p, DIAL_Y_M, DIAL_Z_M, side, hour);
        write(this.minuteHands.instanceMatrix.array, slot, p, DIAL_Y_M, DIAL_Z_M, side, minute);
        slot++;
      }
    }
    this.hourHands.instanceMatrix.needsUpdate = true;
    this.minuteHands.instanceMatrix.needsUpdate = true;
  }

  /** The dials light themselves at night, and rain darkens stone and iron. */
  updateNight(): void {
    if (this.#disposed) return;
    this.dialMaterial.emissiveIntensity = dialGlow(this.#s.environment?.night);
    this.#wet.value = share(this.#s.environment?.wetness);
  }

  /** Back to the state after the start, for the present camera and time. May be repeated. */
  reset(): void {
    if (this.#disposed) return;
    if (this.#shown === -1) this.#show((1 << this.placements.length) - 1);
    this.updateCulling();
    this.#handsDue = true;
    this.updateHands();
    this.updateNight();
  }

  get meshes(): readonly InstancedMesh[] { return this.#meshes; }

  stats(): CampusClocksStats {
    let pointLightCount = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLightCount++; });
    const drawn = this.#disposed ? [] : this.#meshes.filter((m) => m.visible && m.count > 0);
    return {
      drawCalls: this.root.children.length,
      visibleDrawCalls: drawn.length,
      visibleClocks: this.#disposed ? 0 : this.body.count,
      triangles: drawn.reduce((n, m) => n + (m.count * m.geometry.index!.count) / 3, 0),
      pointLightCount,
      colliderCount: 0,
      shownMinutes: this.#minutes,
      glow: this.dialMaterial.emissiveIntensity,
      disposed: this.#disposed,
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const m of this.#meshes) {
      m.geometry.dispose();
      m.dispose();
    }
    this.castMaterial.dispose();
    this.dialMaterial.dispose();
    this.dialTexture.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}

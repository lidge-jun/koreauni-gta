/**
 * Draws the road paint, the lights for people and the street signs.
 *
 * Five instanced meshes, no lights, no shadows, no colliders. Everything is laid out once from world.json. After that a frame only decides
 * which places are near enough, and which lamps are lit. Buffers are written when one of these two changes.
 */
import { Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardNodeMaterial } from 'three/webgpu';
import type { BufferGeometry, Material, Node } from 'three/webgpu';
import { attribute, float, mix, texture, uniform, uv, vec3 } from 'three/tsl';
import type { Services } from '../../contracts/loop.ts';
import { CULL_DISTANCE, MODULE_NAME } from './config.ts';
import { buildFace, buildPaint, buildPlate, buildSignalPost, buildSignPost, FACES, FACE_Z } from './geometry.ts';
import { buildLayout, drape, samples } from './layout.ts';
import type { Layout, SignalPost, Tile } from './layout.ts';
import { blinkOn, walkLight } from './signal.ts';
import { createTextures, faceCell, PAINT_CELLS, plateCell } from './textures.ts';
import type { Cell, RoadTextures } from './textures.ts';

type RoadServices = Pick<Services, 'scene' | 'world'> & Partial<Pick<Services, 'camera' | 'environment'>>;
type V2 = Node<'vec2'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>; type F = Node<'float'>;

/** Something that is shown or hidden as a whole: a crossing with its posts, a word, a sign. */
export interface Place { readonly id: string; readonly x: number; readonly z: number; /** farthest part, metres */ readonly radius: number }
interface Item { readonly place: number; readonly matrix: Matrix4; readonly cell?: Cell }
export interface RoadStats { readonly drawCalls: number; readonly instances: number; readonly pointLights: number; readonly colliders: number; readonly visiblePlaces: number; readonly disposed: boolean }

/** An instanced mesh that keeps all its items at hand and shows those of the visible places. */
class Layer {
  readonly mesh: InstancedMesh; readonly items: readonly Item[]; readonly cells: InstancedBufferAttribute | null; readonly glow: InstancedBufferAttribute | null;
  /** Which item every drawn instance is. */ readonly shown: number[] = [];
  constructor(name: string, geometry: BufferGeometry, material: Material, items: readonly Item[], glowing = false) {
    this.items = items; const n = Math.max(1, items.length), mesh = (this.mesh = new InstancedMesh(geometry, material, n));
    this.cells = items.some((i) => i.cell) ? new InstancedBufferAttribute(new Float32Array(n * 4), 4) : null; if (this.cells) geometry.setAttribute('aCell', this.cells);
    this.glow = glowing ? new InstancedBufferAttribute(new Float32Array(n), 1) : null; if (this.glow) geometry.setAttribute('aGlow', this.glow);
    // The shown instances change with the place of the camera, so a sphere measured once would hide them.
    mesh.name = MODULE_NAME + '.' + name; mesh.frustumCulled = false; mesh.castShadow = false; mesh.count = 0; mesh.visible = false; mesh.matrixAutoUpdate = false;
  }
  show(visible: readonly boolean[]): void {
    let n = 0; this.shown.length = 0;
    this.items.forEach((item, i) => { if (!visible[item.place]) return; this.mesh.setMatrixAt(n, item.matrix); if (item.cell) this.cells!.set(item.cell, n * 4); this.shown.push(i); n++; });
    this.mesh.count = n; this.mesh.visible = n > 0; this.mesh.instanceMatrix.needsUpdate = true; if (this.cells) this.cells.needsUpdate = true;
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); (this.mesh.material as Material).dispose(); this.mesh.dispose(); }
}

/** Unit square to a piece of ground: right, along the normal, and back towards the reader. The slope is sheared in, so neighbours share their edges. */
export function tileMatrix(t: Tile): Matrix4 {
  const { fx, fz, length: l, width: w, gx, gz } = t, m = Math.hypot(gx, 1, gz);
  return new Matrix4().set(-fz * w, -gx / m, -fx * l, t.x, (gz * fx - gx * fz) * w, 1 / m, -(gx * fx + gz * fz) * l, t.y, fx * w, -gz / m, -fz * l, t.z, 0, 0, 0, 1);
}
const upright = (x: number, y: number, z: number, yaw: number): Matrix4 => new Matrix4().makeRotationY(yaw).setPosition(x, y, z);

export class RoadCraftSystem {
  readonly root = new Group(); readonly layout: Layout; readonly places: readonly Place[]; readonly tiles: readonly Tile[];
  readonly #s: RoadServices; readonly #textures: RoadTextures; readonly #layers: readonly Layer[]; readonly #lamps: Layer;
  /** For every lamp item: what it shows and which half of the round is its green. */ readonly #faces: readonly { readonly face: 'stop' | 'walk' | 'left'; readonly phase: 0 | 1 }[];
  readonly #visible: boolean[]; readonly #night = uniform(0); readonly #wet = uniform(0);
  #lit = ''; #disposed = false;

  constructor(s: RoadServices) {
    this.#s = s; this.root.name = MODULE_NAME; const layout = (this.layout = buildLayout(s.world));
    const places: Place[] = [], tiles: Tile[] = [], paint: Item[] = [], posts: Item[] = [], lamps: Item[] = [], signPosts: Item[] = [], plates: Item[] = [], faces: { face: 'stop' | 'walk' | 'left'; phase: 0 | 1 }[] = [];
    const lay = (list: readonly Tile[], place: number): void => { for (const t of list) { const [u, v, w, h] = PAINT_CELLS[t.mark.kind], [a, b, c, d] = t.part; tiles.push(t); paint.push({ place, matrix: tileMatrix(t), cell: [u + a * w, v + b * h, w * c, h * d] }); } };
    const signal = (p: SignalPost, place: number, phase: 0 | 1): void => {
      const foot = upright(p.x, p.y, p.z, Math.atan2(p.nx, p.nz)); posts.push({ place, matrix: foot });
      for (const face of ['stop', 'walk', 'left'] as const) { const { y, size } = FACES[face]; lamps.push({ place, matrix: foot.clone().multiply(new Matrix4().makeScale(size, size, 1).setPosition(0, y, FACE_Z)), cell: faceCell(face === 'left' ? 0 : face) }); faces.push({ face, phase }); }
    };
    layout.crossings.forEach((c, i) => {
      const { x, z } = c.at, reach = [...c.marks.flatMap(samples), ...c.posts.map((p) => [p.x, p.z] as const)].map(([a, b]) => Math.hypot(a - x, b - z)), place = places.push({ id: c.site.id + '.' + c.source + '.' + i, x, z, radius: Math.max(...reach) + 0.4 }) - 1;
      for (const m of c.marks) lay(drape(s.world, m), place);
      for (const p of c.posts) signal(p, place, c.phase);
    });
    for (const { near, mark: m } of layout.words) lay(drape(s.world, m), places.push({ id: near + '.' + m.kind, x: m.x, z: m.z, radius: Math.hypot(m.length, m.width) / 2 }) - 1);
    for (const p of layout.signs) {
      const place = places.push({ id: p.site.id + '.sign', x: p.x, z: p.z, radius: 1.4 }) - 1, matrix = upright(p.x, p.y, p.z, Math.atan2(-p.dz, p.dx));
      signPosts.push({ place, matrix }); plates.push({ place, matrix, cell: plateCell(p.plate) });
    }
    this.places = places; this.tiles = tiles; this.#faces = faces; this.#visible = places.map(() => false);

    const { paint: paintMap, boards } = (this.#textures = createTextures()), aCell = attribute('aCell', 'vec4') as unknown as V4, at = aCell.xy.add((uv() as unknown as V2).mul(aCell.zw));
    const paintLook = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.paint', metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const picture = texture(paintMap, at); paintLook.colorNode = vec3(picture.rgb) as unknown as V3; paintLook.opacityNode = picture.a as unknown as F; paintLook.roughnessNode = mix(float(0.72), float(0.24), this.#wet) as unknown as F;
    const steel = (name: string): MeshStandardNodeMaterial => new MeshStandardNodeMaterial({ name: MODULE_NAME + '.' + name, vertexColors: true, roughness: 0.5, metalness: 0.35 });
    const plateLook = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.plates', roughness: 0.42, metalness: 0.05 }), plateMap = vec3(texture(boards, at).rgb) as unknown as V3;
    // The film on street signs throws back the light of the street. A little glow stands for it.
    plateLook.colorNode = plateMap; plateLook.emissiveNode = plateMap.mul((this.#night as unknown as F).mul(0.32)) as unknown as V3;
    const lampLook = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.lamps', color: new Color(0x040506), roughness: 0.35, metalness: 0 }), aGlow = attribute('aGlow', 'float') as unknown as F;
    // Eyes are used to less light at night. Dark lamps keep a trace of their shape.
    lampLook.emissiveNode = vec3(texture(boards, at).rgb).mul(aGlow.mul(mix(float(4), float(2.6), this.#night)).add(0.012)) as unknown as V3;

    this.#lamps = new Layer('lamps', buildFace(), lampLook, lamps, true);
    this.#layers = [new Layer('paint', buildPaint(), paintLook, paint), new Layer('signal_posts', buildSignalPost(), steel('signal_posts'), posts), this.#lamps, new Layer('sign_posts', buildSignPost(), steel('sign_posts'), signPosts), new Layer('plates', buildPlate(), plateLook, plates)];
    for (const { mesh } of this.#layers) { mesh.receiveShadow = mesh !== this.#lamps.mesh; this.root.add(mesh); }
    // Before other see-through things on the ground, such as the shade below a bus.
    this.#layers[0]!.mesh.renderOrder = -1;
    this.root.matrixAutoUpdate = false; s.scene.add(this.root); this.frame();
  }

  /** Call every frame, after the camera. */
  frame(): void {
    if (this.#disposed) return;
    const { camera, environment } = this.#s, eye = camera?.position; let changed = this.#lit === '';
    this.places.forEach((p, i) => { const near = !eye || Math.hypot(p.x - eye.x, p.z - eye.z) + p.radius <= CULL_DISTANCE; if (near !== this.#visible[i]) { this.#visible[i] = near; changed = true; } });
    if (changed) for (const l of this.#layers) l.show(this.#visible);
    this.#night.value = Math.max(0, Math.min(1, environment?.night ?? 0)); this.#wet.value = Math.max(0, Math.min(1, environment?.wetness ?? 0));
    const clock = environment?.clockMinutes ?? 0, on = blinkOn(clock, environment?.timeScale ?? 1), lights = [walkLight(clock, 0), walkLight(clock, 1)] as const, lit = lights.map((l) => (l.walk ? 'w' + l.left + (l.blinking && !on ? '-' : '+') : 's')).join();
    if (lit !== this.#lit || changed) { this.#lit = lit; this.#light(lights, on); }
  }
  #light(lights: readonly [ReturnType<typeof walkLight>, ReturnType<typeof walkLight>], on: boolean): void {
    const { shown, glow, cells } = this.#lamps;
    shown.forEach((item, n) => {
      const { face, phase } = this.#faces[item]!, l = lights[phase];
      glow!.setX(n, face === 'stop' ? (l.walk ? 0 : 1) : l.walk && (face === 'left' || !l.blinking || on) ? 1 : 0);
      if (face === 'left') cells!.set(faceCell(l.left), n * 4);
    });
    glow!.needsUpdate = true; cells!.needsUpdate = true;
  }

  /** What the lamps of a phase show at this moment. */
  get lights(): string { return this.#lit; }
  get disposed(): boolean { return this.#disposed; }
  get drawCalls(): number { return this.#disposed ? 0 : this.#layers.filter((l) => l.mesh.visible).length; }
  get visiblePlaces(): readonly Place[] { return this.#disposed ? [] : this.places.filter((_, i) => this.#visible[i]); }
  stats(): RoadStats {
    let pointLights = 0; this.root.traverse((o) => { if ((o as { isLight?: boolean }).isLight) pointLights++; });
    return { drawCalls: this.drawCalls, instances: this.#disposed ? 0 : this.#layers.reduce((n, l) => n + l.mesh.count, 0), pointLights, colliders: 0, visiblePlaces: this.visiblePlaces.length, disposed: this.#disposed };
  }
  dispose(): void {
    if (this.#disposed) return; this.#disposed = true;
    for (const l of this.#layers) l.dispose(); this.#textures.dispose(); this.root.removeFromParent(); this.root.clear();
  }
}

import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Vector2 } from 'three/webgpu';
import type { Material, Node } from 'three/webgpu';
import { attribute, float, fract, mix, sin, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import type { FrameCtx, Services } from '../../contracts/loop.ts';
import { CIRCUITS, MODULE_NAME } from './catalog.ts';
import type { Gate } from './catalog.ts';
import { COURSES } from './controller.ts';
import type { Race } from './controller.ts';

export const CRIMSON = 0x8b0029;
export const IVORY = 0xf7f4ee;
export const INK = 0x1a1715;
/** Metres on the ground plane from the camera. */
export const CULL_DISTANCE_M = 140;
export const MAX_DRAW_CALLS = 3;
/** Between the edge of the road and the axis of a post, metres. */
export const POST_OFFSET_M = 0.45;
/** Nothing below the beam is farther from the axis of a post. */
export const POST_REACH_M = 0.16;
/** Free height below the beam, metres. The tallest bus has 3.3 m. */
export const CLEAR_M = 5;
/** The feet go into the ground, so that no gap shows on a slope. */
export const FOOT_DEPTH_M = 0.3;
/** Above the road, whose own lines lie 0.012 m high. */
export const PAINT_LIFT_M = 0.05;
const BEAM_M = 0.9;

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
export type Look = 'start' | 'checkpoint' | 'finish';

/** Letters of the panels, five rows of dots each. */
const LETTERS: Readonly<Record<string, string>> = {
  S: '### #   ###   # ###', T: '###  #   #   #   # ', A: '### # # ### # # # #', R: '### # # ##  # # # #', G: '### #   # # # # ###', O: '### # # # # # # ###', L: '#   #   #   #   ###',
  1: ' #  ##   #   #  ###', 2: '###   # ### #   ###', 3: '###   # ###   # ###', 4: '# # # # ###   #   #', 5: '### #   ###   # ###', 6: '### #   ### # # ###', 7: '###   #   #   #   #', 8: '### # # ### # # ###', 9: '### # # ###   # ###',
};
const PAINT = new Map([CRIMSON, IVORY, INK].map((hex) => [hex, new Color(hex)]));

/** Collects triangles in metres of the world. */
class Mold {
  readonly place: number[] = [];
  readonly normal: number[] = [];
  readonly colour: number[] = [];
  readonly glow: number[] = [];
  readonly uv: number[] = [];
  readonly #world: Services['world'];
  #gate: Gate = CIRCUITS[0]!.start;
  #sin = 0;
  #cos = 1;
  /** Height that y = 0 stands for. */
  base = 0;

  constructor(world: Services['world']) { this.#world = world; }

  get vertices(): number { return this.place.length / 3; }

  /** From here on x points to the right of the road and z against the way of the cars. */
  open(gate: Gate): void {
    this.#gate = gate;
    this.#sin = Math.sin(gate.yaw);
    this.#cos = Math.cos(gate.yaw);
  }
  at(x: number, z: number): [number, number] { return [this.#gate.at[0] + x * this.#cos + z * this.#sin, this.#gate.at[1] - x * this.#sin + z * this.#cos]; }
  ground(x: number, z: number): number { const [wx, wz] = this.at(x, z); return this.#world.ground(wx, wz)?.y ?? this.#world.terrainHeight(wx, wz); }

  /** Two triangles. The corners run against the clock when seen from outside. */
  quad(corners: readonly (readonly [number, number, number])[], hex: number, glow: number): void {
    const p = corners.map(([x, y, z]) => { const [wx, wz] = this.at(x, z); return [wx, y, wz] as const; }), [a, b, c] = p as [typeof p[0], typeof p[0], typeof p[0]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1, rgb = PAINT.get(hex)!;
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.place.push(...p[i]!);
      this.normal.push(nx / l, ny / l, nz / l);
      this.colour.push(rgb.r, rgb.g, rgb.b);
      this.glow.push(glow);
      this.uv.push(i === 1 || i === 2 ? 1 : 0, i > 1 ? 1 : 0);
    }
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, hex: number, glow: number): void {
    const [l, r, b, t, f, n] = [x - w / 2, x + w / 2, this.base + y - h / 2, this.base + y + h / 2, z - d / 2, z + d / 2];
    this.quad([[l, b, n], [r, b, n], [r, t, n], [l, t, n]], hex, glow);
    this.quad([[r, b, f], [l, b, f], [l, t, f], [r, t, f]], hex, glow);
    this.quad([[r, b, n], [r, b, f], [r, t, f], [r, t, n]], hex, glow);
    this.quad([[l, b, f], [l, b, n], [l, t, n], [l, t, f]], hex, glow);
    this.quad([[l, t, n], [r, t, n], [r, t, f], [l, t, f]], hex, glow);
    this.quad([[l, b, f], [r, b, f], [r, b, n], [l, b, n]], hex, glow);
  }
  /** Paint on the road, which follows every slope. */
  paint(corners: readonly (readonly [number, number])[], hex: number, glow: number): void { this.quad(corners.map(([x, z]) => [x, this.ground(x, z) + PAINT_LIFT_M, z]), hex, glow); }

  build(): BufferGeometry {
    const g = new BufferGeometry(), put = (name: string, list: number[], size: number): void => { g.setAttribute(name, new BufferAttribute(new Float32Array(list), size)); };
    put('position', this.place, 3);
    put('normal', this.normal, 3);
    put('color', this.colour, 3);
    put('glow', this.glow, 1);
    put('uv', this.uv, 2);
    return g;
  }
}

/** An arch over the road with its paint below: a start with START and arrows, a checkpoint with its number, a finish in a chequer with GOAL. */
function arch(m: Mold, gate: Gate, look: Look, text: string): void {
  m.open(gate);
  const half = gate.width / 2 + POST_OFFSET_M, chequer = look !== 'checkpoint', feet = [m.ground(-half, 0), m.ground(half, 0)] as const;
  const top = Math.max(m.ground(0, 0), m.ground(-gate.width / 4, 0), m.ground(gate.width / 4, 0), ...feet) + CLEAR_M;
  feet.forEach((foot, side) => {
    const x = side === 0 ? -half : half, rows = Math.ceil((top + BEAM_M - foot) / 0.75), step = (top + BEAM_M - foot) / rows;
    m.base = foot;
    m.box(x, (0.12 - FOOT_DEPTH_M) / 2, 0, POST_REACH_M * 2, 0.12 + FOOT_DEPTH_M, POST_REACH_M * 2, INK, 0);
    for (let r = 0; r < rows; r++) m.box(x, r * step + step / 2 + (r === 0 ? 0.06 : 0), 0, 0.26, r === 0 ? step - 0.12 : step, 0.26, r % 2 === 0 ? CRIMSON : IVORY, r % 2 === 0 ? 0.35 : 0.12);
  });
  m.base = top;
  const inner = half * 2 - 0.26;
  m.box(0, BEAM_M / 2, 0, inner, BEAM_M, 0.24, look === 'finish' ? INK : CRIMSON, 0.3);
  // Both faces of the beam: a chequer along the edges, or two ivory lines.
  const cells = Math.round(inner / 0.3), cell = inner / cells;
  for (const side of [1, -1] as const) {
    const face = (x0: number, x1: number, y0: number, y1: number, hex: number, glow: number, z = 0.125): void => {
      const [a, b] = side > 0 ? [x0, x1] : [x1, x0];
      m.quad([[a, top + y0, z * side], [b, top + y0, z * side], [b, top + y1, z * side], [a, top + y1, z * side]], hex, glow);
    };
    if (chequer) for (let i = 0; i < cells; i++) for (const row of [0, 1]) face(i * cell - inner / 2, (i + 1) * cell - inner / 2, row * (BEAM_M - 0.18), row * (BEAM_M - 0.18) + 0.18, (i + row) % 2 === 0 ? IVORY : look === 'finish' ? INK : CRIMSON, 0.25);
    else for (const y of [0.06, BEAM_M - 0.12]) face(-inner / 2, inner / 2, y, y + 0.06, IVORY, 0.5);
    // Only cars that come the right way can read it.
    if (side < 0) continue;
    const dot = chequer ? 0.1 : 0.13, left = -(text.length * 4 - 1) * dot / 2;
    [...text].forEach((letter, n) => { for (let i = 0; i < 20; i++) if (LETTERS[letter]?.[i] === '#') { const x = left + (n * 4 + (i % 4)) * dot, y = BEAM_M / 2 + (2 - Math.floor(i / 4)) * dot; face(x, x + dot, y - dot / 2, y + dot / 2, IVORY, 0.7, 0.13); } });
  }
  // The line on the road, in cells of half a metre, and arrows in the middle.
  const lanes = Math.round((gate.width - 0.6) / 0.5), lane = (gate.width - 0.6) / lanes;
  for (let i = 0; i < lanes; i++) for (const row of chequer ? [0, 1] : [0]) {
    const x = i * lane - (gate.width - 0.6) / 2, z = 0.5 - row * 0.5;
    m.paint([[x, z], [x + lane, z], [x + lane, z - 0.5], [x, z - 0.5]], (i + row) % 2 === 0 ? IVORY : look === 'checkpoint' ? CRIMSON : INK, 0.15);
  }
  if (look === 'finish') return;
  const reach = Math.min(2.4, gate.width / 2 - 1.2);
  for (const z of look === 'start' ? [-2.4, -4.8, -7.2] : [5.4, 3]) for (const side of [-1, 1] as const) for (const part of [0, 1]) {
    const x0 = (reach * part) / 2, x1 = (reach * (part + 1)) / 2, back = (x: number): number => z + (x / reach) * 1.3, c: [number, number][] = [[x0, back(x0)], [x1, back(x1)], [x1, back(x1) - 0.75], [x0, back(x0) - 0.75]];
    m.paint(side > 0 ? c : c.map(([x, q]): [number, number] => [-x, q]).reverse(), CRIMSON, 0.8);
  }
}

/** One more vertex number than gates: the gate n takes the vertices from ends[n] to ends[n + 1]. */
interface Row { readonly geometry: BufferGeometry; readonly ends: readonly number[] }

export function buildStarts(world: Services['world']): Row {
  const m = new Mold(world), ends = [0];
  for (const { start } of CIRCUITS) { arch(m, start, 'start', 'START'); ends.push(m.vertices); }
  return { geometry: m.build(), ends };
}
export function buildArches(world: Services['world']): Row {
  const m = new Mold(world), ends = [0];
  for (const { checkpoints } of CIRCUITS) checkpoints.forEach((c, i) => { const last = i === checkpoints.length - 1; arch(m, c, last ? 'finish' : 'checkpoint', last ? 'GOAL' : String(i + 1)); ends.push(m.vertices); });
  return { geometry: m.build(), ends };
}
/** A curtain of light between the posts of every checkpoint. */
export function buildVeils(world: Services['world']): Row {
  const m = new Mold(world), ends = [0];
  for (const { checkpoints } of CIRCUITS) for (const c of checkpoints) {
    m.open(c);
    const half = c.width / 2, low = Math.min(m.ground(-half, 0), m.ground(half, 0), m.ground(0, 0)), top = Math.max(m.ground(-half - POST_OFFSET_M, 0), m.ground(half + POST_OFFSET_M, 0), m.ground(0, 0)) + CLEAR_M;
    m.quad([[-half, low, 0], [half, low, 0], [half, top, 0], [-half, top, 0]], CRIMSON, 0);
    ends.push(m.vertices);
  }
  return { geometry: m.build(), ends };
}

export interface GateMaterials { readonly solid: MeshStandardNodeMaterial; readonly veil: MeshBasicNodeMaterial; /** x: seconds. Written in place, because a uniform of one number makes an object each time. */ readonly clock: Vector2 }
export function createMaterials(): GateMaterials {
  const clock = new Vector2(), t = (uniform(clock).setName('circuitClock') as unknown as { x: F }).x, tint = attribute('color', 'vec3') as unknown as V3, glow = attribute('glow', 'float') as unknown as F;
  const solid = new MeshStandardNodeMaterial({ name: MODULE_NAME + '.solid', roughness: 0.55, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  solid.colorNode = tint as never;
  solid.emissiveNode = tint.mul(glow).mul(sin(t.mul(3)).mul(0.25).add(0.75)) as never;

  const veil = new MeshBasicNodeMaterial({ name: MODULE_NAME + '.veil', transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending }), at = uv() as unknown as V2;
  const colour = (hex: number): V3 => { const c = PAINT.get(hex)!; return vec3(c.r, c.g, c.b) as unknown as V3; };
  // Bands that climb, brighter near the road and at the posts.
  const climb = fract(at.y.mul(4).sub(t.mul(0.8))) as unknown as F, band = smoothstep(0, 0.12, climb).mul(smoothstep(0.55, 0.12, climb)) as unknown as F, edge = smoothstep(0.42, 0.5, at.x.sub(0.5).abs()) as unknown as F;
  veil.colorNode = mix(colour(CRIMSON), colour(IVORY), band.mul(0.55)) as never;
  veil.opacityNode = float(0.1).add(band.mul(0.22)).add(edge.mul(0.35)).mul(float(1).sub(at.y.mul(0.6))) as never;
  return { solid, veil, clock };
}

/**
 * The gates: one draw call for the starts, one for the arch of the next checkpoint and one for the light in it. No lights, no shadows and no colliders.
 * All gates lie in three buffers from the beginning, in metres of the world, and a frame only chooses which part of them is drawn. It makes nothing new.
 */
export class CircuitGates {
  readonly root = new Group();
  readonly starts: Mesh;
  readonly arch: Mesh;
  readonly veil: Mesh;
  readonly clock: Vector2;
  readonly #startEnds: readonly number[];
  readonly #archEnds: readonly number[];
  readonly #veilEnds: readonly number[];
  /** Number of the first arch of every circuit. */
  readonly #first: readonly number[];
  readonly #materials: readonly Material[];
  /** Circuits whose starts are drawn, one bit each. */
  #mask = 0;
  /** Number of the arch that is drawn, or -1. */
  #next = -1;
  #gone = false;

  constructor(s: Pick<Services, 'scene' | 'world'>) {
    const { solid, veil, clock } = createMaterials(), starts = buildStarts(s.world), arches = buildArches(s.world), veils = buildVeils(s.world);
    this.root.name = MODULE_NAME;
    this.clock = clock;
    this.#materials = [solid, veil];
    this.#startEnds = starts.ends;
    this.#archEnds = arches.ends;
    this.#veilEnds = veils.ends;
    let n = 0;
    this.#first = CIRCUITS.map((c) => { const at = n; n += c.checkpoints.length; return at; });
    this.starts = this.#mesh('starts', starts, solid);
    this.arch = this.#mesh('arch', arches, solid);
    this.veil = this.#mesh('veil', veils, veil);
    this.veil.renderOrder = 4;
    s.scene.add(this.root);
  }

  #mesh(name: string, { geometry, ends }: Row, material: Material): Mesh {
    const mesh = new Mesh(geometry, material);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.castShadow = false;
    mesh.receiveShadow = name !== 'veil';
    // One box around gates that lie a kilometre apart would say nothing. The distance decides instead.
    mesh.frustumCulled = false;
    mesh.visible = false;
    // Something to draw while the shaders are got ready out of sight.
    geometry.setDrawRange(0, ends[1]!);
    this.root.add(mesh);
    return mesh;
  }

  /** Draw calls that this module adds to a frame. */
  get drawCalls(): number { return this.#gone ? 0 : Number(this.starts.visible) + Number(this.arch.visible) + Number(this.veil.visible); }
  /** Circuits whose starts are near enough, one bit each. */
  get shownStarts(): number { return this.#mask; }
  /** Number of the arch that is drawn, counted through all circuits, or -1. */
  get shownArch(): number { return this.#next; }

  /** It takes the frame and the place of the camera as they are, because loose fractions would be made anew for every call. */
  update(frame: Readonly<Pick<FrameCtx, 'frameDt'>>, camera: Readonly<{ x: number; z: number }>, race: Readonly<Race> | null): void {
    if (this.#gone) return;
    let mask = 0, next = -1;
    for (let i = 0; i < CIRCUITS.length; i++) if (near(CIRCUITS[i]!.start, camera)) mask |= 1 << i;
    if (race !== null) {
      const i = COURSES.indexOf(race.course);
      if (near(race.course.circuit.checkpoints[race.next]!, camera)) next = this.#first[i]! + race.next;
    }
    if (mask !== this.#mask) this.#showStarts(mask);
    if (next !== this.#next) this.#showArch(next);
    const { clock } = this, dt = frame.frameDt;
    if ((mask !== 0 || next >= 0) && dt > 0 && dt < 1) clock.x = (clock.x + dt) % 3600;
  }

  /** The starts that are near lie side by side in the buffer: only those of the outer loop and of the sprint are less than two such distances apart. */
  #showStarts(mask: number): void {
    this.#mask = mask;
    this.starts.visible = mask !== 0;
    if (mask === 0) return;
    const from = 31 - Math.clz32(mask & -mask), to = 32 - Math.clz32(mask);
    this.starts.geometry.setDrawRange(this.#startEnds[from]!, this.#startEnds[to]! - this.#startEnds[from]!);
  }
  #showArch(next: number): void {
    this.#next = next;
    this.arch.visible = this.veil.visible = next >= 0;
    if (next < 0) return;
    this.arch.geometry.setDrawRange(this.#archEnds[next]!, this.#archEnds[next + 1]! - this.#archEnds[next]!);
    this.veil.geometry.setDrawRange(this.#veilEnds[next]!, this.#veilEnds[next + 1]! - this.#veilEnds[next]!);
  }

  dispose(): void {
    if (this.#gone) return;
    this.#gone = true;
    this.#mask = 0;
    this.#next = -1;
    this.root.removeFromParent();
    for (const mesh of [this.starts, this.arch, this.veil]) {
      mesh.visible = false;
      mesh.geometry.dispose();
    }
    for (const m of this.#materials) m.dispose();
    this.root.clear();
  }
}

/** Without Math.hypot, which makes numbers on the heap in every frame. */
function near({ at }: Gate, camera: Readonly<{ x: number; z: number }>): boolean {
  const dx = at[0] - camera.x, dz = at[1] - camera.z;
  return dx * dx + dz * dz <= CULL_DISTANCE_M * CULL_DISTANCE_M;
}

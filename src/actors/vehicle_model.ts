import { BufferAttribute, Color, Group, InstancedBufferAttribute, InstancedBufferGeometry, Matrix3, Matrix4, Mesh, Vector3, Vector4 } from 'three/webgpu';
import type { BufferGeometry, MeshPhysicalMaterial, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, Node, NodeBuilder, Object3D, StorageBufferAttribute, Texture } from 'three/webgpu';
import { Fn, If, attribute, float, mix, mx_noise_float, mx_worley_noise_vec2, normalLocal, positionGeometry, positionLocal, positionPrevious, smoothstep, storage, uniform, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { DENTS, Lens } from '../physics/vehicle_damage.ts';
import type { VehicleDamage } from '../physics/vehicle_damage.ts';
import type { ModelFormat } from './registry.ts';

/** How a vertex moves with the vehicle. */
export const Joint = { Body: 0, Wheel: 1, SteeredWheel: 2, ForkWheel: 3, Fork: 4, SteeringWheel: 5, DoorLeft: 6, DoorRight: 7, Stand: 8, BusDoorFront: 9, BusDoorRear: 10 } as const;
/** Which switch lights a face. TailBrake is one lens for both, its outer ends also blink. */
export const Lamp = { None: 0, Head: 1, Day: 2, Tail: 3, Brake: 4, SignalLeft: 5, SignalRight: 6, Reverse: 7, Beacon: 8, TailBrake: 9, Screen: 10, /** the lit box on the roof of a taxi */ Sign: 11 } as const;
/** What the colour of a face comes from. */
export const Coat = { Fixed: 0, Paint: 1, Paint2: 2 } as const;
/** Parts that come loose in a crash, in the last number of aPart. */
export const Panel = { Fixed: 0, Hood: 1 } as const;
/** Where the body begins and ends, metres in model space. cowl: the hinge of the bonnet below the windscreen, null for whatever has none, such as a bus. */
export interface Shell { readonly front: number; readonly rear: number; readonly side: number; readonly height: number; readonly cowl: { readonly y: number; readonly z: number } | null }

export interface Bucket { readonly geometry: InstancedBufferGeometry; readonly map: Texture | null; readonly normalMap: Texture | null; readonly surfaceMap: Texture | null; readonly glass: boolean; readonly coat: boolean; readonly triangles: number }
export interface VehicleModel {
  readonly levels: readonly (readonly Bucket[])[]; readonly triangles: readonly number[];
  /** metres */ readonly wheelRadius: number; readonly wheelBase: number;
  /** model space, z back */ readonly fork: { pivot: Vector3; axis: Vector3 }; readonly steering: { pivot: Vector3; axis: Vector3 };
  readonly seat: Vector3 | null; readonly passenger: Vector3 | null; readonly grips: readonly [Vector3, Vector3] | null; readonly paints: readonly number[];
  readonly headlamps: readonly Vector3[]; readonly tailLamps: readonly Vector3[]; readonly twoWheeler: boolean; readonly signals: boolean; readonly spots: LampSpots; /** larger of length and width, metres */ readonly span: number;
  /** Articulated driver door or paired bus entrance, and a headlight mounted on the handlebars. */
  readonly entryDoor: boolean; readonly forkLamp: boolean;
  readonly shell: Shell; /** hub of the left front wheel, or of the only one */ readonly hubFront: Vector3; readonly hubRear: Vector3;
}
/** Where the smaller lamps sit, for the light they throw into the eye. Front and rear are kept apart: a point between them would lie inside the body. */
export interface LampSpots { readonly left: readonly Vector3[]; readonly right: readonly Vector3[]; readonly reverse: readonly Vector3[]; /** on the roof, red on the left and blue on the right */ readonly beacon: readonly Vector3[]; readonly sign: Vector3 | null; /** false where the daytime lights have to blink instead */ readonly frontSignals: boolean }
interface Raw { position: number[]; normal: number[]; uv: number[]; part: number[]; pivot: number[]; base: number[]; surface: number[]; index: number[]; map: Texture | null; normalMap: Texture | null; surfaceMap: Texture | null; glass: boolean; coat: boolean }

const LAMP_OF: Readonly<Record<string, number>> = { lamp_front: Lamp.Head, lamp: Lamp.Head, lamp_drl: Lamp.Day, lamp_tail: Lamp.Tail, lamp_brake: Lamp.Brake, lamp_reverse: Lamp.Reverse, lamp_beacon: Lamp.Beacon, beacon: Lamp.Beacon, tail: Lamp.TailBrake, display: Lamp.Screen, lamp_cap: Lamp.Sign };
/** Makes coarser copies of an index list; used only for models that come without levels. */
export type Simplify = (index: Uint32Array, position: Float32Array, share: number, error: number) => Uint32Array;

/** Turns a loaded vehicle into a few instanced geometries per level: one per picture set, plus one for glass. */
export function readVehicle(scenes: readonly Object3D[], f: ModelFormat, capacity: number, simplify: Simplify): VehicleModel {
  const first = frame(scenes[0]!, f), find = (n: string): Object3D | null => first.getObjectByName(n) ?? null, spot = (n: string): Vector3 | null => { const o = find(n); return o ? o.getWorldPosition(new Vector3()) : null; };
  const two = find('wheel_f') !== null, names = two ? ['wheel_f', '', 'wheel_r', ''] : f.wheels, steer = find('steer'), axisOf = (o: Object3D | null): Vector3 => (o ? new Vector3(0, 1, 0).transformDirection(o.matrixWorld) : new Vector3(0, 1, 0));
  const fork = { pivot: two && steer ? steer.getWorldPosition(new Vector3()) : new Vector3(), axis: two ? axisOf(steer) : new Vector3(0, 1, 0) }, steering = { pivot: !two && steer ? steer.getWorldPosition(new Vector3()) : new Vector3(), axis: axisOf(two ? null : steer) };
  const levels = scenes.map((s, i) => flatten(i === 0 ? first : frame(s, f), names, two));
  const bonnet = two ? null : bonnetOf(levels[0]!), shell = shellOf(levels[0]!, bonnet); if (bonnet) for (const l of levels) { const own = l === levels[0] ? bonnet : bonnetOf(l); if (own) openHood(own, bonnet); }
  if (levels.length === 1) for (const [share, error] of [[0.34, 0.006], [0.09, 0.03]] as const) levels.push(levels[0]!.map((r) => ({ ...r, index: Array.from(simplify(Uint32Array.from(r.index), Float32Array.from(r.position), share, error)) })));
  const lampSpots = (kinds: readonly number[]): Vector3[] => { const side = [new Vector3(), new Vector3()], n = [0, 0]; for (const r of levels[0]!) for (let v = 0; v < r.position.length / 3; v++) if (kinds.includes(r.part[v * 4 + 1]!)) { const k = r.position[v * 3]! < 0 ? 0 : 1; side[k]!.add(new Vector3(r.position[v * 3], r.position[v * 3 + 1], r.position[v * 3 + 2])); n[k]!++; } return side.flatMap((s, k) => (n[k]! > 0 ? [s.divideScalar(n[k]!)] : [])); };
  const front = spot(names[0]!), rear = spot(names[2]!); if (!front || !rear) throw new Error('the model lacks the wheels ' + names.filter(Boolean).join(', '));
  let radius = 0; const holder = find(names[0]!)!; holder.traverse((o) => { if (o instanceof Mesh) { const p = o.geometry.getAttribute('position'), v = new Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).sub(front); radius = Math.max(radius, Math.hypot(v.y, v.z)); } } });
  const variants = (first.children[0]?.children[0]?.userData.variants ?? variantsOf(first)) as string[] | undefined, gl = spot('grip_l'), gr = spot('grip_r'), head = lampSpots([Lamp.Head]), rearLamps = lampSpots([Lamp.Tail, Lamp.TailBrake]);
  // A light bar right across the back is brightest at its ends; the middle of each half would lie beside the number plate.
  for (const s of rearLamps) { let far = 0; for (const r of levels[0]!) for (let v = 0; v < r.position.length / 3; v++) if (r.part[v * 4 + 1] === Lamp.Tail || r.part[v * 4 + 1] === Lamp.TailBrake) far = Math.max(far, Math.abs(r.position[v * 3]!)); if (far > 0.3) s.x = Math.sign(s.x) * Math.max(Math.abs(s.x), far * 0.84); }
  const spots = findSpots(levels[0]!, head);
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity]; for (const r of levels[0]!) for (let v = 0; v < r.position.length; v += 3) for (const [k, at] of [[0, 0], [1, 2]] as const) { lo[k] = Math.min(lo[k]!, r.position[v + at]!); hi[k] = Math.max(hi[k]!, r.position[v + at]!); }
  return {
    shell, hubFront: front, hubRear: rear,
    entryDoor: !two && levels[0]!.some(r => r.part.some((j, i) => i % 4 === 0 && (j === Joint.DoorLeft || j === Joint.BusDoorFront))),
    forkLamp: two && levels[0]!.some(r => r.part.some((j, i) => i % 4 === 0 && j === Joint.Fork && r.part[i + 1] === Lamp.Head)),
    span: Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!), levels: levels.map((l) => l.map((r) => pack(r, capacity))), triangles: levels.map((l) => l.reduce((s, r) => s + r.index.length / 3, 0)), wheelRadius: radius, wheelBase: Math.abs(front.z - rear.z), fork, steering, seat: spot('seat_driver'), passenger: spot('seat_passenger'), grips: gl && gr ? [gl, gr] : null,
    paints: f.paints ?? (variants?.length ? variants.map((v) => parseInt(v.split('#')[1]!, 16)) : [0xc2c5c7]), headlamps: head, tailLamps: rearLamps, twoWheeler: two, spots, signals: levels[0]!.some((r) => r.part.some((v, i) => i % 4 === 1 && (v === Lamp.SignalLeft || v === Lamp.TailBrake))),
  };
}
/** Mean position of the faces of a lamp, one for each corner of the vehicle that has some. above: only what lies higher, metres. */
export function corners(level: readonly Pick<Raw, 'position' | 'part'>[], kind: number, above = -Infinity): Vector3[] {
  const at = [0, 1, 2, 3].map(() => new Vector3()), n = [0, 0, 0, 0], p = new Vector3();
  for (const r of level) for (let v = 0; v < r.position.length / 3; v++) { if (r.part[v * 4 + 1] !== kind) continue; p.fromArray(r.position, v * 3); if (p.y < above) continue; const k = (p.x < 0 ? 0 : 1) + (p.z < 0 ? 0 : 2); at[k]!.add(p); n[k]!++; }
  return at.flatMap((s, k) => (n[k]! > 0 ? [s.divideScalar(n[k]!)] : []));
}
function findSpots(level: readonly Raw[], head: readonly Vector3[]): LampSpots {
  const left = corners(level, Lamp.SignalLeft), right = corners(level, Lamp.SignalRight), bar = corners(level, Lamp.TailBrake), sign = corners(level, Lamp.Sign), frontSignals = left.some((p) => p.z < 0); let roof = -Infinity;
  if (!left.length && bar.length) for (const p of bar) (p.x < 0 ? left : right).push(p.clone());
  // Cars whose daytime lights turn amber: the light comes from the outer end of the headlamp.
  if (left.length && !frontSignals) for (const p of head) (p.x < 0 ? left : right).push(new Vector3(p.x * 1.12, p.y, p.z));
  for (const r of level) for (let v = 0; v < r.position.length / 3; v++) if (r.part[v * 4 + 1] === Lamp.Beacon) roof = Math.max(roof, r.position[v * 3 + 1]!);
  return { left, right, reverse: corners(level, Lamp.Reverse), beacon: corners(level, Lamp.Beacon, roof - 0.15), sign: sign.length ? sign.reduce((a, p) => a.add(p), new Vector3()).divideScalar(sign.length) : null, frontSignals };
}
function variantsOf(o: Object3D): string[] | undefined { let v: string[] | undefined; o.traverse((c) => { v ??= c.userData.variants as string[] | undefined; }); return v; }
/** The model inside a holder that turns its nose to -z. */
function frame(scene: Object3D, f: ModelFormat): Group { const g = new Group(), inner = new Group(); inner.rotation.y = f.turn; inner.add(scene); g.add(inner); g.updateMatrixWorld(true); return g; }

function flatten(root: Object3D, wheels: readonly string[], two: boolean): Raw[] {
  // Only the city bus has a pair of hinged leaves at the front entrance. Its centre exit stays closed.
  const entrance = !two && root.getObjectByName('door_f_1') && root.getObjectByName('door_f_2');
  const out = new Map<string, Raw>(), p = new Vector3(), n = new Vector3(), normal = new Matrix3(), pivot = new Vector3(), c = new Color(), flip = new Matrix4();
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return; const m = o.material as MeshPhysicalMaterial, name = m.name; let joint: number = Joint.Body, lamp = LAMP_OF[name] ?? Lamp.None; pivot.set(0, 0, 0);
    for (let a: Object3D | null = o; a; a = a.parent) {
      const w = a.name === '' ? -1 : wheels.indexOf(a.name);
      if (w >= 0) { joint = two ? (w === 0 ? Joint.ForkWheel : Joint.Wheel) : w < 2 ? Joint.SteeredWheel : Joint.Wheel; a.getWorldPosition(pivot); break; }
      if (a.name === 'steer') { joint = two ? Joint.Fork : Joint.SteeringWheel; a.getWorldPosition(pivot); break; }
      if (entrance && (a.name === 'door_f_1' || a.name === 'door_f_2')) {
        joint = a.name === 'door_f_1' ? Joint.BusDoorRear : Joint.BusDoorFront;
        a.getWorldPosition(pivot); break;
      }
      if (a.name === 'door_fl') { joint = Joint.DoorLeft; a.getWorldPosition(pivot); break; } if (a.name === 'door_fr') { joint = Joint.DoorRight; a.getWorldPosition(pivot); break; } if (a.name === 'stand') { joint = Joint.Stand; a.getWorldPosition(pivot); break; }
      if (a.name === 'lamps_signal_l' && name === 'lamp_signal') lamp = Lamp.SignalLeft; if (a.name === 'lamps_signal_r' && name === 'lamp_signal') lamp = Lamp.SignalRight;
    }
    const glass = m.transparent, coat = /^paint2?$/.test(name), map = m.map ?? null, key = [map?.uuid ?? (name === 'display' ? m.emissiveMap?.uuid : ''), glass].join(); let r = out.get(key);
    if (!r) { r = { position: [], normal: [], uv: [], part: [], pivot: [], base: [], surface: [], index: [], map: map ?? (name === 'display' ? m.emissiveMap : null), normalMap: null, surfaceMap: null, glass, coat: false }; out.set(key, r); } r.coat ||= coat; r.normalMap ??= m.normalMap ?? null; r.surfaceMap ??= m.roughnessMap ?? null;
    const g = o.geometry, gp = g.getAttribute('position'), gn = g.getAttribute('normal'), gu = g.getAttribute('uv'), from = r.position.length / 3, world = flip.copy(o.matrixWorld); normal.getNormalMatrix(world); c.copy(m.color);
    const clear = m.clearcoat ?? 0, base = [Math.sqrt(c.r) * 255, Math.sqrt(c.g) * 255, Math.sqrt(c.b) * 255, glass ? m.opacity * 255 : 255].map(Math.round), surface = [m.roughness * 255, m.metalness * 255, clear * 255, 0].map(Math.round), sided = name === 'lamp_signal' && lamp === Lamp.None, part = [joint, lamp, name === 'paint' ? Coat.Paint : name === 'paint2' ? Coat.Paint2 : Coat.Fixed, 0];
    for (let i = 0; i < gp.count; i++) { p.fromBufferAttribute(gp, i).applyMatrix4(world); n.fromBufferAttribute(gn, i).applyMatrix3(normal).normalize(); r.position.push(p.x, p.y, p.z); r.normal.push(n.x, n.y, n.z); r.uv.push(gu ? gu.getX(i) : 0, gu ? gu.getY(i) : 0); r.part.push(...part); if (sided) r.part[r.part.length - 3] = p.x < 0 ? Lamp.SignalLeft : Lamp.SignalRight; r.pivot.push(pivot.x, pivot.y, pivot.z); r.base.push(...base); r.surface.push(...surface); }
    const gi = g.index, count = gi ? gi.count : gp.count, mirrored = world.determinant() < 0; for (let i = 0; i < count; i += 3) { const a = from + (gi ? gi.getX(i) : i), b = from + (gi ? gi.getX(i + 1) : i + 1), d = from + (gi ? gi.getX(i + 2) : i + 2); if (mirrored) r.index.push(a, d, b); else r.index.push(a, b, d); }
  });
  return [...out.values()];
}
function pack(r: Raw, capacity: number): Bucket {
  const g = new InstancedBufferGeometry(); g.setAttribute('position', new BufferAttribute(Float32Array.from(r.position), 3)); g.setAttribute('normal', new BufferAttribute(Float32Array.from(r.normal), 3)); g.setAttribute('uv', new BufferAttribute(Float32Array.from(r.uv), 2)); g.setAttribute('aPart', new BufferAttribute(Uint8Array.from(r.part), 4)); g.setAttribute('aPivot', new BufferAttribute(Float32Array.from(r.pivot), 3)); g.setAttribute('aBase', new BufferAttribute(Uint8Array.from(r.base), 4, true)); g.setAttribute('aSurface', new BufferAttribute(Uint8Array.from(r.surface), 4, true)); g.setAttribute('aSlot', new InstancedBufferAttribute(new Uint32Array(capacity), 1)); g.setIndex(new BufferAttribute(Uint32Array.from(r.index), 1)); g.instanceCount = 0;
  return { geometry: g, map: r.map, normalMap: r.normalMap, surfaceMap: r.surfaceMap, glass: r.glass, coat: r.coat, triangles: r.index.length / 3 };
}

// ---- crash damage

/** Outline of the body without wheels. */
export function shellOf(level: readonly Pick<Raw, 'position' | 'part'>[], bonnet: Bonnet | null): Shell {
  let front = 0, rear = 0, side = 0, height = 0;
  for (const r of level) for (let v = 0; v < r.position.length / 3; v++) { if (r.part[v * 4] !== Joint.Body) continue; const z = r.position[v * 3 + 2]!; front = Math.min(front, z); rear = Math.max(rear, z); side = Math.max(side, Math.abs(r.position[v * 3]!)); height = Math.max(height, r.position[v * 3 + 1]!); }
  return { front, rear, side, height, cowl: bonnet ? { y: bonnet.hi[1], z: bonnet.hi[2] } : null };
}
type Triple = [number, number, number];
/** The bonnet within a level: which corners belong to it, and the box around them. */
export interface Bonnet { readonly raw: Raw; readonly corners: readonly number[]; readonly lo: Triple; readonly hi: Triple }
/**
 * The models do not name their bonnet, but its sheet hangs together with nothing else: a painted piece in front of the windscreen, nearly as wide as the
 * car, long, flat and looking up. The coarsest levels are welded into one skin and have none; from that far away nobody sees it open.
 */
function bonnetOf(level: readonly Raw[]): Bonnet | null {
  let front = 0, side = 0, height = 0; for (const r of level) for (let v = 0; v < r.position.length / 3; v++) if (r.part[v * 4] === Joint.Body) { front = Math.min(front, r.position[v * 3 + 2]!); side = Math.max(side, Math.abs(r.position[v * 3]!)); height = Math.max(height, r.position[v * 3 + 1]!); }
  let best: Bonnet | null = null;
  for (const r of level) {
    if (r.glass) continue; const n = r.position.length / 3, of = new Int32Array(n), up: number[] = [], seen = new Map<string, number>(), root = (x: number): number => { while (up[x] !== x) { up[x] = up[up[x]!]!; x = up[x]!; } return x; };
    // Corners with the same place are one, however many normals meet there.
    for (let v = 0; v < n; v++) { const key = Math.round(r.position[v * 3]! * 2000) + ',' + Math.round(r.position[v * 3 + 1]! * 2000) + ',' + Math.round(r.position[v * 3 + 2]! * 2000); let k = seen.get(key); if (k === undefined) { k = up.length; seen.set(key, k); up.push(k); } of[v] = k; }
    for (let t = 0; t < r.index.length; t += 3) { const a = root(of[r.index[t]!]!); up[root(of[r.index[t + 1]!]!)] = a; up[root(of[r.index[t + 2]!]!)] = a; }
    const sheets = new Map<number, { corners: number[]; lo: Triple; hi: Triple; above: number }>();
    for (let v = 0; v < n; v++) { if (r.part[v * 4] !== Joint.Body || r.part[v * 4 + 2] !== Coat.Paint) continue; const k = root(of[v]!); let q = sheets.get(k); if (!q) sheets.set(k, (q = { corners: [], lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], above: 0 })); q.corners.push(v); if (r.normal[v * 3 + 1]! > 0.5) q.above++; for (let i = 0; i < 3; i++) { const x = r.position[v * 3 + i]!; q.lo[i] = Math.min(q.lo[i]!, x); q.hi[i] = Math.max(q.hi[i]!, x); } }
    for (const q of sheets.values()) { const wide = q.hi[0] - q.lo[0], long = q.hi[2] - q.lo[2]; if (wide < side * 1.2 || long < 0.55 || long > 2 || q.lo[2] > front + 0.45 || q.hi[2] > 0 || q.hi[1] - q.lo[1] > 0.45 || q.lo[1] > height * 0.65 || q.above < q.corners.length * 0.35) continue; if (!best || q.corners.length > best.corners.length) best = { raw: r, corners: q.corners, lo: q.lo, hi: q.hi }; }
  }
  return best;
}
/** Frees the bonnet, gives it an underside, and puts something below it to look at: a dark bay with an engine cover, a battery and two tanks. size: the box of the finest level. */
function openHood(b: Bonnet, size: Bonnet): void {
  const { raw: r } = b, copy = new Map<number, number>(), dark: Triple = [46, 46, 48], add = (p: Triple, n: Triple, u: number, v: number, base: Triple, panel: number): number => { r.position.push(...p); r.normal.push(...n); r.uv.push(u, v); r.part.push(Joint.Body, Lamp.None, Coat.Fixed, panel); r.pivot.push(0, 0, 0); r.base.push(...base, 255); r.surface.push(150, 90, 0, 0); return r.position.length / 3 - 1; };
  for (const v of b.corners) r.part[v * 4 + 3] = Panel.Hood; const own = new Set(b.corners), faces = r.index.length;
  for (let t = 0; t < faces; t += 3) {
    const f = [r.index[t]!, r.index[t + 1]!, r.index[t + 2]!]; if (!f.every((v) => own.has(v)) || f.some((v) => r.normal[v * 3 + 1]! < 0.3)) continue;
    const under = f.map((v) => { let c = copy.get(v); if (c === undefined) { c = add([r.position[v * 3]!, r.position[v * 3 + 1]! - 0.018, r.position[v * 3 + 2]!], [-r.normal[v * 3]!, -r.normal[v * 3 + 1]!, -r.normal[v * 3 + 2]!], r.uv[v * 2]!, r.uv[v * 2 + 1]!, dark, Panel.Hood); copy.set(v, c); } return c; }); r.index.push(under[0]!, under[2]!, under[1]!);
  }
  const { lo, hi } = size, w = hi[0], long = hi[2] - lo[2], deck = (z: number): number => lo[1] - 0.1 + (hi[1] - lo[1]) * ((z - lo[2]) / long) * 0.8;
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, base: Triple): void => {
    const c: Triple[] = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    for (const [i, j, k, l, n] of [[3, 7, 6, 2, [0, 1, 0]], [0, 3, 2, 1, [0, 0, -1]], [5, 6, 7, 4, [0, 0, 1]], [4, 7, 3, 0, [-1, 0, 0]], [1, 2, 6, 5, [1, 0, 0]]] as [number, number, number, number, Triple][]) { const v = [i, j, k, l].map((q, m) => add(c[q]!, n, 0.5 + (m === 1 || m === 2 ? 0.01 : 0), 0.5 + (m > 1 ? 0.01 : 0), base, Panel.Fixed)); r.index.push(v[0]!, v[1]!, v[2]!, v[0]!, v[2]!, v[3]!); }
  };
  const front = lo[2] + 0.1, back = hi[2] - 0.02, mid = (front + back) / 2, floor = deck(front) - 0.16; box(-w * 0.97, w * 0.97, floor - 0.02, floor, front - 0.05, back, [26, 26, 28]);
  box(-w * 0.42, w * 0.36, floor, deck(mid) - 0.01, mid - long * 0.22, mid + long * 0.2, [58, 58, 62]); box(-w * 0.3, w * 0.24, floor, deck(mid) + 0.012, mid - long * 0.12, mid + long * 0.1, [96, 30, 26]);
  box(w * 0.52, w * 0.86, floor, deck(mid) - 0.02, mid - 0.02, mid + 0.24, [40, 42, 46]); box(-w * 0.88, -w * 0.62, floor, deck(mid) - 0.03, mid + 0.02, mid + 0.2, [170, 172, 165]); box(-w * 0.86, w * 0.86, floor, deck(front) - 0.02, front - 0.04, front + 0.04, [34, 34, 36]);
}

/**
 * vec4 values per vehicle for its damage: 0 crushed front, rear, left, right, 1 roof, bonnet in radians, 1 when there is anything to do, soot,
 * 2 lamps front left, front right, rear left, rear right, 3 cracks by Pane, 4 hanging ends of the bumpers, 5 unused, then for every dent its middle and
 * reach, and its push. A car without a scratch costs one read per corner.
 */
export const WEAR_REC = 6 + DENTS * 2;
/** Share of a dent that the creases in the metal add or take away. */
const CREASE = 0.3;
/** Furthest that a whole face gives way beyond its dents, metres. */
const CRUSH = 0.17;
type F = Node<'float'>; type V2 = Node<'vec2'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>; type U = Node<'uint'>;
const put = (to: unknown, v: unknown): void => { (to as { assign(n: unknown): void }).assign(v); };

const bent = new WeakSet<MeshStandardNodeMaterial>();
interface DentMeasures { readonly shell: Vector4; readonly limits: Vector4; readonly cowl: Vector4 }
const dentShapes = new WeakMap<object, DentMeasures>();
const measuresOf = (model: VehicleModel): DentMeasures => {
  const { shell } = model, wheels = model.wheelBase / 2, noseFrom = Math.min(-wheels - model.wheelRadius * 0.55, shell.front + 0.5), tailFrom = Math.max(wheels + model.wheelRadius * 0.55, shell.rear - 0.5), low = Math.min(0.72, shell.height * 0.45);
  return {
    shell: new Vector4(shell.front, shell.rear, shell.side, shell.height),
    limits: new Vector4(noseFrom, tailFrom, low, shell.cowl?.y ?? 0),
    cowl: new Vector4(shell.cowl?.z ?? 0, shell.cowl ? 1 : 0, (shell.cowl?.z ?? shell.front + 0.9) + 0.35, 0),
  };
};
type Asked<T> = { onObjectUpdate(f: (e: { object: { geometry?: BufferGeometry } }) => T | undefined): unknown };
const dentUniform = (first: Vector4, pick: (m: DentMeasures) => Vector4): V4 => (uniform(first) as unknown as Asked<Vector4>).onObjectUpdate(({ object }) => {
  const pivot = object.geometry?.getAttribute('aPivot'), m = pivot ? dentShapes.get(pivot) : undefined;
  return m && pick(m);
}) as unknown as V4;

/**
 * Lets a finished vehicle material bend. The offset is worked out in model space and turned along with the body, on top of what the material
 * already does, so every car keeps sharing its shaders and only the numbers in the buffer differ. Shadows use the same offset, or dents would lie in the
 * shadow of the metal that used to be there. The material already hands over as many values from corner to pixel as WebGPU allows, so there is no room for
 * another one: what the pixels need to know travels in the unused fractions of vCarFace, and dead lamps are simply switched off at their corners. record and carRec: the buffer of src/actors/vehicle_material.ts, whose values 1 and 5 are the turns of this frame and the last.
 */
export function dentable(m: MeshStandardNodeMaterial, wear: StorageBufferAttribute, record: StorageBufferAttribute, carRec: number, model: VehicleModel, b: Pick<Bucket, 'glass' | 'geometry'>, far: boolean): void {
  const first = measuresOf(model), pivot = b.geometry?.getAttribute('aPivot');
  if (pivot) dentShapes.set(pivot, first);
  if (bent.has(m)) return;
  bent.add(m);
  const W = storage(wear, 'vec4').toReadOnly(), C = storage(record, 'vec4').toReadOnly(), face = varyingProperty('vec4', 'vCarFace') as unknown as V4, lampA = varyingProperty('vec4', 'vCarLampA') as unknown as V4, lampB = varyingProperty('vec4', 'vCarLampB') as unknown as V4, fade = varyingProperty('vec3', 'vCarFade') as unknown as V3;
  const uShell = dentUniform(first.shell, (q) => q.shell), uLimits = dentUniform(first.limits, (q) => q.limits), uCowl = dentUniform(first.cowl, (q) => q.cowl);
  const sFront = uShell.x, sRear = uShell.y, sSide = uShell.z, sHeight = uShell.w, noseFrom = uLimits.x, tailFrom = uLimits.y, low = uLimits.z, cowlY = uLimits.w, cowlZ = uCowl.x, hasCowl = uCowl.y, sootStart = uCowl.z;
  const at = (i: unknown): V4 => W.element(i as never) as unknown as V4;
  const bend = (full: boolean): unknown => (Fn as unknown as (g: (a: unknown, builder: { needsPreviousData(): boolean }) => unknown) => () => unknown)((_a, builder) => {
    const slot = (attribute('aSlot', 'uint') as unknown as U).bitAnd(0xffff), w = slot.mul(WEAR_REC).toVar(), state = at(w.add(1)).toVar(), out = vec3(0).toVar();
    If(state.z.greaterThan(0), () => {
      const part = attribute('aPart', 'uvec4') as unknown as { x: U; y: U; w: U }, joint = part.x, p = vec3(positionGeometry as never).toVar(), g = vec3(attribute('normal', 'vec3') as never).toVar(), off = vec3(0).toVar(), lean = vec3(0).toVar(), scuff = float(0).toVar(), zones = at(w).toVar();
      If(joint.equal(Joint.Body).or(joint.equal(Joint.DoorLeft)).or(joint.equal(Joint.DoorRight)).or(joint.equal(Joint.BusDoorFront)).or(joint.equal(Joint.BusDoorRear)), () => {
        const nose = smoothstep(noseFrom, sFront, p.z).toVar(), tail = smoothstep(tailFrom, sRear, p.z).toVar();
        // Creases run askew through the metal. Their slope is known, so the light follows them without another look at the neighbours.
        const warp = p.dot(vec3(5.3, -4.1, 3.7)).sin().mul(1.9).toVar(), a = p.dot(vec3(13, 19, 11)).add(warp).toVar(), c = p.dot(vec3(-23, 9, 27)).sub(warp).toVar(), crease = a.sin().mul(0.6).add(c.sin().mul(0.4)).mul(CREASE).toVar(), slope = vec3(13, 19, 11).mul(a.cos().mul(0.6)).add(vec3(-23, 9, 27).mul(c.cos().mul(0.4))).mul(CREASE).toVar();
        for (let i = 0; i < DENTS; i++) {
          const middle = at(w.add(6 + i * 2)).toVar(), push = at(w.add(7 + i * 2)).xyz.toVar();
          If(middle.w.greaterThan(0), () => {
            const d = p.sub(middle.xyz).toVar(), inside = d.dot(d).div(middle.w.mul(middle.w)).oneMinus().max(0).toVar(), f = inside.mul(inside).toVar();
            off.addAssign(push.mul(f.mul(crease.add(1)))); lean.subAssign(d.mul(inside.mul(-4).div(middle.w.mul(middle.w))).mul(crease.add(1)).add(slope.mul(f)).mul(push.dot(g))); scuff.assign(scuff.max(f.mul(push.length().mul(5).min(1))));
          });
        }
        // The whole face gives way, most at its end, and folds as it does.
        off.z.addAssign(nose.mul(zones.x.mul(zones.x)).mul(CRUSH).mul(crease.add(1))); off.z.subAssign(tail.mul(zones.y.mul(zones.y)).mul(CRUSH).mul(crease.add(1)));
        off.y.addAssign(nose.mul(zones.x).add(tail.mul(zones.y)).mul(a.sin()).mul(0.018)); off.y.subAssign(smoothstep(sHeight.mul(0.62), sHeight, p.y).mul(state.x).mul(0.15).mul(crease.add(1)));
        // A bumper that has lost a mount hangs down on that side.
        const hang = at(w.add(4)).toVar(), right = smoothstep(sSide.mul(-0.35), sSide, p.x).toVar(), left = smoothstep(sSide.mul(0.35), sSide.negate(), p.x).toVar(), under = smoothstep(low, low.mul(0.72), p.y);
        const ahead = hang.x.mul(left).add(hang.y.mul(right)).mul(smoothstep(sFront.add(0.55), sFront.add(0.2), p.z)).toVar(), behind = hang.z.mul(left).add(hang.w.mul(right)).mul(smoothstep(sRear.sub(0.55), sRear.sub(0.2), p.z)).toVar();
        off.y.subAssign(ahead.add(behind).mul(under).mul(low.mul(0.24).min(0.17))); off.z.addAssign(behind.sub(ahead).mul(under).mul(0.07));
        If(hasCowl.greaterThan(0.5).and(part.w.equal(Panel.Hood)), () => {
          // Up at the front, around the hinge below the windscreen, with a fold where it buckled.
          const angle = state.y, y = p.y.sub(cowlY), z = p.z.sub(cowlZ), s = angle.sin(), k = angle.cos(), fold = z.add(0.45).abs().oneMinus().max(0).mul(angle).mul(0.12);
          off.y.addAssign(y.mul(k).sub(z.mul(s)).sub(y).add(fold)); off.z.addAssign(y.mul(s).add(z.mul(k)).sub(z)); g.assign(vec3(g.x as never, g.y.mul(k).sub(g.z.mul(s)) as never, g.y.mul(s).add(g.z.mul(k)) as never));
        });
        if (full) scuff.assign(scuff.max(nose.mul(zones.x).add(tail.mul(zones.y)).mul(0.55)));
      });
      if (full) {
        const lamps = at(w.add(2)).toVar(), kind = part.y, isLamp = kind.greaterThan(0).and(kind.notEqual(Lamp.Beacon)).and(kind.notEqual(Lamp.Screen)).and(kind.notEqual(Lamp.Sign)), light = p.z.lessThan(0).select(p.x.lessThan(0).select(lamps.x, lamps.y), p.x.lessThan(0).select(lamps.z, lamps.w));
        const panes = at(w.add(3)).toVar(), pane = g.x.abs().greaterThan(0.72).select(g.x.lessThan(0).select(panes.z, panes.w), p.z.lessThan(sRear.mul(0.35)).select(panes.x, panes.y));
        const alive = isLamp.select(light, 1).toVar(), dead = alive.lessThan(0.05).select(float(1), float(0)), soot = state.w.mul(smoothstep(sootStart, sFront.add(0.2), p.z)), extra = (b.glass ? isLamp.select(dead.mul(0.55), pane) : soot.max(dead.mul(0.7))).clamp(0, 1);
        put(lampA, lampA.mul(alive)); put(lampB, vec4(lampB.xy.mul(alive) as never, lampB.zw as never)); put(fade, vec3(fade.x as never, fade.y as never, fade.z.mul(alive) as never));
        put(face, vec4(float(kind).add(extra.mul(SPARE)) as never, float((attribute('aPart', 'uvec4') as unknown as { z: U }).z).greaterThan(0.5).select(scuff.clamp(0, 1).add(1), scuff.clamp(0, 1).mul(SPARE)) as never, face.zw as never));
      }
      const turn = (o: number, v: V3): V3 => { const q = (C.element(slot.mul(carRec).add(o) as never) as unknown as V4).toVar(), u = q.xyz.cross(v).add(v.mul(q.w)); return v.add(q.xyz.cross(u).mul(2)) as unknown as V3; };
      out.assign(turn(1, off as unknown as V3) as never); if (full) { If(scuff.greaterThan(0).or(part.w.equal(Panel.Hood)), () => { put(normalLocal, turn(1, g.add(lean).normalize() as unknown as V3).normalize()); }); if (builder.needsPreviousData()) (positionPrevious as unknown as { addAssign(n: unknown): void }).addAssign(turn(5, off as unknown as V3)); }
    });
    return out;
  })();
  const own = m as unknown as { setupPosition(b: NodeBuilder): unknown }, before = own.setupPosition; own.setupPosition = (builder) => { const p = before.call(m, builder); (positionLocal as unknown as { addAssign(n: unknown): void }).addAssign(bend(true)); return p; };
  m.castShadowPositionNode = (m.castShadowPositionNode as unknown as V3).add(bend(false) as never) as never;
  if (!far) wornLook(m, b.glass);
}
/** Room between two whole numbers of vCarFace that nobody reads: kinds of lamps are told apart by halves, and paint starts at one half. */
const SPARE = 0.45;
/** Bare metal and torn edges in the dents, soot, dead lamps and cracked glass. */
function wornLook(m: MeshStandardNodeMaterial, glass: boolean): void {
  const face = varyingProperty('vec4', 'vCarFace') as unknown as V4, body = positionGeometry as unknown as V3, colour = m.colorNode as unknown as V3, extra = face.x.fract().div(SPARE).clamp(0, 1), isPaint = face.y.greaterThan(0.5), scuff = isPaint.select(face.y.sub(1), face.y.div(SPARE)).clamp(0, 1);
  // Every lens glows a little even when it is off. A broken one must not.
  if (m.emissiveNode) m.emissiveNode = (m.emissiveNode as unknown as V3).mul(face.x.greaterThan(0.9).and(extra.greaterThan(0.5)).select(float(0.03), float(1))) as never;
  if (glass) {
    // Shards between the cracks. A pane that is nearly gone has holes, a lamp only cracks.
    const web = Fn(() => {
      const out = vec2(0).toVar(), hurt = extra.toVar();
      If(hurt.greaterThan(0.04), () => { const p = body.mul(mix(float(4), float(10), hurt)), n = (mx_worley_noise_vec2(p as never) as unknown as V2).toVar(), line = smoothstep(0.07, 0.015, n.y.sub(n.x)), hole = mx_noise_float(body.mul(3.1)).mul(0.5).add(0.5).lessThan(smoothstep(0.6, 1, hurt).mul(0.62)); out.assign(vec2(line.mul(hurt.mul(1.6).min(1)) as never, hole.select(1, 0) as never)); });
      return out;
    })() as unknown as V2;
    m.colorNode = mix(colour, vec3(0.62, 0.66, 0.66), web.x.mul(0.8)) as never; if (m.opacityNode) m.opacityNode = mix(m.opacityNode as never, float(0.82), web.x).mul(web.y.mul(0.94).oneMinus()) as never; return;
  }
  // Scratches run along the body, flakes do not. Only cars that have some pay for them.
  const grain = Fn(() => { const g = float(0.5).toVar(); If(scuff.max(extra).greaterThan(0.02), () => { g.assign(mx_noise_float(body.mul(vec3(26, 34, 7))).mul(0.32).add(mx_noise_float(body.mul(9)).mul(0.4)).add(0.5).clamp(0, 1)); }); return g; })().toVar() as unknown as F, bare = smoothstep(0.42, 0.95, scuff.add(grain.sub(0.5).mul(0.55))).toVar(), paint = isPaint.select(bare, bare.mul(0.35)).toVar(), soot = extra.mul(grain.mul(0.3).add(0.75)).clamp(0, 0.92).toVar();
  m.colorNode = mix(mix(colour, vec3(0.3, 0.29, 0.28).mul(grain.mul(0.5).add(0.6)), paint.mul(0.85)), vec3(0.012, 0.011, 0.01), soot) as never;
  if (m.roughnessNode) m.roughnessNode = mix(m.roughnessNode as never, float(0.62), paint.max(soot)) as never; if (m.metalnessNode) m.metalnessNode = mix(m.metalnessNode as never, float(0.75), paint).mul(soot.oneMinus()) as never;
  const coat = m as unknown as MeshPhysicalNodeMaterial; if (coat.clearcoatNode) coat.clearcoatNode = (coat.clearcoatNode as unknown as F).mul(paint.max(soot).oneMinus()) as never;
}

/** Widest that a sprung bonnet stands open, radians. */
export const HOOD_OPEN = 0.62;
/** Writes the damage of one vehicle. set: 0..1, how far the metal has moved to where it ends up. hood: radians. Returns false when there is nothing to show. */
export function writeWear(out: Float32Array, slot: number, d: VehicleDamage | null, set: number, hood: number, timeS: number): boolean {
  const o = slot * WEAR_REC * 4; if (!d || d.version === 0 || d.worst === 0) { out[o + 6] = 0; return false; }
  for (let i = 0; i < 4; i++) { out[o + i] = d.zones[i]! * set; out[o + 12 + i] = d.glass[i]!; out[o + 16 + i] = d.bumpers[i]! * set; }
  out[o + 4] = d.zones[4]! * set; out[o + 5] = hood; out[o + 6] = 1; out[o + 7] = Math.min(0.9, d.smoke * 0.8);
  out[o + 8] = d.lamp(Lens.HeadLeft, timeS); out[o + 9] = d.lamp(Lens.HeadRight, timeS); out[o + 10] = d.lamp(Lens.TailLeft, timeS); out[o + 11] = d.lamp(Lens.TailRight, timeS);
  for (let i = 0; i < DENTS; i++) { const q = o + 24 + i * 8, e = d.dents[i]!, on = i < d.dentCount; out[q] = e.x; out[q + 1] = e.y; out[q + 2] = e.z; out[q + 3] = on ? e.reach : 0; out[q + 4] = e.px * set; out[q + 5] = e.py * set; out[q + 6] = e.pz * set; out[q + 7] = 0; }
  return true;
}
/** How far the dents move a point of the body, metres. The same sum as in the shader without its creases, for tests and for things that sit on the metal. */
export function dentAt(d: VehicleDamage, x: number, y: number, z: number, out: Vector3): Vector3 {
  out.set(0, 0, 0); for (let i = 0; i < d.dentCount; i++) { const e = d.dents[i]!, k = 1 - ((x - e.x) ** 2 + (y - e.y) ** 2 + (z - e.z) ** 2) / (e.reach * e.reach); if (k > 0) { out.x += e.px * k * k; out.y += e.py * k * k; out.z += e.pz * k * k; } } return out;
}

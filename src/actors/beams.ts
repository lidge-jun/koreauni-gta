import { AdditiveBlending, Color, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, SpotLight, Vector3 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { Fn, attribute, cameraPosition, cameraWorldMatrix, exp, float, positionGeometry, renderGroup, smoothstep, uniform, uv, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import type { Services } from '../contracts/loop.ts';
import type { Visual } from './agents.ts';
import type { CarState, Traffic } from './traffic.ts';

/** Real lamps: one pair for the player and a few for the nearest traffic. The number never changes, so shaders are built once. The last one becomes the beacon of a rescue vehicle when there is one. */
const SPOTS = 5, GLOWS = 480, PATCHES = 200, REACH = 140, SIREN_REACH = 70;
/** Places that the short streaks on wet roads leave free for the light in front of the cars. */
const SPARE = 40;
/** Half the opening of a headlamp and of a beacon, radians. */
const CONE = 0.62, SIREN_CONE = 1.05;
/** Reach of a lamp and where its picture starts, metres. */
const FAR = 55, NEAR = 0.05;
const WHITE = [1, 0.92, 0.78] as const, RED = [1, 0.035, 0.018] as const, AMBER = [1, 0.36, 0.03] as const, CLEAR = [0.95, 0.97, 1] as const, BLUE = [0.05, 0.2, 1] as const, SIGN = [1, 0.74, 0.34] as const;
type Hue = readonly [number, number, number];
type F = Node<'float'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
/** Share of a car's lamp glow for something small: a drone of 0.8 m must not vanish behind its own light. */
export const glowShare = (span: number): number => Math.min(1, span / 1.7) ** 1.3;
/** They fly, so there is no road under them to light. */
const FLIES: ReadonlySet<string> = new Set(['drone', 'eagle']);
/** Shapes of the light on the ground. */
const Spill = { Pool: 0, Head: 1, Streak: 2 } as const;
const put = (a: Float32Array, o: number, x: number, y: number, z: number, w: number): void => { a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = w; };
interface Batch { mesh: Mesh; parts: InstancedBufferAttribute[]; data: Float32Array[]; range: { start: number; count: number }; n: number; max: number }
/** Who a lamp belongs to and as what: 1 headlamps, 2 beacon. */
interface Spot { light: SpotLight; owner: number; role: number; power: number; goal: number; /** candela at full power */ full: number; /** 0 headlamp, 1 beacon */ round: { value: number } }
interface Near { d: number; v: Visual | null; c: CarState | null; taken: boolean }
const nobody = (): Near => ({ d: Infinity, v: null, c: null, taken: false });

/** Light that vehicles throw on the road and into the eye. */
export class Beams {
  private readonly root = new Group();
  private readonly spots: Spot[];
  private readonly near: Near[] = Array.from({ length: SPOTS - 1 }, nobody);
  private readonly glow: Batch; private readonly patch: Batch; private readonly haze = uniform(0);
  private readonly own = nobody(); private readonly siren = nobody();
  private readonly at = new Vector3(); private readonly to = new Vector3(); private readonly p = new Vector3(); private readonly warm = new Color(0xffeed6); private readonly red = new Color().setRGB(1, 0.02, 0.01); private readonly blue = new Color().setRGB(0.02, 0.1, 1);
  private readonly s: Services; private readonly traffic: Traffic;
  constructor(s: Services, traffic: Traffic) {
    this.s = s; this.traffic = traffic; this.root.name = 'vehicle lamps'; s.scene.add(this.root);
    this.spots = Array.from({ length: SPOTS }, () => {
      const light = new SpotLight(0xffeed6, 0, FAR, CONE, 0.75, 1.7), round = uniform(0).setGroup(renderGroup); light.castShadow = false; light.shadow.camera.near = NEAR; this.root.add(light, light.target);
      (light as unknown as { colorNode: unknown }).colorNode = pattern(round as unknown as F); return { light, owner: 0, role: 0, power: 0, goal: 0, full: 0, round };
    });
    this.glow = this.batch(GLOWS, glowMaterial(this.haze as unknown as F), 2); this.patch = this.batch(PATCHES, patchMaterial(), 3);
  }
  private batch(max: number, material: MeshBasicNodeMaterial, count: number): Batch {
    const g = new InstancedBufferGeometry(), plane = new PlaneGeometry(2, 2); g.setAttribute('position', plane.getAttribute('position')); g.setAttribute('uv', plane.getAttribute('uv')); g.setIndex(plane.index); const parts = Array.from({ length: count }, (_, i) => { const a = new InstancedBufferAttribute(new Float32Array(max * 4), 4); g.setAttribute('i' + i, a); return a; }), data = parts.map((a) => a.array as Float32Array);
    g.instanceCount = 0; const mesh = new Mesh(g, material); mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 5; mesh.matrixAutoUpdate = false; this.root.add(mesh); return { mesh, parts, data, range: { start: 0, count: 0 }, n: 0, max };
  }
  begin(): void { this.glow.n = this.patch.n = 0; for (const n of this.near) clear(n); clear(this.own); clear(this.siren); this.haze.value = Math.min(1, this.s.environment.rain * 1.2 + this.s.environment.wetness * 0.25); }

  car(v: Visual, c: CarState, own: boolean): void {
    if (v.distance > 260 || !c.kit) return; const m = c.kit.model, cam = this.s.camera.position, small = glowShare(m.span), ground = !FLIES.has(v.key), d = v.distance;
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), ex = cam.x - v.x, ez = cam.z - v.z, l = Math.sqrt(ex * ex + ez * ez) || 1, facing = (ex * fx + ez * fz) / l, night = this.s.environment.night;
    // By day a lamp has to stand out against a street that is many times brighter.
    const day = 1 + (1 - night) * 1.7, { spots } = m, seen = this.ahead(v, m.span);
    if (c.head > 0.02 && m.headlamps.length > 0) {
      if (own) { this.own.v = v; this.own.c = c; } else { let worst = this.near[0]!; for (const n of this.near) if (n.d > worst.d) worst = n; if (d < worst.d) { worst.d = d; worst.v = v; worst.c = c; } }
      // Lamps shine into the eye only from the front; the farther away, the larger the star compared with the lamp.
      const k = Math.max(0, facing); if (seen && k > 0.05) for (const h of m.headlamps) this.star(v, c, h, (0.24 + d * 0.012) * (0.5 + k * 0.6) * small, c.head * k ** 5 * 1.7 + c.head * k * 0.14, WHITE, ground);
      if (ground && d < REACH) { const length = m.twoWheeler ? 7 : 11, wide = m.twoWheeler ? 1.4 : 2.8; this.road(v, c, 0, -(length + 2.2), length, wide, c.head * (own ? 0 : 0.08), WHITE, Spill.Head); }
    }
    const back = Math.max(0, -facing);
    if (c.brake + c.tail > 0.03 && m.tailLamps.length > 0) {
      if (seen && back > 0.05) for (const h of m.tailLamps) { if (c.tail > 0.03) this.star(v, c, h, (0.15 + d * 0.005) * small, c.tail * back * 0.11, RED, false); if (c.brake > 0.03) this.star(v, c, h, (0.24 + d * 0.0095) * (0.55 + c.brake * 0.6) * small, c.brake * back ** 0.6 * 1.15 * day, RED, ground); }
      if (ground && d < 70) this.road(v, c, 0, m.wheelBase / 2 + 2.6 + c.brake * 0.5, 1.7 + c.brake * 0.9, 1.2 + c.brake * 0.5, (c.brake * 0.085 + c.tail * 0.009) * night, RED, Spill.Pool);
    }
    if (c.reverse > 0.03 && spots.reverse.length) { if (seen && back > 0.05) for (const h of spots.reverse) this.star(v, c, h, (0.17 + d * 0.007) * small, c.reverse * back * 0.8 * day, CLEAR, ground); if (ground && d < 60) this.road(v, c, 0, m.wheelBase / 2 + 3, 2, 1.3, c.reverse * 0.05 * night, CLEAR, Spill.Pool); }
    if (seen) for (let side = 0; side < 2; side++) { const lit = side ? c.blinkR : c.blinkL; if (lit > 0.03) for (const h of side ? spots.right : spots.left) { const k = (h.z < 0 ? facing : -facing) * 0.75 + 0.35; if (k > 0.05) this.star(v, c, h, (0.18 + d * 0.0085) * small, lit * Math.min(1, k) * 1.05 * day, AMBER, ground); } }
    if (seen && spots.sign && c.tail > 0.03 && d > 7) this.star(v, c, spots.sign, 0.3 + d * 0.005, c.tail * 0.3, SIGN, false);
    if (c.beacon !== 0 && spots.beacon.length > 0) this.beacon(v, c, seen, day, night);
  }
  /** Red on the left and blue on the right, seen from everywhere, and the same colour on the road beside it. */
  private beacon(v: Visual, c: CarState, seen: boolean, day: number, night: number): void {
    const red = c.beacon > 0, power = Math.abs(c.beacon), hue = red ? RED : BLUE, m = c.kit!.model; if (v.distance < Math.min(SIREN_REACH, this.siren.d)) { this.siren.d = v.distance; this.siren.v = v; this.siren.c = c; }
    if (seen) for (const h of m.spots.beacon) if (h.x < 0 === red) this.star(v, c, h, 0.55 + v.distance * 0.014, power * 1.9 * day, hue, true);
    if (v.distance < 90) this.road(v, c, red ? -2.6 : 2.6, 0, 5.2, 4.4, power * 0.11 * night, hue, Spill.Pool);
  }
  private readonly look = new Vector3();
  /** False for what is entirely behind the camera: its stars would only take places away from others. */
  private ahead(v: Visual, span: number): boolean { const e = this.s.camera.matrixWorld.elements, p = this.s.camera.position; this.look.set(-e[8]!, -e[9]!, -e[10]!); return (v.x - p.x) * this.look.x + (v.y + 1 - p.y) * this.look.y + (v.z - p.z) * this.look.z > -span / 2 - 1; }
  private star(v: Visual, c: CarState, h: Readonly<{ x: number; y: number; z: number }>, size: number, power: number, hue: Hue, mirror: boolean): void {
    const q = this.glow; if (q.n >= q.max || power < 0.004) return; this.traffic.toWorld(v, c, h, this.at); const o = q.n++ * 4; put(q.data[0]!, o, this.at.x, this.at.y, this.at.z, size); put(q.data[1]!, o, hue[0] * power, hue[1] * power, hue[2] * power, 0); if (mirror && v.distance < 110) this.streak(v, size, power, hue);
  }
  /** A wet road mirrors a lamp as a long smear between it and the eye. Uses the place that star() has just worked out. */
  private streak(v: Visual, size: number, power: number, hue: Hue): void {
    const q = this.patch, wet = this.s.environment.wetness; if (wet < 0.12 || q.n >= q.max - SPARE) return; const cam = this.s.camera.position, { x, y, z } = this.at, dx = cam.x - x, dz = cam.z - z, far = Math.hypot(dx, dz), up = y - v.y, eye = cam.y - v.y; if (far < 1.5 || up < 0.05 || eye < 0.3) return;
    // Where the mirror image lies on the road, and how much of the light such a flat angle returns.
    const hit = far * up / (up + eye), sine = (up + eye) / Math.hypot(far, up + eye), share = 0.04 + 0.96 * (1 - sine) ** 5, length = Math.min(9, 0.5 + hit * 1.05), yaw = Math.atan2(-dx, -dz), pitch = v.pitch * Math.cos(yaw - v.yaw), at = Math.min(far - 0.5, hit + length * 0.25), k = power * share * wet * 0.8; if (k < 0.002) return;
    const o = q.n++ * 4; put(q.data[0]!, o, x + dx / far * at, v.y + 0.04 + Math.sin(pitch) * at, z + dz / far * at, yaw); put(q.data[1]!, o, pitch, length, 0.07 + size * 0.3, Spill.Streak); put(q.data[2]!, o, hue[0] * k, hue[1] * k, hue[2] * k, 0);
  }
  private road(v: Visual, c: CarState, x: number, z: number, length: number, wide: number, power: number, hue: Hue, shape: number): void {
    const q = this.patch;
    if (q.n >= q.max || power < 0.0004) return;
    // The pool lies on the street, independent of the sprung body. A fork-mounted light sweeps with the bars.
    const yaw = v.yaw + (shape === Spill.Head && c.kit!.model.forkLamp ? c.steer : 0);
    const along = z * Math.cos(v.pitch), sin = Math.sin(yaw), cos = Math.cos(yaw), o = q.n++ * 4;
    put(q.data[0]!, o, v.x + x * cos + along * sin, v.y + 0.05 - z * Math.sin(v.pitch), v.z + along * cos - x * sin, yaw);
    put(q.data[1]!, o, v.pitch, length, wide, shape); put(q.data[2]!, o, hue[0] * power, hue[1] * power, hue[2] * power, 0);
  }

  end(dt: number): void {
    dt = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    const { near, siren } = this;
    // The beacon takes the place of the farthest of the near headlamps.
    if (siren.v) { let worst = near[0]!; for (const n of near) if ((n.v ? n.d : Infinity) > (worst.v ? worst.d : Infinity)) worst = n; clear(worst); }
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i]!, role = siren.v && i === SPOTS - 1 ? 2 : 1, w = i === 0 ? this.own : role === 2 ? siren : this.pick(s, i), v = w ? w.v : null, c = w ? w.c : null, id = v ? v.id : 0;
      // A lamp fades out before it moves to another vehicle or becomes something else.
      if (id !== s.owner || role !== s.role) { s.goal = 0; if (s.power < 0.02) { s.owner = id; s.role = role; } } else s.goal = v ? (role === 2 ? 1 : c!.head) : 0;
      s.power += (s.goal - s.power) * (1 - Math.exp(-dt / 0.08)); if (!v || !c || id !== s.owner || role !== s.role) { s.light.intensity = s.role === 2 ? 0 : s.power * s.full; continue; }
      if (role === 2) this.sweep(s, v, c); else this.headlamp(s, v, c, i === 0);
    }
    this.send(this.glow); this.send(this.patch);
  }
  /** The vehicle a lamp already belongs to, or the nearest one without a lamp. */
  private pick(s: Spot, i: number): Near | null {
    for (const n of this.near) if (n.v && !n.taken && n.v.id === s.owner && s.role === 1) { n.taken = true; return n; }
    let best: Near | null = null; for (const n of this.near) { if (!n.v || n.taken || n.d >= (best ? best.d : Infinity)) continue; let kept = false; for (let k = i + 1; k < SPOTS; k++) if (this.spots[k]!.owner === n.v.id && this.spots[k]!.role === 1 && !(this.siren.v && k === SPOTS - 1)) kept = true; if (!kept) best = n; } if (best) best.taken = true; return best;
  }
  private headlamp(s: Spot, v: Visual, c: CarState, own: boolean): void {
    // Straight ahead at the height of the lamp: where the light ends is part of the pattern.
    const m = c.kit!.model, h = m.headlamps[0], z = h.z - 0.1;
    this.p.set(0, h.y, z);
    if (m.forkLamp) this.traffic.steerPoint(c, this.p);
    this.traffic.toWorld(v, c, this.p, s.light.position);
    this.p.set(0, h.y, z - 16);
    if (m.forkLamp) this.traffic.steerPoint(c, this.p);
    this.traffic.toWorld(v, c, this.p, s.light.target.position);
    s.full = (own ? 3800 : 2200) * (m.twoWheeler ? 0.6 : 1); s.light.intensity = s.power * s.full; s.light.angle = CONE; s.light.color.copy(this.warm); s.round.value = 0;
  }
  /** From the roof down on the street and the walls: red sweeps over the left side, blue over the right one. */
  private sweep(s: Spot, v: Visual, c: CarState): void {
    const h = c.kit!.model.spots.beacon[0]!, red = c.beacon > 0, turn = (red ? 1 : -1) * (1.1 + 0.6 * Math.sin(v.age * 2.6)); this.p.set(0, h.y + 0.35, h.z); s.light.position.copy(this.traffic.toWorld(v, c, this.p, this.at)); this.p.x -= Math.sin(turn) * 8; this.p.z -= Math.cos(turn) * 8; this.p.y -= 3.6; s.light.target.position.copy(this.traffic.toWorld(v, c, this.p, this.to));
    s.light.intensity = s.power * Math.abs(c.beacon) * 420 * (0.25 + 0.75 * this.s.environment.night); s.light.angle = SIREN_CONE; s.light.color.copy(red ? this.red : this.blue); s.round.value = 1;
  }
  private send(b: Batch): void {
    const g = b.mesh.geometry as InstancedBufferGeometry;
    g.instanceCount = b.n; b.mesh.visible = b.n > 0;
    if (b.n === 0) return;
    b.range.count = b.n * 4;
    for (const a of b.parts) { a.updateRanges[0] = b.range; a.needsUpdate = true; }
  }
  /** For tests and measurements. */
  lamps(): readonly Readonly<{ owner: number; role: number; power: number; light: SpotLight }>[] { return this.spots; }
  counts(): { glows: number; patches: number } { return { glows: this.glow.n, patches: this.patch.n }; }
  dispose(): void { this.root.removeFromParent(); for (const s of this.spots) s.light.dispose(); for (const b of [this.glow, this.patch]) { b.mesh.geometry.dispose(); (b.mesh.material as MeshBasicNodeMaterial).dispose(); } }
}
const clear = (n: Near): void => { n.d = Infinity; n.v = n.c = null; n.taken = false; };
/**
 * The picture a dipped headlamp throws: a bright middle just under a sharp upper edge that climbs to the right, where the pavement is, and a
 * wide soft carpet below. Less goes to what is near, as the lens of a headlamp does it, or the first metres would be all that is seen. Everything above the edge gets only stray light, so walls and people are lit up to the hip and not to the roof.
 * coord: 0..1 across the square around the cone. round: 1 for a beacon, which is an even spot.
 */
const pattern = (round: F): unknown => Fn(([coord]: [V3]) => {
  // Every lit surface of the street works this out for every lamp, so it has to be cheap: quotients in the place of bell curves.
  const p = coord.xy.mul(2).sub(1).mul(Math.tan(CONE)).toVar(), x2 = p.x.mul(p.x).toVar(), edge = p.x.sub(0.03).clamp(0, 0.22).mul(0.16).sub(0.012), below = edge.sub(p.y).mul(38).add(0.54).clamp();
  const hill = (sum: unknown): F => { const h = float(1).div((sum as F).add(1)); return h.mul(h) as unknown as F; }, a = p.y.add(0.05), b = p.y.add(0.12), hot = hill(x2.mul(14).add(a.mul(a).mul(190))), carpet = hill(x2.mul(3.4).add(b.mul(b).mul(17))).mul(0.3);
  const away = float(NEAR).div(float(1).sub(coord.z.mul((FAR - NEAR) / FAR)).max(1e-4)), even = away.mul(1 / 15).clamp(0.12, 1); return vec3(round.greaterThan(0.5).select(float(1), hot.add(carpet).mul(below.mul(0.99).add(0.01)).min(1).mul(even)) as never);
});
const additive = (): MeshBasicNodeMaterial => { const m = new MeshBasicNodeMaterial(); m.transparent = true; m.depthWrite = false; m.blending = AdditiveBlending; m.fog = false; return m; };
/** haze: 0 dry air, 1 heavy rain, which widens the light around a lamp. */
function glowMaterial(haze: F): MeshBasicNodeMaterial {
  const m = additive(), a = attribute('i0', 'vec4') as unknown as V4, col = varyingProperty('vec3', 'vGlow') as unknown as V3;
  // A little towards the eye, so that the lens itself does not cut into its light.
  m.positionNode = Fn(() => { (col as unknown as { assign(n: unknown): void }).assign((attribute('i1', 'vec4') as unknown as V4).rgb); const axis = (x: number, y: number, z: number): V3 => (cameraWorldMatrix as unknown as { mul(v: unknown): V4 }).mul(vec4(x, y, z, 0)).xyz as unknown as V3, right = axis(1, 0, 0), up = axis(0, 1, 0); return a.xyz.add(right.mul(positionGeometry.x).add(up.mul(positionGeometry.y)).mul(a.w)).add(cameraPosition.sub(a.xyz).normalize().mul(0.12)); })() as never;
  // The middle of a bright lamp burns out to white in the eye and in a lens, whatever its colour.
  const d = uv().sub(0.5).mul(2).length() as unknown as F, core = exp(d.mul(d).mul(-60)).mul(0.09), peak = col.r.max(col.g).max(col.b); m.colorNode = col.mul(exp(d.mul(d).mul(-22)).mul(1.6).add(exp(d.mul(-5.5)).mul(haze.mul(0.45).add(0.35)))).add(peak.mul(core)).mul(smoothstep(0.7, 1, d).oneMinus()) as never; return m;
}
function patchMaterial(): MeshBasicNodeMaterial {
  const m = additive(), a = attribute('i0', 'vec4') as unknown as V4, b = attribute('i1', 'vec4') as unknown as V4, col = varyingProperty('vec4', 'vPatch') as unknown as V4; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
  m.positionNode = Fn(() => {
    (col as unknown as { assign(n: unknown): void }).assign(vec4((attribute('i2', 'vec4') as unknown as V4).rgb as never, b.w as never));
    // Local x across, z along the road; the far end is lifted a little to stay above bumps.
    const z = positionGeometry.y.negate().mul(b.y), x = positionGeometry.x.mul(b.z), c = a.w.cos(), s = a.w.sin(), rise = z.negate().mul(b.x.sin()).add(positionGeometry.y.add(1).mul(0.03)); return vec3(x.mul(c).add(z.mul(s)), rise, z.mul(c).sub(x.mul(s))).add(a.xyz);
  })() as never;
  // A lamp pair on the road: two overlapping tongues, brightest a few metres out, and a harder edge at the far end that reaches farther on the right.
  const u = uv().sub(0.5).mul(2), along = uv().y, lobe = (o: number): F => exp(u.x.sub(o).mul(u.x.sub(o)).mul(-8).div(along.mul(0.95).add(0.3))) as unknown as F, end = u.x.mul(0.1).add(0.86), head = lobe(-0.28).add(lobe(0.28)).mul(smoothstep(0, 0.16, along)).mul(along.oneMinus().pow(1.3).add(0.05)).mul(smoothstep(end, end.sub(0.3), along)).mul(smoothstep(0.7, 1, u.x.abs()).oneMinus());
  const pool = exp(vec2(u.x, u.y).dot(vec2(u.x, u.y)).mul(-4)).mul(smoothstep(0.6, 1, u.length()).oneMinus());
  // Ripples make the mirror image uneven.
  const bars = u.y.mul(11).add(u.x.mul(3)).sin().mul(0.6).add(u.y.mul(29).sub(u.x.mul(5)).sin().mul(0.4)).mul(0.14).add(0.9), smear = exp(u.x.mul(u.x).mul(-7)).mul(exp(u.y.mul(u.y).mul(-4.5))).mul(smoothstep(0.75, 1, u.x.abs().max(u.y.abs())).oneMinus()).mul(bars);
  m.colorNode = col.rgb.mul(col.w.lessThan(0.5).select(pool, col.w.lessThan(1.5).select(head, smear) as never) as never) as never; return m;
}

/** Runtime of 'weather_life': puddles, drifting petals and mist, umbrella stands and the weather notice. */
import { Color, DynamicDrawUsage, Euler, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Material } from 'three/webgpu';
import type { HudState } from '../../contracts/hud.ts';
import type { Services } from '../../contracts/loop.ts';
import { isIndoorPosition } from '../anam_atmosphere/config.ts';
import { createDriftGeometry, createPuddleGeometry, createStandGeometry, createUmbrellaGeometry, TRAY_TOP_M } from './geometry.ts';
import { createWeatherLifeMaterials, GINKGO, MIST, PETAL } from './materials.ts';
import type { WeatherLifeMaterials } from './materials.ts';
import {
  CULL_DISTANCE_M, CULL_FADE_M, DRIFT_RADIUS_M, MAX_DRIFT, MODULE_NAME, PUDDLE_OFFSET_M, PUDDLE_SAMPLES, PUDDLE_SITES,
  STAND_HALF_D, STAND_HALF_W, STAND_SLOTS, TOAST_COOLDOWN_S, TOAST_SETTLE_S, UMBRELLA_STAND_SITES,
  clamp01, driftAt, fitPlane, hashUnit, isStorm, isWet, rainStrength, smooth01, stepPuddle, toWorld,
} from './sites.ts';

const TAU = Math.PI * 2, UP = new Vector3(0, 1, 0), DOWN = { x: 0, y: -1, z: 0 };

// ---- weather notice

export interface WeatherNotice { readonly title: string; readonly body: string; readonly seconds: number }

const LINES = {
  rain: [
    '안암에 빗방울이 떨어지기 시작한다 — 참살이길 골목에 웅덩이가 고인다',
    '중앙광장 돌바닥이 짙어진다 — 도서관 앞 우산 꽂이가 하나둘 채워진다',
    '본관 지붕을 두드리는 빗소리 — 누군가 정문 앞에서 우산을 편다',
  ],
  rainNight: [
    '밤비가 내린다 — 안암로 불빛이 젖은 보도 위로 번진다',
    '창밖에 빗소리가 깔린다 — 참살이길 간판이 웅덩이 속에서 흔들린다',
  ],
  storm: ['비바람이 안암을 흔든다 — 처마 밑에서 잠시 쉬어 가도 좋겠다'],
  clear: [
    '비가 그쳤다 — 웅덩이마다 안암 하늘이 조금씩 담겨 있다',
    '구름이 걷힌다 — 다람쥐길에 젖은 흙냄새가 남는다',
    '우산을 접는 소리가 들린다 — 본관 잔디에 다시 꽃잎이 날린다',
  ],
  clearNight: ['비가 그친 밤 — 젖은 중앙광장에 가로등이 길게 비친다'],
} as const;

/** Announces a change between dry and wet weather once, after it has held for a moment, and then keeps quiet for a while. */
export class WeatherAnnouncer {
  private announced: boolean | null = null;
  private heldS = 0;
  private quietS = 0;
  private readonly random: () => number;
  /** last line shown */ last: WeatherNotice | null = null;

  constructor(random: () => number) { this.random = random; }

  /** The notice that is due now, or null. */
  step(weather: string, night: number, playing: boolean, dt: number): WeatherNotice | null {
    this.quietS = Math.max(0, this.quietS - dt);
    const wet = isWet(weather);
    if (this.announced === null || !playing) {
      // The weather a game starts with, or that changes behind a menu, is no news.
      this.announced = wet;
      this.heldS = 0;
      return null;
    }
    if (wet === this.announced) { this.heldS = 0; return null; }
    this.heldS += dt;
    if (this.heldS < TOAST_SETTLE_S) return null;
    this.announced = wet;
    this.heldS = 0;
    if (this.quietS > 0) return null;
    const dark = night > 0.55;
    const lines = isStorm(weather) ? LINES.storm : wet ? (dark ? LINES.rainNight : LINES.rain) : dark ? LINES.clearNight : LINES.clear;
    const body = lines[Math.min(lines.length - 1, Math.floor(this.random() * lines.length))]!;
    this.quietS = TOAST_COOLDOWN_S;
    return this.last = { title: wet ? '안암 날씨 · 비' : '안암 날씨 · 갬', body, seconds: 6 };
  }

  reset(): void {
    this.announced = null;
    this.heldS = this.quietS = 0;
    this.last = null;
  }
}

// ---- system

export interface WeatherLifeStats {
  readonly totalDrawCalls: number;
  readonly visibleDrawCalls: number;
  readonly pointLights: number;
  /** 0..1 */ readonly puddleLevel: number;
  readonly puddles: number;
  readonly particles: number;
  readonly mist: number;
  readonly stands: number;
  readonly umbrellas: number;
  readonly notice: string | null;
  readonly disposed: boolean;
}

/** Where something stands or lies, measured on the ground as it is now. */
interface Seat { x: number; z: number; readonly matrix: Matrix4 }
interface Slot { readonly stand: number; readonly local: Matrix4; readonly colour: Color; /** 0..1 share of the rain crowd that has to be there before this one is */ readonly from: number; shown: number }

const UMBRELLA_COLOURS: readonly (readonly [number, number, number])[] = [
  [0.42, 0.016, 0.05], [0.035, 0.16, 0.42], [0.75, 0.42, 0.02], [0.03, 0.4, 0.28], [0.2, 0.12, 0.45], [0.012, 0.03, 0.09], [0.68, 0.11, 0.08], [0.62, 0.64, 0.62], [0.025, 0.15, 0.06], [0.02, 0.02, 0.024],
];
const PETALS: readonly (readonly [number, number, number])[] = [[0.92, 0.62, 0.7], [0.95, 0.74, 0.79], [0.88, 0.5, 0.61]];
const LEAVES: readonly (readonly [number, number, number])[] = [[0.84, 0.52, 0.04], [0.75, 0.43, 0.025], [0.88, 0.62, 0.09]];
/** People bring their umbrellas in, and take them away again, over about this time, seconds. */
const CROWD_IN_S = 40, CROWD_OUT_S = 60;
/** One puddle or stand is measured again after this time, because floors and pavements arrive while the player walks, seconds. */
const MEASURE_S = 0.1;
/** The HUD keeps its own notes below zero and those of the game above; these lie far from both. The interface also skips numbers it has passed, so a high one would swallow notices of the game. */
const FIRST_NOTICE_ID = -8_000_000;
/** New particles in one frame at most. */
const SPAWNS = 24;
/** A ray starts this far above the terrain, lower than a bench, metres. */
const REACH_M = 0.34;

export class WeatherLifeSystem {
  readonly root = new Group();
  readonly materials: WeatherLifeMaterials;
  readonly puddles: InstancedMesh;
  readonly drift: InstancedMesh;
  readonly stands: InstancedMesh;
  readonly umbrellas: InstancedMesh;
  readonly announcer: WeatherAnnouncer;

  private toast: HudState['toasts'][number] | null = null;
  private toastId = FIRST_NOTICE_ID;
  private readonly s: Services;
  private readonly meshes: readonly InstancedMesh[];
  private readonly random: () => number;
  private disposed = false;
  private timeS = 0;
  private level = 0;
  private crowd = 0;
  private wetBlend = 0;

  private readonly puddleSeats: Seat[];
  private readonly standSeats: Seat[];
  private readonly slots: Slot[] = [];
  private readonly own: InstancedBufferAttribute;
  private readonly tint: InstancedBufferAttribute;
  private readonly kind: InstancedBufferAttribute;
  private measureS = 0;
  private turn = 0;

  // Particles, one entry per place in the pool. kinds is -1 for a free place.
  private readonly px = new Float32Array(MAX_DRIFT);
  private readonly py = new Float32Array(MAX_DRIFT);
  private readonly pz = new Float32Array(MAX_DRIFT);
  private readonly floorY = new Float32Array(MAX_DRIFT);
  private readonly seed = new Float32Array(MAX_DRIFT);
  private readonly age = new Float32Array(MAX_DRIFT);
  private readonly life = new Float32Array(MAX_DRIFT);
  private readonly alpha = new Float32Array(MAX_DRIFT);
  private readonly kinds = new Int8Array(MAX_DRIFT).fill(-1);
  private look = 0;
  private indoors = false;
  private indoorS = 0;
  private mistCount = 0;

  private readonly dx = new Float64Array(PUDDLE_SAMPLES.length);
  private readonly dz = new Float64Array(PUDDLE_SAMPLES.length);
  private readonly h = new Float64Array(PUDDLE_SAMPLES.length);
  private readonly lifts: number[] = [];
  private readonly from = { x: 0, y: 0, z: 0 };
  private readonly zone = { weight: 0, blossom: 0 };
  private readonly m = new Matrix4();
  private readonly at = new Vector3();
  private readonly size = new Vector3();
  private readonly q = new Quaternion();
  private readonly spin = new Quaternion();
  private readonly e = new Euler();

  constructor(s: Services) {
    this.s = s;
    this.random = s.random(MODULE_NAME);
    this.announcer = new WeatherAnnouncer(this.random);
    this.materials = createWeatherLifeMaterials();
    this.root.name = MODULE_NAME;

    const attribute = (g: BufferGeometry, name: string, n: number, width: number): InstancedBufferAttribute => {
      const a = new InstancedBufferAttribute(new Float32Array(n * width), width);
      a.setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    const water = createPuddleGeometry(), card = createDriftGeometry();
    this.own = attribute(water, 'aPuddle', PUDDLE_SITES.length, 2);
    this.tint = attribute(card, 'aTint', MAX_DRIFT, 4);
    this.kind = attribute(card, 'aKind', MAX_DRIFT, 1);
    this.puddles = this.mesh('puddles', water, this.materials.puddle, PUDDLE_SITES.length, 2);
    this.drift = this.mesh('drift', card, this.materials.drift, MAX_DRIFT, 4);
    this.stands = this.mesh('umbrella_stands', createStandGeometry(), this.materials.stand, UMBRELLA_STAND_SITES.length, 0);
    this.umbrellas = this.mesh('umbrellas', createUmbrellaGeometry(), this.materials.umbrella, UMBRELLA_STAND_SITES.length * STAND_SLOTS, 0);
    this.stands.receiveShadow = this.umbrellas.receiveShadow = true;
    this.umbrellas.instanceColor = new InstancedBufferAttribute(new Float32Array(UMBRELLA_STAND_SITES.length * STAND_SLOTS * 3), 3);
    this.umbrellas.instanceColor.setUsage(DynamicDrawUsage);
    this.meshes = [this.puddles, this.drift, this.stands, this.umbrellas];

    this.puddleSeats = PUDDLE_SITES.map((p) => ({ x: p.x, z: p.z, matrix: new Matrix4() }));
    this.standSeats = UMBRELLA_STAND_SITES.map((p) => ({ x: p.x, z: p.z, matrix: new Matrix4() }));
    PUDDLE_SITES.forEach((_, i) => { this.measurePuddle(i); });
    UMBRELLA_STAND_SITES.forEach((_, i) => { this.measureStand(i); this.fillSlots(i); });

    s.scene.add(this.root);
    this.update(0);
  }

  private mesh(name: string, g: BufferGeometry, m: Material, n: number, order: number): InstancedMesh {
    const mesh = new InstancedMesh(g, m, n);
    mesh.name = MODULE_NAME + '.' + name;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    this.root.add(mesh);
    return mesh;
  }

  // ---- ground

  /** Terrain or floor of a place, without the raised pavement. */
  private known(x: number, z: number): { y: number; terrain: boolean } {
    const g = this.s.world.ground(x, z);
    return g ? { y: g.y, terrain: g.placeId === null } : { y: this.s.world.terrainHeight(x, z), terrain: true };
  }

  /**
   * Heights of the drawn ground at points around a site, into h. The world query does not know raised pavements, the physics does as soon as
   * the street is loaded. Its rays also meet benches and planters, so the middle value of all rays decides for the whole footprint.
   */
  private measure(n: number, x: number, z: number, lift: number): void {
    const { physics } = this.s;
    this.lifts.length = 0;
    for (let i = 0; i < n; i++) {
      const px = x + this.dx[i]!, pz = z + this.dz[i]!, g = this.known(px, pz), base = g.terrain ? lift : 0;
      this.h[i] = g.y;
      this.from.x = px; this.from.y = g.y + REACH_M; this.from.z = pz;
      const hit = physics.raycast(this.from, DOWN, REACH_M + 0.05), ground = hit && hit.entity === null && hit.normal.y > 0.6 && hit.distance > 0.01;
      this.lifts.push(ground ? Math.max(base, hit.point.y - g.y) : base);
    }
    this.lifts.sort((a, b) => a - b);
    const up = this.lifts[n >> 1]!;
    for (let i = 0; i < n; i++) this.h[i] = this.h[i]! + up;
  }

  private measurePuddle(i: number): void {
    const p = PUDDLE_SITES[i]!, n = PUDDLE_SAMPLES.length;
    for (let k = 0; k < n; k++) {
      const [x, z] = toWorld(p, PUDDLE_SAMPLES[k]![0] * p.halfL, PUDDLE_SAMPLES[k]![1] * p.halfW);
      this.dx[k] = x - p.x;
      this.dz[k] = z - p.z;
    }
    this.measure(n, p.x, p.z, p.lift);
    const g = fitPlane(this.dx, this.dz, this.h), seat = this.puddleSeats[i]!;
    this.q.setFromUnitVectors(UP, this.at.set(g.nx, g.ny, g.nz)).multiply(this.spin.setFromAxisAngle(UP, p.yaw));
    seat.matrix.compose(this.at.set(p.x + g.nx * PUDDLE_OFFSET_M, g.y + g.ny * PUDDLE_OFFSET_M, p.z + g.nz * PUDDLE_OFFSET_M), this.q, this.size.set(p.halfL, 1, p.halfW));
  }

  private measureStand(i: number): void {
    const p = UMBRELLA_STAND_SITES[i]!, corners = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
    corners.forEach(([u, v], k) => {
      const [x, z] = toWorld(p, u * STAND_HALF_W, v * STAND_HALF_D);
      this.dx[k] = x - p.x;
      this.dz[k] = z - p.z;
    });
    this.measure(corners.length, p.x, p.z, 0);
    // Stands upright on the highest corner; its base reaches down to the lower ones.
    let y = -Infinity;
    for (let k = 0; k < corners.length; k++) y = Math.max(y, this.h[k]!);
    this.standSeats[i]!.matrix.compose(this.at.set(p.x, y, p.z), this.q.setFromAxisAngle(UP, p.yaw), this.size.set(1, 1, 1));
  }

  private fillSlots(stand: number): void {
    const p = UMBRELLA_STAND_SITES[stand]!;
    // Umbrellas fill the eight places in an order of their own for every stand.
    const order = Array.from({ length: STAND_SLOTS }, (_, k) => k).sort((a, b) => hashUnit(stand * 97 + a) - hashUnit(stand * 97 + b));
    order.slice(0, p.wet).forEach((place, k) => {
      const r = (n: number): number => hashUnit(stand * 1009 + place * 31 + n);
      const u = -0.39 + (place % 4) * 0.26 + (r(1) - 0.5) * 0.05, v = place < 4 ? -0.105 : 0.105;
      const local = new Matrix4().compose(
        new Vector3(u, TRAY_TOP_M, v),
        new Quaternion().setFromEuler(new Euler((r(2) - 0.5) * 0.12, r(3) * TAU, (r(4) - 0.5) * 0.14)),
        new Vector3(1, 0.94 + r(5) * 0.1, 1),
      );
      const colour = new Color().setRGB(...UMBRELLA_COLOURS[(stand * 3 + place * 7) % UMBRELLA_COLOURS.length]!);
      const from = k < p.dry ? 0 : (k - p.dry + 0.6) / (p.wet - p.dry);
      this.slots.push({ stand, local, colour, from, shown: from === 0 ? 1 : 0 });
    });
  }

  // ---- frame

  /** 0 beyond the cull distance, 1 up close. */
  private nearness(x: number, z: number): number {
    const c = this.s.camera.position, d = Math.hypot(x - c.x, z - c.z);
    return d >= CULL_DISTANCE_M ? 0 : clamp01((CULL_DISTANCE_M - d) / CULL_FADE_M);
  }

  update(frameDt: number): void {
    if (this.disposed) return;
    const dt = Number.isFinite(frameDt) ? Math.min(0.25, Math.max(0, frameDt)) : 0, env = this.s.environment, wet = isWet(env.weather);
    this.timeS = (this.timeS + dt) % 3600;
    this.level = stepPuddle(this.level, env, dt);
    this.crowd = clamp01(this.crowd + (wet ? dt / CROWD_IN_S : -dt / CROWD_OUT_S));
    this.wetBlend = clamp01(this.wetBlend + (wet ? dt : -dt) / 4);
    this.materials.update(env, this.level, this.timeS);
    this.measureNext(dt);
    this.drawPuddles();
    this.drawStands(dt);
    this.updateDrift(dt);
    this.root.visible = this.meshes.some((m) => m.visible);
  }

  /** Measures one site near the camera again. */
  private measureNext(dt: number): void {
    this.measureS -= dt;
    if (dt <= 0 || this.measureS > 0) return;
    this.measureS = MEASURE_S;
    const total = PUDDLE_SITES.length + UMBRELLA_STAND_SITES.length;
    for (let k = 0; k < total; k++) {
      const i = this.turn = (this.turn + 1) % total, j = i - PUDDLE_SITES.length;
      if (j < 0) {
        if (this.level <= 0 || this.nearness(PUDDLE_SITES[i]!.x, PUDDLE_SITES[i]!.z) <= 0) continue;
        this.measurePuddle(i);
      } else {
        if (this.nearness(UMBRELLA_STAND_SITES[j]!.x, UMBRELLA_STAND_SITES[j]!.z) <= 0) continue;
        this.measureStand(j);
      }
      return;
    }
  }

  private show(m: InstancedMesh, n: number): void {
    m.count = n;
    m.visible = n > 0;
    if (n > 0) m.instanceMatrix.needsUpdate = true;
  }

  private drawPuddles(): void {
    let n = 0;
    if (this.level > 0) {
      for (let i = 0; i < this.puddleSeats.length; i++) {
        const seat = this.puddleSeats[i]!, near = this.nearness(seat.x, seat.z);
        if (near <= 0) continue;
        this.puddles.setMatrixAt(n, seat.matrix);
        this.own.setXY(n++, hashUnit(i * 131 + 7), near);
      }
    }
    this.show(this.puddles, n);
    if (n > 0) this.own.needsUpdate = true;
  }

  private drawStands(dt: number): void {
    let stands = 0, umbrellas = 0;
    for (const seat of this.standSeats) if (this.nearness(seat.x, seat.z) > 0) this.stands.setMatrixAt(stands++, seat.matrix);
    for (const q of this.slots) {
      const target = q.from <= this.crowd ? 1 : 0;
      q.shown = target > q.shown ? Math.min(1, q.shown + dt / 0.7) : Math.max(target, q.shown - dt / 0.7);
      const seat = this.standSeats[q.stand]!;
      if (q.shown <= 0 || this.nearness(seat.x, seat.z) <= 0) continue;
      // An umbrella slides in from above.
      const k = smooth01(0, 1, q.shown);
      this.m.copy(q.local);
      this.m.elements[13] = this.m.elements[13]! + (1 - k) * 0.35;
      this.m.scale(this.size.set(k, k, k)).premultiply(seat.matrix);
      this.umbrellas.setMatrixAt(umbrellas, this.m);
      this.umbrellas.setColorAt(umbrellas++, q.colour);
    }
    this.show(this.stands, stands);
    this.show(this.umbrellas, umbrellas);
    if (umbrellas > 0) this.umbrellas.instanceColor!.needsUpdate = true;
  }

  // ---- petals, leaves, mist

  /** Player on foot or in a vehicle, or the camera while there is no player. */
  private centre(): Readonly<{ x: number; y: number; z: number }> {
    const { entities } = this.s, me = entities?.get(entities.playerId);
    return me ? me.position : this.s.camera.position;
  }

  private spawn(i: number, cx: number, cz: number, mist: boolean, high: boolean): void {
    const a = this.random() * TAU, d = this.random() ** 0.8 * (DRIFT_RADIUS_M - 1), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    driftAt(x, z, this.zone);
    // Outside the zones most places stay empty.
    if (!mist && this.random() > 0.25 + 0.75 * this.zone.weight) return;
    const y = this.known(x, z).y;
    if (isIndoorPosition(this.s.world, null, x, y + 0.2, z)) return;
    const r = this.random();
    this.px[i] = x;
    this.pz[i] = z;
    this.floorY[i] = y;
    this.py[i] = y + (mist ? 0.6 + r * 1.5 : high ? 2.5 + r * 4.5 : 0.4 + r * 6);
    this.seed[i] = this.random();
    this.age[i] = 0;
    this.life[i] = mist ? 5 + this.random() * 5 : 9 + this.random() * 9;
    this.alpha[i] = 0;
    this.kinds[i] = mist ? MIST : this.random() < this.zone.blossom ? PETAL : GINKGO;
  }

  private updateDrift(dt: number): void {
    const { environment: env, world } = this.s, c = this.centre(), storm = isStorm(env.weather), wet = this.wetBlend > 0.5;
    this.indoorS -= dt;
    if (this.indoorS <= 0) {
      this.indoorS = 0.4;
      this.indoors = isIndoorPosition(world, this.s.places, c.x, c.y, c.z);
    }
    driftAt(c.x, c.z, this.zone);
    // A breeze that turns slowly, is strongest in the afternoon and calm at night, and rises with rain.
    const hour = env.clockMinutes / 60, noon = smooth01(10, 14, hour) * (1 - smooth01(17, 20, hour));
    const gust = 0.75 + 0.35 * Math.sin(this.timeS * 0.43) + 0.18 * Math.sin(this.timeS * 1.27);
    const speed = (storm ? 3.4 : 0.75 + 0.55 * noon - 0.25 * env.night + rainStrength(env) * 0.9) * gust, turn = 0.46 + 0.35 * Math.sin(this.timeS * 0.05);
    const wx = Math.cos(turn) * speed, wz = Math.sin(turn) * speed;

    const thin = 0.5 + 0.5 * (this.s.quality?.current.propDensity ?? 1);
    const amount = wet ? 0.3 * (storm ? 1.6 : 1) : (0.22 + 0.78 * this.zone.weight) * (1 - 0.45 * env.night);
    const wanted = this.indoors ? 0 : Math.round(MAX_DRIFT * amount * thin);
    const mistAlpha = 0.05 + 0.05 * rainStrength(env);
    const tint = this.tint.array as Float32Array, kinds = this.kind.array as Float32Array;
    let n = 0, mist = 0, tries = 0;

    this.look = (this.look + 1) % 16;
    for (let i = 0; i < MAX_DRIFT; i++) {
      if (this.kinds[i]! < 0) {
        if (dt <= 0 || i >= wanted || tries++ >= SPAWNS) continue;
        this.spawn(i, c.x, c.z, wet, this.timeS > 6);
        if (this.kinds[i]! < 0) continue;
      }
      const k = this.kinds[i]!, seed = this.seed[i]!, isMist = k === MIST, age = (this.age[i] = this.age[i]! + dt), ph = seed * TAU + age * (1.7 + seed * 1.6);
      const landed = !isMist && this.py[i]! <= this.floorY[i]! + 0.03;
      if (!landed) {
        const sway = isMist ? 0 : 0.55 + seed * 0.5, lag = isMist ? 0.45 : 1;
        this.px[i] = this.px[i]! + (wx * lag + Math.cos(ph) * sway) * dt;
        this.pz[i] = this.pz[i]! + (wz * lag + Math.sin(ph * 0.83) * sway) * dt;
        if (!isMist) this.py[i] = Math.max(this.floorY[i]! + 0.02, this.py[i]! - ((k === PETAL ? 0.3 : 0.48) + seed * 0.25) * (0.7 + 0.5 * Math.abs(Math.sin(ph))) * dt);
      }
      let blocked = false;
      if (i % 16 === this.look) {
        const y = this.known(this.px[i]!, this.pz[i]!).y;
        // Follows the slope, but does not jump onto walls and terraces.
        if (isMist) this.py[i] = this.py[i]! + y - this.floorY[i]!;
        this.floorY[i] = y;
        blocked = isIndoorPosition(world, null, this.px[i]!, Math.max(y + 0.2, this.py[i]!), this.pz[i]!);
      }
      const away = Math.hypot(this.px[i]! - c.x, this.pz[i]! - c.z);
      if (blocked || away >= DRIFT_RADIUS_M) { this.kinds[i] = -1; continue; }
      if (landed) this.life[i] = Math.min(this.life[i]!, age + 1.6);

      const leaving = age >= this.life[i]! - 1.2 || i >= wanted || isMist !== wet;
      const alpha = (this.alpha[i] = clamp01(this.alpha[i]! + (leaving ? -dt : dt) / 1.2));
      if (leaving && alpha <= 0) { this.kinds[i] = -1; continue; }

      if (isMist) {
        const w = 1.7 + seed * 1.5;
        this.m.compose(this.at.set(this.px[i]!, this.py[i]!, this.pz[i]!), this.s.camera.quaternion, this.size.set(w, w * 0.7, 1));
      } else {
        const w = (k === PETAL ? 0.11 : 0.17) * (0.8 + seed * 0.45);
        if (landed) this.e.set(-Math.PI / 2, 0, seed * 40); else this.e.set(Math.sin(ph) * 1.1, seed * 40 + age * (seed - 0.5) * 5, Math.cos(ph * 0.8) * 0.9);
        this.m.compose(this.at.set(this.px[i]!, this.py[i]!, this.pz[i]!), this.q.setFromEuler(this.e), this.size.set(w, w, w));
      }
      this.drift.setMatrixAt(n, this.m);
      const palette = k === PETAL ? PETALS : LEAVES, [r, g, b] = isMist ? [0.62, 0.68, 0.74] : palette[Math.floor(seed * 977) % palette.length]!;
      const o = n * 4;
      tint[o] = r; tint[o + 1] = g; tint[o + 2] = b;
      tint[o + 3] = alpha * clamp01((DRIFT_RADIUS_M - away) / 7) * (isMist ? mistAlpha : 0.96);
      kinds[n++] = k;
      if (isMist) mist++;
    }
    this.mistCount = mist;
    this.show(this.drift, n);
    if (n > 0) this.tint.needsUpdate = this.kind.needsUpdate = true;
  }

  /** Fixed tick, after the game has written its own notices. The game replaces the list every tick, so the notice is added again until its time is over. */
  tick(tick: number, dt: number): void {
    if (this.disposed) return;
    const { environment: env, hud } = this.s, due = this.announcer.step(env.weather, env.night, hud.screen === 'playing', dt);
    if (due) this.toast = { id: this.toastId--, title: due.title, body: due.body, tone: 'info', untilTick: tick + Math.round(due.seconds * 60) };
    const { toast } = this;
    if (!toast) return;
    if (tick >= toast.untilTick) this.takeToast();
    else if (!hud.toasts.some((t) => t.id === toast.id)) hud.toasts = [...hud.toasts, toast];
  }

  private takeToast(): void {
    const { toast } = this;
    if (!toast) return;
    this.toast = null;
    this.s.hud.toasts = this.s.hud.toasts.filter((t) => t.id !== toast.id);
  }

  // ---- inspection

  get isDisposed(): boolean { return this.disposed; }
  get puddleLevel(): number { return this.level; }
  get totalDrawCalls(): number { return this.meshes.length; }
  get visibleDrawCalls(): number { return this.disposed || !this.root.visible ? 0 : this.meshes.filter((m) => m.visible && m.count > 0).length; }
  get stats(): WeatherLifeStats {
    let pointLights = 0;
    this.root.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight) pointLights++; });
    return {
      totalDrawCalls: this.totalDrawCalls, visibleDrawCalls: this.visibleDrawCalls, pointLights, puddleLevel: this.level,
      puddles: this.puddles.count, particles: this.drift.count, mist: this.mistCount, stands: this.stands.count, umbrellas: this.umbrellas.count,
      notice: this.announcer.last?.body ?? null, disposed: this.disposed,
    };
  }

  reset(): void {
    if (this.disposed) return;
    this.timeS = this.level = this.crowd = this.wetBlend = this.measureS = this.indoorS = 0;
    this.kinds.fill(-1);
    for (const q of this.slots) q.shown = q.from === 0 ? 1 : 0;
    this.announcer.reset();
    this.takeToast();
    this.update(0);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.takeToast();
    for (const m of this.meshes) {
      m.count = 0;
      m.visible = false;
      m.geometry.dispose();
      m.dispose();
    }
    this.materials.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}

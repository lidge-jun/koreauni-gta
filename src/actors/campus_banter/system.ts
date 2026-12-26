import { Vector3 } from 'three/webgpu';
import { ARCHETYPES } from '../../contracts/archetypes.ts';
import { EntityKind, indexOf, kindOf } from '../../contracts/entity.ts';
import type { EntityId, EntityState, Pose } from '../../contracts/entity.ts';
import type { FrameCtx, Services } from '../../contracts/loop.ts';
import { AGENT_WORDS, AgentFlag, AgentWord } from '../../contracts/sim.ts';
import { settings } from '../../ui/settings.ts';
import { readReputation, UNKNOWN } from './fame.ts';
import type { Reputation } from './fame.ts';
import { LinePicker, LINES } from './lines.ts';
import { landmarksNear, nowhere } from './lines_v2.ts';
import { LINES_ALL, noSpots, spotsNear, stageAt } from './lines_v3.ts';
import { LINES_ALL_V4, noSpotsV4, spotsNearV4 } from './lines_v4.ts';
import { noSpotsV5, spotsNearV5 } from './lines_v5.ts';
import { catAtHome, otherBubbles, yieldByGame, yieldByPage } from './neighbours.ts';
import { LinePickerV5 } from './picker.ts';
import { clearance, EDGE_FADE_PX, hudZones, overlaps } from './safe_area.ts';
import type { BanterBubble, BanterLine, BanterStats, BanterZone, Box, CampusBanterOptions, YieldReason } from './types.ts';
import { BanterLayer, boxAt, fontPx, sizeOf } from './view.ts';
import type { LineNode } from './view.ts';
import { banterZoneAt } from './zones.ts';

export const MAX_BUBBLES = 2;
export const NEAR_M = 4;
export const FAR_M = 18;
export const SHOW_S = 3.6;
export const FADE_IN_S = 0.35;
export const FADE_OUT_S = 0.45;
/** Quiet time of one person after the bubble has gone. */
export const PERSON_COOLDOWN_S = 25;
export const GAP_S: readonly [number, number] = [4, 7];
/** Seconds between two looks at the save for what the player is known for. It is read only when somebody is about to speak. */
export const DEEDS_EVERY_S = 10;

/** Walking is 4.6 m/s. Whoever runs or drives faster has no ear for talk. */
const PLAYER_MAX_MPS = 5.2;
/** Faster people run from something or are late. */
const PERSON_MAX_MPS = 2.4;
const FIRST_S = 2.5;
/** Pause after a conversation, a menu or a mission. */
const CALM_S = 1.5;
/** Seconds between two attempts to find somebody. */
const RETRY_S = 0.25;
/** Bubbles fade over this distance inside both limits. */
const RANGE_FADE_M = 0.6;
/** Share of half the picture to both sides in which people count as being in front. */
const FRONT = 0.62;
const LEVEL_M = 4;
const SIGHT_S = 0.3;
/** Room between two bubbles, pixels. */
const APART_PX = 10;
/** Half the width of the player and of a person beside each other, metres. On a ride the player takes more room. */
const COVER_M = 0.4;
const COVER_RIDE_M = 1.2;
const HEAD_GAP_M = 0.24;
const UMBRELLA_M = 0.45;
const NOT_TALKING = ['mission', 'event', 'cutscene', 'hostile', 'street_life'] as const;
const SEED = 19050505;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (v: number): number => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const finite = (v: number, otherwise: number): number => (Number.isFinite(v) ? v : otherwise);
const isPlace = (p: Readonly<{ x: number; y: number; z: number }>): boolean => Number.isFinite(p.x + p.y + p.z);

/**
 * Random numbers of this module alone. The streams of Services.random() belong to the state of the game, and numbers drawn once per picture
 * would make that state depend on the frame rate.
 */
function numbers(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Talk {
  readonly id: EntityId;
  readonly line: BanterLine;
  readonly zone: BanterZone;
  readonly liftM: number;
  readonly size: { readonly width: number; readonly height: number };
  readonly node: LineNode | null;
  ageS: number;
  endS: number;
  sightS: number;
  hiddenLooks: number;
  opacity: number;
  box: Box;
}
interface Spot { x: number; y: number; front: number }
interface Somebody { id: EntityId; liftM: number; umbrella: boolean; student: boolean; x: number; z: number; spot: Spot; score: number }

/** Decides who says what, and keeps the bubbles over their heads. Runs in the phase 'ui' and changes nothing in the game. */
export class BanterSystem {
  private readonly s: Services;
  private readonly page: boolean;
  private readonly gapS: readonly [number, number];
  private readonly seed: number;
  private readonly layer = new BanterLayer();
  private readonly talks: Talk[] = [];
  /** Seconds until the person may speak again. Objects, because a changed number in a map would be a new one in every frame. */
  private readonly quiet = new Map<EntityId, { left: number }>();
  private readonly near: EntityId[] = [];
  /** Length of this frame and the place between two ticks. They stand here because a number that is handed on may be made anew. */
  private dtS = 0;
  private alpha = 1;
  private readonly sights = nowhere();
  private readonly spots = noSpots();
  private readonly spotsV4 = noSpotsV4();
  private readonly spotsV5 = noSpotsV5();
  private reputation: Reputation = UNKNOWN;
  private deedsS = 0;
  private readonly v = new Vector3();
  private readonly pose: Pose = { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0 };
  private rng: () => number;
  private picker: LinePicker | LinePickerV5;
  private zones: Box[] = [];
  private zonesFor = '';
  private width = 0;
  private height = 0;
  private font = 0;
  private nextS = FIRST_S;
  private calmS = 0;
  private retryS = 0;
  private yielding: YieldReason | null = null;
  private shown = 0;
  private lastFrameMs = 0;

  constructor(s: Services, options: CampusBanterOptions = {}) {
    this.s = s;
    this.page = !(options.headless ?? false) && typeof document !== 'undefined';
    this.gapS = options.gapS ?? GAP_S;
    this.seed = options.seed ?? SEED;
    this.rng = numbers(this.seed);
    const rng = (): number => this.rng();
    this.picker = options.edition === 5 ? new LinePickerV5(rng) : new LinePicker(rng, options.edition === 4 ? LINES_ALL_V4 : options.edition === 3 ? LINES_ALL : LINES);
  }

  bubbles(): readonly BanterBubble[] {
    return this.talks.map((t) => ({ entityId: t.id, lineId: t.line.id, text: t.line.text, zone: t.zone, ageS: t.ageS, opacity: t.opacity, box: t.box }));
  }

  stats(): BanterStats {
    return { shown: this.shown, active: this.talks.length, nextInS: this.nextS, coolingDown: this.quiet.size, yielding: this.yielding, lastFrameMs: this.lastFrameMs };
  }

  frame({ frameDt, alpha }: FrameCtx): void {
    const t0 = performance.now();
    this.dtS = Math.min(0.25, Math.max(0, finite(frameDt, 0)));
    this.alpha = clamp01(finite(alpha, 1));
    this.update();
    this.lastFrameMs = performance.now() - t0;
  }

  private update(): void {
    const dt = this.dtS;
    const looking = this.talks.length > 0 || (this.nextS <= dt && this.retryS <= dt);
    const me = this.s.entities.get(this.s.entities.playerId);
    this.yielding = yieldByGame(this.s);
    if (this.yielding === null && looking) {
      // Whoever runs or drives hears nobody, so without a bubble there is no need to search the page. It is searched again soon after they slow down.
      if (this.talks.length === 0 && me && isPlace(me.position) && !this.isSlow(me)) {
        this.rest();
        this.calmS = Math.max(0, this.calmS - dt);
        this.retryS = RETRY_S;
        return;
      }
      if (this.page) this.yielding = yieldByPage();
    }
    if (this.yielding !== null) {
      this.silence();
      this.calmS = CALM_S;
      // A menu stops the clock of the game, and everybody's rest with it.
      if (this.yielding !== 'screen') this.rest();
      return;
    }
    this.rest();
    this.calmS = Math.max(0, this.calmS - dt);
    this.retryS = Math.max(0, this.retryS - dt);

    const due = this.nextS <= 0 && this.calmS <= 0 && this.retryS <= 0;
    if (this.talks.length === 0 && !due) return;
    if (!me || !isPlace(me.position) || !this.measure()) {
      this.silence();
      return;
    }
    const slow = this.isSlow(me);
    const others = this.others(me);
    const room = Math.max(0, MAX_BUBBLES - others.length);
    for (let i = this.talks.length - 1; i >= 0; i--) {
      const t = this.talks[i]!;
      t.ageS += dt;
      if (!slow) t.endS = Math.min(t.endS, t.ageS + FADE_OUT_S);
      if (i < this.talks.length - room || !this.follow(t, me, this.alpha, dt, others)) this.drop(i);
    }
    if (due && slow && this.talks.length < room) {
      this.retryS = RETRY_S;
      this.begin(me, this.alpha, others);
    }
    if (this.talks.length === 0) this.layer.rest();
  }

  /** Timers that go on whether or not somebody speaks. */
  private rest(): void {
    const dt = this.dtS;
    this.nextS = Math.max(0, this.nextS - dt);
    this.deedsS = Math.max(0, this.deedsS - dt);
    if (this.quiet.size > 0) this.quiet.forEach(this.restOne);
  }

  /** One function for all frames, so that none makes another. */
  private readonly restOne = (one: { left: number }, id: EntityId): void => {
    if (one.left <= this.dtS) this.quiet.delete(id);
    else one.left -= this.dtS;
  };

  private isSlow(me: Readonly<EntityState>): boolean {
    const v = (me.vehicle === null ? me : this.s.entities.get(me.vehicle) ?? me).velocity;
    // Squares, because Math.hypot makes an array in every call and this runs in every frame.
    return me.downedS <= 0 && v.x * v.x + v.z * v.z <= PLAYER_MAX_MPS * PLAYER_MAX_MPS;
  }

  /** Size of the window and the parts of it that belong to the interface. False without a usable size. */
  private measure(): boolean {
    const width = finite(globalThis.innerWidth, 0) || (this.page ? 0 : 1920);
    const height = finite(globalThis.innerHeight, 0) || (this.page ? 0 : 1080);
    if (width <= 0 || height <= 0) return false;
    const largeText = settings.now.largeText;
    const slips = this.s.hud.toasts.length > 0;
    const key = `${width}|${height}|${largeText}|${slips}`;
    if (key !== this.zonesFor) {
      // Widths are fixed when a bubble appears, so another window starts with none.
      if (width !== this.width) this.silence();
      this.zonesFor = key;
      this.width = width;
      this.height = height;
      this.font = fontPx(width);
      this.zones = hudZones(width, height, { largeText, slips });
    }
    return true;
  }

  /** Point of the screen, or null behind the camera and for broken numbers. */
  private project(x: number, y: number, z: number): Spot | null {
    const { camera } = this.s;
    this.v.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    if (!(this.v.z < -0.1)) return null;
    this.v.applyMatrix4(camera.projectionMatrix);
    if (!Number.isFinite(this.v.x + this.v.y)) return null;
    return { x: (this.v.x * 0.5 + 0.5) * this.width, y: (0.5 - this.v.y * 0.5) * this.height, front: Math.abs(this.v.x) };
  }

  /** Bubbles of other modules that can be seen now. They count towards the limit, and nothing is put on top of them. */
  private others(me: Readonly<EntityState>): { id: EntityId | null; box: Box }[] {
    const out: { id: EntityId | null; box: Box }[] = [];
    for (const b of otherBubbles(this.s)) {
      if (Math.hypot(b.at.x - me.position.x, b.at.z - me.position.z) > 32) continue;
      const p = this.project(b.at.x, b.at.y, b.at.z);
      if (!p || p.x < 0 || p.x > this.width || p.y < 0 || p.y > this.height) continue;
      // They have a name over the text and may break it into two lines.
      const size = sizeOf(b.text, this.font);
      out.push({ id: b.entityId, box: { left: p.x - size.width / 2, right: p.x + size.width / 2, top: p.y - 5 * this.font, bottom: p.y } });
    }
    return out;
  }

  /** Moves a bubble with its person. False when it has to go. */
  private follow(t: Talk, me: Readonly<EntityState>, alpha: number, dt: number, others: readonly { id: EntityId | null; box: Box }[]): boolean {
    const e = this.s.entities.get(t.id);
    if (!e || e.downedS > 0 || t.ageS >= t.endS || !this.s.entities.renderPose(t.id, alpha, this.pose)) return false;
    const p = this.pose.position;
    const away = Math.hypot(p.x - me.position.x, p.z - me.position.z);
    const range = Math.min(away - NEAR_M, FAR_M - away) / RANGE_FADE_M;
    const spot = this.project(p.x, p.y + t.liftM, p.z);
    if (!spot || !(range > 0)) return false;
    const box = boxAt(spot.x, spot.y, t.size, this.font);
    const edge = clearance(box, this.width, this.height, this.zones) / EDGE_FADE_PX;
    if (!(edge > 0) || others.some((o) => o.id === t.id || overlaps(o.box, box))) return false;
    for (const other of this.talks) if (other !== t && other.ageS > t.ageS && overlaps(other.box, box)) return false;

    t.sightS -= dt;
    if (t.sightS <= 0) {
      t.sightS = SIGHT_S;
      // Somebody who passes a post keeps talking; somebody who turns a corner does not.
      t.hiddenLooks = !this.isCovered(me, p.x, p.z) && this.inSight(t.id, p.x, p.y + t.liftM - HEAD_GAP_M, p.z) ? 0 : t.hiddenLooks + 1;
      if (t.hiddenLooks >= 2) t.endS = Math.min(t.endS, t.ageS + FADE_OUT_S);
    }
    t.box = box;
    t.opacity = smooth(t.ageS / FADE_IN_S) * smooth((t.endS - t.ageS) / FADE_OUT_S) * clamp01(edge) * clamp01(range);
    t.node?.place(box, t.opacity);
    return true;
  }

  /** Nothing solid between the camera and the head. People in between do not count. */
  private inSight(id: EntityId, x: number, y: number, z: number): boolean {
    const from = this.s.camera.position;
    const d = { x: x - from.x, y: y - from.y, z: z - from.z };
    const far = Math.hypot(d.x, d.y, d.z);
    if (!Number.isFinite(far) || far < 0.5) return false;
    const hit = this.s.physics.raycast({ x: from.x, y: from.y, z: from.z }, { x: d.x / far, y: d.y / far, z: d.z / far }, far, this.s.entities.playerId);
    return hit === null || hit.entity === id || hit.distance > far - 0.5 || (hit.entity !== null && kindOf(hit.entity) !== EntityKind.Vehicle);
  }

  /** Somebody straight behind the player cannot be seen, and the line would seem to be the player's. */
  private isCovered(me: Readonly<EntityState>, x: number, z: number): boolean {
    const from = this.s.camera.position;
    const px = me.position.x - from.x;
    const pz = me.position.z - from.z;
    const dx = x - from.x;
    const dz = z - from.z;
    const near = Math.hypot(px, pz);
    const far = Math.hypot(dx, dz);
    if (near < 0.5 || far <= near) return false;
    // Distance between the two lines of sight where the player stands.
    const aside = Math.abs(px * dz - pz * dx) / far;
    return px * dx + pz * dz > 0 && aside < (me.vehicle === null ? COVER_M : COVER_RIDE_M);
  }

  private flags(id: EntityId): number {
    const { sim } = this.s;
    const at = indexOf(id) * AGENT_WORDS;
    return sim.currU32[at + AgentWord.id] === id ? sim.currU32[at + AgentWord.flags]! : 0;
  }

  /** Somebody who can be spoken for, or null. */
  private consider(id: EntityId, me: Readonly<EntityState>, alpha: number): Somebody | null {
    const e = this.s.entities.get(id);
    if (!e || e.downedS > 0 || e.vehicle !== null || this.quiet.has(id) || this.talks.some((t) => t.id === id)) return null;
    if (NOT_TALKING.some((tag) => e.tags.has(tag)) || !(Math.hypot(e.velocity.x, e.velocity.z) <= PERSON_MAX_MPS)) return null;
    const flags = this.flags(id);
    if ((flags & (AgentFlag.Fleeing | AgentFlag.Downed)) !== 0 || !this.s.entities.renderPose(id, alpha, this.pose)) return null;
    const p = this.pose.position;
    const away = Math.hypot(p.x - me.position.x, p.z - me.position.z);
    if (!(away >= NEAR_M + RANGE_FADE_M && away <= FAR_M - RANGE_FADE_M) || !(Math.abs(p.y - me.position.y) <= LEVEL_M)) return null;
    const umbrella = (flags & AgentFlag.Umbrella) !== 0;
    const tall = ARCHETYPES[e.archetype as keyof typeof ARCHETYPES]?.size[2] ?? 1.7;
    const liftM = tall + HEAD_GAP_M + (umbrella ? UMBRELLA_M : 0);
    const spot = this.project(p.x, p.y + liftM, p.z);
    if (!spot || spot.front > FRONT || this.isCovered(me, p.x, p.z)) return null;
    // Rather close and rather in the middle, with a little chance.
    return { id, liftM, umbrella, student: e.archetype.startsWith('student'), x: p.x, z: p.z, spot, score: away / FAR_M + spot.front + this.rng() * 0.5 };
  }

  /** What the player is known for. A save that is missing, broken or out of reach means nothing. */
  private known(): Reputation {
    if (this.deedsS <= 0) {
      this.deedsS = DEEDS_EVERY_S;
      this.reputation = readReputation(this.s.save);
    }
    return this.reputation;
  }

  private begin(me: Readonly<EntityState>, alpha: number, others: readonly { id: EntityId | null; box: Box }[]): void {
    const { entities, environment, world } = this.s;
    entities.query(me.position.x, me.position.z, FAR_M, [EntityKind.Ped], this.near);
    const people: Somebody[] = [];
    for (const id of this.near) {
      if (others.some((o) => o.id === id)) continue;
      const one = this.consider(id, me, alpha);
      if (one) people.push(one);
    }
    people.sort((a, b) => a.score - b.score);
    // A few looks are enough. The next attempt follows shortly.
    for (const one of people.slice(0, 3)) {
      const e = entities.get(one.id)!;
      if (world.ground(one.x, one.z, e.position.y)?.surface === 'indoor') continue;
      if (!this.inSight(one.id, one.x, e.position.y + one.liftM - HEAD_GAP_M, one.z)) continue;
      const zone = banterZoneAt(one.x, one.z);
      const clockMinutes = finite(environment.clockMinutes, 720);
      const rain = finite(environment.rain, 0);
      const { deeds, fames } = this.known();
      const line = this.picker.pick({
        zone, clockMinutes, night: finite(environment.night, 0), rain,
        student: one.student, umbrella: one.umbrella, catAtHome: catAtHome(this.s),
        clear: environment.weather === 'clear', near: landmarksNear(one.x, one.z, this.sights), deeds,
        spots: spotsNear(one.x, one.z, this.spots), stage: stageAt(clockMinutes, { weather: environment.weather, rain }), fames,
        spotsV4: spotsNearV4(one.x, one.z, this.spotsV4), spotsV5: spotsNearV5(one.x, one.z, this.spotsV5),
      });
      if (!line) continue;
      const size = sizeOf(line.text, this.font);
      const box = boxAt(one.spot.x, one.spot.y, size, this.font);
      if (clearance(box, this.width, this.height, this.zones) < EDGE_FADE_PX) continue;
      if (others.some((o) => overlaps(o.box, box, APART_PX)) || this.talks.some((t) => overlaps(t.box, box, APART_PX))) continue;

      const node = this.page ? this.layer.add(line.text, size.width, this.font) : null;
      node?.place(box, 0);
      this.talks.push({ id: one.id, line, zone, liftM: one.liftM, size, node, ageS: 0, endS: SHOW_S, sightS: SIGHT_S, hiddenLooks: 0, opacity: 0, box });
      this.picker.remember(line);
      this.quiet.set(one.id, { left: SHOW_S + PERSON_COOLDOWN_S });
      this.nextS = this.gapS[0] + this.rng() * (this.gapS[1] - this.gapS[0]);
      this.shown++;
      return;
    }
  }

  private drop(i: number): void {
    this.talks.splice(i, 1)[0]?.node?.el.remove();
  }

  /** At once and without fading, because something else needs the attention. */
  private silence(): void {
    while (this.talks.length > 0) this.drop(this.talks.length - 1);
    this.layer.rest();
  }

  reset(seed: number): void {
    this.silence();
    this.quiet.clear();
    this.rng = numbers(this.seed ^ finite(seed, 0));
    this.picker.reset();
    this.nextS = FIRST_S;
    this.calmS = this.retryS = 0;
    this.reputation = UNKNOWN;
    this.deedsS = 0;
    this.yielding = null;
    this.shown = 0;
    this.lastFrameMs = 0;
  }

  dispose(): void {
    this.silence();
    this.quiet.clear();
    this.near.length = 0;
    this.layer.dispose();
  }
}

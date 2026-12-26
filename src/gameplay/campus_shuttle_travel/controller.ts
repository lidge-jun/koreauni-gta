import { campusAnimalsOf } from '../../actors/campus_animals/module.ts';
import { DOG_INTERACT_RADIUS_M } from '../../actors/campus_animals/types.ts';
import { cue } from '../../audio/cues.ts';
import type { Services } from '../../contracts/loop.ts';
import { campusCodexOf } from '../campus_codex/module.ts';
import { campusJobsOf } from '../campus_jobs/module.ts';
import { campusSportsOf } from '../campus_sports/module.ts';
import { directorOf } from '../dynamic_events/module.ts';
import type { Game } from '../game.ts';
import { gapTo } from '../kit.ts';
import type { Interactable, Marker } from '../kit.ts';
import { kuManagerOf } from '../ku_activities/module.ts';
import { npcInteractionsOf } from '../npc_interactions/module.ts';
import { worldInteractionsOf } from '../world_interactions/module.ts';
import { aimCamera } from './camera.ts';
import { ARRIVAL_LIFT_M, BOARD_RADIUS_M, CAMERA_NEAR_M, CARD_S, CELEBRATIONS, FLOOR_M, PROMPT, REVEAL_MAX_S, REVEAL_MIN_S, rideMinutes, RIDES_KEY, ridesOf, STOPS } from './catalog.ts';
import type { ShuttleStop } from './catalog.ts';
import type { ShuttleSynth } from './synth.ts';

/** Why nobody can board right now. */
export type Block = 'menu' | 'vehicle' | 'downed' | 'mission' | 'pursuit' | 'event' | 'layer' | 'indoors';

export interface MapPhase { readonly kind: 'map'; readonly at: ShuttleStop }
export interface RidePhase {
  readonly kind: 'ride';
  readonly from: ShuttleStop;
  readonly to: ShuttleStop;
  readonly minutes: number;
  /** Seconds since the choice. */
  t: number;
  /** Seconds since the player was moved, or null before that. */
  arrivedS: number | null;
}
export type Phase = MapPhase | RidePhase;

type Offers = { markers: Marker[]; actions: Interactable[] };

/** Height difference to the stop that still counts as the same pavement, metres. */
const STEP_M = 0.6;
/** Looking slightly down, as the camera does at the start of the game. */
const PITCH = -0.12;
/** Where the player gets off when something stands on the stop: ways round it at these distances, metres, all within reach of E. */
const BESIDE_M = [0.9, 1.5, 2.1, 2.7] as const;
const BESIDE_WAYS = 16;
/** Room for a standing person: a ball that rises from the shins to the head, metres. */
const BODY_M = 0.32, SHIN_M = 0.45, HEAD_M = 1.55;
/** Fills the place of E while the map is open, so that nobody nearby answers. It never reaches the screen. */
const BUSY = '셔틀 노선도 닫기';

/** The rules: who may board, where the ride goes and what it leaves behind. It belongs to one running Game. */
export class ShuttleController {
  readonly game: Game;
  readonly #s: Services;
  readonly #synth: ShuttleSynth;
  /** A drawer, the photo mode or another layer of the page has the attention. */
  readonly #layer: () => boolean;
  readonly #releaseBase: () => void;
  #releaseBusy: (() => void) | null = null;
  #releaseView: (() => void) | null = null;
  #phase: Phase | null = null;
  #held = false;

  constructor(s: Services, game: Game, synth: ShuttleSynth, layer: () => boolean) {
    this.#s = s;
    this.game = game;
    this.#synth = synth;
    this.#layer = layer;
    this.#releaseBase = this.#wrap((before) => {
      const base = before();
      return { markers: base.markers, actions: [...base.actions, ...this.#offers(base.actions)] };
    });
  }

  get phase(): Readonly<Phase> | null { return this.#phase; }
  get rides(): number { return ridesOf(this.game.g.progress[RIDES_KEY]); }

  /** The stop within reach of the player, on the same floor. */
  get here(): ShuttleStop | null {
    const { position: p } = this.game.body.me();
    return STOPS.find((q) => {
      if (gapTo(p, q.at) > BOARD_RADIUS_M) return false;
      const g = this.#s.world.ground(q.at[0], q.at[1]);
      return g !== null && Math.abs(g.y - p.y) <= FLOOR_M;
    }) ?? null;
  }

  /** null when the player may board: on foot, outdoors, and nothing else has the attention. */
  block(): Block | null {
    const s = this.#s, g = this.game, me = s.entities.get(s.entities.playerId);
    if (!me || s.hud.screen !== 'playing') return 'menu';
    if (me.vehicle !== null) return 'vehicle';
    if (me.downedS > 0) return 'downed';
    if (g.missions.running !== null || g.missions.result !== null || g.opening.running || g.perks.busy) return 'mission';
    const { state } = s.sim.pursuit;
    if (g.warning.level > 0 || state === 'chasing' || state === 'searching') return 'pursuit';
    const npc = npcInteractionsOf(s);
    if ((directorOf(s)?.current ?? null) !== null || (kuManagerOf(s)?.active ?? null) !== null || (campusJobsOf(s)?.jobs.routine ?? null) !== null || (campusSportsOf(s)?.active ?? null) !== null
      || (npc?.talk.activeSession ?? null) !== null || npc?.indoor.isKaraokeActive === true || worldInteractionsOf(s)?.seats.sitting === true) return 'event';
    if (campusCodexOf(s)?.api.isOpen === true || this.#layer()) return 'layer';
    const { x, y, z } = me.position, ground = s.world.ground(x, z, y + 0.5);
    return s.world.buildingAt(x, z) !== null || ground === null || ground.placeId !== null ? 'indoors' : null;
  }

  // ---- map

  open(stop: ShuttleStop): boolean {
    const { body } = this.game;
    if (this.#phase || body.frozen || this.block() !== null) return false;
    this.#hold();
    if (!this.#held) return false;
    this.#phase = { kind: 'map', at: stop };
    // The outermost layer while the map is open: E belongs to it.
    this.#releaseBusy = this.#wrap(() => this.#busyOffers());
    cue('open');
    return true;
  }

  close(): boolean {
    if (this.#phase?.kind !== 'map') return false;
    this.#end();
    cue('back');
    return true;
  }

  /** number: 1 to 6, as on the map. */
  choose(number: number): boolean {
    const p = this.#phase, to = STOPS[number - 1];
    if (p?.kind !== 'map' || !to) return false;
    if (to === p.at) { cue('miss'); return false; }
    this.#phase = { kind: 'ride', from: p.at, to, minutes: rideMinutes(p.at, to), t: 0, arrivedS: null };
    this.#synth.depart();
    return true;
  }

  // ---- ride

  tick(dt: number): void {
    const p = this.#phase, g = this.game;
    if (!p) return;
    // Behind a menu the rules stand still. A map that was open does not wait for the player to come back.
    if (g.stopped) { if (p.kind === 'map') this.#end(); return; }
    if (this.block() !== null && !(p.kind === 'ride' && p.arrivedS !== null)) { this.#end(); return; }
    // Standing still must not count as time in the air for the tricks of free play.
    g.sandbox.stunts.reset();
    if (p.kind === 'map') return;
    p.t += dt;
    if (p.arrivedS === null) {
      if (p.t >= CARD_S && !this.#move(p)) this.#end();
      return;
    }
    p.arrivedS += dt;
    const { position } = g.body.me(), cam = this.#s.camera.position, near = Math.hypot(cam.x - position.x, cam.z - position.z) <= CAMERA_NEAR_M;
    if ((p.arrivedS >= REVEAL_MIN_S && near) || p.arrivedS >= REVEAL_MAX_S) this.#end();
  }

  #move(p: RidePhase): boolean {
    const s = this.#s, g = this.game, { yaw } = p.to, at = this.#arrival(p.to);
    if (!at) {
      g.voice.toast('셔틀 운행 불가', p.to.name + ' 정류장에 내릴 자리가 없습니다. 잠시 후 다시 이용해 주세요.', 'bad', 5);
      return false;
    }
    const { x, z } = at;
    this.#held = false;
    // Body.place ends the hold, clears stumbles and wind and moves the physics body. Only the height above the ground is this module's own.
    g.body.place(x, z, yaw);
    g.body.character()?.teleport(at, yaw);
    s.entities.mutate(s.entities.playerId, 'physics', (e) => { e.position = { ...at }; e.yaw = yaw; e.velocity = { x: 0, y: 0, z: 0 }; });
    // From here on the ride has happened, whatever goes wrong with the rest: otherwise the next tick would begin it again.
    p.arrivedS = 0;
    this.#hold();
    this.#releaseView = aimCamera(s, yaw, PITCH);
    const now = s.environment.clockMinutes;
    if (Number.isFinite(now)) s.environment.setClock(now + p.minutes);
    const rides = (g.g.progress[RIDES_KEY] = this.rides + 1), party = CELEBRATIONS[rides];
    if (party) g.voice.toast(party.title, party.body, 'good', 6);
    this.#synth.arrive();
    // Last, because a full disk throws.
    g.save();
    return true;
  }

  /** The stop itself, or the nearest free paving around it when a vehicle stands there. Null when there is no room at all. */
  #arrival(stop: ShuttleStop): { x: number; y: number; z: number } | null {
    const s = this.#s, [sx, sz] = stop.at, level = s.world.ground(sx, sz)?.y;
    if (level === undefined || !Number.isFinite(level)) return null;
    const free = (x: number, z: number): { x: number; y: number; z: number } | null => {
      const g = s.world.ground(x, z);
      if (!g || g.placeId !== null || !(Math.abs(g.y - level) <= STEP_M) || g.surface === 'asphalt' || g.surface === 'water' || s.world.buildingAt(x, z) !== null) return null;
      const rise = HEAD_M - SHIN_M;
      return s.physics.sphereCast({ x, y: g.y + SHIN_M, z }, { x: 0, y: 1, z: 0 }, BODY_M, rise, s.entities.playerId) >= rise - 1e-3 ? { x, y: g.y + ARRIVAL_LIFT_M, z } : null;
    };
    const middle = free(sx, sz);
    if (middle) return middle;
    for (const r of BESIDE_M) for (let i = 0; i < BESIDE_WAYS; i++) {
      // First ahead, where the way is open, then by turns to both sides.
      const a = stop.yaw + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * ((2 * Math.PI) / BESIDE_WAYS), at = free(sx - Math.sin(a) * r, sz - Math.cos(a) * r);
      if (at) return at;
    }
    return null;
  }

  /** The frame after a ride has been drawn: a turn of the view that no camera has taken is dropped. */
  settleView(): void {
    this.#releaseView?.();
    this.#releaseView = null;
  }

  // ---- the HUD

  /** Before the player module reads E: with no prompt on screen it would get into a car that stands near. */
  input(): void {
    if (this.#phase) this.#s.hud.prompt = { key: 'E', text: BUSY };
  }
  /** After the Game has written the HUD. */
  resolve(): void {
    if (this.#phase && this.#s.hud.prompt?.text === BUSY) this.#s.hud.prompt = null;
  }

  dispose(): void {
    this.#end();
    this.settleView();
    this.#releaseBase();
  }

  // ---- parts

  #hold(): void {
    this.game.body.freeze();
    this.#held = this.game.body.frozen;
  }

  #end(): void {
    this.#phase = null;
    this.#releaseBusy?.();
    this.#releaseBusy = null;
    if (!this.#held) return;
    this.#held = false;
    const { body } = this.game;
    // Without a player there is nobody to let go, but the next one must not begin frozen.
    if (this.#s.entities.get(this.#s.entities.playerId)) body.unfreeze(); else body.frozen = false;
  }

  /** Puts a layer around sandbox.offers. Another module may wrap it again, so a layer that ends below others only passes through. */
  #wrap(layer: (before: () => Offers) => Offers): () => void {
    const { sandbox } = this.game, before = sandbox.offers;
    let on = true;
    const mine = (): Offers => (on ? layer(() => before.call(sandbox)) : before.call(sandbox));
    sandbox.offers = mine;
    return () => {
      on = false;
      if (sandbox.offers === mine) sandbox.offers = before;
    };
  }

  /** The stop steps back when anything else is offered on the same spot, or when a dog would answer the same key. */
  #offers(others: readonly Interactable[]): Interactable[] {
    const stop = this.here;
    if (!stop || this.block() !== null || this.game.body.frozen) return [];
    const { position: p } = this.game.body.me();
    if (others.some((a) => gapTo(p, a.at) < a.radius && a.text() !== null)) return [];
    if (campusAnimalsOf(this.#s)?.dogs().some((d) => Math.hypot(d.position.x - p.x, d.position.z - p.z) <= DOG_INTERACT_RADIUS_M)) return [];
    // The Game asks for less than the radius; the stop answers at the full three metres too.
    return [{ id: 'shuttle:' + stop.id, at: stop.at, radius: BOARD_RADIUS_M + 1e-6, text: () => PROMPT, act: () => { this.open(stop); } }];
  }

  #busyOffers(): Offers {
    const { x, z } = this.game.body.me().position;
    return { markers: [], actions: [{ id: 'shuttle:busy', at: [x, z], radius: 1, text: () => BUSY, act: () => { this.close(); } }] };
  }
}

/**
 * GameModule 'campus_viewpoints': five places on the campus with a sloped granite marker and a brass compass in the ground.
 * E at one of them shows the view: the camera rises above the trees and pans slowly over the campus, with one line of text below. Looking gives health back, and
 * the first visit to all five pays COMPLETE_REWARD_WON once.
 *
 * Register right after missionBeacons and before ui in src/app/modules.ts, see patches/w15_campus_viewpoints_wiring.patch. The prompt
 * depends on that place: src/gameplay, the animals and the other places write the prompt of a tick first and keep it.
 */
import { interactionsOf } from '../../actors/hero_interactions/types.ts';
import { Quaternion, Vector3 } from 'three/webgpu';
import type { PerspectiveCamera } from 'three/webgpu';
import { cue } from '../../audio/cues.ts';
import type { Action } from '../../contracts/input.ts';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { campusCodexOf } from '../../gameplay/campus_codex/module.ts';
import { campusJobsOf } from '../../gameplay/campus_jobs/module.ts';
import { campusSportsOf } from '../../gameplay/campus_sports/module.ts';
import { directorOf } from '../../gameplay/dynamic_events/module.ts';
import { Game } from '../../gameplay/game.ts';
import { kuManagerOf } from '../../gameplay/ku_activities/module.ts';
import { npcInteractionsOf } from '../../gameplay/npc_interactions/module.ts';
import { worldInteractionsOf } from '../../gameplay/world_interactions/module.ts';
import { ViewCard } from './card.ts';
import {
  ALL_SEEN, BACK_PROMPT, COMPLETE_REWARD_WON, COMPLETE_TITLE, HEAL, LEAVE_RADIUS_M, LOOK_PROMPT, MAX_HEALTH, MODULE_NAME, PAY_REASON, SEEN_KEY,
  VIEW_COUNT, countSeen, nearestView, seenMask, won,
} from './sites.ts';
import type { ViewSite } from './sites.ts';
import { ViewpointsSystem } from './system.ts';

/** Length of a view before it ends by itself, seconds. */
export const VIEW_S = 8;
export const BLEND_IN_S = 1.4;
export const BLEND_OUT_S = 1;
/** The view swings this far to both sides of the target, radians. */
export const SWEEP_RAD = (25 * Math.PI) / 180;
/** A key that was already held when the view began ends it only after this time, seconds. */
const HELD_GRACE_S = 0.45;
const TOAST_S = 5;
const REWARD_TOAST_S = 7;
const MOVES: readonly Action[] = ['moveForward', 'moveBack', 'moveLeft', 'moveRight'];
const UP = new Vector3(0, 1, 0);

const smooth = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};
/** Turn of the camera away from the target after t seconds: from one side to the other, slow at both ends. */
export const sweepAt = (t: number): number => SWEEP_RAD * Math.cos((Math.PI * Math.min(VIEW_S, Math.max(0, t))) / VIEW_S);

/**
 * Lays the view over the camera of the game. The camera module goes on placing the camera of the player in every frame, and apply() runs
 * after it, so once the weight is back at 0 the picture is exactly the one of the game. restore() puts it back at once.
 */
export class Panorama {
  readonly #camera: PerspectiveCamera;
  readonly #eye = new Vector3();
  readonly #middle = new Quaternion();
  /** Pose of the game, as last seen. */
  readonly #homeAt = new Vector3();
  readonly #homeTurn = new Quaternion();
  #homeFov = 60;
  /** Pose written last. When the camera still stands there, nobody has placed it since. */
  readonly #lastAt = new Vector3();
  readonly #lastTurn = new Quaternion();
  readonly #turn = new Quaternion();
  readonly #yaw = new Quaternion();
  #fov = 50;
  #on = false;

  constructor(camera: PerspectiveCamera) {
    this.#camera = camera;
  }

  get active(): boolean {
    return this.#on;
  }

  begin(site: ViewSite, footY: number): void {
    this.restore();
    this.#eye.set(site.x, footY + site.rise, site.z);
    const { x, y, z } = site.lookTarget;
    const pitch = Math.atan2(y - this.#eye.y, Math.hypot(x - site.x, z - site.z));
    this.#yaw.setFromAxisAngle(UP, site.yaw);
    this.#middle.set(Math.sin(pitch / 2), 0, 0, Math.cos(pitch / 2)).premultiply(this.#yaw);
    this.#fov = site.fov;
    this.#remember();
    this.#on = true;
  }

  #remember(): void {
    this.#homeAt.copy(this.#camera.position);
    this.#homeTurn.copy(this.#camera.quaternion);
    this.#homeFov = this.#camera.fov;
  }

  /** t: seconds since the view began. weight: 0 for the camera of the game, 1 for the view. */
  apply(t: number, weight: number): void {
    if (!this.#on) return;
    const c = this.#camera;
    if (!c.position.equals(this.#lastAt) || !c.quaternion.equals(this.#lastTurn)) this.#remember();
    this.#turn.copy(this.#middle).premultiply(this.#yaw.setFromAxisAngle(UP, sweepAt(t)));
    c.position.lerpVectors(this.#homeAt, this.#eye, weight);
    c.quaternion.slerpQuaternions(this.#homeTurn, this.#turn, weight);
    this.#lens(this.#homeFov + (this.#fov - this.#homeFov) * weight);
    c.updateMatrixWorld();
    this.#lastAt.copy(c.position);
    this.#lastTurn.copy(c.quaternion);
  }

  #lens(fov: number): void {
    if (this.#camera.fov === fov) return;
    this.#camera.fov = fov;
    this.#camera.updateProjectionMatrix();
  }

  /** Gives the camera back as the game had it. */
  restore(): void {
    if (!this.#on) return;
    this.#on = false;
    const c = this.#camera;
    // Somebody has placed the camera since the last picture. Only the lens is left to give back.
    if (c.position.equals(this.#lastAt) && c.quaternion.equals(this.#lastTurn)) {
      c.position.copy(this.#homeAt);
      c.quaternion.copy(this.#homeTurn);
    }
    this.#lens(this.#homeFov);
    c.updateMatrixWorld();
    this.#lastAt.set(Number.NaN, 0, 0);
  }
}

/** Notes the running Game of each Services on its first tick, as campus_boards and the modules of src/gameplay do. */
const games = new WeakMap<Services, Game>();
let noting = false;
function noteGames(): void {
  if (noting) return;
  noting = true;
  const prev = Game.prototype.script;
  Game.prototype.script = function (this: Game, c): void {
    if (games.get(this.s) !== this) games.set(this.s, this);
    prev.call(this, c);
  };
}

/** Read only, in window.__campusViewpoints. */
export interface CampusViewpointsApi {
  readonly seenCount: number;
  readonly totalCount: number;
  /** The view on the screen, or null. */
  readonly activeId: string | null;
}
declare global {
  interface Window {
    __campusViewpoints?: CampusViewpointsApi;
  }
}

export interface LookResult {
  /** True when this view had not been seen before. */
  readonly fresh: boolean;
  /** Health that really came back. */
  readonly healed: number;
  readonly count: number;
  /** Won that arrived, 0 unless this was the last of the five. */
  readonly rewardWon: number;
}

export interface CampusViewpointsOptions {
  /** Keeps the caption off the page. */
  readonly headless?: boolean;
}

export interface CampusViewpointsModule extends GameModule {
  readonly system: ViewpointsSystem | null;
  /** The viewpoint within reach, as of this tick. */
  readonly near: ViewSite | null;
  /** The view on the screen, until the camera is back. */
  readonly active: ViewSite | null;
  /** Set of views that have been seen. */
  readonly seen: number;
  readonly last: LookResult | null;
  readonly api: CampusViewpointsApi;
}

/** Photo mode, or a notice of campus_boards on the page. */
const viewTaken = (): boolean =>
  typeof document !== 'undefined' && typeof document.querySelector === 'function'
  && document.querySelector('#ui.pa-photo-active, #ui .ui.shooting, .cb-root .cb-card') !== null;

/** Health, bit and, after the fifth view, the reward. All of it goes into the same save, so the reward comes exactly once. */
function look(game: Game, site: ViewSite): LookResult {
  let healed = 0;
  game.s.entities.mutate(game.s.entities.playerId, 'script', (e) => {
    const had = Number.isFinite(e.health) ? e.health : 0;
    const most = Number.isFinite(e.maxHealth) ? Math.min(MAX_HEALTH, e.maxHealth) : MAX_HEALTH;
    e.health = Math.max(had, Math.min(most, had + HEAL));
    healed = e.health - had;
  });
  const before = seenMask(game.g.progress[SEEN_KEY]);
  const after = before | (1 << site.index);
  const fresh = after !== before;
  const count = countSeen(after);
  let rewardWon = 0;
  if (fresh) {
    game.g.progress[SEEN_KEY] = after;
    if (after === ALL_SEEN) {
      const had = game.g.money;
      game.pay(COMPLETE_REWARD_WON, PAY_REASON);
      rewardWon = game.g.money - had;
    }
  }
  const health = Math.round(healed) > 0 ? '체력 +' + Math.round(healed) : '체력은 이미 가득합니다';
  game.voice.toast('캠퍼스 풍경 ' + count + '/' + VIEW_COUNT, health, 'good', TOAST_S);
  if (fresh && after === ALL_SEEN) {
    game.voice.toast(COMPLETE_TITLE, '전망 명소 ' + VIEW_COUNT + '곳을 모두 감상했습니다. 산책 보상 +' + won(rewardWon), 'good', REWARD_TOAST_S);
  }
  game.save();
  return { fresh, healed, count, rewardWon };
}

export function createCampusViewpoints(s: Services, options: CampusViewpointsOptions = {}): CampusViewpointsModule {
  noteGames();
  const card = new ViewCard(options.headless ?? false);
  let system: ViewpointsSystem | null = null;
  let panorama: Panorama | null = null;
  let near: ViewSite | null = null;
  let active: ViewSite | null = null;
  let last: LookResult | null = null;
  /** Seconds since the view began, and since it began to end. */
  let ageS = 0;
  let leavingS = -1;
  /** Weight of the view when it began to end. */
  let leftAt = 1;
  /** The prompt this module put on the screen. E counts only while it is still there. */
  let mine: Services['hud']['prompt'] = null;
  let off: (() => void)[] = [];

  const api: CampusViewpointsApi = Object.freeze({
    get seenCount() { return countSeen(seenMask(games.get(s)?.g.progress[SEEN_KEY])); },
    get totalCount() { return VIEW_COUNT; },
    get activeId() { return active?.id ?? null; },
  });

  /** The running Game while the player is on foot, awake and has nothing else going on. */
  const freeGame = (): Game | null => {
    const game = games.get(s);
    const me = s.entities.get(s.entities.playerId);
    if (!game || !me || s.hud.screen !== 'playing' || me.vehicle !== null || me.downedS > 0) return null;
    if (s.hud.timer !== null || s.hud.warning > 0 || s.sim.pursuit.state === 'chasing' || s.sim.pursuit.state === 'searching') return null;
    if (game.stopped || game.missions.running !== null || game.missions.result !== null || game.opening.running || game.perks.busy) return null;
    if (directorOf(s)?.current || kuManagerOf(s)?.active || worldInteractionsOf(s)?.seats.sitting) return null;
    if (campusJobsOf(s)?.jobs.routine || campusSportsOf(s)?.active) return null;
    const people = npcInteractionsOf(s);
    if (people && (people.talk.activeSession !== null || people.indoor.isKaraokeActive)) return null;
    return campusCodexOf(s)?.api.isOpen || viewTaken() ? null : game;
  };

  const weightAt = (extraS: number): number =>
    leavingS < 0 ? smooth((ageS + extraS) / BLEND_IN_S) : leftAt * (1 - smooth((leavingS + extraS) / BLEND_OUT_S));

  /** Ends the view at once and leaves nothing behind. */
  const cut = (): void => {
    active = null;
    ageS = 0;
    leavingS = -1;
    card.hide();
    panorama?.restore();
  };
  /** Lets the camera glide back. */
  const leave = (): void => {
    if (!active || leavingS >= 0) return;
    leftAt = weightAt(0);
    leavingS = 0;
    card.fade();
    cue('back');
  };
  const start = (game: Game, site: ViewSite): void => {
    last = look(game, site);
    active = site;
    ageS = 0;
    leavingS = -1;
    panorama!.begin(site, system!.footY(site));
    card.show(site);
    cue(last.rewardWon > 0 ? 'receipt' : 'relief');
  };

  const pressedMove = (): boolean => {
    for (let i = 0; i < MOVES.length; i++) if (s.input.pressed(MOVES[i]!) || (ageS > HELD_GRACE_S && s.input.value(MOVES[i]!) > 0.1)) return true;
    return false;
  };

  /** Escape ends the view first. The game would open its menu otherwise. */
  const onKey = (e: KeyboardEvent): void => {
    if (e.code !== 'Escape' || !active || s.hud.screen !== 'playing') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) leave();
  };
  /**
   * While the mouse steers the view, the browser keeps Escape for itself and only takes the mouse away, which src/ui answers with the menu.
   * A window that has lost the focus is left to src/ui.
   */
  const onPointer = (e: Event): void => {
    if (!active || s.hud.screen !== 'playing' || document.pointerLockElement !== null || !document.hasFocus()) return;
    e.stopImmediatePropagation();
    leave();
  };
  /** The camera of the player waits where it was, so that the way back leads to the same picture. */
  const onMouse = (e: MouseEvent): void => {
    if (active && s.hud.screen === 'playing') e.stopImmediatePropagation();
  };
  const listen = (): void => {
    if (options.headless || typeof window === 'undefined' || typeof document === 'undefined') return;
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousemove', onMouse, true);
    document.addEventListener('pointerlockchange', onPointer, true);
    off.push(() => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousemove', onMouse, true);
      document.removeEventListener('pointerlockchange', onPointer, true);
    });
  };

  const forget = (): void => {
    cut();
    near = null;
    last = null;
    mine = null;
  };

  return {
    name: MODULE_NAME,
    get system() { return system; },
    get near() { return near; },
    get active() { return active; },
    get seen() { return seenMask(games.get(s)?.g.progress[SEEN_KEY]); },
    get last() { return last; },
    api,
    async init() {
      if (system) return;
      system = new ViewpointsSystem(s);
      panorama = new Panorama(s.camera);
      listen();
      if (typeof window !== 'undefined') window.__campusViewpoints = api;
    },
    tick: {
      script({ dt }) {
        if (!system) return;
        const game = freeGame();
        const at = s.entities.get(s.entities.playerId)?.position;
        const pressed = s.input.pressed('interact');
        if (active) {
          near = null;
          if (!game || !at) { cut(); return; }
          ageS += dt;
          if (leavingS >= 0) {
            leavingS += dt;
            if (leavingS >= BLEND_OUT_S) cut();
          } else if (pressed || ageS >= VIEW_S || pressedMove() || !(Math.hypot(at.x - active.x, at.z - active.z) <= LEAVE_RADIUS_M)) leave();
          return;
        }
        const offered = near;
        near = game && at ? nearestView(at, (site) => system!.footY(site)) : null;
        // Who else owns the prompt also owns the key.
        if (!game || !near || near !== offered || mine === null || s.hud.prompt !== mine || !pressed) return;
        start(game, near);
        interactionsOf(s)?.play('photoPose');
      },
      resolve() {
        mine = null;
        if (s.hud.screen !== 'playing' || s.hud.prompt !== null) return;
        if (active) mine = { key: 'E', text: BACK_PROMPT };
        else if (near) mine = { key: 'E', text: LOOK_PROMPT };
        s.hud.prompt = mine;
      },
    },
    frame: {
      /** After the camera module has placed the camera of the player. */
      stream({ frameDt, alpha }) {
        // The rules stand still behind a menu, so the view has to end here.
        if (active && (s.hud.screen !== 'playing' || viewTaken())) cut();
        if (active) {
          const extra = Math.min(1, Math.max(0, alpha)) * Math.min(1 / 60, Math.max(0, frameDt));
          panorama?.apply(ageS + extra, weightAt(extra));
        }
        system?.update();
      },
    },
    reset() {
      forget();
      games.delete(s);
    },
    dispose() {
      forget();
      games.delete(s);
      for (const f of off) f();
      off = [];
      system?.dispose();
      system = null;
      panorama = null;
      if (typeof window !== 'undefined' && window.__campusViewpoints === api) delete window.__campusViewpoints;
    },
  };
}

export const createModule: ModuleFactory = (s) => createCampusViewpoints(s);

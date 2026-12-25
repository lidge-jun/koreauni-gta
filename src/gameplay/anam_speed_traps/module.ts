import { cue } from '../../audio/cues.ts';
import { ARCHETYPES } from '../../contracts/archetypes.ts';
import type { EntityId } from '../../contracts/entity.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { campusJobsOf } from '../campus_jobs/module.ts';
import { directorOf } from '../dynamic_events/module.ts';
import { Game } from '../game.ts';
import { kuManagerOf } from '../ku_activities/module.ts';
import { SpeedCard, textOf, won } from './card.ts';
import { COMPLETE_TITLE, COOLDOWN_S, MODULE_NAME, SPEED_TRAPS, tenthsOf, TOTAL_STARS, TRAP_COUNT } from './catalog.ts';
import { crossesGate, GATE_HEIGHT_M } from './gate.ts';
import { TrapLedger } from './ledger.ts';
import type { PassReceipt } from './ledger.ts';
import { TrapVisuals } from './visuals.ts';

/** Notes the running Game of each Services on its first tick, as tiger_badges and the other gameplay modules do. */
const games = new WeakMap<Services, Game>();
let noting = false;
function noteGames(): void {
  if (noting) return;
  noting = true;
  const { script } = Game.prototype;
  Game.prototype.script = function (this: Game, c): void {
    if (games.get(this.s) !== this) games.set(this.s, this);
    script.call(this, c);
  };
}

export interface SpeedTrapSnapshot {
  readonly traps: readonly {
    readonly id: string;
    readonly name: string;
    /** 0 without a record. */
    readonly bestKmh: number;
    readonly stars: number;
    readonly starsKmh: readonly [number, number, number];
  }[];
  readonly totalStars: number;
  readonly maxStars: number;
  readonly complete: boolean;
}

/** Read-only view: window.__anamSpeedTraps. */
export interface AnamSpeedTrapsAPI {
  snapshot(): SpeedTrapSnapshot;
}

declare global {
  interface Window {
    __anamSpeedTraps?: AnamSpeedTrapsAPI;
  }
}

/** Why a pass does not count. */
export type Block = 'menu' | 'photo' | 'downed' | 'mission' | 'timer' | 'pursuit';

export interface AnamSpeedTrapsModule extends GameModule {
  readonly api: AnamSpeedTrapsAPI;
  readonly card: SpeedCard;
  /** Null before init and after dispose. */
  readonly visuals: TrapVisuals | null;
  /** The latest pass that counted. */
  readonly receipt: PassReceipt | null;
  /** Null when a pass would count now. */
  blocked(): Block | null;
}

/** Both photo modes run while hud.screen still says 'playing'. */
const PHOTO = '#ui.pa-photo-active, .ui.shooting';
const photoOpen = (): boolean => typeof document !== 'undefined' && typeof document.querySelector === 'function' && document.querySelector(PHOTO) !== null;

/** GameModule 'anam_speed_traps': six speed cameras with stars, records and rewards. Register it right after npcInteractions in src/app/modules.ts. */
export function createAnamSpeedTraps(s: Services): AnamSpeedTrapsModule {
  noteGames();
  const ledger = new TrapLedger(s);
  const card = new SpeedCard();
  const waitS = new Float64Array(TRAP_COUNT);
  let visuals: TrapVisuals | null = null;
  let receipt: PassReceipt | null = null;
  /** Vehicle of the last tick and where it was. */
  let last: { id: EntityId; x: number; z: number } | null = null;

  const forget = (): void => {
    last = null;
    receipt = null;
    waitS.fill(0);
    card.hide();
    visuals?.settle();
  };

  const blocked = (): Block | null => {
    const game = games.get(s);
    const me = s.entities.get(s.entities.playerId);
    if (!game || !me || s.hud.screen !== 'playing') return 'menu';
    if (photoOpen()) return 'photo';
    if (me.downedS > 0) return 'downed';
    if (game.missions.running !== null || game.missions.view || game.opening.running || game.opening.view || game.perks.busy) return 'mission';
    if (directorOf(s)?.current || kuManagerOf(s)?.active || campusJobsOf(s)?.jobs.routine) return 'mission';
    if (s.hud.timer !== null) return 'timer';
    const { state } = s.sim.pursuit;
    return game.warning.level > 0 || state === 'chasing' || state === 'searching' ? 'pursuit' : null;
  };

  /** The car or motorcycle under the player. Kick scooters, animals and chairs do not count. */
  const ride = () => {
    const seat = s.entities.get(s.entities.playerId)?.vehicle ?? null;
    const v = seat === null ? null : s.entities.get(seat);
    return v && v.kind === EntityKind.Vehicle && v.archetype !== 'kickboard' && v.archetype in ARCHETYPES ? v : null;
  };

  const pass = (index: number, tenths: number): void => {
    const game = games.get(s)!;
    ledger.attach(game);
    const r = ledger.record(index, tenths);
    if (!r) return;
    receipt = r;
    waitS[index] = COOLDOWN_S;
    visuals?.flash(index);
    card.show(textOf(r));
    // Shutter, then the whine of the flash. The interface adds the sound of money by itself.
    cue('shutter');
    cue('snap');
    if (r.bonusWon > 0) game.voice.toast(COMPLETE_TITLE, '단속 카메라 6곳에서 모두 별 3개를 받았습니다. 보너스 +' + won(r.bonusWon), 'good', 9);
  };

  const api: AnamSpeedTrapsAPI = Object.freeze({
    snapshot: () => ({
      traps: SPEED_TRAPS.map(({ id, name, starsKmh }, i) => ({ id, name, bestKmh: ledger.best(i) / 10, stars: ledger.stars(i), starsKmh: [...starsKmh] as [number, number, number] })),
      totalStars: ledger.totalStars,
      maxStars: TOTAL_STARS,
      complete: ledger.complete,
    }),
  });

  return {
    name: MODULE_NAME,
    api,
    card,
    blocked,
    get visuals() { return visuals; },
    get receipt() { return receipt; },
    async init() {
      if (visuals) return;
      ledger.reset();
      visuals = new TrapVisuals(s);
      forget();
      card.mount();
      if (typeof window !== 'undefined') window.__anamSpeedTraps = api;
    },
    tick: {
      // Physics has moved the vehicle by now, so place and speed belong to the same tick.
      resolve({ dt }) {
        if (!visuals) return;
        const game = games.get(s);
        // Behind the title the Game has not read its save yet.
        if (game && s.hud.screen !== 'title') ledger.attach(game);
        if (s.hud.screen === 'playing') for (let i = 0; i < TRAP_COUNT; i++) waitS[i] = Math.max(0, waitS[i]! - dt);

        const v = ride();
        const before = last;
        last = null;
        if (!v) return;
        const { x, y, z } = v.position;
        const tenths = tenthsOf(Math.hypot(v.velocity.x, v.velocity.z));
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || tenths === null) return;
        last = { id: v.id, x, z };
        if (!before || before.id !== v.id) return;
        const index = SPEED_TRAPS.findIndex((t) => crossesGate(t, before.x, before.z, x, z));
        if (index < 0 || waitS[index]! > 0) return;
        const [gx, gz] = SPEED_TRAPS[index]!.at;
        const ground = s.world.ground(gx, gz);
        if (!ground || Math.abs(y - ground.y) > GATE_HEIGHT_M || blocked() !== null) return;
        pass(index, tenths);
      },
    },
    frame: {
      animate({ frameDt }) { visuals?.update(frameDt, s.camera.position.x, s.camera.position.z); },
      ui({ frameDt }) { if (card.shown) card.update(frameDt, s.hud.screen !== 'playing' || photoOpen()); },
    },
    reset() {
      if (!visuals) return;
      ledger.reset();
      forget();
    },
    dispose() {
      visuals?.dispose();
      visuals = null;
      last = null;
      receipt = null;
      waitS.fill(0);
      card.dispose();
      if (typeof window !== 'undefined' && window.__anamSpeedTraps === api) delete window.__anamSpeedTraps;
    },
  };
}

export const createModule: ModuleFactory = (s) => createAnamSpeedTraps(s);

import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { Game } from '../game.ts';
import { CIRCUITS, COMPLETE_TITLE, MODULE_NAME, TOTAL_STARS } from './catalog.ts';
import type { CircuitId, Stars } from './catalog.ts';
import { CircuitController, CircuitLedger, hookDrift } from './controller.ts';
import type { Block, CancelReason, CircuitReceipt, Notice, Race } from './controller.ts';
import { CircuitGates } from './gates.ts';
import { CircuitHud } from './hud.ts';

/** Notes the running Game of each Services on its first tick, as anam_drift_zones and the other gameplay modules do. */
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

export interface AnamStreetCircuitsOptions {
  /** No page elements. */
  readonly headless?: boolean;
}

export interface StreetCircuitsSnapshot {
  readonly circuits: readonly {
    readonly id: CircuitId; readonly name: string; readonly place: string; readonly lengthM: number;
    /** Tenths of a second, or null. */ readonly best: number | null;
    readonly stars: Stars;
    /** Slowest seconds for one, two and three stars. */ readonly starsS: readonly [number, number, number];
  }[];
  readonly totalStars: number;
  readonly maxStars: number;
  /** Won that all circuits together have paid. */
  readonly earned: number;
  /** '안암 스트리트 레이서' once all twelve stars were earned, else null. */
  readonly title: string | null;
}
/** Read-only view: window.__anamStreetCircuits. */
export interface AnamStreetCircuitsAPI { snapshot(): StreetCircuitsSnapshot }

declare global {
  interface Window { __anamStreetCircuits?: AnamStreetCircuitsAPI }
}

export interface AnamStreetCircuitsLive {
  readonly api: AnamStreetCircuitsAPI;
  /** The race that is under way. Other activities can ask for it before they begin. */
  readonly race: Readonly<Race> | null;
  /** The last result, as long as it is on screen. */
  readonly receipt: CircuitReceipt | null;
  readonly notice: Notice | null;
  readonly lastCancel: CancelReason | null;
  /** Null before the first tick of a game and after dispose. */
  readonly controller: CircuitController | null;
  readonly gates: CircuitGates;
  readonly hud: CircuitHud;
  /** The reason why no race can start, or null. */
  blocked(): Block | null;
}
const running = new WeakMap<Services, AnamStreetCircuitsLive>();
/** The running module, for other modules, tests and tools. */
export const anamStreetCircuitsOf = (s: Services): AnamStreetCircuitsLive | null => running.get(s) ?? null;

/** The drawer of phone_apps, its photo mode and the camera of the phone. All of them run while hud.screen still says 'playing'. */
const LAYERS = '.pa-photo-active, .pa-drawer.on, .ui.shooting';
const pageHasLayer = (): boolean => typeof document !== 'undefined' && typeof document.querySelector === 'function' && document.querySelector(LAYERS) !== null;

/** GameModule 'anam_street_circuits': four time trials for cars with checkpoints, stars and best times. Register it right after anamDriftZones in src/app/modules.ts. */
export function createAnamStreetCircuits(s: Services, options: AnamStreetCircuitsOptions = {}): GameModule {
  noteGames();
  const ledger = new CircuitLedger(s);
  let live: AnamStreetCircuitsLive | null = null;
  let controller: CircuitController | null = null;
  let offDrift: (() => void) | null = null;

  const api: AnamStreetCircuitsAPI = Object.freeze({
    snapshot: () => ({
      circuits: CIRCUITS.map((c) => ({ id: c.id, name: c.name, place: c.place, lengthM: c.lengthM, best: ledger.best(c), stars: ledger.stars(c), starsS: [...c.starsS] as [number, number, number] })),
      totalStars: ledger.totalStars, maxStars: TOTAL_STARS, earned: ledger.earned, title: ledger.crowned ? COMPLETE_TITLE : null,
    }),
  });
  const leave = (): void => {
    controller?.dispose();
    controller = null;
    live?.hud.clear();
  };

  return {
    name: MODULE_NAME,
    async init() {
      if (live) return;
      ledger.reset();
      offDrift = hookDrift();
      const gates = new CircuitGates(s), hud = new CircuitHud(options.headless);
      live = {
        api, gates, hud,
        get race() { return controller?.race ?? null; },
        get receipt() { return controller?.receipt ?? null; },
        get notice() { return controller?.notice ?? null; },
        get lastCancel() { return controller?.lastCancel ?? null; },
        get controller() { return controller; },
        blocked: () => (controller ? controller.block() : 'menu'),
      };
      running.set(s, live);
      if (typeof window !== 'undefined') window.__anamStreetCircuits = api;
    },
    tick: {
      script() {
        const game = games.get(s);
        // Behind the title the Game has not read its save yet.
        if (!live || !game || s.hud.screen === 'title' || !s.entities.get(s.entities.playerId)) return;
        if (controller?.game !== game) {
          leave();
          ledger.attach(game);
          controller = new CircuitController(s, game, ledger, pageHasLayer);
        }
        controller.script();
      },
      sim() { controller?.hold(); },
      resolve({ dt }) { controller?.resolve(dt); },
    },
    frame: {
      animate(frame) { live?.gates.update(frame, s.camera.position, controller?.race ?? null); },
      ui(frame) {
        if (!live) return;
        const race = controller?.race ?? null, receipt = controller?.receipt ?? null, notice = controller?.notice ?? null;
        live.hud.frame(frame, race, receipt, notice, s.hud.screen === 'playing' && ((race === null && receipt === null && notice === null) || !pageHasLayer()));
      },
    },
    reset() {
      if (!live) return;
      leave();
      ledger.reset();
      games.delete(s);
    },
    dispose() {
      leave();
      live?.hud.dispose();
      live?.gates.dispose();
      offDrift?.();
      offDrift = null;
      if (live && running.get(s) === live) running.delete(s);
      live = null;
      if (typeof window !== 'undefined' && window.__anamStreetCircuits === api) delete window.__anamStreetCircuits;
    },
  };
}

export const createModule: ModuleFactory = (s) => createAnamStreetCircuits(s);

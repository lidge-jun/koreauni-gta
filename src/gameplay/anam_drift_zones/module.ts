import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { Game } from '../game.ts';
import { COMPLETE_TITLE, DRIFT_ZONES, MODULE_NAME, TOTAL_STARS } from './catalog.ts';
import type { Stars, ZoneId } from './catalog.ts';
import { DriftController } from './controller.ts';
import type { Block, CancelReason, Run } from './controller.ts';
import { DriftLedger } from './ledger.ts';
import type { DriftReceipt } from './ledger.ts';
import { DriftSynth } from './synth.ts';
import type { SynthAudioContext } from './synth.ts';
import { DriftView } from './view.ts';
import { GateVisuals } from './visuals.ts';

/** Notes the running Game of each Services on its first tick, as anam_speed_traps and the other gameplay modules do. */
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

export interface AnamDriftZonesOptions {
  /** No page elements. */
  readonly headless?: boolean;
  /** For tests. Null is silence. */
  readonly audioContext?: SynthAudioContext | null;
}

export interface DriftZonesSnapshot {
  readonly zones: readonly { readonly id: ZoneId; readonly name: string; readonly place: string; /** 0 without a record. */ readonly best: number; readonly stars: Stars; readonly goals: readonly [number, number, number] }[];
  readonly totalStars: number;
  readonly maxStars: number;
  /** '안암 드리프트 킹' once all twelve stars were earned, else null. */
  readonly title: string | null;
}
/** Read-only view: window.__anamDriftZones. */
export interface AnamDriftZonesAPI { snapshot(): DriftZonesSnapshot }

declare global {
  interface Window { __anamDriftZones?: AnamDriftZonesAPI }
}

export interface AnamDriftZonesModule extends GameModule {
  readonly api: AnamDriftZonesAPI;
  readonly run: Readonly<Run> | null;
  /** The last result, as long as it is on screen. */
  readonly receipt: DriftReceipt | null;
  readonly lastCancel: CancelReason | null;
  /** Null before the first tick of a game and after dispose. */
  readonly controller: DriftController | null;
  /** Null before init and after dispose. */
  readonly visuals: GateVisuals | null;
  readonly view: DriftView | null;
  /** The reason why no run can start, or null. */
  blocked(): Block | null;
}

/** The drawer of phone_apps, its photo mode and the camera of the phone. All of them run while hud.screen still says 'playing'. */
const LAYERS = '.pa-photo-active, .pa-drawer.on, .ui.shooting';
const pageHasLayer = (): boolean => typeof document !== 'undefined' && typeof document.querySelector === 'function' && document.querySelector(LAYERS) !== null;

/** GameModule 'anam_drift_zones': four drift courses with a live score, stars and records. Register it right after anamSpeedTraps in src/app/modules.ts. */
export function createAnamDriftZones(s: Services, options: AnamDriftZonesOptions = {}): AnamDriftZonesModule {
  noteGames();
  const ledger = new DriftLedger(s);
  let live: { readonly synth: DriftSynth; readonly visuals: GateVisuals; readonly view: DriftView } | null = null;
  let controller: DriftController | null = null;

  const leave = (): void => {
    controller?.dispose();
    controller = null;
    live?.view.clear();
  };
  const api: AnamDriftZonesAPI = Object.freeze({
    snapshot: () => ({
      zones: DRIFT_ZONES.map((q) => ({ id: q.id, name: q.name, place: q.place, best: ledger.best(q), stars: ledger.stars(q), goals: [...q.goals] as [number, number, number] })),
      totalStars: ledger.totalStars, maxStars: TOTAL_STARS, title: ledger.crowned ? COMPLETE_TITLE : null,
    }),
  });

  return {
    name: MODULE_NAME,
    api,
    get run() { return controller?.run ?? null; },
    get receipt() { return controller?.receipt ?? null; },
    get lastCancel() { return controller?.lastCancel ?? null; },
    get controller() { return controller; },
    get visuals() { return live?.visuals ?? null; },
    get view() { return live?.view ?? null; },
    blocked: () => (controller ? controller.block() : 'menu'),
    async init() {
      if (live) return;
      ledger.reset();
      live = { synth: new DriftSynth(options.audioContext), visuals: new GateVisuals(s), view: new DriftView(options.headless ?? false) };
      if (typeof window !== 'undefined') window.__anamDriftZones = api;
    },
    tick: {
      resolve({ dt }) {
        const game = games.get(s);
        // Behind the title the Game has not read its save yet.
        if (!live || !game || s.hud.screen === 'title' || !s.entities.get(s.entities.playerId)) return;
        if (controller?.game !== game) {
          leave();
          ledger.attach(game);
          controller = new DriftController(s, game, ledger, live.synth, pageHasLayer);
        }
        controller.tick(dt);
      },
    },
    frame: {
      animate() { live?.visuals.update(s.camera.position, controller?.run ?? null); },
      ui({ frameDt }) {
        if (!live) return;
        const run = controller?.run ?? null, receipt = controller?.receipt ?? null;
        live.view.frame(frameDt, run, controller?.meter ?? null, receipt, s.hud.screen === 'playing' && ((run === null && receipt === null) || !pageHasLayer()));
      },
    },
    reset() {
      if (!live) return;
      leave();
      ledger.reset();
    },
    dispose() {
      leave();
      live?.view.dispose();
      live?.visuals.dispose();
      live?.synth.dispose();
      live = null;
      if (typeof window !== 'undefined' && window.__anamDriftZones === api) delete window.__anamDriftZones;
    },
  };
}

export const createModule: ModuleFactory = (s) => createAnamDriftZones(s);

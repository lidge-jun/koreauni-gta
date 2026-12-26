import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { Game } from '../game.ts';
import { COMPLETE_TITLE, JUMP_COUNT, MODULE_NAME, STUNT_JUMPS } from './catalog.ts';
import type { JumpId } from './catalog.ts';
import { StuntController } from './controller.ts';
import type { Block, CancelReason, Flight } from './controller.ts';
import { StuntLedger } from './ledger.ts';
import type { StuntReceipt } from './ledger.ts';
import { RampSet } from './mesh.ts';
import { rampOf } from './ramp.ts';
import { StuntSynth } from './synth.ts';
import type { SynthAudioContext } from './synth.ts';
import { StuntView } from './view.ts';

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

export interface AnamStuntJumpsOptions {
  /** No page elements. */
  readonly headless?: boolean;
  /** For tests. Null is silence. */
  readonly audioContext?: SynthAudioContext | null;
}

export interface StuntJumpsSnapshot {
  readonly jumps: readonly { readonly id: JumpId; readonly name: string; readonly place: string; readonly x: number; readonly z: number; readonly headingDeg: number; readonly goalM: number; /** Metres, 0 without a record. */ readonly bestM: number; readonly cleared: boolean }[];
  readonly cleared: number;
  readonly total: number;
  readonly fame: number;
  /** '안암 스턴트 마스터' once all eight ramps were cleared, else null. */
  readonly title: string | null;
}
/** Read-only view: window.__anamStuntJumps. */
export interface AnamStuntJumpsAPI { snapshot(): StuntJumpsSnapshot }

declare global {
  interface Window { __anamStuntJumps?: AnamStuntJumpsAPI }
}

export interface AnamStuntJumpsModule extends GameModule {
  readonly api: AnamStuntJumpsAPI;
  readonly flight: Readonly<Flight> | null;
  /** The last result, as long as it is on screen. */
  readonly receipt: StuntReceipt | null;
  readonly lastCancel: CancelReason | null;
  /** Null before the first tick of a game and after dispose. */
  readonly controller: StuntController | null;
  /** Null before init and after dispose. */
  readonly visuals: RampSet | null;
  readonly view: StuntView | null;
  /** The reason why no jump can count, or null. */
  blocked(): Block | null;
}

/** The drawer of phone_apps, its photo mode and the camera of the phone. All of them run while hud.screen still says 'playing'. */
const LAYERS = '.pa-photo-active, .pa-drawer.on, .ui.shooting';
const pageHasLayer = (): boolean => typeof document !== 'undefined' && typeof document.querySelector === 'function' && document.querySelector(LAYERS) !== null;

/** GameModule 'anam_stunt_jumps': eight ramps to jump over with a car, with a live distance and records. Register it right after anamDriftZones in src/app/modules.ts. */
export function createAnamStuntJumps(s: Services, options: AnamStuntJumpsOptions = {}): AnamStuntJumpsModule {
  noteGames();
  const ledger = new StuntLedger(s);
  let live: { readonly synth: StuntSynth; readonly visuals: RampSet; readonly view: StuntView } | null = null;
  let controller: StuntController | null = null;

  const leave = (): void => {
    controller?.dispose();
    controller = null;
    live?.view.clear();
  };
  const api: AnamStuntJumpsAPI = Object.freeze({
    snapshot: () => ({
      jumps: STUNT_JUMPS.map((q) => ({ id: q.id, name: q.name, place: q.place, x: q.x, z: q.z, headingDeg: q.headingDeg, goalM: q.goalM, bestM: ledger.best(q) / 10, cleared: ledger.isCleared(q) })),
      cleared: ledger.cleared, total: JUMP_COUNT, fame: ledger.fame, title: ledger.crowned ? COMPLETE_TITLE : null,
    }),
  });

  return {
    name: MODULE_NAME,
    api,
    get flight() { return controller?.flight ?? null; },
    get receipt() { return controller?.receipt ?? null; },
    get lastCancel() { return controller?.lastCancel ?? null; },
    get controller() { return controller; },
    get visuals() { return live?.visuals ?? null; },
    get view() { return live?.view ?? null; },
    blocked: () => (controller ? controller.block() : 'menu'),
    async init() {
      if (live) return;
      ledger.reset();
      live = { synth: new StuntSynth(options.audioContext), visuals: new RampSet(s, STUNT_JUMPS.map((q) => rampOf(s.world, q))), view: new StuntView(options.headless ?? false) };
      if (typeof window !== 'undefined') window.__anamStuntJumps = api;
    },
    tick: {
      resolve({ dt }) {
        const game = games.get(s);
        // Behind the title the Game has not read its save yet.
        if (!live || !game || s.hud.screen === 'title' || !s.entities.get(s.entities.playerId)) return;
        if (controller?.game !== game) {
          leave();
          ledger.attach(game);
          controller = new StuntController(s, game, live.visuals.ramps, ledger, live.synth, pageHasLayer);
        }
        controller.tick(dt);
      },
    },
    frame: {
      animate() { live?.visuals.update(s.camera.position); },
      ui({ frameDt }) {
        if (!live) return;
        const flight = controller?.flight ?? null, receipt = controller?.receipt ?? null;
        live.view.frame(frameDt, flight, receipt, s.hud.screen === 'playing' && ((flight === null && receipt === null) || !pageHasLayer()));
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
      if (typeof window !== 'undefined' && window.__anamStuntJumps === api) delete window.__anamStuntJumps;
    },
  };
}

export const createModule: ModuleFactory = (s) => createAnamStuntJumps(s);

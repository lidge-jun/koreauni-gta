import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { Game } from '../game.ts';
import { COURSES } from './catalog.ts';
import type { CourseId } from './catalog.ts';
import { RunController } from './controller.ts';
import type { Block, CancelReason, Run, RunReceipt } from './controller.ts';
import { RunRings } from './rings.ts';
import { RunSynth } from './synth.ts';
import type { SynthAudioContext } from './synth.ts';
import { RunView } from './view.ts';

/** Notes the running Game of each Services on its first tick, as campus_shuttle_travel and the other gameplay modules do. */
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

export interface CampusRunningClubOptions {
  /** No page elements. */
  readonly headless?: boolean;
  /** For tests. Null is silence. */
  readonly audioContext?: SynthAudioContext | null;
}

export interface CampusRunningClubAPI {
  readonly run: Readonly<Run> | null;
  readonly receipt: RunReceipt | null;
  readonly lastCancel: CancelReason | null;
  readonly totalStars: number;
  readonly rings: RunRings;
  readonly view: RunView;
  /** The reason why no run can start, or null. */
  blocked(): Block | null;
  /** Best time in tenths of a second, or null. */
  best(id: CourseId): number | null;
  /** Starts a course from its own start. */
  start(id: CourseId): boolean;
  cancel(): boolean;
}

const running = new WeakMap<Services, CampusRunningClubAPI>();
/** The running module, for tests and tools. */
export const campusRunningClubOf = (s: Services): CampusRunningClubAPI | null => running.get(s) ?? null;

/** The drawer of phone_apps, its photo mode and the camera of the phone. */
const pageHasLayer = (): boolean => typeof document !== 'undefined' && document.querySelector('.pa-photo-active, .pa-drawer.on, .ui.shooting') !== null;

/** GameModule 'campus_running_club' (러닝 크루 타임어택): three courses on foot with checkpoints, stars and best times. */
export function createCampusRunningClub(s: Services, options: CampusRunningClubOptions = {}): GameModule {
  noteGames();
  let live: { synth: RunSynth; rings: RunRings; view: RunView } | null = null;
  let controller: RunController | null = null;
  let off: (() => void)[] = [];

  const leave = (): void => {
    controller?.dispose();
    controller = null;
    live?.view.clear();
  };

  const stop = (): void => {
    leave();
    for (const f of off) f();
    off = [];
    live?.view.dispose();
    live?.rings.dispose();
    live?.synth.dispose();
    live = null;
    running.delete(s);
  };

  const mine = (): boolean => (controller?.run ?? null) !== null && s.hud.screen === 'playing' && !pageHasLayer();
  const onKey = (e: KeyboardEvent): void => {
    if (e.code !== 'Escape' || !mine()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) controller!.cancel('quit');
  };
  /**
   * While the mouse steers the view the browser keeps Escape for itself and only lets the mouse go, which src/ui answers with the pause menu.
   * During a run that Escape means giving up, so the event ends here. When the window has lost the focus, the pause menu is right.
   */
  const onPointer = (e: Event): void => {
    if (document.pointerLockElement !== null || !document.hasFocus() || !mine()) return;
    e.stopImmediatePropagation();
    controller!.cancel('quit');
  };

  return {
    name: 'campus_running_club',
    async init() {
      stop();
      const rings = new RunRings(s), view = new RunView(options.headless ?? false);
      live = { synth: new RunSynth(options.audioContext), rings, view };
      running.set(s, {
        get run() { return controller?.run ?? null; },
        get receipt() { return controller?.receipt ?? null; },
        get lastCancel() { return controller?.lastCancel ?? null; },
        get totalStars() { return controller?.totalStars ?? 0; },
        rings, view,
        blocked: () => (controller ? controller.block() : 'menu'),
        best: (id) => controller?.best(id) ?? null,
        start: (id) => { const c = COURSES.find((q) => q.id === id); return c !== undefined && controller?.here === c && controller.start(c); },
        cancel: () => controller?.cancel('quit') ?? false,
      });
      if (options.headless || typeof window === 'undefined' || typeof document === 'undefined') return;
      const page = window, doc = document;
      page.addEventListener('keydown', onKey, true);
      doc.addEventListener('pointerlockchange', onPointer, true);
      off.push(() => {
        page.removeEventListener('keydown', onKey, true);
        doc.removeEventListener('pointerlockchange', onPointer, true);
      });
    },
    tick: {
      input() { controller?.input(); },
      script({ dt }) {
        const game = games.get(s);
        // Behind the title the Game has not read its save yet.
        if (!live || !game || s.hud.screen === 'title' || !s.entities.get(s.entities.playerId)) return;
        if (controller?.game !== game) {
          leave();
          controller = new RunController(s, game, live.synth, pageHasLayer);
        }
        controller.tick(dt);
      },
      resolve() { controller?.resolve(); },
    },
    frame: {
      animate({ frameDt }) { live?.rings.frame(frameDt, controller?.run ?? null); },
      ui({ frameDt }) {
        const run = controller?.run ?? null, receipt = controller?.receipt ?? null;
        live?.view.frame(frameDt, run, receipt, s.hud.screen === 'playing' && ((run === null && receipt === null) || !pageHasLayer()));
      },
    },
    reset() { leave(); },
    dispose: stop,
  };
}

export const createModule: ModuleFactory = (s) => createCampusRunningClub(s);

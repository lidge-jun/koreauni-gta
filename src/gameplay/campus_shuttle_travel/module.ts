import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { Game } from '../game.ts';
import { ShuttleController } from './controller.ts';
import type { Block, Phase } from './controller.ts';
import { StopRings } from './rings.ts';
import { ShuttleSynth } from './synth.ts';
import type { SynthAudioContext } from './synth.ts';
import { ShuttleView } from './view.ts';

/** Notes the running Game of each Services on its first tick, as campus_codex and the other gameplay modules do. */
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

export interface CampusShuttleOptions {
  /** No page elements. */
  readonly headless?: boolean;
  /** For tests. Null is silence. */
  readonly audioContext?: SynthAudioContext | null;
}

export interface CampusShuttleAPI {
  readonly phase: Readonly<Phase> | null;
  readonly rides: number;
  readonly rings: StopRings;
  readonly view: ShuttleView;
  /** The reason why nobody can board, or null. */
  blocked(): Block | null;
  /** Opens the map of the stop the player stands at. */
  open(): boolean;
  close(): boolean;
  /** 1 to 6, as on the map. */
  choose(number: number): boolean;
}

const running = new WeakMap<Services, CampusShuttleAPI>();
/** The running module, for tests and tools. */
export const campusShuttleOf = (s: Services): CampusShuttleAPI | null => running.get(s) ?? null;

const NUMBER_KEY = /^(?:Digit|Numpad)([1-6])$/;

/** The drawer of phone_apps, its photo mode and the camera of the phone. */
const pageHasLayer = (): boolean => typeof document !== 'undefined' && document.querySelector('.pa-photo-active, .pa-drawer.on, .ui.shooting') !== null;

/** GameModule 'campus_shuttle_travel' (고대 순환 셔틀): six stops, a map that E opens at each of them, and a quick ride to the others. */
export function createCampusShuttleTravel(s: Services, options: CampusShuttleOptions = {}): GameModule {
  noteGames();
  let live: { synth: ShuttleSynth; rings: StopRings; view: ShuttleView } | null = null;
  let controller: ShuttleController | null = null;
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

  /** While the map or the transit card is on screen the game does not see the keyboard. */
  const onKey = (e: KeyboardEvent): void => {
    const phase = controller?.phase;
    if (!phase || s.hud.screen !== 'playing') return;
    e.stopImmediatePropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (phase.kind === 'ride') { e.preventDefault(); return; }
    const number = NUMBER_KEY.exec(e.code)?.[1];
    if (number || e.code === 'Escape' || e.code === 'KeyE') {
      e.preventDefault();
      if (e.repeat) return;
      if (number) controller!.choose(Number(number));
      else controller!.close();
      return;
    }
    live?.view.keydown(e);
  };

  return {
    name: 'campus_shuttle_travel',
    async init() {
      stop();
      const synth = new ShuttleSynth(options.audioContext), rings = new StopRings(s);
      const view = new ShuttleView(options.headless ?? false, { choose: (n) => { controller?.choose(n); }, close: () => { controller?.close(); } });
      live = { synth, rings, view };
      running.set(s, {
        get phase() { return controller?.phase ?? null; },
        get rides() { return controller?.rides ?? 0; },
        rings, view,
        blocked: () => (controller ? controller.block() : 'menu'),
        open: () => { const here = controller?.here; return here ? controller!.open(here) : false; },
        close: () => controller?.close() ?? false,
        choose: (n) => controller?.choose(n) ?? false,
      });
      if (typeof window === 'undefined') return;
      window.addEventListener('keydown', onKey, true);
      off.push(() => { window.removeEventListener('keydown', onKey, true); });
    },
    tick: {
      input() { controller?.input(); },
      script({ dt }) {
        const game = games.get(s);
        // Behind the title the Game has not read its save yet.
        if (!live || !game || s.hud.screen === 'title' || !s.entities.get(s.entities.playerId)) return;
        if (controller?.game !== game) {
          leave();
          controller = new ShuttleController(s, game, live.synth, pageHasLayer);
        }
        controller.tick(dt);
      },
      resolve() { controller?.resolve(); },
    },
    frame: {
      animate({ frameDt }) {
        controller?.settleView();
        live?.rings.frame(frameDt);
      },
      ui({ frameDt }) {
        const playing = s.hud.screen === 'playing';
        // A drawer that has opened over the map needs the mouse itself.
        live?.view.frame(frameDt, playing ? controller?.phase ?? null : null, controller?.rides ?? 0, playing && controller?.block() !== 'layer');
      },
    },
    reset() { leave(); },
    dispose: stop,
  };
}

export const createModule: ModuleFactory = (s) => createCampusShuttleTravel(s);

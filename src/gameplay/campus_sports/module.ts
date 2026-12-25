import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { settings } from '../../ui/settings.ts';
import { Game } from '../game.ts';
import type { SportKind } from './catalog.ts';
import { SprintChallenge } from './challenges.ts';
import type { PanelView } from './challenges.ts';
import { SportsController } from './controller.ts';
import type { CancelReason, SportReceipt } from './controller.ts';
import { SportsPanel } from './panel.ts';
import { SprintRings } from './rings.ts';
import { SportsSynth } from './synth.ts';
import type { SynthAudioContext } from './synth.ts';

/** Notes the running Game of a set of services on its first tick, as dynamic_events and ku_activities do. */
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

export interface CampusSportsOptions {
  /** No page elements. */ readonly headless?: boolean;
  /** Injected sound output for tests. */ readonly audioContext?: SynthAudioContext | null;
}
export interface CampusSportsAPI {
  readonly active: SportKind | null;
  readonly view: PanelView | null;
  readonly receipt: SportReceipt | null;
  readonly lastCancel: CancelReason | null;
  /** Draw calls that this module adds to the current frame. */ readonly drawCalls: number;
  readonly rings: SprintRings | null;
  /** The reason why nothing can start, or null. */ blocked(): string | null;
  start(kind: SportKind): boolean;
  cancel(): boolean;
}
const running = new WeakMap<Services, CampusSportsAPI>();
/** The running module, for tests and tools. */
export const campusSportsOf = (s: Services): CampusSportsAPI | null => running.get(s) ?? null;

/** Something else on the page that Escape closes first. */
const pageHasLayer = (): boolean =>
  Boolean((window as { __campusCodex?: { isOpen: boolean } }).__campusCodex?.isOpen)
  || document.querySelector('.pa-photo-active,.pa-drawer.on,.ui.shooting') !== null;

/** Three sports challenges on the campus. Register it right after kuActivities in src/app/modules.ts. */
export function createCampusSports(s: Services, options: CampusSportsOptions = {}): GameModule {
  noteGames();
  let live = false;
  let synth: SportsSynth | null = null;
  let panel: SportsPanel | null = null;
  let rings: SprintRings | null = null;
  let game: Game | null = null;
  let controller: SportsController | null = null;
  let off: (() => void)[] = [];

  const leave = (): void => {
    controller?.dispose();
    controller = null;
    game = null;
    rings?.show(null);
    panel?.frame(null);
  };
  const show = (): void => {
    const run = controller?.active ?? null;
    rings?.show(run instanceof SprintChallenge ? run.next : null);
  };
  const cancel = (reason: CancelReason): boolean => {
    const done = controller?.cancel(reason) ?? false;
    if (done) show();
    return done;
  };
  const playing = (): boolean => controller !== null && controller.active !== null && s.hud.screen === 'playing';

  const listen = (): void => {
    const mine = (id: unknown): boolean => id === s.entities.playerId;
    off.push(
      s.events.on('vehicle.entered', (e) => { if (mine(e.actor)) cancel('vehicle'); }),
      s.events.on('entity.downed', (e) => { if (mine(e.id)) cancel('downed'); }),
      s.events.on('mission.changed', (e) => { if (e.state === 'active') cancel('mission'); }),
      s.events.on('warning.changed', (e) => { if (e.to > 0) cancel('pursuit'); }),
    );
    if (options.headless || typeof window === 'undefined' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.code !== 'Escape' || !playing() || pageHasLayer()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) cancel('quit');
    };
    // While the mouse is captured the browser keeps Escape for itself and only lets go of the mouse.
    const onLock = (e: Event): void => {
      if (document.pointerLockElement !== null || !document.hasFocus() || !playing() || pageHasLayer()) return;
      e.stopImmediatePropagation();
      cancel('quit');
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerlockchange', onLock, true);
    off.push(() => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerlockchange', onLock, true);
    });
  };

  const api: CampusSportsAPI = {
    get active() { return controller?.active?.kind ?? null; },
    get view() { return controller?.active?.view() ?? null; },
    get receipt() { return controller?.receipt ?? null; },
    get lastCancel() { return controller?.lastCancel ?? null; },
    get drawCalls() { return rings?.drawCalls ?? 0; },
    get rings() { return rings; },
    blocked: () => (controller ? controller.canStart() : 'menu'),
    start(kind) {
      const ok = controller?.start(kind) ?? false;
      show();
      return ok;
    },
    cancel: () => cancel('quit'),
  };

  const stop = (): void => {
    if (!live) return;
    live = false;
    leave();
    for (const f of off) f();
    off = [];
    panel?.dispose();
    rings?.dispose();
    synth?.dispose();
    panel = null;
    rings = null;
    synth = null;
    if (running.get(s) === api) running.delete(s);
  };

  return {
    name: 'campus_sports',
    async init() {
      stop();
      live = true;
      synth = new SportsSynth({ context: options.audioContext, volume: () => (settings.now.master * settings.now.effects) ** 2 });
      panel = new SportsPanel(options.headless);
      rings = new SprintRings(s);
      listen();
      running.set(s, api);
    },
    tick: {
      script({ dt }) {
        const g = games.get(s);
        if (!live || !synth || !g || s.hud.screen === 'title' || !s.entities.get(s.entities.playerId)) return;
        if (g !== game || !controller) {
          leave();
          game = g;
          controller = new SportsController(s, g, synth, s.random('campus_sports'));
        }
        controller.tick(dt);
        show();
      },
      resolve() {
        // Somebody may have got into a car or into trouble during this very tick.
        const why = controller?.active ? controller.block() : null;
        if (why !== null && why !== 'menu') cancel(why);
      },
    },
    frame: {
      animate({ frameDt }) { rings?.frame(frameDt); },
      ui({ frameDt }) { panel?.frame(playing() ? controller!.active!.view() : null, frameDt); },
    },
    reset() { leave(); },
    dispose: stop,
  };
}

export const createModule: ModuleFactory = (s) => createCampusSports(s);

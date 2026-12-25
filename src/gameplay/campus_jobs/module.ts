import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { PhotoModeController } from '../../ui/phone_apps/photo_mode.ts';
import { Game } from '../game.ts';
import type { SynthAudioContext } from '../world_interactions/synth.ts';
import { CampusJobs } from './jobs.ts';
import { JobSynth } from './synth.ts';
import { JobsView } from './view.ts';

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

/** Asked before photo mode opens, by K, the dock or the phone. What they return runs once it is open. */
type BeforePhoto = () => (() => void) | null;
const photographers = new Set<BeforePhoto>();
let enterAsShipped: PhotoModeController['enter'] | null = null;
function onPhotoMode(ask: BeforePhoto): () => void {
  if (enterAsShipped === null) {
    const enter = (enterAsShipped = PhotoModeController.prototype.enter);
    PhotoModeController.prototype.enter = function (this: PhotoModeController): boolean {
      const then = [...photographers].map((f) => f()), opened = enter.call(this);
      if (opened) for (const f of then) f?.();
      return opened;
    };
  }
  photographers.add(ask);
  return () => {
    photographers.delete(ask);
    if (photographers.size > 0 || enterAsShipped === null) return;
    PhotoModeController.prototype.enter = enterAsShipped;
    enterAsShipped = null;
  };
}

export interface CampusJobsOptions {
  readonly headless?: boolean;
  /** For tests. Null is silence. */
  readonly audioContext?: SynthAudioContext | null;
}

const running = new WeakMap<Services, { jobs: CampusJobs; view: JobsView }>();
/** For tests and tools. */
export const campusJobsOf = (s: Services): { jobs: CampusJobs; view: JobsView } | null => running.get(s) ?? null;

const DRINK_KEYS: Readonly<Record<string, number>> = { Digit1: 1, Numpad1: 1, Digit2: 2, Numpad2: 2, Digit3: 3, Numpad3: 3 };

const isTyping = (target: EventTarget | null): boolean => {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  return el?.isContentEditable === true || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el?.tagName ?? '');
};

/**
 * GameModule 'campus_jobs': a shift behind the counter of a cafe, a study session that leaves a focus buff, and an errand for the student
 * newspaper. The game never pauses for them, and they add nothing to the 3D scene.
 */
export function createCampusJobs(s: Services, options: CampusJobsOptions = {}): GameModule {
  noteGames();
  let live: { jobs: CampusJobs; view: JobsView; synth: JobSynth } | null = null;
  let off: (() => void)[] = [];
  let hadPointer = false;

  const onKey = (e: KeyboardEvent): void => {
    const jobs = live?.jobs, r = jobs?.routine;
    if (!jobs || !r || s.hud.screen !== 'playing' || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
    const drink = r.kind === 'barista' ? DRINK_KEYS[e.code] : undefined;
    if (e.code !== 'Escape' && drink === undefined) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (drink === undefined) jobs.cancel('esc');
    else jobs.choose(drink);
  };

  /**
   * While the mouse steers the view the browser keeps Escape for itself and only lets the mouse go, which src/ui answers with the pause menu.
   * During a routine that Escape means giving up, so the event ends here. When the window has lost the focus, the pause menu is right.
   */
  const onPointer = (e: Event): void => {
    const had = hadPointer;
    hadPointer = document.pointerLockElement !== null;
    if (!had || hadPointer || !live?.jobs.routine || s.hud.screen !== 'playing' || !document.hasFocus()) return;
    e.stopImmediatePropagation();
    live.jobs.cancel('esc');
    live.jobs.game?.voice.quip(null, '화면을 클릭하면 시점을 다시 움직일 수 있습니다.', 2);
  };

  const stop = (): void => {
    for (const f of off) f();
    off = [];
    live?.jobs.detach();
    live?.view.dispose();
    live?.synth.dispose();
    live = null;
    hadPointer = false;
    running.delete(s);
  };

  return {
    name: 'campus_jobs',
    async init() {
      stop();
      const synth = new JobSynth(options.audioContext), jobs = new CampusJobs(s, synth), view = new JobsView(options.headless ?? false);
      live = { jobs, view, synth };
      running.set(s, live);
      off.push(onPhotoMode(() => jobs.beforePhoto()));
      if (typeof window !== 'undefined') {
        window.addEventListener('keydown', onKey, true);
        off.push(() => { window.removeEventListener('keydown', onKey, true); });
      }
      if (typeof document !== 'undefined') {
        hadPointer = document.pointerLockElement !== null;
        document.addEventListener('pointerlockchange', onPointer, true);
        off.push(() => { document.removeEventListener('pointerlockchange', onPointer, true); });
      }
    },
    tick: {
      script({ dt }) {
        const game = games.get(s);
        // Behind the title the Game has not read its save yet.
        if (!live || !game || s.hud.screen === 'title' || !s.entities.get(s.entities.playerId)) return;
        live.jobs.attach(game);
        live.jobs.tick(dt);
      },
      resolve() { live?.jobs.resolve(); },
    },
    frame: {
      ui({ frameDt }) { live?.view.frame(frameDt, live.jobs, s.hud.screen === 'playing' || s.hud.screen === 'result'); },
    },
    reset() {
      live?.jobs.detach();
      live?.view.clear();
    },
    dispose: stop,
  };
}

export const createModule: ModuleFactory = (s) => createCampusJobs(s);

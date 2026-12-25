import type { FrameCtx, GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { inPhotoView } from '../anam_delivery_express/guards.ts';
import { Game } from '../game.ts';
import { MODULE_NAME, TIGER_SITES, TIGER_TOTAL } from './catalog.ts';
import type { TigerId } from './catalog.ts';
import { TigerController } from './controller.ts';
import { TigerSynth } from './synth.ts';
import type { TigerSynthOptions } from './synth.ts';
import { TigerVisuals } from './visuals.ts';

/** Notes the running Game of each Services on its first tick, as campus_jobs and the other gameplay modules do. */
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

export interface HiddenTigerSnapshot { readonly id: TigerId; readonly zone: string; readonly name: string; readonly x: number; readonly z: number; readonly found: boolean }
/** For looking only: every value is read from the running game, and nothing can be set. */
export interface CampusHiddenTigersAPI {
  readonly foundCount: number;
  readonly total: number;
  readonly foundMask: number;
  readonly sites: readonly HiddenTigerSnapshot[];
}
declare global {
  interface Window {
    __campusHiddenTigers?: CampusHiddenTigersAPI;
  }
}

export interface HiddenTigersLive { readonly tigers: TigerController; readonly visuals: TigerVisuals; readonly synth: TigerSynth; readonly api: CampusHiddenTigersAPI }
/** Frames between two looks at the darkness. */
const NIGHT_EVERY = 30;
const running = new WeakMap<Services, HiddenTigersLive>();
/** The running module, for tests and tools. */
export const campusHiddenTigersOf = (s: Services): HiddenTigersLive | null => running.get(s) ?? null;

const apiOf = (tigers: TigerController): CampusHiddenTigersAPI => Object.freeze({
  get foundCount() { return tigers.count; },
  get total() { return TIGER_TOTAL; },
  get foundMask() { return tigers.mask; },
  get sites() {
    const { mask } = tigers;
    return Object.freeze(TIGER_SITES.map(({ id, index, zone, name, at: [x, z] }) => Object.freeze({ id, zone, name, x, z, found: ((mask >> index) & 1) === 1 })));
  },
});

/**
 * GameModule 'campus_hidden_tigers' (황금 호랑이 상 10종): ten golden tigers hidden on the campus and in Anam. E beside one on foot collects it.
 * Register it right after anamDeliveryExpress and before city in src/app/modules.ts.
 */
export function createCampusHiddenTigers(s: Services, options: TigerSynthOptions = {}): GameModule {
  noteGames();
  let live: HiddenTigersLive | null = null;
  let night = 0;
  let frames = 0;

  const draw = (frame: FrameCtx): void => {
    if (!live) return;
    // The port works the darkness out anew each time and hands over a new number object. Dusk is slow enough for a look twice a second.
    if (frames++ % NIGHT_EVERY === 0) night = s.environment.night;
    live.visuals.update(frame, s.camera.position, night, live.tigers.mask);
  };
  /** Frames stop in a hidden tab, so the sound has to stop here. */
  const onVisibility = (): void => { if (document.hidden) live?.synth.stop(); };

  const stop = (): void => {
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    if (!live) return;
    live.tigers.dispose();
    live.synth.dispose();
    live.visuals.dispose();
    if (typeof window !== 'undefined' && window.__campusHiddenTigers === live.api) delete window.__campusHiddenTigers;
    if (running.get(s) === live) running.delete(s);
    live = null;
  };

  return {
    name: MODULE_NAME,
    async init() {
      stop();
      frames = 0;
      const synth = new TigerSynth(options);
      const tigers = new TigerController(s, synth);
      live = { tigers, visuals: new TigerVisuals(s), synth, api: apiOf(tigers) };
      running.set(s, live);
      if (typeof window !== 'undefined') window.__campusHiddenTigers = live.api;
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
    },
    tick: {
      script({ dt }) {
        const game = games.get(s);
        // Behind the title the Game has not read its save yet.
        if (!live || !game || s.hud.screen === 'title') return;
        const { tigers } = live;
        tigers.attach(game);
        tigers.tick(dt);
      },
    },
    frame: {
      animate: draw,
      // The rules stand still behind a menu, so the sound has to stop here.
      ui() {
        if (live?.synth.sounding && (s.hud.screen !== 'playing' || inPhotoView())) live.synth.stop();
      },
    },
    reset() {
      live?.synth.stop();
      live?.tigers.detach();
      games.delete(s);
    },
    dispose: stop,
  };
}

export const createModule: ModuleFactory = (s) => createCampusHiddenTigers(s);

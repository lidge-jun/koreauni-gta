import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { settings } from '../../ui/settings.ts';
import { escapeIsTaken, inPhotoView } from '../anam_delivery_express/guards.ts';
import { Game } from '../game.ts';
import { MODULE_NAME, STANDS, TAXI_STOPS } from './catalog.ts';
import type { StandId, StopId } from './catalog.ts';
import { TaxiController } from './controller.ts';
import { TaxiSynth } from './synth.ts';
import type { SynthAudioContext } from './synth.ts';
import { receiptCard, runCard, TaxiView } from './view.ts';
import { TaxiMarks } from './visuals.ts';

/** Notes the running Game of each Services on its first tick, as anam_delivery_express and the other gameplay modules do. */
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

export interface TaxiStopSnapshot { readonly id: StopId; readonly label: string; readonly x: number; readonly z: number; readonly stand: boolean }
export interface TaxiRideSnapshot {
  readonly ride: string; readonly passenger: string; readonly from: StandId; readonly to: StopId;
  readonly leftS: number; readonly comfort: number; readonly distanceM: number; readonly basePay: number;
}
export interface TaxiSnapshot {
  readonly active: TaxiRideSnapshot | null;
  readonly doneCount: number;
  readonly bestStreak: number;
  readonly earned: number;
  /** Rides in a row since the game was opened. */
  readonly streak: number;
  /** '안암 베스트 드라이버' after ten rides, else null. */
  readonly title: string | null;
  readonly stops: readonly TaxiStopSnapshot[];
}
/** Read-only view: window.__anamTaxiDispatch. */
export interface AnamTaxiAPI { snapshot(): TaxiSnapshot }
declare global {
  interface Window { __anamTaxiDispatch?: AnamTaxiAPI }
}

export interface AnamTaxiOptions {
  /** No page elements. */
  readonly headless?: boolean;
  /** For tests. Null is silence. */
  readonly audioContext?: SynthAudioContext | null;
}
export interface AnamTaxiLive { readonly taxi: TaxiController; readonly marks: TaxiMarks; readonly view: TaxiView; readonly api: AnamTaxiAPI }
const running = new WeakMap<Services, AnamTaxiLive>();
/** The running module, for other modules, tests and tools. */
export const anamTaxiOf = (s: Services): AnamTaxiLive | null => running.get(s) ?? null;

const STOPS: readonly TaxiStopSnapshot[] = Object.freeze(TAXI_STOPS.map((q) => Object.freeze({ id: q.id, label: q.label, x: q.at[0], z: q.at[1], stand: (STANDS as readonly object[]).includes(q) })));
const apiOf = (taxi: TaxiController): AnamTaxiAPI => Object.freeze({
  snapshot: () => {
    const run = taxi.active;
    return Object.freeze({
      active: run && Object.freeze({ ride: run.ride.id, passenger: run.ride.passenger, from: run.ride.from, to: run.ride.to, leftS: run.leftS, comfort: run.comfort, distanceM: run.distanceM, basePay: run.ride.basePay }),
      doneCount: taxi.doneCount, bestStreak: taxi.bestStreak, earned: taxi.earned, streak: taxi.streak, title: taxi.title, stops: STOPS,
    });
  },
});

const isTyping = (target: EventTarget | null): boolean => {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  return el?.isContentEditable === true || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el?.tagName ?? '');
};

/**
 * GameModule 'anam_taxi_dispatch' (안암 콜택시): E in a car at a stand takes a passenger, E at the destination is paid.
 * Register it right after anamDeliveryExpress in src/app/modules.ts, so that it writes the prompt after the delivery job.
 */
export function createAnamTaxiDispatch(s: Services, options: AnamTaxiOptions = {}): GameModule {
  noteGames();
  let live: AnamTaxiLive | null = null;
  let synth: TaxiSynth | null = null;
  let off: (() => void)[] = [];
  let hadPointer = false;

  /** A ride is under way and nothing on the page needs Escape more. */
  const escapable = (): boolean => (live?.taxi.active ?? null) !== null && s.hud.screen === 'playing' && !escapeIsTaken(s);
  const onKey = (e: KeyboardEvent): void => {
    if (e.code !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || !escapable()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) live?.taxi.cancel('quit');
  };
  /**
   * While the mouse steers the view the browser keeps Escape for itself and only lets the mouse go, which src/ui answers with the pause menu.
   * During a ride that Escape gives it up, so the event ends here. When the window has lost the focus, the pause menu is right.
   */
  const onPointer = (e: Event): void => {
    const had = hadPointer;
    hadPointer = document.pointerLockElement !== null;
    if (!had || hadPointer || !document.hasFocus() || !escapable()) return;
    e.stopImmediatePropagation();
    const game = live?.taxi.game;
    live?.taxi.cancel('quit');
    game?.voice.quip(null, '화면을 클릭하면 시점을 다시 움직일 수 있습니다.', 2);
  };

  const listen = (): void => {
    const end = (reason: 'downed' | 'mission' | 'pursuit'): void => { live?.taxi.cancel(reason); };
    off.push(
      s.events.on('vehicle.collided', (e) => { live?.taxi.crashed(e); }),
      s.events.on('entity.downed', (e) => { if (e.id === s.entities.playerId) end('downed'); }),
      s.events.on('mission.changed', (e) => { if (e.state === 'active') end('mission'); }),
      s.events.on('warning.changed', (e) => { if (e.to > 0) end('pursuit'); }),
    );
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', onKey, true);
      off.push(() => { window.removeEventListener('keydown', onKey, true); });
    }
    if (typeof document !== 'undefined') {
      hadPointer = document.pointerLockElement !== null;
      document.addEventListener('pointerlockchange', onPointer, true);
      off.push(() => { document.removeEventListener('pointerlockchange', onPointer, true); });
    }
  };

  const stop = (): void => {
    for (const f of off) f();
    off = [];
    if (live) {
      live.taxi.dispose();
      live.view.dispose();
      live.marks.dispose();
      if (typeof window !== 'undefined' && window.__anamTaxiDispatch === live.api) delete window.__anamTaxiDispatch;
      if (running.get(s) === live) running.delete(s);
    }
    synth?.dispose();
    synth = null;
    live = null;
    hadPointer = false;
  };

  return {
    name: MODULE_NAME,
    async init() {
      stop();
      synth = new TaxiSynth({ context: options.audioContext, volume: () => (settings.now.master * settings.now.effects) ** 2 });
      const taxi = new TaxiController(s, synth);
      live = { taxi, marks: new TaxiMarks(s), view: new TaxiView(options.headless), api: apiOf(taxi) };
      running.set(s, live);
      if (typeof window !== 'undefined') window.__anamTaxiDispatch = live.api;
      listen();
    },
    tick: {
      script({ dt }) {
        const game = games.get(s);
        // Behind the title the Game has not read its save yet.
        if (!live || !game || s.hud.screen === 'title' || !s.entities.get(s.entities.playerId)) return;
        live.taxi.attach(game);
        live.taxi.tick(dt);
      },
      // The player module has read E in 'control'.
      sim() { live?.taxi.releaseKey(); },
      resolve({ dt }) { live?.taxi.resolve(dt); },
    },
    frame: {
      animate(frame) { live?.marks.update(frame, s.camera.position, live.taxi.open, live.taxi.active?.to ?? null); },
      ui({ frameDt }) {
        if (!live) return;
        const { active, receipt } = live.taxi, shown = (active !== null || receipt !== null) && s.hud.screen === 'playing' && !inPhotoView();
        live.view.frame(frameDt, !shown ? null : active ? runCard(active) : receiptCard(receipt!));
      },
    },
    reset() {
      live?.taxi.detach();
      live?.view.frame(0, null);
      games.delete(s);
    },
    dispose: stop,
  };
}

export const createModule: ModuleFactory = (s) => createAnamTaxiDispatch(s);

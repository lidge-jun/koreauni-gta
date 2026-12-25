import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { PhotoModeController } from '../../ui/phone_apps/photo_mode.ts';
import { settings } from '../../ui/settings.ts';
import { Game } from '../game.ts';
import { DROP_SPOTS, MODULE_NAME, PICKUP_HUBS } from './catalog.ts';
import type { DropId, HubId } from './catalog.ts';
import { DeliveryController } from './controller.ts';
import { escapeIsTaken, inPhotoView } from './guards.ts';
import { DeliveryRings } from './rings.ts';
import { DeliverySynth } from './synth.ts';
import type { SynthAudioContext } from './synth.ts';
import { DeliveryView, receiptTicket, runTicket } from './view.ts';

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

/** Told when photo mode has opened, by K, the dock or the phone. Other modules hook the same method, so a hook that is not on top stays and only passes on. */
const watchers = new Set<() => void>();
let unhook: (() => void) | null = null;
function onPhotoMode(f: () => void): () => void {
  if (unhook === null) {
    const before = PhotoModeController.prototype.enter;
    let live = true;
    const mine = function (this: PhotoModeController): boolean {
      const opened = before.call(this);
      if (opened && live) for (const w of [...watchers]) w();
      return opened;
    };
    PhotoModeController.prototype.enter = mine;
    unhook = () => {
      live = false;
      if (PhotoModeController.prototype.enter === mine) PhotoModeController.prototype.enter = before;
    };
  }
  watchers.add(f);
  return () => {
    watchers.delete(f);
    if (watchers.size > 0) return;
    unhook?.();
    unhook = null;
  };
}

export interface ActiveSnapshot {
  readonly order: string; readonly menu: string; readonly hub: HubId; readonly drop: DropId;
  readonly leftS: number; readonly condition: number; readonly distanceM: number;
}
export interface PlaceSnapshot { readonly id: string; readonly label: string; readonly x: number; readonly z: number }
/** For looking only: every value is read from the running game, and nothing can be set. */
export interface AnamDeliveryAPI {
  readonly active: ActiveSnapshot | null;
  readonly doneCount: number;
  readonly bestStreak: number;
  readonly earned: number;
  readonly hubs: readonly PlaceSnapshot[];
  readonly drops: readonly PlaceSnapshot[];
}
declare global {
  interface Window {
    __anamDelivery?: AnamDeliveryAPI;
  }
}

export interface AnamDeliveryOptions {
  /** No page elements. */
  readonly headless?: boolean;
  /** For tests. Null is silence. */
  readonly audioContext?: SynthAudioContext | null;
}

export interface AnamDeliveryLive { readonly delivery: DeliveryController; readonly rings: DeliveryRings; readonly view: DeliveryView; readonly api: AnamDeliveryAPI }
const running = new WeakMap<Services, AnamDeliveryLive>();
/** The running module, for tests and tools. */
export const anamDeliveryOf = (s: Services): AnamDeliveryLive | null => running.get(s) ?? null;

const placesOf = (list: readonly { id: string; label: string; at: readonly [number, number] }[]): readonly PlaceSnapshot[] =>
  Object.freeze(list.map(({ id, label, at: [x, z] }) => Object.freeze({ id, label, x, z })));

const isTyping = (target: EventTarget | null): boolean => {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  return el?.isContentEditable === true || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el?.tagName ?? '');
};

/**
 * GameModule 'anam_delivery_express' (안암 배달 알바): E at a pickup place takes an order, E at its destination is paid, on foot or in any vehicle.
 * Register it right after campusQuiz and before city in src/app/modules.ts.
 */
export function createAnamDeliveryExpress(s: Services, options: AnamDeliveryOptions = {}): GameModule {
  noteGames();
  let live: AnamDeliveryLive | null = null;
  let synth: DeliverySynth | null = null;
  let off: (() => void)[] = [];
  let hadPointer = false;

  const show = (): void => {
    if (!live) return;
    const { delivery, rings } = live, me = s.entities.get(s.entities.playerId);
    const why = delivery.blocked(), waiting = me !== null && delivery.game !== null && (why === null || why === 'menu');
    rings.show({ waiting, drop: delivery.active?.drop ?? null, x: me?.position.x ?? 0, z: me?.position.z ?? 0 });
  };
  /** A delivery is under way and nothing on the page needs Escape more. */
  const escapable = (): boolean => (live?.delivery.active ?? null) !== null && s.hud.screen === 'playing' && !escapeIsTaken(s);
  const quit = (): void => {
    live?.delivery.cancel('quit');
    show();
  };

  const onKey = (e: KeyboardEvent): void => {
    if (e.code !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || !escapable()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) quit();
  };
  /**
   * While the mouse steers the view the browser keeps Escape for itself and only lets the mouse go, which src/ui answers with the pause menu.
   * During a delivery that Escape gives it up, so the event ends here. When the window has lost the focus, the pause menu is right.
   */
  const onPointer = (e: Event): void => {
    const had = hadPointer;
    hadPointer = document.pointerLockElement !== null;
    if (!had || hadPointer || !document.hasFocus() || !escapable()) return;
    e.stopImmediatePropagation();
    const game = live?.delivery.game;
    quit();
    game?.voice.quip(null, '화면을 클릭하면 시점을 다시 움직일 수 있습니다.', 2);
  };

  const listen = (): void => {
    const mine = (id: unknown): boolean => id === s.entities.playerId;
    const end = (reason: 'downed' | 'mission' | 'pursuit' | 'photo'): void => { live?.delivery.cancel(reason); show(); };
    off.push(
      s.events.on('entity.damaged', (e) => { live?.delivery.hurt(e); }),
      s.events.on('vehicle.collided', (e) => { live?.delivery.crashed(e); }),
      s.events.on('entity.downed', (e) => { if (mine(e.id)) end('downed'); }),
      s.events.on('mission.changed', (e) => { if (e.state === 'active') end('mission'); }),
      s.events.on('warning.changed', (e) => { if (e.to > 0) end('pursuit'); }),
      onPhotoMode(() => { end('photo'); }),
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

  const apiOf = (delivery: DeliveryController): AnamDeliveryAPI => {
    const hubs = placesOf(PICKUP_HUBS), drops = placesOf(DROP_SPOTS);
    return Object.freeze({
      get active(): ActiveSnapshot | null {
        const run = delivery.active;
        return run && Object.freeze({ order: run.order.id, menu: run.order.menu, hub: run.hub.id, drop: run.drop.id, leftS: run.leftS, condition: run.condition, distanceM: delivery.distanceM ?? 0 });
      },
      get doneCount() { return delivery.doneCount; },
      get bestStreak() { return delivery.bestStreak; },
      get earned() { return delivery.earned; },
      hubs, drops,
    });
  };

  const stop = (): void => {
    for (const f of off) f();
    off = [];
    if (live) {
      live.delivery.dispose();
      live.view.dispose();
      live.rings.dispose();
      if (typeof window !== 'undefined' && window.__anamDelivery === live.api) delete window.__anamDelivery;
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
      synth = new DeliverySynth({ context: options.audioContext, volume: () => (settings.now.master * settings.now.effects) ** 2 });
      const delivery = new DeliveryController(s, synth);
      live = { delivery, rings: new DeliveryRings(s), view: new DeliveryView(options.headless), api: apiOf(delivery) };
      running.set(s, live);
      if (typeof window !== 'undefined') window.__anamDelivery = live.api;
      listen();
    },
    tick: {
      script({ dt }) {
        const game = games.get(s);
        // Behind the title the Game has not read its save yet.
        if (!live || !game || s.hud.screen === 'title' || !s.entities.get(s.entities.playerId)) return;
        live.delivery.attach(game);
        live.delivery.tick(dt);
      },
      // The player module has read E in 'control'.
      sim() { live?.delivery.releaseKey(); },
      resolve() {
        // Somebody may have run into trouble during this very tick.
        live?.delivery.resolve();
        show();
      },
    },
    frame: {
      animate({ frameDt }) { live?.rings.frame(frameDt); },
      ui({ frameDt }) {
        if (!live) return;
        const { delivery, view } = live, { active, receipt } = delivery;
        const ticket = s.hud.screen !== 'playing' || inPhotoView() ? null : active ? runTicket(active, delivery.distanceM ?? 0) : receipt && receiptTicket(receipt);
        view.frame(frameDt, ticket, active ? Infinity : delivery.receiptS);
      },
    },
    reset() {
      live?.delivery.detach();
      live?.view.frame(0, null);
      games.delete(s);
      show();
    },
    dispose: stop,
  };
}

export const createModule: ModuleFactory = (s) => createAnamDeliveryExpress(s);

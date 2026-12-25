import type { GameEvents } from '../../contracts/events.ts';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { directorOf } from '../dynamic_events/module.ts';
import { Game } from '../game.ts';
import { checkKuCatalog, fetchKuCatalog } from './catalog.ts';
import type { KuActivityCatalog } from './catalog.ts';
import { KuHud, KuOverlay } from './hud.ts';
import { KuActivityManager } from './manager.ts';

/**
 * Notes the running Game instance per Services on its first tick, matching dynamic_events/module.ts
 * so src/gameplay core files stay untouched.
 */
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

const managers = new WeakMap<Services, KuActivityManager>();
export const kuManagerOf = (s: Services): KuActivityManager | null => managers.get(s) ?? null;

/** Register right after dynamicEvents in src/app/modules.ts so offers and HUD compose cleanly. */
export function createKuActivities(s: Services, source: () => Promise<unknown>): GameModule {
  noteGames();
  let catalog: KuActivityCatalog | null = null;
  let game: Game | null = null;
  let manager: KuActivityManager | null = null;
  let off: (() => void)[] = [];
  const hud = new KuHud(s);
  const overlay = new KuOverlay(s);

  const leave = (): void => {
    manager?.dispose();
    manager = null;
    managers.delete(s);
    for (const f of off) f();
    off = [];
    game = null;
  };

  const join = (g: Game): KuActivityManager => {
    leave();
    game = g;
    const m = (manager = new KuActivityManager(
      {
        kit: g,
        get paused() { return g.stopped; },
        get free() {
          const dynBusy = (directorOf(s)?.current ?? null) !== null;
          return (
            g.missions.running === null &&
            !g.opening.running &&
            !g.perks.busy &&
            g.missions.result === null &&
            !dynBusy
          );
        },
      },
      catalog!,
    ));
    managers.set(s, m);

    // Wrap sandbox.offers after dynamic_events:
    // - While a KU minigame is running, suppress dynamic_events & fixed sandbox offers so E never conflicts.
    // - While idle, merge KU start offers alongside existing offers (all spots stay clear of fixed & event spots).
    const { sandbox } = g;
    const prevOffers = sandbox.offers;
    sandbox.offers = () => {
      const ku = m.offers();
      if (m.active !== null) return ku;
      const base = prevOffers.call(sandbox);
      return {
        markers: [...base.markers, ...ku.markers],
        actions: [...base.actions, ...ku.actions],
      };
    };
    off.push(() => { sandbox.offers = prevOffers; });

    // Prevent free-play stunts from accumulating phantom air time while a KU minigame freezes the player.
    const prevResolve = sandbox.resolve;
    sandbox.resolve = (dt, on, free) => {
      if (m.active !== null) {
        sandbox.stunts.reset();
        prevResolve.call(sandbox, dt, false, false);
        return;
      }
      prevResolve.call(sandbox, dt, on, free);
    };
    off.push(() => { sandbox.resolve = prevResolve; });

    const on = <K extends keyof GameEvents>(k: K, f: (e: Readonly<GameEvents[K]>) => void): void => {
      off.push(s.events.on(k, f));
    };
    on('vehicle.collided', (e) => { m.collided(e); });
    on('entity.downed', (e) => { m.downed(e); });

    return m;
  };

  return {
    name: 'ku_activities',
    async init() {
      catalog = checkKuCatalog(await source());
    },
    tick: {
      script({ dt }) {
        const g = games.get(s);
        if (!catalog || !g || s.hud.screen === 'title' || !s.entities.get(s.entities.playerId)) return;
        (g === game && manager ? manager : join(g)).tick(dt);
      },
      resolve({ tick }) {
        if (manager && game && !game.stopped && s.entities.get(s.entities.playerId)) {
          hud.write(s.hud, manager, tick, game.body.driving);
        }
      },
    },
    frame: {
      ui(c) { overlay.frame(c, manager); },
    },
    reset() {
      leave();
    },
    dispose() {
      leave();
      overlay.dispose();
    },
  };
}

export const createModule: ModuleFactory = (s) => createKuActivities(s, () => fetchKuCatalog(document.baseURI));

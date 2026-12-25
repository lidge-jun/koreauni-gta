import type { GameEvents } from '../../contracts/events.ts';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { Game } from '../game.ts';
import { checkCatalog, fetchCatalog } from './catalog.ts';
import type { Catalog } from './catalog.ts';
import { Director } from './director.ts';
import { EventHud, EventOverlay } from './hud.ts';
import { PropList, PropView } from './props.ts';

/**
 * The running game of a set of services. Money, credits, the voice and what E does belong to Game, and no port hands it out yet. It is
 * noted here on its first tick, which leaves src/gameplay as it is. Once src/gameplay/inspect.ts offers the running game, this can go.
 */
const games = new WeakMap<Services, Game>(); let noting = false;
function noteGames(): void { if (noting) return; noting = true; const { script } = Game.prototype; Game.prototype.script = function (this: Game, c): void { if (games.get(this.s) !== this) games.set(this.s, this); script.call(this, c); }; }
/** The director of the running game, for tests and automated play. */
const directors = new WeakMap<Services, Director>();
export const directorOf = (s: Services): Director | null => directors.get(s) ?? null;

/** Register it right after 'gameplay': it adds to the HUD that the game has just written, and the interface draws both. */
export function createDynamicEvents(s: Services, source: () => Promise<unknown>): GameModule {
  noteGames(); let catalog: Catalog | null = null, game: Game | null = null, director: Director | null = null, off: (() => void)[] = []; const props = new PropList(s), hud = new EventHud(s), overlay = new EventOverlay(s); let view: PropView | null = null;
  const leave = (): void => { director?.clear(); director = null; directors.delete(s); for (const f of off) f(); off = []; game = null; };
  const join = (g: Game): Director => {
    leave(); game = g; const d = director = new Director({ kit: g, get paused() { return g.stopped; }, get free() { return g.missions.running === null && !g.opening.running && !g.perks.busy && g.missions.result === null; } }, catalog!, props); directors.set(s, d);
    // Offers of the street go through the same list as those of shops and cats, so that E always takes the nearest one.
    const { sandbox } = g, own = sandbox.offers; sandbox.offers = () => { const a = own.call(sandbox), b = d.offers(); return { markers: [...a.markers, ...b.markers], actions: [...a.actions, ...b.actions] }; }; off.push(() => { sandbox.offers = own; });
    const on = <K extends keyof GameEvents>(k: K, f: (e: Readonly<GameEvents[K]>) => void): void => { off.push(s.events.on(k, f)); };
    on('entity.damaged', (e) => { d.damaged(e); }); on('entity.downed', (e) => { d.downed(e); }); on('crowd.startled', (e) => { d.startled(e); }); on('vehicle.honked', (e) => { d.honked(e); }); on('crime.reported', (e) => { d.crime(e); }); on('money.changed', (e) => { d.paid(e); }); return d;
  };
  return {
    name: 'dynamic_events',
    async init() { catalog = checkCatalog(await source()); view = new PropView(s, props); },
    tick: {
      script({ dt }) { const g = games.get(s); if (!catalog || !g || s.hud.screen === 'title' || !s.entities.get(s.entities.playerId)) return; (g === game && director ? director : join(g)).tick(dt); },
      resolve({ tick }) { if (director && game && !game.stopped && s.entities.get(s.entities.playerId)) hud.write(s.hud, director, tick, game.body.driving); },
    },
    frame: { animate(c) { view?.frame(c); }, ui(c) { overlay.frame(c, director); } },
    reset() { leave(); },
    dispose() { leave(); view?.dispose(); view = null; overlay.dispose(); },
  };
}
export const createModule: ModuleFactory = (s) => createDynamicEvents(s, () => fetchCatalog(document.baseURI));

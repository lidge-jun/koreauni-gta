/**
 * GameModule 'campus_festival': 입실렌티 · 고연전 garlands and banners along the campus axis, and the cheering podium in
 * 민주광장. Registered right behind nightCampus by patches/w9_campus_festival_wiring.patch, after the campus module, whose
 * floors carry the masts of 중앙광장.
 */
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import type { Game } from '../../gameplay/game.ts';
import { CheerSpot } from './cheer.ts';
import { MODULE_NAME } from './sites.ts';
import { CheerSynth } from './synth.ts';
import type { SynthAudioContext } from './synth.ts';
import { FestivalSystem } from './system.ts';

/**
 * What the cheer needs of the game's rules. These files are part of the program already. A plain import would make the
 * bundler move all of src/gameplay into the file of this place (see PARTS in vite.config.ts), so init() asks for them.
 */
async function loadRules() {
  const [game, events, ku, npc, world, ui] = await Promise.all([
    import('../../gameplay/game.ts'),
    import('../../gameplay/dynamic_events/module.ts'),
    import('../../gameplay/ku_activities/module.ts'),
    import('../../gameplay/npc_interactions/module.ts'),
    import('../../gameplay/world_interactions/module.ts'),
    import('../../ui/settings.ts'),
  ]);
  noteGames(game.Game);
  return { directorOf: events.directorOf, kuManagerOf: ku.kuManagerOf, npcInteractionsOf: npc.npcInteractionsOf, worldInteractionsOf: world.worldInteractionsOf, settings: ui.settings };
}
type Rules = Awaited<ReturnType<typeof loadRules>>;

/** Notes the running Game of each Services on its ticks, as the gameplay modules beside src/gameplay/game.ts do. */
const games = new WeakMap<Services, Game>();
let noting = false;
function noteGames(kind: typeof Game): void {
  if (noting) return;
  noting = true;
  const prev = kind.prototype.script;
  kind.prototype.script = function (this: Game, c): void {
    if (games.get(this.s) !== this) games.set(this.s, this);
    prev.call(this, c);
  };
}

export interface CampusFestivalOptions {
  /** Tests bring a context of their own, null keeps silent. */
  readonly audioContext?: SynthAudioContext | null;
}

export interface CampusFestivalModule extends GameModule {
  readonly system: FestivalSystem | null;
  /** Null until the game runs. */
  readonly spot: CheerSpot | null;
}

export function createCampusFestival(s: Services, options: CampusFestivalOptions = {}): CampusFestivalModule {
  let rules: Rules | null = null;
  let system: FestivalSystem | null = null;
  let synth: CheerSynth | null = null;
  let game: Game | null = null;
  let spot: CheerSpot | null = null;
  let release: (() => void) | null = null;

  /** Nothing else has the player's attention. */
  const free = (g: Game, { directorOf, kuManagerOf, npcInteractionsOf, worldInteractionsOf }: Rules): boolean => {
    const npc = npcInteractionsOf(s);
    return (
      !g.stopped &&
      g.missions.running === null &&
      !g.opening.running &&
      !g.perks.busy &&
      g.missions.result === null &&
      (directorOf(s)?.current ?? null) === null &&
      (kuManagerOf(s)?.active ?? null) === null &&
      (npc?.talk.activeSession ?? null) === null &&
      npc?.indoor.isKaraokeActive !== true &&
      worldInteractionsOf(s)?.seats.sitting !== true
    );
  };

  const leave = (): void => {
    release?.();
    release = null;
    spot = null;
    game = null;
  };

  const join = (g: Game, r: Rules): void => {
    leave();
    game = g;
    const mine = (spot = new CheerSpot(g, () => {
      const v = r.settings.now;
      // The mixer squares its sliders as well.
      synth?.cheer((v.master * v.effects) ** 2);
      system?.burst();
    }));
    const { sandbox } = g;
    const before = sandbox.offers;
    const offers: typeof before = () => {
      const base = before.call(sandbox);
      if (spot !== mine || !free(g, r)) return base;
      const add = mine.offers(() => [...base.actions, ...g.missions.offers().actions, ...g.town.offers().actions, ...g.perks.offers().actions]);
      return { markers: [...base.markers, ...add.markers], actions: [...base.actions, ...add.actions] };
    };
    sandbox.offers = offers;
    // Somebody may have wrapped this one meanwhile. It then stays in the chain and only passes on what it gets.
    release = () => { if (sandbox.offers === offers) sandbox.offers = before; };
  };

  return {
    name: MODULE_NAME,
    get system() { return system; },
    get spot() { return spot; },
    async init() {
      if (system) return;
      system = new FestivalSystem(s);
      synth = new CheerSynth(options.audioContext);
      rules ??= await loadRules();
    },
    tick: {
      script({ dt }) {
        const g = games.get(s);
        if (!system || !rules || !g || s.hud.screen === 'title' || !s.entities.get(s.entities.playerId)) return;
        if (g !== game) join(g, rules);
        if (!g.stopped) spot?.tick(dt);
      },
    },
    frame: {
      animate({ frameDt }) { system?.update(frameDt); },
    },
    reset() {
      leave();
      system?.reset();
    },
    dispose() {
      leave();
      synth?.dispose();
      synth = null;
      system?.dispose();
      system = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createCampusFestival(s);

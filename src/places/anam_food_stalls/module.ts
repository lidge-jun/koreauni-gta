/**
 * GameModule 'anam_food_stalls': a toast cart, a fish bread cart, an orange tent, a snack stand and a cup rice cart.
 * E at a stall buys its food for health. The first visit to all five pays COMPLETE_REWARD_WON once.
 *
 * Register right after campusBoards in src/app/modules.ts, see patches/w13_anam_food_stalls_wiring.patch. The prompt depends on that
 * place: src/gameplay writes the prompt of a tick first, and the animals, which come later, leave a prompt alone that is already there.
 */
import { interactionsOf } from '../../actors/hero_interactions/types.ts';
import { cue } from '../../audio/cues.ts';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { campusCodexOf } from '../../gameplay/campus_codex/module.ts';
import { campusJobsOf } from '../../gameplay/campus_jobs/module.ts';
import { campusSportsOf } from '../../gameplay/campus_sports/module.ts';
import { directorOf } from '../../gameplay/dynamic_events/module.ts';
import { Game } from '../../gameplay/game.ts';
import { kuManagerOf } from '../../gameplay/ku_activities/module.ts';
import { npcInteractionsOf } from '../../gameplay/npc_interactions/module.ts';
import { worldInteractionsOf } from '../../gameplay/world_interactions/module.ts';
import { CHEW_S, MODULE_NAME, nearestStall, promptOf } from './sites.ts';
import type { StallSite } from './sites.ts';
import { FoodStallsSystem } from './system.ts';
import { taste, tastedOf } from './tasting.ts';
import type { TasteResult } from './tasting.ts';

/** Notes the running Game of each Services on its first tick, as campus_boards and the modules of src/gameplay do. */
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

export interface AnamFoodStallsModule extends GameModule {
  readonly system: FoodStallsSystem | null;
  /** The stall within reach, as of this tick. */
  readonly near: StallSite | null;
  /** Set of stalls whose food has been eaten. */
  readonly tasted: number;
  /** What came of the last E at a stall. */
  readonly last: TasteResult | null;
}

/** Photo mode, or a notice of campus_boards on the page. */
const viewTaken = (): boolean =>
  typeof document !== 'undefined' && typeof document.querySelector === 'function'
  && document.querySelector('#ui.pa-photo-active, #ui .ui.shooting, .cb-root .cb-card') !== null;

export function createAnamFoodStalls(s: Services): AnamFoodStallsModule {
  noteGames();
  let system: FoodStallsSystem | null = null;
  let near: StallSite | null = null;
  let last: TasteResult | null = null;
  let chewS = 0;
  /** The prompt this module put on the screen. E counts only while it is still there. */
  let mine: Services['hud']['prompt'] = null;

  /** The running Game while the player is on foot, awake and has nothing else going on. */
  const freeGame = (): Game | null => {
    const game = games.get(s);
    const me = s.entities.get(s.entities.playerId);
    if (!game || !me || s.hud.screen !== 'playing' || me.vehicle !== null || me.downedS > 0) return null;
    if (s.hud.warning > 0 || s.sim.pursuit.state === 'chasing' || s.sim.pursuit.state === 'searching') return null;
    if (game.stopped || game.missions.running !== null || game.missions.result !== null || game.opening.running || game.perks.busy) return null;
    if (directorOf(s)?.current || kuManagerOf(s)?.active || worldInteractionsOf(s)?.seats.sitting) return null;
    if (campusJobsOf(s)?.jobs.routine || campusSportsOf(s)?.active) return null;
    const people = npcInteractionsOf(s);
    if (people && (people.talk.activeSession !== null || people.indoor.isKaraokeActive)) return null;
    return campusCodexOf(s)?.api.isOpen || viewTaken() ? null : game;
  };

  const forget = (): void => {
    near = null;
    last = null;
    mine = null;
    chewS = 0;
  };

  return {
    name: MODULE_NAME,
    get system() { return system; },
    get near() { return near; },
    get tasted() { return tastedOf(games.get(s) ?? null); },
    get last() { return last; },
    async init() {
      system ??= new FoodStallsSystem(s);
    },
    tick: {
      script({ dt }) {
        if (!system) return;
        chewS = Math.max(0, chewS - dt);
        const game = freeGame();
        const at = s.entities.get(s.entities.playerId)?.position;
        const offered = near;
        near = game && at ? nearestStall(at, (site) => system!.footY(site)) : null;
        // Who else owns the prompt also owns the key.
        if (!game || !near || near !== offered || mine === null || s.hud.prompt !== mine || !s.input.pressed('interact')) return;
        last = taste(game, near);
        if (last.paid) interactionsOf(s)?.play('kioskUse', near.x, near.z, 'counter');
        chewS = CHEW_S;
        if (!last.paid) cue('error');
        else cue(last.rewardWon > 0 ? 'receipt' : 'relief');
      },
      resolve() {
        mine = null;
        if (!near || chewS > 0 || s.hud.screen !== 'playing' || s.hud.prompt !== null) return;
        mine = { key: 'E', text: promptOf(near) };
        s.hud.prompt = mine;
      },
    },
    frame: {
      stream() { system?.updateCulling(); },
      animate() {
        system?.updateNight();
        system?.updateFonts();
      },
    },
    reset() {
      forget();
      games.delete(s);
    },
    dispose() {
      system?.dispose();
      system = null;
      forget();
    },
  };
}

export const createModule: ModuleFactory = (s) => createAnamFoodStalls(s);

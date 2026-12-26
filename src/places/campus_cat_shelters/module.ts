/**
 * GameModule 'campus_cat_shelters': five feeding stations for the cats of the campus.
 * E at one of them fills the bowls and opens the card of its cat beside the game, which goes on. Caring for all five pays COMPLETE_REWARD_WON once.
 *
 * Register between campusClubFair and weatherLife in src/app/modules.ts, see patches/w20_campus_cat_shelters_wiring.patch. The prompt depends
 * on that place: src/gameplay and the places before it write the prompt of a tick first, and this module only fills what is still empty.
 */
import { interactionsOf } from '../../actors/hero_interactions/types.ts';
import { OVERLAYS } from '../../actors/campus_banter/neighbours.ts';
import { cue } from '../../audio/cues.ts';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { campusCodexOf } from '../../gameplay/campus_codex/module.ts';
import { campusJobsOf } from '../../gameplay/campus_jobs/module.ts';
import { campusQuizOf } from '../../gameplay/campus_quiz/module.ts';
import { campusRunningClubOf } from '../../gameplay/campus_running_club/module.ts';
import { campusSportsOf } from '../../gameplay/campus_sports/module.ts';
import { directorOf } from '../../gameplay/dynamic_events/module.ts';
import { Game } from '../../gameplay/game.ts';
import { kuManagerOf } from '../../gameplay/ku_activities/module.ts';
import { npcInteractionsOf } from '../../gameplay/npc_interactions/module.ts';
import { worldInteractionsOf } from '../../gameplay/world_interactions/module.ts';
import { CareCard, cardFor } from './card.ts';
import type { CardContent } from './card.ts';
import { care, fedOf } from './care.ts';
import { CARE_PROMPT, CLOSE_PROMPT, LEAVE_RADIUS_M, MODULE_NAME, nearestShelter } from './sites.ts';
import type { ShelterSite } from './sites.ts';
import { CareSound } from './sound.ts';
import type { CareSoundOptions } from './sound.ts';
import { CatSheltersSystem } from './system.ts';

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

export interface CampusCatSheltersOptions extends CareSoundOptions {
  /** Keeps the card off the page. */
  readonly headless?: boolean;
}

export interface CampusCatSheltersModule extends GameModule {
  readonly system: CatSheltersSystem | null;
  readonly sound: CareSound | null;
  /** The card that is open, or null. */
  readonly open: CardContent | null;
  /** Set of shelters that have been cared for. */
  readonly fed: number;
  close(): void;
}

/**
 * Cards, conversations, cameras and activities of all other modules. The card of this module carries the class cs-root as well, so whatever
 * the shared list says about that name is replaced by the panel of campus_sports alone.
 */
export const OTHER_OVERLAYS = [
  ...OVERLAYS.split(', ').filter((q) => !q.includes('.cs-')), '.cs-root:not([hidden]):not(.ccs-root)', '.cb-root .cb-card',
].join(', ');
const viewTaken = (): boolean =>
  typeof document !== 'undefined' && typeof document.querySelector === 'function' && document.querySelector(OTHER_OVERLAYS) !== null;

export function createCampusCatShelters(s: Services, options: CampusCatSheltersOptions = {}): CampusCatSheltersModule {
  noteGames();
  /** One object for each prompt, so that a frame makes none and the owner of a prompt can be told by it. */
  const carePrompt = { key: 'E', text: CARE_PROMPT };
  const closePrompt = { key: 'E', text: CLOSE_PROMPT };
  let system: CatSheltersSystem | null = null;
  let sound: CareSound | null = null;
  let card: CareCard | null = null;
  /** The shelter within reach, as of this tick. */
  let near: ShelterSite | null = null;
  /** The prompt this module put on the screen. E counts only while it is still there. */
  let mine: Services['hud']['prompt'] = null;
  let footY: (site: ShelterSite) => number = () => 0;
  let off: (() => void)[] = [];

  const close = (): void => {
    if (!card?.content) return;
    card.hide();
    cue('back');
  };

  /** The running Game while the player is on foot, awake and has nothing else going on. */
  const freeGame = (): Game | null => {
    const game = games.get(s);
    const me = s.entities.get(s.entities.playerId);
    if (!game || !me || s.hud.screen !== 'playing' || me.vehicle !== null || me.downedS > 0) return null;
    if (s.hud.warning > 0 || s.sim.pursuit.state === 'chasing' || s.sim.pursuit.state === 'searching') return null;
    if (game.stopped || game.missions.running !== null || game.missions.result !== null || game.opening.running || game.perks.busy) return null;
    if (directorOf(s)?.current || kuManagerOf(s)?.active || worldInteractionsOf(s)?.seats.sitting) return null;
    if (campusJobsOf(s)?.jobs.routine || campusSportsOf(s)?.active || campusQuizOf(s)?.quiz.round || campusRunningClubOf(s)?.run) return null;
    const people = npcInteractionsOf(s);
    if (people && (people.talk.activeSession !== null || people.indoor.isKaraokeActive)) return null;
    return campusCodexOf(s)?.api.isOpen || viewTaken() ? null : game;
  };

  const script = (): void => {
    if (!system || !card) return;
    const at = s.entities.get(s.entities.playerId)?.position;
    const shown = card.content;
    // Everything else is asked only beside a shelter.
    const beside = at ? nearestShelter(at, footY) : null;
    const game = beside || shown ? freeGame() : null;
    near = game ? beside : null;
    const pressed = s.input.pressed('interact');
    if (shown) {
      const gone = !at || !((at.x - shown.site.x) ** 2 + (at.z - shown.site.z) ** 2 <= LEAVE_RADIUS_M ** 2);
      if (!game || gone || pressed) close();
      return;
    }
    // Who else owns the prompt also owns the key.
    if (!pressed || !game || !near || mine === null || s.hud.prompt !== mine) return;
    const result = care(game, near);
    interactionsOf(s)?.play('inspectPickup', near.x, near.z, 'pet');
    system.setFull(result.mask);
    card.show(cardFor(near, result, game.g.progress.day));
    cue('page');
    sound?.play(result.fresh);
    if (result.rewardWon > 0) cue('receipt');
  };

  const resolve = (): void => {
    mine = null;
    if (!card || s.hud.screen !== 'playing' || s.hud.prompt !== null) return;
    if (card.content) mine = closePrompt;
    else if (near) mine = carePrompt;
    s.hud.prompt = mine;
  };

  /** Escape closes the card first. The game would open its menu otherwise. */
  const onKey = (e: KeyboardEvent): void => {
    if (e.code !== 'Escape' || !card?.content || s.hud.screen !== 'playing') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) close();
  };
  /**
   * While the mouse steers the view, the browser keeps Escape for itself and only takes the mouse away, which src/ui answers with the menu.
   * A window that has lost the focus is left to src/ui.
   */
  const onPointer = (e: Event): void => {
    if (!card?.content || s.hud.screen !== 'playing' || document.pointerLockElement !== null || !document.hasFocus()) return;
    e.stopImmediatePropagation();
    close();
  };
  /** Frames stop in a hidden tab, so the sound has to stop here. */
  const onVisibility = (): void => { if (document.hidden) sound?.stop(); };
  const listen = (): void => {
    if (options.headless || typeof window === 'undefined' || typeof document === 'undefined') return;
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerlockchange', onPointer, true);
    document.addEventListener('visibilitychange', onVisibility);
    off.push(() => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerlockchange', onPointer, true);
      document.removeEventListener('visibilitychange', onVisibility);
    });
  };

  return {
    name: MODULE_NAME,
    get system() { return system; },
    get sound() { return sound; },
    get open() { return card?.content ?? null; },
    get fed() { return fedOf(games.get(s) ?? null); },
    close,
    async init() {
      if (system) return;
      const made = (system = new CatSheltersSystem(s));
      footY = (site) => made.footY(site);
      sound = new CareSound(options);
      card = new CareCard(close, options.headless ?? false);
      listen();
    },
    tick: { script, resolve },
    frame: {
      stream() { system?.updateCulling(); },
      animate() {
        system?.updateWeather();
        // A save that has just been read fills the bowls as well.
        system?.setFull(fedOf(games.get(s) ?? null));
      },
      // The rules stand still behind a menu, so card and sound have to leave here.
      ui() {
        if (card?.content && (s.hud.screen !== 'playing' || viewTaken())) close();
        if (s.hud.screen !== 'playing' && sound?.sounding) sound.stop();
        sound?.update();
      },
    },
    reset() {
      card?.hide();
      sound?.stop();
      near = null;
      mine = null;
      games.delete(s);
    },
    dispose() {
      for (const f of off) f();
      off = [];
      card?.dispose();
      sound?.dispose();
      system?.dispose();
      card = null;
      sound = null;
      system = null;
      near = null;
      mine = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createCampusCatShelters(s);

/**
 * GameModule 'campus_club_fair': six tents of the 동아리 박람회 around 민주광장, 중앙광장 and 본관.
 * E near a tent opens the card of its club beside the game, which goes on. Visiting all six pays COMPLETE_REWARD_WON once.
 *
 * Register right after campusFestival in src/app/modules.ts, see patches/w16_campus_club_fair_wiring.patch. The prompt depends on that
 * place: src/gameplay writes the prompt of a tick first, campus_boards and anam_food_stalls come next, and this module only fills what is
 * still empty. The animals, which come later, leave a prompt alone that is already there.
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
import { BoothCard, cardFor } from './card.ts';
import type { CardContent } from './card.ts';
import { LEAVE_RADIUS_M, MODULE_NAME, nearestBooth } from './sites.ts';
import type { BoothSite } from './sites.ts';
import { ClubFairSystem } from './system.ts';
import { visit, visitedOf } from './visits.ts';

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

export const VISIT_PROMPT = '동아리 부스 구경하기';
export const CLOSE_PROMPT = '부스 소개 닫기';

export interface CampusClubFairOptions {
  /** Keeps the card off the page. */
  readonly headless?: boolean;
}

export interface CampusClubFairModule extends GameModule {
  readonly system: ClubFairSystem | null;
  /** The card that is open, or null. */
  readonly open: CardContent | null;
  /** Set of tents that have been visited. */
  readonly visited: number;
  close(): void;
}

/** Photo mode, or a notice of campus_boards on the page. */
const viewTaken = (): boolean =>
  typeof document !== 'undefined' && typeof document.querySelector === 'function' && document.querySelector('#ui.pa-photo-active, #ui .ui.shooting, .cb-root .cb-card') !== null;

export function createCampusClubFair(s: Services, options: CampusClubFairOptions = {}): CampusClubFairModule {
  noteGames();
  /** One object for each prompt, so that a frame makes none and the owner of a prompt can be told by it. */
  const visitPrompt = { key: 'E', text: VISIT_PROMPT };
  const closePrompt = { key: 'E', text: CLOSE_PROMPT };
  let system: ClubFairSystem | null = null;
  let card: BoothCard | null = null;
  /** The tent within reach, as of this tick. */
  let near: BoothSite | null = null;
  /** The prompt this module put on the screen. E counts only while it is still there. */
  let mine: Services['hud']['prompt'] = null;
  let footY: (site: BoothSite) => number = () => 0;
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
    if (campusJobsOf(s)?.jobs.routine || campusSportsOf(s)?.active) return null;
    const people = npcInteractionsOf(s);
    if (people && (people.talk.activeSession !== null || people.indoor.isKaraokeActive)) return null;
    return campusCodexOf(s)?.api.isOpen || viewTaken() ? null : game;
  };

  const script = (): void => {
    if (!system || !card) return;
    const at = s.entities.get(s.entities.playerId)?.position;
    const shown = card.content;
    // Everything else is asked only beside a tent.
    const beside = at ? nearestBooth(at, footY) : null;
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
    const result = visit(game, near);
    interactionsOf(s)?.play('waveGreet', near.x, near.z);
    card.show(cardFor(near, result));
    cue('page');
    if (result.rewardWon > 0) cue('receipt');
  };

  const resolve = (): void => {
    mine = null;
    if (!card || s.hud.screen !== 'playing' || s.hud.prompt !== null) return;
    if (card.content) mine = closePrompt;
    else if (near) mine = visitPrompt;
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
  const listen = (): void => {
    if (options.headless || typeof window === 'undefined' || typeof document === 'undefined') return;
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerlockchange', onPointer, true);
    off.push(() => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerlockchange', onPointer, true);
    });
  };

  return {
    name: MODULE_NAME,
    get system() { return system; },
    get open() { return card?.content ?? null; },
    get visited() { return visitedOf(games.get(s) ?? null); },
    close,
    async init() {
      if (system) return;
      const made = (system = new ClubFairSystem(s));
      footY = (site) => made.footY(site);
      card = new BoothCard(close, options.headless ?? false);
      listen();
    },
    tick: { script, resolve },
    frame: {
      stream() { system?.updateCulling(); },
      animate() { system?.updateNight(); },
      // The rules stand still behind a menu, so the card has to leave here.
      ui() { if (card?.content && (s.hud.screen !== 'playing' || viewTaken())) close(); },
    },
    reset() {
      card?.hide();
      near = null;
      mine = null;
      games.delete(s);
    },
    dispose() {
      for (const f of off) f();
      off = [];
      card?.dispose();
      system?.dispose();
      card = null;
      system = null;
      near = null;
      mine = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createCampusClubFair(s);

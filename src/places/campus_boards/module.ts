/**
 * GameModule 'campus_boards': eight bulletin boards with 대자보, club posters and notices on the paths of the campus.
 * E near a board opens its notice beside the game, which goes on. Reading all eight pays COMPLETE_REWARD_WON once.
 *
 * Register right after campusMonuments in src/app/modules.ts, see patches/w9_campus_boards_wiring.patch. The prompt depends on that
 * place: src/gameplay writes the prompt of a tick first, and the animals, which come later, leave a prompt alone that is already there.
 */
import { interactionsOf } from '../../actors/hero_interactions/types.ts';
import { cue } from '../../audio/cues.ts';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { campusCodexOf } from '../../gameplay/campus_codex/module.ts';
import { directorOf } from '../../gameplay/dynamic_events/module.ts';
import { Game } from '../../gameplay/game.ts';
import { kuManagerOf } from '../../gameplay/ku_activities/module.ts';
import { npcInteractionsOf } from '../../gameplay/npc_interactions/module.ts';
import { worldInteractionsOf } from '../../gameplay/world_interactions/module.ts';
import { NoticeCard, cardFor } from './card.ts';
import type { CardContent } from './card.ts';
import { BoardCollection } from './collection.ts';
import { LEAVE_RADIUS_M, MODULE_NAME, nearestBoard } from './sites.ts';
import type { BoardSite } from './sites.ts';
import { CampusBoardsSystem } from './system.ts';

/** Notes the running Game of each Services on its first tick, as the modules of src/gameplay do. */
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

export const READ_PROMPT = '게시판 살펴보기';
export const CLOSE_PROMPT = '게시판 닫기';

export interface CampusBoardsOptions {
  /** Keeps the card off the page. */
  readonly headless?: boolean;
}

export interface CampusBoardsModule extends GameModule {
  readonly system: CampusBoardsSystem | null;
  readonly collection: BoardCollection | null;
  /** The notice that is open, or null. */
  readonly open: CardContent | null;
  close(): void;
}

const inPhotoView = (): boolean =>
  typeof document !== 'undefined' && typeof document.querySelector === 'function' && document.querySelector('#ui.pa-photo-active, #ui .ui.shooting') !== null;

export function createCampusBoards(s: Services, options: CampusBoardsOptions = {}): CampusBoardsModule {
  noteGames();
  let system: CampusBoardsSystem | null = null;
  let collection: BoardCollection | null = null;
  let card: NoticeCard | null = null;
  let game: Game | null = null;
  /** The board within reach, as of this tick. */
  let near: BoardSite | null = null;
  /** The prompt this module put on the screen. E counts only while it is still there. */
  let mine: Services['hud']['prompt'] = null;
  let off: (() => void)[] = [];

  const close = (): void => {
    if (!card?.content) return;
    card.hide();
    cue('back');
  };

  /** On foot, awake and with nothing else going on. */
  const free = (): boolean => {
    const me = s.entities.get(s.entities.playerId);
    if (!me || s.hud.screen !== 'playing' || me.vehicle !== null || me.downedS > 0) return false;
    if (s.hud.warning > 0 || s.sim.pursuit.state === 'chasing' || s.sim.pursuit.state === 'searching') return false;
    if (game && (game.stopped || game.missions.running !== null || game.missions.result !== null || game.opening.running || game.perks.busy)) return false;
    if (directorOf(s)?.current || kuManagerOf(s)?.active || worldInteractionsOf(s)?.seats.sitting) return false;
    const people = npcInteractionsOf(s);
    if (people && (people.talk.activeSession !== null || people.indoor.isKaraokeActive)) return false;
    return !campusCodexOf(s)?.api.isOpen && !inPhotoView();
  };

  const open = (site: BoardSite): void => {
    if (!card || !collection) return;
    const { count, rewardWon } = collection.read(site);
    interactionsOf(s)?.play('kioskUse', site.x, site.z);
    card.show(cardFor(site, { mask: collection.mask, count, rewardWon }));
    cue('page');
    if (rewardWon > 0) cue('receipt');
  };

  const tick = (): void => {
    if (!system || !collection || !card) return;
    const running = games.get(s) ?? null;
    if (running !== game) {
      game = running;
      collection.attach(game);
    }
    const mayRead = free();
    const at = s.entities.get(s.entities.playerId)?.position;
    near = mayRead && at ? nearestBoard(at, (site) => system!.footY(site)) : null;
    // Who else owns the prompt also owns the key.
    const pressed = s.input.pressed('interact');
    const asked = pressed && mine !== null && s.hud.prompt === mine;

    const shown = card.content;
    if (shown) {
      const gone = !at || Math.hypot(at.x - shown.site.x, at.z - shown.site.z) > LEAVE_RADIUS_M;
      if (!mayRead || gone || pressed) close();
      return;
    }
    if (asked && near) open(near);
  };

  const prompt = (): void => {
    mine = null;
    if (!card || s.hud.screen !== 'playing' || s.hud.prompt !== null) return;
    if (card.content) mine = { key: 'E', text: CLOSE_PROMPT };
    else if (near) mine = { key: 'E', text: READ_PROMPT };
    s.hud.prompt = mine;
  };

  /** Escape closes the notice first. The game would open its menu otherwise. */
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
    get collection() { return collection; },
    get open() { return card?.content ?? null; },
    close,
    async init() {
      if (system) return;
      system = new CampusBoardsSystem(s);
      collection = new BoardCollection(s);
      card = new NoticeCard(close, options.headless ?? false);
      listen();
    },
    tick: { script: tick, resolve: prompt },
    frame: {
      stream() { system?.updateCulling(); },
      animate() {
        system?.updateNight();
        system?.updateFonts();
      },
      // The rules stand still behind a menu, so the card has to leave here.
      ui() { if (card?.content && (s.hud.screen !== 'playing' || inPhotoView())) close(); },
    },
    reset() {
      card?.hide();
      near = null;
      mine = null;
      game = null;
      games.delete(s);
      collection?.reload();
    },
    dispose() {
      for (const f of off) f();
      off = [];
      card?.dispose();
      system?.dispose();
      card = null;
      system = null;
      collection = null;
      game = null;
      near = null;
      mine = null;
    },
  };
}

export const createModule: ModuleFactory = (s) => createCampusBoards(s);

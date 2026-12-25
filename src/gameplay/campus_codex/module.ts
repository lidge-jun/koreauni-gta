import { cue } from '../../audio/cues.ts';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { Game } from '../game.ts';
import { CODEX_COUNT, CODEX_MILESTONES } from './catalog.ts';
import type { CodexMilestone } from './catalog.ts';
import { CampusCodexDrawer } from './drawer.ts';
import type { CodexTab } from './drawer.ts';
import { CampusCodexTracker } from './tracker.ts';
import type { CodexSnapshot, CodexUpdate } from './tracker.ts';

/** Notes the running Game of each Services on its first tick, as photo_challenge and the other gameplay modules do. */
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

/** Seconds between two looks at the game. */
const SCAN_S = 0.5;
/** More new entries than this at once, such as from an older save, share one card. */
const CARDS_AT_ONCE = 2;

const won = (n: number): string => '₩' + n.toLocaleString('ko-KR');

export interface CampusCodexOptions {
  readonly headless?: boolean;
}

export interface CampusCodexAPI {
  readonly moduleName: 'campus_codex';
  readonly milestones: readonly CodexMilestone[];
  readonly isOpen: boolean;
  readonly tab: CodexTab;
  /** The list leaves out what is already unlocked. */
  readonly pendingOnly: boolean;
  /** False when a menu, the title or a camera view is on screen. */
  open(): boolean;
  close(): void;
  /** Returns whether the drawer is open afterwards. */
  toggle(): boolean;
  select(tab: CodexTab): void;
  showPendingOnly(on: boolean): void;
  snapshot(): CodexSnapshot;
  isUnlocked(id: string): boolean;
  /** Looks at the game now, without waiting for the next regular scan. */
  scan(): CodexUpdate | null;
  onUpdate(listener: (update: CodexUpdate) => void): () => void;
}

declare global {
  interface Window {
    __campusCodex?: CampusCodexAPI;
  }
}

const running = new WeakMap<Services, { api: CampusCodexAPI; drawer: CampusCodexDrawer }>();
/** For tests and tools. */
export const campusCodexOf = (s: Services): { api: CampusCodexAPI; drawer: CampusCodexDrawer } | null => running.get(s) ?? null;

const isTyping = (target: EventTarget | null): boolean => {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  return el?.isContentEditable === true || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el?.tagName ?? '');
};

/** phone_apps marks #ui in photo mode; src/ui marks its own layer while the phone camera is up. */
const inPhotoView = (): boolean =>
  typeof document !== 'undefined' && document.querySelector('#ui.pa-photo-active, #ui .ui.shooting') !== null;

/**
 * GameModule 'campus_codex' ('고대 생활 도감'): 36 milestones of campus life, found by watching saves, events, place, time and weather.
 * J opens and closes the drawer.
 */
export function createCampusCodex(s: Services, options: CampusCodexOptions = {}): GameModule {
  noteGames();
  const tracker = new CampusCodexTracker(s);
  let drawer: CampusCodexDrawer | null = null;
  let off: (() => void)[] = [];
  let sinceScan = 0;

  const announce = (u: CodexUpdate): void => {
    if (!drawer) return;
    const label = '고대 생활 도감 ' + u.count + '/' + CODEX_COUNT;
    if (u.unlocked.length > CARDS_AT_ONCE) {
      drawer.notify({ kind: 'milestone', label, title: '새 기록 ' + u.unlocked.length + '건', note: '축하 용돈 ' + won(u.rewardWon) + '. J 키로 도감 보기' });
    } else {
      // A lucky day raises the sum, so a single entry shows what really arrived.
      for (const m of u.unlocked) drawer.notify({ kind: 'milestone', label, title: m.title, note: '축하 용돈 ' + won(u.unlocked.length === 1 ? u.rewardWon : m.rewardWon) + '. J 키로 도감 보기' });
    }
    if (u.promotedTo) drawer.notify({ kind: 'rank', label: '칭호 승급', title: u.promotedTo, note: '승급 보너스 ' + won(u.bonusWon) });
    cue(u.promotedTo ? 'receipt' : 'stamp');
    drawer.refresh();
  };

  const onKey = (e: KeyboardEvent): void => {
    if (!drawer) return;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (!drawer.isOpen) {
      if (e.code !== 'KeyJ' || !plain || e.repeat || isTyping(e.target) || !drawer.open()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      cue('open');
      return;
    }
    // While the drawer is open the game does not see the keyboard. The browser still does, so Tab and Enter work in the drawer.
    e.stopImmediatePropagation();
    if ((e.code !== 'KeyJ' || !plain || isTyping(e.target)) && e.code !== 'Escape') {
      drawer.keydown(e);
      return;
    }
    e.preventDefault();
    if (e.repeat) return;
    drawer.close();
    cue('back');
  };

  const api: CampusCodexAPI = {
    moduleName: 'campus_codex',
    milestones: CODEX_MILESTONES,
    get isOpen() { return drawer?.isOpen ?? false; },
    get tab() { return drawer?.tab ?? 'all'; },
    get pendingOnly() { return drawer?.pendingOnly ?? false; },
    open: () => drawer?.open() ?? false,
    close: () => { drawer?.close(); },
    toggle: () => drawer?.toggle() ?? false,
    select: (tab) => { drawer?.select(tab); },
    showPendingOnly: (on) => { drawer?.showPendingOnly(on); },
    snapshot: () => tracker.snapshot(),
    isUnlocked: (id) => tracker.isUnlocked(id),
    scan: () => (drawer ? tracker.scan() : null),
    onUpdate: (listener) => tracker.onUpdate(listener),
  };

  const stop = (): void => {
    for (const f of off) f();
    off = [];
    drawer?.dispose();
    drawer = null;
    tracker.dispose();
    if (running.get(s)?.api === api) running.delete(s);
    if (typeof window !== 'undefined' && window.__campusCodex === api) delete window.__campusCodex;
  };

  return {
    name: 'campus_codex',
    async init() {
      stop();
      tracker.reset();
      sinceScan = 0;
      drawer = new CampusCodexDrawer({
        headless: options.headless ?? false,
        allowed: () => s.hud.screen === 'playing' && !inPhotoView(),
        snapshot: () => tracker.snapshot(),
      });
      off.push(
        tracker.onUpdate(announce),
        s.events.on('money.changed', (e) => { tracker.onMoney(e); }),
        s.events.on('mission.changed', (e) => { tracker.onMission(e); }),
      );
      running.set(s, { api, drawer });
      if (typeof window === 'undefined') return;
      window.__campusCodex = api;
      window.addEventListener('keydown', onKey, true);
      off.push(() => { window.removeEventListener('keydown', onKey, true); });
    },
    tick: {
      script({ dt }) {
        // Behind the title the Game has not read its save yet; behind a menu the rules stand still.
        if (!drawer || (s.hud.screen !== 'playing' && s.hud.screen !== 'result')) return;
        const game = games.get(s);
        if (game) tracker.attachGame(game);
        sinceScan += dt;
        if (sinceScan < SCAN_S || game?.opening.running) return;
        sinceScan = 0;
        tracker.scan();
        drawer.refresh();
      },
    },
    frame: {
      ui({ frameDt }) { drawer?.frame(frameDt); },
    },
    reset() {
      if (!drawer) return;
      sinceScan = 0;
      tracker.reset();
      drawer.close(false);
      drawer.clearCards();
    },
    dispose: stop,
  };
}

export const createModule: ModuleFactory = (s) => createCampusCodex(s);

/**
 * GameModule 'campus_busking': acoustic stages at 민주광장, 참살이길 and 하나스퀘어 that play live from 15:00 to 23:30 while it does not rain.
 * E at a stage puts TIP_WON into the case, or claps when the wallet is too light. A tip brings an encore, and the first one at every stage a
 * better name in the neighbourhood.
 *
 * Register right behind campusClocks, before beophuDistrict, in src/app/modules.ts (see patches/w19_campus_busking_wiring.patch). The prompt
 * depends on that place: src/gameplay writes the prompt of a tick first, and everybody after it leaves alone what is already there.
 */
import { interactionsOf } from '../../actors/hero_interactions/types.ts';
import { cue } from '../../audio/cues.ts';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { campusCodexOf } from '../../gameplay/campus_codex/module.ts';
import { campusJobsOf } from '../../gameplay/campus_jobs/module.ts';
import { campusQuizOf } from '../../gameplay/campus_quiz/module.ts';
import { campusRunningClubOf } from '../../gameplay/campus_running_club/module.ts';
import { campusShuttleOf } from '../../gameplay/campus_shuttle_travel/module.ts';
import { campusSportsOf } from '../../gameplay/campus_sports/module.ts';
import { directorOf } from '../../gameplay/dynamic_events/module.ts';
import { Game } from '../../gameplay/game.ts';
import { kuManagerOf } from '../../gameplay/ku_activities/module.ts';
import { npcInteractionsOf } from '../../gameplay/npc_interactions/module.ts';
import { worldInteractionsOf } from '../../gameplay/world_interactions/module.ts';
import { BuskingPerformer } from './performer.ts';
import type { PerformerOptions } from './performer.ts';
import {
  BUSKING_SITES, COOLDOWN_S, COUNT_KEY, countTipped, FAME_FIRST_TIP, FAME_KEY, FLOOR_M, isPerforming, MODULE_NAME, nearestSite, promptFor, SITE_COUNT,
  TIP_RADIUS_M, TIP_REASON, TIP_WON, tipCount, TIPPED_KEY, tippedMask,
} from './sites.ts';
import type { BuskingSite, BuskingSiteId } from './sites.ts';
import { BuskingSystem } from './system.ts';

/** Notes the running Game of each Services on its first tick, as anam_food_stalls and the modules of src/gameplay do. */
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

/** For looking only: every value is read from the running game, and nothing can be set. */
export interface CampusBuskingApi {
  readonly sites: readonly Readonly<{ id: BuskingSiteId; label: string; song: string; x: number; z: number }>[];
  /** The stage that can be heard right now. */
  readonly activeId: BuskingSiteId | null;
  readonly playing: boolean;
  readonly tippedMask: number;
  readonly tipCount: number;
  readonly drawCalls: number;
}
declare global {
  interface Window {
    __campusBusking?: CampusBuskingApi;
  }
}

export type CampusBuskingOptions = PerformerOptions;
export interface TipResult {
  readonly site: BuskingSiteId;
  /** False for applause. */
  readonly paid: boolean;
  /** True for the first tip at this stage. */
  readonly fresh: boolean;
}
export interface CampusBuskingModule extends GameModule {
  readonly system: BuskingSystem | null;
  readonly performer: BuskingPerformer | null;
  /** The stage whose case is within reach, as of this tick. */
  readonly near: BuskingSite | null;
  readonly cooldownS: number;
  readonly last: TipResult | null;
  readonly api: CampusBuskingApi;
}

const TOAST_S = 5;
/** Photo mode, or a notice of campus_boards on the page. */
const viewTaken = (): boolean =>
  typeof document !== 'undefined' && typeof document.querySelector === 'function'
  && document.querySelector('#ui.pa-photo-active, #ui .ui.shooting, .cb-root .cb-card') !== null;
const watching = (): boolean =>
  typeof window !== 'undefined' && ((window as { __campusViewpoints?: { activeId?: unknown } }).__campusViewpoints?.activeId ?? null) !== null;

/** Money, set of stages, number of tips and good name go into the same save. */
function tip(game: Game, site: BuskingSite): TipResult {
  const { progress } = game.g;
  game.pay(-TIP_WON, TIP_REASON);
  const before = tippedMask(progress[TIPPED_KEY]);
  const after = before | (1 << site.index);
  const fresh = after !== before;
  progress[TIPPED_KEY] = after;
  progress[COUNT_KEY] = tipCount(progress[COUNT_KEY]) + 1;
  if (fresh) progress[FAME_KEY] = (progress[FAME_KEY] ?? 0) + FAME_FIRST_TIP;
  const place = countTipped(after) + '/' + SITE_COUNT;
  game.voice.toast('앵콜! ' + site.song, fresh ? '첫 팁 ₩1,000 · 명성 +' + FAME_FIRST_TIP + ' · 버스킹 무대 ' + place : '팁 ₩1,000 · 지금까지 ' + progress[COUNT_KEY] + '번 응원했습니다', 'good', TOAST_S);
  game.save();
  return { site: site.id, paid: true, fresh };
}

export function createCampusBusking(s: Services, options: CampusBuskingOptions = {}): CampusBuskingModule {
  noteGames();
  let system: BuskingSystem | null = null;
  let performer: BuskingPerformer | null = null;
  let near: BuskingSite | null = null;
  let last: TipResult | null = null;
  let restS = 0;
  /** The prompt this module put on the screen. E counts only while it is still there. */
  let mine: Services['hud']['prompt'] = null;

  const progress = (key: string): unknown => games.get(s)?.g.progress[key];
  const api: CampusBuskingApi = Object.freeze({
    sites: Object.freeze(BUSKING_SITES.map(({ id, label, song, x, z }) => Object.freeze({ id, label, song, x, z }))),
    get activeId() { return performer?.stats.activeId ?? null; },
    get playing() { return (performer?.stats.activeId ?? null) !== null; },
    get tippedMask() { return tippedMask(progress(TIPPED_KEY)); },
    get tipCount() { return tipCount(progress(COUNT_KEY)); },
    get drawCalls() { return system?.stats().visibleDrawCalls ?? 0; },
  });

  /** The running Game while the player is on foot, awake and has nothing else going on. */
  const freeGame = (): Game | null => {
    const game = games.get(s);
    const me = s.entities.get(s.entities.playerId);
    if (!game || !me || s.hud.screen !== 'playing' || me.vehicle !== null || me.downedS > 0) return null;
    if (s.hud.timer !== null || s.hud.warning > 0 || s.sim.pursuit.state === 'chasing' || s.sim.pursuit.state === 'searching') return null;
    if (game.stopped || game.missions.running !== null || game.missions.result !== null || game.opening.running || game.perks.busy) return null;
    if (directorOf(s)?.current || kuManagerOf(s)?.active || worldInteractionsOf(s)?.seats.sitting) return null;
    if (campusJobsOf(s)?.jobs.routine || campusSportsOf(s)?.active || campusQuizOf(s)?.quiz.round || (campusShuttleOf(s)?.phase ?? null) !== null) return null;
    if ((campusRunningClubOf(s)?.run ?? null) !== null) return null;
    const people = npcInteractionsOf(s);
    if (people && (people.talk.activeSession !== null || people.indoor.isKaraokeActive)) return null;
    return campusCodexOf(s)?.api.isOpen || watching() || viewTaken() ? null : game;
  };
  /** 하나스퀘어 has rooms below its lawn, so the height counts as well. */
  const inReach = (): BuskingSite | null => {
    const at = s.entities.get(s.entities.playerId)?.position;
    const site = at && system ? nearestSite(at, TIP_RADIUS_M) : null;
    return site && Math.abs(system!.footY(site) - at!.y) <= FLOOR_M ? site : null;
  };

  const answer = (game: Game, site: BuskingSite): void => {
    restS = COOLDOWN_S;
    if (game.g.money < TIP_WON) {
      last = { site: site.id, paid: false, fresh: false };
      game.voice.toast(site.label, '따뜻한 박수를 보냈습니다. 버스커가 활짝 웃으며 인사합니다.', 'info', TOAST_S);
      performer?.applaud();
      cue('relief');
      return;
    }
    last = tip(game, site);
    const line = site.thanks[last.fresh ? 0 : 1];
    if (performer) performer.ownLine = line;
    game.voice.quip('버스커', line, 0);
    performer?.encore();
    cue(last.fresh ? 'receipt' : 'relief');
  };

  const forget = (): void => {
    near = null;
    last = null;
    mine = null;
    restS = 0;
  };

  return {
    name: MODULE_NAME,
    get system() { return system; },
    get performer() { return performer; },
    get near() { return near; },
    get cooldownS() { return restS; },
    get last() { return last; },
    api,
    async init() {
      system ??= new BuskingSystem(s);
      performer ??= new BuskingPerformer(s, options);
      if (typeof window !== 'undefined') window.__campusBusking = api;
    },
    tick: {
      script({ dt }) {
        if (!system) return;
        restS = Math.max(0, restS - dt);
        const offered = near;
        const game = isPerforming(s.environment) ? freeGame() : null;
        near = game ? inReach() : null;
        // Who else owns the prompt also owns the key.
        if (!game || !near || near !== offered || restS > 0 || mine === null || s.hud.prompt !== mine || !s.input.pressed('interact')) return;
        answer(game, near);
        interactionsOf(s)?.play('waveGreet', near.x, near.z);
      },
      resolve() {
        mine = null;
        if (!near || restS > 0 || s.hud.screen !== 'playing' || s.hud.prompt !== null) return;
        mine = { key: 'E', text: promptFor(games.get(s)?.g.money ?? 0) };
        s.hud.prompt = mine;
      },
    },
    frame: {
      stream({ frameDt }) { system?.update(frameDt); },
      ui({ frameDt }) { performer?.update(frameDt); },
    },
    reset() {
      forget();
      games.delete(s);
      performer?.reset();
      system?.reset();
    },
    dispose() {
      forget();
      games.delete(s);
      performer?.dispose();
      system?.dispose();
      performer = null;
      system = null;
      if (typeof window !== 'undefined' && window.__campusBusking === api) delete window.__campusBusking;
    },
  };
}

export const createModule: ModuleFactory = (s) => createCampusBusking(s);

import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { Game } from '../game.ts';
import { TigerChime } from './audio.ts';
import {
  BADGE_TOTAL, MODULE_NAME, PICKUP_HEIGHT_M, PICKUP_RADIUS_M, SENSE_COOLDOWN_S, SENSE_RADIUS_M, TIGER_BADGES,
} from './catalog.ts';
import { BadgeTracker } from './tracker.ts';
import type { BadgePickup } from './tracker.ts';
import { BadgeVisuals } from './visuals.ts';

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

export interface NearestBadge {
  readonly id: string;
  readonly zone: string;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  /** On the ground plane, metres. */
  readonly distanceM: number;
}

/** Read-only view for QA: window.__tigerBadges. */
export interface TigerBadgesAPI {
  readonly count: number;
  readonly total: number;
  has(id: string): boolean;
  /** The nearest badge that is still hidden. Null when all are found or there is no player. */
  nearest(): NearestBadge | null;
}

declare global {
  interface Window {
    __tigerBadges?: TigerBadgesAPI;
  }
}

export interface TigerBadgesModule extends GameModule {
  readonly api: TigerBadgesAPI;
  /** Null before init and after dispose. */
  readonly visuals: BadgeVisuals | null;
}

export interface TigerBadgesOptions {
  readonly chime?: Pick<TigerChime, 'find' | 'glitter' | 'dispose'>;
}

const won = (n: number): string => '₩' + n.toLocaleString('ko-KR');

/**
 * GameModule 'tiger_badges': 15 hidden tiger badges around the campus and Anam-dong. Walking or riding up to one collects it,
 * without a key and without a prompt.
 */
export function createTigerBadges(s: Services, options: TigerBadgesOptions = {}): TigerBadgesModule {
  noteGames();
  const tracker = new BadgeTracker(s);
  let visuals: BadgeVisuals | null = null;
  let chime: TigerBadgesOptions['chime'] | null = null;
  let quietS = 0;
  const found = (index: number): boolean => tracker.hasAt(index);

  const nearestHidden = (x: number, z: number): { index: number; d: number } | null => {
    let index = -1;
    let d = Infinity;
    for (let i = 0; i < BADGE_TOTAL; i++) {
      const [bx, bz] = TIGER_BADGES[i]!.at;
      const e = Math.hypot(bx - x, bz - z);
      if (e < d && !found(i)) { d = e; index = i; }
    }
    return index < 0 ? null : { index, d };
  };

  const announce = (game: Game, p: BadgePickup): void => {
    chime?.find(p.milestone !== null);
    game.voice.toast('호랑이 배지 ' + p.count + '/' + BADGE_TOTAL + ' · ' + won(p.rewardWon), p.badge.name + '. ' + p.badge.line, 'good', 5.5);
    if (p.milestone) game.voice.toast(p.milestone.title, p.milestone.line + ' 보너스 ' + won(p.bonusWon), 'good', p.count === BADGE_TOTAL ? 9 : 7);
  };

  /** -1 when the badge is to the left of the picture, 1 to the right. */
  const side = (x: number, z: number): number => {
    const e = s.camera.matrixWorld.elements;
    const dx = x - e[12]!;
    const dz = z - e[14]!;
    const right = Math.hypot(e[0]!, e[2]!) * Math.hypot(dx, dz);
    return right > 1e-6 ? ((dx * e[0]! + dz * e[2]!) / right) * 0.7 : 0;
  };

  const api: TigerBadgesAPI = Object.freeze({
    get count() { return tracker.count; },
    get total() { return BADGE_TOTAL; },
    has: (id: string) => tracker.has(id),
    nearest(): NearestBadge | null {
      const me = s.entities.get(s.entities.playerId);
      const hit = me ? nearestHidden(me.position.x, me.position.z) : null;
      if (!hit) return null;
      const { id, zone, name, at } = TIGER_BADGES[hit.index]!;
      return { id, zone, name, x: at[0], z: at[1], distanceM: hit.d };
    },
  });

  return {
    name: MODULE_NAME,
    api,
    get visuals() { return visuals; },
    async init() {
      if (visuals) return;
      tracker.reset();
      quietS = 0;
      visuals = new BadgeVisuals(s);
      chime = options.chime ?? new TigerChime();
      if (typeof window !== 'undefined') window.__tigerBadges = api;
    },
    tick: {
      script({ dt }) {
        // As for the Game itself, the result slip is no menu. Behind the title the Game has not read its save yet.
        if (!visuals || (s.hud.screen !== 'playing' && s.hud.screen !== 'result')) return;
        const game = games.get(s);
        if (!game) return;
        tracker.attach(game);
        tracker.flush();
        quietS = Math.max(0, quietS - dt);
        const me = s.entities.get(s.entities.playerId);
        if (!me || me.downedS > 0 || game.opening.view || game.missions.view) return;

        const { x, y, z } = me.position;
        const hit = nearestHidden(x, z);
        if (!hit || hit.d > SENSE_RADIUS_M) return;
        const [bx, bz] = TIGER_BADGES[hit.index]!.at;
        const ground = s.world.ground(bx, bz);
        if (!ground || Math.abs(ground.y - y) > PICKUP_HEIGHT_M + hit.d) return;
        if (hit.d <= PICKUP_RADIUS_M && Math.abs(ground.y - y) <= PICKUP_HEIGHT_M) {
          const pickup = tracker.collect(hit.index);
          if (!pickup) return;
          visuals.leave(hit.index);
          quietS = SENSE_COOLDOWN_S;
          announce(game, pickup);
        } else if (quietS === 0) {
          quietS = SENSE_COOLDOWN_S;
          chime?.glitter(1 - hit.d / SENSE_RADIUS_M, side(bx, bz));
        }
      },
    },
    frame: {
      animate({ frameDt }) {
        const { x, z } = s.camera.position;
        visuals?.update(frameDt, x, z, s.environment.night, found);
      },
    },
    reset() {
      if (!visuals) return;
      tracker.reset();
      visuals.settle();
      quietS = 0;
    },
    dispose() {
      visuals?.dispose();
      visuals = null;
      chime?.dispose();
      chime = null;
      if (typeof window !== 'undefined' && window.__tigerBadges === api) delete window.__tigerBadges;
    },
  };
}

export const createModule: ModuleFactory = (s) => createTigerBadges(s);

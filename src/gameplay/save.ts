import type { SavePort, SaveV1 } from '../contracts/save.ts';
import type { Vec3 } from '../contracts/math.ts';
import { balanceAfter, MONEY_MAX } from './economy.ts';

/**
 * Keys of SaveV1.progress:
 *   treatments, coupon            hospital visits and half-price coupon
 *   gold.<activity>               1 after the first gold medal
 *   streak.<activity>             times in a row the activity was repeated; only one key exists at a time
 *   tried.<activity>              failed attempts, for the lines
 *   shop.<id>                     1 when the shop sign is lit
 *   shopDay, day                  last day the shops paid, current game day
 *   tuning.scooter, own.hatchback, home.rooftop    purchases
 *   cap.megaphone, cap.cape, cap.siren, cap.wheels, cap.pajeon, cap.lungs, cap.coupon   rewards of activities
 *   cap.roar, cap.saddle, cap.stripes, cap.collar   rewards for 3, 6, 9 and 12 tigers
 *   flag.<name>                   marks that written missions set
 *   how.<flag>                    1 after the use of a reward was explained
 *   visit.<travel>.<stop>         1 after the player has been at a stop
 *   wake                          where to wake up: 0 hospital, 1 rented room, 2 rooftop
 *   jeonDay, guDay, rivalDay      last game day + 1 on which a daily favour was used
 *   cat.<id>, catPet.<id>, catFed.<id>       friendship with a street cat; last game day + 1 of a visit
 *   gacha.<n>                     1 for every title from the capsules
 *   trap.<id>                     record at a speed camera, km/h
 *   stuntDay, stuntPaid, stuntBest           game day + 1, won paid on it, longest chain
 *   statue.gifts, statue.outfit, luckUntilDay      squirrel statue
 */
export type MissionState = SaveV1['missions'][string];
export interface GameState {
  money: number; credits: number; warningPoints: number; health: number;
  missions: Record<string, MissionState>; collectibles: Set<string>; respawns: Set<string>; progress: Record<string, number>;
}
export const START_MONEY = 3000;
export const newState = (): GameState => ({ money: START_MONEY, credits: 0, warningPoints: 0, health: 100, missions: {}, collectibles: new Set(), respawns: new Set(), progress: {} });

export interface Where { position: Vec3; yaw: number; clockMinutes: number; seed: number }
export function toSave(g: GameState, w: Where, savedAt: string): SaveV1 {
  return {
    version: 1, seed: w.seed, savedAt, clockMinutes: w.clockMinutes,
    player: { position: { ...w.position }, yaw: w.yaw, health: g.health, money: g.money, credits: g.credits, warningPoints: g.warningPoints },
    missions: structuredClone(g.missions), collectibles: [...g.collectibles].sort(), unlockedRespawns: [...g.respawns].sort(), progress: { ...g.progress },
  };
}
const CREDITS_MAX = 400;
const whole = (n: number, max: number): boolean => Number.isInteger(n) && n >= 0 && n <= max;
/** Numbers that no real game can reach mean the file was edited or damaged; such a save is refused as a whole. */
export function plausible(s: SaveV1): boolean {
  const p = s.player;
  return whole(p.money, MONEY_MAX) && whole(p.credits, CREDITS_MAX) && p.health > 0 && p.health <= 100 && p.warningPoints >= 0 && s.clockMinutes >= 0 && s.clockMinutes < 1440
    && !Object.values(s.progress).some((n) => n < 0) && new Set(s.collectibles).size === s.collectibles.length;
}
/**
 * For writing: one broken number in a running game must not make load() refuse everything else. Balance, credits, place and clock that are no numbers
 * come from the save before, numbers out of range go to its end, and broken counters are left out. A sound save comes back as it is.
 * mended: names of what was changed.
 */
export function mend(s: SaveV1, before: () => SaveV1 | null): { save: SaveV1; mended: string[] } {
  const mended: string[] = [], { player: p } = s, ok = Number.isFinite;
  let last: SaveV1 | null | undefined;
  const old = (): SaveV1 | null => (last === undefined ? (last = before()) : last);
  const as = <T>(name: string, now: T, then: T): T => { if (!Object.is(now, then)) mended.push(name); return then; };
  const within = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n));
  const at = p.position, placed = [at.x, at.y, at.z].every(ok), progress: Record<string, number> = {}, missions: SaveV1['missions'] = {};
  for (const [k, n] of Object.entries(s.progress)) if (ok(n) && n >= 0) progress[k] = n; else mended.push('progress.' + k);
  for (const [k, m] of Object.entries(s.missions)) missions[k] = { ...m, step: as('missions.' + k + '.step', m.step, ok(m.step) ? m.step : 0), best: as('missions.' + k + '.best', m.best, m.best !== null && ok(m.best) ? m.best : null) };
  const player: SaveV1['player'] = {
    position: placed ? { ...at } : as('position', at, { ...(old()?.player.position ?? { x: 0, y: 0, z: 0 }) }),
    yaw: as('yaw', p.yaw, ok(p.yaw) ? p.yaw : old()?.player.yaw ?? 0),
    health: as('health', p.health, ok(p.health) ? within(p.health, 1, 100) : 100),
    money: as('money', p.money, balanceAfter(ok(p.money) ? p.money : old()?.player.money ?? 0, 0)),
    credits: as('credits', p.credits, within(Math.round(ok(p.credits) ? p.credits : old()?.player.credits ?? 0), 0, CREDITS_MAX)),
    warningPoints: as('warningPoints', p.warningPoints, ok(p.warningPoints) ? Math.max(0, p.warningPoints) : 0),
  };
  const save: SaveV1 = {
    ...s, player, missions, progress, seed: as('seed', s.seed, ok(s.seed) ? s.seed : 0),
    clockMinutes: as('clock', s.clockMinutes, ok(s.clockMinutes) ? (s.clockMinutes >= 0 && s.clockMinutes < 1440 ? s.clockMinutes : ((s.clockMinutes % 1440) + 1440) % 1440) : old()?.clockMinutes ?? 540),
    collectibles: [...new Set(s.collectibles)],
  };
  return { save, mended };
}

export type Loaded = { status: 'new' } | { status: 'damaged' } | { status: 'loaded'; state: GameState; where: Where };
export function load(port: SavePort): Loaded {
  const r = port.read();
  if (r.status === 'empty') return { status: 'new' };
  if (r.status === 'corrupt') return { status: 'damaged' };
  const s = r.save, p = s.player;
  if (!plausible(s)) return { status: 'damaged' };
  const missions = structuredClone(s.missions);
  // An activity that was running when the game was closed starts again from its marker. Story steps continue where they were.
  for (const [id, m] of Object.entries(missions)) if (m.state === 'active' && id !== 'opening') missions[id] = { ...m, state: m.best === null ? 'open' : 'done', step: 0 };
  return {
    status: 'loaded', where: { position: { ...p.position }, yaw: p.yaw, clockMinutes: s.clockMinutes, seed: s.seed },
    state: { money: p.money, credits: p.credits, warningPoints: p.warningPoints, health: p.health, missions, collectibles: new Set(s.collectibles), respawns: new Set(s.unlockedRespawns), progress: { ...s.progress } },
  };
}

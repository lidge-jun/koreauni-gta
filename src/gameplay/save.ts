import type { SavePort, SaveV1 } from '../contracts/save.ts';
import type { Vec3 } from '../contracts/math.ts';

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
export type Loaded = { status: 'new' } | { status: 'damaged' } | { status: 'loaded'; state: GameState; where: Where };
/** Numbers that no real game can reach mean the file was edited or damaged; such a save is refused as a whole. */
export function load(port: SavePort): Loaded {
  const r = port.read();
  if (r.status === 'empty') return { status: 'new' };
  if (r.status === 'corrupt') return { status: 'damaged' };
  const s = r.save, p = s.player;
  const whole = (n: number, max: number): boolean => Number.isInteger(n) && n >= 0 && n <= max;
  if (!whole(p.money, 1e9) || !whole(p.credits, 400) || !(p.health > 0 && p.health <= 100) || !(p.warningPoints >= 0) || s.clockMinutes < 0 || s.clockMinutes >= 1440) return { status: 'damaged' };
  if (Object.values(s.progress).some((n) => n < 0) || new Set(s.collectibles).size !== s.collectibles.length) return { status: 'damaged' };
  const missions = structuredClone(s.missions);
  // An activity that was running when the game was closed starts again from its marker. Story steps continue where they were.
  for (const [id, m] of Object.entries(missions)) if (m.state === 'active' && id !== 'opening') missions[id] = { ...m, state: m.best === null ? 'open' : 'done', step: 0 };
  return {
    status: 'loaded', where: { position: { ...p.position }, yaw: p.yaw, clockMinutes: s.clockMinutes, seed: s.seed },
    state: { money: p.money, credits: p.credits, warningPoints: p.warningPoints, health: p.health, missions, collectibles: new Set(s.collectibles), respawns: new Set(s.unlockedRespawns), progress: { ...s.progress } },
  };
}

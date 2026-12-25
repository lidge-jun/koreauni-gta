/** Keeps the choice of the player in the saved game. */

import type { Services } from '../../contracts/loop.ts';
import { Game } from '../../gameplay/game.ts';
import { isChannelId, type ChannelId } from './channels.ts';

/** 1, 2 or 3 */
export const CHANNEL_KEY = 'radio.channel';
/** Missing or 0: on. 1: switched off. 2: the player prefers the older car radio on R. */
export const POWER_KEY = 'radio.off';

export type Power = 'on' | 'off' | 'base';
const POWERS: readonly Power[] = ['on', 'off', 'base'];

export interface Choice { readonly channel: ChannelId; readonly power: Power }
type Progress = Record<string, number>;

export function readChoice(progress: Readonly<Progress> | null | undefined): Choice | null {
  const channel = progress?.[CHANNEL_KEY];
  if (!isChannelId(channel)) return null;
  return { channel, power: POWERS[progress?.[POWER_KEY] ?? 0] ?? 'on' };
}

export function writeChoice(progress: Progress, choice: Choice): void {
  progress[CHANNEL_KEY] = choice.channel;
  if (choice.power === 'on') delete progress[POWER_KEY];
  else progress[POWER_KEY] = POWERS.indexOf(choice.power);
}

/** Notes the running Game of each Services on its first tick, as campus_codex and the other modules do. */
const games = new WeakMap<Services, Game>();
let noting = false;
export function noteGames(): void {
  if (noting) return;
  noting = true;
  const prev = Game.prototype.script;
  Game.prototype.script = function (this: Game, c): void {
    if (games.get(this.s) !== this) games.set(this.s, this);
    prev.call(this, c);
  };
}

/** Progress of the running game, which the game itself writes to the save, or null before it has started. */
export const progressOf = (s: Services): Progress | null => games.get(s)?.g.progress ?? null;

/** Progress of the stored save, for the time before a game runs. A save that cannot be read is no save: the radio plays without it. */
export function storedProgress(s: Services): Progress | null {
  try {
    const stored = s.save?.read();
    const progress: unknown = stored?.status === 'ok' ? stored.save?.progress : null;
    return typeof progress === 'object' && progress !== null ? progress as Progress : null;
  } catch {
    return null;
  }
}

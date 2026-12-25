/** All mission files on disk, listed in an index or not, so that new ones are tested before the game reads them. */
import { readdirSync, readFileSync } from 'node:fs';
import { checkContent } from '../../src/gameplay/content.ts';
import type { Content } from '../../src/gameplay/content.ts';
import { inspect } from '../../src/gameplay/inspect.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { harness } from '../gameplay/harness.ts';
import type { HarnessOptions } from '../gameplay/harness.ts';
import { rawContent, scenario } from '../gameplay/support.ts';

const root = new URL('../../public/content/', import.meta.url), json = (f: string): unknown => JSON.parse(readFileSync(new URL(f + '.json', root), 'utf8'));
const names = (dir: string): string[] => readdirSync(new URL(dir + '/', root)).filter((f) => f.endsWith('.json') && f !== 'index.json').map((f) => f.slice(0, -5)).sort();
export const files = (['story', 'side'] as const).flatMap((dir) => names(dir).map((n) => ({ file: dir + '/' + n, data: json(dir + '/' + n) as Mission })));
export const index = { story: json('story/index') as string[], side: json('side/index') as string[] };
export const load = (): Content => checkContent({ ...rawContent(), missions: files }, contentSpecs);
const { createPlayer } = await scenario('bot');
export async function player(content: Content, o: HarnessOptions = {}) {
  const h = await harness({ module: (s) => createGameplay(s, () => Promise.resolve(content)), ...o });
  const game = (m: string, ...a: unknown[]): Promise<never> => (h.api as unknown as Record<string, (...x: unknown[]) => Promise<never>>)[m](...a);
  const bot = createPlayer({ game, look: () => Promise.resolve(inspect()), async hold(actions: string[], ticks: number) { for (const a of actions) h.s.input.inject(a as never, 1, ticks); await h.api.step(ticks); } }) as { look(): Promise<ReturnType<typeof inspect>>; hold(a: string[], ticks: number): Promise<void>; tap(a: string): Promise<void> };
  return { h, bot, game };
}

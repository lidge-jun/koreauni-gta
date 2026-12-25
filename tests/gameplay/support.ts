/** Shared by the play tests: the content, and a player in the running game. */
import { readdirSync, readFileSync } from 'node:fs';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { Services } from '../../src/contracts/loop.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import type { Content } from '../../src/gameplay/content.ts';
import { inspect } from '../../src/gameplay/inspect.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { harness } from './harness.ts';
import type { Harness, HarnessOptions } from './harness.ts';

// The scenarios are plain JavaScript, shared with the browser runner.
export const scenario = (n: string): Promise<Record<string, (...a: unknown[]) => any>> => import(new URL(`../../tools/qa/scenarios/play-${n}.mjs`, import.meta.url).href);
const [{ createPlayer }, { freeSave: saveAt }] = await Promise.all(['bot', 'race'].map(scenario));
export const freeSave: (over?: object) => unknown = saveAt;
export interface Bot { look(): Promise<ReturnType<typeof inspect>>; hold(a: string[], ticks: number): Promise<void>; tap(a: string): Promise<void>; wait(test: (s: ReturnType<typeof inspect>) => boolean, limit: number, every?: number): Promise<ReturnType<typeof inspect> | null>; chase(test: (s: ReturnType<typeof inspect>) => boolean, o?: object): Promise<{ ok: boolean; ticks: number; look: ReturnType<typeof inspect> }>; walkTo(x: number, z: number, o?: object): Promise<{ ok: boolean }>; tiger(o: object): Promise<{ ok: boolean; look: ReturnType<typeof inspect> }>; board(): Promise<boolean> }
const read = (n: string): unknown => JSON.parse(readFileSync(new URL(`../../public/content/${n}.json`, import.meta.url), 'utf8'));
/** DRAFTS=1 also takes the files that are not in an index yet. */
const listed = (d: string): string[] => process.env.DRAFTS ? readdirSync(new URL(`../../public/content/${d}/`, import.meta.url)).filter((f) => f.endsWith('.json') && f !== 'index.json').map((f) => f.slice(0, -5)) : (read(`${d}/index`) as string[]);
export const rawContent = () => ({ activities: read('activities'), map: read('map'), opening: read('opening'), missions: (['story', 'side'] as const).flatMap((d) => listed(d).map((n) => ({ file: `${d}/${n}`, data: read(`${d}/${n}`) }))) });
export const content = (): Content => checkContent(rawContent(), contentSpecs);
export const gameplay = (s: Services) => createGameplay(s, () => Promise.resolve(content()));
export async function player(o: HarnessOptions = {}): Promise<{ h: Harness; bot: Bot; game: (m: string, ...a: unknown[]) => Promise<never> }> {
  const h = await harness({ module: gameplay, ...o });
  const game = (m: string, ...a: unknown[]): Promise<never> => (h.api as unknown as Record<string, (...x: unknown[]) => Promise<never>>)[m](...a);
  const bot = createPlayer({ game, look: async () => inspect(), async hold(actions: string[], ticks: number) { for (const a of actions) h.s.input.inject(a as never, 1, ticks); await h.api.step(ticks); } });
  return { h, bot, game };
}
/** Plays ice hockey with the keys a person uses: chase the puck, F when close, then run at the free corner and shoot. Returns when the match is over or lost its puck. */
export async function playHockey(p: { h: Harness; bot: Pick<Bot, 'look' | 'hold'> }, look: Bot['look'] = p.bot.look): Promise<void> {
  for (let i = 0; i < 4000; i++) {
    const s = await look(), m = s.hud.markers.find((q) => q.id === 'goal' || q.id === 'puck'); if (s.running === null || !m) return;
    const me = p.h.api.state().player.position, d = Math.hypot(m.position.x - me.x, m.position.z - me.z); p.h.api.look(Math.atan2(-(m.position.x - me.x), -(m.position.z - me.z)), -0.1);
    await p.bot.hold(['moveForward', 'sprint', ...(m.id === 'goal' && d < 8 ? ['jump'] : m.id === 'puck' && d < 2 ? ['shove'] : [])], 5);
  }
}
/**
 * For players that only follow markers: plays hockey whenever a mission puts them on the ice, and leaves the vehicles alone that stand
 * around for free play. Those are an offer to people; a player that takes every E would ride one into the next conversation.
 */
export function onMissions<P extends { h: Harness; bot: Pick<Bot, 'look' | 'hold'> }>(p: P): P {
  const look = p.bot.look, { entities } = p.h.s;
  const idle = (): boolean => { const me = entities.get(entities.playerId)!.position; return me !== undefined && [...entities.all(EntityKind.Vehicle)].filter((v) => Math.hypot(v.position.x - me.x, v.position.z - me.z) < 7).sort((a, b) => Math.hypot(a.position.x - me.x, a.position.z - me.z) - Math.hypot(b.position.x - me.x, b.position.z - me.z)).slice(0, 1).some((v) => v.tags.has('shared') || v.tags.has('parked')); };
  p.bot.look = async () => {
    let s = await look(); if (s.hud.markers.some((q) => q.id === 'puck')) { await playHockey(p, look); s = await look(); }
    if (s.running !== null && s.hud.prompt?.text.endsWith('타기') && idle()) s.hud.prompt = null; return s;
  };
  return p;
}

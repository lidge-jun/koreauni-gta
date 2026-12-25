import { browserPlayer } from './play-bot.mjs';

/** A save at the station, as the game itself writes it after the opening and the first part of the story, which starts by itself. */
export const freeSave = (over = {}) => ({
  version: 1, seed: 7, savedAt: '2026-12-23T00:00:00.000Z', clockMinutes: 1020, collectibles: [], unlockedRespawns: [], progress: {},
  missions: { opening: { state: 'done', step: 10, best: 300 }, 'story.s1-name': { state: 'done', step: 0, best: 60 } }, ...over,
  player: { position: { x: 118, y: 6, z: -140 }, yaw: 0, health: 100, money: 3000, credits: 0, warningPoints: 0, ...over.player },
});
/** Walks to the marker, starts with E, fails by standing still, retries at once and then runs. */
export async function playRace({ bot, game, check, shot = async () => {} }) {
  await bot.walkTo(126, -165, { radius: 1.5 });
  let s = await bot.look(); check('the start marker offers the race', s.hud.prompt?.text.includes('9시'), s.hud.prompt);
  await bot.tap('interact'); await game('step', 4);
  s = await bot.look(); check('E starts it', s.running === 'race'); await shot('01-start');
  s = await bot.wait((x) => x.running === null, 9000, 60); check('standing still fails with a line', s?.hud.result?.medal === 'fail', s?.hud.result);
  check('a failure pays nothing', s.hud.money === 3000 && s.hud.credits === 0);
  const before = (await game('state')).tick; await bot.tap('interact');
  s = await bot.wait((x) => x.running === 'race', 180, 1); const p = (await game('state')).player.position, wait = (await game('state')).tick - before;
  check('the retry is back at the start in under 3 seconds', s !== null && wait < 180 && Math.hypot(p.x - 126, p.z + 165) < 2, `${(wait / 60).toFixed(2)} s`);
  const run = await bot.chase((x) => x.running === null, { radius: 2 }), r = run.look.hud;
  check('a clean run clears the race', r.result && r.result.medal !== 'fail', { result: r.result, seconds: (run.ticks / 60).toFixed(1) });
  check('a plain run is not gold', r.result?.medal === 'clear', r.result?.title);
  check('5 credits and at least 8,000 won', r.credits === 5 && r.money >= 11000, { credits: r.credits, money: r.money });
  await shot('02-result');
  return run.look;
}
export default async function (ctx) {
  await ctx.game('start', { seed: 1234, save: freeSave() });
  await playRace({ ...ctx, bot: browserPlayer(ctx) });
}

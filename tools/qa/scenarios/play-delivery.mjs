import { browserPlayer } from './play-bot.mjs';
import { freeSave } from './play-race.mjs';

/** Accepts the delivery, lets it go cold, retries and brings it warm to the door that the customer finally names. */
export async function playDelivery({ bot, game, check, shot = async () => {} }) {
  // Goes to the mark on the map, as a player would; the kitchen moves when the map does.
  await game('step', 10); let s = await bot.look(); const mark = s.hud.markers.find((m) => m.id === 'delivery'); check('the kitchen is marked on the map', mark !== undefined, s.hud.markers.map((m) => m.id)); if (!mark) return s;
  await bot.walkTo(mark.position.x, mark.position.z, { radius: 1.5, limitTicks: 9000 });
  s = await bot.look(); check('the kitchen offers the delivery or the scooter', s.hud.prompt !== null, s.hud.prompt);
  await bot.tap('interact'); await game('step', 4);
  s = await bot.look(); check('E starts the delivery', s.running === 'delivery', s.hud.objective); await shot('01-start');
  s = await bot.wait((x) => x.running === null, 16000, 60); check('waiting too long fails', s?.hud.result?.medal === 'fail', s?.hud.result);
  const before = (await game('state')).tick; await bot.tap('interact');
  s = await bot.wait((x) => x.running === 'delivery', 180, 1); check('the retry starts on the scooter at once', s !== null && (await game('state')).vehicle !== null, `${((await game('state')).tick - before) / 60} s`);
  const seen = new Set(), run = await bot.chase((x) => { if (x.hud.objective) seen.add(x.hud.objective); return x.running === null; }, { limitTicks: 14000, maxSpeed: 12 }), r = run.look.hud;
  check('the food arrives', r.result && r.result.medal !== 'fail', { result: r.result, seconds: (run.ticks / 60).toFixed(1) });
  check('the customer changed the address on the way', seen.size === 2, [...seen]);
  check('credits and money are paid', r.credits === 5 && r.money > 15000, { credits: r.credits, money: r.money }); await shot('02-result');
  return run.look;
}
export default async function (ctx) {
  await ctx.game('start', { seed: 1234, save: freeSave({ player: { position: { x: -482, y: 5, z: 551 } } }) });
  await playDelivery({ ...ctx, bot: browserPlayer(ctx) });
}

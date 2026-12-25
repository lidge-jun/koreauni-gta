import { browserPlayer } from './play-bot.mjs';

/** From an empty save through the opening: flight, race, scooter, first delivery, parking ticket, tiger, shadow and title. */
export async function playOpening({ bot, game, check, shot = async () => {} }) {
  const clock = async () => (await game('state')).tick, zero = await clock(), at = (s) => s.missions.opening?.step;
  await game('step', 2);
  const begin = await bot.look();
  check('a new save starts the opening with the camera in flight', at(begin) === 0 && !begin.cameraFree && begin.hud.money === 3000 && begin.hud.credits === 0, { step: at(begin), money: begin.hud.money });
  await game('step', 180); await shot('01-flight');
  let s = await bot.wait((x) => at(x) === 1 && x.running === 'race', 900);
  check('the flight lands at the station and the race starts by itself', s !== null);
  await game('step', 30); await shot('02-race-start');
  const t0 = await clock(), race = await bot.chase((x) => x.running !== 'race', { radius: 2 });
  check('the first race ends and pays or fails without stopping the story', race.ok, { seconds: (race.ticks / 60).toFixed(1), result: race.look.hud.result?.title, credits: race.look.hud.credits });
  await shot('03-race-result');
  s = await bot.wait((x) => at(x) === 3, 1200); check('the class is cancelled and the job message arrives', s !== null, { seconds: (((await clock()) - t0) / 60).toFixed(0) });
  await game('step', 12);
  check('gets on the scooter with E', await bot.board()); await shot('04-scooter');
  const ride = await bot.chase((x) => at(x) === 4, { limitTicks: 9000 }); check('rides to the kimbap shop', ride.ok, { seconds: (ride.ticks / 60).toFixed(1) });
  await bot.wait((x) => x.running === 'delivery', 60); await shot('05-pick-up');
  const drop = await bot.chase((x) => x.running !== 'delivery', { limitTicks: 9000 }); check('delivers to the hospital', drop.ok && drop.look.hud.result?.medal !== 'fail', { seconds: (drop.ticks / 60).toFixed(1), result: drop.look.hud.result?.title });
  await shot('06-delivered');
  s = await bot.wait((x) => x.hud.warning === 1, 600, 6); check('the parking ticket raises warning level 1', s !== null);
  await shot('07-warning');
  for (let i = 0; i < 5 && (await game('state')).vehicle; i++) { await bot.hold(['handbrake'], 30); await bot.tap('interact'); await game('step', 10); }
  check('leaves the scooter', (await game('state')).vehicle === null);
  const flee = await bot.escape(6000, { x: -589, z: 332 }); check('shakes off the warning', flee.ok, { seconds: (flee.ticks / 60).toFixed(1) });
  s = await bot.wait((x) => at(x) === 6, 600); check('the tip about a large cat arrives', s !== null);
  const walk = await bot.chase((x) => at(x) === 7, { limitTicks: 9000 }); check('reaches the hill on foot', walk.ok, { seconds: (walk.ticks / 60).toFixed(1) });
  await bot.wait((x) => x.running === 'tiger', 60); await shot('08-tracks');
  const cat = await bot.tiger({ range: 12 * 1.6 }); check('finds, stares down and rides the tiger', cat.ok, cat.look.hud.result?.title);
  await shot('09-tiger');
  s = await bot.wait((x) => at(x) === 8, 600); check('the shadow passes', s !== null); await game('step', 60); await shot('10-shadow');
  s = await bot.wait((x) => x.missions.opening.state === 'done', 1500); check('the opening ends', s !== null);
  const end = await bot.look(), minutes = ((await clock()) - zero) / 3600;
  check('it takes about five minutes', minutes > 3.5 && minutes < 7.5, `${minutes.toFixed(2)} min`);
  check('the rink and the hospital activities are unlocked by credits alone', end.hud.credits >= 15 && ['ambulance', 'library'].every((id) => end.missions[id].state === 'open'), { credits: end.hud.credits, money: end.hud.money });
  return end;
}
export default async function (ctx) {
  await ctx.game('start', { seed: 1234, save: null });
  await playOpening({ ...ctx, bot: browserPlayer(ctx) });
}

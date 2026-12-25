import { browserPlayer, fresh } from './play-bot.mjs';
import { freeSave } from './play-race.mjs';

/** Free play in the street: coffee, a capsule, a cat, flying cones, a speed camera, and what stays after missions. Also takes the pictures for review. */
export default async function (ctx) {
  const { game, check, shot, page } = ctx, bot = browserPlayer(ctx), money = async () => (await bot.look()).hud.money, toasts = async () => (await bot.look()).hud.toasts.map((t) => `${t.title} | ${t.body}`);
  const { map, done } = await page.evaluate(async () => { const get = async (f) => (await fetch(`/content/${f}.json`)).json(), done = {}; for (const d of ['story', 'side']) for (const n of await get(`${d}/index`)) { const m = await get(`${d}/${n}`); if (m.auto) done[m.id] = { state: 'done', step: 0, best: 1 }; } return { map: await get('map'), done }; });
  const begin = async (at, over = {}) => { await fresh(ctx, { seed: 1234, clockMinutes: over.clockMinutes ?? 960, weather: 'clear', save: freeSave({ clockMinutes: 960, progress: {}, ...over, missions: { opening: { state: 'done', step: 10, best: 300 }, ...done }, player: { position: { x: at[0], y: 0, z: at[1] }, money: 60000 } }) }); await game('step', 5); await game('teleport', { x: at[0], z: at[1] }); await game('step', 30); };
  const cam = async (name, at, from, height, target = 0.5, fov = 50) => { const y = (await game('state')).player.position.y; await game('freeCamera', { x: at[0] + from[0], y: y + height, z: at[1] + from[1], tx: at[0], ty: y + target, tz: at[1], fov }); await shot(name); await game('freeCamera', null); };
  const cafe = map.eats.find((e) => e.kind === 'cafe'); await begin(cafe.at); let s = await bot.look(); check('the shop offers its coffee', s.hud.prompt?.text.startsWith(cafe.item), s.hud.prompt); await shot('01-cafe');
  await bot.tap('interact'); await game('step', 6); check('coffee is paid and shown', (await money()) === 60000 - cafe.price && (await bot.look()).hud.gauge?.label.startsWith('카페인')); await game('look', 0, -0.1); await bot.hold(['moveForward', 'sprint'], 120); const v = (await game('state')).player.velocity; check('runs faster than the own legs', Math.hypot(v.x, v.z) > 8.4, Math.hypot(v.x, v.z).toFixed(2)); await shot('02-coffee-run');
  const gacha = map.eats.find((e) => e.kind === 'gacha'); await begin(gacha.at); await bot.tap('interact'); await game('step', 10); check('a capsule opens', (await toasts()).some((t) => t.startsWith(gacha.item)), await toasts()); await shot('03-capsule');
  for (const [i, c] of map.cats.entries()) { if (i > 3) break; await begin([c.at[0] + 1.2, c.at[1]]); if (i === 0) { await cam('04-cat-sits', c.at, [0.9, 0.9], 0.55, 0.18, 34); check('the cat can be stroked', (await bot.look()).hud.prompt?.text === `${c.name} 쓰다듬기`, (await bot.look()).hud.prompt); await bot.tap('interact'); await game('step', 30); await cam('05-cat-stroked', c.at, [1, 0.6], 0.5, 0.2, 34); check('it remembers', (await bot.look()).progress[`cat.${c.id}`] === 1); } else await cam(`06-cat-${c.id}`, c.at, [0.9, -0.8], 0.5, 0.18, 34); }
  for (const type of ['cone', 'sign', 'box']) { const q = map.litter.find((x) => x.type === type); await begin([q.at[0] + 5, q.at[1]]); await cam(`07-${type}`, q.at, [1.3, 1.3], 1, 0.35, 45); }
  const cone = map.litter.filter((q) => q.type === 'cone').sort((a, b) => Math.hypot(a.at[0] + 415, a.at[1] - 496) - Math.hypot(b.at[0] + 415, b.at[1] - 496))[0]; await begin([cone.at[0] + 2, cone.at[1] - 30]);
  await game('spawnVehicle', 'sedan');
  // The car stands on the nearest road: look for it around the start.
  const foot = (await game('state')).player.position; let seated = await game('enterNearestVehicle'); for (let r = 3; r <= 45 && seated === null; r += 3) for (let a = 0; a < 6.28 && seated === null; a += 3 / r) { await game('teleport', { x: foot.x + Math.cos(a) * r, z: foot.z + Math.sin(a) * r }); seated = await game('enterNearestVehicle'); }
  check('gets into the car', seated !== null); const said = []; // The road leads past the cones; the last metres are steered by hand, because they stand beside the lane.
  for (let i = 0; i < 160 && !said.some((t) => t.includes('물건')); i++) {
    const st = await game('state'), at = st.player.position, d = Math.hypot(cone.at[0] - at.x, cone.at[1] - at.z), off = Math.atan2(-(cone.at[0] - at.x), -(cone.at[1] - at.z)) - st.player.yaw, turn = Math.atan2(Math.sin(off), Math.cos(off));
    if (d > 16) await game('driveTo', cone.at[0], cone.at[1], { maxSpeed: 12, radius: 14, timeoutTicks: 60 }); else await bot.hold(Math.abs(turn) > 1.8 ? ['brake', turn > 0 ? 'steerRight' : 'steerLeft'] : ['throttle', ...(turn > 0.05 ? ['steerLeft'] : turn < -0.05 ? ['steerRight'] : [])], 8);
    said.push(...(await toasts()));
  }
  if (said.some((t) => t.includes('물건'))) await shot('08-cones-fly');
  check('cones fly and pay', said.some((t) => t.includes('물건')), [...new Set(said)]);
  const trap = map.speedTraps[0]; await begin([trap.pole[0] + 3, trap.pole[1]]); await cam('09-speed-camera', trap.pole, [7, 7], 2.5, 3, 55);
  await begin([-411, 470], { clockMinutes: 1290, progress: { 'flag.chamsari-lit': 1 } }); await game('step', 60); await game('look', 0, 0.02); await shot('10-alley-lit'); await begin([-411, 470], { clockMinutes: 1290 }); await game('look', 0, 0.02); await shot('11-alley-dark');
  await begin(map.traces.posters.at[0], { progress: { 'flag.film-done': 1 } }); await game('step', 40); const wall = await page.evaluate(() => { const r = window.__game && null; void r; return null; }); void wall; await shot('12-poster');
  const cat = map.travel.find((t) => t.id === 'bus'); void cat; await begin([-60, -45], { progress: { 'flag.cap-whistle': 1, 'how.cap-whistle': 1 } }); await bot.hold(['megaphone'], 60); await game('step', 240); check('the tiger comes when called', (await bot.look()).hud.prompt?.text === '과제 타기', (await bot.look()).hud.prompt); await shot('13-tiger-called');
}

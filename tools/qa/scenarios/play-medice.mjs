import { tools } from './medice-tools.mjs';
import { browserPlayer, fresh } from './play-bot.mjs';
import { freeSave } from './play-race.mjs';

/** The rink and the hospital as part of the game: the marker, the machine, the prize, a knock-out, the way back and the ambulance. */
export default async function (ctx) {
  const { game, check, shot, page } = ctx, bot = browserPlayer(ctx), rink = tools(ctx, 'medice-rink'), ward = tools(ctx, 'medice-hospital'), pos = async () => (await game('state')).player.position;
  const quiet = await page.evaluate(async () => { const out = {}; for (const d of ['story', 'side']) for (const n of await (await fetch(`/content/${d}/index.json`)).json()) { const m = await (await fetch(`/content/${d}/${n}.json`)).json(); if (m.auto) out[m.id] = { state: 'done', step: 0, best: 1 }; } return out; });
  const save = (credits, over = {}) => freeSave({ missions: { opening: { state: 'done', step: 10, best: 300 }, ...quiet }, player: { position: { x: -693, y: 6, z: -523 }, credits, ...over } });
  await fresh(ctx, { seed: 1234, save: save(14) }); await game('step', 20);
  let s = await bot.look(); check('14 credits: the rink says how many are missing', /15학점/.test(s.closed.resurfacer ?? ''), s.closed.resurfacer);
  await fresh(ctx, { seed: 1234, save: save(15) }); await game('step', 5); await game('teleport', { x: -693, z: -523 }); await game('step', 20);
  s = await bot.look(); check('15 credits: the rink and the hospital are open', ['resurfacer', 'ambulance', 'quiet'].every((id) => s.closed[id] === null), ['resurfacer', 'ambulance', 'quiet'].map((id) => s.closed[id]));
  const walk = await bot.walkTo(-691, -541, { radius: 1.5, limitTicks: 3000 }); s = await bot.look(); check('the marker at the rink is reached on foot', walk.ok && s.hud.prompt?.text === '정빙기 시동 걸기', s.hud.prompt);
  await bot.tap('interact'); await game('step', 40); let st = await game('state'); check('sits on the machine on the ice', st.vehicle !== null && st.placeId === 'medice-rink' && st.vehicle.wheelsOnGround >= 3, { place: st.placeId, vehicle: st.vehicle }); await shot('01-resurfacer');
  // Loops from the boards inwards, each one a machine's width further in, and always between the goals.
  const path = []; for (const [ix, iz] of [[6, 2.8], [6.4, 6.2], [9, 9.6], [12, 12.6], [6, 2.8], [6.4, 6.2]]) { const a = 30.5 - ix, b = Math.max(0.6, 15 - iz), r = Math.min(4.5, b); for (const [sx, sz, from] of [[1, -1, -90], [1, 1, 0], [-1, 1, 90], [-1, -1, 180]]) for (let q = 0; q <= 90; q += 22.5) { const w = ((from + q) * Math.PI) / 180; path.push([4 + sx * (a - r) + Math.cos(w) * r, -1.6 + sz * (b - r) + Math.sin(w) * r]); } }
  const dense = []; for (let i = 0; i + 1 < path.length; i++) { const [p, q] = [path[i], path[i + 1]], n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]))); for (let k = 0; k < n; k++) dense.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]); }
  const way = await page.evaluate(async (list) => { const { getSiteFrame } = await import('/src/places/medice/module.ts'), f = getSiteFrame('medice-rink'); return list.map(([x, z]) => ({ x: f.ox + x * f.cos + z * f.sin, z: f.oz - x * f.sin + z * f.cos })); }, dense);
  const first = await pos(); let at = 0, still = 0, middle = false; way.forEach((q, i) => { if (i < 160 && Math.hypot(q.x - first.x, q.z - first.z) < Math.hypot(way[at].x - first.x, way[at].z - first.z)) at = i; });
  for (let t = 0; t < 9000; t += 8) {
    s = await bot.look(); if (s.running === null) break; st = await game('state'); const p = st.player.position; while (at < way.length - 1 && Math.hypot(way[at].x - p.x, way[at].z - p.z) < 5) at++;
    if (!middle && s.hud.timer?.remainingS < 50) { middle = true; await shot('02-half-way'); }
    const want = Math.atan2(-(way[at].x - p.x), -(way[at].z - p.z)), off = Math.atan2(Math.sin(want - st.player.yaw), Math.cos(want - st.player.yaw)); still = Math.abs(st.vehicle?.speed ?? 0) < 0.3 ? still + 1 : 0;
    if (still > 8) { await bot.hold(['brake', off > 0 ? 'steerRight' : 'steerLeft'], 100); still = 0; continue; }
    await bot.hold(['throttle', ...(off > 0.05 ? ['steerLeft'] : off < -0.05 ? ['steerRight'] : [])], 8);
  }
  s = await bot.look(); check('the ice is cleaned and paid', s.hud.result && s.hud.result.medal !== 'fail' && s.hud.credits >= 20, { result: s.hud.result, credits: s.hud.credits }); await shot('03-paid');
  st = await game('state'); const step = await game('step', 700); void step; const p = await pos(); check('the player is still inside the hall, on a floor', (await game('state')).placeId === 'medice-rink' && Math.abs(p.y - st.player.position.y) < 1.5, { place: (await game('state')).placeId, p });

  // A long fall, the only way to get hurt that needs nobody else.
  await fresh(ctx, { seed: 1234, save: save(20, { position: { x: -60, y: 6, z: -45 }, money: 50000 }) }); await game('step', 10); const g = await pos(); await game('teleport', { x: g.x, z: g.z, y: g.y + 24 });
  s = await bot.wait(() => true, 1); let down = false; for (let i = 0; i < 60 && !down; i++) { await game('step', 6); down = (await game('state')).player.downedS > 0; } check('a long fall knocks out', down);
  await game('step', 260); const home = await ward.at(22.784, 0.06, 48.747), here = await pos(); s = await bot.look();
  check('awake at the emergency entrance, healthy, first treatment free', Math.hypot(here.x - home.x, here.z - home.z) < 2 && Math.abs(here.y - home.y) < 0.6 && s.hud.health === 100 && s.hud.money === 50000, { here, home, health: s.hud.health, money: s.hud.money }); await shot('04-awake');
  const out = await bot.walkTo(-660, 207, { radius: 1.6, limitTicks: 2400 }); s = await bot.look(); check('walks from the bed to the ambulance training', out.ok && s.hud.prompt?.text === '구급차 훈련 받기', s.hud.prompt);
  await bot.tap('interact'); await game('step', 20); check('sits in the ambulance', (await game('state')).vehicle !== null && (await bot.look()).running === 'ambulance'); await shot('05-ambulance');
  const ride = await bot.chase((x) => x.running === null, { limitTicks: 14000, maxSpeed: 11, radius: 1, slice: 1200 }); s = ride.look; check('the dummy arrives and the siren is earned', s.hud.result && s.hud.result.medal !== 'fail' && s.progress['cap.siren'] === 1, { result: s.hud.result, seconds: (ride.ticks / 60).toFixed(0) }); await shot('06-arrived');
  void rink;
}

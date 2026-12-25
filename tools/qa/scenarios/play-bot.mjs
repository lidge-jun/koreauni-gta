/**
 * A player that reads the HUD and presses keys. It never teleports, never starts missions through the test interface and never reads
 * anything a player could not see. Used in the browser by the play-* scenarios and without a screen by tests/gameplay.
 */
const KEYS = {
  foot: { moveForward: 'KeyW', moveBack: 'KeyS', moveLeft: 'KeyA', moveRight: 'KeyD', jump: 'Space', sprint: 'ShiftLeft', crouch: 'KeyC', shove: 'KeyF', megaphone: 'KeyQ', roar: 'KeyQ', interact: 'KeyE' },
  vehicle: { throttle: 'KeyW', brake: 'KeyS', steerLeft: 'KeyA', steerRight: 'KeyD', handbrake: 'Space', horn: 'KeyH', interact: 'KeyE' },
};
const yawTo = (a, b) => Math.atan2(-(b.x - a.x), -(b.z - a.z));

/** Starts from a save, also when a game is already running on the page. */
export async function fresh({ game, page }, options) { await page.evaluate(async (seed) => (await import('/src/gameplay/inspect.ts')).restart(seed), options.seed); await game('start', options); }
export function browserPlayer({ game, page }) {
  return createPlayer({
    game,
    look: () => page.evaluate(async () => (await import('/src/gameplay/inspect.ts')).inspect()),
    async hold(actions, ticks) {
      const seated = (await game('state')).vehicle !== null, keys = actions.map((a) => KEYS[seated ? 'vehicle' : 'foot'][a]);
      for (const k of keys) await page.keyboard.down(k);
      await game('step', ticks);
      for (const k of keys) await page.keyboard.up(k);
    },
  });
}

export function createPlayer({ game, look, hold }) {
  const me = async () => (await game('state')).player;
  const target = async () => { const { hud } = await look(); return hud.markers.find((m) => m.kind === 'objective') ?? null; };
  const bot = {
    look, hold, me, target,
    /** Places where walking stopped and only a jump helped. */ hops: [],
    step: (n) => game('step', n),
    async wait(test, limitTicks, every = 12) { for (let t = 0; t < limitTicks; t += every) { const s = await look(); if (test(s)) return s; await game('step', every); } return null; },
    tap: (a) => hold([a], 3),
    /** Follows the objective marker until test() is true. Marker and route are read again all the time, because missions change them. */
    async chase(test, { limitTicks = 12000, sprint = true, maxSpeed = 13, radius = 2, at = null, slice = 90 } = {}) {
      const began = (await game('state')).tick; let blocked = 0;
      for (;;) {
        const s = await look(), st = await game('state');
        if (test(s, st)) return { ok: true, ticks: st.tick - began, look: s };
        if (st.tick - began > limitTicks) return { ok: false, ticks: st.tick - began, look: s, at: st.player.position };
        const m = at ? { position: at } : s.hud.markers.find((q) => q.kind === 'objective');
        if (!m || st.player.downedS > 0) { await game('step', 12); continue; }
        const d = Math.hypot(m.position.x - st.player.position.x, m.position.z - st.player.position.z);
        if (st.vehicle) {
          if (d < radius + 5.5) { await hold(Math.abs(st.vehicle.speed) > 0.6 && st.vehicle.speed > 0 ? ['brake'] : ['handbrake'], 6); continue; }
          await game('driveTo', m.position.x, m.position.z, { maxSpeed, radius: radius + 5, timeoutTicks: Math.max(slice, 600) });
          // The road can end a few metres short of the marker; then the car is as close as it gets and has to stop.
          if ((await game('state')).tick === st.tick) await hold(st.vehicle.speed > 0.6 ? ['brake'] : ['handbrake'], 6);
        } else if (d <= radius) await game('step', 6);
        else {
          await game('moveTo', m.position.x, m.position.z, { sprint, radius: Math.min(radius, 1.5), /* Near a fixed place one way is walked to its end: a new one every few seconds turns back to the same junction for ever. */ timeoutTicks: at && d < 60 ? Math.max(slice, 900) : slice });
          // Something in the way that legs do not climb: jump at it as a person does, then try beside it. The report names every such place.
          const q = await me(), p = st.player.position; if (slice < 60 || q.downedS > 0 || Math.hypot(q.position.x - p.x, q.position.z - p.z) > 0.8) { blocked = 0; continue; }
          if (blocked++ === 0) bot.hops.push([Math.round(p.x), Math.round(p.z)]); if (blocked > 2) await game('look', q.yaw + (blocked % 2 ? 0.9 : -0.9), -0.1);
          await hold(['moveForward', 'jump'], 4); await hold(['moveForward'], 26);
        }
      }
    },
    async walkTo(x, z, o = {}) { return bot.chase((_s, st) => Math.hypot(st.player.position.x - x, st.player.position.z - z) < (o.radius ?? 2), { ...o, at: { x, z } }); },
    /** Walks to the vehicle that the HUD points at and gets in. */
    async board() {
      for (let i = 0; i < 40; i++) {
        if ((await game('state')).vehicle) return true;
        const s = await look(), m = s.hud.markers.find((q) => q.kind === 'objective');
        if (s.hud.prompt?.text.endsWith('타기')) { await hold(['interact'], 3); await game('step', 6); continue; }
        if (m) await game('moveTo', m.position.x, m.position.z, { sprint: true, radius: 1.2, timeoutTicks: 120 });
      }
      return false;
    },
    /** Runs away from the last sighting along the street until the warning is gone. */
    async escape(limitTicks, to) {
      const began = (await game('state')).tick; let goal = to, side = 1, from = (await me()).position;
      for (;;) {
        const s = await look(), st = await game('state'), p = st.player.position, ticks = st.tick - began;
        // Being caught ends the warning too, but nobody got away.
        if (s.hud.result?.medal === 'fail') return { ok: false, caught: true, ticks, look: s };
        if (s.hud.warning === 0) return { ok: true, caught: false, ticks, look: s };
        if (ticks > limitTicks) return { ok: false, caught: false, ticks, look: s };
        // Never stand still: at the end of a street go on, round a corner to the other side each time.
        const r = await game('moveTo', goal.x, goal.z, { sprint: true, radius: 4, timeoutTicks: 90 }), q = (await me()).position;
        if (r.ok || r.reason === 'noRoute' || Math.hypot(q.x - p.x, q.z - p.z) < 1.5) { side = -side; const a = Math.atan2(q.z - from.z, q.x - from.x) + side * (r.ok ? 0.8 : 1.5); goal = { x: q.x + Math.cos(a) * 140, z: q.z + Math.sin(a) * 140 }; from = q; }
        if (st.player.downedS > 0) await game('step', 12);
      }
    },

    /** Finds the hidden tiger from three readings of the shaking ground, then wins the staring contest, mounts and rides. */
    async tiger({ range, limitTicks = 14000, failOnPurpose = false }) {
      const began = (await game('state')).tick, over = async () => (await game('state')).tick - began > limitTicks;
      const reading = async () => { const s = await look(), p = (await me()).position; return { x: p.x, z: p.z, d: (1 - (s.hud.gauge?.value ?? 0)) * range, s }; };
      const phase = (s) => s.hud.gauge?.label ?? '';
      while (!(await over())) {
        let s = await look();
        if (s.running !== 'tiger') return { ok: s.hud.result?.medal !== 'fail', look: s };
        if (phase(s) === '땅의 진동') {
          const a = await reading(), yaw = (await me()).yaw, pts = [a];
          for (const turn of [0, 1.9, -1.9]) {
            const y = yaw + turn; await game('look', y, -0.1); await hold(['moveForward'], 32);
            const r = await reading(); if (Math.hypot(r.x - pts.at(-1).x, r.z - pts.at(-1).z) > 0.8) pts.push(r);
            if (phase(r.s) !== '땅의 진동') break;
          }
          s = await look(); if (phase(s) !== '땅의 진동' || pts.length < 3) { if (pts.length < 3) await hold(['moveBack'], 30); continue; }
          const [p, q, r] = pts.slice(-3), A = 2 * (q.x - p.x), B = 2 * (q.z - p.z), C = p.d ** 2 - q.d ** 2 - p.x ** 2 + q.x ** 2 - p.z ** 2 + q.z ** 2, D = 2 * (r.x - q.x), E = 2 * (r.z - q.z), F = q.d ** 2 - r.d ** 2 - q.x ** 2 + r.x ** 2 - q.z ** 2 + r.z ** 2, det = A * E - B * D;
          if (Math.abs(det) < 0.5) continue;
          const t = { x: (C * E - F * B) / det, z: (A * F - D * C) / det };
          for (let k = 0; k < 26; k++) { const m = (await me()).position; if (Math.hypot(t.x - m.x, t.z - m.z) < 1.5) break; await game('look', yawTo(m, t), -0.1); await hold(['moveForward'], 14); if (phase(await look()) !== '땅의 진동') break; }
        } else if (phase(s) === '눈싸움' || phase(s) === '기다려 주는 중') {
          const cat = s.hud.markers.find((m) => m.kind === 'tiger');
          if (cat) { const m = (await me()).position; await game('look', yawTo(m, cat.position), -0.1); }
          if (s.hud.prompt?.text.includes('올라타기')) await hold(['interact'], 3); else if (phase(s) === '눈싸움') await game('step', 5); else await hold(['moveForward'], 8);
        } else {
          // Large circles at a run, leaps, and the opposite key when it bucks.
          const hint = s.hud.hint ?? '', y = (await me()).yaw;
          if (!failOnPurpose && hint.includes('기웁니다')) { await hold(['moveForward', hint.endsWith('D') ? 'moveRight' : 'moveLeft'], 10); continue; }
          if (failOnPurpose) { await hold(['moveForward'], 20); continue; }
          await game('look', y + 0.28, -0.1); await hold(((await game('state')).tick / 60) % 3 < 0.4 ? ['moveForward', 'jump'] : ['moveForward'], 14);
        }
      }
      return { ok: false, look: await look() };
    },
  };
  return bot;
}
/** Walks to the start of every activity on one tour and reads the prompt there. Nothing is teleported; places that cannot be reached are named. */
export async function patrol({ bot, game, check, spots, shot = async () => {} }) {
  const left = [...spots], missed = []; let metres = 0, n = 0; const began = (await game('state')).tick;
  while (left.length) {
    const p = (await game('state')).player.position; left.sort((a, b) => Math.hypot(a.at[0] - p.x, a.at[1] - p.z) - Math.hypot(b.at[0] - p.x, b.at[1] - p.z)); const next = left.shift();
    const go = await bot.walkTo(next.at[0], next.at[1], { radius: 1.4, limitTicks: 14000, slice: 240 }), q = (await game('state')).player.position; metres += Math.hypot(q.x - p.x, q.z - p.z); await game('step', 6);
    const s = await bot.look(); if (!go.ok) missed.push(`${next.id}: stopped at ${q.x.toFixed(0)}, ${q.z.toFixed(0)}`); else if (!s.hud.prompt || !next.offers.includes(s.hud.prompt.text)) missed.push(`${next.id}: E says '${s.hud.prompt?.text ?? 'nothing'}'`);
    if (++n % 6 === 0) await shot(`patrol-${String(n).padStart(2, '0')}`);
  }
  check(`all ${spots.length} start places are reached on foot and answer to E`, missed.length === 0, missed); return { metres: Math.round(metres), seconds: Math.round(((await game('state')).tick - began) / 60), jumpedAt: bot.hops };
}
export default async function (ctx) {
  const { game, check, page } = ctx, { freeSave } = await import('./play-race.mjs'), bot = browserPlayer(ctx);
  const data = await page.evaluate(async () => { const get = async (f) => (await fetch(`/content/${f}.json`)).json(), done = {}; for (const d of ['story', 'side']) for (const n of await get(`${d}/index`)) { const m = await get(`${d}/${n}`); if (m.auto) done[m.id] = { state: 'done', step: 0, best: 1 }; } return { activities: await get('activities'), done }; });
  await fresh(ctx, { seed: 1234, clockMinutes: 780, weather: 'clear', save: freeSave({ clockMinutes: 780, missions: { opening: { state: 'done', step: 10, best: 300 }, ...data.done }, player: { position: { x: 0, y: 5, z: 0 }, credits: 130 } }) }); await game('step', 20);
  const { closed } = await bot.look(), open = data.activities.filter((a) => closed[a.id] === null && a.kind !== 'shop' && a.kind !== 'tiger'), shut = data.activities.filter((a) => closed[a.id] !== null).map((a) => `${a.id}: ${closed[a.id]}`);
  check('at least twelve activities are open at once', open.length >= 12, { open: open.length, shut });
  const tour = await patrol({ ...ctx, bot, spots: open.map((a) => ({ id: a.id, at: a.at, offers: [a.offer, '배달 스쿠터 타기', '훈련용 구급차 타기', '셔틀버스 타기'] })) });
  check('the tour ends without a knock-out', (await game('state')).player.downedS === 0, tour);
}

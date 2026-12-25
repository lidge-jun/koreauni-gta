/**
 * A player for written missions that reads only the HUD: objective, markers, prompts, hints and the gauge. It is slower and more careful than
 * the one in tests/gameplay, because the content uses watchers, walking partners and questions with consequences. It never starts or skips anything.
 */
import type { inspect } from '../../src/gameplay/inspect.ts';
import type { player } from './load.ts';

export type Playing = Awaited<ReturnType<typeof player>>;
export type Look = ReturnType<typeof inspect>;
export interface Played { seconds: number; retries: number; objectives: string[]; look: Look; log: string[] }
/** How to play: which answer to give (repeating), and how fast to move. */
export interface Style { answers: string; pace: 'sprint' | 'walk' | 'sneak' }
export const STYLES: readonly Style[] = [{ answers: 'A', pace: 'sprint' }, { answers: 'D', pace: 'walk' }, { answers: 'W', pace: 'sneak' }];

const KEY: Readonly<Record<string, string>> = { W: 'moveForward', A: 'moveLeft', S: 'moveBack', D: 'moveRight', Space: 'jump', F: 'shove', C: 'crouch', E: 'interact', Q: 'megaphone', Shift: 'sprint' };
const yaw = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.atan2(-(b.x - a.x), -(b.z - a.z));

/** Suri-9: walk out of the shadow, run when it is locked, then pull the pins. */
async function pullPins(p: Playing, s: Look): Promise<void> {
  const { h, bot } = p, me = h.api.state().player.position, home = { x: -800, z: -352 }, shadow = s.hud.markers.find((m) => m.id === 'shadow'), pin = s.hud.markers.filter((m) => m.id.startsWith('pin')).sort((a, b) => Math.hypot(a.position.x - me.x, a.position.z - me.z) - Math.hypot(b.position.x - me.x, b.position.z - me.z))[0];
  if (pin) { h.api.look(yaw(me, pin.position), -0.1); await bot.hold(Math.hypot(pin.position.x - me.x, pin.position.z - me.z) < 1.8 ? ['shove'] : ['moveForward', 'sprint'], 6); }
  else if (shadow) { h.api.look(shadow.label === '그림자' ? yaw(me, home) + 1.3 : yaw(shadow.position, me), -0.1); await bot.hold(['moveForward', ...(shadow.label === '그림자' ? [] : ['sprint'])], 6); }
  else await h.api.step(6);
}

/** Freshmen run away from a stamp of the foot: stand on the far side and stamp. Looks at the people themselves, which the HUD does not mark. */
async function herd(p: Playing): Promise<void> {
  const { h, bot } = p, pen = { x: -716, z: 372 }, me = h.api.state().player.position, all = [...h.s.entities.all(2)].filter((e) => [...e.tags].some((x) => /^cast:f\d/.test(x))), out = all.filter((e) => Math.hypot(e.position.x - pen.x, e.position.z - pen.z) > 5).sort((a, b) => Math.hypot(a.position.x - me.x, a.position.z - me.z) - Math.hypot(b.position.x - me.x, b.position.z - me.z))[0];
  if (!out) { await h.api.step(6); return; }
  const l = Math.hypot(out.position.x - pen.x, out.position.z - pen.z) || 1, x = out.position.x + ((out.position.x - pen.x) / l) * 3.5, z = out.position.z + ((out.position.z - pen.z) / l) * 3.5;
  if (Math.hypot(x - me.x, z - me.z) > 1.6) { h.api.look(yaw(me, { x, z }), -0.1); await bot.hold(['moveForward', 'sprint'], 8); return; }
  await bot.hold(['jump'], 3); await h.api.step(40);
}

export async function play(p: Playing, id: string, style: Style, o: { prompt?: string; hold?: string; /** Which of several people first, by a word of the marker. */ order?: readonly string[]; limitS?: number; retries?: number } = {}): Promise<Played> {
  const { h, bot } = p, began = h.loop.tick, objectives: string[] = [], log: string[] = []; let retries = 0, started = false, side = 1, asked = 0, wrong = 0, before2 = '', last = { x: 0, z: 0, tick: 0 }, said: unknown = null, target: string | null = null, before = -1, traced = 0, trail = [] as { x: number; z: number }[], waiting = false, lastGoal = { id: '', x: 0, z: 0 };
  for (;;) {
    // Helpers that find no way return at once; time must pass anyway.
    if (h.loop.tick === before) await h.api.step(10); before = h.loop.tick;
    const s = await bot.look(), st = h.api.state(), me = st.player.position, seconds = (h.loop.tick - began) / 60, end = (): Played => ({ seconds, retries, objectives, look: s, log });
    if (s.hud.subtitle && s.hud.subtitle !== said && s.hud.subtitle.text !== log.at(-1)) { said = s.hud.subtitle; log.push(s.hud.subtitle.text); }
    if (seconds > (o.limitS ?? 720)) return end();
    if (process.env.TRACE && started && (s.running !== id || st.player.downedS > 0)) console.log(id, seconds.toFixed(1), 'running', s.running, 'down', st.player.downedS.toFixed(1), 'result', s.hud.result?.medal ?? null, s.hud.result?.line ?? '', me.x.toFixed(0) + ',' + me.z.toFixed(0));
    if (s.running === id) { started = true; if (s.hud.objective && s.hud.objective !== objectives.at(-1)) objectives.push(s.hud.objective); }
    else if (started) { if (s.hud.result?.medal !== 'fail' || retries >= (o.retries ?? 3)) return end(); retries++; log.push('-- ' + s.hud.result.line); await bot.tap('interact'); await h.api.step(4); continue; }
    if (st.player.downedS > 0) { await h.api.step(20); continue; }
    const hint = s.hud.hint ?? '', prompt = s.hud.prompt;
    if (!started) { if (prompt?.key === 'E' && prompt.text === o.prompt) await bot.tap('interact'); if (o.hold) await bot.hold([o.hold], 12); else await h.api.step(6); continue; }
    if (process.env.TRACE && h.loop.tick - traced > 180) { traced = h.loop.tick; const e = s.hud.markers.find((q) => q.id === target); console.log(id, seconds.toFixed(0), s.hud.objective, me.x.toFixed(0) + ',' + me.z.toFixed(0), st.vehicle ? 'v' + st.vehicle.speed.toFixed(1) : '', '->', e ? e.position.x.toFixed(0) + ',' + e.position.z.toFixed(0) : '-', s.hud.gauge ? s.hud.gauge.label + ' ' + s.hud.gauge.value.toFixed(2) : '', s.hud.timer?.remainingS.toFixed(0) ?? ''); }
    if (prompt?.key.includes('·')) {
      await h.api.step(30); const keys = prompt.key.split('·').map((k) => k.trim()), stones = Number(/남은 돌 (\d+)개/.exec(s.hud.objective ?? '')?.[1] ?? 1), want = prompt.text.startsWith('A 하나') ? ['A', 'A', 'W', 'D'][(stones - 1) % 4] : style.answers[asked++ % style.answers.length];
      // The same question again means that the last answer was not the right one: a person tries another.
      wrong = prompt.text === before2 && !prompt.text.startsWith('A 하나') ? wrong + 1 : 0; before2 = prompt.text; const pick = wrong ? keys[(Math.max(0, keys.indexOf(want)) + wrong) % keys.length] : want; await bot.tap(KEY[keys.includes(pick) ? pick : keys[0]]); await h.api.step(4); continue;
    }
    const talks = s.hud.markers.filter((q) => q.id.startsWith('talk:')).sort((a, b) => Math.hypot(a.position.x - me.x, a.position.z - me.z) - Math.hypot(b.position.x - me.x, b.position.z - me.z)), other = retries > 0 && talks.length > 1 && target?.startsWith('talk:') && talks[0].id !== target || (o.order !== undefined && !(s.hud.prompt?.text.includes(o.order.find((w) => talks.some((g) => g.label.includes(w))) ?? '') ?? true));
    if (prompt?.key === 'E' && !other && !/^(내리기|접수기|소명서|과잠|보는 눈)/.test(prompt.text) && !(prompt.text.endsWith('타기') && (st.vehicle || talks.length > 0))) { await bot.tap('interact'); await h.api.step(8); continue; }
    if (/^(A와 D를|체인이|F를 눌러 비둘기)/.test(hint)) { await bot.hold([hint.startsWith('F') ? 'shove' : side > 0 ? 'moveLeft' : 'moveRight'], 10); side = -side; await h.api.step(10); continue; }
    const beat = /\[(\w+)\]/.exec(hint)?.[1];
    if (beat && KEY[beat]) {
      if (hint.includes('번갈아')) { await bot.hold(s.hud.markers.length && !st.vehicle ? [KEY[beat], 'moveForward'] : [KEY[beat]], 3); await h.api.step(8); if (s.hud.markers[0]) h.api.look(yaw(me, s.hud.route?.find((q, i) => i > 0 && Math.hypot(q.x - me.x, q.z - me.z) > 2.2) ?? s.hud.markers[0].position), -0.1); }
      else if (hint.startsWith('●')) { await bot.hold([KEY[beat]], 2); await h.api.step(18); } else await h.api.step(1);
      continue;
    }
    if (s.hud.objective?.includes('고정핀')) { await pullPins(p, s); continue; }
    const photo = s.hud.markers.find((q) => q.id.startsWith('photo:') && hint.startsWith(q.label + ':'));
    const goals = s.hud.markers.filter((q) => q.kind === 'objective'), kept = goals.find((q) => q.id === target);
    // Keeps going to the same place until it is gone, so that two equally near ones do not pull it back and forth.
    const sorted = goals.sort((a, b) => Math.hypot(a.position.x - me.x, a.position.z - me.z) - Math.hypot(b.position.x - me.x, b.position.z - me.z));
    // After a failure it asks somebody else first, as a person would.
    const near = s.hud.objective?.startsWith('꼬리') ? goals[0] : (o.order ? goals.find((q) => o.order!.some((w) => q.label.includes(w)) && q.label.includes(o.order!.find((w) => goals.some((g) => g.label.includes(w)))!)) : undefined) ?? kept ?? sorted[sorted[0]?.id.startsWith('talk:') ? retries % sorted.length : 0], m = photo ?? near; target = near?.id ?? null;
    if (/웅크려서 버티기/.test(s.hud.objective ?? '')) { await bot.hold(['crouch'], 10); continue; }
    if (!m) { await h.api.step(10); continue; }
    const d = Math.hypot(m.position.x - me.x, m.position.z - me.z);
    if (photo) {
      if (hint.includes('너무 가깝습니다')) { h.api.look(yaw(me, m.position), -0.1); await bot.hold(['moveBack'], 12); continue; }
      if (!hint.includes('더 가까이') && d < 40) { h.api.look(yaw(h.s.camera.position, m.position), -0.1); await h.api.step(8); if ((await bot.look()).hud.hint?.includes('F 찰칵')) await bot.tap('shove'); else if (hint.includes('가렸')) await bot.hold([side > 0 ? 'moveRight' : 'moveLeft', 'moveForward'], 20); continue; }
    }
    if (hint.includes('호흡이 맞고') && (s.hud.gauge?.value ?? 1) < (waiting ? 0.92 : 0.6)) { waiting = true; await h.api.step(10); continue; }
    if (hint.includes('호흡이 맞고')) waiting = false;
    // Food carts on the ward road are in plain sight: walk around them, and never stand still in their way.
    const cart = s.hud.objective?.startsWith('조용히') ? [...h.s.entities.all(2)].find((e) => e.tags.has('cart') && Math.hypot(e.position.x - me.x, e.position.z - me.z) < 4) : undefined;
    if (cart) {
      const goal = s.hud.markers.find((q) => q.kind === 'objective')?.position ?? cart.position, on = s.hud.route?.find((q, i) => i > 0 && Math.hypot(q.x - me.x, q.z - me.z) > 5) ?? goal, ahead = yaw(me, on), off = Math.atan2(Math.sin(yaw(me, cart.position) - ahead), Math.cos(yaw(me, cart.position) - ahead));
      if (Math.abs(off) < 1.1) { h.api.look(ahead + (off > 0 ? -1 : 1) * 0.95, -0.1); await bot.hold(['moveForward'], 10); } else { h.api.look(ahead, -0.1); await bot.hold(['moveForward'], 10); }
      continue;
    }
    if (s.hud.objective?.startsWith('조용히') && (s.hud.gauge?.value ?? 0) > (waiting ? 0.12 : 0.5)) { waiting = true; await bot.hold(['crouch'], 20); continue; }
    if (s.hud.objective?.startsWith('의자로') && s.hud.route) { h.api.look(yaw(me, s.hud.route.find((q, i) => i > 0 && Math.hypot(q.x - me.x, q.z - me.z) > 7) ?? m.position), -0.1); await bot.hold(['moveForward', 'sprint'], 6); continue; }
    waiting = false;
    if (/^(꼬리|조용히)/.test(s.hud.objective ?? '') && Math.hypot(me.x - last.x, me.z - last.z) > 0.1) { last = { x: me.x, z: me.z, tick: h.loop.tick }; await h.api.moveTo(m.position.x, m.position.z, { sprint: false, radius: 1.5, timeoutTicks: 60 }); continue; }
    const say = s.hud.objective ?? '', turn = (): void => { h.api.look(st.player.yaw + 0.25, -0.1); };
    if (hint.includes('바깥쪽에 서서')) { await herd(p); continue; }
    if (hint.includes('C로 웅크리고 멈추기') && d < 5) { await bot.hold(['crouch'], 20); continue; }
    if (/그냥 걷기$/.test(say) && d < 5) { turn(); await bot.hold(['moveForward'], 10); continue; }
    if (/달리기$/.test(say) && say.startsWith('"') ) { if (d < 5) turn(); else h.api.look(yaw(me, m.position), -0.1); await bot.hold(['moveForward', 'sprint'], 10); continue; }
    if (/웅크려 걷기$/.test(say)) { turn(); await bot.hold(['moveForward', 'crouch'], 10); continue; }
    if (photo && hint.includes('더 가까이')) { await h.api.moveTo(m.position.x, m.position.z, { sprint: true, radius: 2.5, timeoutTicks: 40 }); continue; }
    if (hint.includes('앞에서 Space') && d < 7) { h.api.look(yaw(me, m.position), -0.1); await bot.hold(['moveForward', 'jump'], 4); await bot.hold(['moveForward'], 30); continue; }
    // Stuck behind somebody or something: step aside, the other way next time.
    if (h.loop.tick - last.tick > 150) { if (Math.hypot(me.x - last.x, me.z - last.z) < 0.8 && d > 2) { h.api.look(yaw(me, m.position) + side * 1.3, -0.1); side = -side; await bot.hold(['moveForward'], 40); } last = { x: me.x, z: me.z, tick: h.loop.tick }; }
    const mounted = hint.includes('도약') || st.player.tags.has('riding:tiger');
    // Somebody to talk to stands beside the road: get off first.
    if (st.vehicle && !mounted && m.id.startsWith('talk:') && d < 16) { await bot.hold(['brake'], 20); if (st.vehicle.speed < 1) { await bot.tap('interact'); await h.api.step(20); } continue; }
    if (st.vehicle && !mounted) { const v = m.position.x - lastGoal.x || m.position.z - lastGoal.z ? Math.hypot(m.position.x - lastGoal.x, m.position.z - lastGoal.z) : 0, moves = lastGoal.id === m.id && v > 0.05; lastGoal = { id: m.id, x: m.position.x, z: m.position.z };
      if (m.id.includes('collect') || (s.hud.objective ?? '').startsWith('깃발')) { const e = h.s.entities.get(st.vehicle.id)!, off = Math.atan2(Math.sin(yaw(me, m.position) - e.yaw), Math.cos(yaw(me, m.position) - e.yaw)), wide = Math.abs(off) > 1.2; await bot.hold([st.vehicle.speed > (wide ? 2.5 : 5) ? 'brake' : 'throttle', ...(off > 0.08 ? ['steerLeft'] : off < -0.08 ? ['steerRight'] : [])], 5); }
      else if (moves) {
        // Behind a moving car: drive where it drove, with the asked distance.
        trail.push({ x: m.position.x, z: m.position.z }); if (trail.length > 300) trail.shift(); while (trail.length > 1 && Math.hypot(trail[0].x - me.x, trail[0].z - me.z) < 7) trail.shift();
        const e = h.s.entities.get(st.vehicle.id)!, to = yaw(me, trail[0]), off = Math.atan2(Math.sin(to - e.yaw), Math.cos(to - e.yaw)), want = hint.includes('붙으면 들키고') ? (d < 24 ? 5 : 12) : d < 8 ? 6.4 : 12;
        await bot.hold([st.vehicle.speed > (Math.abs(off) > 0.7 ? 4 : want) ? 'brake' : 'throttle', ...(off > 0.06 ? ['steerLeft'] : off < -0.06 ? ['steerRight'] : [])], 5);
      } else if (m.id.includes(':item')) await h.api.driveTo(m.position.x, m.position.z, { maxSpeed: moves && d < 14 ? 8 : 12, radius: 2, timeoutTicks: 40 });
      else if (d < (hint.includes('4m 안에') ? 2.4 : 9)) await bot.hold(st.vehicle.speed > 0.6 ? ['brake'] : ['handbrake'], 6); else await h.api.driveTo(m.position.x, m.position.z, { maxSpeed: hint.includes('4m 안에') ? 7 : style.pace === 'sprint' ? 12 : 8, radius: hint.includes('4m 안에') ? 1.8 : 7, timeoutTicks: 180 }); continue; }
    if (d < 1.1) { await h.api.step(6); continue; }
    if (hint.includes('웅크리면 덜 보입니다') && (s.hud.gauge?.value ?? 0) > 0.35) { h.api.look(yaw(me, m.position), -0.1); await bot.hold(['crouch', 'moveForward'], 12); continue; }
    if (hint.includes('들키고')) { h.api.look(yaw(me, m.position), -0.1); await bot.hold(['crouch', 'moveForward'], 12); continue; }
    const quickly = style.pace === 'sprint' && !hint.includes('앞서가면');
    const lean = /기웁니다\s+D/.test(hint) ? ['moveRight'] : /기웁니다\s+A/.test(hint) ? ['moveLeft'] : [], end2 = s.hud.route?.at(-1), way = (end2 && Math.hypot(end2.x - m.position.x, end2.z - m.position.z) < 4 ? s.hud.route : null)?.find((q, i) => i > 0 && Math.hypot(q.x - me.x, q.z - me.z) > 2.2) ?? null;
    // The drawn way leads somewhere else, or there is none: walk as a person who knows the campus.
    if (!way && d > 6 && !lean.length) { await h.api.moveTo(m.position.x, m.position.z, { sprint: quickly, radius: 1.5, timeoutTicks: 60 }); continue; }
    if (mounted) { await h.api.moveTo(m.position.x, m.position.z, { sprint: false, radius: 1.5, timeoutTicks: 60 }); continue; }
    const quick = quickly && !lean.length && d > 4 && !s.hud.objective?.startsWith('꼬리') && !hint.includes('멈추') && !hint.includes('천천히');
    h.api.look(yaw(me, d < 5 || !way ? m.position : way), -0.1); await bot.hold(['moveForward', ...(quick ? ['sprint'] : []), ...(style.pace === 'sneak' && hint.includes('웅크') ? ['crouch'] : []), ...lean], 6);
  }
}

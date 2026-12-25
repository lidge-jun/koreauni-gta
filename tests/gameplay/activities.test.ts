/** Every other activity: one clean run that must clear it, and one careless run that must fail. Unfinished places are replaced by a plain floor. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { indexOf, SIM_INDEX_LIMIT } from '../../src/contracts/entity.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { content, freeSave, player, playHockey } from './support.ts';
import type { Bot } from './support.ts';
import { hallToWorld } from './rink.ts';
import { slab } from './slab.ts';

type P = Awaited<ReturnType<typeof player>>;
type Look = Awaited<ReturnType<Bot['look']>>;
const defs = content().activities;
async function open(id: string, o: { at?: readonly [number, number]; before?: (s: Services) => void; clock?: number; rain?: boolean; seed?: number } = {}): Promise<P> {
  const d = defs.find((x) => x.id === id)!, at = o.at ?? d.at;
  const p = await player({ save: freeSave({ clockMinutes: o.clock ?? 1020, player: { position: { x: at[0], y: 0, z: at[1] }, credits: 130 } }) as SaveV1, ...(o.before ? { before: o.before } : {}), ...(o.seed !== undefined ? { seed: o.seed } : {}) });
  if (o.rain) p.h.s.environment.setWeather('rain', 0);
  // The save has no height, so the game puts the player at the gate; the walk to the marker is done by the script here.
  await p.h.api.step(5); await p.h.api.teleport({ x: at[0], z: at[1] }); await p.h.api.step(10);
  for (let i = 0; i < 6 && (await p.bot.look()).running !== id; i++) { await p.bot.tap('interact'); await p.h.api.step(6); }
  assert.equal((await p.bot.look()).running, id, JSON.stringify([(await p.bot.look()).hud.prompt, (await p.bot.look()).closed[id], p.h.errors.slice(0, 2)]));
  return p;
}
const over = (s: Look): boolean => s.running === null;
interface Case { id: string; name?: string; open?: Parameters<typeof open>[1]; win: (p: P) => Promise<unknown>; lose?: (p: P) => Promise<unknown>; reason?: string }
const idle = (p: P): Promise<unknown> => p.bot.wait(over, 30000, 30);
const drive = (maxSpeed: number, radius = 1) => (p: P): Promise<unknown> => p.bot.chase(over, { limitTicks: 26000, maxSpeed, radius, slice: 1200 });
const run = (sprint: boolean, radius = 1.5, slice = 300) => (p: P): Promise<unknown> => p.bot.chase(over, { limitTicks: 20000, sprint, radius, slice });
const yaw = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.atan2(-(b.x - a.x), -(b.z - a.z));
/** Follows the drawn route with the view and the forward key, adding other keys. */
async function steer(p: P, keys: (s: Look) => string[] | null, ticks: number, ahead: number, limit = 12000): Promise<void> {
  for (let t = 0; t < limit; t += ticks) {
    const s = await p.bot.look(); if (over(s)) return;
    const me = p.h.api.state().player.position, r = s.hud.route ?? [], goal = s.hud.markers[0].position, next = r.find((q, i) => i > 0 && Math.hypot(q.x - me.x, q.z - me.z) > ahead) ?? goal;
    p.h.api.look(yaw(me, next), -0.1);
    const k = keys(s); if (k) await p.bot.hold(k, ticks); else await p.h.api.step(ticks);
  }
}
const shops = content().map.shops, shopOf = (q: string) => shops.find((s) => s.quest === q)!;
const field = [-800, -352] as const;
/** Loops from the boards inwards, each one a machine's width further in; at the ends they can start further in, because of the goals. */
const loops = (hx: number, hz: number, insets: readonly (number | readonly [number, number])[]): [number, number][] => insets.flatMap((inset) => { const [ix, iz] = typeof inset === 'number' ? [inset, inset] : inset, a = hx - ix, b = Math.max(0.6, hz - iz), r = Math.min(4.5, b), out: [number, number][] = []; for (const [sx, sz, from] of [[1, -1, -90], [1, 1, 0], [-1, 1, 90], [-1, -1, 180]]) for (let q = 0; q <= 90; q += 22.5) { const w = ((from + q) * Math.PI) / 180; out.push([sx * (a - r) + Math.cos(w) * r, sz * (b - r) + Math.sin(w) * r]); } return out; });
/** Drives the resurfacer along a line and backs off when the nose is in the boards. */
async function polish(p: P, path: { x: number; z: number }[]): Promise<void> {
    const dense: { x: number; z: number }[] = []; path.forEach((q, i) => { const e = path[i + 1]; if (!e) return; const l = Math.hypot(e.x - q.x, e.z - q.z), n = Math.max(1, Math.round(l)); for (let k = 0; k < n; k++) dense.push({ x: q.x + ((e.x - q.x) * k) / n, z: q.z + ((e.z - q.z) * k) / n }); });
    let at = 0, still = 0; const v0 = p.h.s.entities.get(p.h.api.state().vehicle!.id)!.position; dense.forEach((q, i) => { if (i < 160 && Math.hypot(q.x - v0.x, q.z - v0.z) < Math.hypot(dense[at].x - v0.x, dense[at].z - v0.z)) at = i; });
    for (let t = 0; t < 9000; t += 6) {
      const s = await p.bot.look(); if (over(s)) return; const st = p.h.api.state(), v = p.h.s.entities.get(st.vehicle!.id)!, q = v.position; while (at < dense.length - 1 && Math.hypot(dense[at].x - q.x, dense[at].z - q.z) < 5) at++;
      const off = Math.atan2(Math.sin(yaw(q, dense[at]) - v.yaw), Math.cos(yaw(q, dense[at]) - v.yaw)); still = Math.abs(st.vehicle!.speed) < 0.3 ? still + 1 : 0;
      if (still > 10) { await p.bot.hold(['brake', off > 0 ? 'steerRight' : 'steerLeft'], 100); still = 0; continue; }
      await p.bot.hold(['throttle', ...(off > 0.05 ? ['steerLeft'] : off < -0.05 ? ['steerRight'] : [])], 6);
    }
}
const CASES: Case[] = [
  { id: 'chase', win: (p) => p.bot.walkTo(-15, -296, { sprint: true }).then(() => idle(p)), lose: idle },
  { id: 'shop', name: 'flyers', /* Passers-by decide how long it takes: 22 to 78 seconds in seven games. This one is in the middle. */ open: { at: shopOf('flyers').at, seed: 2 }, win: async (p) => { for (let i = 0; i < 6000; i++) { const s = await p.bot.look(); if (over(s)) return; await p.h.api.step(2); const me = p.h.api.state().player.position, m = [...s.hud.markers].filter((q) => q.id.startsWith('flyer')).sort((a, b) => Math.hypot(a.position.x - me.x, a.position.z - me.z) - Math.hypot(b.position.x - me.x, b.position.z - me.z))[0]; await p.h.api.moveTo(m.position.x, m.position.z, { radius: 1, timeoutTicks: 40 }); } }, lose: idle },
  { id: 'shop', name: 'supplies', open: { at: shopOf('supplies').at }, win: run(false), lose: idle },
  { id: 'shop', name: 'guests', open: { at: shopOf('guests').at }, win: run(false), lose: (p) => p.bot.chase(over, { limitTicks: 6000, sprint: true, radius: 1.5, slice: 60 }) },
  { id: 'ambulance', win: drive(11), lose: idle },
  { id: 'resurfacer', open: { before: slab('rink', 'ice', ...field) }, win: (p) => polish(p, loops(30, 15, [3.2, 6.6, 10, 13, 3.2, 6.6]).map((q) => ({ x: field[0] + q[0], z: field[1] + q[1] }))), lose: idle, reason: 'ice' },
  { id: 'resurfacer', name: 'in the real hall', win: (p) => polish(p, loops(30.5, 15, [[6, 2.8], [6.4, 6.2], [9, 9.6], [12, 12.6], [6, 2.8], [6.4, 6.2]]).map((q) => hallToWorld(p.h.s, 4 + q[0], -1.6 + q[1]))), lose: idle, reason: 'ice' },
  { id: 'hockey', open: { clock: 1290 }, win: (p) => playHockey(p), lose: idle, reason: 'lost' },
  { id: 'library', win: run(true, 1.2), lose: idle },
  { id: 'kettle', win: (p) => steer(p, (s) => ['moveForward', ...(s.hud.hint?.endsWith('D') ? ['moveRight'] : s.hud.hint?.endsWith('A') ? ['moveLeft'] : [])], 6, 3), lose: idle },
  { id: 'kettle', name: 'running', win: (p) => steer(p, (s) => ['moveForward', ...(s.hud.hint?.endsWith('D') ? ['moveRight'] : s.hud.hint?.endsWith('A') ? ['moveLeft'] : [])], 6, 3), lose: (p) => steer(p, () => ['moveForward', 'sprint'], 6, 3), reason: 'spilled' },
  { id: 'quiet', win: (p) => { let hush = false; return steer(p, (s) => { const n = s.hud.gauge?.value ?? 0; hush = n > 0.7 || (hush && n > 0.25); return ['moveForward', ...(hush ? ['crouch'] : [])]; }, 6, 3, 14000); }, lose: run(true) },
  { id: 'clock', win: async (p) => { for (let i = 0; i < 600; i++) { const s = await p.bot.look(); if (over(s)) return; await p.bot.hold([s.hud.hint?.startsWith('F') ? 'shove' : i % 2 ? 'moveLeft' : 'moveRight'], 10); await p.h.api.step(10); } }, lose: idle },
  { id: 'pool', open: { before: slab('jungji', 'water', -60, -45), rain: true }, win: async (p) => { for (let i = 0; i < 900; i++) { const s = await p.bot.look(); if (over(s)) return; if (s.hud.hint?.startsWith('준비운동')) { await p.bot.hold(['crouch'], 6); continue; } const me = p.h.api.state().player.position, m = [...s.hud.markers].filter((q) => q.kind === 'objective').sort((a, b) => Math.hypot(a.position.x - me.x, a.position.z - me.z) - Math.hypot(b.position.x - me.x, b.position.z - me.z))[0]; p.h.api.look(yaw(me, m.position), -0.1); await p.bot.hold(['moveForward', 'sprint'], 6); } }, lose: idle },
  { id: 'shuttle', win: drive(9, -2.5), lose: idle },
  { id: 'train', win: async (p) => { for (let i = 0; i < 3000; i++) { const s = await p.bot.look(); if (over(s)) return; const me = p.h.api.state().player.position, d = s.hud.markers.find((m) => m.id === 'dancer:0'), many = Number(/꼬리 (\d+)/.exec(s.hud.objective ?? '')?.[1] ?? 0) >= 34; if (d && !many) { p.h.api.look(yaw(me, d.position), -0.1); await p.bot.hold(['moveForward'], 6); } else await p.h.api.moveTo(s.hud.markers[0].position.x, s.hud.markers[0].position.z, { radius: 1.5, timeoutTicks: 90 }); } }, lose: (p) => p.bot.chase(over, { limitTicks: 20000, sprint: true, radius: 1.5, slice: 60 }) },
  { id: 'team', win: drive(13), lose: idle },
  { id: 'chair', win: (p) => steer(p, () => ['moveForward', 'sprint'], 6, 7), lose: idle },
  { id: 'cheer', win: async (p) => { for (let i = 0; i < 6000; i++) { const s = await p.bot.look(); if (over(s)) return; const h = s.hud.hint ?? '', k = /\[(\w)\]/.exec(h)?.[1]; if (h.startsWith('●') && k) { await p.bot.hold([{ W: 'moveForward', A: 'moveLeft', S: 'moveBack', D: 'moveRight' }[k]!], 2); await p.h.api.step(24); } else await p.h.api.step(1); } }, lose: idle, reason: 'silence' },
  { id: 'eagle', win: async (p) => { for (let i = 0; i < 3000; i++) { const s = await p.bot.look(); if (over(s)) return; const me = p.h.api.state().player.position, sh = s.hud.markers.find((m) => m.id === 'shadow'), pin = s.hud.markers.filter((m) => m.id.startsWith('pin')).sort((a, b) => Math.hypot(a.position.x - me.x, a.position.z - me.z) - Math.hypot(b.position.x - me.x, b.position.z - me.z))[0]; const home = { x: field[0], z: field[1] };
    if (pin) { p.h.api.look(yaw(me, pin.position), -0.1); await p.bot.hold(Math.hypot(pin.position.x - me.x, pin.position.z - me.z) < 1.8 ? ['shove'] : ['moveForward', 'sprint'], 6); }
    else if (sh) { const y = sh.label === '그림자' ? yaw(me, home) + 1.3 : yaw(sh.position, me); p.h.api.look(y, -0.1); await p.bot.hold(['moveForward', ...(sh.label === '그림자' ? [] : ['sprint'])], 6); } else await p.h.api.step(6); } }, lose: idle, reason: 'hits' },
  { id: 'graduation', win: run(true), lose: idle },
];
for (const c of CASES) for (const [what, play] of [['clears', c.win], ['fails', c.lose]] as const) {
  if (!play) continue;
  test(`${c.id}${c.name ? ` (${c.name})` : ''} ${what}`, async (t) => {
    const p = await open(c.id, c.open), began = p.h.loop.tick; let last: Look | null = null, n = 0; const look = p.bot.look; p.bot.look = async () => { const s = await look(); if (s.running !== null && n++ % 5 === 0) last = s; return s; }; await play(p);
    const s = await p.bot.look(), r = s.hud.result; t.diagnostic(`${((p.h.loop.tick - began) / 60).toFixed(0)} s ${JSON.stringify(r)} ${JSON.stringify((last as Look | null)?.hud.gauge)} ${(last as Look | null)?.hud.objective}`);
    assert.deepEqual(p.h.errors, []); assert.ok(r, `no result; running ${s.running}, ${JSON.stringify([s.hud.objective, s.hud.hint, s.hud.screen, p.h.api.state().player, p.h.events.slice(-8)])}`);
    assert.equal(r.medal !== 'fail', what === 'clears', r.line);
    if (what === 'fails' && c.reason) assert.equal(r.line, defs.find((d) => d.id === c.id)!.lines.fail[c.reason]);
    if (what === 'clears') assert.equal(r.medal, 'clear', `a plain run must not be gold: ${r.title}`);
    p.h.s.entities.playerId; const left = [...p.h.s.entities.all(2)].filter((x) => indexOf(x.id) >= SIM_INDEX_LIMIT).length; if (what === 'fails') assert.equal(left, 0, 'the crowd of the activity goes home');
  });
}

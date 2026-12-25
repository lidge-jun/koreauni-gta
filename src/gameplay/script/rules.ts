import { yawOf } from '../../contracts/math.ts';
import type { Actor } from '../cast.ts';
import type { Spot } from '../content.ts';
import { clamp } from '../kit.ts';
import { Pickups } from '../activities/common.ts';
import { crowds } from '../activities/race.ts';
import { Track } from '../track.ts';
import type { Action, Change, Condition, Odds, Place, Rule, Subject } from './format.ts';
import { KEY_ACTIONS } from './format.ts';
import type { KeyName } from './format.ts';
import type { Script } from './run.ts';

/** One running rule. Rules only share the mission's gauges, variables and events, so any of them can be combined. */
export interface Live { tick(dt: number): void; hint?(): string | null; stop?(): void; save?(): number; restore?(v: number): void }
type Make = (m: Script, r: Rule) => Live;
const n = (r: Rule, k: string, or: number): number => (r[k] as number | undefined) ?? or;
const acts = (r: Rule, k: string): readonly Action[] | null => (r[k] as readonly Action[] | undefined) ?? null;

const timer: Make = (m, r) => {
  const initial = n(r, 'seconds', 0);
  let left = initial; const label = (r.label as string | undefined) ?? m.mission.title, end = acts(r, 'end');
  let done = false;
  return { tick(dt) {
    if (done) return;
    left += m.extra - dt; m.extra = 0; m.left = left;
    m.run.stage.timer = { label, remainingS: Math.max(0, left), warnBelowS: n(r, 'warn', 10) };
    if (left > 0) return;
    done = true; m.run.stage.timer = null; if (end) m.do(end); else m.fail('time');
  }, stop() { m.left = Infinity; m.run.stage.timer = null; }, save: () => left, restore(v: number) { left = Math.max(v, initial * 0.5); m.left = left; done = false; } };
};
const gauge: Make = (m, r) => {
  const id = r.id as string, max = n(r, 'max', 100), g = { value: n(r, 'start', r.good === 'low' ? 0 : max), max, label: r.label as string, good: r.good !== 'low', show: r.show !== false };
  m.gauges.set(id, g);
  let wasEmpty = false, wasFull = false;
  return { tick(dt) {
    g.value += n(r, 'perSecond', 0) * dt;
    for (const c of (r.changes as readonly Change[] | undefined) ?? []) if (c.on) g.value += c.add * m.happened(c.on); else if (c.while && m.is(c.while)) g.value += c.add * dt;
    g.value = clamp(g.value, 0, max);
    const empty = g.value <= 0, full = g.value >= max, e = acts(r, 'empty'), f = acts(r, 'full');
    if (empty && !wasEmpty && e) m.do(e); if (full && !wasFull && f) m.do(f);
    wasEmpty = empty; wasFull = full;
  }, stop() { m.gauges.delete(id); } };
};
/** Runs after the player along the walking network, straight when close, and grabs after a moment. */
const chaser: Make = (m, r) => {
  const who = r.who as readonly string[], speed = n(r, 'speed', 5), reach = n(r, 'catch', 1.3), hold = n(r, 'hold', 0.9), sight = n(r, 'sight', 28), lose = n(r, 'lose', 0);
  let wait = n(r, 'delay', 1.5), held = 0, unseen = 0, over = false; const paths = new Map<string, { track: Track | null; age: number; s: number }>();
  const seesYou = (a: Actor): boolean => { const e = m.kit.cast.state(a).position, p = m.me().position; return Math.hypot(e.x - p.x, e.z - p.z) < sight && m.clear(e, p); };
  for (const id of who) { const a = m.actor(id); a.courage = 7; a.brain = (_x, e, dt) => {
    if (wait > 0 || over) return { x: 0, z: 0 };
    const p = m.me().position, dx = p.x - e.position.x, dz = p.z - e.position.z, d = Math.hypot(dx, dz) || 1;
    if (d < 14 && m.clear(e.position, p)) { paths.delete(id); return d < 0.7 ? { x: 0, z: 0 } : { x: (dx / d) * speed, z: (dz / d) * speed }; }
    let w = paths.get(id); if (!w || (w.age += dt) > 1.2) { const q = m.kit.s.world.route(e.position, p, 'walk'); w = { track: q && q.length > 1 ? new Track(q) : null, age: 0, s: 0 }; paths.set(id, w); }
    if (!w.track) return { x: (dx / d) * speed, z: (dz / d) * speed };
    w.s += speed * dt; const t = w.track.at(w.s + 1), gx = t.x - e.position.x, gz = t.z - e.position.z, g = Math.hypot(gx, gz) || 1; return { x: (gx / g) * speed, z: (gz / g) * speed };
  }; }
  return { tick(dt) {
    if (over) return; wait -= dt; if (wait > 0) return;
    let near = Infinity, seen = false;
    for (const id of who) { const a = m.live(id); if (!a || m.kit.cast.state(a).downedS > 0 || a.staggerS > 0 || a.fleeS > 0) continue; const e = m.kit.cast.state(a).position, p = m.me().position; near = Math.min(near, Math.hypot(e.x - p.x, e.z - p.z)); seen ||= seesYou(a); }
    held = near < reach ? held + dt : Math.max(0, held - dt * 2); unseen = seen ? 0 : unseen + dt;
    m.danger = near;
    if (held >= hold) { over = true; const c = acts(r, 'caught'); if (c) m.do(c); else m.fail('caught'); }
    else if (lose > 0 && unseen > lose) { over = true; const l = acts(r, 'lost'); if (l) m.do(l); }
  }, hint: () => (over || wait > 0 ? null : near(m.danger)), stop() { m.danger = Infinity; for (const id of who) { const a = m.live(id); if (a) a.brain = () => ({ x: 0, z: 0 }); } } };
};
const near = (d: number): string | null => (d < 5 ? '바로 뒤입니다!' : null);
const rival: Make = (m, r) => { let done = false, wait = n(r, 'delay', 0); m.walk(r.who as string, r.to as Place, () => (wait > 0 ? 0 : n(r, 'speed', 5)), () => { done = true; m.do(acts(r, 'arrive')!); }); return { tick(dt) { wait -= dt; void done; } }; };
const carry: Make = (m, r) => {
  m.items.set(r.item as string, r.label as string); const drop = (r.dropOn as readonly string[] | undefined) ?? [], top = n(r, 'top', 0);
  return { tick() { if (!m.items.has(r.item as string)) return; if (top > 0) m.kit.body.limit = Math.min(m.kit.body.limit, top); if (drop.some((e) => m.happened(e as never) > 0)) { m.items.delete(r.item as string); const d = acts(r, 'dropped'); if (d) m.do(d); } }, stop() { m.items.delete(r.item as string); } };
};
/** Leans against every step to the side; hold the key towards which it tips. */
const balance: Make = (m, r) => {
  let tilt = 0.05, rate = 0, wait = 2, push = 0;
  return { tick(dt) {
    const v = m.kit.body.speed(), i = m.kit.s.input, seated = m.me().vehicle !== null, lean = seated ? i.value('steerRight') - i.value('steerLeft') : i.value('moveRight') - i.value('moveLeft'), fast = v > 5 ? 2.1 : v > 1 ? 1 : 0.35;
    if ((wait -= dt) <= 0) { wait = 1.6 + m.kit.rng() * 1.6; push = (m.kit.rng() - 0.5) * 2; }
    if (m.happened('bump') > 0) rate += (m.kit.rng() - 0.5) * 2.4;
    rate += (tilt * 1.5 * fast + push * n(r, 'sway', 1.5) * fast - lean * n(r, 'steer', 2.4) - rate * 1.1) * dt; tilt = clamp(tilt + rate * dt, -1, 1); push *= Math.exp(-1.5 * dt);
    const from = n(r, 'from', 0.38); if (Math.abs(tilt) > from) m.addGauge(r.id as string, -n(r, 'spill', 20) * (Math.abs(tilt) - from + 0.08) * dt);
  }, hint: () => (tilt > 0.25 ? '오른쪽으로 기웁니다  D' : tilt < -0.25 ? '왼쪽으로 기웁니다  A' : null) };
};
/** Watchers see a cone in front of them; walls hide, crouching halves, running can be heard. */
const stealth: Make = (m, r) => {
  let seen = false; const cos = Math.cos((n(r, 'angle', 80) * Math.PI) / 360), ears = n(r, 'noise', 7) * (m.kit.has('flag.cap-softshoes') ? 0.5 : 1);
  return { tick(dt) {
    const p = m.me().position, low = m.kit.s.input.value('crouch') > 0.5, loud = m.kit.body.speed() > 5 && !low; let most = 0;
    for (const id of r.watchers as readonly string[]) {
      const a = m.live(id); if (!a) continue; const e = m.kit.cast.state(a); if (e.downedS > 0) continue;
      const dx = p.x - e.position.x, dz = p.z - e.position.z, d = Math.hypot(dx, dz) || 1, range = n(r, 'range', 14) * (low ? 0.6 : 1), facing = (-Math.sin(e.yaw) * dx - Math.cos(e.yaw) * dz) / d;
      if (d < range && facing > cos && m.clear(e.position, p)) most = Math.max(most, 1 + 1.6 * (1 - d / range));
      else if (loud && d < ears) most = Math.max(most, 0.7);
    }
    seen = most > 0; m.addGauge(r.id as string, (seen ? (most * m.gaugeMax(r.id as string)) / n(r, 'fill', 1.4) : -m.gaugeMax(r.id as string) / n(r, 'cool', 4)) * dt);
  }, hint: () => (seen ? '들키고 있습니다' : null) };
};
const pressedKey = (m: Script, keys: readonly KeyName[]): number => keys.findIndex((k) => m.kit.s.input.pressed(KEY_ACTIONS[k]));
const rhythm: Make = (m, r) => {
  const keys = r.keys as readonly KeyName[], next = (): number => Math.floor(m.kit.rng() * keys.length), notes = Array.from({ length: 6 }, next), rate = n(r, 'bpm', 90) / 60, window = n(r, 'window', 0.16);
  let phase = 0, hit = false;
  const score = (ok: boolean, add: number): void => { m.streak = ok ? m.streak + 1 : 0; if (r.gauge) m.addGauge(r.gauge as string, ok ? add * (m.streak >= 4 ? 1.5 : 1) : -Math.abs(n(r, 'miss', 4))); };
  return { tick(dt) {
    phase += dt * rate; if (phase >= 1.5) { phase -= 1; if (!hit) score(false, 0); hit = false; notes.shift(); notes.push(next()); }
    const k = pressedKey(m, keys), off = Math.abs(phase - 1) / rate; if (k >= 0 && !hit) { hit = true; score(k === notes[0] && off < window, n(r, 'hit', 5)); }
  }, hint: () => `${Math.abs(phase - 1) / rate < 0.1 ? '●' : '○'}  ${notes.slice(0, 5).map((k, i) => (i ? keys[k] : `[${keys[k]}]`)).join('  ')}`, stop() { m.streak = 0; } };
};
const mash: Make = (m, r) => {
  const keys = r.keys as readonly KeyName[]; let at = 0, since = 9;
  return { tick(dt) { since += dt; if (m.kit.s.input.pressed(KEY_ACTIONS[keys[at]])) { m.addGauge(r.gauge as string, n(r, 'add', 4) * (since < n(r, 'slowest', 0.6) ? 1 : 0.5)); at = (at + 1) % keys.length; since = 0; } }, hint: () => `${keys.map((k, i) => (i === at ? `[${k}]` : k)).join('  ')}  번갈아 누르기` };
};
/** F takes the picture. Distance, framing and a free view decide how good it is, 0..100, kept in the variable 'shot.<id>' and the best in the medal. */
const photo: Make = (m, r) => {
  const subjects = Object.entries(r.subjects as Readonly<Record<string, Subject>>); let flash = 0;
  const look = (q: Subject): { score: number; why: string } => {
    const c = m.kit.s.camera, at = m.at(q.of), p = m.me().position, d = Math.hypot(at[0] - p.x, at[1] - p.z), vx = at[0] - c.position.x, vz = at[1] - c.position.z, l = Math.hypot(vx, vz) || 1, off = Math.acos(clamp((-Math.sin(c.rotation.y) * vx - Math.cos(c.rotation.y) * vz) / l, -1, 1));
    if (d > q.max) return { score: 0, why: '더 가까이' }; if (d < (q.min ?? 1.5)) return { score: 0, why: '너무 가깝습니다' }; if (off > 0.5) return { score: 0, why: '화면 가운데로' }; if (!m.clear({ x: p.x, y: p.y, z: p.z }, { x: at[0], y: p.y, z: at[1] })) return { score: 0, why: '무언가에 가렸습니다' };
    return { score: Math.round(100 * (1 - 0.7 * (off / 0.5)) * (1 - 0.25 * (d / q.max))), why: off < 0.15 ? 'F 찰칵' : 'F 찰칵 (조금 비뚤어짐)' };
  };
  const todo = () => subjects.filter(([id]) => !m.photos.has(id)), best = () => todo().map(([id, q]) => ({ id, q, ...look(q) })).sort((a, b) => b.score - a.score)[0];
  return { tick(dt) {
    flash = Math.max(0, flash - dt); m.extraMarkers.push(...todo().map(([id, q]) => ({ id: `photo:${id}`, kind: 'activity' as const, at: m.at(q.of), label: q.label })));
    if (!m.kit.s.input.pressed('shove') || flash > 0) return; flash = 0.6; const b = best(); if (!b) return;
    if (b.score > 0) { m.photos.set(b.id, b.score); m.kit.voice.toast(b.q.label, `구도 ${b.score}점`, 'good', 3); const a = acts(r, 'shot'); if (a) m.do(a); } else { const a = acts(r, 'bad'); if (a) m.do(a); }
  }, hint: () => { const b = best(); return b ? `${b.q.label}: ${b.why}` : null; } };
};
const collect: Make = (m, r) => {
  const p = new Pickups(m.run, n(r, 'r', 1.7)), name = r.count as string; for (const q of r.items as readonly Place[]) p.add((r.icon as string | undefined) ?? 'item', m.at(q), r.label as string);
  return { tick() { m.extraMarkers.push(...p.markers('objective')); if (p.take()) { m.vars[name] = (m.vars[name] ?? 0) + 1; const t = acts(r, 'take'); if (t) m.do(t); } }, stop() { p.clear(); } };
};
const GROUP: Record<string, number> = { crossing: 0, oncoming: 1, row: 2, flyers: 3 };
const crowd: Make = (m, r) => {
  const from = m.at(r.from as Place), to = m.at(r.to as Place), q = m.kit.s.world.route({ x: from[0], y: 0, z: from[1] }, { x: to[0], y: 0, z: to[1] }, 'walk'); if (!q || q.length < 2) throw new Error(`${m.mission.id}: no way for the crowd`);
  const t = new Track(q), count = n(r, 'count', 3);
  if (r.style === 'standing') for (let i = 0; i < count; i++) { const a = t.at((t.length * (i + 0.5)) / count, (i % 2 ? 1 : -1) * (1.6 + m.kit.rng() * 1.4)); if (!m.kit.s.world.buildingAt(a.x, a.z)) m.kit.cast.add(m.run.owner, m.kit.cast.student(i), a.x, a.z, { yaw: yawOf(-a.dx, -a.dz), tags: ['crowd', ...((r.tags as string[] | undefined) ?? [])] }); }
  // Groups are spread evenly; every one is of the asked style.
  else crowds(m.run, t, Array.from({ length: count }, (_x, i) => (i + 1) / (count + 1)), GROUP[r.style as string]);
  return { tick() {} };
};
const followers: Make = (m, r) => {
  const who = new Map((r.who as readonly string[]).map((id, i) => [id, { slot: i, away: 0 }])), gap = n(r, 'gap', 1.2), stray = n(r, 'stray', 14), name = r.count as string;
  for (const [id, w] of who) { m.actor(id).brain = (_a, e) => { const p = m.me().position, dx = p.x - e.position.x, dz = p.z - e.position.z, d = Math.hypot(dx, dz), v = n(r, 'speed', 4.4); return d < gap + w.slot * 0.8 ? { x: 0, z: 0 } : { x: (dx / d) * v, z: (dz / d) * v }; }; }
  return { tick(dt) { for (const [id, w] of [...who]) { const a = m.live(id); if (!a) { who.delete(id); continue; } const e = m.kit.cast.state(a).position, p = m.me().position; w.away = Math.hypot(e.x - p.x, e.z - p.z) > stray ? w.away + dt : 0; if (w.away > 1.5) { who.delete(id); a.brain = () => ({ x: 0, z: 0 }); const l = acts(r, 'lost'); if (l) m.do(l); } } m.vars[name] = who.size; } };
};
/** Escorts an NPC along walkable paths: calls out "기다려!" if the player gets too far ahead, and clears when both reach the destination. */
const escort: Make = (m, r) => {
  const id = r.who as string, to = r.to as Place, reach = n(r, 'r', 4.5), gap = n(r, 'gap', 1.8), speed = n(r, 'speed', 4.8), stray = n(r, 'stray', 11), lose = n(r, 'lose', 0);
  const warnText = (r.warn as string | undefined) ?? '기다려! 너무 빠르잖아!', npcName = m.mission.cast?.[id]?.name ?? '동행';
  let far = false, waitingDest = false, awayS = 0, over = false;
  let way: { track: Track | null; age: number; s: number } | null = null;
  const actor = m.actor(id);
  m.trackCompany(id, { gap, speed });
  actor.brain = (_a, e, dt) => {
    if (over) return { x: 0, z: 0 };
    const p = m.me().position, dest = m.at(to), pDest = Math.hypot(dest[0] - p.x, dest[1] - p.z);
    const tx = pDest <= reach ? dest[0] : p.x, tz = pDest <= reach ? dest[1] : p.z;
    const dx = tx - e.position.x, dz = tz - e.position.z, d = Math.hypot(dx, dz) || 1;
    if (pDest > reach && d < gap) return { x: 0, z: 0 };
    if (pDest <= reach && d < 1.2) return { x: 0, z: 0 };
    const moveSpeed = pDest <= reach ? speed * 1.25 : d > stray * 0.65 ? speed * 1.15 : speed;
    if (d < 14 && m.clear(e.position, { x: tx, y: e.position.y, z: tz })) { way = null; return { x: (dx / d) * moveSpeed, z: (dz / d) * moveSpeed }; }
    if (!way || (way.age += dt) > 1.2) { const q = m.kit.s.world.route(e.position, { x: tx, y: 0, z: tz }, 'walk'); way = { track: q && q.length > 1 ? new Track(q) : null, age: 0, s: 0 }; }
    if (!way.track) return { x: (dx / d) * moveSpeed, z: (dz / d) * moveSpeed };
    way.s += moveSpeed * dt; const pt = way.track.at(way.s + 1), gx = pt.x - e.position.x, gz = pt.z - e.position.z, g = Math.hypot(gx, gz) || 1;
    return { x: (gx / g) * moveSpeed, z: (gz / g) * moveSpeed };
  };
  return {
    tick(dt) {
      if (over) return;
      const a = m.live(id); if (!a) return;
      const e = m.kit.cast.state(a).position, p = m.me().position, dest = m.at(to);
      const d = Math.hypot(e.x - p.x, e.z - p.z), pDest = Math.hypot(dest[0] - p.x, dest[1] - p.z), nDest = Math.hypot(dest[0] - e.x, dest[1] - e.z);
      const npcReach = Math.max(reach + 1.5, 4.5);
      far = d > stray && pDest > reach;
      waitingDest = pDest <= reach && nDest > npcReach;
      if (far) {
        m.kit.voice.quip(npcName, warnText, 8);
        m.extraMarkers.push({ id: `escort:${id}`, kind: 'activity', at: [e.x, e.z], label: `${npcName} (기다려!)` });
      }
      if (lose > 0) {
        awayS = d > stray * 1.6 ? awayS + dt : Math.max(0, awayS - dt * 2);
        if (awayS >= lose) { over = true; m.untrackCompany(id); a.brain = () => ({ x: 0, z: 0 }); const l = acts(r, 'lost'); if (l) m.do(l); return; }
      }
      if (pDest <= reach && nDest <= npcReach) {
        over = true; m.untrackCompany(id); a.brain = () => ({ x: 0, z: 0 });
        const arr = acts(r, 'arrive');
        if (arr) m.do(arr); else m.completeStep();
      }
    },
    hint: () => (over ? null : far ? `${npcName}: 기다려! 앞서가면 놓칩니다` : waitingDest ? `${npcName}이(가) 따라오고 있습니다 · 잠시 기다려 주세요` : null),
    stop() { m.untrackCompany(id); const a = m.live(id); if (a) a.brain = () => ({ x: 0, z: 0 }); },
  };
};
const wind: Make = (m, r) => { let t = 0; return { tick(dt) { t += dt; const k = 1 + n(r, 'gust', 0) * Math.sin(t * 1.7) * Math.sin(t * 0.6); m.kit.body.wind = { x: n(r, 'x', 0) * k, z: n(r, 'z', 0) * k }; }, stop() { m.kit.body.wind = { x: 0, z: 0 }; } }; };
const ride: Make = (m, r) => { if (r.profile === 'skate') { m.kit.body.character()!.setProfile('skate'); return { tick() {}, stop() { m.kit.body.character()?.setProfile('foot'); } }; } const id = m.actor(r.who as string).id; m.kit.body.ride(id); return { tick() {}, stop() { if (m.kit.body.mount?.id === id) m.kit.body.dismount(); } }; };
const limit: Make = (m, r) => ({ tick() { m.kit.body.limit = Math.min(m.kit.body.limit, n(r, 'speed', 4)); } });
export const choose = (m: Script, odds: readonly Odds[]): readonly Action[] | null => {
  const can = odds.filter((o) => !o.when || m.is(o.when)), sum = can.reduce((s, o) => s + (o.weight ?? 1), 0); let x = m.kit.rng() * sum;
  for (const o of can) if ((x -= o.weight ?? 1) <= 0) return o.do; return null;
};
const random: Make = (m, r) => { const [a, b] = r.every as [number, number], most = n(r, 'most', Infinity); let wait = a + m.kit.rng() * (b - a), count = 0; return { tick(dt) { if (count >= most || (wait -= dt) > 0) return; wait = a + m.kit.rng() * (b - a); const d = choose(m, r.pick as readonly Odds[]); if (d) { count++; m.do(d); } } }; };
/** Stay beside someone who walks: escort, tail or interview. */
const stay: Make = (m, r) => { let t = 0, over = false; const seconds = n(r, 'seconds', 5); return { tick(dt) { if (over) return; const p = m.me().position, q = m.at(r.who as string); t = Math.hypot(q[0] - p.x, q[1] - p.z) < n(r, 'r', 4) ? t + dt : Math.max(0, t - dt); m.share = t / seconds; if (t >= seconds) { over = true; m.share = null; m.do(acts(r, 'done')!); } }, stop() { m.share = null; } }; };

export const MAKE: Readonly<Record<Rule['type'], Make>> = { timer, gauge, chaser, rival, carry, balance, stealth, rhythm, mash, photo, collect, crowd, followers, escort, wind, ride, limit, random, near: stay };
export type { Condition, Spot };

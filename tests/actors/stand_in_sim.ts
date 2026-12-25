/**
 * A small traffic and crowd generator with the record layout of src/contracts/sim.ts. It exists for development and tests of the
 * drawing code only; crates/sim is the real one. Agents follow the edges of nav.bin around a focus point.
 */
import { ARCHETYPES } from '../../src/contracts/archetypes.ts';
import type { ArchetypeKey } from '../../src/contracts/archetypes.ts';
import { EntityKind, indexOf, makeEntityId } from '../../src/contracts/entity.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import type { ModuleFactory } from '../../src/contracts/loop.ts';
import { NAV_EDGE_WORDS, NAV_NODE_WORDS, NavEdgeFlag } from '../../src/contracts/nav.ts';
import { AGENT_WORDS, AgentFlag, AgentWord } from '../../src/contracts/sim.ts';
import type { SimPort } from '../../src/contracts/sim.ts';
import { Behaviour, wrap } from '../../src/actors/agents.ts';
import { readNav } from '../../src/world/nav.ts';
import type { Nav } from '../../src/world/nav.ts';

const CARS: readonly ArchetypeKey[] = ['sedan', 'sedan', 'hatchback', 'taxi', 'suv', 'van', 'scooter', 'bus', 'shuttle', 'scooter'];
const PEDS: readonly ArchetypeKey[] = ['studentA', 'studentB', 'studentC', 'studentD', 'studentA', 'studentB', 'resident', 'shopkeeper'];
interface Mind { edge: number; s: number; lane: number; want: number; pause: number; umbrella: boolean; phone: boolean; leader: number; flee: number; fx: number; fz: number; panic: number; down: number }

export interface StandIn extends SimPort {
  /** Moves every agent by one tick. focus: agents live within radius of it. */ step(dt: number, focus: { x: number; z: number }, rain: number, obstacles?: readonly { x: number; z: number; r: number }[]): void;
  knockDown(id: EntityId, seconds: number): void;
  /** Archetypes the vehicles are drawn from. */ kinds: readonly ArchetypeKey[];
  radius: number;
}
export function createStandIn(nav: Nav, capacity = 300, seed = 1): StandIn {
  let state = seed >>> 0; const rnd = (): number => { state = (state + 0x6d2b79f5) >>> 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const prev = new Float32Array(capacity * AGENT_WORDS), curr = new Float32Array(capacity * AGENT_WORDS), u = new Uint32Array(curr.buffer), minds: (Mind | null)[] = Array.from({ length: capacity }, () => null), generation = new Uint8Array(capacity);
  let cars = 0, people = 0; const nodeOf = (n: number, c: number): number => nav.nodesF[n * NAV_NODE_WORDS + c]!, edgeU = (e: number, c: number): number => nav.edgesU[e * NAV_EDGE_WORDS + c]!, edgeF = (e: number, c: number): number => nav.edgesF[e * NAV_EDGE_WORDS + c]!;
  const at = { x: 0, y: 0, z: 0, yaw: 0 }, along = (e: number, s: number, side: number): typeof at => { const a = edgeU(e, 0), b = edgeU(e, 1), l = edgeF(e, 2) || 1, t = Math.min(1, Math.max(0, s / l)), dx = (nodeOf(b, 0) - nodeOf(a, 0)) / l, dz = (nodeOf(b, 2) - nodeOf(a, 2)) / l; at.x = nodeOf(a, 0) + (nodeOf(b, 0) - nodeOf(a, 0)) * t - dz * side; at.y = nodeOf(a, 1) + (nodeOf(b, 1) - nodeOf(a, 1)) * t; at.z = nodeOf(a, 2) + (nodeOf(b, 2) - nodeOf(a, 2)) * t + dx * side; at.yaw = Math.atan2(-dx, -dz); return at; };
  const twoWay = (e: number): boolean => { const a = edgeU(e, 0), b = edgeU(e, 1), first = nav.nodesU[b * NAV_NODE_WORDS + 5]!, n = nav.nodesU[b * NAV_NODE_WORDS + 6]!; for (let i = first; i < first + n; i++) if (edgeU(i, 1) === a && (edgeU(i, 5) & NavEdgeFlag.Drive)) return true; return false; };
  const next = (e: number, flag: number): number => { const b = edgeU(e, 1), a = edgeU(e, 0), first = nav.nodesU[b * NAV_NODE_WORDS + 5]!, n = nav.nodesU[b * NAV_NODE_WORDS + 6]!; let pick = -1, seen = 0, back = -1; for (let i = first; i < first + n; i++) { if (!(edgeU(i, 5) & flag)) continue; if (edgeU(i, 1) === a) { back = i; continue; } if (flag === NavEdgeFlag.Walk && edgeU(i, 5) & NavEdgeFlag.Stairs) continue; seen++; if (rnd() < 1 / seen) pick = i; } return pick >= 0 ? pick : back; };
  const nearby = { x: NaN, z: NaN, drive: [] as number[], walk: [] as number[] };
  const gather = (x: number, z: number): void => { if (Math.hypot(x - nearby.x, z - nearby.z) < 12) return; nearby.x = x; nearby.z = z; nearby.drive.length = nearby.walk.length = 0; for (let e = 0; e < nav.edgeCount; e++) { const a = edgeU(e, 0), f = edgeU(e, 5); if (Math.hypot(nodeOf(a, 0) - x, nodeOf(a, 2) - z) > port.radius || edgeF(e, 2) < 2) continue; if (f & NavEdgeFlag.Drive) nearby.drive.push(e); if (f & NavEdgeFlag.Walk && !(f & (NavEdgeFlag.Stairs | NavEdgeFlag.Crossing))) nearby.walk.push(e); } };
  const put = (i: number, key: ArchetypeKey, m: Mind, side: number): void => { const o = i * AGENT_WORDS, a = ARCHETYPES[key]; generation[i]!++; along(m.edge, m.s, side); curr[o] = at.x; curr[o + 1] = at.y; curr[o + 2] = at.z; curr[o + 3] = at.yaw; for (let k = 4; k < 12; k++) curr[o + k] = 0; u[o + AgentWord.id] = makeEntityId(a.kind, generation[i]!, i); u[o + AgentWord.archetype] = a.index | (Math.floor(rnd() * 65536) << 16); u[o + AgentWord.flags] = AgentFlag.Active; u[o + AgentWord.state] = a.kind === EntityKind.Vehicle ? Behaviour.Cruise : Behaviour.Walk; minds[i] = m; prev.set(curr.subarray(o, o + AGENT_WORDS), o); };
  const spawn = (i: number, car: boolean): void => {
    const list = car ? nearby.drive : nearby.walk; if (list.length === 0) return; const e = list[Math.floor(rnd() * list.length)]!, m: Mind = { edge: e, s: rnd() * edgeF(e, 2), lane: car ? (twoWay(e) ? edgeF(e, 3) * 0.5 : 0) : (rnd() - 0.5) * 2 * Math.min(1.1, edgeF(e, 3)), want: car ? 6 + rnd() * 4 : 1.05 + rnd() * 0.55, pause: 0, umbrella: rnd() < 0.85, phone: rnd() < 0.22, leader: -1, flee: 0, fx: 0, fz: 0, panic: 0, down: 0 };
    if (car) { along(e, m.s, m.lane); for (let k = 0; k < cars; k++) { const o = k * AGENT_WORDS; if (minds[k] && k !== i && Math.hypot(curr[o]! - at.x, curr[o + 2]! - at.z) < 9) return; } }
    // Every third walker joins the one before, side by side.
    if (!car && i > cars && rnd() < 0.36) { const l = minds[i - 1]; if (l && l.leader < 0 && !l.phone) { m.leader = i - 1; m.edge = l.edge; m.s = l.s; m.lane = l.lane + 0.62; m.phone = false; } }
    put(i, car ? port.kinds[Math.floor(rnd() * port.kinds.length)]! : PEDS[Math.floor(rnd() * PEDS.length)]!, m, m.lane);
  };
  const clearSlot = (i: number): void => { minds[i] = null; u[i * AGENT_WORDS + AgentWord.flags] = 0; };
  const port: StandIn = {
    capacity, prevF32: prev, currF32: curr, currU32: u, kinds: CARS, radius: 170, pursuit: { state: 'none', pursuers: 0, escape: 0 },
    setDensity(v, p) { for (let i = 0; i < capacity; i++) clearSlot(i); cars = Math.min(v, capacity); people = Math.min(p, capacity - cars); nearby.x = NaN; }, setWarning() {}, disguise() {}, stateHash: () => state,
    startle(p, radius, strength) { for (let i = cars; i < cars + people; i++) { const m = minds[i], o = i * AGENT_WORDS; if (m && Math.hypot(curr[o]! - p.x, curr[o + 2]! - p.z) < radius) { m.flee = 3 + rnd() * 2; m.fx = p.x; m.fz = p.z; m.panic = strength * (rnd() < 0.15 ? 0 : 0.7 + rnd() * 0.3); } } },
    takeover(id) { const o = indexOf(id) * AGENT_WORDS; if (u[o + AgentWord.id] === id) u[o + AgentWord.flags]! |= AgentFlag.Physics; }, release(id) { const o = indexOf(id) * AGENT_WORDS; if (u[o + AgentWord.id] === id) u[o + AgentWord.flags]! &= ~AgentFlag.Physics; },
    knockDown(id, seconds) { const m = minds[indexOf(id)]; if (m) m.down = seconds; },
    step(dt, focus, rain, obstacles = []) {
      prev.set(curr); gather(focus.x, focus.z);
      for (let i = 0; i < cars + people; i++) {
        const car = i < cars, o = i * AGENT_WORDS, m = minds[i]; if (!m) { spawn(i, car); continue; } let f = u[o + AgentWord.flags]!; if (f & AgentFlag.Physics) continue;
        const x = curr[o]!, z = curr[o + 2]!; if (Math.hypot(x - focus.x, z - focus.z) > port.radius * 1.35) { clearSlot(i); continue; }
        const lead = m.leader >= 0 ? minds[m.leader] : null; let want = m.want, behaviour: number = car ? Behaviour.Cruise : Behaviour.Walk; f &= ~(AgentFlag.Braking | AgentFlag.Fleeing | AgentFlag.Downed | AgentFlag.Umbrella | AgentFlag.Phone | AgentFlag.Grouped);
        const yaw = curr[o + 3]!, hx = -Math.sin(yaw), hz = -Math.cos(yaw); let speed = curr[o + AgentWord.speed]!;
        if (m.down > 0) { m.down -= dt; want = 0; speed = 0; f |= AgentFlag.Downed; behaviour = Behaviour.Down; }
        else if (car) {
          let gap = 60; for (let k = 0; k < cars + people; k++) { const q = k * AGENT_WORDS; if (k === i || !minds[k]) continue; const dx = curr[q]! - x, dz = curr[q + 2]! - z, d = dx * hx + dz * hz; if (d > 0 && d < 24 && Math.abs(dx * hz - dz * hx) < (k < cars ? 1.7 : 1.25)) gap = Math.min(gap, d - (k < cars ? 5.2 : 3.4)); } for (const q of obstacles) { const dx = q.x - x, dz = q.z - z, d = dx * hx + dz * hz; if (d > 0 && d < 24 && Math.abs(dx * hz - dz * hx) < 1 + q.r) gap = Math.min(gap, d - 3.4 - q.r); }
          want = Math.min(want, Math.max(0, gap - 1.6) * 0.8, 2.6 + 7 * Math.max(0, 1 - Math.abs(wrap(aim(m, 9) - yaw)) * 1.3)); if (want < speed - 0.4) f |= AgentFlag.Braking; if (gap < 4) behaviour = Behaviour.Blocked;
          if (speed < 0.05 && want < 0.1) { m.pause += dt; if (m.pause > 25) { clearSlot(i); continue; } } else m.pause = 0;
        } else {
          if (rain > 0.15 && m.umbrella && m.flee <= 0) f |= AgentFlag.Umbrella; if (m.phone) f |= AgentFlag.Phone; if (m.leader >= 0 || minds[i + 1]?.leader === i) f |= AgentFlag.Grouped;
          if (m.flee > 0) { m.flee -= dt; if (m.panic === 0) { want = 0; behaviour = Behaviour.Cower; } else { want = 3 + 2 * m.panic; behaviour = Behaviour.Flee; } f |= AgentFlag.Fleeing; }
          else if (m.pause > 0) { m.pause -= dt; want = 0; behaviour = Behaviour.Idle; } else if (lead) { if (lead.pause > 0) { want = 0; behaviour = Behaviour.Idle; } else want = lead.want + (lead.s - m.s) * 0.8; } else if (rnd() < dt / 45) m.pause = 5 + rnd() * 9;
        }
        speed += Math.max(-(car ? 6.5 : 7) * dt, Math.min((car ? 2.2 : 4) * dt, want - speed)); speed = Math.max(0, speed); m.s += speed * dt;
        while (m.s > edgeF(m.edge, 2)) { m.s -= edgeF(m.edge, 2); const e = lead ? next(m.edge, NavEdgeFlag.Walk) : next(m.edge, car ? NavEdgeFlag.Drive : NavEdgeFlag.Walk); if (e < 0) { clearSlot(i); break; } m.edge = e; if (car) m.lane = twoWay(e) ? edgeF(e, 3) * 0.5 : 0; } if (!minds[i]) continue; if (lead && lead.edge !== m.edge && lead.s < 3) { m.edge = lead.edge; m.s = lead.s; }
        // The body steers towards a point ahead of it, so corners are rounded.
        const ahead = car ? 5 + speed * 0.35 : 0.9; let to = aim(m, ahead); if (m.flee > 0 && m.panic > 0) to = to + wrap(Math.atan2(-(x - m.fx), -(z - m.fz)) - to) * 0.25; if (!car && behaviour === Behaviour.Idle && f & AgentFlag.Grouped) to = faceMate(i, to);
        const turnMax = car ? Math.max(0.02, speed * 0.22) : 3.2, dy = Math.max(-turnMax * dt, Math.min(turnMax * dt, wrap(to - yaw) * (car ? 2.6 : 5) * dt * (car ? 1 : 1))); const now = yaw + dy; along(m.edge, m.s, m.lane); const ex = at.x - x, ez = at.z - z, pull = Math.min(1, dt * (car ? 0.6 : 0.9)) * Math.min(1, speed);
        const nx = x - Math.sin(now) * speed * dt + ex * pull, nz = z - Math.cos(now) * speed * dt + ez * pull, y = curr[o + 1]! + (at.y - curr[o + 1]!) * Math.min(1, dt * 12); curr[o] = nx; curr[o + 1] = y; curr[o + 2] = nz; curr[o + 3] = now; curr[o + 4] = (nx - x) / dt; curr[o + 5] = 0; curr[o + 6] = (nz - z) / dt; curr[o + 7] = dy / dt; const a = edgeU(m.edge, 0), b = edgeU(m.edge, 1), pitch = car ? Math.atan2(nodeOf(b, 1) - nodeOf(a, 1), edgeF(m.edge, 2) || 1) : 0; curr[o + 8]! += (pitch - curr[o + 8]!) * 0.1; const two = car && (u[o + AgentWord.archetype]! & 0xffff) === ARCHETYPES.scooter.index; curr[o + 9]! += ((two ? Math.max(-0.5, Math.min(0.5, (speed * dy) / dt / 9.81)) : 0) - curr[o + 9]!) * 0.15; curr[o + AgentWord.speed] = speed; u[o + AgentWord.flags] = f; u[o + AgentWord.state] = behaviour | (m.edge << 8);
      }
      function aim(m: Mind, ahead: number): number { let e = m.edge, s = m.s + ahead; if (s > edgeF(e, 2)) { s = edgeF(e, 2); } const o = minds.indexOf(m) * AGENT_WORDS; along(e, s, m.lane); void e; const dx = at.x - curr[o]!, dz = at.z - curr[o + 2]!; return dx * dx + dz * dz < 0.02 ? at.yaw : Math.atan2(-dx, -dz); }
      function faceMate(i: number, old: number): number { const mate = minds[i]!.leader >= 0 ? minds[i]!.leader : i + 1, a = i * AGENT_WORDS, b = mate * AGENT_WORDS, dx = curr[b]! - curr[a]!, dz = curr[b + 2]! - curr[a + 2]!; return minds[mate] && Math.hypot(dx, dz) < 3 ? Math.atan2(-dx, -dz) : old; }
    },
  };
  return port;
}

declare global { interface Window { __standIn?: StandIn } }
/** Puts the generator in the place of src/sim: mirrors agents into the entity store as the real bridge does. */
export const createModule: ModuleFactory = (s) => {
  let sim: StandIn; const known = new Map<number, EntityId>();
  return {
    name: 'stand-in simulation', dispose() {},
    async init() { const r = await fetch('/data/nav.bin'); sim = createStandIn(readNav(await r.arrayBuffer()), 300, 7); s.sim = sim; window.__standIn = sim; },
    tick: { sim({ dt }) {
      const me = s.entities.get(s.entities.playerId); if (!me) return; sim.step(dt, me.position, s.environment.rain, [{ x: me.position.x, z: me.position.z, r: me.vehicle === null ? 0.4 : 1.2 }]);
      const { currU32: u, currF32: f } = sim; for (let i = 0; i < sim.capacity; i++) {
        const o = i * AGENT_WORDS, on = (u[o + AgentWord.flags]! & AgentFlag.Active) !== 0, id = u[o + AgentWord.id]! as EntityId, old = known.get(i); if (old !== undefined && (!on || old !== id)) { if (s.entities.get(old)?.authority === 'sim') s.entities.despawn(old); known.delete(i); } if (!on) continue;
        if (!known.has(i)) { known.set(i, id); const key = Object.entries(ARCHETYPES).find(([, a]) => a.index === (u[o + AgentWord.archetype]! & 0xffff))![0]; s.entities.adopt(id, { archetype: key, position: { x: f[o]!, y: f[o + 1]!, z: f[o + 2]! }, yaw: f[o + 3]! }); }
        else if (s.entities.get(id)?.authority === 'sim') s.entities.mutate(id, 'sim', (e) => { e.position.x = f[o]!; e.position.y = f[o + 1]!; e.position.z = f[o + 2]!; e.yaw = f[o + 3]!; e.pitch = f[o + 8]!; e.roll = f[o + 9]!; e.velocity.x = f[o + 4]!; e.velocity.z = f[o + 6]!; });
      }
    } },
  };
};

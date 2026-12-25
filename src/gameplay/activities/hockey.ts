import { yawOf } from '../../contracts/math.ts';
import type { Actor } from '../cast.ts';
import type { Spot } from '../content.ts';
import { clamp, params } from '../kit.ts';
import type { ActivityKind, Outcome } from '../kit.ts';
import { centreOf, floorOf, inRing, needIce, notify, quip, speak } from './common.ts';

interface HockeyP { rivalSpeed: number; shot: number }
/** The goal stands this far from the boards, as in the hall. */ const BEHIND = 4;
/** Half the width that counts as a goal, a hand wider than the frame. */ const MOUTH = 1.1;
/** Half the width a keeper covers. */ const PADS = 0.55;
const KEEPER_SPEED = 1.5, FACE_OFF_S = 2.2, NEAR_GOAL = 12;
/** Two skaters and a keeper on each side; the player is one of the skaters. F knocks the puck loose, Space shoots where the player looks or passes. */
export const hockey: ActivityKind = {
  spec: { rivalSpeed: 'number', shot: 'number' },
  blocked: needIce,
  create(run) {
    const { kit, def, stage } = run, p = params<HockeyP>(def), { body, cast, s, rng } = kit, floor = floorOf(kit, 'ice')!.floor, y = floor.y + 0.2, ring = floor.ring, c = centreOf(ring);
    // The long side of the ring is the direction of play. Its corners are round, so the length comes from the outline and not from that side.
    let ax = 1, az = 0, long = 0;
    ring.forEach((q, i) => { const r = ring[(i + 1) % ring.length], l = Math.hypot(r[0] - q[0], r[1] - q[1]); if (l > long) { long = l; ax = (r[0] - q[0]) / l; az = (r[1] - q[1]) / l; } });
    const at = (a: number, b: number): Spot => [c[0] + ax * a - az * b, c[1] + az * a + ax * b], local = (x: number, z: number): { a: number; b: number } => ({ a: (x - c[0]) * ax + (z - c[1]) * az, b: -(x - c[0]) * az + (z - c[1]) * ax });
    const line = Math.max(...ring.map((q) => local(q[0], q[1]).a)) - BEHIND;
    const puck = { x: c[0], z: c[1], vx: 0, vz: 0, owner: null as Actor | 'me' | null, free: FACE_OFF_S };
    const disc = s.entities.spawn(7, { authority: 'script', archetype: 'pickup.puck', position: { x: c[0], y: floor.y + 0.05, z: c[1] }, tags: new Set(['mission', 'puck']) });
    let us = 0, them = 0, golden = false, pause = FACE_OFF_S, gap: 1 | -1 = 1, goalStreak = 0, steals = 0;
    const team = new Map<Actor, 1 | -1>(), keepers = new Map<Actor, 1 | -1>(), sideOf = (o: Actor | 'me'): 1 | -1 => (o === 'me' ? 1 : team.get(o)!);
    const pos = (o: Actor | 'me'): { x: number; z: number; yaw: number } => { const e = o === 'me' ? body.me() : cast.state(o); return { x: e.position.x, z: e.position.z, yaw: e.yaw }; };
    const fromPuck = (o: Actor | 'me'): number => { const e = pos(o); return Math.hypot(e.x - puck.x, e.z - puck.z); };
    const shoot = (to: Spot, power: number): void => { const dx = to[0] - puck.x, dz = to[1] - puck.z, d = Math.hypot(dx, dz) || 1; puck.vx = (dx / d) * power; puck.vz = (dz / d) * power; puck.owner = null; puck.free = 0.35; };
    const towards = (x: number, z: number, to: Spot, v: number): { x: number; z: number } => { const dx = to[0] - x, dz = to[1] - z, d = Math.hypot(dx, dz); return d < 0.25 ? { x: 0, z: 0 } : { x: (dx / d) * v, z: (dz / d) * v }; };
    const skater = (t: 1 | -1, slot: number): Actor => cast.add(run.owner, cast.student(slot + (t > 0 ? 0 : 2)), ...at(-t * 5, slot ? 5 : -2), {
      y, courage: 0, tags: [t > 0 ? 'team:sticks' : 'team:blaze', 'skater'], solid: false,
      brain: (a, e) => {
        const v = t > 0 ? p.rivalSpeed * 0.92 : p.rivalSpeed, me = local(e.position.x, e.position.z), go = (to: Spot): { x: number; z: number } => towards(e.position.x, e.position.z, to, v);
        if (pause > 0) return go(at(-t * 5, slot ? 5 : -2));
        if (puck.owner === a) {
          // From the side towards the far corner, now and then wide of the goal.
          if (line - t * me.a < 10 && rng() < 0.02) shoot(at(t * (line + 1), (rng() - 0.5) * 3.6), p.shot * 0.85);
          return go(at(t * (line - 4), slot ? 4 : -4));
        }
        if (puck.owner && sideOf(puck.owner) === t) { const q = local(puck.x, puck.z); return go(at(clamp(q.a + t * 6, -line + 4, line - 4), q.b > 0 ? -5 : 5)); }
        // The nearest one of a side goes for the puck, the other one covers.
        const first = [...team.keys(), ...(t > 0 ? (['me'] as const) : [])].filter((o) => o === 'me' || (sideOf(o) === t && !keepers.has(o))).every((o) => o === a || fromPuck(o) >= fromPuck(a));
        return go(first ? [puck.x, puck.z] : at(-t * line * 0.45, slot ? 4 : -4));
      },
    });
    const keeper = (t: 1 | -1): Actor => {
      const k = cast.add(run.owner, cast.student(t > 0 ? 3 : 1), ...at(-t * (line - 0.9), 0), { y, courage: 0, tags: [t > 0 ? 'team:sticks' : 'team:blaze', 'skater', 'keeper'], solid: false, brain: (_a, e) => towards(e.position.x, e.position.z, at(-t * (line - 0.9), clamp(local(puck.x, puck.z).b, -0.8, 0.8)), KEEPER_SPEED) });
      k.face = yawOf(t * ax, t * az); k.gaze = true; keepers.set(k, t); return k;
    };
    for (const t of [1, -1] as const) { team.set(keeper(t), t); team.set(skater(t, 0), t); if (t < 0) team.set(skater(t, 1), t); }
    const faceOff = (): void => { puck.x = c[0]; puck.z = c[1]; puck.vx = puck.vz = 0; puck.owner = null; puck.free = pause = FACE_OFF_S; };
    /** Where the player's look meets the goal line, or null when it points somewhere else. */
    const aim = (): number | null => { const me = body.me(), q = local(me.position.x, me.position.z), fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw), da = fx * ax + fz * az, db = -fx * az + fz * ax; if (da < 0.3 || q.a > line) return null; const b = q.b + (db / da) * (line - q.a); return Math.abs(b) < 5 ? clamp(b, -MOUTH + 0.15, MOUTH - 0.15) : null; };
    const strike = (): void => {
      const me = body.me(), b = aim(), q = local(me.position.x, me.position.z);
      if (b !== null && line - q.a < NEAR_GOAL + 6) { shoot(at(line + 1, b), p.shot * (0.8 + 0.25 * Math.min(1, body.speed() / 9))); return; }
      const mate = [...team.keys()].find((o) => sideOf(o) === 1 && !keepers.has(o))!, e = cast.state(mate); shoot([e.position.x + e.velocity.x * 0.6, e.position.z + e.velocity.z * 0.6], p.shot * 0.6);
    };
    const start = at(-4, 2); body.place(start[0], start[1], yawOf(ax, az), y); body.character()!.setProfile('skate');
    const won = (): Outcome => (us > them
      ? { ok: true, score: us - them, notes: [...(us >= 3 ? ['해트트릭 화력!'] : []), ...(steals ? [`퍽 탈취 ${steals}회`] : [])] }
      : { ok: false, reason: 'lost' });
    return {
      tick(dt): Outcome | null {
        puck.free = Math.max(0, puck.free - dt); pause = Math.max(0, pause - dt);
        if (puck.owner) {
          const o = pos(puck.owner); puck.x = o.x - Math.sin(o.yaw) * 0.8; puck.z = o.z - Math.cos(o.yaw) * 0.8;
          if (puck.owner !== 'me' && (cast.state(puck.owner).downedS > 0 || puck.owner.staggerS > 0)) {
            if (sideOf(puck.owner) < 0) { steals++; notify(run, '바디체크 성공!', '상대 퍽을 빼냈습니다 · 지금 역습!', 'good', 2.2); }
            puck.owner = null;
          }
        } else {
          const was = local(puck.x, puck.z); puck.x += puck.vx * dt; puck.z += puck.vz * dt; const f = Math.exp(-0.35 * dt); puck.vx *= f; puck.vz *= f;
          const l = local(puck.x, puck.z), t = l.a > 0 ? 1 : -1;
          for (const [k, own] of keepers) { const e = cast.state(k), q = local(e.position.x, e.position.z); if (-own * l.a >= -own * q.a && -own * was.a < -own * q.a && Math.abs(l.b - q.b) < PADS && k.staggerS <= 0) { shoot(at(own * -(line - 9), l.b >= q.b ? 9 : -9), p.shot * 0.4); quip(run, '중계', own > 0 ? 'hockey.saved' : 'hockey.stopped', 8); } }
          if (Math.abs(was.a) < line && Math.abs(l.a) >= line && Math.abs(l.b) < MOUTH && pause === 0) {
            if (t > 0) {
              us++; goalStreak++;
              const title = golden ? '골든골 결승타!' : goalStreak >= 3 ? `해트트릭 폭발! (${us}:${them})` : us === 1 && them === 0 ? '선제골!' : us === them + 1 && them > 0 ? `역전골! (${us}:${them})` : `득점! (${us}:${them})`;
              notify(run, title, us - them >= def.gold ? '골드 점수차 달성 중!' : `골드까지 ${Math.max(1, def.gold - (us - them))}골 차이 더!`, 'good', 2.8);
              if (goalStreak === 2) speak(run, '중계', '연속 득점! 참살이 스틱스가 빙판을 장악합니다!', 6);
            } else {
              them++; goalStreak = 0;
              notify(run, `실점 (${us}:${them})`, 'F 바디체크로 퍽을 끊고 빈 구석을 노리세요!', 'bad', 2.6);
            }
            quip(run, '중계', t > 0 ? 'hockey.goal' : 'hockey.against', 1); faceOff(); if (golden) return won();
          } else if (!inRing(puck.x, puck.z, ring)) { puck.vx *= -0.7; puck.vz *= -0.7; puck.x += (c[0] - puck.x) * 0.03; puck.z += (c[1] - puck.z) * 0.03; }
        }
        if (puck.free === 0) for (const o of ['me', ...team.keys()] as const) { if (o === puck.owner || (puck.owner && sideOf(o) === sideOf(puck.owner)) || (o !== 'me' && keepers.has(o))) continue; if (fromPuck(o) < (puck.owner ? 0.75 : 1.3) && (o === 'me' || (cast.state(o).downedS === 0 && o.staggerS <= 0))) { if (o === 'me' && puck.owner && sideOf(puck.owner) < 0) steals++; puck.owner = o; puck.free = 0.6; break; } }
        const mine = puck.owner === 'me'; if (mine && s.input.pressed('jump')) strike();
        s.entities.mutate(disc, 'script', (e) => { e.position.x = puck.x; e.position.z = puck.z; e.velocity = { x: puck.vx, y: 0, z: puck.vz }; });
        const me = body.me().position, left = line - local(me.x, me.z).a, rival = cast.state([...keepers.keys()].find((k) => keepers.get(k) === -1)!).position, open = local(rival.x, rival.z).b;
        // The marker shows the corner that the keeper leaves free.
        if (Math.abs(open) > 0.15) gap = open > 0 ? -1 : 1;
        stage.objective = `참살이 스틱스 ${us} : ${them} 정릉천 블레이즈`;
        stage.markers = [mine ? { id: 'goal', kind: 'objective', at: at(line, gap * 0.75), label: '빈 구석' } : { id: 'puck', kind: 'objective', at: [puck.x, puck.z], label: '퍽' }];
        stage.hint = pause > 0 ? '가운데에서 다시 시작합니다' : !mine ? 'F로 밀쳐 퍽을 빼앗으세요' : left < NEAR_GOAL ? '골대 앞에서 Space로 슛. 보는 쪽 구석으로 날아갑니다' : '골대로 달리세요. Space로 동료에게 패스';
        stage.gauge = null;
        return null;
      },
      timeUp(): Outcome | null { if (us !== them) return won(); if (golden) return { ok: false, reason: 'draw' }; golden = true; run.extraS += 45; notify(run, '골든골 서든데스!', '다음 한 골이 승부를 결정합니다! (+45초)', 'info', 3.6); quip(run, '중계', 'hockey.golden', 1); return null; },
      dispose() { s.entities.despawn(disc); body.character()?.setProfile('foot'); },
    };
  },
};

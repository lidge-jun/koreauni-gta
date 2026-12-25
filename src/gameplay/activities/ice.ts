import { ARCHETYPES } from '../../contracts/archetypes.ts';
import { yawOf } from '../../contracts/math.ts';
import type { FloorSpec } from '../../contracts/world.ts';
import type { Actor } from '../cast.ts';
import type { Spot } from '../content.ts';
import { clamp, params } from '../kit.ts';
import type { ActivityKind, Outcome, Run } from '../kit.ts';
import { centreOf, floorOf, inRing, line, MilestoneAnnouncer, needIce, notify, provide, quip, speak } from './common.ts';

const CELL = 1;
/** Fastest a machine moves on the ice, also after a bump, m/s. */
const TOP = 6;
/** Which square metres of the ice are clean. */
export class IceGrid {
  readonly cells = new Map<number, boolean>();
  private clean = 0;
  private readonly x0: number; private readonly z0: number;
  constructor(ring: readonly Spot[]) {
    const xs = ring.map((q) => q[0]), zs = ring.map((q) => q[1]);
    this.x0 = Math.floor(Math.min(...xs)); this.z0 = Math.floor(Math.min(...zs));
    for (let x = this.x0; x < Math.max(...xs); x += CELL) for (let z = this.z0; z < Math.max(...zs); z += CELL) if (inRing(x + 0.5, z + 0.5, ring) && [[2, 0], [-2, 0], [0, 2], [0, -2]].every(([a, b]) => inRing(x + 0.5 + a, z + 0.5 + b, ring))) this.cells.set(this.key(x, z), false);
    if (this.cells.size < 100) throw new Error('the ice is too small');
  }
  private key(x: number, z: number): number { return Math.floor(x - this.x0) * 4096 + Math.floor(z - this.z0); }
  get share(): number { return this.clean / this.cells.size; }
  /** Cleans or scratches a strip across the direction of travel. Returns the cells that changed. */
  paint(x: number, z: number, dx: number, dz: number, width: number, clean: boolean): number {
    let n = 0;
    for (let a = -width / 2; a <= width / 2; a += 0.5) { const k = this.key(x - dz * a, z + dx * a); if (this.cells.has(k) && this.cells.get(k) !== clean) { this.cells.set(k, clean); this.clean += clean ? 1 : -1; n++; } }
    return n;
  }
  /** Nearest cell in the wanted state. */
  find(x: number, z: number, clean: boolean): Spot | null { let best: Spot | null = null, d = Infinity; for (const [k, v] of this.cells) if (v === clean) { const cx = this.x0 + Math.floor(k / 4096) + 0.5, cz = this.z0 + (k % 4096) + 0.5, e = (cx - x) ** 2 + (cz - z) ** 2; if (e < d) { d = e; best = [cx, cz]; } } return best; }
}

interface ResurfacerP { width: number; need: number; rivalSpeed: number; rivalWidth: number; skatersAt: number }
/** Slow-motion land grab on ice. The rival scratches what you polish; a bump stalls it, the horn clears skaters. */
export const resurfacer: ActivityKind = {
  spec: { width: 'number', need: 'number', rivalSpeed: 'number', rivalWidth: 'number', skatersAt: 'number' },
  blocked: needIce,
  create(run) {
    const { kit, def, stage } = run, p = params<ResurfacerP>(def), { body, cast, s } = kit, floor: FloorSpec = floorOf(kit, 'ice')!.floor, mid = centreOf(floor.ring), y = floor.y + 0.2;
    const grid = new IceGrid(floor.ring), start = grid.find(floor.ring[0][0], floor.ring[0][1], false)!, far = grid.find(2 * mid[0] - start[0], 2 * mid[1] - start[1], false)!;
    const mine = provide(run, 'resurfacer', start, yawOf(mid[0] - start[0], mid[1] - start[1]), true, y);
    const beats = new MilestoneAnnouncer();
    let stall = 0, target: Spot | null = null, think = 0, skaters: Actor[] = [], called = false, stalls = 0;
    const rival = cast.add(run.owner, 'resurfacer', far[0], far[1], {
      y, solid: true, courage: 0, tags: ['rival'],
      brain: (_a, e, dt) => {
        if (stall > 0) { stall -= dt; return { x: 0, z: 0 }; }
        if ((think -= dt) <= 0 || !target) { think = 1.5; target = grid.find(e.position.x, e.position.z, true) ?? mid; }
        const dx = target[0] - e.position.x, dz = target[1] - e.position.z, d = Math.hypot(dx, dz);
        if (d < 0.6) { think = 0; return { x: 0, z: 0 }; }
        return { x: (dx / d) * p.rivalSpeed, z: (dz / d) * p.rivalSpeed };
      },
    });
    stage.objective = `얼음 ${Math.round(p.need * 100)}% 닦기`;
    const outcome = (): Outcome => (grid.share >= p.need
      ? { ok: true, score: grid.share * 100, notes: stalls ? [`경쟁 정빙기 견제 ${stalls}회`] : [] }
      : { ok: false, reason: 'ice' });
    return {
      tick(): Outcome | null {
        const me = body.me(), r = cast.state(rival), v = me.velocity, speed = Math.hypot(v.x, v.z), gap = Math.hypot(r.position.x - me.position.x, r.position.z - me.position.z);
        const pct = Math.round(grid.share * 100);
        if (grid.share >= 0.25) beats.once('ice:25', () => notify(run, '빙판 25% 광택!', '큰 원으로 겹치지 않게 밀어 나가세요!', 'info', 2.4));
        if (grid.share >= p.need) beats.once('ice:pass', () => {
          notify(run, `합격선 ${Math.round(p.need * 100)}% 돌파!`, `이제 골드(${def.gold}%) 영역에 도전하세요!`, 'good', 3);
          speak(run, '링크장 소장', '좋아! 얼음이 반짝이기 시작했어! 더 넓혀 봐!', 8);
        });
        if (grid.share >= 0.75) beats.once('ice:75', () => notify(run, '빙판 75% 달성!', `골드(${def.gold}%)가 코앞입니다!`, 'good', 2.8));
        stage.gauge = { label: `닦은 얼음 ${pct}%`, value: grid.share, goodWhenHigh: true };
        stage.markers = [{ id: 'rival', kind: 'objective', at: [r.position.x, r.position.z], label: '경쟁 정빙기' }];
        stage.hint = me.vehicle !== mine ? '정빙기로 돌아가세요' : run.t < 9 ? '겹치지 않게 큰 원으로. 모서리는 미리 꺾으세요' : skaters.length ? 'H 경적으로 스케이터를 비키게 하세요' : stall > 0 ? '경쟁 정빙기가 멈췄습니다. 지금 앞서세요' : '경쟁 정빙기를 들이받으면 잠깐 멈춥니다';
        // The rival cannot be moved, so a push from it throws the own machine across the hall. Machines this heavy only shove each other.
        if (me.vehicle === mine && speed > TOP) { const k = ((TOP - speed) / speed) * ARCHETYPES.resurfacer.massKg; s.physics.impulse(mine, { x: v.x * k, y: 0, z: v.z * k }); }
        if (gap < 4.4 && speed > 1.8 && stall <= 0) {
          stall = 6; stalls++;
          notify(run, '경쟁 정빙기 정지! (6초)', '지금 빈 구역을 빠르게 점령하세요!', 'good', 2.6);
          quip(run, '경쟁 기사', 'ice.stall', 1);
        }
        if (speed > 0.4 && me.vehicle === mine) grid.paint(me.position.x, me.position.z, v.x / speed, v.z / speed, p.width, true);
        const rv = Math.hypot(r.velocity.x, r.velocity.z);
        if (rv > 0.4) grid.paint(r.position.x, r.position.z, r.velocity.x / rv, r.velocity.z / rv, p.rivalWidth, false);
        if (!called && run.t > p.skatersAt) {
          called = true;
          notify(run, '스케이터 난입!', 'H 경적을 울려 얼음에서 내보내세요!', 'bad', 3.2);
          kit.voice.say([['동아리 회장', line(kit, 'ice.skaters')]], true);
          for (let i = 0; i < 5; i++) { let a = i; skaters.push(cast.add(run.owner, cast.student(i), mid[0] + (i - 2) * 1.5, mid[1], { y, courage: 6, tags: ['skater'], brain: (_x, _e, dt) => { a += dt * 0.8; return { x: Math.cos(a) * 3.4, z: Math.sin(a * 1.3) * 3.4 }; } })); }
        }
        const beforeSkaters = skaters.length;
        for (const k of [...skaters]) { const e = cast.state(k), q = e.position; grid.paint(q.x, q.z, 1, 0, 0.6, false); if (!inRing(q.x, q.z, floor.ring) || k.fleeS > 1.2 && k.fleeS < 1.4) { skaters = skaters.filter((o) => o !== k); cast.drop(k); } }
        if (beforeSkaters > 0 && skaters.length === 0) notify(run, '링크 정리 완료!', '이제 얼음을 완벽하게 다듬으세요!', 'good', 2.6);
        return grid.share >= 0.985 ? outcome() : null;
      },
      timeUp: outcome,
    };
  },
};

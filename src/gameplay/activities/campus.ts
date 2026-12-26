import type { Actor } from '../cast.ts';
import { follow, toAndFro } from '../cast.ts';
import type { ActivityDef, Spot } from '../content.ts';
import { clamp, gapTo, params } from '../kit.ts';
import type { ActivityKind, Kit, Outcome } from '../kit.ts';
import { centreOf, ComboTracker, goal, inRing, line, MilestoneAnnouncer, notify, Pickups, quip, speak, trackOf } from './common.ts';

interface LibraryP { seats: readonly Spot[]; names: readonly string[]; rivals: number; speed: number; ghost: Spot; bagS: number }
/** Musical chairs across the campus. Best of three; in the second round the free seat turns out to belong to a bag. */
export const library: ActivityKind = {
  spec: { seats: 'spots', names: 'texts', rivals: 'number', speed: 'number', ghost: 'spot', bagS: 'number' },
  create(run) {
    const { kit, def, stage } = run, p = params<LibraryP>(def), { body, cast, feel, voice, rng } = kit;
    let round = 0, won = 0, lost = 0, seat: Spot = p.seats[0], from: Spot = def.at, bag = 0, waitS = 1.6, ghosted = false, spare = kit.has('flag.sujin-seat'), rivals: { a: Actor; there: boolean; bag: number }[] = [];
    let dodges = 0;
    const open = (to: Spot, start: Spot, label: string): void => {
      seat = to; bag = 0; for (const r of rivals) cast.drop(r.a); rivals = [];
      const track = trackOf(run, start, to, 'walk');
      for (let i = 0; i < p.rivals; i++) {
        // The fastest rival is only beaten with short cuts, coffee legs or elbows; the others are company.
        const q = track.at(1 + i * 1.3, (i % 2 ? -1 : 1) * 1.4), v = p.speed * (1 - i * 0.045 + rng() * 0.03), r = { a: null as unknown as Actor, there: false, bag: 0 };
        r.a = cast.add(run.owner, cast.student(i + round), q.x, q.z, { solid: false, courage: 5, tags: ['rival'], brain: follow(track, () => (waitS > 0 ? 0 : v), (i % 3) - 1, () => { r.there = true; }, 1 + i * 1.3) });
        rivals.push(r);
      }
      goal(run, to, label); stage.objective = `빈자리 ${round + 1}번째: ${label}`;
    };
    open(p.seats[0], from, p.names[0]);
    const end = (mine: boolean): Outcome | null => {
      if (mine) won++; else lost++;
      quip(run, mine ? null : '경쟁자', mine ? 'library.won' : 'library.lost', 1);
      if (won === 2) {
        return {
          ok: true,
          score: run.t,
          notes: [
            ...(lost === 0 ? ['2연승 스트레이트 착석!'] : ['극적인 역전 착석!']),
            ...(dodges >= 2 ? [`인파 돌파 ${dodges}회`] : []),
          ],
        };
      }
      if (lost === 2 && !spare) return { ok: false, reason: 'seat' };
      // The friend keeps one seat, once: the round that would have ended it is played again.
      if (lost === 2) { spare = false; lost = 1; round--; notify(run, '모수진 찬스 발동!', '친구가 자리를 지켜 줬습니다 · 재도전!', 'good', 3.2); voice.say([['모수진', line(kit, 'library.kept')]], true); }
      else if (mine) notify(run, `${won}승 선취!`, won === 1 && lost === 0 ? '다음 자리까지 잡으면 2연승 스트레이트!' : '매치포인트! 마지막 자리만 남았습니다!', 'good', 3);
      else notify(run, '자리 선점 실패!', '다음 알림엔 직선 돌파·인파 회피 가속을 노리세요', 'bad', 3);
      round++; ghosted = false; waitS = 1.6; const m = body.me().position; from = [m.x, m.z]; open(p.seats[round], from, p.names[round]);
      return null;
    };
    return {
      tick(dt): Outcome | null {
        waitS = Math.max(0, waitS - dt);
        const left = gapTo(body.me().position, seat);
        stage.gauge = { label: `${won}승 ${lost}패`, value: bag / p.bagS, goodWhenHigh: true };
        stage.hint = left < 2.5 ? '멈춰서 가방 놓기' : waitS > 0 ? '알림이 떴습니다. 뛰세요!' : round === 0 && run.t < 12 ? '경쟁자를 F로 밀칠 수는 있습니다. 조교가 안 본다면요' : won === 1 && lost === 1 ? '1승 1패 최종 라운드! 먼저 가방을 올리세요!' : null;
        for (const r of rivals) if (r.there) { r.bag += dt; if (r.bag > p.bagS + 0.5) { if (round === 1 && !ghosted) break; return end(false); } }
        const first = left < 2.5 || rivals.some((r) => r.there);
        if (round === 1 && !ghosted && first) {
          ghosted = true; const m = body.me().position;
          notify(run, '유령 좌석 함정!', '가방만 덩그러니… 새 진짜 빈자리로 즉시 전환!', 'info', 3.2);
          voice.say([[null, line(kit, 'library.ghost')]], true);
          open(p.ghost, [m.x, m.z], '진짜 빈자리');
          return null;
        }
        bag = left < 2.5 && body.speed() < 1.2 ? bag + dt : 0;
        return bag >= p.bagS ? end(true) : null;
      },
      resolve() {
        for (const m of feel.misses) {
          void m; dodges++; body.boost(1.2, 8.6);
          if (dodges === 2 || dodges === 5) notify(run, `인파 돌파 ${dodges}회!`, '스쳐 지나가며 전력 가속 발동!', 'good', 2.2);
        }
      },
    };
  },
};

interface ClockP { minutes: number; from: number; slow: number; fast: number; pigeonAt: number; rate: number }
/** The bell tower runs on pedals. Alternate A and D in a steady rhythm or time itself slows down; at half past a pigeon sits on the minute hand. */
export const clock: ActivityKind = {
  spec: { minutes: 'number', from: 'number', slow: 'number', fast: 'number', pigeonAt: 'number', rate: 'number' },
  create(run) {
    const { kit, stage } = run, p = params<ClockP>(run.def), { body, s, voice } = kit, env = s.environment;
    const rhythm = new ComboTracker(1.2, [6, 12, 20], 3);
    const beats = new MilestoneAnnouncer();
    let last: 'moveLeft' | 'moveRight' | null = null, since = 9, spin = 0, done = 0, chain = 0, pigeon: number | null = null, visited = false, hits = 0, turns = 0;
    env.setClock(p.from); body.freeze();
    stage.objective = '페달을 밟아 정오까지 시간을 돌리기';
    return {
      tick(dt): Outcome | null {
        since += dt; chain = Math.max(0, chain - dt);
        rhythm.tick(dt);
        for (const k of ['moveLeft', 'moveRight'] as const) if (s.input.pressed(k) && k !== last && chain === 0) {
          if (since < p.fast && turns > 2) {
            chain = 1.6; spin *= 0.3; rhythm.reset();
            notify(run, '체인 이탈!', '너무 빨랐습니다 · 한 박자 천천히 교대하세요', 'bad', 2.2);
            quip(run, null, 'clock.chain', 2);
          } else {
            const want = clamp(0.28 / Math.max(since, 0.01), 0.3, 1.25); spin += (want - spin) * 0.45;
            const hit = rhythm.hit(1.1);
            if (hit.isMilestone) {
              notify(run, `완벽 페달 ${hit.count}연속!`, '시계 톱니가 경쾌하게 맞물립니다!', 'good', 2.2);
              if (hit.count === 12) speak(run, null, '시계탑의 심장이 완벽한 박자로 뛰기 시작했습니다!', 8);
            }
          }
          last = k; since = 0; turns++;
        }
        spin = Math.max(0, spin - (since > p.slow ? 0.7 : 0.05) * dt);
        if (done > p.minutes * 0.35) beats.once('clock:early', () => notify(run, '11시 54분 돌파!', '리듬을 유지하세요 · 절반 가까이 왔습니다', 'info', 2.6));
        if (!visited && done > p.minutes * p.pigeonAt) {
          visited = true; pigeon = 3;
          notify(run, '비둘기 난입!', 'F를 세 번 눌러 분침에서 쫓아내세요!', 'bad', 3);
          voice.say([['비둘기', line(kit, 'clock.pigeon')]], true);
        }
        if (pigeon !== null) {
          if (s.input.pressed('shove')) { pigeon--; hits++; }
          if (pigeon <= 0) {
            pigeon = null;
            notify(run, '분침 복구 완료!', '정오까지 마지막 스퍼트!', 'good', 2.6);
            quip(run, null, 'clock.shoo', 1);
          }
        }
        const flow = pigeon !== null || chain > 0 ? 0 : spin;
        // Time really stands still when nobody pedals.
        env.timeScale = flow * p.rate; done += flow * p.rate * dt;
        const left = Math.max(0, p.minutes - done);
        stage.gauge = { label: `시계 속도 · 정오까지 ${left.toFixed(1)}분`, value: flow, goodWhenHigh: true };
        stage.hint = pigeon !== null ? 'F를 눌러 비둘기를 쫓으세요' : chain > 0 ? '체인이 빠졌습니다' : 'A와 D를 번갈아, 너무 빠르지 않게';
        if (left > 0) return null;
        env.setClock(p.from + p.minutes); voice.say([[null, line(kit, 'clock.noon')]], true);
        return { ok: true, score: run.t, notes: rhythm.best >= 6 ? [`최고 페달 리듬 ${rhythm.best}연속`] : [] };
      },
      dispose() { env.timeScale = 1; body.unfreeze(); void hits; },
    };
  },
};

interface PoolP { ducks: number; chainS: number; drainAt: number; pull: number }
/** Metres round the start that the rain floods. The ducks then spread as far as in a square pool of 28 metres, for which the times were set. */
const FLOOD_M = 20, FLOOD_RAYS = 48;
/** A pool that a place has built counts when its middle is this near to the start, metres. */
const BUILT_M = 40;
/** Highest step that the water still covers, height of the look-out for solid things, and the distance kept from them, metres. */
const FLOOD_STEP_M = 0.45, KNEE_M = 0.45, CLEAR_M = 0.6;
/** Outline of the water, and the height from which its ground is looked up; undefined is the open sky. */
interface Basin { ring: readonly Spot[]; y: number | undefined }
const builtPool = (kit: Kit, def: ActivityDef): Basin | null => {
  for (const p of kit.s.places.all()) for (const f of p.floors) if (f.surface === 'water' && gapTo({ x: def.at[0], z: def.at[1] }, centreOf(f.ring)) < BUILT_M) return { ring: f.ring, y: f.y + 0.2 };
  return null;
};
/** Open ground at the start, where rain can stand. */
const openGround = (kit: Kit, [x, z]: Spot): boolean => { const { world } = kit.s, g = world.ground(x, z); return g !== null && g.surface !== 'indoor' && world.buildingAt(x, z) === null; };
/**
 * No place has built a pool, so the rain floods the plaza itself. The water spreads from the start in straight lines until a wall, a high step or
 * anything solid stops it. Every spot inside can therefore be reached from the middle. People who happen to stand there do not count.
 */
function flood(kit: Kit, at: Spot): Basin {
  const { world, physics } = kit.s, ring: Spot[] = [];
  for (let i = 0; i < FLOOD_RAYS; i++) {
    const a = (i / FLOOD_RAYS) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a); let r = 0, y = world.ground(at[0], at[1])!.y;
    while (r < FLOOD_M) {
      const from = { x: at[0] + dx * r, y: y + KNEE_M, z: at[1] + dz * r }, x = from.x + dx, z = from.z + dz, g = world.ground(x, z);
      if (!g || g.surface === 'indoor' || Math.abs(g.y - y) > FLOOD_STEP_M || world.buildingAt(x, z)) break;
      const hit = physics.raycast(from, { x: dx, y: g.y - y, z: dz }, 1 + CLEAR_M, kit.s.entities.playerId); if (hit && hit.entity === null) break;
      r++; y = g.y;
    }
    ring.push([at[0] + dx * r, at[1] + dz * r]);
  }
  return { ring, y: undefined };
}
/** The joke pool that opens only in heavy rain. Collect rubber ducks before the lifeguard finds out that nobody warmed up. */
export const pool: ActivityKind = {
  spec: { ducks: 'number', chainS: 'number', drainAt: 'number', pull: 'number' },
  blocked(kit, def) { return kit.s.environment.wetness < 0.85 ? '비가 더 와야 물이 찹니다' : builtPool(kit, def) === null && !openGround(kit, def.at) ? '계단광장이 아직 말라 있습니다' : null; },
  create(run) {
    const { kit, stage } = run, p = params<PoolP>(run.def), { body, s, rng, voice } = kit, built = builtPool(kit, run.def), { ring, y } = built ?? flood(kit, run.def.at), c = built ? centreOf(ring) : run.def.at;
    const ducks = new Pickups(run, 1.5), drift: { a: number; r: number; v: number }[] = [];
    const beats = new MilestoneAnnouncer();
    const span = Math.max(...ring.map((q) => gapTo({ x: c[0], z: c[1] }, q))) * 0.75;
    const where = (d: { a: number; r: number }): Spot => { for (let r = d.r; r > 0.5; r *= 0.8) { const q: Spot = [c[0] + Math.cos(d.a) * r, c[1] + Math.sin(d.a) * r]; if (inRing(q[0], q[1], ring)) return q; } return [c[0], c[1]]; };
    for (let i = 0; i < p.ducks; i++) { const d = { a: rng() * 6.28, r: span * (0.3 + 0.7 * rng()), v: (rng() < 0.5 ? -1 : 1) * (0.12 + rng() * 0.2) }; drift.push(d); ducks.add('duck', where(d), '고무 오리', y); }
    let chain = 0, streak = 0, bestStreak = 0, tips = 0, whistle: number | null = null, blown = false;
    body.place(...where({ a: 0, r: span }), 0, y);
    return {
      tick(dt): Outcome | null {
        chain = Math.max(0, chain - dt); if (chain === 0) streak = 0;
        drift.forEach((d, i) => { d.a += d.v * dt; ducks.move(i, where(d), y); });
        // Water up to the waist: swimming is slower than walking, so the order of the ducks matters.
        body.limit = 4.2;
        const before = ducks.items.map((q) => q.at), got = ducks.take();
        if (got) {
          drift.splice(before.indexOf(got.at), 1); streak++; bestStreak = Math.max(bestStreak, streak); chain = p.chainS; tips += 100 * Math.min(5, streak);
          if (streak === 3 || streak === 6 || streak === 10) notify(run, `오리 구조 ${streak}연속!`, `연속 보너스 +${100 * Math.min(5, streak)}원!`, 'good', 2.4);
          quip(run, '고무 오리', 'pool.duck', 5);
        }
        stage.objective = `고무 오리 ${p.ducks - ducks.items.length}/${p.ducks}`; stage.markers = ducks.markers('objective');
        stage.gauge = { label: `연속 ${streak}`, value: chain / p.chainS, goodWhenHigh: true };
        if (!blown && run.t > 14) { blown = true; whistle = 2.4; notify(run, '안전요원 호각!', '2.4초 안에 C를 눌러 준비운동 하세요!', 'bad', 2.4); voice.say([['안전요원', line(kit, 'pool.whistle')]], true); }
        if (whistle !== null) {
          whistle -= dt; stage.hint = '준비운동! C를 누르세요';
          if (s.input.value('crouch') > 0.5) { whistle = null; notify(run, '준비운동 통과!', '안전요원이 엄지를 치켜세웠습니다', 'good', 2.2); quip(run, '안전요원', 'pool.fine', 1); }
          else if (whistle <= 0) { whistle = null; run.extraS -= 6; body.stumble(1); notify(run, '준비운동 미이행 (-6초)', '다음 호각엔 꼭 C를 누르세요!', 'bad', 2.8); quip(run, '안전요원', 'pool.penalty', 1); }
        } else stage.hint = run.t > p.drainAt ? '배수구가 열렸습니다. 가운데로 빨려 갑니다' : null;
        if (run.t > p.drainAt) {
          beats.once('pool:drain', () => notify(run, '배수구 개방!', '가운데 소용돌이를 거슬러 외곽 오리부터 건지세요!', 'bad', 3.2));
          const m = body.me().position, dx = c[0] - m.x, dz = c[1] - m.z, d = Math.hypot(dx, dz) || 1; body.wind = { x: (dx / d) * p.pull, z: (dz / d) * p.pull };
        }
        return ducks.items.length === 0 ? { ok: true, score: run.t, bonus: tips, notes: bestStreak >= 3 ? [`최고 연속 구조 ${bestStreak}마리`] : [] } : null;
      },
      dispose() { ducks.clear(); body.limit = Infinity; body.wind = { x: 0, z: 0 }; },
    };
  },
};

interface QuietP { stops: readonly Spot[]; names: readonly string[]; run: number; walk: number; cool: number }
/** Flowers and books for the ward, without a sound. Running makes noise, grass and crouching swallow it. */
export const quietErrand: ActivityKind = {
  spec: { stops: 'spots', names: 'texts', run: 'number', walk: 'number', cool: 'number' },
  create(run) {
    const { kit, def, stage } = run, p = params<QuietP>(def), { body, s, cast, feel } = kit;
    const beats = new MilestoneAnnouncer();
    let i = 0, noise = 0, peak = 0; const soles = kit.has('flag.cap-softshoes') ? 0.5 : 1;
    const legs = p.stops.map((q, k) => trackOf(run, k ? p.stops[k - 1] : def.at, q, 'walk'));
    legs.forEach((t, k) => { for (let n = 0; n < 3; n++) { const at = t.length * (0.25 + n * 0.25), q = t.at(at, 1.4); cast.add(run.owner, 'resident', q.x, q.z, { courage: 0, tags: ['cart'], brain: toAndFro(t, () => 1.1, n % 2 ? 1.2 : -1.2, at) }); } void k; });
    const next = (): void => { goal(run, p.stops[i], p.names[i]); stage.objective = `조용히 ${p.names[i]}까지`; };
    next();
    return {
      tick(dt): Outcome | null {
        const me = body.me(), v = body.speed(), g = s.world.ground(me.position.x, me.position.z, me.position.y)?.surface, soft = g === 'grass' || s.input.value('crouch') > 0.5;
        if (g === 'grass' && v > 1.5) beats.once('quiet:grass', () => notify(run, '잔디 무음 구간!', '풀밭 위에서는 소음이 빠르게 식습니다', 'good', 2.6));
        noise = clamp(noise + (me.vehicle !== null ? 25 : v > 5 ? p.run * soles : v > 2.6 ? p.walk * soles : -p.cool) * (soft && v <= 5 ? 0 : 1) * dt - (soft ? p.cool * dt : 0), 0, 100); peak = Math.max(peak, noise);
        stage.gauge = { label: '소음', value: noise / 100, goodWhenHigh: false };
        stage.hint = noise > 70 ? '너무 시끄럽습니다. 잔디로 걷거나 C' : run.t < 10 ? '달리면 소음, 잔디는 무음' : null;
        if (noise > 60) quip(run, '간호사 선생님', 'quiet.warn', 9);
        if (noise >= 100) return { ok: false, reason: 'noise' };
        if (gapTo(me.position, p.stops[i]) > 3) return null;
        if (++i === p.stops.length) return { ok: true, score: run.t, bonus: Math.round((100 - peak) / 10) * 300, notes: [`가장 컸던 소음 ${Math.round(peak)}`] };
        notify(run, `병동 전달 (${i}/${p.stops.length})`, `다음 목적지: ${p.names[i]}`, 'good', 2.8);
        quip(run, null, 'quiet.stop', 1); next(); return null;
      },
      resolve() { for (const b of feel.bumps) { noise = Math.min(100, noise + 26); body.stumble(0.4); const o = s.entities.get(b.id); if (o) { notify(run, '배식 카트 충돌!', '소음 +26 · 잠시 숨을 고르세요', 'bad', 2.4); quip(run, '배식 카트', 'quiet.cart', 3); } } },
    };
  },
};

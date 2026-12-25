import { follow, pace, stand } from '../cast.ts';
import type { Actor, Brain } from '../cast.ts';
import type { Spot } from '../content.ts';
import { clamp, freeSpot, gapTo, params } from '../kit.ts';
import type { ActivityKind, Outcome, Run } from '../kit.ts';
import { ComboTracker, goal, line, MilestoneAnnouncer, notify, Pickups, quip, speak, SplitTracker, summarizeNearMisses, trackOf } from './common.ts';
import type { SplitCheckpoint } from './common.ts';

interface P { to: Spot; crowds: readonly number[]; coffees: readonly number[]; profAt: number; profMeet: number; profSpeed: number; bellS: number }
const ARRIVE = 5, COFFEE_S = 3.4, NERVE_S = 2.6, FAST = 9.6, CLASS_MIN = 2;
const SHORTCUT_COOLDOWN_S = 12, MAX_SHORTCUTS = 3, SHORTCUT_BONUS = 500;

/** Ordered route split checkpoints from Korea Univ. Station to Woodang Hall. */
export const RACE_SPLITS: readonly SplitCheckpoint[] = [
  { share: 0.3, label: 'LG-POSCO · 중앙광장' },
  { share: 0.62, label: '정경대 · 문과대 갈림길' },
  { share: 0.86, label: '우당교양관 막판 오르막' },
];

/**
 * The nine o'clock race. Crowds block the short way, cans of coffee tempt runners off it, and every narrow pass through people fills
 * the panic gauge until it bursts into speed. Half way the professor turns out to be late too, and whoever arrives second is late.
 */
export const race: ActivityKind = {
  spec: { to: 'spot', crowds: 'numbers', coffees: 'numbers', profAt: 'number', profMeet: 'number', profSpeed: 'number', bellS: 'number' },
  create(run) {
    const { kit, def, stage } = run, p = params<P>(def), { cast, body, voice, feel } = kit, env = kit.s.environment;
    const track = trackOf(run, def.at, p.to, 'walk'), cans = new Pickups(run, 1.5);
    const splits = new SplitTracker(RACE_SPLITS, def.gold);
    const combo = new ComboTracker(5.5, [2, 4, 6], 4);
    const beats = new MilestoneAnnouncer();
    let nerve = 0, prof: Actor | null = null, profPassed = false, profFast = 0, bell: number | null = null, bumps = 0, misses = 0;
    let splitHint: string | null = null, splitHintS = 0, shortcutCooldown = 0, shortcuts = 0, lastS = 0;
    crowds(run, track, p.crowds);
    // In the story the clock on the phone is the time limit: two minutes to nine.
    if (run.story) env.timeScale = CLASS_MIN / def.limitS;
    p.coffees.forEach((share, i) => { const q = track.at(track.length * share), side = i % 2 ? -3.2 : 3.2; cans.add('coffee', freeSpot(kit, q.x, q.z, -q.dz * side, q.dx * side), '캔커피'); });
    stage.objective = '9시 전에 우당교양관에 도착하기';
    goal(run, p.to, '우당교양관');
    return {
      tick(dt): Outcome | null {
        const me = body.me().position, here = track.project(me.x, me.z), left = gapTo(me, p.to);
        const share = track.length > 0 ? clamp(here.s / track.length, 0, 1) : 0;
        combo.tick(dt);
        splitHintS = Math.max(0, splitHintS - dt);
        shortcutCooldown = Math.max(0, shortcutCooldown - dt);
        if (splitHintS === 0) splitHint = null;

        // Route split checkpoints with live +/- gold pace comparison.
        const split = splits.check(share, run.t);
        if (split) {
          notify(run, `구간 스플릿 · ${split.label}`, split.summary, split.ahead ? 'good' : 'info', 3.5);
          splitHint = `${split.label} 통과 · ${split.summary}`;
          splitHintS = 3.2;
          if (split.index === 0) speak(run, '동기', split.ahead ? '야 페이스 미쳤다! LG-POSCO 벌써 통과야?!' : '중앙광장부터 오르막이야, 캔커피 챙겨!', 6);
          else if (split.index === 1) speak(run, '동기', split.ahead ? '정경대 갈림길 돌파! 이대로면 골드 각이다!' : '문과대 쪽으로 붙어! 아직 역전 가능해!', 6);
          else speak(run, '동기', '우당교양관 코앞이야! 마지막 스퍼트!!', 6);
        }

        // Shortcut detection (stairs, grass cutting, or off-route dash while advancing).
        const ground = kit.s.world.ground(me.x, me.z, me.y + 0.3);
        const advancing = here.s > lastS + 0.4 && body.speed() > 3.5;
        if (advancing && shortcutCooldown === 0 && shortcuts < MAX_SHORTCUTS && share > 0.08 && share < 0.92) {
          const surface = ground?.surface;
          const cutKind = surface === 'stairs' ? 'stairs' : surface === 'grass' ? 'grass' : Math.abs(here.side) > 5.5 ? 'alley' : null;
          if (cutKind) {
            shortcuts++;
            shortcutCooldown = SHORTCUT_COOLDOWN_S;
            body.boost(0.8, 9.1);
            const [label, reaction] = cutKind === 'stairs'
              ? ['계단 지름길!', '계단 두 칸씩! 고대생의 기본기입니다!']
              : cutKind === 'grass'
                ? ['잔디 가로지르기!', '잔디 직선 돌파! 관리실 아저씨 시선은 못 본 척!']
                : ['캠퍼스 샛길!', '지름길 확보! 정문 인파를 통째로 제쳤습니다!'];
            notify(run, label, `짧은 가속 + 보너스 ${SHORTCUT_BONUS}원`, 'good', 2.8);
            speak(run, null, reaction, 5);
          }
        }
        if (here.s > lastS) lastS = here.s;

        // 30 seconds left urgent professor roll-call warning.
        const rem = def.limitS > 0 ? def.limitS + run.extraS - run.t : Infinity;
        if (rem <= 30 && rem > 0 && left > ARRIVE) {
          beats.once('warn30', () => {
            voice.say([['교수님', '자, 30초 뒤 출석부 덮습니다! 뛰어오는 학생, 이름 외치면서 들어오세요!']], true);
            notify(run, '출석 마감 30초 전!', '교수님이 출석부 볼펜을 들었습니다', 'bad', 3.5);
          });
        }

        stage.hint = splitHint
          ?? (run.t < 7 ? 'Shift로 전력 질주. 힘은 8초면 바닥납니다'
            : run.t < 14 ? '사람 옆을 아슬아슬하게 스치면 지각 본능이 차오릅니다'
              : combo.count >= 2 ? `지각 본능 ${combo.count}연속 회피 중! 기세를 이어가세요` : null);
        stage.gauge = { label: combo.count >= 2 ? `지각 본능 · ${combo.count}연속` : '지각 본능', value: nerve, goodWhenHigh: true };
        stage.markers = cans.markers();
        if (cans.take()) { body.boost(COFFEE_S, FAST); quip(run, null, 'race.coffee', 3); }
        if (!prof && here.s > track.length * p.profMeet) {
          const at = track.length * p.profAt, q = track.at(at, 1.6);
          prof = cast.add(run.owner, 'resident', q.x, q.z, { yaw: Math.atan2(-q.dx, -q.dz), courage: 0, tags: ['professor'], solid: false, brain: follow(track, () => (profFast > 0 ? p.profSpeed + 0.7 : p.profSpeed), 1.6, () => { bell ??= p.bellS; }, at) });
          voice.say([[null, line(kit, 'race.professor')]], true);
        }
        if (prof) {
          const s = cast.state(prof), ahead = track.project(s.position.x, s.position.z).s;
          profFast = Math.max(0, profFast - dt);
          stage.markers.push({ id: 'race:professor', kind: 'objective', at: [s.position.x, s.position.z], label: '교수님' });
          if (!profPassed && here.s > ahead + 1) { profPassed = true; profFast = 6; voice.say([['교수님', line(kit, 'race.passed')]], true); }
          else if (profPassed && here.s < ahead - 1) { profPassed = false; quip(run, '교수님', 'race.overtaken', 6); }
        }
        if (bell !== null) {
          // The professor is in the room and reads the list: the last seconds count twice.
          if (bell === p.bellS) voice.say([['교수님', line(kit, 'race.bell')]], true);
          bell -= dt; stage.hint = `출석 부르는 중: ${Math.max(0, bell).toFixed(1)}초`;
          if (bell <= 0 && left > ARRIVE) return { ok: false, reason: 'professor' };
        }
        if (left > ARRIVE) return null;
        const first = !prof || bell === null;
        const bonus = (first ? 2000 : 0) + misses * 100 + shortcuts * SHORTCUT_BONUS;
        return {
          ok: true,
          score: run.t,
          bonus,
          notes: [
            ...(first ? ['교수님보다 먼저 2,000원'] : []),
            ...(misses ? [`아슬아슬 ${misses}번 ${(misses * 100).toLocaleString('ko-KR')}원`] : []),
            ...(combo.best >= 2 ? [`최고 회피 콤보 ${combo.best}연속`] : []),
            ...(shortcuts ? [`지름길 돌파 ${shortcuts}회 ${(shortcuts * SHORTCUT_BONUS).toLocaleString('ko-KR')}원`] : []),
            ...(bumps === 0 ? ['아무와도 부딪히지 않음'] : []),
          ],
        };
      },
      resolve() {
        const near = summarizeNearMisses(feel.misses, 0.35);
        for (let i = 0; i < near.total; i++) {
          misses++;
          nerve += 0.34;
          const hit = combo.hit();
          if (hit.count === 2) {
            body.boost(0.8, 9.1);
            notify(run, '지각 본능 2연속 회피!', '짧은 폭발 가속 발동!', 'good', 2.4);
            speak(run, '동기', '오 미쳤다! 그 틈을 그대로 뚫어?!', 5);
          } else if (hit.count === 4) {
            body.boost(1.2, 9.5);
            notify(run, '지각 본능 4연속 회피!', '전력 가속 + 동기 열광!', 'good', 2.8);
            speak(run, '동기', '야 이 페이스면 교수님보다 먼저 강의실 불 켜겠다!', 5);
          } else if (hit.count === 6) {
            body.boost(1.3, 9.6);
            notify(run, '지각 본능 6연속 초각성!', '안암의 바람 그 자체!', 'good', 2.8);
            speak(run, '동기', '전설의 8시 59분 러너 탄생이다!!', 5);
          }
          if (nerve >= 1) { nerve = 0; body.boost(NERVE_S, FAST); quip(run, null, 'race.nerve', 5); }
        }
        for (const b of feel.bumps) {
          const me = body.me(), o = kit.s.entities.get(b.id); if (!o) continue;
          bumps++; nerve = 0; combo.reset(); body.stumble(0.4);
          cast.hit(b.id, { x: o.position.x - me.position.x, z: o.position.z - me.position.z }, clamp(b.speed * 0.6, 2, 5), 0, me.id);
          quip(run, prof?.id === b.id ? '교수님' : '행인', prof?.id === b.id ? 'race.bump.professor' : 'race.bump', 3);
        }
      },
      dispose() { cans.clear(); if (run.story) env.timeScale = 1; },
    };
  },
};

/** Groups along the way. Each kind asks for a different answer: wait for the gap, weave, choose a side, or dodge. */
export function crowds(run: Run, track: ReturnType<typeof trackOf>, shares: readonly number[], only?: number): void {
  const { kit } = run, { cast, body, rng } = kit;
  shares.forEach((share, g) => {
    const s = track.length * share, kind = only ?? g % 4;
    const at = (along: number, side: number): Spot => { const q = track.at(s + along); return freeSpot(kit, q.x, q.z, -q.dz * side, q.dx * side); };
    const add = (spot: Spot, brain: Brain, tag: string): void => { cast.add(run.owner, cast.student(g * 3 + Math.floor(rng() * 4)), spot[0], spot[1], { brain, tags: [tag], yaw: rng() * 6.28 }); };
    if (kind === 0) for (let i = 0; i < 6; i++) { const a = at(i * 1.7, -4), b = at(i * 1.7, 4); add(i % 2 ? a : b, pace({ x: a[0], z: a[1] }, { x: b[0], z: b[1] }, 1.2 + rng() * 0.6, i % 2 ? 0 : 1), 'crossing'); }
    else if (kind === 1) for (let i = 0; i < 6; i++) { const side = -2.4 + (i % 3) * 2.4, a = at(14 + i * 2.2, side), b = at(-16, side); add(a, pace({ x: a[0], z: a[1] }, { x: b[0], z: b[1] }, 1.5, 0), 'oncoming'); }
    else if (kind === 2) {
      // Four friends side by side with one gap that wanders from side to side.
      for (let i = 0; i < 4; i++) {
        const home = -2.7 + i * 1.35, start = at(0, home);
        let t = rng() * 3;
        add(start, (_a, e, dt) => { t += dt; const q = track.at(s + Math.min(26, t * 1.1)), shift = Math.sin(t * 0.9) * 1.1, x = q.x - q.dz * (home + shift), z = q.z + q.dx * (home + shift); return { x: clamp((x - e.position.x) * 2, -2, 2), z: clamp((z - e.position.z) * 2, -2, 2) }; }, 'row');
      }
    } else {
      const spot = at(0, 2.6);
      const brain: Brain = (_a, e) => { const m = body.me(), dx = m.position.x + m.velocity.x * 0.6 - e.position.x, dz = m.position.z + m.velocity.z * 0.6 - e.position.z, d = Math.hypot(dx, dz); return d > 15 || d < 0.3 ? stand(_a, e, 0) : { x: (dx / d) * 2.9, z: (dz / d) * 2.9 }; };
      add(spot, brain, 'flyers');
    }
  });
}

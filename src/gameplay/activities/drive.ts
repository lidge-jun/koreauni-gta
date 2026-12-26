import type { ArchetypeKey } from '../../contracts/archetypes.ts';
import type { Spot } from '../content.ts';
import { joltOf } from '../combat.ts';
import { clamp, gapTo, params } from '../kit.ts';
import type { ActivityKind, Outcome } from '../kit.ts';
import { goal, lead, line, MilestoneAnnouncer, notify, provide, quip, speak, trackOf } from './common.ts';

interface AmbulanceP { pickup: Spot; bay: Spot; bayYaw: number; pass: number; soft: number; harsh: number; scareAt: number; scareS: number }
/** Training run with a dummy on board. Hurry on the way out, drive like carrying soup on the way back. */
export const ambulance: ActivityKind = {
  spec: { pickup: 'spot', bay: 'spot', bayYaw: 'number', pass: 'number', soft: 'number', harsh: 'number', scareAt: 'number', scareS: 'number' },
  create(run) {
    const { kit, def, stage } = run, p = params<AmbulanceP>(def), { body, feel, s, voice } = kit;
    const van = provide(run, 'ambulance', p.bay, p.bayYaw, true), home = trackOf(run, p.pickup, p.bay, 'drive');
    const beats = new MilestoneAnnouncer();
    let loaded = false, shock = 0, awake = 0, woke = false, stopS = 0, sirenS = 0, smoothS = 0;
    goal(run, p.pickup, '훈련 현장'); stage.objective = '훈련용 마네킹 데리러 가기';
    return {
      tick(dt): Outcome | null {
        const me = body.me(), at = loaded ? p.bay : p.pickup, left = gapTo(me.position, at), speed = body.speed();
        awake = Math.max(0, awake - dt); sirenS = Math.max(0, sirenS - dt);
        if (!lead(run, van, at, loaded ? '병원 하차장' : '훈련 현장') && me.vehicle !== van) stage.hint = '구급차로 돌아가세요';
        if (me.vehicle !== van) { return gapTo(me.position, at) > 900 ? { ok: false, reason: 'left' } : null; }
        // The siren clears the lane ahead, but the quiet zone around the hospital does not like it.
        if (s.input.pressed('horn') && sirenS === 0) { sirenS = 3; const f = { x: -Math.sin(me.yaw), z: -Math.cos(me.yaw) }, to = { x: me.position.x + f.x * 16, y: me.position.y, z: me.position.z + f.z * 16 }; s.sim.startle(to, kit.has('cap.siren') ? 30 : 20, 1); s.events.emit('crowd.startled', { at: to, radius: 20 }); }
        stage.hint = kit.quiet() ? '정숙 구역. 사이렌은 여기까지' : run.t < 8 ? 'H로 사이렌. 앞길이 열립니다' : awake > 0 ? '마네킹이 깨어났습니다. 충격 두 배' : left < 25 && speed > 8 ? '브레이크!' : null;
        stage.gauge = loaded ? { label: `마네킹 충격 ${Math.round(shock)}`, value: clamp(shock / 100, 0, 1), goodWhenHigh: false } : null;
        if (shock >= 100) return { ok: false, reason: 'shock' };
        if (loaded && speed > 4) {
          smoothS += dt;
          if (smoothS > 12) beats.once('amb:smooth', () => notify(run, '무충격 이송 페이스!', '마네킹이 아주 편안해 보입니다', 'good', 2.8));
        }
        if (loaded && !woke && home.project(me.position.x, me.position.z).s > home.length * p.scareAt) {
          woke = true; awake = p.scareS;
          notify(run, '마네킹 각성!', `${p.scareS}초간 충격 2배 · 급커브를 피하세요!`, 'bad', 3.2);
          voice.say([['마네킹', line(kit, 'ambulance.awake')]], true);
        }
        stopS = left < 7 && speed < 1 ? stopS + dt : 0;
        if (stopS < 0.5) return null;
        stopS = 0;
        if (!loaded) {
          loaded = true; goal(run, p.bay, '병원 하차장'); stage.objective = '마네킹을 살살 모시기';
          notify(run, '마네킹 탑승 완료!', `충격 ${p.pass} 미만 유지 (골드 ${def.gold} 미만)`, 'info', 3.4);
          voice.say([['훈련 교관', line(kit, 'ambulance.load')]], true);
          return null;
        }
        return shock < p.pass ? { ok: true, score: shock, bonus: Math.round((p.pass - shock) * 100 / 100) * 100, notes: shock < def.gold ? ['완벽 무충격 이송!'] : [] } : { ok: false, reason: 'rough' };
      },
      resolve(dt) {
        if (!loaded || body.me().vehicle !== van) return;
        const force = Math.hypot(feel.ahead * 0.85, feel.side), over = Math.max(0, force - p.soft);
        if (over > 0.5) smoothS = 0;
        shock += over * p.harsh * (awake > 0 ? 2 : 1) * dt;
        if (over > 3) quip(run, '마네킹', 'ambulance.ouch', 6);
      },
      collided(e) { if (e.vehicle !== van || !loaded) return; const j = joltOf(e.impulse, 'ambulance'); if (j > 0.8) { smoothS = 0; shock += clamp(j * 4, 4, 45) * (awake > 0 ? 2 : 1); quip(run, '마네킹', 'ambulance.crash', 3); } },
    };
  },
};

interface ShuttleP { stops: readonly Spot[]; names: readonly string[]; pass: number; soft: number; harsh: number; bellAt: number; bellS: number }
/** Stand-in shuttle driver. Passengers lean, complain and ring the bell where there is no stop. */
export const shuttle: ActivityKind = {
  spec: { stops: 'spots', names: 'texts', pass: 'number', soft: 'number', harsh: 'number', bellAt: 'number', bellS: 'number' },
  create(run) {
    const { kit, def, stage } = run, p = params<ShuttleP>(def), { body, feel, voice, s } = kit;
    const bus = provide(run, 'shuttle', def.at, def.yaw, true), tracks = p.stops.map((q, i) => trackOf(run, i ? p.stops[i - 1] : def.at, q, 'drive'));
    const beats = new MilestoneAnnouncer();
    let stop = 0, mood = 100, still = 0, bell: number | null = null, rung = false, tips = 0, smoothS = 0, perfectStops = 0;
    const next = (): void => { goal(run, p.stops[stop], p.names[stop]); stage.objective = `${p.names[stop]} 정류장까지`; };
    next();
    return {
      tick(dt): Outcome | null {
        const me = body.me(), speed = body.speed(), left = gapTo(me.position, p.stops[stop]);
        if (me.vehicle !== bus) { stage.hint = '승객들이 기다립니다. 버스로 돌아가세요'; mood -= 2 * dt; smoothS = 0; }
        else if (speed > 3) {
          smoothS += dt;
          if (smoothS >= 14) {
            beats.once('shuttle:smooth', () => {
              notify(run, '무흔들림 명품 운전!', '승객들이 고개를 끄덕입니다', 'good', 2.8);
              speak(run, '승객', '오늘 기사님 운전 진짜 부드럽다… 안암 언덕이 평지 같아!', 10);
            });
          }
        }
        stage.gauge = { label: '승객 만족도', value: clamp(mood / 100, 0, 1), goodWhenHigh: true };
        if (mood <= 0) return { ok: false, reason: 'mood' };
        // The passengers sit in the bus: a driver who walks to the stop has not brought anybody.
        still = me.vehicle === bus && speed < 0.4 ? still + dt : 0;
        if (stop === 1 && !rung && tracks[1].project(me.position.x, me.position.z).s > tracks[1].length * p.bellAt) {
          rung = true; bell = p.bellS;
          notify(run, '하차벨 긴급 호출!', `${p.bellS}초 안에 정차하면 팁 3,000원!`, 'info', 3.4);
          voice.say([['승객', line(kit, 'shuttle.bell')]], true);
        }
        if (bell !== null) {
          bell -= dt; stage.hint = `급한 승객: ${Math.max(0, bell).toFixed(0)}초 안에 세우면 팁, 지나치면 불만`;
          if (still > 0.7) {
            bell = null; tips += 3000; mood = Math.min(100, mood + 8);
            notify(run, '긴급 하차 성공!', '팁 +3,000원 · 만족도 +8%', 'good', 3);
            quip(run, '승객', 'shuttle.thanks', 1);
          } else if (bell <= 0) {
            bell = null; mood -= 14;
            notify(run, '하차벨 통과!', '만족도 -14% · 급한 승객이 한숨을 쉽니다', 'bad', 3);
            quip(run, '승객', 'shuttle.missed', 1);
          }
        } else if (me.vehicle === bus) stage.hint = left < 30 ? `정류장 4m 안에 세우세요 (${left.toFixed(0)}m)` : run.t < 8 ? '급회전과 급제동이면 승객이 쏠립니다' : null;
        lead(run, bus, p.stops[stop], p.names[stop]);
        if (left > 4 || still < 0.9) return null;
        const close = left < 1.8;
        if (close) { tips += 500; mood = Math.min(100, mood + 6); perfectStops++; }
        if (++stop < p.stops.length) {
          notify(run, `${p.names[stop - 1]} 정차 완료!`, close ? `완벽 정차! 팁 +500원 · 다음: ${p.names[stop]}` : `다음 정류장: ${p.names[stop]}`, close ? 'good' : 'info', 3);
          quip(run, '승객', close ? 'shuttle.perfect' : 'shuttle.stop', 1);
          next(); return null;
        }
        void s;
        return mood >= p.pass
          ? {
            ok: true,
            score: mood,
            bonus: tips,
            notes: [
              ...(tips ? [`승객 팁 ${tips.toLocaleString('ko-KR')}원`] : []),
              ...(perfectStops >= 2 ? [`전 정류장 완벽 정차 (${perfectStops}연속)!`] : []),
            ],
          }
          : { ok: false, reason: 'mood' };
      },
      resolve(dt) {
        if (body.me().vehicle !== bus) return;
        const lean = Math.max(0, Math.abs(feel.side) - p.soft) + Math.max(0, Math.abs(feel.ahead) - p.soft - 0.8);
        if (lean > 0.4) smoothS = 0;
        mood -= lean * p.harsh * dt;
        if (lean > 1.5) quip(run, '승객', feel.side > 0 ? 'shuttle.left' : 'shuttle.right', 5);
      },
      collided(e) { if (e.vehicle === bus && joltOf(e.impulse, 'shuttle') > 0.6) { smoothS = 0; mood -= clamp(joltOf(e.impulse, 'shuttle') * 5, 6, 30); quip(run, '승객', 'shuttle.crash', 3); } },
    };
  },
};

interface TeamP { homes: readonly Spot[]; names: readonly string[]; to: Spot; car: ArchetypeKey; urgeS: number; toilet: Spot }
/** Team project: collect four members in any order. Each one changes the drive. */
export const team: ActivityKind = {
  spec: { homes: 'spots', names: 'texts', to: 'spot', car: 'text', urgeS: 'number', toilet: 'spot' },
  create(run) {
    const { kit, def, stage } = run, p = params<TeamP>(def), { body, cast, voice } = kit;
    const car = provide(run, p.car, def.at, def.yaw, true), waiting = p.homes.map((at, i) => ({ at, i, actor: cast.add(run.owner, cast.student(i), at[0], at[1], { solid: false, tags: ['teammate'] }) }));
    const beats = new MilestoneAnnouncer();
    let slides = 100, urge: number | null = null, aboard = 0;
    return {
      tick(dt): Outcome | null {
        const me = body.me(), slow = body.speed() < 1.5 && me.vehicle === car;
        stage.objective = waiting.length ? `팀원 태우기 ${aboard}/${p.homes.length}` : '이공계 발표장으로';
        stage.markers = waiting.map((w) => ({ id: `team:${w.i}`, kind: 'objective', at: w.at, label: p.names[w.i] }));
        stage.gauge = aboard > 0 ? { label: '발표 자료', value: slides / 100, goodWhenHigh: true } : null;
        if (aboard > 0 && slides <= 45) beats.once('team:low', () => notify(run, '발표 자료 위기!', '충돌 시 슬라이드가 날아갑니다 · 안전 운전!', 'bad', 3));
        if (slides <= 0) return { ok: false, reason: 'slides' };
        if (urge !== null) {
          urge -= dt; goal(run, p.toilet, '화장실'); stage.hint = `급한 팀원: ${Math.max(0, Math.ceil(urge))}초`;
          if (slow && gapTo(me.position, p.toilet) < 12) {
            urge = null;
            notify(run, '위기 모면!', '화장실 직행 성공 · 조원 컨디션 회복!', 'good', 2.8);
            quip(run, p.names[1], 'team.relief', 1);
          } else if (urge <= 0) {
            urge = null; slides -= 35;
            notify(run, '화장실 타임오버!', '발표 자료 -35% · 차 안이 숙연해졌습니다', 'bad', 3.2);
            quip(run, p.names[1], 'team.accident', 1);
          }
          return null;
        }
        const near = waiting.length ? waiting.reduce((a, b) => (gapTo(me.position, a.at) < gapTo(me.position, b.at) ? a : b)) : null;
        const led = lead(run, car, near ? near.at : p.to, near ? p.names[near.i] : '이공계 발표장');
        if (!led) stage.hint = near && gapTo(me.position, near.at) < 20 && !slow ? '세워야 탑니다' : null;
        if (near && slow && gapTo(me.position, near.at) < 9) {
          waiting.splice(waiting.indexOf(near), 1); cast.drop(near.actor); aboard++;
          voice.say([[p.names[near.i], line(kit, `team.${near.i}`)]], true);
          // 0 finds the way, 1 needs a stop, 2 argues for more time, 3 brings slides that hate potholes.
          if (near.i === 1) { urge = p.urgeS; notify(run, '긴급 화장실 경보!', `${p.urgeS}초 안에 화장실 앞 정차 필요!`, 'bad', 3.4); }
          else if (near.i === 2) { run.extraS += 25; notify(run, `${p.names[near.i]} 합류 (${aboard}/${p.homes.length})`, '교수님 설득 성공 · 발표 시간 +25초!', 'good', 3); }
          else if (near.i === 3) { slides = Math.min(slides, 80); notify(run, `${p.names[near.i]} 합류 (${aboard}/${p.homes.length})`, '미저장 노트북 탑승 · 충격 주의!', 'info', 3); }
          else notify(run, `${p.names[near.i]} 합류 (${aboard}/${p.homes.length})`, '지름길 브리핑 시작!', 'good', 2.8);
          if (waiting.length === 0 && urge === null) {
            notify(run, '조별과제 어벤져스 집결!', '이공계 발표장으로 최종 질주!', 'good', 3.4);
          }
        }
        return !near && slow && gapTo(me.position, p.to) < 9
          ? { ok: true, score: run.t, bonus: Math.round(slides / 10) * 500, notes: [`발표 자료 ${Math.round(slides)}% 생존`, ...(slides >= 80 ? ['무손상 발표 자료!'] : [])] }
          : null;
      },
      collided(e) { if (e.vehicle !== car || aboard === 0) return; const j = joltOf(e.impulse, p.car); if (j > 1) { slides -= clamp(j * 4, 4, 30); quip(run, null, 'team.crash', 4); } },
    };
  },
};

import { params } from '../kit.ts';
import type { ActivityKind, Outcome } from '../kit.ts';
import { LEVELS } from '../warning.ts';
import { detectCoverBonus, line, MilestoneAnnouncer, notify, speak } from './common.ts';

interface P { points: number; report: number }
const CORNER_BONUS = 500, CORNER_COOLDOWN_S = 6;

/** Shaking off the academic office. Break the line of sight, duck into buildings or alleys for faster cooldown, or outrun them. */
export const chase: ActivityKind = {
  spec: { points: 'number', report: 'number' },
  create(run) {
    const { kit, def, stage } = run, p = params<P>(def), { body, feel, warning, voice } = kit;
    kit.crime('traffic', Math.max(1, p.points - warning.points));
    const beats = new MilestoneAnnouncer();
    let top = 0, reported = p.report <= 0, prevPursuit = kit.s.sim.pursuit.state;
    let chasingS = 0, cornerCooldown = 0, cornerEscapes = 0, usedCover = false;
    return {
      tick(dt): Outcome | null {
        const level = warning.level, pursuit = kit.s.sim.pursuit.state, pursuers = kit.s.sim.pursuit.pursuers;
        top = Math.max(top, level);
        cornerCooldown = Math.max(0, cornerCooldown - dt);
        // The offence is counted at the end of the tick in which it was reported.
        if (level === 0) {
          if (top <= 0) return null;
          return {
            ok: true,
            score: run.t,
            bonus: cornerEscapes * CORNER_BONUS,
            notes: [
              ...(cornerEscapes ? [`아슬아슬 코너 이탈 ${cornerEscapes}회 ${(cornerEscapes * CORNER_BONUS).toLocaleString('ko-KR')}원`] : []),
              ...(usedCover ? ['실내·골목 은신 보너스 활용'] : []),
            ],
          };
        }

        const rule = LEVELS[level - 1], away = kit.awayFromSighting(), me = body.me();
        const cover = detectCoverBonus(kit.s.world, me.position);
        const hiding = pursuit !== 'chasing' && pursuit !== 'suspicious' && !kit.quiet() && (pursuit === 'searching' || away >= rule.searchRadius);
        const sheltered = cover.active && (cover.kind === 'indoor' || body.speed() < 3.2);

        // Apply extra escape speed when hiding indoors or ducked into narrow alleys (Chamsari / Beophu).
        // Cap just below 100% so game.ts's own warning.tick performs the clean level->0 transition and event emission.
        if (sheltered && hiding) {
          usedCover = true;
          const remainingS = warning.hideS() * Math.max(0, 0.98 - warning.escape);
          const extraDt = Math.min(dt * (cover.rateMultiplier - 1), remainingS);
          if (extraDt > 0) warning.tick(extraDt, { pursuit: 'none', simEscape: 0, distance: Math.max(away, rule.searchRadius), frozen: false });
          beats.once(`cover:${cover.kind}`, () => {
            notify(run, `${cover.label} 보너스!`, `은신 해제 속도 ${Math.round(cover.rateMultiplier * 100)}% 적용`, 'good', 3);
            speak(run, null, cover.kind === 'indoor' ? '건물 안으로 숨었습니다! 조교들이 밖에서 두리번거립니다.' : '좁은 골목으로 파고들었습니다! 시야가 빠르게 식습니다.', 7);
          });
        }

        // Chase stage radio chatter: spotted -> surround -> search -> almost clear.
        if (pursuit === 'chasing') {
          chasingS += dt;
          beats.once('phase:spotted', () => {
            speak(run, '조교 무전', '목표 학생 포착! 과잠 확인됐습니다, 추격 개시!', 6);
          });
          if (chasingS > 5.5 || pursuers >= 2) {
            beats.once('phase:surround', () => {
              speak(run, '교학팀 무전', '앞 골목 차단해! 참살이·법후 쪽으로 빠지면 포위합니다!', 7);
              notify(run, '포위 시도 감지!', '실내 건물이나 좁은 골목으로 시야를 끊으세요', 'bad', 3);
            });
          }
        } else {
          if (prevPursuit === 'chasing') {
            speak(run, '조교 무전', '어, 방금 코너 돌았는데 사라졌어요! 주변 수색 전환!', 6);
            if (body.speed() > 4 && cornerCooldown === 0) {
              cornerEscapes++;
              cornerCooldown = CORNER_COOLDOWN_S;
              body.boost(1.2, 8.9);
              notify(run, '코너 이탈 성공!', `시야 차단 · 보너스 ${CORNER_BONUS}원`, 'good', 2.6);
            }
          }
          chasingS = 0;
        }
        prevPursuit = pursuit;

        if (warning.escape >= 0.68 && hiding) {
          beats.once('phase:almost', () => {
            speak(run, '조교 무전', '…놓친 것 같은데요? 일단 학사팀 복귀 준비하겠습니다…', 8);
            notify(run, '따돌림 직전!', '조금만 더 숨어 있으면 완전 해제됩니다', 'good', 2.8);
          });
        }

        stage.objective = `${rule.name}: 조교 따돌리기`;
        stage.gauge = {
          label: pursuit === 'chasing' ? '쫓기는 중' : sheltered && hiding ? `따돌리는 중 · ${cover.label}` : '따돌리는 중',
          value: warning.escape,
          goodWhenHigh: true,
        };
        stage.hint = pursuit === 'chasing'
          ? '모퉁이·실내·좁은 골목으로 시야를 끊으세요'
          : away < rule.searchRadius && pursuit !== 'searching'
            ? `들킨 곳에서 ${Math.ceil(rule.searchRadius - away)}m 더 멀어지세요`
            : sheltered
              ? `${cover.label} 가속 중 · ${Math.max(1, Math.ceil((warning.hideS() * (1 - warning.escape)) / cover.rateMultiplier))}초만 더!`
              : `${Math.max(1, Math.ceil(warning.hideS() * (1 - warning.escape)))}초만 더 숨으세요`;
        if (!reported && warning.escape > p.report) { reported = true; kit.sighted(); voice.say([['조교', line(kit, 'chase.report')]], true); }
        return null;
      },
      resolve() {
        if (cornerCooldown > 0 || feel.misses.length === 0 || kit.s.sim.pursuit.state !== 'chasing') return;
        cornerEscapes++;
        cornerCooldown = CORNER_COOLDOWN_S;
        body.boost(1.1, 8.9);
        notify(run, '아슬아슬 회피 이탈!', `추격망 돌파 · 보너스 ${CORNER_BONUS}원`, 'good', 2.5);
        speak(run, null, '종이 한 장 차이로 따돌렸습니다!', 5);
      },
    };
  },
};

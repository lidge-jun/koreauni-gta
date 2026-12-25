import type { ArchetypeKey } from '../../contracts/archetypes.ts';
import type { Spot } from '../content.ts';
import { joltOf } from '../combat.ts';
import { clamp, gapTo, params } from '../kit.ts';
import type { ActivityKind, Outcome } from '../kit.ts';
import { ComboTracker, goal, lead, line, MilestoneAnnouncer, notify, Pickups, provide, quip, speak, summarizeNearMisses } from './common.ts';

interface P { to: Spot; label: string; food: string; vehicle: ArchetypeKey; vehicleAt: Spot; cool: number; spill: number; serve: number; ovens: readonly Spot[]; twistLeft: number; twistTo: Spot; twistLabel: string; twistS: number }
const ARRIVE = 8, HAND_OVER = 2, WARM = 14, TIP_MAX = 6000, MISS_TIP = 200, TWIST_EXTRA_S = 5, TWIST_WARM = 6, TWIST_BONUS = 500;

export type TempBand = 'steaming' | 'warm' | 'lukewarm' | 'critical';
/** Classifies delivery temperature into gameplay feedback bands. */
export function temperatureBand(heat: number): { band: TempBand; label: string } {
  if (heat >= 90) return { band: 'steaming', label: '모락모락' };
  if (heat >= 50) return { band: 'warm', label: '따끈' };
  if (heat >= 25) return { band: 'lukewarm', label: '미지근' };
  return { band: 'critical', label: '비상!' };
}

/**
 * Food that gets cold. Speed saves degrees and crashes spill them; roast-bean carts off the best line give some back.
 * Close to the door the customer calls with a new address.
 */
export const delivery: ActivityKind = {
  spec: { to: 'spot', label: 'text', food: 'text', vehicle: 'text', vehicleAt: 'spot', cool: 'number', spill: 'number', serve: 'number', ovens: 'spots', twistLeft: 'number', twistTo: 'spot', twistLabel: 'text', twistS: 'number' },
  create(run) {
    const { kit, def, stage } = run, p = params<P>(def), { body, feel, s, voice } = kit;
    const vehicle = provide(run, p.vehicle, p.vehicleAt, def.yaw, false), carts = new Pickups(run, 3.2);
    for (const o of p.ovens) carts.add('oven', o, '붕어빵 수레');
    const keep = kit.has('flag.cap-cooler') ? 0.6 : 1, stars = kit.has('flag.cap-fivestar') ? 1.5 : 1;
    const combo = new ComboTracker(6.5, [2, 4, 6], 4);
    const beats = new MilestoneAnnouncer();
    let heat = 100, to = p.to, label = p.label, twisted = p.twistLeft <= 0, tips = 0, twistBonus = 0;
    const lose = (n: number): void => { heat = Math.max(0, heat - n); combo.reset(); };
    stage.objective = `${p.food}: ${label}까지`;
    goal(run, to, label);
    return {
      tick(dt): Outcome | null {
        const me = body.me(), left = gapTo(me.position, to);
        heat -= p.cool * keep * (1 + 0.5 * s.environment.rain) * dt;
        combo.tick(dt);
        const temp = temperatureBand(heat);
        stage.gauge = { label: `온도 ${Math.max(0, Math.round(heat))}℃ · ${temp.label}`, value: clamp(heat / 100, 0, 1), goodWhenHigh: true };
        stage.markers = carts.markers();
        stage.hint = combo.count >= 2
          ? `니어미스 ${combo.count}연속! (팁 x${Math.min(4, combo.count)}) · 부딪히지 마세요`
          : temp.band === 'critical'
            ? '온도 비상! 붕어빵 수레에 들르거나 최단 경로로 직행하세요!'
            : run.t < 20 ? '차 옆을 스치면 팁, 부딪히면 국물이 줄어듭니다' : null;
        lead(run, vehicle, to, label);
        if (carts.take()) {
          heat = Math.min(100, heat + WARM);
          notify(run, '붕어빵 수레 보온!', `온도 +${WARM}℃ 회복 (${Math.round(heat)}℃)`, 'good', 2.8);
          quip(run, '붕어빵 아주머니', 'delivery.oven', 3);
        }
        // Dynamic temperature-band voice/toast cues.
        if (run.t > 4 && heat >= 90 && body.speed() > 5) {
          beats.once('temp:steaming', () => {
            notify(run, '김이 모락모락 (90℃↑)', '완벽한 보온 페이스! 이대로 가면 특급 팁!', 'good', 3);
            speak(run, null, '배달통에서 김이 모락모락 올라옵니다. 골드 페이스입니다!', 10);
          });
        }
        if (heat < 50) {
          beats.once('temp:lukewarm', () => {
            quip(run, '손님', 'delivery.half', 30);
            notify(run, '온도 주의 (50℃↓)', '국물이 미지근합니다! 붕어빵 수레로 데우세요', 'info', 3.4);
          });
        }
        if (heat < 25) {
          beats.once('temp:critical', () => {
            voice.say([['손님', '저기요!! 국물이 얼음물 되기 직전이에요! 제발 밟아 주세요!!']], true);
            notify(run, '온도 비상! (25℃↓)', '조금만 더 식으면 냉면 판정입니다!', 'bad', 3.8);
            s.events.emit('crowd.startled', { at: { ...me.position }, radius: 10 });
          });
        }
        if (!twisted && left < p.twistLeft) {
          twisted = true; to = p.twistTo; label = p.twistLabel;
          const gainedS = p.twistS + TWIST_EXTRA_S;
          run.extraS += gainedS;
          heat = Math.min(100, heat + TWIST_WARM);
          twistBonus = TWIST_BONUS;
          stage.objective = `${p.food}: ${label}까지`; goal(run, to, label);
          voice.say([
            ['손님', line(kit, 'delivery.twist')],
            ['사장님', `야, 내가 핫팩 하나 더 터뜨려 놨어! 보온 +${TWIST_WARM}℃에 시간 ${gainedS}초 추가! 끝까지 달려!`],
          ], true);
          notify(run, '긴급 주소 변경!', `${label}로 변경 · 보온 +${TWIST_WARM}℃ · 시간 +${gainedS}초`, 'info', 4);
          return null;
        }
        if (heat <= 0) return { ok: false, reason: 'cold' };
        if (left > ARRIVE || body.speed() > HAND_OVER) { if (left < ARRIVE + 6 && body.speed() > 6) stage.hint = '세워야 받습니다'; return null; }
        if (heat < p.serve) return { ok: false, reason: 'cold' };
        const tip = Math.round((TIP_MAX * stars * heat) / 10000) * 100;
        return {
          ok: true,
          score: heat,
          bonus: tip + tips + twistBonus,
          notes: [
            `온도 팁 ${tip.toLocaleString('ko-KR')}원`,
            ...(tips ? [`아슬아슬 팁 ${tips.toLocaleString('ko-KR')}원`] : []),
            ...(combo.best >= 2 ? [`최고 니어미스 ${combo.best}연속`] : []),
            ...(twistBonus ? [`긴급 주소 변경 보너스 ${twistBonus.toLocaleString('ko-KR')}원`] : []),
          ],
        };
      },
      resolve() {
        if (body.me().vehicle === null) return;
        const near = summarizeNearMisses(feel.misses, 0.7);
        for (let i = 0; i < near.total; i++) {
          const hit = combo.hit();
          const tightExtra = i < near.tight ? 100 : 0;
          const gain = MISS_TIP * hit.multiplier + tightExtra;
          tips += gain;
          if (hit.isMilestone) {
            notify(run, `스쿠터 니어미스 ${hit.count}연속!`, `팁 +${gain.toLocaleString('ko-KR')}원 (x${hit.multiplier})`, 'good', 2.6);
            if (hit.count === 4) speak(run, null, '안암 골목의 전설! 4연속 니어미스로 팁이 폭발합니다!', 5);
            else if (hit.count >= 6) speak(run, null, '스쿠터가 아니라 전투기입니다! 팁 배수 최고치 달성!', 5);
            else quip(run, null, 'delivery.combo', 5);
          } else {
            quip(run, null, hit.count > 2 ? 'delivery.combo' : 'delivery.miss', 5);
          }
        }
      },
      collided(e) {
        if (e.vehicle !== body.me().vehicle) return;
        const jolt = joltOf(e.impulse, s.entities.get(e.vehicle)!.archetype);
        if (jolt < 1) return;
        const lost = clamp(p.spill * (jolt / 4), p.spill * 0.4, p.spill * 2);
        lose(lost);
        notify(run, '충돌! 국물 유출', `온도 -${Math.round(lost)}℃ · 콤보 초기화`, 'bad', 2.2);
        quip(run, null, 'delivery.spill', 3);
      },
      dispose() { carts.clear(); },
    };
  },
};

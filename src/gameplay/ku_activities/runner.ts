import type { EntityId } from '../../contracts/entity.ts';
import type { GameEvents } from '../../contracts/events.ts';
import type { HudState } from '../../contracts/hud.ts';
import type { Action } from '../../contracts/input.ts';
import { yawOf } from '../../contracts/math.ts';
import { cue } from '../../audio/cues.ts';
import type { Actor } from '../cast.ts';
import { joltOf } from '../combat.ts';
import type { Spot } from '../content.ts';
import { clamp, gapTo, pick } from '../kit.ts';
import type { Interactable, Kit, Marker } from '../kit.ts';
import type {
  BungeoppangParams,
  CheerParams,
  CramParams,
  KuActivityDef,
  RhythmKey,
  ScooterParams,
  ShuttleParams,
} from './catalog.ts';
import type { KuSynth } from './synth.ts';

export type XZ = { x: number; z: number };

export interface KuOverlayState {
  readonly kind: KuActivityDef['kind'];
  readonly title: string;
  readonly badge: string;
  readonly detail: string;
  readonly meterLabel: string;
  readonly meterValue: number;
  readonly goldWindow?: readonly [number, number];
  readonly secondaryLabel?: string;
  readonly secondaryValue?: number;
  readonly flash?: string | null;
}

export interface KuStage {
  objective: string | null;
  hint: string | null;
  timer: HudState['timer'];
  gauge: HudState['gauge'];
  target: { at: XZ; label: string; mode?: 'walk' | 'drive' } | null;
  markers: Marker[];
  actions: Interactable[];
  overlay: KuOverlayState | null;
}

export const emptyKuStage = (): KuStage => ({
  objective: null,
  hint: null,
  timer: null,
  gauge: null,
  target: null,
  markers: [],
  actions: [],
  overlay: null,
});

export type KuOutcome =
  | { ok: true; score: number; bonusMoney: number; notes: string[] }
  | { ok: false; reason: string };

/** Inspectable snapshot of the running activity, used by UI and deterministic tests. */
export interface KuRunSnapshot {
  readonly id: string;
  readonly kind: KuActivityDef['kind'];
  readonly t: number;
  readonly score: number;
  readonly meta: Readonly<Record<string, number | string | boolean>>;
}

export interface KuRun {
  readonly def: KuActivityDef;
  readonly owner: string;
  readonly stage: KuStage;
  readonly vehicles: EntityId[];
  t: number;
  outcome: KuOutcome | null;
  tick(dt: number): KuOutcome | null;
  collided?(e: Readonly<GameEvents['vehicle.collided']>): void;
  snapshot(): KuRunSnapshot;
  dispose(): void;
}

const KEY_ACTION: Readonly<Record<RhythmKey, Action>> = {
  W: 'moveForward',
  A: 'moveLeft',
  S: 'moveBack',
  D: 'moveRight',
  SPACE: 'jump',
};

const ALL_KEYS: readonly RhythmKey[] = ['W', 'A', 'S', 'D', 'SPACE'];

export function comboMultiplier(combo: number): number {
  if (combo >= 10) return 3;
  if (combo >= 6) return 2;
  if (combo >= 3) return 1.5;
  return 1;
}

function safePlaceActor(kit: Kit, owner: string, who: Parameters<Kit['cast']['add']>[1], x: number, z: number, yaw: number): Actor | null {
  const g = kit.s.world.ground(x, z);
  if (!g || kit.s.world.buildingAt(x, z)) return null;
  try {
    return kit.cast.add(owner, who, x, z, { yaw, solid: false, courage: 0, tags: ['ku_act'] });
  } catch {
    return null;
  }
}

function makeAction(owner: string, id: string, at: Spot, radius: number, text: () => string | null, act: () => void): Interactable {
  return { id: `${owner}:${id}`, at, radius, text, act };
}

// ---------------------------------------------------------------------------
// 1) 민족고대 응원전 리듬 배틀 (중앙광장 / 정문 앞)
// ---------------------------------------------------------------------------
function createCheerRun(kit: Kit, def: Extract<KuActivityDef, { kind: 'cheer' }>, synth: KuSynth): KuRun {
  const owner = `ku_act:${def.id}`;
  const p: CheerParams = def.params;
  const stage = emptyKuStage();
  const crowd: Actor[] = [];
  const vehicles: EntityId[] = [];

  // Build flat note chart across 뱃노래 & 민족의 아리아
  interface BeatNote {
    readonly key: RhythmKey;
    readonly section: string;
    readonly bpm: number;
    readonly timeS: number;
  }
  const notes: BeatNote[] = [];
  let cursorTime = 0.9;
  for (const sec of p.sections) {
    const stepS = 60 / sec.bpm;
    for (const key of sec.pattern) {
      notes.push({ key, section: sec.name, bpm: sec.bpm, timeS: cursorTime });
      cursorTime += stepS;
    }
  }
  const totalS = cursorTime + 0.6;

  // Spawn cheering crowd facing the player in curved rows
  const me = kit.body.me();
  const yaw = def.yaw;
  for (let i = 0; i < p.crowdCount; i++) {
    const row = Math.floor(i / 6);
    const col = (i % 6) - 2.5;
    const angle = yaw + col * 0.24;
    const dist = 4.6 + row * 1.9;
    const x = me.position.x - Math.sin(angle) * dist;
    const z = me.position.z - Math.cos(angle) * dist;
    const a = safePlaceActor(kit, owner, kit.cast.student(i), x, z, yawOf(me.position.x - x, me.position.z - z));
    if (a) crowd.push(a);
  }

  kit.body.freeze();

  let t = 0;
  let noteIdx = 0;
  let drumIdx = 0;
  let hits = 0;
  let perfects = 0;
  let goods = 0;
  let misses = 0;
  let combo = 0;
  let maxCombo = 0;
  let score = 0;
  let crowdEnergy = 0.35;
  let wave = 0;
  let flash: string | null = null;
  let flashS = 0;
  let outcome: KuOutcome | null = null;

  const cheerRun: KuRun = {
    def,
    owner,
    stage,
    vehicles,
    get t() { return t; },
    set t(v) { t = v; },
    get outcome() { return outcome; },
    set outcome(v) { outcome = v; },
    tick(dt) {
      if (outcome) return outcome;
      t += dt;
      flashS = Math.max(0, flashS - dt);
      if (flashS === 0) flash = null;
      wave = Math.max(0, wave - dt * 2.2);

      // Play beat click / bass drum when crossing each beat time
      while (drumIdx < notes.length && t >= notes[drumIdx].timeS) {
        const beat = notes[drumIdx];
        const heavy = beat.key === 'SPACE' || drumIdx % 2 === 0;
        synth.drum(heavy, heavy ? 0.42 : 0.28);
        synth.beatClick(beat.key === 'SPACE', 0.22);
        drumIdx++;
      }

      // Check timed key press
      const cur = notes[noteIdx];
      if (cur) {
        let pressedKey: RhythmKey | null = null;
        for (const k of ALL_KEYS) {
          if (kit.s.input.pressed(KEY_ACTION[k])) {
            pressedKey = k;
            break;
          }
        }
        if (pressedKey !== null) {
          const off = Math.abs(t - cur.timeS);
          if (pressedKey === cur.key && off <= p.perfectS) {
            combo++;
            maxCombo = Math.max(maxCombo, combo);
            const mult = comboMultiplier(combo);
            score += Math.round(150 * mult);
            hits++;
            perfects++;
            crowdEnergy = clamp(crowdEnergy + 0.12, 0, 1);
            wave = 1;
            flash = `PERFECT! x${mult}`;
            flashS = 0.55;
            synth.hit(combo, true);
            cue('snap', combo);
            if (combo >= 3 || cur.key === 'SPACE') {
              synth.crowdCheer(crowdEnergy);
              kit.voice.quip('군중', pick(p.cheers, kit.rng), 2.5);
            }
            noteIdx++;
          } else if (pressedKey === cur.key && off <= p.goodS) {
            combo++;
            maxCombo = Math.max(maxCombo, combo);
            const mult = comboMultiplier(combo);
            score += Math.round(100 * mult);
            hits++;
            goods++;
            crowdEnergy = clamp(crowdEnergy + 0.07, 0, 1);
            wave = 0.7;
            flash = `GOOD x${mult}`;
            flashS = 0.45;
            synth.hit(combo, false);
            cue('select');
            noteIdx++;
          } else if (off <= p.goodS * 1.4) {
            combo = 0;
            misses++;
            crowdEnergy = clamp(crowdEnergy - 0.1, 0, 1);
            flash = 'MISS';
            flashS = 0.45;
            synth.miss();
            cue('miss');
            noteIdx++;
          }
        }

        // Auto-miss if beat window elapsed
        const after = notes[noteIdx];
        if (after && t > after.timeS + p.goodS) {
          combo = 0;
          misses++;
          crowdEnergy = clamp(crowdEnergy - 0.08, 0, 1);
          flash = 'MISS';
          flashS = 0.4;
          synth.miss();
          noteIdx++;
        }
      }

      // Crowd jumping wave response
      crowd.forEach((a, i) => {
        const row = Math.floor(i / 6);
        const front = (1 - wave) * 2.2;
        const dist = Math.abs(front - row * 0.6);
        a.lift = wave > 0 && dist < 0.7 ? 0.55 * crowdEnergy * (1 - dist / 0.7) : 0;
      });

      const next = notes[noteIdx];
      const mult = comboMultiplier(combo);
      const preview = notes.slice(noteIdx, noteIdx + 5).map((n, i) => (i === 0 ? `[${n.key}]` : n.key)).join('  ');
      const secName = next?.section ?? p.sections.at(-1)!.name;
      const distToBeat = next ? Math.abs(next.timeS - t) : 1;
      const beatReady = next !== undefined && distToBeat <= p.goodS;

      stage.objective = `${secName} · 박자 맞추기 (${hits}/${p.needHits})`;
      stage.hint = `${beatReady ? '● 지금!' : '○ 대기'}  ${preview}  | 콤보 ${combo} (x${mult})`;
      stage.gauge = { label: `군중 함성 · ${score}점`, value: crowdEnergy, goodWhenHigh: true };
      stage.timer = { label: secName, remainingS: Math.max(0, totalS - t), warnBelowS: 5 };
      stage.target = null;
      stage.markers = [];
      stage.actions = [];
      stage.overlay = {
        kind: 'cheer',
        title: `${def.title} — ${secName}`,
        badge: `${combo} COMBO · x${mult}`,
        detail: preview || '피날레!',
        meterLabel: '군중 환호',
        meterValue: crowdEnergy,
        flash,
      };

      if (noteIdx >= notes.length) {
        if (hits >= p.needHits) {
          const bonusMoney = Math.round((maxCombo * 250 + perfects * 150) / 100) * 100;
          outcome = {
            ok: true,
            score,
            bonusMoney,
            notes: [`최대 ${maxCombo}콤보`, `PERFECT ${perfects}회 · GOOD ${goods}회`],
          };
        } else {
          outcome = { ok: false, reason: 'offbeat' };
        }
        return outcome;
      }
      return null;
    },
    snapshot() {
      const next = notes[noteIdx];
      return {
        id: def.id,
        kind: def.kind,
        t,
        score,
        meta: {
          noteIdx,
          totalNotes: notes.length,
          nextKey: next?.key ?? '',
          nextTimeS: next?.timeS ?? -1,
          hits,
          perfects,
          goods,
          misses,
          combo,
          maxCombo,
          multiplier: comboMultiplier(combo),
          crowdCount: crowd.length,
          crowdEnergy: Number(crowdEnergy.toFixed(3)),
        },
      };
    },
    dispose() {
      kit.body.unfreeze();
      kit.cast.clear(owner);
    },
  };
  return cheerRun;
}

// ---------------------------------------------------------------------------
// 2) 참살이길 심야 붕어빵·호떡 장사 (참살이길 포장마차 앞)
// ---------------------------------------------------------------------------
function createBungeoppangRun(kit: Kit, def: Extract<KuActivityDef, { kind: 'bungeoppang' }>, synth: KuSynth): KuRun {
  const owner = `ku_act:${def.id}`;
  const p: BungeoppangParams = def.params;
  const stage = emptyKuStage();
  const vehicles: EntityId[] = [];

  const me = kit.body.me();
  // Spawn customer queue in front of the stall
  for (let i = 0; i < Math.min(3, p.orders.length); i++) {
    const cx = def.at[0] - 1.4 - i * 1.1;
    const cz = def.at[1] - 1.1 + i * 0.9;
    safePlaceActor(kit, owner, kit.cast.student(i + 2), cx, cz, yawOf(def.at[0] - cx, def.at[1] - cz));
  }

  kit.body.freeze();

  let t = 0;
  let orderIdx = 0;
  let step: 'flip' | 'serve' = 'flip';
  let heat = 0.05;
  let burns = 0;
  let combo = 0;
  let score = 0;
  let salesMoney = 0;
  let tipsMoney = 0;
  let flash: string | null = null;
  let flashS = 0;
  let outcome: KuOutcome | null = null;

  const onInteract = (): void => {
    if (outcome || orderIdx >= p.orders.length) return;
    const order = p.orders[orderIdx];
    const mid = (order.goldMin + order.goldMax) * 0.5;
    const perfectHalf = (order.goldMax - order.goldMin) * 0.28;

    if (heat >= order.goldMin && heat <= order.goldMax) {
      const perfect = Math.abs(heat - mid) <= perfectHalf;
      combo++;
      score += (perfect ? 260 : 180) + combo * 25;
      tipsMoney += perfect ? 500 : 200;
      if (step === 'flip') {
        step = 'serve';
        heat = 0.08;
        flash = perfect ? '완벽 뒤집기! +500원' : '노릇하게 뒤집기!';
        flashS = 0.7;
        synth.sizzle(false);
        cue('select');
      } else {
        salesMoney += order.pay;
        flash = perfect ? `${order.menu} 완벽 서빙!` : `${order.menu} 서빙 완료!`;
        flashS = 0.85;
        synth.sizzle(true);
        cue('stamp');
        kit.voice.quip(order.customer, perfect ? `와, 겉바속촉 ${order.menu}! 최고예요!` : `${order.menu} 잘 먹을게요!`, 3);
        orderIdx++;
        step = 'flip';
        heat = 0.05;
      }
    } else if (heat < order.goldMin) {
      combo = 0;
      score = Math.max(0, score - 20);
      flash = '아직 덜 익었어요!';
      flashS = 0.6;
      cue('miss');
    } else {
      burns++;
      combo = 0;
      heat = 0.04;
      step = 'flip';
      flash = `타버렸다! (${burns}/${p.maxBurns})`;
      flashS = 0.75;
      synth.miss();
      cue('miss');
      kit.voice.quip('포장마차 사장님', '앗, 반죽 새로 부어서 다시 굽자!', 3);
    }
  };

  return {
    def,
    owner,
    stage,
    vehicles,
    get t() { return t; },
    set t(v) { t = v; },
    get outcome() { return outcome; },
    set outcome(v) { outcome = v; },
    tick(dt) {
      if (outcome) return outcome;
      t += dt;
      flashS = Math.max(0, flashS - dt);
      if (flashS === 0) flash = null;

      if (orderIdx >= p.orders.length) {
        const bonusMoney = Math.round((salesMoney + tipsMoney) / 100) * 100;
        outcome = {
          ok: true,
          score,
          bonusMoney,
          notes: [`판매 수익 ${salesMoney.toLocaleString('ko-KR')}원`, `황금 굽기 팁 ${tipsMoney.toLocaleString('ko-KR')}원`],
        };
        return outcome;
      }

      const order = p.orders[orderIdx];
      heat += order.cookRate * dt;
      if (heat >= 1) {
        burns++;
        combo = 0;
        heat = 0.04;
        step = 'flip';
        flash = `새까맣게 탔다! (${burns}/${p.maxBurns})`;
        flashS = 0.8;
        synth.miss();
        cue('miss');
      }

      if (burns >= p.maxBurns) {
        outcome = { ok: false, reason: 'burned' };
        return outcome;
      }
      if (t >= p.limitS) {
        outcome = { ok: false, reason: 'time' };
        return outcome;
      }

      const inGold = heat >= order.goldMin && heat <= order.goldMax;
      const verb = step === 'flip' ? '뒤집기' : '서빙';
      const promptText = inGold
        ? `지금! ${order.menu} ${verb}`
        : heat < order.goldMin
          ? `${order.menu} 굽는 중… (${verb})`
          : `${order.menu} 타는 중! 빨리 꺼내기`;

      stage.objective = `주문 ${orderIdx + 1}/${p.orders.length} · ${order.customer}: ${order.menu} (${verb})`;
      stage.hint = inGold
        ? `★ 황금 구간! 지금 E 키로 ${verb}!`
        : `황금 구간 ${Math.round(order.goldMin * 100)}~${Math.round(order.goldMax * 100)}%에서 E · 탄 횟수 ${burns}/${p.maxBurns}`;
      stage.gauge = {
        label: inGold ? `지금! ${verb} (${Math.round(heat * 100)}%)` : `굽기 ${Math.round(heat * 100)}%`,
        value: clamp(heat, 0, 1),
        goodWhenHigh: true,
      };
      stage.timer = { label: '심야 영업', remainingS: Math.max(0, p.limitS - t), warnBelowS: 15 };
      stage.target = null;
      stage.markers = [];
      stage.actions = [makeAction(owner, 'grill', [me.position.x, me.position.z], 4, () => promptText, onInteract)];
      stage.overlay = {
        kind: 'bungeoppang',
        title: `${order.customer} — ${order.menu}`,
        badge: `${orderIdx + 1}/${p.orders.length} · +${(salesMoney + tipsMoney).toLocaleString('ko-KR')}원`,
        detail: inGold ? `지금 E 키로 ${verb}!` : `${verb} 타이밍 대기`,
        meterLabel: '굽기 게이지',
        meterValue: clamp(heat, 0, 1),
        goldWindow: [order.goldMin, order.goldMax],
        flash,
      };
      return null;
    },
    snapshot() {
      const order = p.orders[orderIdx];
      return {
        id: def.id,
        kind: def.kind,
        t,
        score,
        meta: {
          orderIdx,
          totalOrders: p.orders.length,
          step,
          heat: Number(heat.toFixed(3)),
          inGold: order ? heat >= order.goldMin && heat <= order.goldMax : false,
          goldMin: order?.goldMin ?? 0,
          goldMax: order?.goldMax ?? 0,
          burns,
          salesMoney,
          tipsMoney,
        },
      };
    },
    dispose() {
      kit.body.unfreeze();
      kit.cast.clear(owner);
    },
  };
}

// ---------------------------------------------------------------------------
// 3) 중앙도서관·하나스퀘어 밤샘 벼락치기 (실내 열람실/라운지)
// ---------------------------------------------------------------------------
function createCramRun(kit: Kit, def: Extract<KuActivityDef, { kind: 'cram' }>, synth: KuSynth): KuRun {
  const owner = `ku_act:${def.id}`;
  const p: CramParams = def.params;
  const stage = emptyKuStage();
  const vehicles: EntityId[] = [];
  const me = kit.body.me();

  kit.body.freeze();

  let t = 0;
  let study = 0;
  let drowsy = 0.1;
  let coffees = p.baseCoffees + (kit.body.cruise > 0 ? 1 : 0);
  let coffeesUsed = 0;
  let coffeeBoostS = 0;
  let streak = 0;
  let score = 0;
  let promptKey: RhythmKey = pick(ALL_KEYS, kit.rng);
  let flash: string | null = null;
  let flashS = 0;
  let outcome: KuOutcome | null = null;

  const drinkCoffee = (): void => {
    if (outcome || coffees <= 0) return;
    coffees--;
    coffeesUsed++;
    drowsy = Math.max(0, drowsy - p.coffeeWake);
    coffeeBoostS = p.coffeeBoostS;
    flash = '아아 한 모금! 졸음 격퇴 + 집중 1.5배!';
    flashS = 1.0;
    cue('coffee');
    synth.bell(740);
    kit.voice.quip('나', '카페인 충전 완료! 전공 책이 술술 읽힌다!', 3);
  };

  return {
    def,
    owner,
    stage,
    vehicles,
    get t() { return t; },
    set t(v) { t = v; },
    get outcome() { return outcome; },
    set outcome(v) { outcome = v; },
    tick(dt) {
      if (outcome) return outcome;
      t += dt;
      flashS = Math.max(0, flashS - dt);
      if (flashS === 0) flash = null;
      coffeeBoostS = Math.max(0, coffeeBoostS - dt);

      const rate = p.drowsyRate + p.drowsyRamp * clamp(t / p.limitS, 0, 1);
      drowsy = clamp(drowsy + rate * (coffeeBoostS > 0 ? 0.35 : 1) * dt, 0, 1);

      // Focus key input
      let pressed: RhythmKey | null = null;
      for (const k of ALL_KEYS) {
        if (kit.s.input.pressed(KEY_ACTION[k])) {
          pressed = k;
          break;
        }
      }
      if (pressed !== null) {
        if (pressed === promptKey) {
          streak++;
          const gain = p.gainPerHit * (coffeeBoostS > 0 ? p.coffeeMult : 1);
          study = Math.min(100, study + gain);
          drowsy = Math.max(0, drowsy - p.wakePerHit);
          score += Math.round(80 + streak * 15 + (coffeeBoostS > 0 ? 35 : 0));
          flash = coffeeBoostS > 0 ? `초집중! +${gain.toFixed(0)}%` : `집중! ${streak}연속`;
          flashS = 0.45;
          cue('page');
          synth.hit(streak, coffeeBoostS > 0);
          promptKey = pick(ALL_KEYS, kit.rng);
        } else {
          streak = 0;
          drowsy = clamp(drowsy + p.wrongPenalty, 0, 1);
          flash = '딴생각! 졸음이 몰려온다…';
          flashS = 0.55;
          synth.miss();
          cue('miss');
        }
      }

      if (drowsy >= 1) {
        outcome = { ok: false, reason: 'asleep' };
        return outcome;
      }
      if (t >= p.limitS) {
        outcome = { ok: false, reason: 'time' };
        return outcome;
      }
      if (study >= 100) {
        const finalScore = Math.round(score + (1 - drowsy) * 400 + coffees * 120);
        const bonusMoney = Math.round(((1 - drowsy) * 2000 + coffees * 500) / 100) * 100;
        outcome = {
          ok: true,
          score: finalScore,
          bonusMoney,
          notes: [`전 범위 100% 완료`, `커피 ${coffeesUsed}잔 사용 · 각성도 ${Math.round((1 - drowsy) * 100)}%`],
        };
        return outcome;
      }

      stage.objective = `밤샘 벼락치기 진도 ${Math.round(study)}% · 집중 키 [${promptKey}]`;
      stage.hint = coffees > 0
        ? `[${promptKey}] 입력으로 진도 올리기 · E 커피 마시기 (${coffees}잔)`
        : `[${promptKey}] 입력으로 진도 올리기 · 커피 소진!`;
      stage.gauge = {
        label: `졸음 ${Math.round(drowsy * 100)}%${coffeeBoostS > 0 ? ' · 카페인 부스트' : ''}`,
        value: drowsy,
        goodWhenHigh: false,
      };
      stage.timer = { label: '시험까지', remainingS: Math.max(0, p.limitS - t), warnBelowS: 15 };
      stage.target = null;
      stage.markers = [];
      stage.actions = coffees > 0
        ? [makeAction(owner, 'coffee', [me.position.x, me.position.z], 4, () => `커피 마시기 (남은 ${coffees}잔)`, drinkCoffee)]
        : [];
      stage.overlay = {
        kind: 'cram',
        title: def.title,
        badge: `진도 ${Math.round(study)}% · 커피 ${coffees}잔`,
        detail: `집중 키: [ ${promptKey} ]`,
        meterLabel: '졸음 게이지',
        meterValue: drowsy,
        secondaryLabel: '벼락치기 진도',
        secondaryValue: study / 100,
        flash,
      };
      return null;
    },
    snapshot() {
      return {
        id: def.id,
        kind: def.kind,
        t,
        score,
        meta: {
          study: Number(study.toFixed(1)),
          drowsy: Number(drowsy.toFixed(3)),
          promptKey,
          coffees,
          coffeesUsed,
          coffeeBoostS: Number(coffeeBoostS.toFixed(2)),
          streak,
        },
      };
    },
    dispose() {
      kit.body.unfreeze();
      kit.cast.clear(owner);
    },
  };
}

// ---------------------------------------------------------------------------
// 4) 고대 순환 셔틀버스 일일 기사 (정문→경영→인문→의과대→안암병원)
// ---------------------------------------------------------------------------
function createShuttleRun(kit: Kit, def: Extract<KuActivityDef, { kind: 'shuttle' }>, synth: KuSynth): KuRun {
  const owner = `ku_act:${def.id}`;
  const p: ShuttleParams = def.params;
  const stage = emptyKuStage();
  const busId = kit.body.spawnVehicle(p.vehicle, p.spawnAt[0], p.spawnAt[1], p.spawnYaw, ['own', 'ku_act']);
  const vehicles: EntityId[] = [busId];
  kit.body.sit(busId);

  // Spawn waiting student passengers near each stop
  const stopActors: Actor[][] = p.stops.map((st, idx) => {
    const list: Actor[] = [];
    for (let k = 0; k < 2; k++) {
      const ox = st.at[0] + (k === 0 ? 3.5 : -3.5);
      const oz = st.at[1] + (k === 0 ? 2.5 : -2.5);
      const a = safePlaceActor(kit, owner, kit.cast.student(idx * 2 + k), ox, oz, 0);
      if (a) list.push(a);
    }
    return list;
  });

  let t = 0;
  let stopIdx = 0;
  let legS = 0;
  let dwellS = 0;
  let comfort = 100;
  let score = 0;
  let bonusMoney = 0;
  let onTimeCount = 0;
  let totalPassengers = 0;
  let flash: string | null = null;
  let flashS = 0;
  let outcome: KuOutcome | null = null;

  return {
    def,
    owner,
    stage,
    vehicles,
    get t() { return t; },
    set t(v) { t = v; },
    get outcome() { return outcome; },
    set outcome(v) { outcome = v; },
    tick(dt) {
      if (outcome) return outcome;
      t += dt;
      legS += dt;
      flashS = Math.max(0, flashS - dt);
      if (flashS === 0) flash = null;

      if (t >= p.limitS) {
        outcome = { ok: false, reason: 'time' };
        return outcome;
      }
      if (comfort <= 0) {
        outcome = { ok: false, reason: 'rough' };
        return outcome;
      }

      const me = kit.body.me();
      const stop = p.stops[stopIdx];
      const inBus = me.vehicle === busId;
      if (!inBus) {
        comfort = Math.max(0, comfort - 2 * dt);
        const v = kit.s.entities.get(busId);
        stage.objective = '셔틀버스에 다시 탑승하세요';
        stage.hint = '승객들이 기다리고 있습니다 (버스 옆에서 E)';
        stage.target = v ? { at: { x: v.position.x, z: v.position.z }, label: '순환 셔틀버스', mode: 'walk' } : null;
        stage.gauge = { label: `승객 만족도 ${Math.round(comfort)}%`, value: comfort / 100, goodWhenHigh: true };
        stage.timer = { label: '운행 시간', remainingS: Math.max(0, p.limitS - t), warnBelowS: 25 };
        stage.markers = [];
        stage.actions = [];
        return null;
      }

      const dist = gapTo(me.position, stop.at);
      const speed = kit.body.speed();
      const inZone = dist <= p.stopRadius;
      if (inZone && speed <= p.maxStopSpeed) {
        dwellS += dt;
      } else {
        dwellS = Math.max(0, dwellS - dt * 2);
      }

      if (dwellS >= p.dwellS) {
        const onTime = legS <= stop.targetS;
        const precise = dist <= p.precisionRadius;
        const stopBonus =
          stop.passengers * p.perPassengerBonus +
          (onTime ? p.onTimeBonus : 0) +
          (precise ? p.precisionBonus : 0);
        bonusMoney += stopBonus;
        score += 200 + (onTime ? 150 : 0) + (precise ? 80 : 0) + stop.passengers * 30;
        if (onTime) onTimeCount++;
        totalPassengers += stop.passengers;
        for (const a of stopActors[stopIdx] ?? []) kit.cast.drop(a);
        synth.bell(onTime ? 880 : 659);
        cue('stamp');
        flash = `${stop.name} 하차 ${stop.passengers}명${onTime ? ' · 정시!' : ''}`;
        flashS = 1.4;
        kit.voice.quip('승객', `${stop.name} 잘 내렸습니다!${onTime ? ' 정시 도착 감사해요!' : ''}`, 3.5);
        stopIdx++;
        legS = 0;
        dwellS = 0;

        if (stopIdx >= p.stops.length) {
          const finalScore = Math.round(score + comfort * 3);
          const roundedBonus = Math.round(bonusMoney / 100) * 100;
          outcome = {
            ok: true,
            score: finalScore,
            bonusMoney: roundedBonus,
            notes: [
              `정시 정차 ${onTimeCount}/${p.stops.length}`,
              `승객 ${totalPassengers}명 수송 · 보너스 ${roundedBonus.toLocaleString('ko-KR')}원`,
            ],
          };
          return outcome;
        }
      }

      const cur = p.stops[stopIdx];
      const legRemain = Math.max(0, cur.targetS - legS);
      stage.objective = `정류장 ${stopIdx + 1}/${p.stops.length} · ${cur.name} (${Math.round(gapTo(me.position, cur.at))}m)`;
      stage.hint = inZone
        ? speed <= p.maxStopSpeed
          ? '승객 승하차 중… 잠시 정차 유지'
          : '정류장 도착! 브레이크로 정차하세요'
        : `정시 목표 ${Math.ceil(legRemain)}초 남음 · 승객 ${cur.passengers}명 대기`;
      stage.gauge = {
        label: inZone ? `정차 승하차 ${Math.round(clamp(dwellS / p.dwellS, 0, 1) * 100)}%` : `승객 만족도 ${Math.round(comfort)}%`,
        value: inZone ? clamp(dwellS / p.dwellS, 0, 1) : clamp(comfort / 100, 0, 1),
        goodWhenHigh: true,
      };
      stage.timer = { label: cur.name, remainingS: Math.max(0, p.limitS - t), warnBelowS: 25 };
      stage.target = { at: { x: cur.at[0], z: cur.at[1] }, label: cur.name, mode: 'drive' };
      stage.markers = [{ id: `${owner}:stop:${stopIdx}`, kind: 'objective', at: cur.at, label: cur.name }];
      stage.actions = [];
      stage.overlay = {
        kind: 'shuttle',
        title: `${def.title} (${stopIdx + 1}/${p.stops.length})`,
        badge: `정시 ${onTimeCount}회 · 승객 ${totalPassengers}명`,
        detail: `${cur.name} · 정시 목표 ${Math.ceil(legRemain)}초`,
        meterLabel: '승객 만족도',
        meterValue: clamp(comfort / 100, 0, 1),
        flash,
      };
      return null;
    },
    collided(e) {
      if (outcome || e.vehicle !== busId) return;
      const j = joltOf(e.impulse, p.vehicle);
      if (j < 0.7) return;
      comfort = Math.max(0, comfort - clamp(j * 5, 5, 28));
      synth.miss();
      flash = '충돌! 승객이 흔들렸습니다';
      flashS = 0.9;
      kit.voice.quip('승객', '앗! 기사님 천천히 좀 가주세요!', 3);
    },
    snapshot() {
      const cur = p.stops[stopIdx];
      return {
        id: def.id,
        kind: def.kind,
        t,
        score,
        meta: {
          busId,
          stopIdx,
          totalStops: p.stops.length,
          nextStop: cur?.name ?? '',
          nextX: cur?.at[0] ?? 0,
          nextZ: cur?.at[1] ?? 0,
          comfort: Number(comfort.toFixed(1)),
          onTimeCount,
          totalPassengers,
          bonusMoney,
        },
      };
    },
    dispose() {
      kit.cast.clear(owner);
      for (const id of vehicles.splice(0)) kit.body.removeVehicle(id);
    },
  };
}

// ---------------------------------------------------------------------------
// 5) 법후·참살이 스쿠터 번개 배달 챌린지 (3연속 타임어택 + 음식 상태%)
// ---------------------------------------------------------------------------
function createScooterRun(kit: Kit, def: Extract<KuActivityDef, { kind: 'scooter' }>, synth: KuSynth): KuRun {
  const owner = `ku_act:${def.id}`;
  const p: ScooterParams = def.params;
  const stage = emptyKuStage();
  const scooterId = kit.body.spawnVehicle(p.vehicle, p.spawnAt[0], p.spawnAt[1], p.spawnYaw, ['own', 'ku_act']);
  const vehicles: EntityId[] = [scooterId];
  kit.body.sit(scooterId);

  const customerActors: (Actor | null)[] = p.deliveries.map((dl, idx) =>
    safePlaceActor(kit, owner, kit.cast.student(idx + 5), dl.at[0] + 2.8, dl.at[1], 0),
  );

  let t = 0;
  let idx = 0;
  let legLeftS = p.deliveries[0].limitS;
  let condition = 100;
  let score = 0;
  let bonusMoney = 0;
  let collisions = 0;
  let flash: string | null = null;
  let flashS = 0;
  let outcome: KuOutcome | null = null;

  const completeDelivery = (): KuOutcome | null => {
    const dl = p.deliveries[idx];
    const timeBonusScore = Math.round(legLeftS * 15);
    const timeTip = Math.round((legLeftS * 20) / 100) * 100;
    score += 250 + timeBonusScore + Math.round(condition * 2);
    bonusMoney += dl.tip + timeTip;
    const actor = customerActors[idx];
    if (actor) kit.cast.drop(actor);
    synth.bell(784 + idx * 90);
    cue('stamp');
    flash = `${dl.food} 배달 완료! (${idx + 1}/${p.deliveries.length})`;
    flashS = 1.2;
    kit.voice.quip('손님', `${dl.food} 번개같이 왔네요! 별점 5개 드립니다!`, 3);
    idx++;
    if (idx >= p.deliveries.length) {
      const condBonus = Math.round((condition * 20) / 100) * 100;
      const totalBonus = Math.round((bonusMoney + condBonus) / 100) * 100;
      outcome = {
        ok: true,
        score,
        bonusMoney: totalBonus,
        notes: [
          `3연속 번개 배달 완료`,
          `음식 상태 ${Math.round(condition)}% · 보너스 ${totalBonus.toLocaleString('ko-KR')}원`,
        ],
      };
      return outcome;
    }
    legLeftS = p.deliveries[idx].limitS;
    return null;
  };

  return {
    def,
    owner,
    stage,
    vehicles,
    get t() { return t; },
    set t(v) { t = v; },
    get outcome() { return outcome; },
    set outcome(v) { outcome = v; },
    tick(dt) {
      if (outcome) return outcome;
      t += dt;
      legLeftS -= dt;
      flashS = Math.max(0, flashS - dt);
      if (flashS === 0) flash = null;

      if (condition <= 0) {
        outcome = { ok: false, reason: 'ruined' };
        return outcome;
      }
      if (legLeftS <= 0) {
        outcome = { ok: false, reason: 'time' };
        return outcome;
      }

      const me = kit.body.me();
      const dl = p.deliveries[idx];
      const dist = gapTo(me.position, dl.at);
      const speed = kit.body.speed();

      // Extreme lateral jolt on scooter slightly shakes the delivery box
      if (me.vehicle === scooterId && Math.abs(kit.feel.side) > 10) {
        condition = Math.max(0, condition - 4 * dt);
      }

      if (dist <= p.arriveRadius && speed <= p.maxStopSpeed) {
        return completeDelivery();
      }

      const inScooter = me.vehicle === scooterId;
      const v = kit.s.entities.get(scooterId);
      stage.objective = `번개 배달 ${idx + 1}/${p.deliveries.length} · ${dl.food} → ${dl.name} (${Math.round(dist)}m)`;
      stage.hint = !inScooter && dist > 12
        ? '스쿠터에 다시 타서 빠르게 이동하세요!'
        : dist < p.arriveRadius + 8
          ? '속도를 줄여 멈추면 즉시 배달 완료!'
          : `충돌 주의! 음식 상태 ${Math.round(condition)}%`;
      stage.gauge = {
        label: `음식 상태 ${Math.round(condition)}%`,
        value: clamp(condition / 100, 0, 1),
        goodWhenHigh: true,
      };
      stage.timer = { label: `${dl.name} 제한시간`, remainingS: Math.max(0, legLeftS), warnBelowS: 12 };
      stage.target = !inScooter && dist > 15 && v
        ? { at: { x: v.position.x, z: v.position.z }, label: '배달 스쿠터', mode: 'walk' }
        : { at: { x: dl.at[0], z: dl.at[1] }, label: dl.name, mode: 'drive' };
      stage.markers = [{ id: `${owner}:dl:${idx}`, kind: 'objective', at: dl.at, label: `${dl.name} (${dl.food})` }];
      stage.actions = !inScooter
        ? [makeAction(owner, 'deliver', dl.at, 3.8, () => `${dl.food} 건네주기`, () => { completeDelivery(); })]
        : [];
      stage.overlay = {
        kind: 'scooter',
        title: `${def.title} (${idx + 1}/${p.deliveries.length})`,
        badge: `음식 ${Math.round(condition)}% · ${Math.ceil(legLeftS)}초`,
        detail: `${dl.food} → ${dl.name}`,
        meterLabel: '음식 상태 (%)',
        meterValue: clamp(condition / 100, 0, 1),
        flash,
      };
      return null;
    },
    collided(e) {
      if (outcome || e.vehicle !== scooterId) return;
      const j = joltOf(e.impulse, p.vehicle);
      if (j < 0.6) return;
      const dmg = clamp(j * p.collisionScale, p.minDamage, p.maxDamage);
      condition = Math.max(0, condition - dmg);
      collisions++;
      synth.miss();
      cue('miss');
      flash = `충돌! 음식 상태 -${Math.round(dmg)}%`;
      flashS = 0.9;
      kit.voice.quip('나', `앗! 음식 상태 ${Math.round(condition)}% 남았다!`, 2.5);
    },
    snapshot() {
      const dl = p.deliveries[idx];
      return {
        id: def.id,
        kind: def.kind,
        t,
        score,
        meta: {
          scooterId,
          deliveryIdx: idx,
          totalDeliveries: p.deliveries.length,
          nextName: dl?.name ?? '',
          nextX: dl?.at[0] ?? 0,
          nextZ: dl?.at[1] ?? 0,
          legLeftS: Number(legLeftS.toFixed(2)),
          condition: Number(condition.toFixed(1)),
          collisions,
          bonusMoney,
        },
      };
    },
    dispose() {
      kit.cast.clear(owner);
      for (const id of vehicles.splice(0)) kit.body.removeVehicle(id);
    },
  };
}

export function createKuRun(kit: Kit, def: KuActivityDef, synth: KuSynth): KuRun {
  switch (def.kind) {
    case 'cheer':
      return createCheerRun(kit, def, synth);
    case 'bungeoppang':
      return createBungeoppangRun(kit, def, synth);
    case 'cram':
      return createCramRun(kit, def, synth);
    case 'shuttle':
      return createShuttleRun(kit, def, synth);
    case 'scooter':
      return createScooterRun(kit, def, synth);
  }
}

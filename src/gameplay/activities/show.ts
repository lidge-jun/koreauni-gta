import { yawOf } from '../../contracts/math.ts';
import type { Action } from '../../contracts/input.ts';
import type { Actor } from '../cast.ts';
import { follow } from '../cast.ts';
import type { Spot } from '../content.ts';
import { clamp, gapTo, params } from '../kit.ts';
import type { ActivityKind, Outcome } from '../kit.ts';
import { Track } from '../track.ts';
import { goal, line, MilestoneAnnouncer, notify, quip, speak, SplitTracker, trackOf } from './common.ts';

interface ChairP { to: Spot; falls: number; buses: number; busSpeed: number; rivalSpeed: number }
/** Office chair downhill. Kick with Shift, lean early, and hide behind a bus for the slingshot. */
export const chair: ActivityKind = {
  spec: { to: 'spot', falls: 'number', buses: 'number', busSpeed: 'number', rivalSpeed: 'number' },
  create(run) {
    const { kit, def, stage } = run, p = params<ChairP>(def), { body, cast, voice } = kit, down = trackOf(run, def.at, p.to, 'drive');
    const splits = new SplitTracker([{ share: 0.5, label: '중간 내리막' }], def.gold);
    const seat = cast.add(run.owner, 'officeChair', def.at[0], def.at[1], { yaw: def.yaw, solid: false });
    const buses: Actor[] = [];
    for (let i = 0; i < p.buses; i++) { const at = down.length * (0.12 + (0.62 * i) / p.buses), q = down.at(at, 2.1); buses.push(cast.add(run.owner, 'shuttle', q.x, q.z, { yaw: yawOf(q.dx, q.dz), solid: true, tags: ['bus'], brain: follow(down, () => (run.t > 1 ? p.busSpeed : 0), 2.1, () => {}, at) })); }
    const r = down.at(4, 1.4), rival = cast.add(run.owner, 'officeChair', r.x, r.z, { yaw: def.yaw, solid: false, tags: ['rival', 'dean'], brain: follow(down, () => (run.t > 1.2 ? p.rivalSpeed : 0), 1.4, () => {}, 4) });
    let falls = 0, draft = 0, hurtS = 0, passed = false;
    if (body.me().vehicle !== null) body.place(def.at[0], def.at[1], def.yaw);
    body.ride(seat.id);
    goal(run, p.to, '북문', 'drive'); stage.objective = '의자로 북문까지';
    return {
      tick(dt): Outcome | null {
        const me = body.me(), on = down.project(me.position.x, me.position.z), q = down.at(on.s), v = body.speed();
        const split = splits.check(down.length > 0 ? on.s / down.length : 0, run.t);
        if (split) notify(run, `구간 스플릿 · ${split.label}`, split.summary, split.ahead ? 'good' : 'info', 3);
        // Physics throws the rider; the chair waits where it fell and the race goes on from there.
        if (body.mount?.id !== seat.id) {
          if (hurtS === 0) { falls++; hurtS = 9; notify(run, `낙상! (${falls}/${p.falls})`, '커브 전에 미리 각도를 잡으세요', 'bad', 2.4); quip(run, null, 'chair.fall', 1); }
          if (falls >= p.falls) return { ok: false, reason: 'falls' };
          if (me.downedS === 0 && me.vehicle === null) { hurtS = 0; body.ride(seat.id); }
          stage.hint = '의자로 기어가는 중'; return null;
        }
        const near = buses.find((x) => { const e = cast.state(x), dx = e.position.x - me.position.x, dz = e.position.z - me.position.z, d = Math.hypot(dx, dz); return d < 14 && d > 4 && (dx * q.dx + dz * q.dz) / d > 0.86; });
        if (near && v > 6) { draft = Math.min(1, draft + dt * (kit.has('cap.wheels') ? 1.4 : 0.75)); if (draft >= 1) { draft = 0; body.boost(2.6, 18.5); notify(run, '바람길 슬링샷!', '최고속 가속 발동!', 'good', 2.4); quip(run, null, 'chair.draft', 4); } } else draft = Math.max(0, draft - dt * 0.6);
        const lead = down.project(cast.state(rival).position.x, cast.state(rival).position.z).s;
        if (!passed && on.s > lead + 2 && run.t > 3) { passed = true; notify(run, '학과장님 추월!', '이대로 완주하면 보너스 2,000원!', 'good', 2.8); voice.say([['학과장님', line(kit, 'chair.passed')]], true); } else if (passed && on.s < lead - 2) { passed = false; quip(run, '학과장님', 'chair.dean', 8); }
        stage.gauge = { label: '바람길', value: draft, goodWhenHigh: true };
        stage.markers = [{ id: 'dean', kind: 'objective', at: [cast.state(rival).position.x, cast.state(rival).position.z], label: '학과장님 의자' }];
        stage.hint = run.t < 7 ? 'Shift로 발차기. 버스 뒤에 붙으면 바람길을 탑니다' : `넘어짐 ${falls}/${p.falls}`;
        if (falls >= p.falls) return { ok: false, reason: 'falls' };
        if (on.distance > 25) return { ok: false, reason: 'offroad' };
        return gapTo(me.position, p.to) < 7 ? { ok: true, score: run.t, bonus: (passed ? 2000 : 0) + (falls === 0 ? 1500 : 0), notes: [...(passed ? ['학과장님 추월 2,000원'] : []), ...(falls === 0 ? ['무낙상 1,500원'] : [])] } : null;
      },
      dispose() { if (body.mount?.id === seat.id) body.dismount(); },
    };
  },
};

interface EagleP { pins: number; circleS: number; lockS: number; radius: number; stuckS: number; hits: number; field: Spot }
const SPAN = 4.6, PULL_S = 0.9;
/** Suri-9, a robot eagle. Read its shadow, bait the dive, pull the wing pins while the beak is stuck. A tiger rips pins out at a run. */
export const eagle: ActivityKind = {
  spec: { pins: 'number', circleS: 'number', lockS: 'number', radius: 'number', stuckS: 'number', hits: 'number', field: 'spot' },
  create(run) {
    const { kit, def, stage } = run, p = params<EagleP>(def), { body, cast, s, voice, rng } = kit;
    const beats = new MilestoneAnnouncer();
    const bird = cast.add(run.owner, 'eagle', p.field[0], p.field[1], { lift: 24, solid: false, courage: 0, tags: ['boss'] });
    let phase: 'circle' | 'aim' | 'dive' | 'stuck' | 'rise' = 'circle', clock = p.circleS, a = 0, pins = p.pins, hits = 0, aim: Spot = p.field, chain = 0, got: boolean[] = [false, false], pull = 0;
    bird.gaze = true;
    const stageNo = (): number => 1 + Math.floor(((p.pins - pins) / p.pins) * 3 - 1e-6);
    bird.brain = (x, e) => {
      const to: Spot = phase === 'circle' || phase === 'rise' ? [p.field[0] + Math.cos(a) * 17, p.field[1] + Math.sin(a) * 17] : aim, v = phase === 'dive' ? 24 : phase === 'stuck' ? 0 : 12;
      const dx = to[0] - e.position.x, dz = to[1] - e.position.z, d = Math.hypot(dx, dz);
      x.face = phase === 'stuck' ? e.yaw : yawOf(dx, dz);
      return d < 0.3 || v === 0 ? { x: 0, z: 0 } : { x: (dx / d) * Math.min(v, d * 6), z: (dz / d) * Math.min(v, d * 6) };
    };
    stage.objective = '수리-9의 날개 고정핀 뽑기';
    return {
      tick(dt): Outcome | null {
        const me = body.me(), level = Math.min(3, Math.max(1, stageNo())), b = cast.state(bird); a += dt * 0.75; clock -= dt;
        if (level === 2) beats.once('eagle:p2', () => notify(run, '2페이즈 돌입!', '수리-9가 2연속 급강하를 시작합니다!', 'bad', 3));
        if (level === 3) beats.once('eagle:p3', () => notify(run, '최종 페이즈!', '날갯짓 돌풍에 대비하세요 · 마지막 핀만 남았습니다!', 'bad', 3.2));
        const height = phase === 'circle' || phase === 'rise' ? 24 : phase === 'aim' ? 15 : phase === 'dive' ? Math.max(0, 15 * (clock / 0.45)) : 0; bird.lift += clamp(height - bird.lift, -45 * dt, 14 * dt);
        stage.markers = [];
        if (phase === 'circle' && clock <= 0) { phase = 'aim'; clock = Math.max(0.9, 1.7 - level * 0.2) + p.lockS; chain = level >= 2 ? 1 : 0; voice.quip('수리-9', line(kit, 'eagle.aim'), 9); }
        else if (phase === 'aim') {
          // The shadow follows until the last moment, then it is fixed.
          if (clock > p.lockS) aim = [me.position.x + me.velocity.x * 0.25, me.position.z + me.velocity.z * 0.25];
          stage.markers.push({ id: 'shadow', kind: 'objective', at: aim, label: clock > p.lockS ? '그림자' : '지금 피하세요!' });
          if (clock <= 0) { phase = 'dive'; clock = 0.45; }
        } else if (phase === 'dive' && clock <= 0) {
          s.events.emit('crowd.startled', { at: { x: aim[0], y: me.position.y, z: aim[1] }, radius: 20 });
          const d = gapTo(me.position, aim);
          if (d < p.radius) { hits++; kit.hurt(14, 'boss', bird.id); body.stumble(0.8); const c = body.character(); if (c) s.physics.impulse(me.id, { x: ((me.position.x - aim[0]) / (d || 1)) * 620, y: 380, z: ((me.position.z - aim[1]) / (d || 1)) * 620 }); quip(run, '수리-9', 'eagle.hit', 1); }
          if (chain > 0) { chain--; phase = 'aim'; clock = 0.8 + p.lockS; } else { phase = 'stuck'; clock = p.stuckS - (level - 1) * 0.35; got = [false, false]; cast.get(bird.id)!.face = b.yaw; quip(run, '수리-9', 'eagle.stuck', 6); }
        } else if (phase === 'stuck') {
          const side = { x: Math.cos(b.yaw), z: -Math.sin(b.yaw) };
          [-1, 1].forEach((k, i) => {
            const at: Spot = [b.position.x + side.x * SPAN * k, b.position.z + side.z * SPAN * k];
            if (got[i]) return;
            stage.markers.push({ id: `pin:${i}`, kind: 'objective', at, label: '고정핀' });
            const near = gapTo(me.position, at) < (body.mount ? 3 : 2.1);
            if (!near) return;
            // On foot a pin has to be worked loose; a running tiger tears it out.
            if (s.input.value('shove') > 0.5) pull += dt;
            if ((body.mount && body.speed() > 5) || pull > PULL_S) {
              got[i] = true; pull = 0; pins--;
              notify(run, `고정핀 해제! (남은 핀 ${pins}개)`, body.mount ? '호랑이 질주 회수!' : '깔끔하게 뽑아냈습니다!', 'good', 2.4);
              quip(run, null, 'eagle.pin', 1);
            }
          });
          if (clock <= 0 || got.every(Boolean)) { phase = 'rise'; clock = 1.4; if (level === 3) { const w = rng() * 6.28; body.wind = { x: Math.cos(w) * 7, z: Math.sin(w) * 7 }; } }
        } else if (phase === 'rise' && clock <= 0) { phase = 'circle'; clock = p.circleS / level; body.wind = { x: 0, z: 0 }; }
        stage.gauge = { label: `고정핀 ${pins}개 · 피격 ${hits}/${p.hits}`, value: pins / p.pins, goodWhenHigh: false };
        stage.hint = phase === 'aim' ? '그림자 밖으로 뛰세요' : phase === 'stuck' ? '날개 끝으로 달려가 F를 누르고 있기' : body.wind.x ? '날갯짓 돌풍' : '급강하를 기다리세요';
        if (hits >= p.hits) return { ok: false, reason: 'hits' };
        if (gapTo(me.position, p.field) > 90) return { ok: false, reason: 'left' };
        if (pins > 0) return null;
        voice.say([['수리-9', line(kit, 'eagle.bye')]], true); void def;
        return { ok: true, score: run.t, bonus: (p.hits - hits) * 1500, notes: hits === 0 ? ['무피격 격파!'] : [] };
      },
      // The last pin can fall in the tick that starts a gust; inside a mission the next step would walk against it for ever.
      dispose() { body.wind = { x: 0, z: 0 }; },
    };
  },
};

interface CheerP { bpm: number; faster: number; need: number; hit: number; decay: number; crowd: number }
const KEYS: readonly [Action, string][] = [['moveForward', 'W'], ['moveLeft', 'A'], ['moveBack', 'S'], ['moveRight', 'D']];
/** Cheering as a wave. Keys on the beat push it through the square; four in a row double it. */
export const cheer: ActivityKind = {
  spec: { bpm: 'number', faster: 'number', need: 'number', hit: 'number', decay: 'number', crowd: 'number' },
  create(run) {
    const { kit, def, stage } = run, p = params<CheerP>(def), { body, cast, s, rng } = kit, crowd: Actor[] = [], notes: number[] = [];
    const beats = new MilestoneAnnouncer();
    for (let i = 0; i < p.crowd; i++) { const a = -0.9 + (1.8 * (i % 10)) / 9, r = 5 + Math.floor(i / 10) * 1.7, x = def.at[0] - Math.sin(def.yaw + a) * r, z = def.at[1] - Math.cos(def.yaw + a) * r; if (!s.world.buildingAt(x, z)) crowd.push(cast.add(run.owner, cast.student(i), x, z, { yaw: def.yaw + a + Math.PI, solid: false, courage: 0, tags: ['cheer'] })); }
    let roar = 0.35, streak = 0, best = 0, low = 0, beat = 0, phase = 0, hit = false, wave = 0, solo = false;
    for (let i = 0; i < 6; i++) notes.push(Math.floor(rng() * 4));
    body.freeze(); stage.objective = `함성 ${Math.round(p.need * 100)}% 만들기`;
    return {
      tick(dt): Outcome | null {
        if (run.t > def.limitS * 0.55 && !solo) {
          solo = true;
          notify(run, `템포 업! (${p.faster} BPM)`, '막판 응원 웨이브 · 박자를 놓치지 마세요!', 'info', 3);
          quip(run, '응원단장', 'cheer.solo', 1);
        }
        phase += (dt * (solo ? p.faster : p.bpm)) / 60;
        // The beat is at phase 1; half a beat to either side belongs to it.
        if (phase >= 1.5) { phase -= 1; beat++; if (!hit) { streak = 0; roar = Math.max(0, roar - p.hit * 0.8); } hit = false; notes.shift(); notes.push(Math.floor(rng() * 4)); }
        const off = Math.abs(phase - 1) / ((solo ? p.faster : p.bpm) / 60);
        KEYS.forEach(([a], k) => {
          if (!s.input.pressed(a) || hit) return;
          hit = true;
          if (k === notes[0] && off < 0.16) {
            streak++; best = Math.max(best, streak);
            roar = Math.min(1, roar + p.hit * (off < 0.07 ? 1.3 : 0.8) * (streak >= 4 ? 1.6 : 1));
            wave = 1;
            if (streak === 4) notify(run, '4연속 응원 콤보!', '파도 증폭 1.6배 발동!', 'good', 2.2);
            else if (streak === 8) { notify(run, '8연속 광장 대합창!', '중앙광장이 통째로 흔들립니다!', 'good', 2.6); quip(run, '광장', 'cheer.wave', 3); }
            else if (streak === 12) { notify(run, '12연속 레전드 단장!', '입실렌티 급 함성 폭발!', 'good', 2.8); speak(run, '광장', '민족 고대! 안암이 들썩인다!!', 6); }
          } else { streak = 0; roar = Math.max(0, roar - p.hit); quip(run, '응원단장', 'cheer.miss', 4); }
        });
        roar = Math.max(0, roar - p.decay * (1 + 3 * roar) * dt); wave = Math.max(0, wave - dt * 1.6);
        crowd.forEach((a, i) => { const front = (1 - wave) * 1.4, d = Math.abs(front - Math.floor(i / 10) / 5); a.lift = wave > 0 && d < 0.25 ? 0.45 * roar * (1 - d * 4) : 0; });
        low = roar < 0.2 ? low + dt : 0;
        if (low > 2.2) beats.once('cheer:low', () => notify(run, '함성 위기!', '● 표시 순간에 맞춰 키를 누르세요!', 'bad', 2.5));
        else if (roar >= 0.35) beats.reset('cheer:low');
        stage.gauge = { label: `함성 ${Math.round(roar * 100)}% · 연속 ${streak}`, value: roar, goodWhenHigh: true };
        stage.hint = `${off < 0.1 ? '●' : '○'}  ${notes.slice(0, 5).map((n, i) => (i ? KEYS[n][1] : `[${KEYS[n][1]}]`)).join('  ')}`;
        if (low > 5) return { ok: false, reason: 'silence' };
        void beat;
        return roar >= p.need && streak >= 4 ? { ok: true, score: run.t, bonus: best * 100, notes: [`최고 연속 ${best}번`] } : null;
      },
      dispose() { body.unfreeze(); },
    };
  },
};

interface GradP { to: Spot; points: number }
/** The ceremony is on the lawn before the main hall; every pursuer the academic office has is on the way. */
export const graduation: ActivityKind = {
  spec: { to: 'spot', points: 'number' },
  create(run) {
    const { kit, def, stage } = run, p = params<GradP>(def), { body, voice } = kit, way = new Track(trackOf(run, def.at, p.to, 'walk').points);
    const splits = new SplitTracker([
      { share: 0.25, label: '안암 오거리 돌파' },
      { share: 0.5, label: '정문 앞 반환점' },
      { share: 0.75, label: '본관 잔디 막판 질주' },
    ], def.gold);
    let told = 0; kit.crime('trespass', p.points); goal(run, p.to, '졸업식장'); stage.objective = '졸업식장에 도착하기';
    return {
      tick(): Outcome | null {
        const me = body.me().position, share = way.project(me.x, me.z).s / way.length;
        stage.gauge = { label: '졸업까지', value: clamp(share, 0, 1), goodWhenHigh: true }; stage.hint = share < 0.1 ? '차든 호랑이든 다 됩니다' : share > 0.75 ? '본관 앞 잔디가 코앞! 끝까지 돌파하세요!' : null;
        const split = splits.check(clamp(share, 0, 1), run.t);
        if (split) notify(run, `졸업 행진 · ${split.label}`, split.summary, split.ahead ? 'good' : 'info', 3.4);
        const lines = ['grad.quarter', 'grad.half', 'grad.last']; if (told < 3 && share > 0.25 * (told + 1)) voice.say([['총장님 방송', line(kit, lines[told++])]], true);
        if (gapTo(me, p.to) >= 6) return null;
        // Whoever has arrived has graduated: nobody may lead the player away from the photograph.
        kit.warning.clear(); return { ok: true, score: run.t, notes: ['전 교직원 봉쇄 돌파!'] };
      },
    };
  },
};

import { yawOf } from '../../contracts/math.ts';
import type { Actor } from '../cast.ts';
import { follow, pace, stand } from '../cast.ts';
import type { Shop, Spot } from '../content.ts';
import { clamp, freeSpot, gapTo, params } from '../kit.ts';
import type { Activity, ActivityKind, Outcome, Run } from '../kit.ts';
import { Track } from '../track.ts';
import { ComboTracker, goal, line, MilestoneAnnouncer, notify, quip, speak, trackOf } from './common.ts';

interface ShopP { flyers: number; far: number; guests: number; keep: number; eggs: number }
/** One favour for one made-up shop. The sign lights up for good when it is done. */
export const shop: ActivityKind = {
  spec: { flyers: 'number', far: 'number', guests: 'number', keep: 'number', eggs: 'number' },
  create(run) {
    const q = run.kit.content.map.shops.find((x) => gapTo({ x: run.def.at[0], z: run.def.at[1] }, x.at) < 0.5);
    if (!q) throw new Error(`shop: nothing at ${run.def.at.join(', ')}`);
    const lit = (bonus: number): Outcome => { const { kit } = run; kit.g.progress[`shop.${q.id}`] = 1; kit.credit(1, 'shop'); kit.voice.say([[q.label, q.thanks]], true); return { ok: true, score: run.t, bonus, notes: ['간판 점등', '가게 1학점'] }; };
    return { flyers, supplies, guests }[q.quest](run, q, params<ShopP>(run.def), lit);
  },
};
type Quest = (run: Run, shop: Shop, p: ShopP, lit: (bonus: number) => Outcome) => Activity;
/** People take a flyer from someone who walks up to them; a runner scares them off. */
const flyers: Quest = (run, shop, p, lit) => {
  const { kit, stage } = run, { cast, body, rng } = kit, track = streetNear(run, shop.at), here = clamp(track.project(shop.at[0], shop.at[1]).s, 56, track.length - 56), left = new Set<Actor>();
  for (let i = 0; i < p.flyers + 3; i++) { const side = i % 2 ? 1 : -1, far = 9 + rng() * 46, a = track.at(here + side * far, 1.5 * (i % 3 - 1)), b = track.at(here + side * (far * 0.4 + 4), 1.5 * (i % 3 - 1)); left.add(cast.add(run.owner, cast.student(i), a.x, a.z, { solid: false, courage: 4, brain: pace(a, b, 1.2, 0), tags: ['passer-by'] })); }
  const combo = new ComboTracker(7, [3, 6], 4);
  let given = 0;
  return { tick(dt) {
    const me = body.me().position; combo.tick(dt);
    stage.objective = `전단지 ${given}/${p.flyers}장`; stage.hint = '앞에서 걸어서 다가가세요. 뛰거나 뒤에서 나타나면 도망갑니다';
    stage.markers = [...left].map((a) => { const e = cast.state(a).position; return { id: `flyer:${a.id}`, kind: 'objective', at: [e.x, e.z], label: '손님 후보' }; });
    for (const a of left) { const e = cast.state(a).position, d = Math.hypot(e.x - me.x, e.z - me.z); if (d < 5 && body.speed() > 5.4 && a.fleeS <= 0) { a.fleeS = 1.3; a.from = { x: me.x, z: me.z }; quip(run, '행인', 'shop.flee', 5); } else if (d < 1.5 && a.fleeS <= 0) { const f = cast.state(fId(a, cast)), ahead = (-Math.sin(f.yaw) * (me.x - e.x) - Math.cos(f.yaw) * (me.z - e.z)) / (d || 1); if (ahead < -0.2) { a.fleeS = 0.9; a.from = { x: me.x, z: me.z }; quip(run, '행인', 'shop.behind', 4); continue; } left.delete(a); a.brain = stand; given++; const hit = combo.hit(); if (hit.isMilestone) notify(run, `전단지 ${hit.count}연속 전달!`, '손님 호응 최고조!', 'good', 2.4); quip(run, '행인', 'shop.flyer', 4); break; } }
    return given >= p.flyers ? lit(combo.count * 200) : null;
  } };
};
const fId = (a: Actor, cast: Run['kit']['cast']): Actor => { void cast; return a; };
/** Eggs from the market. Sprinting saves time and breaks eggs. */
const supplies: Quest = (run, shop, p, lit) => {
  const { kit, stage } = run, { body, feel } = kit, track = streetNear(run, shop.at), here = track.project(shop.at[0], shop.at[1]).s, end = here + p.far < track.length ? here + p.far : here - p.far, q = track.at(end), from: Spot = [q.x, q.z];
  const beats = new MilestoneAnnouncer();
  let have = false, eggs = p.eggs;
  goal(run, from, '계란 도매상'); stage.objective = '계란 받아 오기';
  return { tick(dt) {
    const me = body.me(), v = body.speed();
    if (!have) { if (gapTo(me.position, from) < 2.5) { have = true; goal(run, shop.at, shop.label); stage.objective = `${shop.label}에 계란 배달`; notify(run, '계란 30알 수령!', '뛰거나 부딪히면 깨집니다 · 조심히 복귀!', 'info', 2.8); quip(run, '도매상', 'shop.eggs', 1); } return null; }
    if (v > 5) eggs -= dt * 2.1; if (me.vehicle !== null) eggs -= dt * 3; if (kit.body.character()?.grounded === false) eggs -= dt * 4;
    if (eggs <= 10) beats.once('eggs:low', () => notify(run, '계란 위험!', '10개 이하! 이제는 무조건 걸어서 가세요!', 'bad', 2.8));
    stage.gauge = { label: `계란 ${Math.max(0, Math.ceil(eggs))}개`, value: clamp(eggs / p.eggs, 0, 1), goodWhenHigh: true }; stage.hint = '달리면 깨집니다. 직선에서만 조금씩';
    if (eggs <= 0) return { ok: false, reason: 'eggs' };
    return gapTo(me.position, shop.at) < 2.5 ? lit(Math.ceil(eggs) * 100) : null;
  }, resolve() { for (const b of feel.bumps) { void b; if (have) { eggs -= 5; quip(run, '행인', 'shop.crack', 3); } body.stumble(0.3); } } };
};
/** A hungry group follows and gets lost, and a tout on the corner steals whoever stands still. */
const guests: Quest = (run, shop, p, lit) => {
  const { kit, stage } = run, { cast, body } = kit, track = streetNear(run, shop.at), here = track.project(shop.at[0], shop.at[1]).s, start = here + p.far < track.length ? here + p.far : here - p.far, q = track.at(start), from: Spot = [q.x, q.z];
  const group: { a: Actor; lostS: number; slot: number }[] = []; let met = false;
  for (let i = 0; i < p.guests; i++) { const at = freeSpot(kit, q.x, q.z, Math.cos(i) * 1.6, Math.sin(i) * 1.6); group.push({ a: cast.add(run.owner, cast.student(i), at[0], at[1], { solid: false, tags: ['guest'] }), lostS: 0, slot: i }); }
  const m = track.at((here + start) / 2, 2.4), tout = cast.add(run.owner, 'shopkeeper', m.x, m.z, { solid: false, courage: 0, tags: ['tout'] });
  goal(run, from, '배고픈 손님들'); stage.objective = '단체손님 데려오기';
  return { tick(dt) {
    const me = body.me().position, t = cast.state(tout).position;
    if (!met) { if (gapTo(me, from) < 4) { met = true; goal(run, shop.at, shop.label); notify(run, '단체손님 합류!', '호객꾼 앞을 빠르게 지나가세요!', 'info', 2.8); quip(run, '손님들', 'shop.guests', 1); for (const g of group) g.a.brain = (_a, e) => { const w = body.me().position, dx = w.x - e.position.x, dz = w.z - e.position.z, d = Math.hypot(dx, dz), stop = 1.2 + g.slot * 0.75; return d < stop ? { x: 0, z: 0 } : { x: (dx / d) * 4.2, z: (dz / d) * 4.2 }; }; } return null; }
    for (const g of [...group]) {
      const e = cast.state(g.a).position, away = Math.hypot(e.x - me.x, e.z - me.z), tempted = Math.hypot(e.x - t.x, e.z - t.z) < 5;
      g.lostS = away > 13 || (tempted && body.speed() < 2) ? g.lostS + dt : Math.max(0, g.lostS - dt);
      if (g.lostS > 1.6) { group.splice(group.indexOf(g), 1); g.a.brain = tempted ? () => ({ x: (t.x - e.x) * 0.5, z: (t.z - e.z) * 0.5 }) : stand; notify(run, tempted ? '호객꾼에게 손님 이탈!' : '손님 낙오!', `남은 인원 ${group.length}명 (최소 ${p.keep}명)`, 'bad', 2.4); quip(run, tempted ? '호객꾼' : '손님', tempted ? 'shop.tout' : 'shop.lost', 2); }
    }
    stage.objective = `손님 ${group.length}명과 ${shop.label}까지`; stage.hint = '너무 앞서가면 길을 잃고, 호객꾼 옆에 서면 빼앗깁니다';
    if (group.length < p.keep) return { ok: false, reason: 'guests' };
    return gapTo(me, shop.at) < 3 && group.every((g) => { const e = cast.state(g.a).position; return Math.hypot(e.x - me.x, e.z - me.z) < 8; }) ? lit(group.length * 300) : null;
  } };
};
/** The street of shops, long enough to place people on both sides of a shop. */
function streetNear(run: Run, at: Spot): Track { const l = run.kit.content.map.shops; const a = l[0].at, b = l[l.length - 1].at; void at; return trackOf(run, a, b, 'walk'); }

interface TrainP { to: Spot; dancers: number; need: number; pay: number; rivalAt: number; rivals: number }
/** The after-party train. Everyone you brush joins the tail; the longer it gets, the harder the corners. */
export const train: ActivityKind = {
  spec: { to: 'spot', dancers: 'number', need: 'number', pay: 'number', rivalAt: 'number', rivals: 'number' },
  create(run) {
    const { kit, def, stage } = run, p = params<TrainP>(def), { cast, body, rng, voice } = kit, track = trackOf(run, def.at, p.to, 'walk');
    const free: Actor[] = [], tail: Actor[] = [], trail: { x: number; z: number }[] = [], rival: Actor[] = [];
    const beats = new MilestoneAnnouncer();
    for (let i = 0; i < p.dancers; i++) { const q = track.at(8 + ((track.length - 20) * (i + rng() * 0.8)) / p.dancers), side = (rng() < 0.5 ? -1 : 1) * (1.6 + rng() * 2.6), at = freeSpot(kit, q.x, q.z, -q.dz * side, q.dx * side); free.push(cast.add(run.owner, cast.student(i), at[0], at[1], { solid: false, courage: 0, yaw: rng() * 6.28, tags: ['dancer'] })); }
    let sprintS = 0, crossed = false, cutS = 0, best = 0;
    goal(run, p.to, '기차 종점');
    const cut = (from: number, key: string): void => { const lost = tail.splice(from); if (!lost.length) return; for (const a of lost) { a.brain = stand; if (free.length < 90) free.push(a); } cutS = 2; notify(run, `기차 분리! (-${lost.length}명)`, '속도를 조절하고 크게 꺾으세요', 'bad', 2.4); quip(run, '꼬리', key, 1); };
    const join = (a: Actor): void => {
      tail.push(a); const n = tail.length;
      a.brain = (_a, e) => { const t = trail[Math.max(0, trail.length - 1 - tail.indexOf(a) * 5 - 5)] ?? trail[0], dx = t.x - e.position.x, dz = t.z - e.position.z, d = Math.hypot(dx, dz), v = Math.min(8, d * 4); return d < 0.1 ? { x: 0, z: 0 } : { x: (dx / d) * v, z: (dz / d) * v }; };
      if (n % 10 === 0) {
        beats.once(`train:${n}`, () => notify(run, `기차 ${n}량 돌파!`, n >= p.need ? '목표 인원 달성! 더 모아 골드를 노리세요!' : `목표 ${p.need}명까지 ${p.need - n}명!`, 'good', 2.6));
        quip(run, '기차', 'train.ten', 1);
      }
    };
    return {
      tick(dt): Outcome | null {
        const me = body.me().position, last = trail[trail.length - 1]; cutS = Math.max(0, cutS - dt);
        if (!last || Math.hypot(me.x - last.x, me.z - last.z) > 0.17) { trail.push({ x: me.x, z: me.z }); if (trail.length > 700) trail.shift(); }
        for (let i = free.length - 1; i >= 0; i--) { const e = cast.state(free[i]).position; if (cutS === 0 && Math.hypot(e.x - me.x, e.z - me.z) < 2.3) join(free.splice(i, 1)[0]); }
        best = Math.max(best, tail.length);
        // Running stretches the train until the last wagons let go.
        sprintS = body.speed() > 5.6 ? sprintS + dt : Math.max(0, sprintS - dt);
        if (sprintS > 2.6 && tail.length > 6) { sprintS = 1.4; cut(tail.length - 3, 'train.stretch'); }
        // Stepping on the own tail cuts it there.
        if (cutS === 0) for (let i = 14; i < tail.length; i++) { const e = cast.state(tail[i]).position; if (Math.hypot(e.x - me.x, e.z - me.z) < 0.6) { cut(i, 'train.cut'); break; } }
        const s = track.project(me.x, me.z).s;
        if (!crossed && s > track.length * p.rivalAt) {
          crossed = true; voice.say([['옆 동네 기차', line(kit, 'train.rival')]], true);
          notify(run, '상대 기차 출현!', '꼬리 끝을 잡으면 통째로 흡수합니다!', 'info', 3);
          const q = track.at(s + 24), a = freeSpot(kit, q.x, q.z, -q.dz * 9, q.dx * 9), b = freeSpot(kit, q.x, q.z, q.dz * 9, -q.dx * 9);
          for (let i = 0; i < p.rivals; i++) rival.push(cast.add(run.owner, cast.student(i + 1), a[0], a[1], { solid: false, courage: 0, tags: ['rival-train'], brain: (_x, e) => { const g = run.t * 2.4 - i * 0.9, u = clamp(0.5 - 0.5 * Math.cos(g * 0.16), 0, 1), x = a[0] + (b[0] - a[0]) * u, z = a[1] + (b[1] - a[1]) * u; return { x: clamp((x - e.position.x) * 3, -4, 4), z: clamp((z - e.position.z) * 3, -4, 4) }; } }));
        }
        // Its head bites into the train, its tail can be stolen.
        if (rival.length && cutS === 0) { const h = cast.state(rival[0]).position, z = cast.state(rival[rival.length - 1]).position; if (Math.hypot(z.x - me.x, z.z - me.z) < 2) { const stolen = rival.length; for (const a of rival.splice(0)) join(a); notify(run, `상대 기차 +${stolen}명 흡수!`, '참살이길 최강 기관사 등극!', 'good', 3); quip(run, null, 'train.steal', 1); } else if (Math.hypot(h.x - me.x, h.z - me.z) < 1.2) { cut(Math.max(0, tail.length - 10), 'train.bite'); } }
        // Points at the next few people ahead who are not in the train yet.
        stage.markers = free.map((a) => cast.state(a).position).map((e) => ({ e, ahead: track.project(e.x, e.z).s - s, d: Math.hypot(e.x - me.x, e.z - me.z) })).filter((q) => q.ahead > 0.6 && q.d < 30).sort((a, b) => a.d - b.d).slice(0, 4).map(({ e }, i) => ({ id: `dancer:${i}`, kind: 'activity', at: [e.x, e.z], label: '같이 갈 사람' }));
        stage.objective = `꼬리 ${tail.length}명 (목표 ${p.need}명)`; stage.gauge = { label: '기차 길이', value: clamp(tail.length / def.gold, 0, 1), goodWhenHigh: true };
        stage.hint = run.t < 10 ? '사람 옆을 지나가면 어깨를 잡습니다' : rival.length ? '상대 기차의 꼬리를 잡으면 통째로 붙습니다' : sprintS > 1.4 ? '더 달리면 뒤가 끊깁니다' : null;
        if (gapTo(me, p.to) > 5) return null;
        return tail.length >= p.need ? { ok: true, score: tail.length, bonus: tail.length * p.pay, notes: [`가장 길 때 ${best}명`] } : { ok: false, reason: 'short' };
      },
    };
  },
};

interface KettleP { to: Spot; sway: number; steer: number; spill: number; need: number; dogAt: number }
/** A full kettle on a tray. It leans against every step to the side, so the way to balance it is also the way you walk. */
export const kettle: ActivityKind = {
  spec: { to: 'spot', sway: 'number', steer: 'number', spill: 'number', need: 'number', dogAt: 'number' },
  create(run) {
    const { kit, def, stage } = run, p = params<KettleP>(def), { body, s, rng, feel, voice } = kit, track = trackOf(run, def.at, p.to, 'walk');
    const beats = new MilestoneAnnouncer();
    let tilt = 0.05, rate = 0, left = 100, gust = 2, push = 0, dog = false, steadyS = 0;
    goal(run, p.to, '제기동 평상'); stage.objective = '막걸리 주전자 배달';
    return {
      tick(dt): Outcome | null {
        const me = body.me().position, v = body.speed(), lean = s.input.value('moveRight') - s.input.value('moveLeft');
        const share = track.length > 0 ? track.project(me.x, me.z).s / track.length : 0;
        if ((gust -= dt) <= 0) { gust = 1.6 + rng() * 1.6; push = (rng() - 0.5) * 2; }
        const fast = v > 5 ? 2.1 : v > 1 ? 1 : 0.35;
        rate += (tilt * 1.5 * fast + push * p.sway * fast - lean * p.steer - rate * 1.1) * dt; tilt = clamp(tilt + rate * dt, -1, 1); push *= Math.exp(-1.5 * dt);
        if (Math.abs(tilt) <= 0.25 && v > 1.5) {
          steadyS += dt;
          if (steadyS >= 8) beats.once('kettle:steady', () => {
            notify(run, '완벽 수평 유지!', '막걸리 한 방울도 안 흔들립니다!', 'good', 2.6);
            speak(run, null, '쟁반 위의 기적! 물리학과가 주목하는 손목 스냅!', 10);
          });
        } else steadyS = 0;
        if (Math.abs(tilt) > 0.38) { left -= (Math.abs(tilt) - 0.3) * p.spill * dt; if (Math.abs(tilt) > 0.75) quip(run, null, 'kettle.spill', 5); }
        if (share >= 0.35) beats.once('kettle:m1', () => notify(run, '제기동 가는 길 · 1/3 통과', `남은 막걸리 ${Math.round(left)}% · 잔량 ${p.need}% 이상 유지!`, 'info', 2.6));
        if (share >= 0.75) beats.once('kettle:m2', () => {
          notify(run, '평상이 코앞입니다!', `남은 막걸리 ${Math.round(left)}% · 마지막까지 수평 유지!`, 'good', 2.8);
          speak(run, '이모님', '어이구 다 왔다! 평상 앞에서 쏟지 마!', 8);
        });
        if (left <= p.need + 10) beats.once('kettle:low', () => notify(run, '막걸리 잔량 경고!', `최소 ${p.need}%를 지켜야 합니다 · 천천히 걸으세요`, 'bad', 3));
        if (!dog && share > p.dogAt) {
          dog = true; rate += tilt >= 0 ? 0.9 : -0.9;
          notify(run, '동네 강아지 난입!', '기우는 쪽 키(A/D)로 즉시 중심을 잡으세요!', 'bad', 3);
          voice.say([['동네 강아지', line(kit, 'kettle.dog')]], true);
        }
        stage.gauge = { label: `잔량 ${Math.max(0, Math.round(left))}%`, value: clamp(left / 100, 0, 1), goodWhenHigh: true };
        stage.hint = tilt > 0.25 ? '오른쪽으로 기웁니다  D' : tilt < -0.25 ? '왼쪽으로 기웁니다  A' : v > 5 ? '달리면 두 배로 출렁입니다' : '기우는 쪽으로 발을 옮기세요';
        if (left < 20) return { ok: false, reason: 'spilled' };
        return gapTo(me, p.to) < 4
          ? (left >= p.need ? { ok: true, score: run.t, bonus: Math.round(left / 10) * 200, notes: [`남은 막걸리 ${Math.round(left)}%`, ...(left >= 90 ? ['한 방울도 안 흘린 달인!'] : [])] } : { ok: false, reason: 'spilled' })
          : null;
      },
      resolve() { for (const b of feel.bumps) { void b; left -= 7; rate += (rng() - 0.5) * 2; body.stumble(0.3); quip(run, '행인', 'kettle.bump', 3); } },
      dispose() { void yawOf; void follow; },
    };
  },
};

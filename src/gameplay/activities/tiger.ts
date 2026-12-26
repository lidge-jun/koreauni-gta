import type { Actor, Brain } from '../cast.ts';
import { stand } from '../cast.ts';
import type { Spot } from '../content.ts';
import { clamp, freeSpot, gapTo, params } from '../kit.ts';
import type { ActivityKind, Outcome, Run } from '../kit.ts';
import { yawOf } from '../../contracts/math.ts';
import { EntityKind } from '../../contracts/entity.ts';
import { line, MilestoneAnnouncer, notify, quip, speak } from './common.ts';

interface P { stareS: number; rideS: number; bowS: number; hide: number }
const SPOOK_SPEED = 5, SPOOK_RANGE = 9, STARE_RANGE = 5.5, FLINCH = 1, VIEW = Math.cos((15 * Math.PI) / 180), LOST = 70;
type Phase = 'track' | 'stare' | 'bow' | 'ride';

/**
 * Hidden tigers. Follow the shaking ground without running, win a staring contest in which the tiger sways and feints, climb on while it bows,
 * and stay on while it bucks. Leaps and near misses win back grip, standing still bores the animal.
 */
export const tiger: ActivityKind = {
  spec: { stareS: 'number', rideS: 'number', bowS: 'number', hide: 'number' },
  create(run) {
    const { kit, def, stage } = run, p = params<P>(def), { cast, body, voice, feel, rng, s } = kit;
    const spotId = kit.content.map.tigers.find((t) => gapTo({ x: def.at[0], z: def.at[1] }, t.at) < 0.5)?.id;
    if (!spotId) throw new Error(`tiger: no hiding place at ${def.at.join(', ')}`);
    const beats = new MilestoneAnnouncer();
    let phase: Phase = 'track', spooks = 0, stare = 0, clock = 0, lungeS = 0, lunged = false, rideT = 0, grip = 100, airS = 0, leapS = 0;
    let buck: { side: -1 | 1; left: number } | null = null, nextBuck = 3.5, idle = 0;
    let leaps = 0, recoveries = 0, gallopS = 0, over = false;
    const den = hide(run, def.at, p.hide);
    const sway: Brain = (a, e) => {
      const m = body.me().position, dx = m.x - e.position.x, dz = m.z - e.position.z, d = Math.hypot(dx, dz) || 1;
      a.face = yawOf(dx, dz);
      if (phase === 'track' || phase === 'bow') return { x: 0, z: 0 };
      const side = Math.sin(clock * 1.9) * 1.1, rush = lungeS > 0.5 ? 7 : lungeS > 0 ? -3.4 : d < 2.6 ? -1.2 : 0;
      return { x: (dx / d) * rush - (dz / d) * side, z: (dz / d) * rush + (dx / d) * side };
    };
    const cat: Actor = cast.add(run.owner, 'tiger', den[0], den[1], { brain: sway, solid: false, courage: 0, tags: ['hidden', `tiger:${spotId}`] });
    cat.gaze = true;
    const tag = (t: string, on: boolean): void => { s.entities.mutate(cat.id, 'script', (e) => { if (on) e.tags.add(t); else e.tags.delete(t); }); };
    // E is answered one tick after it was pressed. By then the activity can be over and the tiger gone.
    const mount = (): void => {
      if (over) return;
      phase = 'ride'; stage.actions = []; tag('hidden', false); tag('bowing', false);
      cat.brain = stand; cat.face = null; cat.gaze = false; body.ride(cat.id);
      notify(run, '호랑이 탑승 성공!', `골드 기준: 매달린 힘 ${def.gold}점 이상 유지`, 'good', 3.4);
      voice.say([[null, line(kit, 'tiger.mount')]], true);
    };
    stage.objective = '발자국을 따라 천천히 다가가기';
    return {
      tick(dt): Outcome | null {
        const me = body.me(), t = cast.state(cat).position, d = Math.hypot(t.x - me.position.x, t.z - me.position.z);
        clock += dt;
        // Once it has shown itself the tiger is marked, so that the camera can find it again.
        stage.markers = phase === 'stare' || phase === 'bow' ? [{ id: 'tiger:here', kind: 'tiger', at: [t.x, t.z], label: '호랑이' }] : [];
        if (phase !== 'ride' && me.vehicle !== null) return { ok: false, reason: 'vehicle' };
        if (phase !== 'ride' && d > LOST) return { ok: false, reason: 'lost' };
        if (phase === 'track') {
          stage.gauge = { label: '땅의 진동', value: clamp(1 - d / (p.hide * 1.6), 0.03, 1), goodWhenHigh: true };
          stage.hint = d < 9.5 ? '낮은 으르렁 소리! 절대 뛰지 말고 C로 살금살금' : d < 14 ? '뛰지 마세요. C를 누르고 걸으면 더 조용합니다' : '게이지가 오르는 쪽으로 걸으세요';
          if (d < Math.min(p.hide * 1.15, 16)) {
            beats.once('track:rustle', () => {
              s.events.emit('footstep', { id: cat.id, surface: 'grass', speed: 3.2 });
              speak(run, null, '풀숲이 낮게 흔들립니다… 무언가 숨을 죽이고 있습니다.', 8);
            });
          }
          if (d < 9.5) {
            beats.once('track:growl', () => {
              s.events.emit('footstep', { id: cat.id, surface: 'grass', speed: 4.5 });
              speak(run, '덤불 속', '그르릉… 낮은 울림이 발끝까지 전해집니다. 절대 뛰지 마세요.', 8);
              notify(run, '덤불 근접!', '호랑이가 코앞에 있습니다 · 천천히 걸으세요', 'info', 2.8);
            });
          }
          if (d < SPOOK_RANGE && d > STARE_RANGE && body.speed() > SPOOK_SPEED) {
            if (++spooks > 2) return { ok: false, reason: 'spooked' };
            const next = hide(run, [t.x, t.z], p.hide * 0.8);
            cast.jump(cat, next[0], next[1]); quip(run, null, 'tiger.spook', 1);
            notify(run, `발소리 감지! (${spooks}/3)`, '호랑이가 다른 덤불로 숨었습니다', 'bad', 2.6);
            beats.reset('track:growl');
          }
          if (d < STARE_RANGE) {
            phase = 'stare'; tag('hidden', false);
            stage.objective = '눈을 피하지 말고 3초 버티기';
            voice.say([[null, line(kit, 'tiger.found')]], true);
          }
        } else if (phase === 'stare') {
          const c = s.camera, look = { x: -Math.sin(c.rotation.y), z: -Math.cos(c.rotation.y) }, vx = t.x - c.position.x, vz = t.z - c.position.z, l = Math.hypot(vx, vz) || 1;
          const seen = (look.x * vx + look.z * vz) / l > VIEW, calm = body.speed() < FLINCH;
          lungeS = Math.max(0, lungeS - dt);
          if (lungeS > 0 && !calm) {
            lungeS = 0; stare = Math.min(stare, p.stareS * 0.15);
            beats.reset('stare:calm');
            quip(run, null, 'tiger.flinch', 1);
          }
          stare = clamp(stare + (seen && calm && d < STARE_RANGE + 1.5 ? dt : -1.5 * dt), 0, p.stareS);
          if (stare >= p.stareS * 0.25) {
            beats.once('stare:eye', () => {
              notify(run, '교감 1단계 · 눈맞춤', '호랑이가 시선을 받아들였습니다', 'info', 2.5);
              speak(run, null, '황금빛 눈동자가 고정됐습니다. 흔들리지 마세요.', 6);
            });
          }
          if (!lunged && stare > p.stareS * 0.55) { lunged = true; lungeS = 0.85; s.events.emit('crowd.startled', { at: { ...t }, radius: 12 }); }
          if (stare >= p.stareS * 0.68 && lungeS <= 0.2) {
            beats.once('stare:calm', () => {
              notify(run, '교감 2단계 · 경계 완화', '위협을 버텨냈습니다! 조금만 더!', 'good', 2.6);
              speak(run, null, '귀를 젖히던 호랑이가 천천히 숨을 고릅니다.', 6);
            });
          }
          stage.gauge = { label: '눈싸움', value: stare / p.stareS, goodWhenHigh: true };
          stage.hint = !seen ? '호랑이를 화면 가운데에 두세요' : !calm ? '움직이지 마세요' : '달려들어도 물러서지 마세요';
          if (d > STARE_RANGE + 6) { phase = 'track'; tag('hidden', true); stare = 0; lunged = false; stage.objective = '다시 다가가기'; }
          if (stare >= p.stareS) {
            phase = 'bow'; idle = p.bowS; tag('bowing', true);
            notify(run, '교감 완료 · 탑승 허가', '지금입니다! 옆으로 다가가 E로 올라타세요!', 'good', 3);
            voice.say([[null, line(kit, 'tiger.bow')]], true);
            stage.objective = '다가가서 올라타기';
          }
        } else if (phase === 'bow') {
          idle -= dt;
          stage.gauge = { label: '기다려 주는 중', value: idle / p.bowS, goodWhenHigh: true }; stage.hint = d > 3 ? '지금입니다. 옆으로 다가가세요' : null;
          stage.actions = [{ id: 'mount', at: [t.x, t.z], radius: 3, text: () => '호랑이에 올라타기', act: mount }];
          if (idle <= 0) { phase = 'stare'; stare = p.stareS * 0.5; tag('bowing', false); stage.actions = []; stage.objective = '다시 눈 맞추기'; quip(run, null, 'tiger.bored', 1); }
        } else {
          if (body.mount?.id !== cat.id) return { ok: false, reason: 'thrown' };
          rideT += dt;
          const c = body.character()!, speed = body.speed();
          airS = c.grounded ? 0 : airS + dt;
          grip -= 1.3 * dt; leapS = Math.max(0, leapS - dt);
          if (airS > 0.75) {
            airS = -9; leaps++;
            if (leapS === 0) grip = Math.min(100, grip + 7);
            leapS = 5;
            notify(run, '호랑이 대도약!', '매달린 힘 +7% 회복 · 캠퍼스가 들썩입니다!', 'good', 2.4);
            quip(run, null, 'tiger.leap', 6);
            s.events.emit('crowd.startled', { at: { ...me.position }, radius: 8 });
          }
          gallopS = speed > 8.5 ? gallopS + dt : 0;
          if (gallopS > 3) {
            beats.once('ride:gallop', () => {
              speak(run, null, '안암의 바람을 가르는 호랑이 질주! 행인들이 길을 엽니다!', 8);
            });
          }
          if (rideT >= p.rideS * 0.5) {
            beats.once('ride:half', () => {
              const scoreNow = Math.round(grip);
              notify(
                run,
                '질주 절반 통과 · 골드 페이스',
                scoreNow >= def.gold ? `현재 ${scoreNow}점 (골드 ${def.gold}점 이상 유지 중!)` : `현재 ${scoreNow}점 · 도약·회피로 ${def.gold}점 노리세요!`,
                scoreNow >= def.gold ? 'good' : 'info',
                3.2,
              );
            });
          }
          if (rideT >= p.rideS * 0.8) {
            beats.once('ride:final', () => {
              const scoreNow = Math.round(grip);
              speak(run, null, scoreNow >= def.gold ? '마지막 스퍼트! 이대로면 완벽한 골드 교감입니다!' : '막판입니다! 크게 도약해서 그립을 끌어올리세요!', 6);
            });
          }
          idle = speed < 2.5 ? idle + dt : 0;
          if (idle > 1.5) grip -= 7 * dt;
          if (buck) {
            const right = s.input.value('moveRight') > 0.5, left = s.input.value('moveLeft') > 0.5, held = buck.side < 0 ? right && !left : left && !right;
            buck.left -= dt;
            if (held) {
              buck = null; grip = Math.min(100, grip + 4); recoveries++;
              if (recoveries === 2 || recoveries === 4) {
                notify(run, `균형 방어 ${recoveries}연속!`, '호랑이가 실력을 인정합니다 · 그립 +4%', 'good', 2.2);
                speak(run, null, '완벽한 균형! 호랑이가 속도를 더 올립니다!', 5);
              }
            }
            else if (buck.left <= 0) { buck = null; grip -= kit.has('cap.saddle') ? 14 : 27; quip(run, null, 'tiger.slip', 3); }
          } else if ((nextBuck -= dt) <= 0) { buck = { side: rng() < 0.5 ? -1 : 1, left: 1.3 - 0.4 * (rideT / p.rideS) }; nextBuck = (4.4 - 1.9 * (rideT / p.rideS)) * (0.7 + 0.6 * rng()); }
          stage.objective = `떨어지지 않기 ${Math.ceil(p.rideS - rideT)}초`;
          stage.gauge = { label: '매달린 힘', value: clamp(grip / 100, 0, 1), goodWhenHigh: true };
          stage.hint = buck ? (buck.side < 0 ? '왼쪽으로 기웁니다! D' : '오른쪽으로 기웁니다! A') : idle > 1 ? '멈추면 심심해합니다. 달리세요' : rideT < 8 ? 'Shift 질주, Space 도약. 높이 뛰면 힘이 돌아옵니다' : null;
          if (grip <= 0) {
            const back = { x: Math.sin(me.yaw) * 260, y: 300, z: Math.cos(me.yaw) * 260 };
            body.dismount(); s.physics.impulse(me.id, back); body.stumble(0.8); kit.hurt(6, 'fall', cat.id);
            return { ok: false, reason: 'thrown' };
          }
          if (rideT >= p.rideS) {
            cast.adopt(cat, 'tamed'); kit.g.collectibles.add(`tiger:${spotId}`); kit.credit(1, 'tiger');
            const n = [...kit.g.collectibles].filter((x) => x.startsWith('tiger:')).length;
            const notes = [
              '길들인 호랑이 1학점',
              `모은 호랑이 ${n}/${kit.content.map.tigers.length}마리`,
              ...(leaps ? [`호랑이 도약 ${leaps}회`] : []),
              ...(recoveries ? [`균형 방어 ${recoveries}회`] : []),
            ];
            const ability = { 3: 'cap.roar', 6: 'cap.saddle', 9: 'cap.stripes', 12: 'cap.collar' }[n];
            if (ability) { kit.g.progress[ability] = 1; notes.push(line(kit, ability)); }
            return { ok: true, score: clamp(grip, 0, 100), bonus: n === 12 ? 50000 : 0, notes };
          }
        }
        return null;
      },
      resolve() {
        if (phase !== 'ride') return;
        for (const m of feel.misses) { void m; grip = Math.min(100, grip + 5); }
      },
      collided(e) { if (phase === 'ride' && e.vehicle === cat.id && e.other !== null && s.entities.get(e.other)?.kind === EntityKind.Ped) { grip -= 9; quip(run, '행인', 'tiger.bump', 4); } },
      dispose() { over = true; if (cat.owner === run.owner && body.mount?.id === cat.id) body.dismount(); },
    };
  },
};
/** A place to hide that can be reached in a straight line from the tracks. */
function hide(run: Run, from: Spot, far: number): Spot {
  const { kit } = run, { world } = kit.s;
  let best: Spot = from, most = -1;
  for (let i = 0; i < 14; i++) {
    const a = kit.rng() * Math.PI * 2, r = far * (0.7 + 0.5 * kit.rng()), q = freeSpot(kit, from[0], from[1], Math.sin(a) * r, Math.cos(a) * r), d = Math.hypot(q[0] - from[0], q[1] - from[1]);
    const g = world.ground(q[0], q[1]);
    if (!g || g.surface === 'water' || world.buildingAt(q[0], q[1]) || g.normal.y < 0.85) continue;
    const road = world.nearestRoad(q[0], q[1], { drivable: true, maxDistance: 8 }), score = d - (road && road.distance < road.width / 2 + 1 ? 8 : 0);
    if (score > most) { most = score; best = q; }
  }
  return best;
}

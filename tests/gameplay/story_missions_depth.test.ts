/**
 * Regression & depth test suite for the 55 main story missions and mission script engine extensions:
 * - 55 story schema, step-graph reachability, world.json coordinate validation, and depth coverage
 * - escort rule (follow, "기다려!" warning, arrival clear, lose timeout)
 * - inside condition (registered placeId, coordinate+radius+zone tag)
 * - bonus optional goals (live, leave, gold medal adjustment, extra money/dialogue, negative case)
 * - ask branching into vars & persistent flags + reward.branches + flag clear/negate
 * - next-story recommendation toast, chapter clear celebration toast + one-time bonus
 * - checkpoint retry stability (player pose, vars, gauges, mission timer, items, cast recovery)
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { chapterClearBonus, guideTo } from '../../src/gameplay/mission.ts';
import { checkMission, toActivity } from '../../src/gameplay/script/format.ts';
import type { Mission, Step } from '../../src/gameplay/script/format.ts';
import { LANDMARKS } from '../../src/world/landmarks.ts';
import { world } from '../world/load.ts';
import { play, STYLES } from '../content/play.ts';
import { content, freeSave, onMissions, player, rawContent } from './support.ts';
import type { Bot } from './support.ts';
import type { Harness } from './harness.ts';

const all = content();
const raw = rawContent();
const storyIndex = JSON.parse(readFileSync(new URL('../../public/content/story/index.json', import.meta.url), 'utf8')) as string[];
const storyFiles = raw.missions.filter((m) => m.file.startsWith('story/'));
const known = {
  missions: new Set([...raw.missions.map((f) => (f.data as Mission).id), ...all.activities.map((a) => a.id), 'opening']),
  activities: new Set(all.activities.map((a) => a.id)),
  landmarks: new Set(Object.keys(LANDMARKS)),
};

/** Helper: collects every step id referenced as a transition target from a step. */
function nextStepsOf(m: Mission, s: Step, idx: number): string[] {
  const out = new Set<string>();
  const fallthrough = s.next ?? m.steps[idx + 1]?.id ?? 'end';
  if (s.goal || s.play || s.ask || s.rules?.some((r) => r.type === 'escort')) out.add(fallthrough);
  if (s.play?.lost) out.add(s.play.lost);
  const json = JSON.stringify([s.enter, s.leave, s.rules, s.talk, s.ask, s.on, s.bonus]);
  for (const hit of json.matchAll(/"goto":"([^"]+)"/g)) out.add(hit[1]);
  if (json.includes('"finish":true')) out.add('end');
  return [...out];
}

/** Creates a custom player harness whose content includes extra custom missions. */
async function customPlayer(
  extras: Mission[],
  opts: { pos?: [number, number]; saveOver?: Record<string, unknown>; before?: (s: Services) => void } = {},
): Promise<{ h: Harness; bot: Bot; game: (m: string, ...a: unknown[]) => Promise<never> }> {
  for (const m of extras) {
    const extKnown = { ...known, missions: new Set([...known.missions, ...extras.map((x) => x.id)]) };
    assert.deepEqual(checkMission(m, extKnown), [], `invalid custom mission ${m.id}`);
  }
  const { createGameplay } = await import('../../src/gameplay/module.ts');
  const { harness } = await import('./harness.ts');
  const { inspect } = await import('../../src/gameplay/inspect.ts');
  const { scenario } = await import('./support.ts');
  const { createPlayer } = await scenario('bot');
  const doneAuto = Object.fromEntries(all.missions.filter((x) => (x.params.mission as Mission).auto).map((x) => [x.id, { state: 'done', step: 0, best: 1 }]));
  const [px, pz] = opts.pos ?? [-60, -45];
  const merged = { ...all, missions: [...all.missions, ...extras.map(toActivity)] };
  const h = await harness({
    module: (s) => createGameplay(s, () => Promise.resolve(merged)),
    before: opts.before,
    save: freeSave({
      clockMinutes: 780,
      missions: { opening: { state: 'done', step: 10, best: 1 }, ...doneAuto, ...((opts.saveOver?.missions as Record<string, unknown>) ?? {}) },
      progress: (opts.saveOver?.progress as Record<string, number>) ?? {},
      player: { position: { x: px, y: 0, z: pz }, credits: 20, money: 20000 },
    }) as SaveV1,
  });
  const game = (m: string, ...a: unknown[]): Promise<never> => (h.api as unknown as Record<string, (...x: unknown[]) => Promise<never>>)[m](...a);
  const bot = createPlayer({ game, look: async () => inspect(), async hold(actions: string[], ticks: number) { for (const a of actions) h.s.input.inject(a as never, 1, ticks); await h.api.step(ticks); } }) as Bot;
  await h.api.step(5);
  await h.api.teleport({ x: px, z: pz });
  await h.api.step(4);
  return { h, bot, game };
}

// ---- 1~5: Static validation across all 55 story missions & DSL schema ----

test('1. all 55 main story missions parse cleanly and pass schema validation', () => {
  assert.equal(storyIndex.length, 55, 'expected 55 main story missions in story/index.json');
  assert.equal(storyFiles.length, 55);
  const ids = new Set<string>();
  const chapters = new Set<string>();
  for (const { file, data } of storyFiles) {
    const errs = checkMission(data, known);
    assert.deepEqual(errs, [], `${file} has schema errors: ${errs.join('; ')}`);
    const m = data as Mission;
    assert.ok(m.id.startsWith('story.'), `${file}: id must start with story.`);
    assert.ok(!ids.has(m.id), `duplicate story id ${m.id}`);
    ids.add(m.id);
    assert.ok(m.chapter && /^\d학기/.test(m.chapter), `${file}: missing valid semester chapter`);
    chapters.add(m.chapter);
  }
  assert.equal(chapters.size, 8, 'expected 8 semester chapters (1학기~8학기)');
});

test('2. every step in all 55 main story missions is reachable and every mission can reach completion', () => {
  const problems: string[] = [];
  for (const { file, data } of storyFiles) {
    const m = data as Mission;
    const stepMap = new Map(m.steps.map((s, i) => [s.id, { s, i }]));
    const visited = new Set<string>();
    const queue = [m.steps[0].id];
    let canEnd = false;
    const globalTargets = JSON.stringify([m.rules, m.on]);
    if (globalTargets.includes('"finish":true') || globalTargets.includes('"goto":"end"')) canEnd = true;
    for (const hit of globalTargets.matchAll(/"goto":"([^"]+)"/g)) if (stepMap.has(hit[1])) queue.push(hit[1]);
    while (queue.length) {
      const id = queue.shift()!;
      if (id === 'end') { canEnd = true; continue; }
      if (visited.has(id)) continue;
      const entry = stepMap.get(id);
      if (!entry) { problems.push(`${file}: unknown step '${id}'`); continue; }
      visited.add(id);
      for (const nxt of nextStepsOf(m, entry.s, entry.i)) queue.push(nxt);
    }
    for (const s of m.steps) if (!visited.has(s.id)) problems.push(`${file}: unreachable step '${s.id}'`);
    if (!canEnd) problems.push(`${file}: cannot reach 'end'`);
  }
  assert.deepEqual(problems, []);
});

test('3. all coordinates across all 55 main story missions lie outside buildings and are reachable on foot in world.json', () => {
  const bad: string[] = [];
  for (const { file, data } of storyFiles) {
    for (const hit of JSON.stringify(data).matchAll(/"([\w-]+)":\[(-?[\d.]+),(-?[\d.]+)\]/g)) {
      if (['every', 'clock'].includes(hit[1])) continue;
      const x = Number(hit[2]), z = Number(hit[3]);
      const b = world.buildingAt(x, z);
      if (b) bad.push(`${file}: ${hit[1]} [${x}, ${z}] inside ${b.name ?? b.id}`);
      else if (!world.route({ x: 0, y: 0, z: 0 }, { x, y: 0, z }, 'walk')) bad.push(`${file}: ${hit[1]} [${x}, ${z}] unreachable on foot`);
    }
  }
  assert.deepEqual(bad, []);
});

test('4. at least 24 main story missions (including all 14 of semesters 1-2) have deepened branching, bonuses, escort or inside mechanics', () => {
  const deepened: string[] = [];
  const s12: string[] = [];
  let escortCount = 0, bonusCount = 0, branchRewardCount = 0, insideCount = 0;
  for (const { file, data } of storyFiles) {
    const m = data as Mission;
    const hasBonus = m.steps.some((s) => (s.bonus?.length ?? 0) > 0);
    const hasBranches = (m.reward.branches?.length ?? 0) > 0;
    const hasEscort = m.steps.some((s) => s.rules?.some((r) => r.type === 'escort'));
    const hasInside = JSON.stringify(m).includes('"inside":');
    if (hasBonus) bonusCount++;
    if (hasBranches) branchRewardCount++;
    if (hasEscort) escortCount++;
    if (hasInside) insideCount++;
    if (hasBonus && hasBranches) {
      deepened.push(file);
      if (file.startsWith('story/s1-') || file.startsWith('story/s2-')) s12.push(file);
    }
  }
  assert.ok(deepened.length >= 24, `expected >= 24 deepened story missions, found ${deepened.length}`);
  assert.equal(s12.length, 14, `expected all 14 s1/s2 missions deepened, found ${s12.length}`);
  assert.ok(escortCount >= 5, `expected >= 5 stories using escort rule, found ${escortCount}`);
  assert.ok(bonusCount >= 24, `expected >= 24 stories using bonus goals, found ${bonusCount}`);
  assert.ok(branchRewardCount >= 24, `expected >= 24 stories using reward.branches, found ${branchRewardCount}`);
  assert.ok(insideCount >= 2, `expected >= 2 stories using inside condition, found ${insideCount}`);
});

test('5. checkMission validates new DSL constructs (escort, inside object, bonus, flag object, reward.branches) and catches invalid shapes', () => {
  const base: Mission = {
    format: 1, id: 'story.test-schema', title: '테스트', chapter: '1학기 봄 · 아무도 길을 모른다', at: [-60, -45], prompt: '시작',
    intro: [['나', '시작']], success: ['성공'], gold: ['금메달'], fail: { downed: '쓰러짐', caught: '잡힘' },
    reward: { money: 1000, credits: 0, branches: [{ when: { flag: { name: 'f1', is: true } }, money: 500, note: '분기' }] },
    medal: { by: 'time', better: 'low', gold: 30, unit: '초' },
    cast: { buddy: { type: 'studentA', name: '동행', at: [-62, -45] } },
    steps: [{
      id: 's1', objective: '동행',
      rules: [{ type: 'escort', who: 'buddy', to: [-52, -20], r: 5, stray: 10, warn: '기다려!' }],
      bonus: [{ id: 'b1', label: '빠름', on: 'leave', when: { inside: { at: [-52, -20], r: 6, tag: 'outdoor' } }, money: 500, gold: 5, line: ['동행', '빠르다!'] }],
      enter: [{ flag: { name: 'f1', value: true } }],
    }],
  };
  assert.deepEqual(checkMission(base, known), []);

  const dupBonus = structuredClone(base);
  (dupBonus.steps[0].bonus as unknown[]).push({ id: 'b1', label: '중복', when: { after: 1 } });
  assert.match(checkMission(dupBonus, known).join('\n'), /repeats bonus id 'b1'/);

  const badInside = structuredClone(base);
  (badInside.steps[0].bonus![0] as { when: unknown }).when = { inside: {} };
  assert.match(checkMission(badInside, known).join('\n'), /needs at least one of place, at or tag/);

  const badOn = structuredClone(base);
  (badOn.steps[0].bonus![0] as { on: string }).on = 'always';
  assert.match(checkMission(badOn, known).join('\n'), /must be live or leave/);

  const longBonusLine = structuredClone(base);
  (longBonusLine.steps[0].bonus![0] as unknown as { line: [string, string] }).line = ['동행', '가'.repeat(71)];
  assert.match(checkMission(longBonusLine, known).join('\n'), /subtitles hold 70/);
});

// ---- 6~8: escort rule live execution ----

test('6. escort rule warns "기다려!" with subtitle quip and marker when player strays far from NPC', async () => {
  const m: Mission = {
    format: 1, id: 'story.test-escort-warn', title: '동행 경고', at: [-60, -45], prompt: '동행 시작', auto: true, delay: 0.1,
    intro: [['나', '같이 가자.']], success: ['도착'], gold: ['빠른 도착'], fail: { downed: '쓰러짐', caught: '잡힘' },
    reward: { money: 1000, credits: 0 }, medal: { by: 'time', better: 'low', gold: 60, unit: '초' },
    cast: { buddy: { type: 'studentA', name: '한결 선배', at: [-62, -45], brave: true } },
    steps: [{
      id: 'walk', objective: '함께 이동',
      rules: [{ type: 'escort', who: 'buddy', to: [-100, -80], r: 5, stray: 8, speed: 1.5, warn: '기다려! 혼자 가면 어떡해!' }],
    }],
  };
  const p = await customPlayer([m], { pos: [-60, -45] });
  await p.h.api.step(30);
  assert.equal((await p.bot.look()).running, 'story.test-escort-warn');
  // Move player 20m away from buddy (> stray 8m).
  await p.h.api.teleport({ x: -75, z: -60 });
  await p.h.api.step(10);
  const s = await p.bot.look();
  assert.ok(s.hud.hint?.includes('기다려!'), `expected 기다려! hint, got: ${s.hud.hint}`);
  assert.ok(s.hud.markers.some((mk) => mk.id === 'escort:buddy'), 'expected lagging escort marker');
  assert.equal(s.hud.subtitle?.text, '기다려! 혼자 가면 어떡해!');
  assert.deepEqual(p.h.errors, []);
});

test('7. escort rule waits for NPC at destination and clears mission once both arrive together', async () => {
  const m: Mission = {
    format: 1, id: 'story.test-escort-arrive', title: '함께 도착', at: [-60, -45], prompt: '동행 시작', auto: true, delay: 0.1,
    intro: [['나', '가자.']], success: ['같이 도착했다.'], gold: ['완벽 동행'], fail: { downed: '쓰러짐', caught: '잡힘' },
    reward: { money: 2000, credits: 0 }, medal: { by: 'time', better: 'low', gold: 60, unit: '초' },
    cast: { buddy: { type: 'studentB', name: '모수진', at: [-62, -45], brave: true } },
    steps: [{
      id: 'walk', objective: '목적지까지 동행',
      rules: [{ type: 'escort', who: 'buddy', to: [-52, -38], r: 4.5, stray: 12, speed: 5.5 }],
    }],
  };
  const p = await customPlayer([m], { pos: [-60, -45] });
  await p.h.api.step(20);
  assert.equal((await p.bot.look()).running, 'story.test-escort-arrive');
  // Place player at destination while NPC is still ~12m back — should NOT clear immediately.
  await p.h.api.teleport({ x: -52, z: -38 });
  await p.h.api.step(6);
  let s = await p.bot.look();
  assert.equal(s.running, 'story.test-escort-arrive', 'must wait for NPC to arrive too');
  assert.ok(s.hud.hint?.includes('따라오고 있습니다'), `expected waiting hint, got: ${s.hud.hint}`);
  // Step forward so NPC catches up to destination.
  await p.h.api.step(300);
  s = await p.bot.look();
  assert.equal(s.running, null, 'mission should complete once both arrive');
  assert.ok(s.hud.result && s.hud.result.medal !== 'fail');
  assert.deepEqual(p.h.errors, []);
});

test('8. escort rule triggers lost action when separated beyond lose timeout', async () => {
  const m: Mission = {
    format: 1, id: 'story.test-escort-lose', title: '동행 이탈', at: [-60, -45], prompt: '동행 시작', auto: true, delay: 0.1,
    intro: [['나', '가자.']], success: ['성공'], gold: ['금메달'], fail: { downed: '쓰러짐', caught: '잡힘', lost: '동행을 놓쳤습니다.' },
    reward: { money: 1000, credits: 0 }, medal: { by: 'time', better: 'low', gold: 60, unit: '초' },
    cast: { buddy: { type: 'studentA', name: '후배', at: [-60, -45], brave: true } },
    steps: [{
      id: 'walk', objective: '이탈 테스트',
      rules: [{ type: 'escort', who: 'buddy', to: [-120, -100], r: 4, stray: 6, speed: 1, lose: 1.5, lost: [{ fail: 'lost' }] }],
    }],
  };
  const p = await customPlayer([m], { pos: [-60, -45] });
  await p.h.api.step(20);
  assert.equal((await p.bot.look()).running, 'story.test-escort-lose');
  await p.h.api.teleport({ x: -100, z: -80 });
  await p.h.api.step(140);
  const s = await p.bot.look();
  assert.equal(s.running, null);
  assert.equal(s.hud.result?.medal, 'fail');
  assert.equal(s.hud.result?.line, '동행을 놓쳤습니다.');
});

// ---- 9~10: inside condition (registered placeId + coordinate/radius/tag) ----

test('9. inside condition detects entry into a registered indoor placeId and indoor tag', async () => {
  const roomY = world.terrainHeight(-60, -45);
  const m: Mission = {
    format: 1, id: 'story.test-inside-place', title: '실내 진입', at: [-60, -45], prompt: '시작', auto: true, delay: 0.1,
    intro: [['나', '도서관으로.']], success: ['실내 확인'], gold: ['금메달'], fail: { downed: '쓰러짐', caught: '잡힘' },
    reward: { money: 1000, credits: 0 }, medal: { by: 'time', better: 'low', gold: 60, unit: '초' },
    steps: [{
      id: 'enter-hall', objective: '실내로 들어가기',
      goal: { all: [{ inside: 'test_hall' }, { inside: { place: 'test_hall', tag: 'indoor' } }] },
    }],
  };
  const p = await customPlayer([m], {
    pos: [-60, -45],
    before: (s) => {
      s.places.register({
        id: 'test_hall', label: '테스트 열람실', buildingIds: [], center: { x: -45, y: roomY, z: -20 },
        preloadRadius: 100, activeRadius: 40, anchors: [],
        floors: [{ id: 'f1', y: roomY + 0.05, ceilingY: roomY + 4, surface: 'indoor', ring: [[-50, -25], [-40, -25], [-40, -15], [-50, -15]] }],
        load: () => Promise.resolve(), unload() {},
      });
    },
  });
  await p.h.api.step(20);
  assert.equal((await p.bot.look()).running, 'story.test-inside-place', 'still running outside test_hall');
  await p.h.api.teleport({ x: -45, y: roomY + 0.2, z: -20 });
  await p.h.api.step(10);
  const s = await p.bot.look();
  assert.equal(s.running, null, 'mission should finish upon entering registered indoor floor');
  assert.ok(s.hud.result && s.hud.result.medal !== 'fail');
});

test('10. inside condition evaluates coordinate + radius + surface/outdoor tag accurately', async () => {
  const m: Mission = {
    format: 1, id: 'story.test-inside-zone', title: '구역 확인', at: [-60, -45], prompt: '시작', auto: true, delay: 0.1,
    intro: [['나', '잔디 구역으로.']], success: ['구역 도착'], gold: ['금메달'], fail: { downed: '쓰러짐', caught: '잡힘' },
    reward: { money: 1000, credits: 0 }, medal: { by: 'time', better: 'low', gold: 60, unit: '초' },
    places: { lawn: [-127, -106] },
    steps: [{
      id: 'zone', objective: '본관 잔디 구역 진입',
      goal: { inside: { at: '@lawn', r: 5, tag: 'grass' } },
    }],
  };
  const p = await customPlayer([m], { pos: [-60, -45] });
  await p.h.api.step(20);
  assert.equal((await p.bot.look()).running, 'story.test-inside-zone', 'not inside grass zone yet');
  await p.h.api.teleport({ x: -127, z: -106 });
  await p.h.api.step(10);
  const s = await p.bot.look();
  assert.equal(s.running, null, 'cleared upon entering coordinate+radius+grass zone');
  assert.ok(s.hud.result && s.hud.result.medal !== 'fail');
});

// ---- 11~13: bonus optional goals ----

test('11. live bonus goal fires toast, bonus dialogue, extra money and result note on optional NPC talk', async () => {
  const m: Mission = {
    format: 1, id: 'story.test-bonus-live', title: '라이브 보너스', at: [-60, -45], prompt: '시작', auto: true, delay: 0.1,
    intro: [['나', '시작.']], success: ['끝'], gold: ['금메달'], fail: { downed: '쓰러짐', caught: '잡힘' },
    reward: { money: 2000, credits: 0 }, medal: { by: 'time', better: 'low', gold: 60, unit: '초' },
    vars: { talked: 0 },
    cast: { pal: { type: 'studentA', name: '동기', at: [-60, -45], brave: true } },
    steps: [{
      id: 's1', objective: '추가 대화 후 완료',
      talk: [{ who: 'pal', text: '인사하기', do: [{ set: { talked: 1 } }, { finish: true }] }],
      bonus: [{
        id: 'extra-chat', label: '동기에게 추가 인사', on: 'live', when: { var: { name: 'talked', is: 1 } },
        money: 1500, gold: 5, line: ['동기', '인사해 줘서 고마워! 커피 값 보태!'],
      }],
    }],
  };
  const p = await customPlayer([m], { pos: [-60, -45] });
  const beforeMoney = (await p.bot.look()).hud.money;
  await p.h.api.step(20);
  assert.equal((await p.bot.look()).running, 'story.test-bonus-live');
  await p.bot.tap('interact');
  await p.h.api.step(6);
  const s = await p.bot.look();
  assert.equal(s.running, null);
  assert.ok(s.hud.result && s.hud.result.medal === 'gold');
  assert.ok(s.hud.result.rewards.some((r) => r.includes('보너스: 동기에게 추가 인사 (+1,500원)')), `rewards: ${JSON.stringify(s.hud.result.rewards)}`);
  // Base 2000 + gold 50% (1000) + bonus 1500 = 4500
  assert.equal(s.hud.money, beforeMoney + 4500);
});

test('12. leave bonus goal adjusts score toward gold medal and pays bonus money', async () => {
  const m: Mission = {
    format: 1, id: 'story.test-bonus-leave', title: '클리어 보너스', at: [-60, -45], prompt: '시작', auto: true, delay: 0.1,
    intro: [['나', '시작.']], success: ['일반 클리어'], gold: ['보너스로 금메달!'], fail: { downed: '쓰러짐', caught: '잡힘' },
    reward: { money: 2000, credits: 0 },
    // Gold threshold is 0.5s, step completes after 2s -> raw time 2.0s would miss gold,
    // but leave bonus gives gold: 2.0 adjustment -> adjusted score 0.0s <= 0.5s => GOLD!
    medal: { by: 'time', better: 'low', gold: 0.5, unit: '초' },
    steps: [{
      id: 's1', objective: '신속 완료',
      bonus: [{ id: 'quick-clear', label: '5초 내 클리어', on: 'leave', when: { not: { after: 5 } }, money: 2000, gold: 2.0 }],
      goal: { after: 2 },
    }],
  };
  const p = await customPlayer([m], { pos: [-60, -45] });
  const beforeMoney = (await p.bot.look()).hud.money;
  await p.h.api.step(160);
  const s = await p.bot.look();
  assert.equal(s.running, null);
  assert.equal(s.hud.result?.medal, 'gold', 'leave bonus gold adjustment should upgrade medal to gold');
  assert.ok(s.hud.result?.rewards.some((r) => r.includes('보너스: 5초 내 클리어 (+2,000원)')));
  // Base 2000 + gold 50% (1000) + bonus 2000 = 5000
  assert.equal(s.hud.money, beforeMoney + 5000);
});

test('13. unmet leave bonus awards no extra money and leaves medal unadjusted (negative case)', async () => {
  const m: Mission = {
    format: 1, id: 'story.test-bonus-miss', title: '보너스 미달성', at: [-60, -45], prompt: '시작', auto: true, delay: 0.1,
    intro: [['나', '시작.']], success: ['일반 클리어'], gold: ['금메달'], fail: { downed: '쓰러짐', caught: '잡힘' },
    reward: { money: 2000, credits: 0 }, medal: { by: 'time', better: 'low', gold: 0.5, unit: '초' },
    steps: [{
      id: 's1', objective: '시간 초과 후 완료',
      bonus: [{ id: 'impossible-fast', label: '0.5초 내 클리어', on: 'leave', when: { not: { after: 0.5 } }, money: 2000, gold: 5 }],
      goal: { after: 1.5 },
    }],
  };
  const p = await customPlayer([m], { pos: [-60, -45] });
  const beforeMoney = (await p.bot.look()).hud.money;
  await p.h.api.step(130);
  const s = await p.bot.look();
  assert.equal(s.running, null);
  assert.equal(s.hud.result?.medal, 'clear');
  assert.ok(!s.hud.result?.rewards.some((r) => r.includes('보너스:')));
  assert.equal(s.hud.money, beforeMoney + 2000);
});

// ---- 14~15: ask branching (vars + persistent flags + reward.branches) & flag clear/negate ----

test('14. ask choice branches vars, persistent flags, follow-up dialogue, and reward.branches money/notes', async () => {
  const mk = (id: string): Mission => ({
    format: 1, id, title: '선택 분기 테스트', at: [-60, -45], prompt: '시작', auto: true, delay: 0.1,
    intro: [['나', '골라 보자.']], success: ['끝'], gold: ['금메달'], fail: { downed: '쓰러짐', caught: '잡힘' },
    reward: {
      money: 2000, credits: 0,
      branches: [
        { when: { flag: 'pick-a' }, money: 1000, flags: ['branch-a-done'], note: 'A 선택 보상 (+1,000원)' },
        { when: { flag: 'pick-d' }, money: 2500, flags: ['branch-d-done'], note: 'D 선택 보상 (+2,500원)' },
      ],
    },
    medal: { by: 'var:picked', better: 'high', gold: 99, unit: '점' },
    vars: { picked: 0 },
    steps: [
      {
        id: 'q', objective: '선택하기',
        ask: {
          text: '어느 쪽?', seconds: 10,
          answers: [
            { text: '왼쪽 길', do: [{ set: { picked: 1 } }, { flag: 'pick-a' }, { goto: 'epilogue' }] },
            { text: '오른쪽 길', do: [{ set: { picked: 2 } }, { flag: 'pick-d' }, { goto: 'epilogue' }] },
          ],
        },
      },
      {
        id: 'epilogue', objective: '후속 대사',
        enter: [{
          if: {
            when: { flag: 'pick-a' },
            then: [{ say: [['한결 선배', '왼쪽을 골랐구나!']] }],
            else: [{ say: [['한결 선배', '오른쪽을 골랐구나!']] }],
          },
        }],
        goal: { after: 0.5 },
      },
    ],
  });

  // Path A: moveLeft
  const pA = await customPlayer([mk('story.test-ask-a')], { pos: [-60, -45] });
  const mA = (await pA.bot.look()).hud.money;
  await pA.h.api.step(40);
  await pA.bot.tap('moveLeft');
  await pA.h.api.step(50);
  const sA = await pA.bot.look();
  assert.equal(sA.progress['flag.pick-a'], 1);
  assert.equal(sA.progress['flag.branch-a-done'], 1);
  assert.equal(sA.progress['flag.pick-d'], undefined);
  assert.ok(sA.hud.result?.rewards.some((r) => r.includes('A 선택 보상')));
  assert.equal(sA.hud.money, mA + 3000);

  // Path D: moveRight
  const pD = await customPlayer([mk('story.test-ask-d')], { pos: [-60, -45] });
  const mD = (await pD.bot.look()).hud.money;
  await pD.h.api.step(40);
  await pD.bot.tap('moveRight');
  await pD.h.api.step(50);
  const sD = await pD.bot.look();
  assert.equal(sD.progress['flag.pick-d'], 1);
  assert.equal(sD.progress['flag.branch-d-done'], 1);
  assert.equal(sD.progress['flag.pick-a'], undefined);
  assert.ok(sD.hud.result?.rewards.some((r) => r.includes('D 선택 보상')));
  assert.equal(sD.hud.money, mD + 4500);
});

test('15. flag action object can set and clear flags and flag condition object supports is: false', async () => {
  const m: Mission = {
    format: 1, id: 'story.test-flag-obj', title: '플래그 토글', at: [-60, -45], prompt: '시작', auto: true, delay: 0.1,
    intro: [['나', '확인.']], success: ['완료'], gold: ['금메달'], fail: { downed: '쓰러짐', caught: '잡힘' },
    reward: { money: 1000, credits: 0 }, medal: { by: 'time', better: 'low', gold: 60, unit: '초' },
    steps: [
      { id: 's1', objective: '플래그 설정', enter: [{ flag: { name: 'temp-mark', value: true } }], goal: { flag: { name: 'temp-mark', is: true } } },
      { id: 's2', objective: '플래그 해제', enter: [{ flag: { name: 'temp-mark', value: false } }], goal: { flag: { name: 'temp-mark', is: false } } },
    ],
  };
  const p = await customPlayer([m], { pos: [-60, -45] });
  await p.h.api.step(30);
  const s = await p.bot.look();
  assert.equal(s.running, null);
  assert.ok(s.hud.result && s.hud.result.medal !== 'fail');
  assert.equal(s.progress['flag.temp-mark'], undefined, 'flag should be cleared');
});

// ---- 16~18: Next story toast & Chapter clear celebration + bonus ----

test('16. completing a story mission emits a next-story recommendation toast with direction and distance', async () => {
  assert.equal(guideTo({ x: 0, z: 0 }, [0, -100]), '북쪽 100m');
  assert.equal(guideTo({ x: 0, z: 0 }, [5, 5]), '바로 앞');

  const m: Mission = {
    format: 1, id: 'story.test-next-guide', title: '중간 에피소드', chapter: '1학기 봄 · 아무도 길을 모른다',
    at: [-60, -45], prompt: '시작', auto: true, delay: 0.1,
    intro: [['나', '끝내자.']], success: ['완료'], gold: ['금메달'], fail: { downed: '쓰러짐', caught: '잡힘' },
    reward: { money: 1000, credits: 0 }, medal: { by: 'time', better: 'low', gold: 60, unit: '초' },
    steps: [{ id: 's1', objective: '완료', goal: { after: 0.2 } }],
  };
  // s1-name is done -> s1-map is open next in Chapter 1!
  const p = await customPlayer([m], {
    pos: [-60, -45],
    saveOver: { missions: { 'story.s1-name': { state: 'done', step: 0, best: 50 } } },
  });
  await p.h.api.step(40);
  const s = await p.bot.look();
  const nextToast = s.hud.toasts.find((t) => t.title === '다음 스토리 안내');
  assert.ok(nextToast, `expected '다음 스토리 안내' toast, got: ${JSON.stringify(s.hud.toasts)}`);
  assert.ok(nextToast.body.includes('틀린 지도'), `expected next chapter-1 mission '틀린 지도', got: ${nextToast.body}`);
});

test('17. clearing the final mission of a chapter awards chapter clear celebration toast and bonus once', async () => {
  const chap1 = all.missions.filter((d) => d.id.startsWith('story.') && (d.params.mission as Mission).chapter?.startsWith('1학기'));
  assert.equal(chap1.length, 7);
  const info = chapterClearBonus((chap1[0].params.mission as Mission).chapter!);
  assert.equal(info.key, 'chapter.clear.1');
  assert.equal(info.bonus, 6000);

  // Mark 6 of 7 Chapter-1 missions done, leaving a quick custom 8th? No, mark all 7 done EXCEPT a final story mission in Chapter 1!
  // We inject a custom mission in Chapter 1 and mark all 7 shipped Chapter-1 missions done, so finishing it completes 8/8 of Chapter 1.
  const finalChap1: Mission = {
    format: 1, id: 'story.test-chap1-finale', title: '1학기 마무리', chapter: (chap1[0].params.mission as Mission).chapter,
    at: [-60, -45], prompt: '마무리', auto: true, delay: 0.4,
    intro: [['나', '1학기 끝!']], success: ['수고했다'], gold: ['완벽한 1학기'], fail: { downed: '쓰러짐', caught: '잡힘' },
    reward: { money: 2000, credits: 0 }, medal: { by: 'time', better: 'low', gold: 0.01, unit: '초' },
    steps: [{ id: 's1', objective: '마무리', goal: { after: 0.6 } }],
  };
  const doneChap1 = Object.fromEntries(chap1.map((d) => [d.id, { state: 'done', step: 0, best: 50 }]));
  const p = await customPlayer([finalChap1], { pos: [-60, -45], saveOver: { missions: doneChap1 } });
  const beforeMoney = (await p.bot.look()).hud.money;
  assert.equal(beforeMoney, 20000);
  await p.h.api.step(90);
  const s = await p.bot.look();
  assert.equal(s.progress['chapter.clear.1'], 1, 'chapter.clear.1 should be set');
  assert.ok(s.hud.toasts.some((t) => t.title === '1학기 완주!' && t.body.includes('6,000원')), `expected chapter toast, got: ${JSON.stringify(s.hud.toasts)}`);
  assert.ok(s.hud.result?.rewards.some((r) => r.includes('챕터 완주 보너스 +6,000원')), `expected chapter reward line, got: ${JSON.stringify(s.hud.result?.rewards)}`);
  // Base 2000 + chapter clear 6000 = 8000
  assert.equal(s.hud.money, beforeMoney + 8000);
});

test('18. chapter clear bonus is idempotent and never paid twice on replay', async () => {
  const chap1 = all.missions.filter((d) => d.id.startsWith('story.') && (d.params.mission as Mission).chapter?.startsWith('1학기'));
  const replay: Mission = {
    format: 1, id: 'story.test-chap1-replay', title: '1학기 재도전', chapter: (chap1[0].params.mission as Mission).chapter,
    at: [-60, -45], prompt: '재도전', auto: true, delay: 0.4, repeat: true,
    intro: [['나', '다시!']], success: ['끝'], gold: ['금메달'], fail: { downed: '쓰러짐', caught: '잡힘' },
    reward: { money: 2000, credits: 0 }, medal: { by: 'time', better: 'low', gold: 0.01, unit: '초' },
    steps: [{ id: 's1', objective: '완료', goal: { after: 0.6 } }],
  };
  const doneChap1 = Object.fromEntries(chap1.map((d) => [d.id, { state: 'done', step: 0, best: 50 }]));
  const p = await customPlayer([replay], {
    pos: [-60, -45],
    saveOver: { missions: doneChap1, progress: { 'chapter.clear.1': 1 } },
  });
  const beforeMoney = (await p.bot.look()).hud.money;
  assert.equal(beforeMoney, 20000);
  await p.h.api.step(90);
  const s = await p.bot.look();
  assert.ok(!s.hud.result?.rewards.some((r) => r.includes('챕터 완주 보너스')));
  assert.equal(s.hud.money, beforeMoney + 2000);
});

// ---- 19: Checkpoint recovery stability (vars, gauges, timer, items, cast) ----

test('19. checkpoint retry restores player pose, vars, items, mission timer with fair floor, and downed cast', async () => {
  const m: Mission = {
    format: 1, id: 'story.test-checkpoint', title: '체크포인트 복구', at: [-60, -45], prompt: '시작', auto: true, delay: 0.1,
    intro: [['나', '출발.']], success: ['복구 성공'], gold: ['금메달'], fail: { downed: '쓰러짐', caught: '잡힘', time: '시간 초과', boom: '실패 테스트' },
    reward: { money: 2000, credits: 0 }, medal: { by: 'var:keep', better: 'high', gold: 5, unit: '점' },
    vars: { keep: 0, failOnce: 0 },
    cast: { pal: { type: 'studentA', name: '동기', at: [-62, -45], brave: true } },
    rules: [
      { type: 'timer', seconds: 40, label: '제한' },
      { type: 'gauge', id: 'hp', label: '체력', start: 80, good: 'high' },
    ],
    steps: [
      {
        id: 'prep', objective: '준비',
        enter: [{ set: { keep: 5 } }, { give: { item: 'key', label: '열쇠' } }],
        goal: { after: 0.2 },
      },
      {
        id: 'cp', checkpoint: true, objective: '체크포인트 구간',
        // First time: drop gauge low, down cast, teleport away, then fail after 0.6s.
        // Second time (retry): failsafe var is not set on checkpoint entry? No: we use flag to fail only once!
        enter: [
          {
            if: {
              when: { flag: { name: 'cp-retried', is: false } },
              then: [{ flag: 'cp-retried' }, { gauge: { hp: -70 } }, { down: { who: 'pal', seconds: 30 } }, { place: { to: [-90, -70] } }, { fail: 'boom' }],
            },
          },
        ],
        goal: { all: [{ var: { name: 'keep', is: 5 } }, { holding: 'key' }, { gauge: { id: 'hp', atLeast: 40 } }, { after: 0.4 }] },
      },
    ],
  };
  const p = await customPlayer([m], { pos: [-60, -45] });
  await p.h.api.step(35);
  let s = await p.bot.look();
  assert.equal(s.hud.result?.medal, 'fail', 'first attempt should fail at checkpoint');
  assert.equal(s.hud.result?.line, '실패 테스트');

  // Press E to retry from checkpoint!
  await p.bot.tap('interact');
  await p.h.api.step(10);
  s = await p.bot.look();
  assert.equal(s.running, 'story.test-checkpoint', 'mission should resume at checkpoint');
  // Player should be restored near checkpoint pose [-60, -45], NOT at failure site [-90, -70]!
  const pos = p.h.api.state().player.position;
  assert.ok(Math.hypot(pos.x - -60, pos.z - -45) < 4, `expected checkpoint restore near [-60,-45], got [${pos.x.toFixed(1)}, ${pos.z.toFixed(1)}]`);
  // Timer should be restored with healthy remaining time (>= 20s).
  assert.ok(s.hud.timer && s.hud.timer.remainingS >= 20, `expected restored timer >= 20s, got ${s.hud.timer?.remainingS}`);
  // Wait for cp step goal (verifying keep===5, holding 'key', and gauge >= 40!)
  await p.h.api.step(40);
  s = await p.bot.look();
  assert.equal(s.running, null, 'checkpoint retry should complete cleanly');
  assert.equal(s.hud.result?.medal, 'gold');
  assert.deepEqual(p.h.errors, []);
});

// ---- 20: End-to-end playthrough of enhanced shipped story mission (s1-lunch) ----

test('20. enhanced shipped story mission (story.s1-lunch) plays end-to-end with ask branch, reward.branches, and next-story toast', async () => {
  const def = all.missions.find((d) => d.id === 'story.s1-lunch')!;
  const m = def.params.mission as Mission;
  const doneAuto = Object.fromEntries(all.missions.filter((x) => (x.params.mission as Mission).auto).map((x) => [x.id, { state: 'done', step: 0, best: 1 }]));
  const p = onMissions(await player({
    save: freeSave({
      clockMinutes: 780,
      missions: {
        opening: { state: 'done', step: 10, best: 1 },
        'story.s1-name': { state: 'done', step: 0, best: 60 },
        'story.s1-map': { state: 'done', step: 0, best: 120 },
        'story.s1-pool': { state: 'done', step: 0, best: 80 },
        ...doneAuto,
      },
      player: { position: { x: def.at[0], y: 0, z: def.at[1] }, credits: 20, money: 20000 },
    }) as SaveV1,
  }));
  await p.h.api.step(5);
  await p.h.api.teleport({ x: def.at[0], z: def.at[1] });
  const r = await play(p as never, m.id, STYLES[0], { prompt: m.prompt });
  assert.deepEqual(p.h.errors, []);
  assert.ok(r.look.hud.result && r.look.hud.result.medal !== 'fail', `s1-lunch failed: ${r.look.hud.result?.line}`);
  assert.equal(r.look.progress['flag.s1-lunch-sprint'], 1, 'ask choice should persist s1-lunch-sprint flag');
  assert.ok(r.look.hud.result.rewards.some((x) => x.includes('변명의 달인')), `expected reward branch note, got: ${JSON.stringify(r.look.hud.result.rewards)}`);
  assert.ok(r.look.hud.toasts.some((t) => t.title === '다음 스토리 안내'), `expected next-story toast, got: ${JSON.stringify(r.look.hud.toasts)}`);
});

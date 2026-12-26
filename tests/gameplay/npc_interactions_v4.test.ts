/**
 * NPC dialogue V4: the hidden golden tigers, the drift zones, the finished quiz, the highest title of the codex, the lanterns over the lanes,
 * the sports grounds and the street events.
 * Checked: the words, their facts against the modules that own them, that nobody gives away a tiger, when somebody recognises the player,
 * damaged saves, when a line fits, and that callers without deedsV4 get exactly what they got before.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { ROLES } from '../../src/actors/npc_roles.ts';
import type { Role } from '../../src/actors/npc_roles.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import {
  COMBO_FULL_S, COMBO_GAP_S, COMPLETE_KEY, COMPLETE_TITLE as DRIFT_TITLE, DRIFT_ZONES, MAX_MULTIPLIER, MAX_SCORE, MAX_STARS, recordKey, TOTAL_STARS, ZONE_COUNT,
} from '../../src/gameplay/anam_drift_zones/catalog.ts';
import type { DriftZone } from '../../src/gameplay/anam_drift_zones/catalog.ts';
import { multiplierOf } from '../../src/gameplay/anam_drift_zones/meter.ts';
import { CODEX_CATEGORIES, CODEX_COUNT, CODEX_MILESTONES, CODEX_RANK_KEY, CODEX_RANKS, rankIndexFor } from '../../src/gameplay/campus_codex/catalog.ts';
import { ALL_FOUND, COMPLETE_TITLE as TIGER_TITLE, FOUND_KEY, HINT_RADIUS_M, TIGER_SITES, TIGER_TOTAL } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { PRESS_KEY } from '../../src/gameplay/campus_jobs/catalog.ts';
import { ALL_SOLVED, MILESTONES, QUESTION_COUNT, SOLVED_KEY } from '../../src/gameplay/campus_quiz/catalog.ts';
import { EVENT_COUNT, MOST_ACTIVE } from '../../src/gameplay/dynamic_events/catalog.ts';
import type { Game } from '../../src/gameplay/game.ts';
import { buildGreeting, buildGreetReply } from '../../src/gameplay/npc_interactions/dialogue.ts';
import { CAMPUS_LINES, NO_DEEDS, readTalkDeeds, readTalkDeedsV4, RECOGNITIONS, talkDeedsOf, talkDeedsV4Of } from '../../src/gameplay/npc_interactions/dialogue_campus.ts';
import { CAMPUS_LINES_V3, NO_DEEDS_V3, praiseV3For, RECOGNITIONS_V3 } from '../../src/gameplay/npc_interactions/dialogue_campus_v3.ts';
import { CAMPUS_LINES_V4, deedsV4Of, isLocalV4, linesV4For, NO_DEEDS_V4, NOVICE_STARS, praiseV4For, RECOGNITIONS_V4, TOP_RANK } from '../../src/gameplay/npc_interactions/dialogue_campus_v4.ts';
import type { DeedIdV4 } from '../../src/gameplay/npc_interactions/dialogue_campus_v4.ts';
import { createNpcInteractions, npcInteractionsOf } from '../../src/gameplay/npc_interactions/module.ts';
import { resolveCampusZone, timeBandOf } from '../../src/gameplay/npc_interactions/types.ts';
import type { CampusZone, DialogueContext, TimeBand } from '../../src/gameplay/npc_interactions/types.ts';
import { DISTRICT_LABELS, glowOf, LANTERN_SPANS } from '../../src/places/anam_night_lanterns/sites.ts';
import { ALL_FED, FED_KEY } from '../../src/places/campus_cat_shelters/sites.ts';
import { PROP_SITES, PULLUP_BARS_M, WARMUP_STEPS } from '../../src/places/campus_sports_craft/index.ts';

/** The roles that the order for this set names. ROLES knows the nurse as well, and nobody is left without words. */
const ORDERED: readonly Role[] = ['student_m', 'student_f', 'student_padding', 'professor', 'guard', 'doctor', 'barista', 'shopkeeper', 'cheerleader', 'rider', 'graduate', 'ta'];
const ZONES: readonly CampusZone[] = ['main_campus', 'science', 'chamsari', 'beophu', 'hospital'];
const HOURS: readonly (readonly [TimeBand, number])[] = [['morning', 480], ['lunch', 750], ['afternoon', 960], ['late', 1350], ['late', 60]];
const LINES = ROLES.flatMap((role) => CAMPUS_LINES_V4[role].map((line) => ({ role, ...line })));
const SPOKEN = [...RECOGNITIONS_V4.map((r) => ({ role: r.role, text: r.text })), ...LINES.map((l) => ({ role: l.role, text: l.text }))];
const TEXTS = SPOKEN.map((l) => l.text);
const PRAISE = new Set(RECOGNITIONS_V4.map((r) => r.text)), NEWS = new Set(LINES.map((l) => l.text));
const read = (path: string): string => readFileSync(new URL('../../src/gameplay/npc_interactions/' + path, import.meta.url), 'utf8');

/** The older sets name the size and two titles of the codex and the number of events, which grow. Hashes leave them out. */
const plain = (t: string): string =>
  t.replaceAll('도감 ' + CODEX_COUNT + '종', '도감').replaceAll('이벤트가 ' + EVENT_COUNT + '종', '이벤트가').replaceAll(CODEX_RANKS.at(-1)!.title, '최고 칭호').replaceAll(CODEX_RANKS[0]!.title, '첫 칭호');

const context = (over: Partial<DialogueContext> = {}): DialogueContext => ({
  role: 'student_m', studentRank: 'peer', clockMinutes: 960, timeBand: 'afternoon', weather: 'clear', zone: 'main_campus', credits: 30, warningLevel: 0,
  affinity: 0, recentIncident: false, deeds: NO_DEEDS, deedsV3: NO_DEEDS_V3, deedsV4: NO_DEEDS_V4, heard: new Set(), ...over,
});
const stream = (seed: number): (() => number) => createRandom(seed).stream('npc');
const wordsFor = (deed: DeedIdV4, role: Role): readonly string[] => praiseV4For(role, new Set([deed]));

/** Records of all drift zones: just enough points for this many stars. */
const drifts = (stars: 1 | 2 | 3): Record<string, number> => Object.fromEntries(DRIFT_ZONES.map((z) => [recordKey(z.id), z.goals[stars - 1]!]));
const [firstZone, secondZone] = [DRIFT_ZONES[0]!, DRIFT_ZONES[1]!];
/** For every deed: a save where it is only just done, and one that is a single step short of it. */
const CASES: Readonly<Record<DeedIdV4, readonly [done: Record<string, number>, short: Record<string, number>]>> = {
  tiger_first: [{ [FOUND_KEY]: 0b1000 }, { [FOUND_KEY]: 0 }],
  tiger_all: [{ [FOUND_KEY]: ALL_FOUND }, { [FOUND_KEY]: ALL_FOUND - 1 }],
  drift_novice: [{ [recordKey(firstZone.id)]: firstZone.goals[2] }, { [recordKey(firstZone.id)]: firstZone.goals[2] - 1 }],
  drift_king: [drifts(3), { ...drifts(3), [recordKey(secondZone.id)]: secondZone.goals[2] - 1 }],
  quiz_scholar: [{ [SOLVED_KEY]: ALL_SOLVED }, { [SOLVED_KEY]: ALL_SOLVED - 1 }],
  codex_immortal: [{ [CODEX_RANK_KEY]: CODEX_RANKS.length - 1 }, { [CODEX_RANK_KEY]: CODEX_RANKS.length - 2 }],
};
const DEEDS = Object.keys(CASES) as DeedIdV4[];

const TOPICS = {
  lantern: /초롱/, sports: /녹지운동장|화정체육관|애기능 (숲길|계단)/, drift: /드리프트/, tiger: /황금 호랑이/, events: /돌발 이벤트/, codex: /도감/,
} as const;

// ---- the words

test('V4-1. 분량: 업적 반응 36종 이상, 소문·꿀팁 64종 이상, 합계 100종 이상이며 요청한 열두 역할만 세어도 채운다', () => {
  assert.ok(RECOGNITIONS_V4.length >= 36, 'recognitions: ' + RECOGNITIONS_V4.length);
  assert.ok(LINES.length >= 64, 'lines: ' + LINES.length);
  const ordered = <T extends { readonly role: Role }>(list: readonly T[]): number => list.filter((l) => ORDERED.includes(l.role)).length;
  assert.equal(ORDERED.length, 12);
  assert.ok(ordered(RECOGNITIONS_V4) >= 36, 'recognitions of the twelve: ' + ordered(RECOGNITIONS_V4));
  assert.ok(ordered(LINES) >= 64, 'lines of the twelve: ' + ordered(LINES));
  assert.ok(ordered(SPOKEN) >= 100);
});

test('V4-2. 전수: 중복 0, 미치환 자리표시 0, 한국어, 길이 적정', () => {
  assert.equal(new Set(TEXTS).size, TEXTS.length, 'a line exists twice');
  for (const t of TEXTS) {
    assert.doesNotMatch(t, /[{}$]|undefined|null|NaN|\[object/, t);
    assert.ok((t.match(/[가-힣]/g) ?? []).length >= t.replace(/\s/g, '').length * 0.6, 'mostly Korean: ' + t);
    assert.ok(t.length >= 25 && t.length <= 85, t.length + ' letters: ' + t);
    assert.match(t, /[.!?…]$/, t);
    assert.equal(t, t.trim());
    assert.doesNotMatch(t, / {2}/, t);
  }
});

test('V4-3. 기존 대사와 겹치지 않고, V2와 V3 목록은 한 글자도 바뀌지 않았다', () => {
  const old = new Set([
    ...RECOGNITIONS.map((r) => r.text), ...RECOGNITIONS_V3.map((r) => r.text), ...ROLES.flatMap((role) => [...CAMPUS_LINES[role], ...CAMPUS_LINES_V3[role]].map((l) => l.text)),
  ]);
  const source = read('dialogue.ts');
  for (const t of TEXTS) {
    assert.ok(!old.has(t), t);
    assert.ok(!source.includes(t), t);
  }
  // Taken from main 154e127, before dialogue_campus_v4.ts existed.
  assert.equal(
    createHash('sha256').update(plain(JSON.stringify([CAMPUS_LINES, RECOGNITIONS, CAMPUS_LINES_V3, RECOGNITIONS_V3]))).digest('hex'),
    'c9520baede93c5b2083e52f40131f28ea519ba4d902dd61abcc4764f5f32d155',
  );
});

test('V4-4. 배분: 모든 역할이 소문 5종 이상, 주제 4가지 이상, 업적 반응 3종을 가지고 한 역할에 몰리지 않는다', () => {
  assert.deepEqual(Object.keys(CAMPUS_LINES_V4).sort(), [...ROLES].sort());
  for (const role of ROLES) {
    const own = CAMPUS_LINES_V4[role];
    assert.ok(own.length >= 5 && own.length <= 7, role + ' has ' + own.length);
    const topics = Object.values(TOPICS).filter((form) => own.some((l) => form.test(l.text)));
    assert.ok(topics.length >= 4, role + ' knows ' + topics.length + ' topics');
    assert.equal(RECOGNITIONS_V4.filter((r) => r.role === role).length, 3, role);
  }
});

test('V4-5. 신규 콘텐츠 6가지를 각각 여섯 역할 이상이 전하고, 모든 소문이 그중 하나를 말한다', () => {
  for (const [topic, form] of Object.entries(TOPICS)) assert.ok(new Set(LINES.filter((l) => form.test(l.text)).map((l) => l.role)).size >= 6, topic);
  assert.deepEqual(LINES.filter((l) => !Object.values(TOPICS).some((form) => form.test(l.text))).map((l) => l.text), []);
});

test('V4-6. 말투: 교수는 하게체, 경비원과 의사는 합쇼체, 나머지는 해요체를 쓴다', () => {
  const sentences = (t: string): string[] => t.split(/(?<=[.!?…])\s+/);
  for (const { role, text } of SPOKEN) {
    if (role === 'professor') {
      // Every sentence of a professor, so that a single polite one is found.
      for (const s of sentences(text)) assert.match(s, /(게|네|세|군|지|나)[.?]$/, s + ' in ' + text);
      assert.doesNotMatch(text, /(요|니다|죠)[.!?…]/, text);
      continue;
    }
    if (role === 'guard' || role === 'doctor') {
      assert.match(text, /니다[.!]/, text);
      for (const s of sentences(text)) assert.match(s, /(니다|세요|군요|고요)[.!?]$/, s + ' in ' + text);
    } else assert.match(text, /(요|니다|죠)[.!?]/, text);
    assert.doesNotMatch(text, /(보게|하게|몰게|일세|걸세|하네|했네|다네|더군)[.!?]/, role + ' sounds like a professor: ' + text);
  }
  assert.ok(SPOKEN.filter((l) => l.role === 'professor').length >= 8);
});

test('V4-7. 조사: 따옴표로 묶은 이름 뒤의 조사가 받침과 맞는다', () => {
  const closed = (word: string): boolean => (word.charCodeAt(word.length - 1) - 0xac00) % 28 !== 0;
  let seen = 0;
  for (const t of TEXTS) {
    for (const [, before, particle] of t.matchAll(/([가-힣])’(은|는|이|가|을|를|과|와)(?=[ ,.])/g)) {
      assert.equal('은이을과'.includes(particle!), closed(before!), t);
      seen++;
    }
    for (const [, before, particle] of t.matchAll(/([가-힣])’(이라|라|으로|로)(?=[가-힣 ])/g)) {
      if (particle === '이라' || particle === '라') assert.equal(particle === '이라', closed(before!), t);
      seen++;
    }
  }
  assert.ok(seen >= 12, String(seen));
});

// ---- the facts

const numbersIn = (form: RegExp): number[] => TEXTS.flatMap((t) => [...t.matchAll(form)].map((m) => Number(m[1]!.replace(',', ''))));
const says = (form: RegExp, right: number): void => {
  const found = numbersIn(form);
  assert.ok(found.length > 0, 'nobody mentions ' + form);
  for (const n of found) assert.equal(n, right, String(form));
};
const someone = (form: RegExp): void => { assert.ok(TEXTS.some((t) => form.test(t)), 'nobody says ' + form); };

test('V4-8. 업적: 수량과 칭호가 네 모듈과 맞고, 칭호를 부르는 사람은 그 업적을 말한다', () => {
  assert.deepEqual([TIGER_TITLE, DRIFT_TITLE, MILESTONES.at(-1)!.title, CODEX_RANKS.at(-1)!.title], ['고대 황금호랑이 수호자', '안암 드리프트 킹', '민족고대 석학', '크림슨 안암의 영원한 전설']);
  assert.deepEqual([TIGER_TOTAL, ZONE_COUNT, TOTAL_STARS, NOVICE_STARS, QUESTION_COUNT, CODEX_COUNT, CODEX_RANKS.length, TOP_RANK], [10, 4, 12, 3, 30, 76, 11, 10]);
  const titles: readonly (readonly [DeedIdV4, string])[] = [
    ['tiger_all', TIGER_TITLE], ['drift_king', DRIFT_TITLE], ['quiz_scholar', MILESTONES.at(-1)!.title], ['codex_immortal', CODEX_RANKS.at(-1)!.title],
  ];
  for (const [deed, title] of titles) {
    const callers = RECOGNITIONS_V4.filter((r) => r.text.includes('‘' + title + '’'));
    assert.ok(callers.length >= 3 && callers.every((r) => r.deed === deed), title);
    for (const l of LINES) assert.ok(!l.text.includes(title), l.text);
  }
  says(/황금 호랑이 (\d+)종/g, TIGER_TOTAL);
  says(/(\d+)마리/g, TIGER_TOTAL);
  says(/별 (\d+)개(?:를|면)/g, TOTAL_STARS);
  says(/별을 (\d+)개 이상/g, NOVICE_STARS);
  says(/별 (\d+)개 고지/g, NOVICE_STARS);
  says(/퀴즈 (\d+)문항/g, QUESTION_COUNT);
  says(/칭호 (\d+)개/g, CODEX_RANKS.length);
  says(/(\d+)번째 칭호/g, CODEX_RANKS.length);
  says(/(\d+)종 이상/g, CODEX_RANKS.at(-1)!.at);
  assert.equal(rankIndexFor(CODEX_RANKS.at(-1)!.at), TOP_RANK);
});

test('V4-9. 초롱: 줄 수, 구역, 이름이 anam_night_lanterns와 맞고, 구역 대사는 초롱이 걸린 구역에서 나온다', () => {
  const count = (d: string): number => LANTERN_SPANS.filter((s) => s.district === d).length;
  assert.deepEqual([LANTERN_SPANS.length, count('chamsari'), count('beophu'), Object.keys(DISTRICT_LABELS).length], [12, 6, 4, 3]);
  says(/초롱 줄이 (\d+)개/g, count('chamsari'));
  says(/초롱이 (\d+)줄/g, count('beophu'));
  says(/초롱 (\d+)줄/g, LANTERN_SPANS.length);
  says(/고대앞까지 (\d+)곳/g, Object.keys(DISTRICT_LABELS).length);
  const named = LINES.flatMap((l) => LANTERN_SPANS.filter((s) => l.text.includes('‘' + s.label + '’')).map((s) => ({ l, s })));
  assert.ok(named.length >= 5, 'names of strings: ' + named.length);
  for (const { l, s } of named) if (l.zone) assert.equal(resolveCampusZone({ x: (s.a[0] + s.b[0]) / 2, z: (s.a[1] + s.b[1]) / 2 }), l.zone, l.text);
  for (const l of LINES) if (TOPICS.lantern.test(l.text) && l.zone) assert.ok(l.zone === 'chamsari' || l.zone === 'beophu', l.text);
});

test('V4-10. 야간 조건: 초롱과 전구 이야기는 심야에만 나오고, 그 시간 내내 초롱은 실제로 가장 밝게 켜져 있다', () => {
  const lit = LINES.filter((l) => /초롱|전구/.test(l.text));
  assert.ok(lit.length >= 10, String(lit.length));
  for (const l of lit) assert.deepEqual(l.bands, ['late'], l.text);
  const { port } = createEnvironment();
  for (let m = 0; m < 1440; m++) if (timeBandOf(m) === 'late') {
    port.setClock(m);
    assert.equal(glowOf(port.night), 1, 'minute ' + m);
  }
  for (const zone of ZONES) for (const role of ROLES) for (const weather of ['clear', 'rain'] as const) {
    for (const [timeBand, clockMinutes] of HOURS) {
      const said = linesV4For(context({ role, zone, timeBand, clockMinutes, weather })).filter((l) => /초롱|전구/.test(l.text));
      if (timeBand !== 'late') assert.deepEqual(said, [], role + ' talks of lanterns by day');
    }
  }
  const at = (role: Role, zone: CampusZone): boolean => linesV4For(context({ role, zone, timeBand: 'late', clockMinutes: 1350 })).some((l) => /초롱/.test(l.text));
  assert.ok(at('barista', 'chamsari') && at('graduate', 'beophu') && at('professor', 'main_campus'));
});

test('V4-11. 체육시설: 골대, 배너, 철봉, 공 보관함, 안내판이 campus_sports_craft와 맞고, 구역 대사는 그 자리에서 나온다', () => {
  const props = (form: RegExp): typeof PROP_SITES => PROP_SITES.filter((s) => form.test(s.label));
  says(/골대 (\d+)개/g, PROP_SITES.filter((s) => s.kind === 'goal').length);
  someone(/크림슨이랑 아이보리 응원 배너/);
  assert.equal(props(/스탠드 앞 (크림슨|아이보리) 응원 배너/).length, 2);
  someone(/화정체육관 앞뜰 철봉은 높이가 3단/);
  assert.ok(props(/화정체육관 앞뜰 3단 철봉/).length === 1 && PULLUP_BARS_M.length === 3);
  someone(/화정체육관 앞뜰 평행봉/);
  assert.equal(props(/화정체육관 앞뜰 평행봉/).length, 1);
  someone(/야외 코트 옆에 공 보관함/);
  assert.equal(props(/야외 농구 코트 옆 벤치와 공 보관함/).length, 1);
  someone(/애기능 계단 앞 코스 안내판 옆에 벤치/);
  assert.equal(props(/애기능 계단 앞 코스 안내판과 벤치/).length, 1);
  someone(/애기능 숲길에 준비운동 안내판/);
  assert.equal(props(/애기능 숲길 준비운동 안내판과 벤치/).length, 1);
  someone(/목, 어깨, 옆구리, 다리 순서/);
  someone(/준비운동 네 동작/);
  assert.deepEqual(WARMUP_STEPS.map((s) => s.split(' ')[0]), ['목', '어깨', '옆구리', '다리']);
  const zones = { nokji_field: 'hospital', hwajeong_gym: 'hospital', aegineung: 'science' } as const;
  for (const s of PROP_SITES) assert.equal(resolveCampusZone(s), zones[s.zone], s.label);
  for (const l of LINES) if (l.zone && TOPICS.sports.test(l.text)) assert.equal(l.zone, /애기능/.test(l.text) ? 'science' : 'hospital', l.text);
});

test('V4-12. 드리프트: 네 코스 이름과 점수, 배율이 DRIFT_ZONES와 맞고, 구역 대사는 코스가 지나는 구역에서 나온다', () => {
  assert.deepEqual(DRIFT_ZONES.map((z) => z.name), ['개운사길 헤어핀', '인촌로 이공계 언덕 벤드', '안암오거리 빅 코너', '법후 북악산로 S커브']);
  for (const z of DRIFT_ZONES) {
    const about = LINES.filter((l) => l.text.includes('‘' + z.name + '’'));
    assert.ok(about.some((l) => l.role === 'rider'), 'the rider knows ' + z.name);
    for (const l of about) {
      if (l.zone) assert.ok(z.points.some((p) => resolveCampusZone({ x: p[0], z: p[1] }) === l.zone), l.text);
      for (const [, n] of l.text.matchAll(/([\d,]+)점/g)) assert.equal(Number(n!.replace(',', '')), z.goals[2], l.text);
    }
  }
  says(/드리프트 존 (\d+)곳/g, ZONE_COUNT);
  says(/별 (\d+)개(?:에|는| 기준)/g, MAX_STARS);
  const [hairpin, hill, corner] = [DRIFT_ZONES[0]!, DRIFT_ZONES[1]!, DRIFT_ZONES[2]!];
  const width = (z: DriftZone): number => Math.max(...z.points.map((p) => p[2]));
  const length = (z: DriftZone): number => z.points.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - z.points[i]![0], p[1] - z.points[i]![1]), 0);
  for (const z of DRIFT_ZONES) {
    if (z !== hairpin) assert.ok(width(z) > width(hairpin), 'the hairpin is the narrowest');
    if (z !== hill) assert.ok(length(z) < length(hill), 'the bend on the hill is the longest');
    if (z !== corner) assert.ok(z.goals[2] < corner.goals[2] && width(z) < width(corner), 'the big corner is the widest and asks for the most');
  }
  says(/배율은 (\d+)초/g, COMBO_FULL_S);
  says(/최대 (\d+)배/g, MAX_MULTIPLIER);
  assert.deepEqual([multiplierOf(0), multiplierOf(COMBO_FULL_S)], [1, MAX_MULTIPLIER]);
  assert.ok(TEXTS.some((t) => t.includes(COMBO_GAP_S + '초 안에')));
});

test('V4-13. 황금 호랑이: 종소리가 유일한 힌트이고, 어디에 있는지는 말도 구역 조건도 흘리지 않는다', () => {
  const about = SPOKEN.filter((l) => /호랑이 상|황금 호랑이|종소리/.test(l.text));
  assert.ok(about.length >= 20, String(about.length));
  assert.ok(LINES.filter((l) => TOPICS.tiger.test(l.text) && /종소리/.test(l.text)).length >= 8);
  says(/(\d+)m/g, HINT_RADIUS_M);
  assert.ok(LINES.some((l) => /은은한 종소리/.test(l.text)) && LINES.some((l) => /전설/.test(l.text)));
  /** The areas of the statues, and the words of their names and their diary that tell a place. All of them must still be in the catalog. */
  const catalog = TIGER_SITES.map((s) => [s.zone, s.name, s.log].join(' ')).join(' ');
  const landmarks = [
    '문과대학', '서관', '뒤뜰', '화단', '돌담', '나무', '그늘', '외벽', '뒤편', '모퉁이', '학생회관', '벽', '숲', '산책로', '유리건물', '동산', '도토리', '골목', '단골집', '고시생',
    '정문', '중앙광장', '본관', '민주광장', '인촌', '하나스퀘어', '애기능', '참살이길', '법후',
  ];
  for (const w of landmarks) assert.ok(catalog.includes(w), w);
  const places = new Set([...landmarks, ...TIGER_SITES.flatMap((s) => s.zone.split('·'))]);
  for (const { text } of about) {
    for (const w of places) assert.ok(!text.includes(w), w + ' gives a statue away: ' + text);
    assert.doesNotMatch(text, /북쪽|남쪽|동쪽|서쪽|좌표/, text);
  }
  for (const l of LINES) if (TOPICS.tiger.test(l.text)) assert.equal(isLocalV4(l), false, 'the place where it is told is a hint as well: ' + l.text);
});

test('V4-14. 돌발 이벤트와 도감: 종 수, 동시 진행 수, 칭호 단계, 분류 이름이 각 모듈과 맞는다', () => {
  assert.deepEqual([EVENT_COUNT, CODEX_COUNT, MOST_ACTIVE], [40, 76, 2]);
  const events = LINES.filter((l) => TOPICS.events.test(l.text)), codex = LINES.filter((l) => TOPICS.codex.test(l.text));
  const kinds = (list: typeof LINES): number[] => list.flatMap((l) => [...l.text.matchAll(/(\d+)종/g)].map((m) => Number(m[1])));
  assert.ok(kinds(events).length >= 6 && kinds(events).every((n) => n === EVENT_COUNT));
  assert.ok(kinds(codex).length >= 5 && kinds(codex).every((n) => n === CODEX_COUNT));
  says(/동시에 (\d+)개/g, MOST_ACTIVE);
  says(/(\d+)단계/g, CODEX_RANKS.length);
  says(/(\d+)갈래/g, CODEX_CATEGORIES.length);
  for (const id of ['animal', 'night'] as const) assert.ok(codex.some((l) => l.text.includes('‘' + CODEX_CATEGORIES.find((c) => c.id === id)!.label + '’')), id);
  for (const i of [0, 1]) assert.ok(codex.some((l) => l.text.includes('‘' + CODEX_RANKS[i]!.title + '’')), CODEX_RANKS[i]!.title);
  // What people say one can do for the codex is really in it.
  for (const id of ['meet_squirrel', 'monument_418', 'campus_clock_night', 'stall_all', 'barista_first']) assert.ok(CODEX_MILESTONES.some((m) => m.id === id), id);
});

// ---- what the player has done

test('V4-15. 진행도 요약: 업적 6종이 달성하면 켜지고, 한 걸음 모자라면 꺼져 있다', () => {
  assert.equal(deedsV4Of({}).size, 0);
  assert.equal(DEEDS.length, 6);
  for (const deed of DEEDS) {
    const [done, short] = CASES[deed];
    assert.deepEqual([...deedsV4Of(done)], [deed], deed + ' is done, and nothing else is told');
    assert.ok(!deedsV4Of(short).has(deed), deed + ' is not done yet');
  }
  for (const { index } of TIGER_SITES) assert.deepEqual([...deedsV4Of({ [FOUND_KEY]: 1 << index })], ['tiger_first'], 'any first statue counts');
});

test('V4-16. 진행도 요약: 완주 직전에는 낮은 단계를, 완주하면 높은 단계만 말한다', () => {
  for (const [low, high] of [['tiger_first', 'tiger_all'], ['drift_novice', 'drift_king']] as const) {
    assert.deepEqual([...deedsV4Of(CASES[high][1])], [low], 'one step short of ' + high);
    assert.deepEqual([...deedsV4Of(CASES[high][0])], [high]);
  }
  const some = (n: number): Record<string, number> => Object.fromEntries(DRIFT_ZONES.slice(0, n).map((z) => [recordKey(z.id), z.goals[0]]));
  assert.deepEqual([...deedsV4Of(some(NOVICE_STARS - 1))], [], 'two stars are not enough');
  assert.deepEqual([...deedsV4Of(some(NOVICE_STARS))], ['drift_novice'], 'three zones with one star each are three stars');
  assert.deepEqual([...deedsV4Of({ [COMPLETE_KEY]: 1 })], ['drift_king'], 'the bonus is only paid for twelve stars');
  assert.deepEqual([...deedsV4Of(Object.assign({}, ...DEEDS.map((d) => CASES[d][0])))].sort(), ['codex_immortal', 'drift_king', 'quiz_scholar', 'tiger_all']);
});

test('V4-17. 깨진 값: NaN, 음수, 소수, 문자열, 범위를 넘은 값은 0으로 치고 던지지 않는다', () => {
  for (const bad of [null, undefined, 7, 'save', [], true]) assert.equal(deedsV4Of(bad).size, 0);
  const keys = [...new Set([...DEEDS.flatMap((d) => Object.keys(CASES[d][0])), COMPLETE_KEY])];
  assert.equal(keys.length, 1 + ZONE_COUNT + 1 + 1 + 1, 'every key of the four activities');
  for (const value of [NaN, Infinity, -Infinity, -1, 0, 0.5, 3.5, 9.5, 2500.5, '9', '1023', null, undefined, {}, [], true]) {
    assert.deepEqual([...deedsV4Of(Object.fromEntries(keys.map((k) => [k, value])))], [], String(value));
    for (const key of keys) assert.deepEqual([...deedsV4Of({ [key]: value })], [], key + ' ' + String(value));
  }
  for (const [key, all] of [[FOUND_KEY, ALL_FOUND], [SOLVED_KEY, ALL_SOLVED], [CODEX_RANK_KEY, TOP_RANK]] as const) {
    for (const over of [all + 1, all * 2 + 1, 1e12]) assert.equal(deedsV4Of({ [key]: over }).size, 0, key + ' ' + over);
  }
  assert.equal(deedsV4Of({ [COMPLETE_KEY]: 2 }).size, 0);
  // The drift module lowers a record beyond its limit to the limit and shows three stars for it, so people see the same.
  assert.deepEqual([...deedsV4Of({ [recordKey(firstZone.id)]: MAX_SCORE + 1 })], ['drift_novice']);
  // One damaged value takes nothing away from the others.
  assert.deepEqual([...deedsV4Of({ [FOUND_KEY]: NaN, [SOLVED_KEY]: ALL_SOLVED, [CODEX_RANK_KEY]: 'x', [recordKey(firstZone.id)]: -600 })], ['quiz_scholar']);
});

test('V4-18. 세이브 읽기: 한 번만 읽고, 없음, 손상, 예외, 망가진 진행도는 모두 업적 없음이며, 기존 readTalkDeeds의 답은 그대로다', () => {
  const save = (answer: () => unknown) => ({ read: answer }) as unknown as Parameters<typeof readTalkDeedsV4>[0];
  const trap = new Proxy({}, { get: () => { throw new Error('broken'); } });
  for (const answer of [
    () => ({ status: 'empty' }), () => ({ status: 'corrupt' }), () => { throw new Error('storage'); }, () => null, () => ({ status: 'ok' }),
    () => ({ status: 'ok', save: { progress: null } }), () => ({ status: 'ok', save: { progress: trap } }),
  ]) {
    assert.deepEqual(readTalkDeedsV4(save(answer)), { deeds: NO_DEEDS, deedsV3: NO_DEEDS_V3, deedsV4: NO_DEEDS_V4 });
    assert.deepEqual(readTalkDeeds(save(answer)), { deeds: NO_DEEDS, deedsV3: NO_DEEDS_V3 });
  }
  let reads = 0;
  const progress = { [PRESS_KEY]: 1, [FED_KEY]: ALL_FED, ...CASES.tiger_all[0] };
  const all = readTalkDeedsV4(save(() => { reads++; return { status: 'ok', save: { progress } }; }));
  assert.equal(reads, 1);
  assert.deepEqual([[...all.deeds], [...all.deedsV3], [...all.deedsV4]], [['press'], ['cat_all'], ['tiger_all']]);
  assert.deepEqual(all, talkDeedsV4Of(progress));
  assert.deepEqual(Object.keys(talkDeedsOf(progress)), ['deeds', 'deedsV3']);
  assert.deepEqual(readTalkDeeds(save(() => ({ status: 'ok', save: { progress } }))), { deeds: all.deeds, deedsV3: all.deedsV3 });
});

// ---- who recognises the player

test('V4-19. 업적마다 여섯 역할 이상이 서로 다른 말로 알아보고, 달성 전에는 아무도 말하지 않는다', () => {
  for (const deed of DEEDS) {
    const own = RECOGNITIONS_V4.filter((r) => r.deed === deed);
    assert.ok(own.length >= 6 && new Set(own.map((r) => r.role)).size === own.length, deed);
  }
  for (const role of ROLES) {
    const rng = stream(5), ctx = context({ role });
    for (let i = 0; i < 200; i++) assert.ok(!PRAISE.has(buildGreeting(ctx, rng)) && !PRAISE.has(buildGreetReply(ctx, rng)), role);
  }
});

test('V4-20. 세이브에서 첫마디까지: 달성하면 어울리는 역할이 바로 알아보고, 다른 역할은 모른다', () => {
  for (const deed of DEEDS) for (const role of ROLES) for (let seed = 0; seed < 6; seed++) {
    const words = wordsFor(deed, role), said = buildGreeting(context({ role, deedsV4: deedsV4Of(CASES[deed][0]) }), stream(seed));
    if (words.length) assert.ok(words.includes(said), [deed, role, said].join(' | '));
    else assert.ok(!PRAISE.has(said), [deed, role, said].join(' | '));
  }
  const pairs: readonly (readonly [DeedIdV4, Role])[] = [
    ['tiger_first', 'professor'], ['tiger_all', 'cheerleader'], ['drift_novice', 'guard'], ['drift_king', 'rider'], ['quiz_scholar', 'graduate'], ['codex_immortal', 'ta'],
  ];
  for (const [deed, role] of pairs) assert.ok(wordsFor(deed, role).length > 0, deed + ' ' + role);
});

test('V4-21. 직전 사고와 학사경고가 먼저이고, 세 세대의 업적은 한 번씩 차례로 말한다', () => {
  const deedsV4 = new Set(DEEDS);
  for (const role of ROLES) for (let seed = 0; seed < 10; seed++) {
    const heard = new Set<string>();
    assert.match(buildGreeting(context({ role, deedsV4, heard, recentIncident: true, warningLevel: 2 }), stream(seed)), /소동|사고|소란|놀랐/);
    assert.match(buildGreeting(context({ role, deedsV4, heard, warningLevel: 2 }), stream(seed)), /학사경고 2단계/);
    assert.equal(heard.size, 0);
  }
  const ctx = context({ role: 'rider', deeds: new Set(['speed_all'] as const), deedsV3: new Set(['delivery_master'] as const), deedsV4: new Set<DeedIdV4>(['drift_king', 'codex_immortal']) });
  const rng = stream(11), opening = Array.from({ length: 4 }, () => buildGreeting(ctx, rng));
  const from = (list: readonly { readonly text: string }[]): number => opening.filter((t) => list.some((r) => r.text === t)).length;
  assert.equal(new Set(opening).size, 4);
  assert.deepEqual([from(RECOGNITIONS), from(RECOGNITIONS_V3), from(RECOGNITIONS_V4)], [1, 1, 2]);
});

test('V4-22. 업적이 아무리 많아도 이미 한 칭찬은 첫마디의 4분의 1쯤만 차지하고, 오래된 것부터 돌아가며 말한다', () => {
  const deeds = new Set(RECOGNITIONS.map((r) => r.deed)), deedsV3 = new Set(RECOGNITIONS_V3.map((r) => r.deed)), deedsV4 = new Set(DEEDS);
  for (const role of ROLES) {
    const all = [...RECOGNITIONS.filter((r) => r.roles.includes(role)).map((r) => r.text), ...praiseV3For(role, deedsV3), ...praiseV4For(role, deedsV4)];
    const ctx = context({ role, deeds, deedsV3, deedsV4 }), rng = stream(11);
    assert.deepEqual(Array.from(all, () => buildGreeting(ctx, rng)).sort(), [...all].sort(), 'first everything once');
    const again = Array.from({ length: 400 }, () => buildGreeting(ctx, rng)).filter((t) => all.includes(t));
    assert.ok(again.length > 60 && again.length < 145, role + ' ' + again.length);
    for (let i = 0; i + all.length <= again.length; i++) assert.equal(new Set(again.slice(i, i + all.length)).size, all.length, role);
  }
});

// ---- telling the news

test('V4-23. 조건: 비 대사는 비 올 때만, 심야 대사는 심야에만, 구역 대사는 그 구역에서만 나온다', () => {
  for (const role of ROLES) for (const zone of ZONES) for (const [timeBand, clockMinutes] of HOURS) for (const weather of ['clear', 'cloudy', 'rain'] as const) {
    const ctx = context({ role, zone, timeBand, clockMinutes, weather }), fitting = linesV4For(ctx);
    assert.ok(fitting.length >= 2, [role, zone, timeBand, weather].join(' '));
    for (const l of CAMPUS_LINES_V4[role]) {
      const right = (!l.zone || l.zone === zone) && (!l.bands || l.bands.includes(timeBand)) && (!l.sky || (l.sky === 'rain') === (weather === 'rain'));
      assert.equal(fitting.includes(l), right, [zone, clockMinutes, weather, l.text].join(' | '));
      assert.equal(isLocalV4(l), Boolean(l.zone || l.bands || l.sky), l.text);
    }
    const rng = stream(clockMinutes);
    for (let i = 0; i < 8; i++) for (const said of [buildGreeting(ctx, rng), buildGreetReply(ctx, rng)]) {
      assert.ok(said.length >= 10 && said.length <= 130, said);
      const line = LINES.find((l) => said.endsWith(l.text));
      if (line) assert.ok(line.role === role && fitting.some((l) => l.text === line.text), said);
    }
  }
});

test('V4-24. 소문이 실제 대화에 모두 나오고, 다 들려줄 때까지 겹치지 않으며, V2와 V3 이야기도 남아 있다', () => {
  const told = new Set<string>();
  for (const role of ROLES) for (const zone of ZONES) for (const [timeBand, clockMinutes] of HOURS) for (const weather of ['clear', 'rain'] as const) {
    const ctx = context({ role, zone, timeBand, clockMinutes, weather }), rng = stream(3);
    const v2 = new Set(CAMPUS_LINES[role].map((l) => l.text)), v3 = new Set(CAMPUS_LINES_V3[role].map((l) => l.text));
    const round = Array.from({ length: 80 }, () => buildGreetReply(ctx, rng)), size = round.findIndex((t, i) => round.indexOf(t) < i), once = round.slice(0, size);
    for (const l of linesV4For(ctx)) assert.ok(once.includes(l.text), [role, zone, timeBand, weather, l.text].join(' | '));
    assert.ok(once.some((t) => v2.has(t)) && once.some((t) => v3.has(t)), 'the older sets are still told');
    for (let i = 1; i < round.length; i++) assert.notEqual(round[i], round[i - 1]);
    for (const t of round) if (NEWS.has(t)) told.add(t);
  }
  assert.deepEqual([...NEWS].filter((t) => !told.has(t)), []);
});

test('V4-25. 결정론: 같은 시드는 같은 대화를 만들고 Math.random과 시계는 쓰지 않는다', () => {
  const chat = (seed: number): string[] => {
    const rng = stream(seed), heard = new Set<string>(), deedsV4 = new Set(DEEDS);
    return ROLES.flatMap((role) => Array.from({ length: 6 }, () => [buildGreeting(context({ role, deedsV4, heard }), rng), buildGreetReply(context({ role, deedsV4, heard }), rng)]).flat());
  };
  const real = Math.random;
  Math.random = () => { throw new Error('Math.random was called'); };
  try {
    assert.deepEqual(chat(42), chat(42));
    assert.notDeepEqual(chat(42), chat(43));
  } finally { Math.random = real; }
  for (const file of ['dialogue_campus_v4.ts', 'dialogue_campus.ts', 'npc_talk.ts']) assert.doesNotMatch(read(file), /Math\.random|Date\.now/, file);
});

test('V4-26. 정본: 세이브 키, 수량, 칭호, 이름을 직접 적지 않고 주인 모듈에서 가져온다', () => {
  const source = read('dialogue_campus_v4.ts');
  for (const key of [FOUND_KEY, SOLVED_KEY, CODEX_RANK_KEY, COMPLETE_KEY, ...DRIFT_ZONES.map((z) => recordKey(z.id))]) assert.ok(!source.includes(key), key);
  for (const name of [TIGER_TITLE, DRIFT_TITLE, ...MILESTONES.map((m) => m.title), ...CODEX_RANKS.map((r) => r.title), ...DRIFT_ZONES.map((z) => z.name), ...LANTERN_SPANS.map((s) => s.label)]) {
    assert.ok(!source.includes(name), name);
  }
  assert.doesNotMatch(source, /\d+(종|문항|마리|줄|갈래|단계|번째|배가|점|곳|m )|별 \d+개|별을 \d+개/, 'a number of another module');
  const owners: readonly (readonly [string, readonly string[]])[] = [
    ['../campus_hidden_tigers/catalog.ts', ['FOUND_KEY', 'maskOf', 'ALL_FOUND', 'TIGER_TOTAL', 'HINT_RADIUS_M', 'COMPLETE_TITLE']],
    ['../anam_drift_zones/catalog.ts', ['DRIFT_ZONES', 'recordKey', 'recordOf', 'starsOf', 'COMPLETE_KEY', 'TOTAL_STARS', 'ZONE_COUNT', 'COMPLETE_TITLE']],
    ['../campus_quiz/catalog.ts', ['SOLVED_KEY', 'readMask', 'countSolved', 'QUESTION_COUNT', 'MILESTONES']],
    ['../campus_codex/catalog.ts', ['CODEX_RANK_KEY', 'CODEX_RANKS', 'CODEX_COUNT']],
    ['../dynamic_events/catalog.ts', ['EVENT_COUNT']],
    ['../../places/anam_night_lanterns/sites.ts', ['LANTERN_SPANS', 'DISTRICT_LABELS']],
    ['../../places/campus_sports_craft/sites.ts', ['PROP_SITES']],
  ];
  for (const [from, words] of owners) {
    const list = [...source.matchAll(/^import \{([^}]*)\} from '([^']+)'/gm)].filter((m) => m[2] === from).map((m) => m[1]!).join(',');
    for (const word of words) assert.match(list, new RegExp('\\b' + word + '\\b'), word + ' from ' + from);
  }
});

test('V4-27. 하위 호환: deedsV4가 없는 호출은 V3와 글자 하나, 난수 한 번까지 같다', () => {
  const hash = createHash('sha256'), deeds = new Set(RECOGNITIONS.map((r) => r.deed)), deedsV3 = new Set(RECOGNITIONS_V3.map((r) => r.deed));
  let calls = 0;
  for (const role of ROLES) for (const [timeBand, clockMinutes] of HOURS) for (const weather of ['clear', 'cloudy', 'rain'] as const) for (const zone of ZONES) {
    for (const known of [{ deeds: NO_DEEDS, deedsV3: NO_DEEDS_V3 }, { deeds, deedsV3 }]) {
      const random = createRandom(29).stream('npc'), rng = (): number => { calls++; return random(); };
      const { deedsV4: _, ...ctx } = context({ role, clockMinutes, timeBand, weather, zone, affinity: 2, ...known });
      for (let i = 0; i < 6; i++) hash.update(plain(buildGreeting(ctx, rng) + '|' + buildGreetReply(ctx, rng)) + '|' + calls + '\n');
    }
  }
  // Taken from main 154e127, before dialogue_campus_v4.ts existed.
  assert.deepEqual([calls, hash.digest('hex')], [34089, '1ad9d11de74eb68ea90ce99ae952e9e6b7d501fd22a2c044e962579cf5c7b99b']);
});

// ---- in the running module

async function rig(progress: Record<string, number>, clockMinutes = 960, at = { x: 0, z: 0 }) {
  const world = {
    bounds: { minX: -1200, minZ: -1200, maxX: 1200, maxZ: 1200 }, buildings: [], roads: [], pois: [], areas: [], points: [], holes: [], attribution: [],
    terrainHeight: () => 0, ground: () => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface: 'sidewalk', placeId: null }),
    nearestRoad: () => null, building: () => null, buildingAt: () => null, buildingsIn: () => 0, findByName: () => [], registerFloor: () => () => {},
  } as unknown as Services['world'];
  const entities = createEntityStore(), events = createEventBus(() => {}), hud = emptyHud(), env = createEnvironment(), random = createRandom(42);
  hud.screen = 'playing';
  hud.money = 10_000;
  env.port.setClock(clockMinutes);
  env.port.setWeather('clear', 0);
  const saveOf = (p: Record<string, number>): SaveV1 => ({
    version: 1, seed: 1, savedAt: '2026-01-01T00:00:00.000Z', clockMinutes, player: { position: { x: at.x, y: 0, z: at.z }, yaw: 0, health: 100, money: 10_000, credits: 0, warningPoints: 0 },
    missions: {}, collectibles: [], unlockedRespawns: [], progress: p,
  });
  const box = { reads: 0, stored: saveOf(progress) };
  const save: Services['save'] = { read() { box.reads++; return { status: 'ok', save: structuredClone(box.stored) }; }, write(s) { box.stored = structuredClone(s); }, clear() {} };
  let services!: Services;
  const s = services = {
    world, physics: { character: () => null, vehicle: () => null }, sim: createEmptySim(), materials: {}, environment: env.port, entities, events, input: { pressed: () => false, down: () => false, axis: () => 0 },
    assets: { has: () => false }, places: createPlaces(() => services, () => {}).registry, quality: createQuality('low'), save, hud, scene: new Scene(), camera: new PerspectiveCamera(),
    random: (name: string) => random.stream(name),
  } as unknown as Services;
  entities.spawn(EntityKind.Player, { authority: 'physics', archetype: 'player', position: { x: at.x, y: 0, z: at.z }, health: 100, maxHealth: 100 });
  const mod = createNpcInteractions(s, { headless: true });
  await mod.init();
  let tick = 0;
  const step = (n: number): void => { for (let i = 0; i < n; i++) { tick++; mod.tick!.script!({ tick, dt: 1 / 60, timeS: tick / 60 }); mod.tick!.resolve!({ tick, dt: 1 / 60, timeS: tick / 60 }); events.flush(); } };
  const meet = (role: Role) => entities.spawn(EntityKind.Ped, { authority: 'script', archetype: 'resident', position: { x: at.x + 1.5, y: 0, z: at.z }, tags: new Set(['role:' + role]) });
  return { mod, box, step, meet, talk: npcInteractionsOf(s)!.talk };
}

test('V4-28. 모듈: 네 활동 모두 세이브에서 대화창까지 이어지고, 대화 한 번에 세이브를 한 번만 읽으며, 직전 사고가 먼저다', async () => {
  const people: readonly (readonly [DeedIdV4, Role])[] = [
    ['tiger_first', 'student_m'], ['tiger_all', 'professor'], ['drift_novice', 'doctor'], ['drift_king', 'cheerleader'], ['quiz_scholar', 'barista'], ['codex_immortal', 'guard'],
  ];
  assert.deepEqual(people.map(([deed]) => deed), DEEDS);
  for (const [deed, role] of people) {
    const r = await rig(CASES[deed][0]), who = r.meet(role);
    r.box.reads = 0;
    r.step(120);
    assert.equal(r.box.reads, 0, 'no talk');
    assert.ok(wordsFor(deed, role).includes(r.talk.openTalk(who)!.greeting), deed + ' ' + role);
    r.step(120);
    r.talk.choose(2);
    assert.equal(r.box.reads, 1, 'one look for one talk');
    r.mod.dispose();

    const shaken = await rig(CASES[deed][0]), witness = shaken.meet(role);
    shaken.talk.noteIncident(1, 1);
    assert.match(shaken.talk.openTalk(witness)!.greeting, /소동|사고|소란|놀랐/);
    shaken.mod.dispose();
  }
});

test('V4-29. 모듈: 게임 중에 이룬 업적을 저장 전에도 알아보고, 학사경고가 먼저이며, 진행도는 건드리지 않는다', async () => {
  const r = await rig({}), rider = r.meet('rider'), progress: Record<string, number> = {}, warning = { level: 0 };
  r.talk.attachGame({ g: { progress, money: 0, credits: 0 }, warning } as unknown as Game);
  r.box.reads = 0;
  assert.ok(!PRAISE.has(r.talk.openTalk(rider)!.greeting));
  r.talk.close();
  Object.assign(progress, CASES.drift_king[0]);
  const before = structuredClone(progress);
  warning.level = 2;
  assert.match(r.talk.openTalk(rider)!.greeting, /학사경고 2단계/);
  r.talk.close();
  warning.level = 0;
  assert.ok(wordsFor('drift_king', 'rider').includes(r.talk.openTalk(rider)!.greeting));
  assert.equal(r.box.reads, 0);
  assert.deepEqual(progress, before);
  r.talk.attachGame(null);
  r.mod.dispose();
});

test('V4-30. 모듈: 밤의 참살이길에서만 초롱 소문이 나오고, 손상된 세이브에서도 선택지가 끝까지 돌아간다', async () => {
  const lane = LANTERN_SPANS.find((s) => s.id === 'chamsari_3')!, at = { x: (lane.a[0] + lane.b[0]) / 2, z: (lane.a[1] + lane.b[1]) / 2 };
  const askAt = async (clockMinutes: number): Promise<string[]> => {
    const r = await rig({}, clockMinutes, at), shop = r.meet('shopkeeper');
    r.talk.openTalk(shop);
    const told = Array.from({ length: 30 }, () => r.talk.choose(1).reply);
    r.mod.dispose();
    return told;
  };
  const night = await askAt(1350), day = await askAt(750);
  assert.ok(night.some((t) => NEWS.has(t) && t.includes(lane.label)), night.join('\n'));
  assert.ok(day.some((t) => NEWS.has(t)) && !day.some((t) => /초롱|전구/.test(t)), day.join('\n'));

  const bad = await rig({ [FOUND_KEY]: NaN, [SOLVED_KEY]: -1, [CODEX_RANK_KEY]: 99, [COMPLETE_KEY]: '1' as unknown as number, [recordKey(firstZone.id)]: -600 }), ta = bad.meet('ta');
  const ses = bad.talk.openTalk(ta)!;
  assert.ok(ses.greeting.length >= 10 && !PRAISE.has(ses.greeting));
  for (const id of [1, 2, 1, 3] as const) assert.ok(bad.talk.choose(id).reply.length > 0);
  bad.mod.dispose();
});

/**
 * NPC dialogue V2: people recognise what the player did on the campus and tell news that fits their role, the place, the hour and the
 * weather. Checked: the words, their facts against the modules that own them, when somebody recognises the player, damaged saves, how often
 * the save is read, and that callers without the new fields still get exactly the old lines.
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
import type { Weather } from '../../src/contracts/environment.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { recordKey, SPEED_TRAPS, TOTAL_STARS, TRAP_COUNT } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { CODEX_COUNT, CODEX_RANK_KEY, CODEX_RANKS, codexKey, milestoneById } from '../../src/gameplay/campus_codex/catalog.ts';
import { BARISTA_KEY, PRESS_KEY, STUDY_KEY } from '../../src/gameplay/campus_jobs/catalog.ts';
import { ALL_SOLVED, PERFECT_CREDITS, QUESTION_COUNT, SOLVED_KEY } from '../../src/gameplay/campus_quiz/catalog.ts';
import { CELEBRATIONS, RIDES_KEY, STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { ALL3_KEY } from '../../src/gameplay/campus_sports/catalog.ts';
import { EVENT_COUNT } from '../../src/gameplay/dynamic_events/catalog.ts';
import type { Game } from '../../src/gameplay/game.ts';
import { buildGreeting, buildGreetReply } from '../../src/gameplay/npc_interactions/dialogue.ts';
import {
  CAMPUS_LINES, deedsOf, fits, linesFor, NIGHT_CLOCK_ID, NIGHT_PLAZA_ID, NO_DEEDS, readDeeds, RECOGNITIONS, REGULAR_RIDES, TITLED_FROM,
} from '../../src/gameplay/npc_interactions/dialogue_campus.ts';
import type { DeedId } from '../../src/gameplay/npc_interactions/dialogue_campus.ts';
import { createNpcInteractions, npcInteractionsOf } from '../../src/gameplay/npc_interactions/module.ts';
import { resolveCampusZone } from '../../src/gameplay/npc_interactions/types.ts';
import type { CampusZone, DialogueContext, TimeBand } from '../../src/gameplay/npc_interactions/types.ts';
import { ANAM_12_LANDMARKS, photoStampKey } from '../../src/gameplay/photo_challenge/catalog.ts';
import { LINE_SIGNS, SHELTER_COUNT, SHELTER_SITES, linesAt } from '../../src/places/anam_bus_shelters/sites.ts';
import { ALL_TASTED, STALL_COUNT, STALL_SITES, TASTED_KEY } from '../../src/places/anam_food_stalls/sites.ts';
import { BIKE_STATIONS } from '../../src/places/campus_bike_stations/sites.ts';
import { NOTICES } from '../../src/places/campus_boards/notices.ts';
import { ALL_READ, BOARD_COUNT, BOARD_SITES, READ_KEY } from '../../src/places/campus_boards/sites.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { ALL_SEEN, SEEN_KEY, VIEW_COUNT } from '../../src/places/campus_viewpoints/sites.ts';
import { SITES as WATER_SITES } from '../../src/places/water_craft/sites.ts';

const ZONES: readonly CampusZone[] = ['main_campus', 'science', 'chamsari', 'beophu', 'hospital'];
const BANDS: readonly (readonly [TimeBand, number])[] = [['morning', 480], ['lunch', 750], ['afternoon', 960], ['late', 1350]];
const LINES = ROLES.flatMap((role) => CAMPUS_LINES[role].map((line) => ({ role, ...line })));
const TEXTS = [...RECOGNITIONS.map((r) => r.text), ...LINES.map((l) => l.text)];
const KNOWN = new Set(RECOGNITIONS.map((r) => r.text));

const context = (over: Partial<DialogueContext> = {}): DialogueContext => ({
  role: 'student_m', studentRank: 'peer', clockMinutes: 960, timeBand: 'afternoon', weather: 'clear', zone: 'main_campus', credits: 30, warningLevel: 0,
  affinity: 0, recentIncident: false, ...over,
});
const stream = (seed: number): (() => number) => createRandom(seed).stream('npc');
const topSpeed = (stars: 1 | 2 | 3, traps = TRAP_COUNT): Record<string, number> =>
  Object.fromEntries(SPEED_TRAPS.slice(0, traps).map((t) => [recordKey(t.id), t.starsKmh[stars - 1]! * 10]));
const photos = (n: number): Record<string, number> => Object.fromEntries(ANAM_12_LANDMARKS.slice(0, n).map((l) => [photoStampKey(l.id), 1]));

/** For every deed: a save where it is done, and one that is a single step short of it. */
const CASES: Readonly<Record<DeedId, readonly [done: Record<string, number>, short: Record<string, number>]>> = {
  legend: [{ [CODEX_RANK_KEY]: CODEX_RANKS.length - 1 }, { [CODEX_RANK_KEY]: CODEX_RANKS.length - 2 }],
  titled: [{ [CODEX_RANK_KEY]: TITLED_FROM }, { [CODEX_RANK_KEY]: TITLED_FROM - 1 }],
  photo_all: [photos(12), photos(11)],
  quiz_half: [{ [SOLVED_KEY]: 0b1111111111 }, { [SOLVED_KEY]: 0b111111111 }],
  quiz_all: [{ [SOLVED_KEY]: ALL_SOLVED }, { [SOLVED_KEY]: ALL_SOLVED - 1 }],
  stalls_all: [{ [TASTED_KEY]: ALL_TASTED }, { [TASTED_KEY]: ALL_TASTED - 1 }],
  speed_stars: [topSpeed(3, 1), topSpeed(2, 1)],
  speed_all: [topSpeed(3), { ...topSpeed(3), [recordKey(SPEED_TRAPS[0]!.id)]: SPEED_TRAPS[0]!.starsKmh[2] * 10 - 1 }],
  shuttle_regular: [{ [RIDES_KEY]: REGULAR_RIDES }, { [RIDES_KEY]: REGULAR_RIDES - 1 }],
  views_all: [{ [SEEN_KEY]: ALL_SEEN }, { [SEEN_KEY]: ALL_SEEN - 1 }],
  boards_all: [{ [READ_KEY]: ALL_READ }, { [READ_KEY]: ALL_READ - 1 }],
  press: [{ [PRESS_KEY]: 1 }, { [PRESS_KEY]: 0 }],
  barista: [{ [BARISTA_KEY]: 1 }, { [BARISTA_KEY]: 0 }],
  study: [{ [STUDY_KEY]: 1 }, { [STUDY_KEY]: 0 }],
  sports_all: [{ [ALL3_KEY]: 1 }, { [ALL3_KEY]: 0 }],
  night_clock: [{ [codexKey(NIGHT_CLOCK_ID)]: 1 }, { [codexKey(NIGHT_CLOCK_ID)]: 0 }],
  night_plaza: [{ [codexKey(NIGHT_PLAZA_ID)]: 1 }, { [codexKey(NIGHT_PLAZA_ID)]: 0 }],
};
const DEEDS = Object.keys(CASES) as DeedId[];
const wordsFor = (deed: DeedId, role: Role): string[] => RECOGNITIONS.filter((r) => r.deed === deed && r.roles.includes(role)).map((r) => r.text);

// ---- the words

test('1. 분량: 업적 인지도 28종 이상, 소문·꿀팁 52종 이상, 합계 80종 이상', () => {
  assert.ok(RECOGNITIONS.length >= 28, 'recognitions: ' + RECOGNITIONS.length);
  assert.ok(LINES.length >= 52, 'lines: ' + LINES.length);
  assert.ok(TEXTS.length >= 80);
});

test('2. 신규 대사 전수: 중복 0, 미치환 자리표시 0, 한국어, 길이 적정', () => {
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

test('3. 저장소의 모든 역할이 고유 대사 4종 이상, 비 전용과 밤 전용을 하나 이상 가진다', () => {
  assert.deepEqual(Object.keys(CAMPUS_LINES).sort(), [...ROLES].sort());
  for (const role of ROLES) {
    const own = CAMPUS_LINES[role];
    assert.ok(own.length >= 4, role + ' has ' + own.length);
    assert.ok(own.some((l) => l.sky === 'rain'), role + ' has nothing to say about rain');
    assert.ok(own.some((l) => l.bands?.length === 1 && l.bands[0] === 'late'), role + ' has nothing to say at night');
    assert.ok(RECOGNITIONS.some((r) => r.roles.includes(role)), role + ' recognises nobody');
  }
});

test('4. 커버리지: 역할 × 5개 구역 × 4개 시간대 × 맑음/흐림/비 어디서나 대화가 성립한다', () => {
  for (const role of ROLES) for (const zone of ZONES) for (const [timeBand, clockMinutes] of BANDS) for (const weather of ['clear', 'cloudy', 'rain'] as const) {
    const ctx = context({ role, zone, timeBand, clockMinutes, weather, deeds: NO_DEEDS, heard: new Set() }), rng = stream(clockMinutes);
    const all = linesFor(ctx);
    assert.ok(all.length >= 2, [role, zone, timeBand, weather, all.length].join(' '));
    for (let i = 0; i < 12; i++) {
      for (const said of [buildGreeting(ctx, rng), buildGreetReply(ctx, rng)]) {
        assert.ok(said.length >= 10 && said.length <= 130, said);
        const line = LINES.find((l) => said.endsWith(l.text));
        if (line) assert.ok(line.role === role && fits(line, ctx), [role, zone, timeBand, weather, said].join(' | '));
      }
    }
  }
});

test('5. 비 대사는 비 올 때만, 맑은 날 대사는 비 없을 때만, 밤 대사는 심야에만 나온다', () => {
  for (const l of LINES) {
    if (/비 오|비가 오|비에 젖|비 온다|우산/.test(l.text) && l.sky !== 'rain') assert.fail('rain is not gated: ' + l.text);
    if (/따릉이/.test(l.text)) assert.equal(l.sky, 'dry', 'nobody recommends a bike in the rain: ' + l.text);
    if (l.sky === 'rain') for (const weather of ['clear', 'cloudy'] as const) assert.equal(fits(l, { ...context(), weather, zone: l.zone ?? 'main_campus', timeBand: 'late' }), false);
    if (l.sky === 'dry') assert.equal(fits(l, { ...context(), weather: 'rain', zone: l.zone ?? 'main_campus', timeBand: l.bands?.[0] ?? 'lunch' }), false);
    if (l.bands?.length === 1 && l.bands[0] === 'late') assert.equal(fits(l, { ...context(), weather: l.sky === 'rain' ? 'rain' : 'clear', zone: l.zone ?? 'main_campus', timeBand: 'lunch' }), false);
  }
});

test('6. 5개 구역마다 여러 역할이 그 구역의 실제 장소를 말한다', () => {
  const places: Readonly<Record<CampusZone, RegExp>> = {
    main_campus: /정문|육생비오톱|민주광장|본관|중도/, science: /검은벽 인공폭포|하나스퀘어|애기능/, chamsari: /참살이길|게시판/, beophu: /법후|법학관 후문|고시식당/, hospital: /병원/,
  };
  for (const zone of ZONES) {
    const own = LINES.filter((l) => l.zone === zone);
    assert.ok(own.length >= 4, zone + ' has ' + own.length);
    assert.ok(new Set(own.map((l) => l.role)).size >= 2, zone);
    for (const l of own) assert.match(l.text, /#\d{4}/.test(l.text) ? /./ : places[zone], l.text);
  }
});

// ---- the facts

test('7. 버스: 273은 초록 지선, 144는 파랑 간선이고 정류장 안내가 승차대 노선과 맞는다', () => {
  const { seoul_273: branch, seoul_144: trunk } = LINE_SIGNS;
  assert.deepEqual([branch.number, branch.kind, trunk.number, trunk.kind], ['273', '지선', '144', '간선']);
  const halts = (id: string): string[] => linesAt(SHELTER_SITES.find((s) => s.id === id)!).map((l) => l.id);
  assert.ok(halts('anam_station').includes('seoul_273') && !halts('anam_station').includes('seoul_144'));
  assert.ok(halts('anam_ogeori').includes('seoul_144') && halts('anam_hospital').includes('seoul_273'));
  let told = 0;
  for (const t of TEXTS) {
    for (const [, n] of t.matchAll(/(\d+)번/g)) assert.ok(n === '273' || n === '144', t);
    assert.doesNotMatch(t, /파란색 273|초록색 144|간선 273|지선 144|273번은 (간선|파)|144번은 (지선|초)/, t);
    if (/지선|간선/.test(t)) told++;
  }
  assert.ok(told >= 3);
});

test('8. 정본 수치: 포차·단속·별·게시판·전망대·퀴즈·12경·도감·셔틀·시계탑·승차대·돌발 이벤트', () => {
  assert.deepEqual([STALL_COUNT, TRAP_COUNT, TOTAL_STARS, BOARD_COUNT, VIEW_COUNT, QUESTION_COUNT, ANAM_12_LANDMARKS.length, CODEX_COUNT], [5, 6, 18, 8, 5, 30, 12, 76]);
  assert.deepEqual([STOPS.length, CLOCK_SITES.length, SHELTER_COUNT, EVENT_COUNT, BIKE_STATIONS.length], [6, 4, 6, 40, 6]);
  const facts: readonly (readonly [RegExp, readonly number[]])[] = [
    [/포차 (\d+)곳/g, [5]], [/단속(?: 구간이)? (\d+)곳/g, [6]], [/별 (\d+)개/g, [18]], [/게시판 (\d+)곳/g, [8]], [/전망대 (\d+)곳/g, [5]], [/(\d+)문항/g, [10, 30]],
    [/안암 (\d+)경/g, [12]], [/도감 (\d+)종/g, [76]], [/정류장(?:이)? (\d+)곳/g, [6]], [/시계탑 (\d+)기/g, [4]], [/승차대 (\d+)기/g, [6]], [/이벤트가 (\d+)종/g, [40]],
  ];
  for (const [form, right] of facts) {
    const found = TEXTS.flatMap((t) => [...t.matchAll(form)].map((m) => Number(m[1])));
    assert.ok(found.length > 0, 'nobody mentions ' + form);
    for (const n of found) assert.ok(right.includes(n), form + ' says ' + n);
  }
  assert.equal(PERFECT_CREDITS > 0, true, 'a perfect round of the quiz pays credits');
  assert.ok(CELEBRATIONS[REGULAR_RIDES], 'the shuttle celebrates the ride that makes a regular');
});

test('9. 따릉이 대여소 번호는 모두 실재하고, 구역 대사는 그 구역의 대여소를 말한다', () => {
  assert.deepEqual([BIKE_STATIONS[0]!.number, BIKE_STATIONS.at(-1)!.number], ['#1304', '#1322']);
  const told = new Set<string>();
  for (const l of LINES) {
    const numbers = l.text.match(/#\d+/g) ?? [];
    for (const n of numbers) { assert.ok(BIKE_STATIONS.some((b) => b.number === n), l.text); told.add(n); }
    if (numbers.length) assert.equal(resolveCampusZone(BIKE_STATIONS.find((b) => b.number === numbers[0])!), l.zone, l.text);
  }
  assert.ok(told.has('#1308') && told.has('#1319') && told.size >= 4, [...told].join());
});

test('10. 물길·시계탑·게시판·포차 이야기가 지도와 게시물, 가격표와 맞는다', () => {
  const zoneOf = (label: RegExp): CampusZone => resolveCampusZone(WATER_SITES.find((w) => label.test(w.label))!);
  assert.equal(zoneOf(/검은벽 인공폭포/), 'science');
  assert.equal(zoneOf(/고려대학교 육생비오톱/), 'main_campus');
  for (const l of LINES) {
    if (/인공폭포/.test(l.text)) assert.equal(l.zone, 'science', l.text);
    if (/육생비오톱/.test(l.text)) assert.equal(l.zone, 'main_campus', l.text);
  }
  const notice = (id: string): string => JSON.stringify(NOTICES[BOARD_SITES.find((b) => b.id === id)!.index]);
  assert.match(notice('beophu_entry'), /수\. 왕돈가스/);
  assert.match(notice('anam_hospital_garden'), /뛰어서 4분/);
  assert.match(notice('chamsari_plaza'), /한입만/);
  assert.match(notice('main_hall_walk'), /다람쥐/);
  const prices = new Set(STALL_SITES.map((s) => s.priceWon.toLocaleString('ko-KR') + '원'));
  const told = TEXTS.flatMap((t) => t.match(/[\d,]+원/g) ?? []);
  assert.ok(told.length >= 5);
  for (const p of told) assert.ok(prices.has(p), p);
  for (const id of [NIGHT_CLOCK_ID, NIGHT_PLAZA_ID]) assert.ok(milestoneById(id), id);
});

// ---- what the player has done

test('11. 진행도 요약: 업적마다 달성하면 켜지고, 한 걸음 모자라면 꺼져 있다', () => {
  assert.deepEqual([...deedsOf({})], []);
  for (const deed of DEEDS) {
    const [done, short] = CASES[deed];
    assert.ok(deedsOf(done).has(deed), deed + ' is done');
    assert.ok(!deedsOf(short).has(deed), deed + ' is not done yet');
  }
});

test('12. 진행도 요약: 높은 단계가 낮은 단계를 대신한다', () => {
  assert.deepEqual([...deedsOf(CASES.quiz_all[0])], ['quiz_all']);
  assert.deepEqual([...deedsOf(CASES.speed_all[0])], ['speed_all']);
  assert.deepEqual([...deedsOf(CASES.legend[0])], ['legend']);
  assert.deepEqual([...deedsOf(topSpeed(1, 3))], ['speed_stars'], 'three cameras with one star each are three stars');
  assert.equal(CODEX_RANKS.at(-1)!.title, '크림슨 안암의 영원한 전설');
});

test('13. 깨진 값: 어떤 게임도 쓸 수 없는 값은 달성으로 치지 않고, 던지지도 않는다', () => {
  for (const bad of [null, undefined, 7, 'save', [], true]) assert.equal(deedsOf(bad).size, 0);
  const keys = [...new Set(DEEDS.flatMap((d) => Object.keys(CASES[d][0])))];
  for (const value of [NaN, Infinity, -Infinity, -1, '99', null, undefined, {}, [], true]) assert.deepEqual([...deedsOf(Object.fromEntries(keys.map((k) => [k, value])))], [], String(value));
  assert.equal(deedsOf({ [SOLVED_KEY]: ALL_SOLVED + 1, [TASTED_KEY]: 2.5, [READ_KEY]: 1e9, [SEEN_KEY]: 99, [CODEX_RANK_KEY]: 999 }).size, 0);
});

test('14. 세이브 읽기: 없음, 손상, 예외, 알맹이 없는 세이브 모두 업적 없음', () => {
  const save = (read: () => unknown) => ({ read }) as unknown as Parameters<typeof readDeeds>[0];
  for (const read of [() => ({ status: 'empty' }), () => ({ status: 'corrupt' }), () => { throw new Error('storage'); }, () => null, () => ({ status: 'ok' }), () => ({ status: 'ok', save: { progress: null } })]) {
    assert.equal(readDeeds(save(read)).size, 0);
  }
  assert.ok(readDeeds(save(() => ({ status: 'ok', save: { progress: CASES.press[0] } }))).has('press'));
});

// ---- who recognises the player

test('15. 업적 17종 모두 알아보는 역할이 있고, 달성 전에는 어떤 역할도 언급하지 않는다', () => {
  for (const deed of DEEDS) assert.ok(RECOGNITIONS.some((r) => r.deed === deed), deed);
  for (const role of ROLES) {
    const heard = new Set<string>(), rng = stream(5);
    for (let i = 0; i < 200; i++) {
      const ctx = context({ role, deeds: NO_DEEDS, heard });
      assert.ok(!KNOWN.has(buildGreeting(ctx, rng)) && !KNOWN.has(buildGreetReply(ctx, rng)), role);
    }
  }
});

test('16. 달성한 뒤에는 어울리는 역할이 첫마디에 알아보고, 다른 역할은 모른다', () => {
  for (const deed of DEEDS) for (const role of ROLES) for (let seed = 0; seed < 8; seed++) {
    const words = wordsFor(deed, role), said = buildGreeting(context({ role, deeds: new Set([deed]), heard: new Set() }), stream(seed));
    if (words.length) assert.ok(words.includes(said), [deed, role, said].join(' | '));
    else assert.ok(!KNOWN.has(said), [deed, role, said].join(' | '));
  }
});

test('17. 역할 배치: 배달기사는 단속, 바리스타는 알바, 교수·조교는 퀴즈와 공부, 상인은 포차, 응원단은 레전드, 경비원은 시계탑', () => {
  const pairs: readonly (readonly [DeedId, Role, RegExp])[] = [
    ['speed_all', 'rider', /단속/], ['speed_stars', 'rider', /단속/], ['barista', 'barista', /알바/], ['quiz_all', 'professor', /퀴즈/], ['quiz_half', 'ta', /퀴즈/],
    ['study', 'professor', /집중/], ['study', 'ta', /집중/], ['stalls_all', 'shopkeeper', /포차/], ['legend', 'cheerleader', /크림슨 안암의 영원한 전설.*민주광장/], ['night_clock', 'guard', /시계탑.*순찰/],
    ['legend', 'student_m', /크림슨 안암의 영원한 전설/], ['legend', 'graduate', /크림슨 안암의 영원한 전설/], ['photo_all', 'graduate', /12경/], ['shuttle_regular', 'guard', /셔틀/], ['views_all', 'graduate', /전망대/],
    ['boards_all', 'student_m', /게시판/], ['press', 'professor', /고대신문/], ['sports_all', 'doctor', /철인/],
  ];
  for (const [deed, role, form] of pairs) assert.ok(wordsFor(deed, role).some((t) => form.test(t)), deed + ' ' + role);
});

test('18. 역할마다 말이 다르다: 같은 업적을 여러 역할이 다르게 말하고, 교수는 하게체를 쓴다', () => {
  for (const deed of DEEDS) { const own = RECOGNITIONS.filter((r) => r.deed === deed); assert.equal(new Set(own.map((r) => r.text)).size, own.length); }
  for (const t of [...CAMPUS_LINES.professor.map((l) => l.text), ...RECOGNITIONS.filter((r) => r.roles.includes('professor')).map((r) => r.text)]) assert.doesNotMatch(t, /(요|니다)[.!?…]/, t);
});

test('19. 직전 사고와 학사경고가 업적보다 먼저다', () => {
  const deeds = new Set(DEEDS);
  for (const role of ROLES) {
    const heard = new Set<string>();
    assert.match(buildGreeting(context({ role, deeds, heard, recentIncident: true }), () => 0), /소동|사고|소란|놀랐/);
    assert.match(buildGreeting(context({ role, deeds, heard, warningLevel: 2 }), () => 0), /학사경고 2단계/);
    assert.equal(heard.size, 0, 'nothing of the campus was told');
  }
});

test('20. 같은 업적을 매번 되풀이하지 않는다: 새 업적을 차례로 말한 뒤에는 대부분 다른 이야기를 한다', () => {
  const heard = new Set<string>(), rng = stream(11), ctx = context({ role: 'rider', deeds: new Set<DeedId>(['speed_all', 'stalls_all']), heard });
  const first = [buildGreeting(ctx, rng), buildGreeting(ctx, rng)];
  assert.ok(first.every((t) => KNOWN.has(t)) && first[0] !== first[1]);
  const later = Array.from({ length: 200 }, () => buildGreeting(ctx, rng)), again = later.filter((t) => KNOWN.has(t)).length;
  assert.ok(again > 10 && again < 100, String(again));
});

// ---- telling the news

test('21. 이야기는 맞는 대사를 다 들려줄 때까지 겹치지 않고, 한 바퀴 돌아도 연달아 같은 말을 하지 않는다', () => {
  for (const role of ROLES) {
    const heard = new Set<string>(), rng = stream(3), ctx = context({ role, timeBand: 'late', clockMinutes: 1350, weather: 'rain', deeds: NO_DEEDS, heard });
    const round = linesFor(ctx).length + 3; // three older tips of each role
    const told = Array.from({ length: round * 4 }, () => buildGreetReply(ctx, rng));
    assert.equal(new Set(told.slice(0, round)).size, round, role);
    for (const l of linesFor(ctx)) assert.ok(told.slice(0, round).includes(l.text), role + ': ' + l.text);
    for (let i = 1; i < told.length; i++) assert.notEqual(told[i], told[i - 1], role);
  }
});

test('22. 기존 꿀팁과 시간대 인사말도 새 대화 안에 계속 나온다', () => {
  for (const role of ROLES) {
    const old = context({ role }), rng = stream(9), tips = new Set(Array.from({ length: 60 }, () => buildGreetReply(old, rng))), hellos = new Set(Array.from({ length: 60 }, () => buildGreeting(old, rng)));
    const ctx = { ...old, deeds: NO_DEEDS, heard: new Set<string>() };
    const replies = new Set(Array.from({ length: 120 }, () => buildGreetReply(ctx, rng))), greetings = new Set(Array.from({ length: 120 }, () => buildGreeting(ctx, rng)));
    for (const t of tips) assert.ok(replies.has(t), role + ': ' + t);
    for (const t of hellos) assert.ok(greetings.has(t), role + ': ' + t);
  }
});

test('23. 결정론: 같은 시드는 같은 대화를 만들고 Math.random은 쓰지 않는다', () => {
  const chat = (seed: number): string[] => {
    const rng = stream(seed), heard = new Set<string>(), deeds = new Set<DeedId>(['press', 'quiz_all']);
    return ROLES.flatMap((role) => Array.from({ length: 6 }, () => [buildGreeting(context({ role, deeds, heard }), rng), buildGreetReply(context({ role, deeds, heard }), rng)]).flat());
  };
  const real = Math.random;
  Math.random = () => { throw new Error('Math.random was called'); };
  try {
    assert.deepEqual(chat(42), chat(42));
    assert.notDeepEqual(chat(42), chat(43));
  } finally { Math.random = real; }
  assert.doesNotMatch(readFileSync(new URL('../../src/gameplay/npc_interactions/dialogue_campus.ts', import.meta.url), 'utf8'), /Math\.random|Date\.now/);
});

test('24. 하위 호환: 새 필드가 없는 호출은 이전 판과 글자 하나, 난수 한 번까지 같다', () => {
  const hash = createHash('sha256');
  let n = 0;
  for (const role of ROLES) for (const [timeBand, clockMinutes] of BANDS) for (const weather of ['clear', 'cloudy', 'rain'] as const) for (const zone of ZONES)
    for (const credits of [0, 30, 90]) for (const affinity of [0, 2, 4]) for (const warningLevel of [0, 2]) for (const recentIncident of [false, true]) for (const r of [0, 0.4, 0.99]) {
      const ctx = context({ role, clockMinutes, timeBand, weather, zone, credits, warningLevel, affinity, recentIncident });
      let calls = 0;
      const rng = (): number => { calls++; return r; };
      hash.update(buildGreeting(ctx, rng) + '|' + buildGreetReply(ctx, rng) + '|' + calls + '\n');
      n++;
    }
  assert.equal(n, 84240);
  // Taken from dialogue.ts before dialogue_campus.ts existed.
  assert.equal(hash.digest('hex'), '58eaa7cf7fc6434cc549e254a69630151bd18374607d44743c81d1addf71312d');
});

// ---- in the running module

type Read = ReturnType<Services['save']['read']>;
async function rig(progress: Record<string, number> | null = {}, weather: Weather = 'clear') {
  const world = {
    bounds: { minX: -1200, minZ: -1200, maxX: 1200, maxZ: 1200 }, buildings: [], roads: [], pois: [], areas: [], points: [], holes: [], attribution: [],
    terrainHeight: () => 0, ground: () => ({ y: 0, normal: { x: 0, y: 1, z: 0 }, surface: 'sidewalk', placeId: null }),
    nearestRoad: () => null, building: () => null, buildingAt: () => null, buildingsIn: () => 0, findByName: () => [], registerFloor: () => () => {},
  } as unknown as Services['world'];
  const entities = createEntityStore(), events = createEventBus(() => {}), hud = emptyHud(), env = createEnvironment(), random = createRandom(42);
  hud.screen = 'playing';
  hud.money = 10_000;
  env.port.setClock(960);
  env.port.setWeather(weather, 0);
  const saveOf = (p: Record<string, number>): SaveV1 => ({
    version: 1, seed: 1, savedAt: '2026-01-01T00:00:00.000Z', clockMinutes: 960, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 10_000, credits: 0, warningPoints: 0 },
    missions: {}, collectibles: [], unlockedRespawns: [], progress: p,
  });
  const box = { reads: 0, stored: progress ? saveOf(progress) : null, answer: null as (() => Read) | null };
  const save: Services['save'] = {
    read() { box.reads++; return box.answer ? box.answer() : box.stored ? { status: 'ok', save: structuredClone(box.stored) } : { status: 'empty' }; },
    write(s) { if (box.answer) box.answer(); box.stored = structuredClone(s); },
    clear() { box.stored = null; },
  };
  let services!: Services;
  const s = services = {
    world, physics: { character: () => null, vehicle: () => null }, sim: createEmptySim(), materials: {}, environment: env.port, entities, events, input: { pressed: () => false, down: () => false, axis: () => 0 },
    assets: { has: () => false }, places: createPlaces(() => services, () => {}).registry, quality: createQuality('low'), save, hud, scene: new Scene(), camera: new PerspectiveCamera(),
    random: (name: string) => random.stream(name),
  } as unknown as Services;
  entities.spawn(EntityKind.Player, { authority: 'physics', archetype: 'player', position: { x: 0, y: 0, z: 0 }, health: 100, maxHealth: 100 });
  const mod = createNpcInteractions(s, { headless: true });
  await mod.init();
  let tick = 0;
  const step = (n = 1): void => { for (let i = 0; i < n; i++) { tick++; mod.tick!.script!({ tick, dt: 1 / 60, timeS: tick / 60 }); mod.tick!.resolve!({ tick, dt: 1 / 60, timeS: tick / 60 }); events.flush(); } };
  const meet = (role: Role) => entities.spawn(EntityKind.Ped, { authority: 'script', archetype: 'resident', position: { x: 1.5, y: 0, z: 0 }, tags: new Set(['role:' + role]) });
  return { s, mod, box, step, meet, talk: npcInteractionsOf(s)!.talk, saveOf };
}

test('25. 모듈: 대화가 없는 프레임에는 세이브를 읽지 않고, 대화를 열 때 한 번만 읽는다', async () => {
  const r = await rig(CASES.speed_all[0]), rider = r.meet('rider');
  r.box.reads = 0;
  r.step(300);
  assert.equal(r.box.reads, 0, 'no talk');
  assert.ok(wordsFor('speed_all', 'rider').includes(r.talk.openTalk(rider)!.greeting));
  assert.equal(r.box.reads, 1, 'one look for one talk');
  r.step(300);
  r.talk.choose(2);
  assert.equal(r.box.reads, 1, 'an open talk does not look again');
  r.talk.close();
  r.step(300);
  assert.equal(r.box.reads, 1);
  r.mod.dispose();
});

test('26. 모듈: 대화 사이에 이룬 업적을 다음 대화에서 바로 알아본다', async () => {
  const r = await rig({}), shop = r.meet('shopkeeper');
  assert.ok(!KNOWN.has(r.talk.openTalk(shop)!.greeting));
  r.talk.close();
  r.box.stored = r.saveOf(CASES.stalls_all[0]);
  const ses = r.talk.openTalk(shop)!;
  assert.ok(wordsFor('stalls_all', 'shopkeeper').includes(ses.greeting));
  assert.ok(r.talk.choose(1).ok);
  assert.equal(r.box.stored.progress[TASTED_KEY], ALL_TASTED, 'the talk keeps the progress');
  r.mod.dispose();
});

test('27. 모듈: 게임이 붙어 있으면 저장 전의 최신 진행도를 쓰고 세이브는 읽지 않는다', async () => {
  const r = await rig({}), prof = r.meet('professor'), progress: Record<string, number> = {};
  r.talk.attachGame({ g: { progress, money: 0, credits: 0 }, warning: { level: 0 } } as unknown as Game);
  r.box.reads = 0;
  assert.ok(!KNOWN.has(r.talk.openTalk(prof)!.greeting));
  r.talk.close();
  Object.assign(progress, CASES.press[0]);
  assert.ok(wordsFor('press', 'professor').includes(r.talk.openTalk(prof)!.greeting));
  assert.equal(r.box.reads, 0);
  r.talk.attachGame(null);
  r.mod.dispose();
});

test('28. 모듈: 세이브가 없거나 손상되거나 예외를 던져도 대화와 선택지가 끝까지 돌아간다', async () => {
  const broken: readonly (() => Read)[] = [
    () => ({ status: 'empty' }), () => ({ status: 'corrupt' }), () => { throw new Error('storage is gone'); }, () => ({ status: 'ok', save: { progress: null } }) as unknown as Read,
  ];
  for (const answer of broken) {
    const r = await rig(null), ta = r.meet('ta');
    r.box.answer = answer;
    r.step(5);
    const ses = r.talk.openTalk(ta)!;
    assert.ok(ses.greeting.length >= 10 && !KNOWN.has(ses.greeting));
    for (const id of [1, 2, 1, 3] as const) assert.ok(r.talk.choose(id).reply.length > 0);
    assert.equal(r.talk.affinityOf('ta'), 3, 'the affinity of this session is kept');
    r.step(5);
    r.mod.dispose();
  }
});

test('29. 모듈: 같은 사람과 이어서 이야기하면 매번 새 이야기가 나오고, 새 게임은 처음부터 다시 시작한다', async () => {
  const play = async (): Promise<string[]> => {
    const r = await rig({}, 'rain'), student = r.meet('student_f');
    r.talk.openTalk(student);
    const told = Array.from({ length: 6 }, () => r.talk.choose(1).reply);
    r.mod.dispose();
    return told;
  };
  const told = await play();
  assert.equal(new Set(told).size, told.length);
  assert.ok(told.some((t) => CAMPUS_LINES.student_f.some((l) => l.sky === 'rain' && l.text === t)), 'one of them is about the rain');
  assert.deepEqual(await play(), told);

  const r = await rig(CASES.legend[0]), fan = r.meet('cheerleader');
  const [words] = wordsFor('legend', 'cheerleader');
  assert.equal(r.talk.openTalk(fan)!.greeting, words);
  r.mod.reset?.(7);
  assert.equal(r.talk.openTalk(fan)!.greeting, words);
  r.mod.dispose();
});

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createRandom } from '../../src/app/random.ts';
import { createSave } from '../../src/app/save.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { recordKey, SPEED_TRAPS, STAR_REASON, TOTAL_STARS, TRAP_COUNT } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { CODEX_COUNT, CODEX_MILESTONES, CODEX_RANK_KEY, CODEX_RANKS, codexKey } from '../../src/gameplay/campus_codex/catalog.ts';
import { BARISTA_KEY, BARISTA_REASON, JOB_SPOTS, PRESS_KEY, PRESS_REASON, PRESS_SITES, STUDY_KEY, STUDY_REASON } from '../../src/gameplay/campus_jobs/catalog.ts';
import { ALL_SOLVED, QUESTION_COUNT, SOLVED_KEY } from '../../src/gameplay/campus_quiz/catalog.ts';
import { RIDES_KEY, STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { ALL3_KEY, SPORT_SPOTS, SPORTS_REASON, spotOf } from '../../src/gameplay/campus_sports/catalog.ts';
import { EVENT_COUNT } from '../../src/gameplay/dynamic_events/catalog.ts';
import { ANAM_12_LANDMARKS, photoStampKey } from '../../src/gameplay/photo_challenge/catalog.ts';
import { LINE_SIGNS, linesAt, SHELTER_COUNT, SHELTER_SITES } from '../../src/places/anam_bus_shelters/sites.ts';
import { ALL_TASTED, STALL_COUNT, STALL_SITES, TASTED_KEY } from '../../src/places/anam_food_stalls/sites.ts';
import { BIKE_STATIONS } from '../../src/places/campus_bike_stations/sites.ts';
import { NOTICES } from '../../src/places/campus_boards/notices.ts';
import { ALL_READ, BOARD_COUNT, BOARD_SITES, READ_KEY } from '../../src/places/campus_boards/sites.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { ALL_SEEN, SEEN_KEY, VIEW_COUNT, VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { EverytimeFeed, FEED_TEMPLATES } from '../../src/ui/phone_apps/index.ts';
import type { FeedPost } from '../../src/ui/phone_apps/index.ts';
import { CAMPUS_SCRIPTS, CAMPUS_TOPICS, DAILY_MAX_S, DAILY_MIN_S, IDLE_LOOK_S, LOOK_EVERY_S } from '../../src/ui/phone_apps/everytime_campus.ts';
import type { CampusTopic } from '../../src/ui/phone_apps/everytime_campus.ts';

// ---- A small game

type Progress = Record<string, number>;
const DT = 1 / 60;
const DAILY: readonly CampusTopic[] = ['campus_life', 'campus_weather_night'];

class World {
  readonly hud = emptyHud();
  readonly entities = createEntityStore();
  readonly environment = createEnvironment().port;
  readonly events = createEventBus((where, e) => { throw new Error(where, { cause: e }); });
  readonly s: Services;
  readonly feed: EverytimeFeed;
  /** What the feed gave out while the game ran. */
  readonly out: { post: FeedPost; at: number }[] = [];
  progress: Progress;
  /** Replaces the answer of save.read(). */
  answer: (() => unknown) | null = null;
  reads = 0;
  clearedSave = false;
  now = 0;
  #pressed = false;

  constructor(progress: Progress = {}, options: { start?: boolean; save?: boolean; seed?: number } = {}) {
    this.progress = progress;
    this.hud.screen = 'playing';
    this.environment.setClock(14 * 60);
    this.entities.spawn(EntityKind.Player, { authority: 'physics', position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100 });
    const save = {
      read: () => { this.reads++; return this.answer ? this.answer() : this.clearedSave ? { status: 'empty' } : { status: 'ok', save: saveOf(this.progress) }; },
      write() {}, clear() {},
    };
    this.s = {
      entities: this.entities, hud: this.hud, environment: this.environment, events: this.events, random: createRandom(options.seed ?? 7).stream,
      ...(options.save === false ? {} : { save }),
      input: { pressed: (a: string) => a === 'interact' && this.#pressed },
      world: { ground: () => null, nearestRoad: () => ({ name: '안암로' }) }, places: { all: () => [], get: () => null },
    } as unknown as Services;
    this.feed = new EverytimeFeed(this.s);
    this.feed.onPublish = (post) => { this.out.push({ post, at: this.now }); };
    if (options.start !== false) this.feed.start();
  }

  tick(dt = DT): void { this.now += dt; this.feed.tick(dt); this.#pressed = false; }
  run(seconds: number, dt = DT): void { for (let i = 0, n = Math.round(seconds / dt); i < n; i++) this.tick(dt); }
  press(): void { this.#pressed = true; }
  pay(reason: string, delta = 1000): void { this.events.emit('money.changed', { delta, balance: 0, reason }); this.events.flush(); }
  go(at: readonly [number, number]): void { this.entities.mutate(this.entities.playerId, 'physics', (e) => { e.position = { x: at[0], y: 0, z: at[1] }; }); }
  seat(on: boolean): void { this.entities.mutate(this.entities.playerId, 'physics', (e) => { e.vehicle = on ? this.entities.playerId : null; }); }
  posts(...topics: string[]): FeedPost[] { return this.out.map((q) => q.post).filter((p) => topics.includes(p.topic)); }
  /** Everything but everyday talk. */
  get deeds(): FeedPost[] { return this.out.map((q) => q.post).filter((p) => !DAILY.includes(p.topic as CampusTopic)); }
}

const saveOf = (progress: Progress): SaveV1 => ({
  version: 1, seed: 1, savedAt: '', clockMinutes: 600, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 0, credits: 0, warningPoints: 0 },
  missions: {}, collectibles: [], unlockedRespawns: [], progress: { ...progress },
});
const topics = (w: World): string => w.deeds.map((p) => p.topic).join();
const wordsOf = (p: FeedPost): string => [p.title, p.body, ...p.comments.map((c) => c.text)].join('\n');
const at = (q: { x: number; z: number }): [number, number] => [q.x, q.z];
const ranks = (n: number): Progress => Object.fromEntries(CODEX_MILESTONES.slice(0, n).map((m) => [codexKey(m.id), 1]));
const FULL: Progress = {
  [READ_KEY]: ALL_READ, [TASTED_KEY]: ALL_TASTED, [SEEN_KEY]: ALL_SEEN, [SOLVED_KEY]: ALL_SOLVED, [RIDES_KEY]: 40, [CODEX_RANK_KEY]: CODEX_RANKS.length - 1, ...ranks(CODEX_COUNT),
  [BARISTA_KEY]: 9, [STUDY_KEY]: 9, [PRESS_KEY]: 9, [ALL3_KEY]: 1, 'sports.hoops': 5, 'sports.sprint': 28, 'sports.stairs': 72,
  ...Object.fromEntries(ANAM_12_LANDMARKS.map((l) => [photoStampKey(l.id), 1])), ...Object.fromEntries(SPEED_TRAPS.map((t) => [recordKey(t.id), 1200])),
};

/** One example of every deed: where it happens, what it leaves in the save and what the feed can notice. */
interface Deed { topic: CampusTopic; before?: Progress; where: readonly [number, number]; after: Progress; sign: (w: World) => void; says: readonly (string | RegExp)[] }
const press = (w: World): void => { w.press(); };
const paid = (reason: string) => (w: World): void => { w.pay(reason); };
const DEEDS: Readonly<Record<string, Deed>> = {
  board: { topic: 'board_read', where: at(BOARD_SITES[0]!), after: { [READ_KEY]: 1 }, sign: press, says: ['민주광장', '4.18 구국대장정'] },
  stall: { topic: 'food_stall', where: at(STALL_SITES[2]!), after: { [TASTED_KEY]: 0b100 }, sign: paid('anam_food_stalls'), says: ['어묵·가락우동', '안암역 앞'] },
  speed: { topic: 'speed_trap', where: SPEED_TRAPS[0]!.at, after: { [recordKey('goryeodaero')]: 612 }, sign: (w) => { w.seat(true); }, says: ['고려대로 정문 직선', '61.2km/h', '별 2개'] },
  shuttle: { topic: 'shuttle_ride', where: STOPS[3]!.at, after: { [RIDES_KEY]: 1 }, sign: () => {}, says: ['하나스퀘어', '고대셔틀'] },
  view: { topic: 'viewpoint', where: at(VIEW_SITES[1]!), after: { [SEEN_KEY]: 0b10 }, sign: press, says: ['인촌기념관 언덕 전망'] },
  quiz: { topic: 'quiz_solve', where: [-124, -123], after: { [SOLVED_KEY]: 1 }, sign: paid('quiz:right'), says: ['본관 앞', '역사 문제', '1/20문항'] },
  codex: { topic: 'codex_rank', where: [0, 0], after: { [CODEX_RANK_KEY]: 1, ...ranks(5) }, sign: paid('campus_codex_rank'), says: ['‘안암 통학러’', '52종 중에 5종'] },
  photo: { topic: 'photo_stamp', where: [0, 0], after: { [photoStampKey('tiger_statue')]: 1 }, sign: paid('photo12_stamp'), says: ['호상', '안암 12경'] },
  barista: { topic: 'campus_job', where: JOB_SPOTS[1]!.at, after: { [BARISTA_KEY]: 1 }, sign: paid(BARISTA_REASON), says: ['안암역 카페 테라스'] },
  study: { topic: 'campus_job', where: JOB_SPOTS[2]!.at, after: { [STUDY_KEY]: 1 }, sign: paid(STUDY_REASON), says: ['중앙도서관 앞 라운지'] },
  press: { topic: 'campus_job', where: PRESS_SITES[3]!.at, after: { [PRESS_KEY]: 1 }, sign: paid(PRESS_REASON), says: ['고대신문', '호상'] },
  hoops: { topic: 'campus_sport', where: spotOf('hoops').at, after: { 'sports.hoops': 4 }, sign: paid(SPORTS_REASON + 'hoops'), says: ['화정체육관 앞', '자유투 4골'] },
  sprint: { topic: 'campus_sport', where: spotOf('sprint').at, after: { 'sports.sprint': 29.43 }, sign: paid(SPORTS_REASON + 'sprint'), says: ['녹지운동장', '29.4초', '200m 스프린트'] },
  stairs: { topic: 'campus_sport', where: spotOf('stairs').at, after: { 'sports.stairs': 61 }, sign: paid(SPORTS_REASON + 'stairs'), says: ['애기능 계단 앞', '61계단'] },
};
/** The player does it: the save, the place and the sign change within one tick. */
function act(w: World, d: Deed): void { w.go(d.where); Object.assign(w.progress, d.after); d.sign(w); }

/** Every deed of the game one after the other, so that every written post comes up. */
function tour(w: World): { post: FeedPost; at: number }[] {
  const { progress: p } = w;
  const step = (sign: (w: World) => void, where: readonly [number, number] = [0, 0]): void => { w.go(where); sign(w); w.run(36, 0.1); };
  for (const q of BOARD_SITES) { p[READ_KEY] = (p[READ_KEY] ?? 0) | (1 << q.index); step(press, at(q)); }
  for (const q of STALL_SITES) { p[TASTED_KEY] = (p[TASTED_KEY] ?? 0) | (1 << q.index); step(press, at(q)); }
  for (const q of VIEW_SITES) { p[SEEN_KEY] = (p[SEEN_KEY] ?? 0) | (1 << q.index); step(press, at(q)); }
  for (const l of ANAM_12_LANDMARKS) { p[photoStampKey(l.id)] = 1; step(paid('photo12_stamp')); }
  for (let i = 0; i < QUESTION_COUNT; i++) { p[SOLVED_KEY] = (p[SOLVED_KEY] ?? 0) | (1 << i); step(paid('quiz:right')); }
  for (let i = 0; i < 6; i++) { p[RIDES_KEY] = i + 1; step(press, STOPS[i]!.at); }
  for (const level of [0, 1, 2]) for (const t of SPEED_TRAPS) { p[recordKey(t.id)] = t.starsKmh[level]! * 10; step(paid(STAR_REASON), t.at); }
  for (let i = 1; i < CODEX_RANKS.length; i++) { Object.assign(p, ranks(CODEX_RANKS[i]!.at)); p[CODEX_RANK_KEY] = i; step(paid('campus_codex')); }
  for (let i = 1; i <= 2; i++) for (const [key, reason] of [[BARISTA_KEY, BARISTA_REASON], [STUDY_KEY, STUDY_REASON], [PRESS_KEY, PRESS_REASON]] as const) { p[key] = i; step(paid(reason)); }
  p['sports.hoops'] = 3; step(paid('sports:hoops')); step(paid('sports:hoops')); p['sports.sprint'] = 31; step(paid('sports:sprint'));
  p['sports.stairs'] = 50; step(paid('sports:stairs')); p['sports.sprint'] = 30; p[ALL3_KEY] = 1; step(paid('sports:all3'));
  return w.out;
}
let toured: World | null = null;
const touring = (): World => { if (!toured) tour(toured = new World()); return toured; };

// ---- Words

const NEW_POSTS = CAMPUS_TOPICS.flatMap((t) => CAMPUS_SCRIPTS[t].posts), NEW_COMMENTS = NEW_POSTS.flatMap((p) => p.comments);
const OLD_TOPICS = Object.keys(FEED_TEMPLATES).filter((t) => !CAMPUS_TOPICS.includes(t as CampusTopic)) as (keyof typeof FEED_TEMPLATES)[];

test('words: the 22 topics from before are letter for letter the same', () => {
  assert.equal(OLD_TOPICS.length, 22);
  const old = JSON.stringify(Object.fromEntries(OLD_TOPICS.map((t) => [t, FEED_TEMPLATES[t]])));
  assert.equal(createHash('sha256').update(old).digest('hex'), '4dccc79194f2f1397a98f36a5e60cbf4c7745e41c2c1d8ad4468225a6240de96');
});

test('words: 12 new topics with at least 45 posts and 90 comments, also in FEED_TEMPLATES', () => {
  assert.equal(CAMPUS_TOPICS.length, 12);
  assert.ok(NEW_POSTS.length >= 45, String(NEW_POSTS.length));
  assert.ok(NEW_COMMENTS.length >= 90, String(NEW_COMMENTS.length));
  for (const t of CAMPUS_TOPICS) {
    assert.ok(['자유게시판', '실시간 제보', '캠퍼스 목격', '교통·생활'].includes(FEED_TEMPLATES[t].board), t);
    assert.ok(FEED_TEMPLATES[t].cooldownS >= 20, t);
    assert.deepEqual(FEED_TEMPLATES[t].posts, CAMPUS_SCRIPTS[t].posts.map((p) => [p.title, p.body]));
    assert.ok(FEED_TEMPLATES[t].posts.length >= 3 && FEED_TEMPLATES[t].comments.length >= 6, t);
  }
});

test('words: Korean, short enough for the phone, and 2 or 3 comments for every post', () => {
  for (const p of NEW_POSTS) {
    assert.match(p.title, /[가-힣]/); assert.match(p.body, /[가-힣]/);
    assert.ok(p.title.length >= 8 && p.title.length <= 44, p.title);
    assert.ok(p.body.length >= 12 && p.body.length <= 90, p.body);
    assert.ok(p.comments.length === 2 || p.comments.length === 3, p.title);
    for (const c of p.comments) { assert.match(c, /[가-힣]/); assert.ok(c.length >= 4 && c.length <= 40, c); }
    for (const text of [p.title, p.body, ...p.comments]) assert.equal(text, text.trim().replace(/ {2,}/g, ' '));
  }
});

test('words: no title, body or comment comes twice, also not from the old topics', () => {
  const all = (Object.keys(FEED_TEMPLATES) as (keyof typeof FEED_TEMPLATES)[]);
  const seen = new Set<string>(), once = (text: string): void => { assert.ok(!seen.has(text), 'twice: ' + text); seen.add(text); };
  for (const t of OLD_TOPICS) for (const p of FEED_TEMPLATES[t].posts) p.forEach(once);
  for (const p of NEW_POSTS) [p.title, p.body, ...p.comments].forEach(once);
  assert.equal(all.length, 34);
});

test('words: everyday talk needs no variable and names its place', () => {
  for (const t of DAILY) for (const p of CAMPUS_SCRIPTS[t].posts) {
    assert.doesNotMatch([p.title, p.body, ...p.comments].join(), /[{}]/);
    assert.ok(p.place && p.at?.every(Number.isFinite), p.title);
  }
});

test('words: a whole campus life brings up every written post, and none has a gap', () => {
  const w = touring(), texts = w.deeds.map(wordsOf);
  for (const text of texts) assert.doesNotMatch(text, /[{}]|undefined|NaN|‘’|null| {2,}/, text);
  const pattern = (title: string): RegExp => new RegExp('^' + title.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '.+') + '$');
  for (const t of CAMPUS_TOPICS.filter((q) => !DAILY.includes(q))) for (const p of CAMPUS_SCRIPTS[t].posts) {
    assert.ok(w.posts(t).some((q) => pattern(p.title).test(q.title)), t + ': ' + p.title);
  }
});

// ---- Facts

const said = (t: CampusTopic, word: string | RegExp): boolean => [...touring().posts(t).map(wordsOf), ...CAMPUS_SCRIPTS[t].posts.map((p) => [p.title, p.body, ...p.comments].join('\n'))].some((x) => (typeof word === 'string' ? x.includes(word) : word.test(x)));

test('facts: 273 is the green branch line and 144 the blue trunk line, everywhere', () => {
  assert.deepEqual([LINE_SIGNS.seoul_273.kind, LINE_SIGNS.seoul_144.kind], ['지선', '간선']);
  const text = NEW_POSTS.map((p) => [p.title, p.body, ...p.comments].join(' ')).join('\n');
  assert.match(text, /초록색이 지선 273번, 파란색이 간선 144번/);
  assert.doesNotMatch(text, /273번? 간선|간선 273|144번? 지선|지선 144|초록색이 간선|파란색이 지선/);
  assert.doesNotMatch(text, /마을버스|광역버스/);
});

test('facts: the lines at the shelters are the ones that stop there', () => {
  const lines = (id: string): string[] => linesAt(SHELTER_SITES.find((q) => q.id === id)!).map((l) => LINE_SIGNS[l.id].number).sort();
  assert.deepEqual(lines('anam_station'), ['273', '고대셔틀'].sort());
  assert.deepEqual(lines('anam_ogeori'), ['144']);
  assert.deepEqual(lines('korea_univ_station'), ['273']);
  assert.ok(said('campus_life', '거기는 273번 지선이랑 고대셔틀 타는 곳임. 144번 간선은 안암오거리로 가야 함'));
  assert.ok(said('campus_life', '273번만 서서'));
});

test('facts: the numbers in the posts are those of the modules', () => {
  const { length: events } = (JSON.parse(readFileSync(new URL('../../public/content/events/world_events.json', import.meta.url), 'utf8')) as { events: unknown[] }).events;
  assert.deepEqual([BOARD_COUNT, STALL_COUNT, TRAP_COUNT, TOTAL_STARS, STOPS.length, VIEW_COUNT, QUESTION_COUNT, CODEX_COUNT, CODEX_MILESTONES.length, ANAM_12_LANDMARKS.length, BIKE_STATIONS.length, CLOCK_SITES.length, SHELTER_COUNT, EVENT_COUNT, events], [8, 5, 6, 18, 6, 5, 20, 52, 52, 12, 6, 4, 6, 33, 33]);
  const facts: readonly (readonly [CampusTopic, string])[] = [
    ['board_read', '게시판 8곳 완독'], ['food_stall', '포차 5곳 다 돈'], ['speed_trap', '단속 6곳 별 18개'], ['shuttle_ride', '정류장 6곳'], ['viewpoint', '전망대 5곳 다 본'],
    ['quiz_solve', '퀴즈 20문항 완독자'], ['quiz_solve', '10문항 넘긴'], ['codex_rank', '52종 중에'], ['photo_stamp', '안암 12경 완주'], ['campus_sport', '운동 3종 전부'],
    ['campus_life', '대여소 6곳'], ['campus_life', '시계탑 4기'], ['campus_life', '승차대 6기'], ['campus_life', '33종'], ['campus_life', '게시판 8곳'], ['campus_weather_night', '5곳 중에'],
  ];
  for (const [topic, text] of facts) assert.ok(said(topic, text), topic + ': ' + text);
});

test('facts: titles, menus, bike stations and notices are quoted as they are written in the game', () => {
  assert.equal(CODEX_RANKS.at(-1)!.title, '안암 레전드');
  assert.ok(said('codex_rank', '최고 칭호 ‘안암 레전드’'));
  assert.deepEqual([BIKE_STATIONS[0]!.number, BIKE_STATIONS.at(-1)!.number], ['#1304', '#1322']);
  assert.ok(said('campus_life', '정문 따릉이 #1308')); assert.ok(said('campus_life', '#1315에서 빌려서 #1304에 반납'));
  for (const q of STALL_SITES) assert.ok(touring().posts('food_stall').some((p) => wordsOf(p).includes(q.menu) && p.place === q.place), q.menu);
  for (const q of BOARD_SITES.slice(0, -1)) assert.ok(touring().posts('board_read').some((p) => p.place === q.label && wordsOf(p).includes(NOTICES[q.index]!.poster)), q.label);
});

// ---- Deeds

for (const [name, d] of Object.entries(DEEDS)) {
  test('deed: ' + name + ' is on the feed after 2 to 5 seconds, with comments and likes', () => {
    // The last look at the save may be any time ago.
    for (const phase of [0, 0.4, 1.1, 1.6, 7.3]) {
      const w = new World({ ...d.before });
      w.go(d.topic === 'shuttle_ride' ? [0, 0] : d.where);
      w.run(0.2 + phase);
      const start = w.now;
      act(w, d);
      w.run(5 + DT);
      assert.equal(w.deeds.length, 1, 'phase ' + phase + ': ' + w.deeds.map((p) => p.title).join());
      const [{ post, at: when }] = w.out.filter((q) => q.post.topic === d.topic) as [{ post: FeedPost; at: number }];
      assert.ok(when - start >= 2 && when - start <= 5 + DT, String(when - start));
      const { likes } = post;
      w.run(25);
      assert.ok(post.comments.length >= 2 && post.comments.length <= 3, String(post.comments.length));
      assert.ok(post.likes > likes);
      assert.equal(new Set(post.comments.map((c) => c.who)).size, post.comments.length);
      for (const part of d.says) assert.match(wordsOf(post) + '\n' + post.place, typeof part === 'string' ? new RegExp(part.replace(/[.*+?^$()|[\]\\/]/g, '\\$&')) : part);
    }
  });
}

test('deed: the last one of a set gets a post of its own', () => {
  const cases: readonly (readonly [Progress, Progress, CampusTopic, RegExp])[] = [
    [{ [READ_KEY]: ALL_READ - 1 }, { [READ_KEY]: ALL_READ }, 'board_read', /8곳 완독/],
    [{ [TASTED_KEY]: ALL_TASTED - 1 }, { [TASTED_KEY]: ALL_TASTED }, 'food_stall', /5곳 다 돈/],
    [{ [SEEN_KEY]: ALL_SEEN - 1 }, { [SEEN_KEY]: ALL_SEEN }, 'viewpoint', /5곳 다 본/],
    [{ [SOLVED_KEY]: 0b1_1111_1111 }, { [SOLVED_KEY]: 0b11_1111_1111 }, 'quiz_solve', /10문항 넘긴/],
    [{ [SOLVED_KEY]: ALL_SOLVED - 1 }, { [SOLVED_KEY]: ALL_SOLVED }, 'quiz_solve', /20문항 완독자/],
    [{ ...FULL, [CODEX_RANK_KEY]: 6 }, { [CODEX_RANK_KEY]: 7 }, 'codex_rank', /최고 칭호 ‘안암 레전드’/],
    [{ ...FULL, [photoStampKey('main_gate')]: 0 }, { [photoStampKey('main_gate')]: 1 }, 'photo_stamp', /12경 완주/],
    [{ ...FULL, [recordKey('gaeunsa_curve')]: 400 }, { [recordKey('gaeunsa_curve')]: 650 }, 'speed_trap', /6곳 별 18개/],
    [{ ...FULL, [ALL3_KEY]: 0, 'sports.stairs': 0 }, { [ALL3_KEY]: 1, 'sports.stairs': 50 }, 'campus_sport', /계단까지 다 깬/],
    [{ [RIDES_KEY]: 4 }, { [RIDES_KEY]: 5 }, 'shuttle_ride', /5번 탄/],
  ];
  for (const [before, after, topic, title] of cases) {
    const w = new World({ ...before });
    w.run(1); Object.assign(w.progress, after); w.press(); w.run(6);
    assert.deepEqual(w.deeds.map((p) => p.topic), [topic]);
    assert.match(w.deeds[0]!.title, title);
  }
});

test('deed: three stars, a better record and a pass without a star are told apart', () => {
  const w = new World(), key = recordKey('goryeodaero'), pass = (tenths: number): string[] => { const n = w.deeds.length; w.progress[key] = tenths; w.press(); w.run(40); return w.deeds.slice(n).map((p) => p.title); };
  assert.deepEqual(pass(300), [], 'nobody writes about 30 km/h');
  assert.match(pass(500)[0]!, /50\.0km\/h/);
  assert.match(pass(760)[0]!, /별 3개/);
  assert.match(pass(803)[0]!, /신기록/);
});

test('deed: a sport without a new record is noticed by its pay', () => {
  const w = new World({ 'sports.sprint': 28 });
  w.run(1); w.go(spotOf('sprint').at); w.pay(SPORTS_REASON + 'sprint'); w.run(6);
  assert.match(w.deeds[0]!.title, /녹지운동장에서 200m 스프린트 또 하는/);
  assert.equal(w.deeds.length, 1);
});

test('deed: several at once come one after the other, one for each topic', () => {
  const w = new World();
  w.run(1); Object.assign(w.progress, FULL); w.press(); w.run(10);
  assert.deepEqual(w.deeds.map((p) => p.topic).sort(), ['board_read', 'campus_job', 'campus_sport', 'codex_rank', 'food_stall', 'photo_stamp', 'quiz_solve', 'shuttle_ride', 'speed_trap', 'viewpoint']);
  assert.equal(new Set(w.out.map((q) => q.at)).size, w.out.length, 'never two in one tick');
});

test('deed: without any sign the save is still looked at now and then', () => {
  const w = new World();
  w.run(1); w.progress[READ_KEY] = 1; w.run(IDLE_LOOK_S + 4);
  assert.deepEqual(w.deeds.map((p) => p.topic), ['board_read']);
});

// ---- Baseline

test('baseline: a full save says nothing at the start and never repeats old deeds', () => {
  const w = new World({ ...FULL });
  for (let i = 0; i < 60; i++) { w.press(); w.run(1); }
  assert.deepEqual(w.deeds, []);
});

test('baseline: only what is added to an old save is told', () => {
  const w = new World({ [READ_KEY]: 0b0011, [TASTED_KEY]: 0b1, [RIDES_KEY]: 2 });
  w.run(5); w.progress[READ_KEY] = 0b0111; w.press(); w.run(30);
  assert.equal(w.deeds.length, 1);
  assert.equal(w.deeds[0]!.place, BOARD_SITES[2]!.label);
});

test('baseline: a value that breaks and comes back is no news, and a new game starts from nothing', () => {
  const w = new World({ [READ_KEY]: 0b1111, [RIDES_KEY]: 7 });
  w.run(2); Object.assign(w.progress, { [READ_KEY]: Number.NaN, [RIDES_KEY]: -4 }); w.press(); w.run(4);
  Object.assign(w.progress, { [READ_KEY]: 0b1111, [RIDES_KEY]: 7 }); w.press(); w.run(10);
  assert.deepEqual(w.deeds, []);
  w.clearedSave = true; w.press(); w.run(4);
  w.clearedSave = false; w.progress = { [READ_KEY]: 0b0001 }; w.press(); w.run(6);
  assert.equal(topics(w), 'board_read');
});

// ---- Cooldown and limits

test('cooldown: the same deed within half a minute is one post', () => {
  const w = new World(), ride = (): void => { w.progress[RIDES_KEY] = (w.progress[RIDES_KEY] ?? 0) + 1; w.press(); w.run(4); };
  w.run(1); for (let i = 0; i < 5; i++) ride();
  assert.equal(w.posts('shuttle_ride').length, 1);
  w.run(30); ride(); w.run(3);
  assert.equal(w.posts('shuttle_ride').length, 2);
});

test('cooldown: the pay and the counter of one shift are one post', () => {
  const w = new World();
  w.run(1); w.pay(BARISTA_REASON, 4500); w.run(2); w.progress[BARISTA_KEY] = 1; w.press(); w.run(12);
  assert.equal(w.posts('campus_job').length, 1);
});

test('cooldown: two boards one after the other both get their post', () => {
  const w = new World();
  w.run(1); for (const mask of [1, 3]) { w.progress[READ_KEY] = mask; w.press(); w.run(8); }
  assert.deepEqual(w.posts('board_read').map((p) => p.place), ['민주광장', '중앙광장 지하']);
  assert.notEqual(w.out[0]!.post.title, w.out[1]!.post.title, 'the words take turns');
});

test('limit: the feed keeps 50 posts, the newest first', () => {
  const w = touring();
  assert.ok(w.out.length > 80);
  assert.equal(w.feed.posts.length, 50);
  assert.equal(w.feed.posts[0], w.out.at(-1)!.post);
});

// ---- Reading

test('reading: at most once in 1.5 seconds, however much happens', () => {
  const w = new World(), before = w.reads;
  assert.equal(before, 1, 'the baseline');
  for (let i = 0; i < 60 * 60; i++) { w.press(); if (i % 7 === 0) w.pay('quiz:right'); w.tick(); }
  const reads = w.reads - before;
  assert.ok(reads <= Math.ceil(60 / LOOK_EVERY_S) && reads >= 30, String(reads));
});

test('reading: hardly ever while nothing happens, and not at all behind the title or the pause menu', () => {
  const w = new World();
  w.run(60);
  assert.ok(w.reads - 1 <= 60 / IDLE_LOOK_S, String(w.reads));
  for (const screen of ['title', 'paused'] as const) { w.hud.screen = screen; const { reads } = w; w.press(); w.run(30); assert.equal(w.reads, reads, screen); }
});

// ---- Broken saves

test('save: missing, broken and throwing saves do no harm', () => {
  const answers: readonly (() => unknown)[] = [
    () => { throw new Error('storage is blocked'); }, () => null, () => undefined, () => ({}), () => ({ status: 'corrupt' }), () => ({ status: 'ok' }), () => ({ status: 'ok', save: null }), () => ({ status: 'ok', save: {} }),
    () => ({ status: 'ok', save: { progress: null } }), () => ({ status: 'ok', save: { progress: 'x' } }), () => ({ status: 'ok', save: { progress: { [READ_KEY]: 'x', [SOLVED_KEY]: Infinity, [RIDES_KEY]: {}, [CODEX_RANK_KEY]: 1e9, [recordKey('goryeodaero')]: NaN } } }),
  ];
  for (const answer of answers) {
    const w = new World();
    w.answer = answer; w.feed.reset();
    for (let i = 0; i < 10; i++) { w.press(); w.run(1); }
    assert.deepEqual(w.deeds, []);
    w.pay(SPORTS_REASON + 'hoops'); w.run(6);
    assert.equal(w.posts('campus_sport').length, 1, 'money is still a sign');
  }
});

test('save: old deeds stay quiet when the save becomes readable later', () => {
  const w = new World({ ...FULL });
  w.answer = () => { throw new Error('later'); }; w.feed.reset(); w.press(); w.run(3);
  w.answer = null; w.press(); w.run(10);
  assert.deepEqual(w.deeds, []);
  w.progress[RIDES_KEY]! += 1; w.press(); w.run(6);
  assert.equal(topics(w), 'shuttle_ride');
});

test('save: a game without a save port has the feed of before', () => {
  const w = new World({}, { save: false });
  w.run(300, 0.1);
  assert.equal(w.feed.posts.length, 0);
  w.pay('piano'); w.run(6);
  assert.deepEqual(w.feed.posts.map((p) => p.topic), ['piano']);
});

test('save: works with the real port on a storage', () => {
  const cells = new Map<string, string>(), port = createSave({ getItem: (k) => cells.get(k) ?? null, setItem: (k, v) => { cells.set(k, v); }, removeItem: (k) => { cells.delete(k); } });
  const w = new World(); w.answer = () => port.read(); w.feed.reset(); w.run(1);
  port.write(saveOf({ [TASTED_KEY]: 0b10 })); w.press(); w.run(6);
  assert.match(wordsOf(w.posts('food_stall')[0]!), /붕어빵 3개/);
});

// ---- Everyday talk

test('talk: three read posts are there at the start, without a notice, and nothing before the title is gone', () => {
  const w = new World({}, { start: false });
  w.hud.screen = 'title'; w.feed.start(); w.run(5);
  assert.equal(w.feed.posts.length, 0);
  w.hud.screen = 'playing'; w.tick();
  assert.equal(w.feed.posts.length, 3);
  assert.deepEqual([w.feed.unreadCount, w.out.length, w.feed.pendingCount], [0, 0, 0]);
  for (const p of w.feed.posts) { assert.ok(DAILY.includes(p.topic as CampusTopic)); assert.ok(p.likes > 0 && p.comments.length >= 2 && p.place); }
  assert.deepEqual(w.feed.posts.map((p) => p.at), ['13:51', '13:42', '13:33']);
  assert.equal(new Set(w.feed.posts.map((p) => p.id)).size, 3);
});

test('talk: a new one every 95 to 145 seconds', () => {
  const w = new World(); w.run(20 * 60, 0.1);
  assert.ok(w.out.length >= 8 && w.out.length <= 13, String(w.out.length));
  // The delay before a post differs by at most 1.4 seconds.
  w.out.slice(1).forEach((q, i) => { const gap = q.at - w.out[i]!.at; assert.ok(gap >= DAILY_MIN_S - 1.6 && gap <= DAILY_MAX_S + 1.6, String(gap)); });
  assert.equal(new Set(w.out.map((q) => q.post.title)).size, w.out.length, 'none twice');
});

test('talk: stays away from fresh posts and waits while the game is paused', () => {
  const w = new World(); w.run(94, 0.1);
  for (let i = 0; i < 12; i++) { w.feed.enqueue('crash', { dedupeKey: 'crash:' + i }); w.run(16, 0.1); }
  assert.equal(w.posts(...DAILY).length, 0);
  w.hud.screen = 'paused'; w.run(300, 0.1);
  assert.equal(w.posts(...DAILY).length, 0);
  w.hud.screen = 'playing'; w.run(30, 0.1);
  assert.equal(w.posts(...DAILY).length, 1);
});

test('talk: follows rain, night and day', () => {
  const kinds = (set: (w: World) => void): Set<string> => {
    const w = new World({}, { start: false }); set(w); w.feed.start(); w.run(45 * 60, 0.25);
    const shown = [...w.feed.posts].map((p) => p.title);
    return new Set(DAILY.flatMap((t) => CAMPUS_SCRIPTS[t].posts).filter((p) => shown.includes(p.title)).map((p) => p.kind));
  };
  assert.deepEqual([...kinds((w) => { w.environment.setClock(13 * 60); })].sort(), ['any', 'day', 'dry']);
  assert.deepEqual([...kinds((w) => { w.environment.setClock(23 * 60); })].sort(), ['any', 'dry', 'night']);
  assert.deepEqual([...kinds((w) => { w.environment.setWeather('rain', 0); })].sort(), ['any', 'rain']);
});

test('talk: weather comes first, then the place around the player', () => {
  const first = (set: (w: World) => void): FeedPost => { const w = new World({}, { start: false }); set(w); w.feed.start(); w.tick(); return w.feed.posts[0]!; };
  assert.equal(first((w) => { w.environment.setWeather('rain', 0); }).topic, 'campus_weather_night');
  assert.equal(first((w) => { w.go(at(BIKE_STATIONS[1]!)); }).place, '정문');
  assert.equal(first((w) => { w.go(at(BOARD_SITES[7]!)); }).place, '참살이길');
});

// ---- The rest of the feed

test('feed: the order and the numbers of the old topics do not change with campus life', () => {
  const play = (save: boolean): unknown[] => {
    const w = new World({}, { save, seed: 99 });
    w.run(1); w.progress[READ_KEY] = 1; w.press();
    for (const reason of ['piano', 'eat', 'tree-squirrel', 'bonus']) { w.pay(reason, 9000); w.run(9); }
    w.run(20);
    return w.out.map((q) => q.post).filter((p) => OLD_TOPICS.includes(p.topic)).map((p) => [p.topic, p.title, p.likes, p.comments.map((c) => c.text)]);
  };
  assert.deepEqual(play(true), play(false));
});

test('feed: like, comment and read work on campus posts', () => {
  const w = new World(); w.run(1); act(w, DEEDS.board!); w.run(6);
  const { feed } = w, post = w.deeds[0]!, { likes } = post;
  assert.equal(feed.unreadCount, 1);
  assert.equal(feed.toggleLike(post.id), true); assert.equal(post.likes, likes + 1);
  assert.equal(feed.addUserComment(post.id, ' 저도 읽었어요 ')?.text, '저도 읽었어요');
  feed.markAllRead(); assert.equal(feed.unreadCount, 0);
});

test('feed: the same seed and the same deeds give the same feed', () => {
  const play = (): unknown => { const w = new World(); for (const d of Object.values(DEEDS)) { act(w, d); w.run(12); } return w.out; };
  assert.deepEqual(play(), play());
  assert.doesNotMatch(readFileSync(new URL('../../src/ui/phone_apps/everytime_campus.ts', import.meta.url), 'utf8') + readFileSync(new URL('../../src/ui/phone_apps/everytime.ts', import.meta.url), 'utf8'), /Math\.random|Date\.now/);
});

test('reset: drops what was waiting and takes the save of that moment as the new start', () => {
  const w = new World(); w.run(1); act(w, DEEDS.board!); w.run(2);
  assert.equal(w.feed.pendingCount, 1);
  w.feed.reset();
  assert.deepEqual([w.feed.pendingCount, w.feed.posts.length], [0, 0]);
  w.press(); w.run(20);
  assert.deepEqual(w.deeds, []);
  assert.equal(w.feed.posts.length, 3, 'the feed has its old posts again');
  w.progress[READ_KEY] = 0b11; w.press(); w.run(6);
  assert.equal(w.posts('board_read').length, 1);
});

test('dispose: no reading, no posts and no listeners afterwards, and once more is fine', () => {
  const w = new World(); w.run(1); act(w, DEEDS.board!); w.run(2);
  w.feed.dispose(); w.feed.dispose();
  const { reads } = w, { length } = w.feed.posts;
  for (const d of Object.values(DEEDS)) act(w, d);
  w.run(200, 0.1);
  assert.deepEqual([w.reads, w.feed.posts.length, w.feed.pendingCount, w.out.length], [reads, length, 0, 0]);
});

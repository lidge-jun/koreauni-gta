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
import { ACE_TITLE, clockText, COMPLETE_KEY as ACE_KEY, COURSES, recordKey as runKey, starsOf } from '../../src/gameplay/campus_running_club/catalog.ts';
import type { Course } from '../../src/gameplay/campus_running_club/catalog.ts';
import { RIDES_KEY, STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { ALL3_KEY, SPORT_SPOTS, SPORTS_REASON, spotOf } from '../../src/gameplay/campus_sports/catalog.ts';
import { EVENT_COUNT } from '../../src/gameplay/dynamic_events/catalog.ts';
import { ANAM_12_LANDMARKS, photoStampKey } from '../../src/gameplay/photo_challenge/catalog.ts';
import { LINE_SIGNS, linesAt, SHELTER_COUNT, SHELTER_SITES } from '../../src/places/anam_bus_shelters/sites.ts';
import { PATIO_SITES } from '../../src/places/anam_cafe_patios/sites.ts';
import { ALL_TASTED, STALL_COUNT, STALL_SITES, TASTED_KEY } from '../../src/places/anam_food_stalls/sites.ts';
import { EXIT_SITES } from '../../src/places/anam_subway_craft/sites.ts';
import { BIKE_STATIONS } from '../../src/places/campus_bike_stations/sites.ts';
import { NOTICES } from '../../src/places/campus_boards/notices.ts';
import { ALL_READ, BOARD_COUNT, BOARD_SITES, READ_KEY } from '../../src/places/campus_boards/sites.ts';
import { ALL_TIPPED, BUSKING_SITES, COUNT_KEY, countTipped, SITE_COUNT as STAGE_COUNT, TIPPED_KEY } from '../../src/places/campus_busking/sites.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { BOOTH_TEXTS } from '../../src/places/campus_club_fair/booths.ts';
import { ALL_VISITED, BOOTH_COUNT, BOOTH_SITES, COMPLETE_TITLE as FAIR_TITLE, countVisited, VISITED_KEY } from '../../src/places/campus_club_fair/sites.ts';
import { ALL_READ as ALL_HISTORY, COMPLETE_TITLE as HISTORY_TITLE, countRead, HISTORY_SITES, READ_KEY as HISTORY_KEY, SITE_COUNT as PANEL_COUNT } from '../../src/places/campus_history_walk/sites.ts';
import { HISTORY_STORIES } from '../../src/places/campus_history_walk/stories.ts';
import { ALL_SEEN, SEEN_KEY, VIEW_COUNT, VIEW_SITES } from '../../src/places/campus_viewpoints/sites.ts';
import { TRUCK_SITES } from '../../src/places/ku_signature_props/sites.ts';
import { EverytimeFeed, FEED_TEMPLATES } from '../../src/ui/phone_apps/index.ts';
import type { FeedPost } from '../../src/ui/phone_apps/index.ts';
import { CAMPUS_SCRIPTS, CAMPUS_TOPICS, DAILY_MAX_S, DAILY_MIN_S, IDLE_LOOK_S, LOOK_EVERY_S } from '../../src/ui/phone_apps/everytime_campus.ts';
import type { CampusTopic } from '../../src/ui/phone_apps/everytime_campus.ts';
import { CAMPUS_V3_TOPICS } from '../../src/ui/phone_apps/everytime_campus.ts';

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
  quiz: { topic: 'quiz_solve', where: [-124, -123], after: { [SOLVED_KEY]: 1 }, sign: paid('quiz:right'), says: ['본관 앞', '역사 문제', '1/30문항'] },
  codex: { topic: 'codex_rank', where: [0, 0], after: { [CODEX_RANK_KEY]: 1, ...ranks(5) }, sign: paid('campus_codex_rank'), says: ['‘안암 통학러’', '76종 중에 5종'] },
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
  assert.deepEqual([BOARD_COUNT, STALL_COUNT, TRAP_COUNT, TOTAL_STARS, STOPS.length, VIEW_COUNT, QUESTION_COUNT, CODEX_COUNT, CODEX_MILESTONES.length, ANAM_12_LANDMARKS.length, BIKE_STATIONS.length, CLOCK_SITES.length, SHELTER_COUNT, EVENT_COUNT, events], [8, 5, 6, 18, 6, 5, 30, 76, 76, 12, 6, 4, 6, 48, 48]);
  const facts: readonly (readonly [CampusTopic, string])[] = [
    ['board_read', '게시판 8곳 완독'], ['food_stall', '포차 5곳 다 돈'], ['speed_trap', '단속 6곳 별 18개'], ['shuttle_ride', '정류장 6곳'], ['viewpoint', '전망대 5곳 다 본'],
    ['quiz_solve', '퀴즈 30문항 완독자'], ['quiz_solve', '10문항 넘긴'], ['codex_rank', '76종 중에'], ['photo_stamp', '안암 12경 완주'], ['campus_sport', '운동 3종 전부'],
    ['campus_life', '대여소 6곳'], ['campus_life', '시계탑 4기'], ['campus_life', '승차대 6기'], ['campus_life', '48종'], ['campus_life', '게시판 8곳'], ['campus_weather_night', '5곳 중에'],
  ];
  for (const [topic, text] of facts) assert.ok(said(topic, text), topic + ': ' + text);
});

test('facts: titles, menus, bike stations and notices are quoted as they are written in the game', () => {
  assert.equal(CODEX_RANKS.at(-1)!.title, '크림슨 안암의 영원한 전설');
  assert.ok(said('codex_rank', '최고 칭호 ‘크림슨 안암의 영원한 전설’'));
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
    [{ [SOLVED_KEY]: ALL_SOLVED - 1 }, { [SOLVED_KEY]: ALL_SOLVED }, 'quiz_solve', /30문항 완독자/],
    [{ ...FULL, [CODEX_RANK_KEY]: 9 }, { [CODEX_RANK_KEY]: 10 }, 'codex_rank', /최고 칭호 ‘크림슨 안암의 영원한 전설’/],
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

// ==== V3: club fair, running club, history walk, busking, and talk about trucks, exits and terraces

const V3: readonly CampusTopic[] = CAMPUS_V3_TOPICS;
const V3_FULL: Progress = {
  [VISITED_KEY]: ALL_VISITED, [HISTORY_KEY]: ALL_HISTORY, [TIPPED_KEY]: ALL_TIPPED, [COUNT_KEY]: 9, [ACE_KEY]: 1,
  ...Object.fromEntries(COURSES.map((c) => [runKey(c.id), c.goldS * 10])),
};
const finishOf = (c: Course): readonly [number, number] => c.checkpoints.at(-1)!.at;
const [PLAZA_RUN, TRAIL_RUN, STREET_RUN] = COURSES as readonly [Course, Course, Course];
const V3_DEEDS: Readonly<Record<string, Deed>> = {
  booth: { topic: 'club_fair', where: at(BOOTH_SITES[3]!), after: { [VISITED_KEY]: 0b1000 }, sign: press, says: ['중앙광장 동쪽 산책로', '‘KU-BOT’'] },
  fair: { topic: 'club_fair', before: { [VISITED_KEY]: ALL_VISITED - 1 }, where: at(BOOTH_SITES[0]!), after: { [VISITED_KEY]: ALL_VISITED }, sign: press, says: ['부스 6곳 다 돈', '민주광장', '민족고대 응원단'] },
  run: { topic: 'running_club', where: finishOf(PLAZA_RUN), after: { [runKey('plaza_loop')]: 754 }, sign: () => {}, says: ['중앙광장·본관 크림슨 루프', '1:15.4', '별 2개', '본관 남쪽 길'] },
  gold: { topic: 'running_club', before: { [runKey('squirrel_trail')]: 900 }, where: finishOf(TRAIL_RUN), after: { [runKey('squirrel_trail')]: 748 }, sign: () => {}, says: ['인촌기념관·다람쥐길 트레일', '1:14.8', '별 3개'] },
  ace: { topic: 'running_club', before: { ...V3_FULL, [ACE_KEY]: 0, [runKey('anam_street_run')]: 1100 }, where: finishOf(STREET_RUN), after: { [runKey('anam_street_run')]: 975, [ACE_KEY]: 1 }, sign: () => {}, says: ['코스 3개 별 9개', '정문·참살이길 스트리트 런', '1:37.5'] },
  panel: { topic: 'history_walk', where: at(HISTORY_SITES[1]!), after: { [HISTORY_KEY]: 0b10 }, sign: press, says: ['1934', '석조 본관 준공', '본관 앞 잔디밭'] },
  walk: { topic: 'history_walk', before: { [HISTORY_KEY]: ALL_HISTORY - 0b1000 }, where: at(HISTORY_SITES[3]!), after: { [HISTORY_KEY]: ALL_HISTORY }, sign: press, says: ['패널 6곳 다 읽은', '4·18 고려대 의거'] },
  tip: { topic: 'campus_busking', where: at(BUSKING_SITES[1]!), after: { [TIPPED_KEY]: 0b10, [COUNT_KEY]: 1 }, sign: press, says: ['참살이길 인디 버스킹 코너', '안암 밤거리 인디 발라드'] },
  encore: { topic: 'campus_busking', before: { [TIPPED_KEY]: 0b101, [COUNT_KEY]: 2 }, where: at(BUSKING_SITES[2]!), after: { [COUNT_KEY]: 3 }, sign: press, says: ['하나스퀘어 석양 버스킹', '하나스퀘어 저녁 재즈'] },
  stages: { topic: 'campus_busking', before: { [TIPPED_KEY]: 0b110, [COUNT_KEY]: 4 }, where: at(BUSKING_SITES[0]!), after: { [TIPPED_KEY]: ALL_TIPPED, [COUNT_KEY]: 5 }, sign: press, says: ['무대 3곳 전부', '민주광장 노을 어쿠스틱', '5번'] },
};
/** The same topic and words, however long the save was looked at before. */
const once = (before: Progress, after: Progress, where: readonly [number, number] = [0, 0], sign: (w: World) => void = press): FeedPost[] => {
  const w = new World({ ...before });
  w.run(1); w.go(where); Object.assign(w.progress, after); sign(w); w.run(8);
  return w.deeds;
};

let v3Toured: World | null = null;
/** Everything new, one after the other, so that every written post comes up. */
function touringV3(): World {
  if (v3Toured) return v3Toured;
  const w = v3Toured = new World(), { progress: p } = w;
  const step = (where: readonly [number, number], after: Progress): void => { w.go(where); Object.assign(p, after); w.press(); w.run(36, 0.1); };
  for (const q of BOOTH_SITES) step(at(q), { [VISITED_KEY]: (p[VISITED_KEY] ?? 0) | (1 << q.index) });
  for (const q of HISTORY_SITES) step(at(q), { [HISTORY_KEY]: (p[HISTORY_KEY] ?? 0) | (1 << q.index) });
  for (const s of ['bronzeS', 'silverS', 'goldS'] as const) for (const c of COURSES) {
    step(finishOf(c), { [runKey(c.id)]: c[s] * 10, ...(s === 'goldS' && c === STREET_RUN ? { [ACE_KEY]: 1 } : {}) });
  }
  for (const q of BUSKING_SITES) for (let i = 0; i < 2; i++) step(at(q), { [TIPPED_KEY]: (p[TIPPED_KEY] ?? 0) | (1 << q.index), [COUNT_KEY]: (p[COUNT_KEY] ?? 0) + 1 });
  return w;
}

// ---- V3 words

test('v3 words: the twelve topics of V2 are letter for letter the same, new talk comes after them', () => {
  const before: Partial<Record<CampusTopic, number>> = { campus_life: 13, campus_weather_night: 10 };
  const old = Object.fromEntries(CAMPUS_TOPICS.map((t) => [t, { ...CAMPUS_SCRIPTS[t], posts: CAMPUS_SCRIPTS[t].posts.slice(0, before[t]) }]));
  assert.equal(createHash('sha256').update(JSON.stringify(old)).digest('hex'), '8739df96acd9b04fd610de432d6c1c56891a87bf8edf609ec9a5cc0b9d350a96');
});

test('v3 words: four new topics, all of them known to the feed', () => {
  assert.deepEqual(V3, ['club_fair', 'running_club', 'history_walk', 'campus_busking']);
  assert.deepEqual(Object.keys(CAMPUS_SCRIPTS).sort(), [...CAMPUS_TOPICS, ...V3].sort());
  const count = (t: CampusTopic, kind: string): number => CAMPUS_SCRIPTS[t].posts.filter((p) => p.kind === kind).length;
  assert.ok(count('club_fair', 'one') >= 3 && count('club_fair', 'all') >= 1);
  assert.ok(count('running_club', 'record') >= 2 && count('running_club', 'star3') >= 1 && count('running_club', 'all') >= 1);
  assert.ok(count('history_walk', 'one') >= 3 && count('history_walk', 'all') >= 1);
  assert.ok(count('campus_busking', 'tip') >= 3 && count('campus_busking', 'all') >= 1);
  for (const t of V3) {
    assert.ok(['자유게시판', '실시간 제보', '캠퍼스 목격', '교통·생활'].includes(FEED_TEMPLATES[t].board), t);
    assert.ok(FEED_TEMPLATES[t].cooldownS >= 20, t);
    assert.deepEqual(FEED_TEMPLATES[t].posts, CAMPUS_SCRIPTS[t].posts.map((p) => [p.title, p.body]));
    assert.ok(FEED_TEMPLATES[t].comments.length >= 6, t);
  }
});

test('v3 words: Korean, short enough for the phone, 2 or 3 comments, and nothing said twice', () => {
  const seen = new Set<string>(), fresh = (text: string): void => { assert.ok(!seen.has(text), 'twice: ' + text); seen.add(text); };
  for (const t of OLD_TOPICS) for (const p of FEED_TEMPLATES[t].posts) p.forEach(fresh);
  for (const t of [...CAMPUS_TOPICS, ...V3]) for (const p of CAMPUS_SCRIPTS[t].posts) [p.title, p.body, ...p.comments].forEach(fresh);
  for (const p of V3.flatMap((t) => CAMPUS_SCRIPTS[t].posts)) {
    assert.ok(p.title.length >= 8 && p.title.length <= 44, p.title);
    assert.ok(p.body.length >= 12 && p.body.length <= 90, p.body);
    assert.ok(p.comments.length === 2 || p.comments.length === 3, p.title);
    for (const c of p.comments) assert.ok(c.length >= 4 && c.length <= 40, c);
    for (const text of [p.title, p.body, ...p.comments]) { assert.match(text, /[가-힣]/); assert.equal(text, text.trim().replace(/ {2,}/g, ' ')); }
  }
});

test('v3 words: every written post comes up, and none has a gap', () => {
  const w = touringV3();
  assert.ok(w.deeds.every((p) => V3.includes(p.topic as CampusTopic)));
  for (const p of w.deeds) {
    assert.doesNotMatch(wordsOf(p) + p.place, /[{}]|undefined|NaN|Infinity|‘’|\(\)|null| {2,}/, wordsOf(p));
    assert.ok(p.title.length <= 60 && p.body.length <= 110, p.title + '\n' + p.body);
  }
  const pattern = (title: string): RegExp => new RegExp('^' + title.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '.+') + '$');
  for (const t of V3) for (const p of CAMPUS_SCRIPTS[t].posts) assert.ok(w.posts(t).some((q) => pattern(p.title).test(q.title)), t + ': ' + p.title);
});

test('v3 words: every variable of a post is one that its deed fills in', () => {
  const known: Partial<Record<CampusTopic, readonly string[]>> = {
    club_fair: ['place', 'count', 'total', 'booth', 'cloth', 'tryOut'], running_club: ['place', 'course', 'time', 'stars', 'total', 'courses'],
    history_walk: ['place', 'count', 'total', 'year', 'title'], campus_busking: ['place', 'song', 'count', 'total', 'tips'],
  };
  for (const t of V3) for (const p of CAMPUS_SCRIPTS[t].posts) for (const [, name] of [p.title, p.body, ...p.comments].join().matchAll(/\{(\w+)\}/g)) assert.ok(known[t]!.includes(name!), t + ': ' + name);
});

// ---- V3 facts

test('v3 facts: each booth, panel, course and stage is quoted as its own module writes it', () => {
  const w = touringV3();
  assert.equal(w.posts('club_fair').length, BOOTH_COUNT);
  w.posts('club_fair').forEach((p, i) => { assert.equal(p.place, BOOTH_SITES[i]!.place); assert.ok(wordsOf(p).includes('‘' + BOOTH_TEXTS.find((q) => q.id === BOOTH_SITES[i]!.id)!.name + '’'), p.title); });
  assert.equal(w.posts('history_walk').length, PANEL_COUNT);
  w.posts('history_walk').forEach((p, i) => { assert.equal(p.place, HISTORY_SITES[i]!.place); assert.ok(wordsOf(p).includes('‘' + HISTORY_STORIES.find((q) => q.id === HISTORY_SITES[i]!.id)!.title + '’'), p.title); });
  const runs = w.posts('running_club');
  assert.equal(runs.length, 9);
  runs.forEach((p, i) => {
    const c = COURSES[i % 3]!, tenths = [c.bronzeS, c.silverS, c.goldS][Math.floor(i / 3)]! * 10;
    assert.equal(p.place, c.checkpoints.at(-1)!.name);
    assert.ok(wordsOf(p).includes('‘' + c.name + '’') && wordsOf(p).includes(clockText(tenths)), wordsOf(p));
    if (i < 8) assert.ok(wordsOf(p).includes('별 ' + starsOf(c, tenths) + '개'), wordsOf(p));
  });
  assert.match(runs.at(-1)!.title, /별 9개 다 모은/);
  const tips = w.posts('campus_busking');
  assert.equal(tips.length, STAGE_COUNT * 2);
  tips.forEach((p, i) => { const q = BUSKING_SITES[Math.floor(i / 2)]!; assert.equal(p.place, q.label); assert.ok(wordsOf(p).includes('‘' + q.song + '’'), p.title); });
  assert.equal(tips.filter((p) => /무대 3곳 전부/.test(p.title)).length, 1, 'a tip after the last stage is an ordinary one');
});

test('v3 facts: progress and the numbers of the sets are those of the modules', () => {
  assert.deepEqual([BOOTH_COUNT, PANEL_COUNT, STAGE_COUNT, COURSES.length], [6, 6, 3, 3]);
  // The second words of the club fair and the third ones of the walk and the stages tell how far somebody is.
  const w = touringV3();
  assert.ok(wordsOf(w.posts('club_fair')[1]!).includes(countVisited(0b11) + '/' + BOOTH_COUNT + '곳째'));
  assert.ok(wordsOf(w.posts('history_walk')[2]!).includes(countRead(0b111) + '곳째'));
  assert.ok(wordsOf(w.posts('campus_busking')[2]!).includes(STAGE_COUNT + '곳 중 ' + countTipped(0b11) + '곳이래'));
  const all = V3.flatMap((t) => CAMPUS_SCRIPTS[t].posts).flatMap((p) => p.comments).join('\n');
  for (const title of [FAIR_TITLE, HISTORY_TITLE, ACE_TITLE]) assert.ok(all.includes(title), title);
});

// ---- V3 deeds

for (const [name, d] of Object.entries(V3_DEEDS)) {
  test('v3 deed: ' + name + ' is on the feed after 2 to 5 seconds, with comments and likes', () => {
    for (const phase of [0, 0.4, 1.1, 1.6, 7.3]) {
      const w = new World({ ...d.before });
      w.run(0.2 + phase);
      const start = w.now;
      act(w, d);
      w.run(5 + DT);
      assert.deepEqual(w.deeds.map((p) => p.topic), [d.topic], 'phase ' + phase);
      const { post, at: when } = w.out.find((q) => q.post.topic === d.topic)!, { likes } = post;
      assert.ok(when - start >= 2 && when - start <= 5 + DT, String(when - start));
      w.run(25);
      assert.ok(post.comments.length >= 2 && post.comments.length <= 3, String(post.comments.length));
      assert.ok(post.likes > likes);
      for (const part of d.says) assert.ok((wordsOf(post) + '\n' + post.place).includes(part as string), part + ' in ' + wordsOf(post));
    }
  });
}

test('v3 deed: a run without a star, or slower than the record, is no news', () => {
  const key = runKey('plaza_loop');
  assert.deepEqual(once({}, { [key]: PLAZA_RUN.bronzeS * 10 + 1 }, finishOf(PLAZA_RUN)), []);
  assert.deepEqual(once({ [key]: 700 }, { [key]: 790 }, finishOf(PLAZA_RUN)), []);
  assert.match(wordsOf(once({ [key]: 660 }, { [key]: 655 }, finishOf(PLAZA_RUN))[0]!), /1:05\.5/);
});

test('v3 deed: a better time without any pay is noticed when the runner steps into the finish', () => {
  const [x, z] = finishOf(PLAZA_RUN), key = runKey('plaza_loop');
  for (const phase of [0, 0.7, 1.4, 5, 8]) {
    const w = new World({ [key]: 660 });
    // Close enough that the last step is no jump, and long enough that nothing else keeps the feed awake.
    w.go([x + 5, z]); w.run(12 + phase);
    w.go([x + 1, z]); w.progress[key] = 655; w.run(5 + DT);
    assert.deepEqual(w.deeds.map((p) => p.topic), ['running_club'], 'phase ' + phase);
  }
});

test('v3 deed: the nine stars are told once, also when only the title was missing', () => {
  assert.match(once({ ...V3_FULL, [ACE_KEY]: 0 }, { [ACE_KEY]: 1 }, finishOf(TRAIL_RUN))[0]!.title, /별 9개 다 모은/);
  assert.deepEqual(once({}, { [ACE_KEY]: 1 }), [], 'a title without the stars');
  const w = new World({ ...V3_FULL, [ACE_KEY]: 0, [runKey('plaza_loop')]: 700 });
  w.run(1); w.progress[runKey('plaza_loop')] = 670; w.press(); w.run(2); w.progress[ACE_KEY] = 1; w.press(); w.run(20);
  assert.equal(w.posts('running_club').length, 1);
});

test('v3 deed: the four at once come one after the other, and leave the topics of V2 alone', () => {
  const w = new World({ ...FULL });
  w.run(1); Object.assign(w.progress, V3_FULL); w.press(); w.run(10);
  assert.deepEqual(w.deeds.map((p) => p.topic).sort(), [...V3].sort());
  assert.equal(new Set(w.out.map((q) => q.at)).size, w.out.length);
});

// ---- V3 baseline, cooldown, reading

test('v3 baseline: an old save says nothing, and only what is added is told', () => {
  const w = new World({ ...V3_FULL });
  for (let i = 0; i < 40; i++) { w.press(); w.run(1); }
  assert.deepEqual(w.deeds, []);
  const [post, ...more] = once({ [VISITED_KEY]: 0b0111, [HISTORY_KEY]: 0b1, [TIPPED_KEY]: 0b1, [COUNT_KEY]: 3 }, { [VISITED_KEY]: 0b1111 });
  assert.deepEqual([post!.topic, post!.place, more.length], ['club_fair', BOOTH_SITES[3]!.place, 0]);
});

test('v3 baseline: a new game starts from nothing', () => {
  const w = new World({ ...V3_FULL });
  w.run(1); w.clearedSave = true; w.press(); w.run(4);
  w.clearedSave = false; w.progress = { [HISTORY_KEY]: 1 }; w.press(); w.run(6);
  assert.equal(topics(w), 'history_walk');
});

test('v3 cooldown: one stage within 25 seconds is one post, two booths are two', () => {
  const w = new World(), tip = (): void => { w.progress[TIPPED_KEY] = 1; w.progress[COUNT_KEY] = (w.progress[COUNT_KEY] ?? 0) + 1; w.press(); w.run(5); };
  w.go(at(BUSKING_SITES[0]!)); w.run(1);
  for (let i = 0; i < 4; i++) tip();
  assert.equal(w.posts('campus_busking').length, 1);
  w.run(10); tip(); w.run(2);
  assert.equal(w.posts('campus_busking').length, 2);
  for (const mask of [0b1, 0b11]) { w.progress[VISITED_KEY] = mask; w.press(); w.run(8); }
  assert.equal(w.posts('club_fair').length, 2);
  assert.notEqual(w.posts('club_fair')[0]!.title, w.posts('club_fair')[1]!.title);
});

test('v3 cooldown: a record beaten again at once is one post', () => {
  const w = new World(), key = runKey('plaza_loop');
  w.run(1); for (const tenths of [960, 950, 940]) { w.progress[key] = tenths; w.press(); w.run(6); }
  assert.equal(w.posts('running_club').length, 1);
});

test('v3 reading: standing at a finish or a stage does not keep the feed looking', () => {
  for (const where of [finishOf(PLAZA_RUN), at(BUSKING_SITES[0]!), at(BOOTH_SITES[0]!), at(HISTORY_SITES[0]!)]) {
    const w = new World({ ...V3_FULL }); w.go(where); w.run(8);
    const { reads } = w; w.run(60);
    assert.ok(w.reads - reads <= 60 / IDLE_LOOK_S, String(w.reads - reads));
  }
  const w = new World({ ...V3_FULL }), { reads } = w;
  for (let i = 0; i < 60 * 60; i++) { w.go(i % 2 ? finishOf(PLAZA_RUN) : [0, 0]); w.press(); w.tick(); }
  assert.ok(w.reads - reads <= Math.ceil(60 / LOOK_EVERY_S), String(w.reads - reads));
});

// ---- V3 broken saves

test('v3 save: a damaged value says nothing, and does not hide the next real deed', () => {
  const bad: readonly unknown[] = [-1, -64, 0.5, Number.NaN, Infinity, -Infinity, 1e300, 'x', '3', null, undefined, true, {}, [1]];
  const real: readonly (readonly [string, number, CampusTopic])[] = [
    [VISITED_KEY, 0b1, 'club_fair'], [HISTORY_KEY, 0b1, 'history_walk'], [TIPPED_KEY, 0b1, 'campus_busking'], [COUNT_KEY, 1, 'campus_busking'], [runKey('plaza_loop'), 700, 'running_club'],
  ];
  for (const [key, good, topic] of real) for (const value of bad) {
    const w = new World(), label = key + ' = ' + String(value);
    w.run(1); (w.progress as Record<string, unknown>)[key] = value; w.press(); w.run(6);
    assert.equal(topics(w), '', label);
    w.progress[key] = good; w.press(); w.run(6);
    assert.deepEqual(w.deeds.map((p) => p.topic), [topic], label);
    assert.doesNotMatch(wordsOf(w.deeds[0]!), /undefined|NaN|Infinity|[{}]|별 0개|팁을 0번/, label);
  }
});

test('v3 save: masks with bits that no site has count as nothing', () => {
  for (const [key, all] of [[VISITED_KEY, ALL_VISITED], [HISTORY_KEY, ALL_HISTORY], [TIPPED_KEY, ALL_TIPPED]] as const) for (const mask of [all + 1, all + 2, 2 ** 31, 2 ** 40]) assert.deepEqual(once({}, { [key]: mask }), [], key + ' = ' + mask);
  for (const value of [2, -1, 0.5, Number.NaN, Infinity]) assert.deepEqual(once({ ...V3_FULL, [ACE_KEY]: 0 }, { [ACE_KEY]: value }), [], 'title ' + value);
});

test('v3 save: a value that breaks and comes back is no news', () => {
  const w = new World({ ...V3_FULL });
  w.run(1);
  for (const broken of [Number.NaN, -3, Infinity]) {
    for (const key of Object.keys(V3_FULL)) w.progress[key] = broken;
    w.press(); w.run(4); Object.assign(w.progress, V3_FULL); w.press(); w.run(10);
  }
  assert.deepEqual(w.deeds, []);
});

test('v3 save: a full round of tips with a broken count still has a number', () => {
  const [post] = once({ [TIPPED_KEY]: 0b11, [COUNT_KEY]: Number.NaN }, { [TIPPED_KEY]: ALL_TIPPED });
  assert.match(post!.body, /팁을 3번/);
});

test('v3 save: works with the real port on a storage', () => {
  const cells = new Map<string, string>(), port = createSave({ getItem: (k) => cells.get(k) ?? null, setItem: (k, v) => { cells.set(k, v); }, removeItem: (k) => { cells.delete(k); } });
  const w = new World(); w.answer = () => port.read(); w.feed.reset(); w.run(1);
  port.write(saveOf({ ...V3_FULL, [ACE_KEY]: 0, [runKey('plaza_loop')]: 800 })); w.press(); w.run(12);
  assert.deepEqual(w.deeds.map((p) => p.topic).sort(), [...V3].sort());
});

// ---- V3 everyday talk

const NEW_TALK = [...CAMPUS_SCRIPTS.campus_life.posts.slice(13), ...CAMPUS_SCRIPTS.campus_weather_night.posts.slice(10)];

test('v3 talk: at least ten new posts, each standing at a place of its module', () => {
  assert.ok(NEW_TALK.length >= 10, String(NEW_TALK.length));
  const spots = [...TRUCK_SITES, ...PATIO_SITES, ...BUSKING_SITES, ...EXIT_SITES.map((q) => q.pole)].map((q) => at(q).join());
  for (const p of NEW_TALK) assert.ok(spots.includes(p.at!.join()), p.title);
  const about = (list: readonly { x: number; z: number }[]): number => list.filter((q) => NEW_TALK.some((p) => p.at!.join() === at(q).join())).length;
  assert.equal(about(TRUCK_SITES), TRUCK_SITES.length, 'both trucks');
  for (const station of ['anam', 'korea_univ'] as const) assert.ok(about(EXIT_SITES.filter((q) => q.station === station).map((q) => q.pole)) >= 1, station);
  for (const district of ['chamsari', 'beophu'] as const) assert.ok(about(PATIO_SITES.filter((q) => q.district === district)) >= 1, district);
  for (const kind of ['rain', 'night']) assert.ok(NEW_TALK.some((p) => p.kind === kind && /버스킹/.test(p.title)), kind);
});

test('v3 talk: numbers and hours are those of the modules', () => {
  const text = NEW_TALK.map((p) => [p.title, p.body, ...p.comments].join('\n')).join('\n');
  const exits = (station: string): number => EXIT_SITES.filter((q) => q.station === station).length;
  assert.deepEqual([exits('anam'), exits('korea_univ'), PATIO_SITES.length, TRUCK_SITES.length], [4, 6, 10, 2]);
  for (const part of ['출구가 4개라', '고려대역 출구가 6개', '테라스 10곳', '트럭이 2대', '15:00부터 23:30까지', '무대는 교내랑 참살이길 합쳐서 3곳', ...TRUCK_SITES.map((q) => q.label)]) assert.ok(text.includes(part), part);
  assert.doesNotMatch(text, /[{}]|undefined|NaN|Infinity/);
});

test('v3 talk: every new post comes up in its own weather and at its own hour', () => {
  const shown = new Set<string>();
  const live = (set: (w: World) => void): void => {
    const w = new World({}, { start: false }); set(w); w.feed.start(); w.tick();
    for (const p of w.feed.posts) shown.add(p.title);
    w.run(75 * 60, 0.25);
    for (const p of w.posts(...DAILY)) { shown.add(p.title); assert.ok(p.comments.length >= 2 || p === w.feed.posts[0], p.title); }
  };
  live((w) => { w.environment.setClock(13 * 60); });
  live((w) => { w.environment.setClock(23 * 60); });
  live((w) => { w.environment.setWeather('rain', 0); });
  for (const p of NEW_TALK) assert.ok(shown.has(p.title), p.kind + ': ' + p.title);
});

test('v3 talk: somebody at a truck, an exit, a terrace or a stage reads about it first', () => {
  for (const [q, place] of [[TRUCK_SITES[0]!, '민주광장'], [TRUCK_SITES[1]!, '하나스퀘어'], [EXIT_SITES[4]!.pole, '고려대역'], [PATIO_SITES[0]!, '참살이길'], [PATIO_SITES[7]!, '법후']] as const) {
    const w = new World({}, { start: false }); w.go(at(q)); w.feed.start(); w.tick();
    assert.equal(w.feed.posts[0]!.place, place);
    assert.ok(NEW_TALK.some((p) => p.title === w.feed.posts[0]!.title), w.feed.posts[0]!.title);
  }
});
// ==== V4: hidden tigers, drift zones, cat shelters, deliveries, and talk about lanterns, sports corners, street props, the quiz and the street events

import { BEST_STREAK_KEY, DONE_KEY, DROP_SPOTS, PAY_REASON, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { COMPLETE_KEY as DRIFT_DONE_KEY, COMPLETE_TITLE as DRIFT_TITLE, DRIFT_ZONES, MAX_SCORE, recordKey as driftKey, TOTAL_STARS as DRIFT_STARS, ZONE_COUNT } from '../../src/gameplay/anam_drift_zones/catalog.ts';
import type { DriftZone } from '../../src/gameplay/anam_drift_zones/catalog.ts';
import { ALL_FOUND, COMPLETE_TITLE as TIGER_TITLE, FIND_REASON, FOUND_KEY, TIGER_SITES, TIGER_TOTAL } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { QUIZ_SPOTS, ROUND_SIZE } from '../../src/gameplay/campus_quiz/catalog.ts';
import { glowOf, LANTERN_SPANS } from '../../src/places/anam_night_lanterns/sites.ts';
import { KIOSK_SITES, LANTERN_SITES, PAYPHONE_SITES } from '../../src/places/anam_v4_props_b2/sites.ts';
import { ALL_FED, COMPLETE_TITLE as CAT_TITLE, FED_KEY, SHELTER_COUNT as CAT_COUNT, SHELTER_SITES as CAT_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { PROP_SITES as SPORT_PROPS } from '../../src/places/campus_sports_craft/sites.ts';
import { CAMPUS_V4_TALK, CAMPUS_V4_TOPICS } from '../../src/ui/phone_apps/everytime_campus.ts';

const V4: readonly CampusTopic[] = CAMPUS_V4_TOPICS;
const V4_POSTS = V4.flatMap((t) => CAMPUS_SCRIPTS[t].posts), V4_TALK = [...CAMPUS_V4_TALK.campus_life, ...CAMPUS_V4_TALK.campus_weather_night];
const midOf = (id: string): [number, number] => { const { a, b } = LANTERN_SPANS.find((q) => q.id === id)!; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
const gateOf = (z: DriftZone): [number, number] => { const [x, y] = z.points.at(-1)!; return [x, y]; };
const [HAIRPIN, HILL, OGEORI, S_CURVE] = DRIFT_ZONES as readonly [DriftZone, DriftZone, DriftZone, DriftZone];
const ALL_DRIFTED: Progress = Object.fromEntries(DRIFT_ZONES.map((z) => [driftKey(z.id), z.goals[2]]));
const V4_FULL: Progress = { [FOUND_KEY]: ALL_FOUND, [FED_KEY]: ALL_FED, ...ALL_DRIFTED, [DRIFT_DONE_KEY]: 1, [DONE_KEY]: 12, [BEST_STREAK_KEY]: 6 };
const drive = (w: World): void => { w.seat(true); };
const V4_DEEDS: Readonly<Record<string, Deed>> = {
  tiger: { topic: 'hidden_tigers', where: TIGER_SITES[9]!.at, after: { [FOUND_KEY]: 1 << 9 }, sign: paid(FIND_REASON), says: ['법후', '법후 골목 안쪽 호랑이'] },
  tigers: { topic: 'hidden_tigers', before: { [FOUND_KEY]: ALL_FOUND - 1 }, where: TIGER_SITES[0]!.at, after: { [FOUND_KEY]: ALL_FOUND }, sign: paid(FIND_REASON), says: ['10마리 다 찾은', '서관 뒤뜰 호랑이', '고대 황금호랑이 수호자'] },
  drift: { topic: 'drift_zones', where: gateOf(HAIRPIN), after: { [driftKey(HAIRPIN.id)]: 431 }, sign: paid('driftzone:' + HAIRPIN.id), says: ['개운사길 헤어핀', '431점'] },
  // Without a star there is no pay, and only the gate tells the feed to look.
  slow: { topic: 'drift_zones', where: gateOf(HILL), after: { [driftKey(HILL.id)]: 120 }, sign: drive, says: ['고려대로17길', '120점'] },
  king: { topic: 'drift_zones', before: { ...ALL_DRIFTED, [driftKey(OGEORI.id)]: 1900 }, where: gateOf(OGEORI), after: { [driftKey(OGEORI.id)]: 2345, [DRIFT_DONE_KEY]: 1 }, sign: paid('driftzone:complete'), says: ['4곳 별 12개', '안암오거리 빅 코너', '2,345점', '안암 드리프트 킹'] },
  cat: { topic: 'cat_shelters', where: at(CAT_SITES[0]!), after: { [FED_KEY]: 1 }, sign: press, says: ['애기능 치즈 쉼터', '애기능 동산 숲길 가장자리'] },
  cats: { topic: 'cat_shelters', before: { [FED_KEY]: ALL_FED - 0b100 }, where: at(CAT_SITES[2]!), after: { [FED_KEY]: ALL_FED }, sign: press, says: ['급식소 5곳 다', '다람쥐길 삼색이 쉼터', '고대 냥이 수호자'] },
  delivery: { topic: 'delivery_express', where: DROP_SPOTS[0]!.at, after: { [DONE_KEY]: 1, [BEST_STREAK_KEY]: 1 }, sign: paid(PAY_REASON), says: ['고려대 정문 앞', /첫 배달|처음/] },
  combo: { topic: 'delivery_express', before: { [DONE_KEY]: 2, [BEST_STREAK_KEY]: 2 }, where: DROP_SPOTS[4]!.at, after: { [DONE_KEY]: 3, [BEST_STREAK_KEY]: 3 }, sign: paid(PAY_REASON), says: ['3연속', '민주광장'] },
  regular: { topic: 'delivery_express', before: { [DONE_KEY]: 9, [BEST_STREAK_KEY]: 4 }, where: DROP_SPOTS[7]!.at, after: { [DONE_KEY]: 10 }, sign: paid(PAY_REASON), says: ['10건', '안암병원 정문 보도', '픽업존 3곳'] },
};

/** Many short games, so that every post begins once. */
let v4Told: readonly FeedPost[] | null = null;
function tellingV4(): readonly FeedPost[] {
  if (v4Told) return v4Told;
  const told: FeedPost[] = [], play = (before: Progress, after: Progress, where: readonly [number, number]): void => { told.push(...once(before, after, where)); };
  for (const q of TIGER_SITES) { play({}, { [FOUND_KEY]: 1 << q.index }, q.at); play({ [FOUND_KEY]: ALL_FOUND - (1 << q.index) }, { [FOUND_KEY]: ALL_FOUND }, q.at); }
  for (const z of DRIFT_ZONES) { play({}, { [driftKey(z.id)]: z.goals[0] }, gateOf(z)); play({ ...ALL_DRIFTED, [driftKey(z.id)]: z.goals[1] }, ALL_DRIFTED, gateOf(z)); }
  for (const q of CAT_SITES) { play({}, { [FED_KEY]: 1 << q.index }, at(q)); play({ [FED_KEY]: ALL_FED - (1 << q.index) }, { [FED_KEY]: ALL_FED }, at(q)); }
  for (const q of DROP_SPOTS) for (const n of [1, 2, 3, 5]) play({ [DONE_KEY]: n - 1, [BEST_STREAK_KEY]: n - 1 }, { [DONE_KEY]: n, [BEST_STREAK_KEY]: n }, q.at);
  return v4Told = told;
}
const wordsIn = (p: { title: string; body: string; comments: readonly string[] }): string => [p.title, p.body, ...p.comments].join('\n');

// ---- V4 words

test('v4 words: the topics and the talk of V3 are letter for letter the same, and every list of before is as long as before', () => {
  const old = { scripts: V3.map((t) => CAMPUS_SCRIPTS[t]), talk: DAILY.map((t) => CAMPUS_SCRIPTS[t].posts) };
  assert.equal(createHash('sha256').update(JSON.stringify(old)).digest('hex'), 'f0c69de88c5d143ca792e3aa2ceaf6710c9621f564ba2f73ce5a64277815dd09');
  assert.deepEqual([CAMPUS_TOPICS.length, V3.length, Object.keys(CAMPUS_SCRIPTS).length, Object.keys(FEED_TEMPLATES).length], [12, 4, 16, 34]);
});

test('v4 words: four new topics with 19 posts, all of them known to the feed', () => {
  assert.deepEqual(V4, ['hidden_tigers', 'drift_zones', 'cat_shelters', 'delivery_express']);
  const count = (t: CampusTopic): Record<string, number> => { const n: Record<string, number> = {}; for (const p of CAMPUS_SCRIPTS[t].posts) n[p.kind] = (n[p.kind] ?? 0) + 1; return n; };
  assert.deepEqual(count('hidden_tigers'), { one: 3, all: 2 });
  assert.deepEqual(count('drift_zones'), { record: 3, all: 2 });
  assert.deepEqual(count('cat_shelters'), { one: 3, all: 1 });
  assert.deepEqual(count('delivery_express'), { first: 3, combo: 1, regular: 1 });
  assert.equal(V4_POSTS.length, 19);
  for (const t of V4) {
    assert.ok(['자유게시판', '실시간 제보', '캠퍼스 목격', '교통·생활'].includes(FEED_TEMPLATES[t].board), t);
    assert.ok(FEED_TEMPLATES[t].cooldownS >= 20, t);
    assert.deepEqual(FEED_TEMPLATES[t].posts, CAMPUS_SCRIPTS[t].posts.map((p) => [p.title, p.body]));
    assert.deepEqual(FEED_TEMPLATES[t].comments, CAMPUS_SCRIPTS[t].posts.flatMap((p) => p.comments));
  }
});

test('v4 words: Korean, short enough for the phone, 2 or 3 comments, and nothing said twice', () => {
  const seen = new Set<string>(), fresh = (text: string): void => { assert.ok(!seen.has(text), 'twice: ' + text); seen.add(text); };
  for (const t of OLD_TOPICS) for (const p of FEED_TEMPLATES[t].posts) p.forEach(fresh);
  for (const p of [...[...CAMPUS_TOPICS, ...V3].flatMap((t) => CAMPUS_SCRIPTS[t].posts), ...V4_POSTS, ...V4_TALK]) [p.title, p.body, ...p.comments].forEach(fresh);
  for (const p of [...V4_POSTS, ...V4_TALK]) {
    assert.ok(p.title.length >= 8 && p.title.length <= 44, p.title);
    assert.ok(p.body.length >= 12 && p.body.length <= 90, p.body);
    assert.ok(p.comments.length === 2 || p.comments.length === 3, p.title);
    for (const c of p.comments) assert.ok(c.length >= 4 && c.length <= 40, c);
    for (const text of [p.title, p.body, ...p.comments]) { assert.match(text, /[가-힣]/); assert.equal(text, text.trim().replace(/ {2,}/g, ' ')); }
  }
});

test('v4 words: every written post can come up, and none has a gap', () => {
  const told = tellingV4();
  assert.ok(told.every((p) => V4.includes(p.topic as CampusTopic)));
  assert.equal(told.length, 2 * (TIGER_TOTAL + ZONE_COUNT + CAT_COUNT) + 4 * DROP_SPOTS.length, 'one post for every deed');
  for (const p of told) {
    assert.doesNotMatch(wordsOf(p) + p.place, /[{}]|undefined|NaN|Infinity|‘’|\(\)|null| {2,}/, wordsOf(p));
    assert.ok(p.title.length <= 60 && p.body.length <= 110, p.title + '\n' + p.body);
  }
  const pattern = (text: string): RegExp => new RegExp('^' + text.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '.+') + '$');
  for (const t of V4) for (const p of CAMPUS_SCRIPTS[t].posts) assert.ok(told.some((q) => q.topic === t && pattern(p.title).test(q.title) && pattern(p.body).test(q.body)), t + ': ' + p.title);
});

// ---- V4 facts

test('v4 facts: each statue, zone, shelter and drop is quoted as its own module writes it', () => {
  const told = tellingV4(), of = (t: CampusTopic): FeedPost[] => told.filter((p) => p.topic === t);
  of('hidden_tigers').forEach((p, i) => { const q = TIGER_SITES[Math.floor(i / 2)]!; assert.equal(p.place, q.zone); if (!p.title.startsWith('‘' + TIGER_TITLE)) assert.ok(wordsOf(p).includes('‘' + q.name + '’'), p.title); });
  of('drift_zones').forEach((p, i) => { const z = DRIFT_ZONES[Math.floor(i / 2)]!; assert.equal(p.place, z.place); assert.ok(wordsOf(p).includes(z.name) && wordsOf(p).includes(z.goals[i % 2 ? 2 : 0].toLocaleString('ko-KR') + '점'), wordsOf(p)); });
  of('cat_shelters').forEach((p, i) => { const q = CAT_SITES[Math.floor(i / 2)]!; assert.equal(p.place, q.place); assert.ok(wordsOf(p).includes(q.name), p.title); });
  of('delivery_express').forEach((p, i) => { assert.equal(p.place, DROP_SPOTS[Math.floor(i / 4)]!.label); });
});

test('v4 facts: titles and numbers are those of the modules, and none of them is written a second time in the feed', () => {
  assert.deepEqual([TIGER_TOTAL, ZONE_COUNT, DRIFT_STARS, CAT_COUNT, DROP_SPOTS.length, PICKUP_HUBS.length], [10, 4, 12, 5, 8, 3]);
  const all = (t: CampusTopic): string => CAMPUS_SCRIPTS[t].posts.filter((p) => p.kind === 'all').map(wordsIn).join('\n');
  assert.equal(all('hidden_tigers').split(TIGER_TITLE).length - 1, 2);
  assert.equal(all('drift_zones').split(DRIFT_TITLE).length - 1, 2);
  assert.ok(all('cat_shelters').includes(CAT_TITLE));
  const source = readFileSync(new URL('../../src/ui/phone_apps/everytime_campus.ts', import.meta.url), 'utf8');
  const theirs = [
    FOUND_KEY, FED_KEY, DONE_KEY, BEST_STREAK_KEY, ...DRIFT_ZONES.map((z) => driftKey(z.id)), 'driftzone.', TIGER_TITLE, DRIFT_TITLE, CAT_TITLE,
    ...TIGER_SITES.map((q) => q.name), ...DRIFT_ZONES.map((z) => z.name), ...CAT_SITES.map((q) => q.name), QUESTION_COUNT + '문항', EVENT_COUNT + '종',
  ];
  for (const text of theirs) assert.ok(!source.includes(text), text);
});

test('v4 facts: how far somebody is', () => {
  const nth = (topic: CampusTopic, key: string, mask: number, more: number): string => wordsOf(once({ [key]: mask }, { [key]: mask | more })[0]!) + topic;
  assert.match(nth('hidden_tigers', FOUND_KEY, 0b11, 1 << 9), /10마리 중에 3마리째/);
  assert.match(nth('hidden_tigers', FOUND_KEY, 0b11, 1 << 5), /3\/10/);
  assert.match(nth('cat_shelters', FED_KEY, 0b1, 1 << 4), /5곳 중에 2곳째/);
});

// ---- V4 deeds

for (const [name, d] of Object.entries(V4_DEEDS)) {
  test('v4 deed: ' + name + ' is on the feed after 2 to 5 seconds, with comments and likes', () => {
    for (const phase of [0, 0.4, 1.1, 1.6, 7.3]) {
      const w = new World({ ...d.before });
      w.go(d.where); w.run(0.2 + phase);
      const start = w.now;
      act(w, d);
      w.run(5 + DT);
      assert.deepEqual(w.deeds.map((p) => p.topic), [d.topic], 'phase ' + phase);
      const { post, at: when } = w.out.find((q) => q.post.topic === d.topic)!, { likes } = post;
      assert.ok(when - start >= 2 && when - start <= 5 + DT, String(when - start));
      w.run(25);
      assert.ok(post.comments.length >= 2 && post.comments.length <= 3, String(post.comments.length));
      assert.ok(post.likes > likes);
      const text = CAMPUS_SCRIPTS[d.topic].posts.flatMap((p) => p.comments), all = wordsOf(post) + '\n' + post.place;
      for (const c of post.comments) assert.ok(text.includes(c.text), c.text);
      for (const part of d.says) assert.ok(typeof part === 'string' ? all.includes(part) : part.test(all), String(part) + ' in ' + all);
    }
  });
}

test('v4 deed: a drift that brings neither a first record nor a star is no news', () => {
  const key = driftKey(S_CURVE.id), [one, two] = S_CURVE.goals;
  assert.equal(once({}, { [key]: 1 }).length, 1);
  assert.deepEqual(once({ [key]: one }, { [key]: two - 1 }), []);
  assert.deepEqual(once({ [key]: two }, { [key]: one }), []);
  assert.equal(once({ [key]: one }, { [key]: two }).length, 1);
  assert.deepEqual(once({ ...ALL_DRIFTED }, { [key]: S_CURVE.goals[2] + 500 }), [], 'the king was told before');
  assert.deepEqual(once({}, { [DRIFT_DONE_KEY]: 1 }), [], 'a title without the stars');
});

test('v4 deed: a rider is told about at the first delivery, at a combo and at every fifth one', () => {
  const w = new World(), kinds: (string | null)[] = [];
  w.run(1);
  for (let n = 1; n <= 11; n++) {
    const { length } = w.deeds;
    w.progress[DONE_KEY] = n; w.progress[BEST_STREAK_KEY] = Math.min(n, 6); w.pay(PAY_REASON, 5000); w.run(40);
    const fresh = w.posts('delivery_express').slice(w.deeds.slice(0, length).filter((p) => p.topic === 'delivery_express').length);
    assert.ok(fresh.length <= 1);
    kinds.push(!fresh[0] ? null : fresh[0].title.includes('연속') ? 'combo' : fresh[0].title.includes('건 채운') ? 'regular' : 'first');
  }
  assert.deepEqual(kinds, ['first', 'combo', 'combo', null, 'regular', null, null, null, null, 'regular', null]);
});

test('v4 deed: two finds one after the other are two posts in other words, the same shelter twice is one', () => {
  const w = new World(); w.run(1);
  for (const mask of [0b1, 0b11, 0b111]) { w.progress[FOUND_KEY] = mask; w.press(); w.run(8); }
  assert.equal(new Set(w.posts('hidden_tigers').map((p) => p.body.replace(/\d+/g, ''))).size, 3);
  for (let i = 0; i < 3; i++) { w.progress[FED_KEY] = 0b1; w.press(); w.run(8); }
  assert.equal(w.posts('cat_shelters').length, 1);
});

test('v4 deed: the four at once come one after the other, and leave the topics of before alone', () => {
  const w = new World({ ...FULL, ...V3_FULL });
  w.run(1); Object.assign(w.progress, V4_FULL); w.press(); w.run(10);
  assert.deepEqual(w.deeds.map((p) => p.topic).sort(), [...V4].sort());
  assert.equal(new Set(w.out.map((q) => q.at)).size, w.out.length);
});

test('v4 deed: the same seed and the same deeds give the same feed', () => {
  const play = (): unknown => { const w = new World(); for (const d of Object.values(V4_DEEDS)) { act(w, d); w.run(12); } return w.out; };
  assert.deepEqual(play(), play());
});

// ---- V4 baseline and broken saves

test('v4 baseline: an old save says nothing, only what is added is told, and a new game starts from nothing', () => {
  const w = new World({ ...V4_FULL });
  for (let i = 0; i < 40; i++) { w.press(); w.run(1); }
  assert.deepEqual(w.deeds, []);
  assert.deepEqual(once({ [FED_KEY]: 0b00111, [FOUND_KEY]: 0b1 }, { [FED_KEY]: 0b01111 }).map((p) => [p.topic, p.place]), [['cat_shelters', CAT_SITES[3]!.place]]);
  w.clearedSave = true; w.press(); w.run(4);
  w.clearedSave = false; w.progress = { [FOUND_KEY]: 1 }; w.press(); w.run(6);
  assert.equal(topics(w), 'hidden_tigers');
});

test('v4 save: a damaged value says nothing, and does not hide the next real deed', () => {
  const bad: readonly unknown[] = [-1, -64, 0.5, Number.NaN, Infinity, -Infinity, 1e300, 'x', '3', null, undefined, true, {}, [1]];
  const real: readonly (readonly [string, number, CampusTopic])[] = [[FOUND_KEY, 1, 'hidden_tigers'], [FED_KEY, 1, 'cat_shelters'], [DONE_KEY, 1, 'delivery_express'], ...DRIFT_ZONES.map((z) => [driftKey(z.id), z.goals[0], 'drift_zones'] as const)];
  for (const [key, good, topic] of real) for (const value of bad) {
    const w = new World(), label = key + ' = ' + String(value);
    w.run(1); (w.progress as Record<string, unknown>)[key] = value; w.press(); w.run(6);
    assert.equal(topics(w), '', label);
    w.progress[key] = good; w.press(); w.run(6);
    assert.deepEqual(w.deeds.map((p) => p.topic), [topic], label);
    assert.doesNotMatch(wordsOf(w.deeds[0]!), /undefined|NaN|Infinity|[{}]/, label);
  }
  for (const [key, all] of [[FOUND_KEY, ALL_FOUND], [FED_KEY, ALL_FED]] as const) for (const mask of [all + 1, all + 2, 2 ** 31, 2 ** 40]) assert.deepEqual(once({}, { [key]: mask }), [], key + ' = ' + mask);
  assert.deepEqual(once({}, { [driftKey(HAIRPIN.id)]: MAX_SCORE + 1 }), []);
  assert.deepEqual(once({ [DONE_KEY]: 3, [BEST_STREAK_KEY]: 1 }, { [BEST_STREAK_KEY]: 9 }), [], 'a streak without a delivery');
});

test('v4 save: a value that breaks and comes back is no news', () => {
  const w = new World({ ...V4_FULL }); w.run(1);
  for (const broken of [Number.NaN, -3, Infinity]) {
    for (const key of Object.keys(V4_FULL)) w.progress[key] = broken;
    w.press(); w.run(4); Object.assign(w.progress, V4_FULL); w.press(); w.run(10);
  }
  assert.deepEqual(w.deeds, []);
});

test('v4 save: a save that throws or is broken does no harm, and old finds stay quiet when it comes back', () => {
  const answers: readonly (() => unknown)[] = [() => { throw new Error('storage is blocked'); }, () => null, () => undefined, () => ({ status: 'corrupt' }), () => ({ status: 'ok', save: null }), () => ({ status: 'ok', save: { progress: null } })];
  for (const answer of answers) {
    const w = new World({ ...V4_FULL }); w.answer = answer; w.feed.reset();
    for (let i = 0; i < 6; i++) { w.pay(PAY_REASON, 100); w.press(); w.run(1); }
    w.answer = null; w.press(); w.run(8);
    assert.deepEqual(w.deeds, []);
    w.answer = answer; w.press(); w.run(4);
    w.answer = null; w.progress[DONE_KEY] = 15; w.press(); w.run(6);
    assert.equal(topics(w), 'delivery_express');
  }
});

test('v4 save: works with the real port on a storage', () => {
  const cells = new Map<string, string>(), port = createSave({ getItem: (k) => cells.get(k) ?? null, setItem: (k, v) => { cells.set(k, v); }, removeItem: (k) => { cells.delete(k); } });
  const w = new World(); w.answer = () => port.read(); w.feed.reset(); w.run(1);
  port.write(saveOf({ ...V4_FULL })); w.press(); w.run(12);
  assert.deepEqual(w.deeds.map((p) => p.topic).sort(), [...V4].sort());
});

test('v4 reading: somebody on foot at a statue, a shelter, a gate or a drop does not keep the feed looking', () => {
  for (const where of [TIGER_SITES[0]!.at, at(CAT_SITES[0]!), gateOf(HAIRPIN), DROP_SPOTS[0]!.at]) {
    const w = new World({ ...V4_FULL }); w.go(where); w.run(8);
    const { reads } = w; w.run(60);
    assert.ok(w.reads - reads <= 60 / IDLE_LOOK_S, String(w.reads - reads));
  }
});

// ---- V4 everyday talk

const LANTERN_TALK = V4_TALK.filter((p) => /초롱|전구/.test(p.title));

test('v4 talk: 14 new posts, each standing at a place of its module', () => {
  assert.deepEqual([CAMPUS_V4_TALK.campus_life.length, CAMPUS_V4_TALK.campus_weather_night.length], [10, 4]);
  const about = (spots: readonly (readonly [number, number])[]): number => V4_TALK.filter((p) => spots.some((q) => q.join() === p.at!.join())).length;
  const district = (id: string): [number, number][] => LANTERN_SPANS.filter((q) => q.district === id).map((q) => midOf(q.id));
  assert.deepEqual([about(district('chamsari')), about(district('beophu'))], [2, 2]);
  assert.equal(about(SPORT_PROPS.map(at)), 4);
  for (const zone of ['nokji_field', 'hwajeong_gym', 'aegineung']) assert.ok(about(SPORT_PROPS.filter((q) => q.zone === zone).map(at)) >= 1, zone);
  assert.deepEqual([KIOSK_SITES, LANTERN_SITES, PAYPHONE_SITES].map((list) => about(list.map(at))), [1, 1, 1]);
  const rumours = V4_TALK.filter((p) => p.title.includes(QUESTION_COUNT + '문항') || p.title.includes(EVENT_COUNT + '종'));
  assert.equal(rumours.length, 3);
  assert.equal(about(QUIZ_SPOTS.map((q) => q.at)), 2);
  assert.equal(V4_TALK.length, 14);
  for (const p of V4_TALK) assert.ok(p.place && p.at!.every(Number.isFinite) && !/[{}]|undefined|NaN/.test(wordsIn(p) + p.place), p.title);
});

test('v4 talk: places and numbers are those of the modules', () => {
  const by = (word: string): (typeof V4_TALK)[number] => V4_TALK.find((p) => p.title.includes(word))!;
  assert.equal(by('딴 동네').place, LANTERN_SPANS.find((q) => q.id === 'chamsari_3')!.label);
  assert.equal(by('석등').place, LANTERN_SITES[2]!.label);
  assert.equal(by('공중전화').place, PAYPHONE_SITES[0]!.label);
  assert.equal(by('골대').place, spotOf('sprint').place); assert.equal(by('철봉').place, spotOf('hoops').place);
  assert.ok(by('초롱불').body.includes(LANTERN_SPANS.filter((q) => q.district === 'chamsari').length + '줄'));
  assert.ok(by('키오스크').body.includes(KIOSK_SITES.length + '곳'));
  assert.ok(by('외운 선배').body.includes(ROUND_SIZE + '문제씩'));
});

/** Everyday posts of a long stay in one weather, with those from before the game. */
const stay = (set: (w: World) => void): Set<string> => {
  const w = new World({}, { start: false }), shown = new Set<string>(); set(w); w.feed.start(); w.tick();
  for (const p of w.feed.posts) shown.add(p.title);
  w.run(75 * 60, 0.25);
  for (const p of w.posts(...DAILY)) shown.add(p.title);
  return shown;
};

test('v4 talk: every new post comes up, and the lanterns only on a dry night, when they shine', () => {
  const day = stay((w) => { w.environment.setClock(13 * 60); }), night = stay((w) => { w.environment.setClock(23 * 60); }), rain = stay((w) => { w.environment.setClock(23 * 60); w.environment.setWeather('rain', 0); });
  for (const p of V4_TALK) assert.ok(day.has(p.title) || night.has(p.title), p.kind + ': ' + p.title);
  assert.equal(LANTERN_TALK.length, 4);
  for (const p of LANTERN_TALK) { assert.equal(p.kind, 'night'); assert.deepEqual([day.has(p.title), night.has(p.title), rain.has(p.title)], [false, true, false], p.title); }
  for (const p of V4_TALK.filter((q) => q.kind === 'day')) assert.ok(!night.has(p.title) && !rain.has(p.title), p.title);
  const w = new World(); w.environment.setClock(23 * 60);
  assert.ok(glowOf(w.environment.night) > 0.9);
});

test('v4 talk: at night the lanterns come before the talk of any hour, and the nearest string first', () => {
  for (const id of ['chamsari_3', 'chamsari_6', 'beophu_1', 'beophu_3']) {
    const w = new World({}, { start: false }); w.environment.setClock(23 * 60); w.go(midOf(id)); w.feed.start(); w.tick();
    assert.equal(w.feed.posts[0]!.place, LANTERN_SPANS.find((q) => q.id === id)!.label);
    assert.ok(w.feed.posts.every((p) => p.topic === 'campus_weather_night'));
  }
});

test('v4 talk: somebody at a goal, the bars, a kiosk, a lantern stone or a phone reads about it first', () => {
  for (const q of [...SPORT_PROPS.filter((p) => ['goal_south', 'dugout_home', 'pullup_plaza', 'sign_grove'].includes(p.id)), KIOSK_SITES[1]!, LANTERN_SITES[2]!, PAYPHONE_SITES[0]!]) {
    const w = new World({}, { start: false }); w.go(at(q)); w.feed.start(); w.tick();
    assert.equal(w.feed.posts[0]!.title, V4_TALK.find((p) => p.at!.join() === at(q).join())!.title, q.id);
  }
});
// ==== V5: things found for their owners, call taxis, and talk about photo arches, murals, roof signs, lit crossings, fallen leaves, banners and plaza props

import { BEST_STREAK_KEY as TAXI_STREAK_KEY, comboBonus as taxiBonus, DONE_KEY as TAXI_KEY, EARNED_KEY, PAY_REASON as FARE_REASON, STANDS, TAXI_STOPS, TITLE as TAXI_TITLE, TITLE_RIDES } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { ALL_FOUND as ALL_RETURNED, FIND_REASON as RETURN_REASON, FOUND_KEY as LOST_KEY, ITEM_TOTAL, LOST_FOUND_TITLE, LOST_ITEMS, spotOf as lostSpot } from '../../src/gameplay/campus_lost_and_found/catalog.ts';
import { glowOf as neonOf, ROOF_SIGNS, ZONE_LABELS as ROOF_LABELS } from '../../src/places/anam_rooftop_signs/sites.ts';
import { CROSSWALK_SITES } from '../../src/places/anam_smart_crosswalks/sites.ts';
import { DESIGNS as BANNER_DESIGNS } from '../../src/places/anam_street_banners/atlas.ts';
import { BANNER_SITES } from '../../src/places/anam_street_banners/sites.ts';
import { DESIGNS as MURAL_DESIGNS } from '../../src/places/anam_street_murals/atlas.ts';
import { MURAL_SITES } from '../../src/places/anam_street_murals/sites.ts';
import { CARPET_SITES, DISTRICT_LABELS as CARPET_LABELS } from '../../src/places/campus_autumn_carpet/sites.ts';
import { HEADLINE } from '../../src/places/campus_photo_frames/sign.ts';
import { FRAME_COUNT, lightStrength, PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { SHUTTLE_BUS_SITES } from '../../src/places/ku_hero_props/sites.ts';
import { BOLLARD_SITES, UMBRELLA_SITES } from '../../src/places/ku_plaza_props_b4/sites.ts';
import { CAMPUS_V5_TALK, CAMPUS_V5_TOPICS } from '../../src/ui/phone_apps/everytime_campus.ts';

const V5: readonly CampusTopic[] = CAMPUS_V5_TOPICS;
const V5_POSTS = V5.flatMap((t) => CAMPUS_SCRIPTS[t].posts), V5_TALK = [...CAMPUS_V5_TALK.campus_life, ...CAMPUS_V5_TALK.campus_weather_night];
const OLD_TALK = [...DAILY.flatMap((t) => CAMPUS_SCRIPTS[t].posts), ...V4_TALK];
const V5_FULL: Progress = { [LOST_KEY]: ALL_RETURNED, [TAXI_KEY]: 14, [TAXI_STREAK_KEY]: 6, [EARNED_KEY]: 60_000 };
const [TUMBLER, CARD] = [LOST_ITEMS.at(-1)!, LOST_ITEMS[0]!];
const V5_DEEDS: Readonly<Record<string, Deed>> = {
  lost: { topic: 'lost_and_found', where: lostSpot(LOST_ITEMS[4]!), after: { [LOST_KEY]: 1 << 4 }, sign: paid(RETURN_REASON), says: ['호랑이 키링', '4.18기념관'] },
  angel: { topic: 'lost_and_found', before: { [LOST_KEY]: ALL_RETURNED - (1 << 9) }, where: lostSpot(TUMBLER), after: { [LOST_KEY]: ALL_RETURNED }, sign: paid(RETURN_REASON), says: ['텀블러', '참살이길 카페거리', '안암의 수호천사', '10개'] },
  fare: { topic: 'taxi_dispatch', where: TAXI_STOPS[4]!.at, after: { [TAXI_KEY]: 1, [TAXI_STREAK_KEY]: 1 }, sign: paid(FARE_REASON), says: ['하나스퀘어 앞', '콜택시'] },
  combo: { topic: 'taxi_dispatch', before: { [TAXI_KEY]: 4, [TAXI_STREAK_KEY]: 2 }, where: TAXI_STOPS[6]!.at, after: { [TAXI_KEY]: 5, [TAXI_STREAK_KEY]: 3 }, sign: paid(FARE_REASON), says: ['3연속', '참살이길 초입'] },
  master: { topic: 'taxi_dispatch', before: { [TAXI_KEY]: 9, [TAXI_STREAK_KEY]: 5 }, where: TAXI_STOPS[7]!.at, after: { [TAXI_KEY]: 10, [TAXI_STREAK_KEY]: 6 }, sign: paid(FARE_REASON), says: ['10번', '화정체육관 진입로', '안암 베스트 드라이버'] },
};

let v5Told: readonly FeedPost[] | null = null;
/** Many short games: every item as the first and as the last one, then every stop with an ordinary ride, a combo and the title. */
function tellingV5(): readonly FeedPost[] {
  if (v5Told) return v5Told;
  const told: FeedPost[] = [], play = (before: Progress, after: Progress, where: readonly [number, number]): void => { told.push(...once(before, after, where)); };
  for (const q of LOST_ITEMS) { play({}, { [LOST_KEY]: 1 << q.index }, lostSpot(q)); play({ [LOST_KEY]: ALL_RETURNED - (1 << q.index) }, { [LOST_KEY]: ALL_RETURNED }, lostSpot(q)); }
  for (const q of TAXI_STOPS) for (const [n, row] of [[1, 1], [5, 3], [TITLE_RIDES, 4]] as const) play({ [TAXI_KEY]: n - 1, [TAXI_STREAK_KEY]: row - 1 }, { [TAXI_KEY]: n, [TAXI_STREAK_KEY]: row }, q.at);
  return v5Told = told;
}
const kindOf = (p: FeedPost): string => CAMPUS_SCRIPTS[p.topic as CampusTopic].posts.find((q) => new RegExp('^' + q.title.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '.+') + '$').test(p.title))!.kind;

// ---- V5 words

test('v5 words: every post, comment, board and cooldown of V1 to V4 is letter for letter the same', () => {
  const before = [...CAMPUS_TOPICS, ...V3, ...V4], old = { scripts: before.map((t) => CAMPUS_SCRIPTS[t]), talk: CAMPUS_V4_TALK, templates: before.map((t) => FEED_TEMPLATES[t]) };
  assert.equal(before.length, 20);
  assert.equal(createHash('sha256').update(JSON.stringify(old)).digest('hex'), 'a71e04da658c652daef3b7547ef5e1c2c596047b5b0937885fd4020957e596fa');
  assert.deepEqual([Object.keys(CAMPUS_SCRIPTS).length, Object.keys(FEED_TEMPLATES).length, V4.length], [16, 34, 4]);
});

test('v5 words: two new topics with ten posts, both known to the feed', () => {
  assert.deepEqual(V5, ['lost_and_found', 'taxi_dispatch']);
  const count = (t: CampusTopic): Record<string, number> => { const n: Record<string, number> = {}; for (const p of CAMPUS_SCRIPTS[t].posts) n[p.kind] = (n[p.kind] ?? 0) + 1; return n; };
  assert.deepEqual(count('lost_and_found'), { one: 3, all: 2 });
  assert.deepEqual(count('taxi_dispatch'), { ride: 2, combo: 1, master: 2 });
  for (const t of V5) {
    assert.ok(['자유게시판', '실시간 제보', '캠퍼스 목격', '교통·생활'].includes(FEED_TEMPLATES[t].board), t);
    assert.ok(FEED_TEMPLATES[t].cooldownS >= 20, t);
    assert.deepEqual(FEED_TEMPLATES[t].posts, CAMPUS_SCRIPTS[t].posts.map((p) => [p.title, p.body]));
    assert.deepEqual(FEED_TEMPLATES[t].comments, CAMPUS_SCRIPTS[t].posts.flatMap((p) => p.comments));
  }
});

test('v5 words: Korean, short enough for the phone, 2 or 3 comments, and nothing said twice', () => {
  const seen = new Set<string>(), fresh = (text: string): void => { assert.ok(!seen.has(text), 'twice: ' + text); seen.add(text); };
  for (const t of OLD_TOPICS) { for (const p of FEED_TEMPLATES[t].posts) p.forEach(fresh); for (const c of FEED_TEMPLATES[t].comments) seen.add(c); }
  for (const p of [...[...CAMPUS_TOPICS, ...V3, ...V4].flatMap((t) => CAMPUS_SCRIPTS[t].posts), ...V4_TALK]) for (const text of [p.title, p.body, ...p.comments]) seen.add(text);
  for (const p of [...V5_POSTS, ...V5_TALK]) {
    [p.title, p.body, ...p.comments].forEach(fresh);
    assert.ok(p.title.length >= 8 && p.title.length <= 44, p.title);
    assert.ok(p.body.length >= 12 && p.body.length <= 90, p.body);
    assert.ok(p.comments.length === 2 || p.comments.length === 3, p.title);
    for (const c of p.comments) assert.ok(c.length >= 4 && c.length <= 40, c);
    for (const text of [p.title, p.body, ...p.comments]) { assert.match(text, /[가-힣]/); assert.equal(text, text.trim().replace(/ {2,}/g, ' ')); }
  }
});

test('v5 words: every written post can come up, and none has a gap', () => {
  const told = tellingV5();
  assert.equal(told.length, 2 * ITEM_TOTAL + 3 * TAXI_STOPS.length, 'one post for every deed');
  for (const p of told) {
    assert.doesNotMatch(wordsOf(p) + p.place, /[{}]|undefined|NaN|Infinity|‘’|\(\)|null| {2,}/, wordsOf(p));
    assert.ok(p.title.length <= 60 && p.body.length <= 110, p.title + '\n' + p.body);
  }
  const pattern = (text: string): RegExp => new RegExp('^' + text.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '.+') + '$');
  for (const t of V5) for (const p of CAMPUS_SCRIPTS[t].posts) assert.ok(told.some((q) => q.topic === t && pattern(p.title).test(q.title) && pattern(p.body).test(q.body)), t + ': ' + p.title);
  const known: Partial<Record<CampusTopic, readonly string[]>> = { lost_and_found: ['place', 'name', 'count', 'total'], taxi_dispatch: ['place', 'done', 'streak'] };
  for (const t of V5) for (const p of CAMPUS_SCRIPTS[t].posts) for (const [, name] of wordsIn(p).matchAll(/\{(\w+)\}/g)) assert.ok(known[t]!.includes(name!), t + ': ' + name);
});

// ---- V5 facts

test('v5 facts: a return names its own item, place and number', () => {
  assert.deepEqual([ITEM_TOTAL, LOST_FOUND_TITLE], [10, '안암의 수호천사']);
  tellingV5().filter((p) => p.topic === 'lost_and_found').forEach((p, i) => {
    const q = LOST_ITEMS[Math.floor(i / 2)]!, words = wordsOf(p);
    assert.equal(p.place, q.zone); assert.ok(words.includes('‘' + q.name + '’'), words);
    assert.equal(kindOf(p), i % 2 ? 'all' : 'one');
  });
  // The three wordings one after the other. Each says which return it was.
  const says = [/분실물 10개 중에 4개째/, /4\/10/, /물건이 4개래요/];
  for (const q of LOST_ITEMS.slice(3, 6)) {
    const before = LOST_ITEMS.filter((o) => o !== q).slice(0, 3).reduce((n, o) => n | (1 << o.index), 0);
    assert.match(once({ [LOST_KEY]: before }, { [LOST_KEY]: before | (1 << q.index) }, lostSpot(q))[0]!.body, says[q.index % 3]!);
  }
  const all = CAMPUS_SCRIPTS.lost_and_found.posts.filter((p) => p.kind === 'all').map(wordsIn);
  for (const words of all) { assert.ok(words.includes(LOST_FOUND_TITLE)); assert.ok(words.includes(ITEM_TOTAL + '개') || words.includes('{total}개')); }
});

test('v5 facts: nobody gives away an item that is still lost', () => {
  for (const q of LOST_ITEMS) for (const before of [0, 0b11, 0b1010101010, 0b0101010101].map((m) => m & ~(1 << q.index))) {
    const mask = before | (1 << q.index), post = once({ [LOST_KEY]: before }, { [LOST_KEY]: mask }, lostSpot(q))[0]!, words = wordsOf(post) + '\n' + post.place;
    for (const o of LOST_ITEMS.filter((r) => (mask & (1 << r.index)) === 0)) for (const secret of [o.name, o.zone, o.hint, o.ownerReply]) assert.ok(!words.includes(secret), secret + ' in ' + words);
  }
  // What is written down beforehand names none of them, neither the reactions nor the everyday talk.
  for (const p of V5_POSTS) for (const o of LOST_ITEMS) for (const secret of [o.name, o.zone, o.hint]) assert.ok(!wordsIn(p).includes(secret), secret);
  for (const p of V5_TALK) for (const o of LOST_ITEMS) { assert.ok(!wordsIn(p).includes(o.name), o.name); assert.ok(Math.hypot(p.at![0] - o.x, p.at![1] - o.z) > 10, p.title); }
});

test('v5 facts: a ride names the stop beside the player, and the numbers of the taxi are its own', () => {
  assert.deepEqual([STANDS.length, TITLE_RIDES, TAXI_TITLE], [4, 10, '안암 베스트 드라이버']);
  const told = tellingV5().filter((p) => p.topic === 'taxi_dispatch');
  told.forEach((p, i) => { const q = TAXI_STOPS[Math.floor(i / 3)]!; assert.equal(p.place, q.label); assert.ok(wordsOf(p).includes(q.label), wordsOf(p)); assert.equal(kindOf(p), ['ride', 'combo', 'master'][i % 3]); });
  const ride = CAMPUS_SCRIPTS.taxi_dispatch.posts.filter((p) => p.kind === 'ride').map(wordsIn).join('\n'), master = CAMPUS_SCRIPTS.taxi_dispatch.posts.filter((p) => p.kind === 'master').map(wordsIn);
  assert.ok(ride.includes('승강장이 ' + STANDS.length + '곳') && ride.includes(STANDS[0]!.label + ' 말고'));
  assert.ok(STANDS.some((q) => q.label.includes('역 앞')), 'a comment says so');
  assert.ok(master[0]!.includes('운행 ' + TITLE_RIDES + '번 채운')); for (const words of master) assert.ok(words.includes('‘' + TAXI_TITLE + '’'));
  const nth = (n: number, stop: number): string => once({ [TAXI_KEY]: n - 1 }, { [TAXI_KEY]: n }, TAXI_STOPS[stop]!.at)[0]!.body;
  assert.match(nth(7, 0), /운행 7번 하셨대/); assert.match(nth(TITLE_RIDES, 1), /10번째 운행/);
  assert.match(once({ [TAXI_KEY]: 3, [TAXI_STREAK_KEY]: 1 }, { [TAXI_KEY]: 7, [TAXI_STREAK_KEY]: 5 })[0]!.title, /콜택시 5연속/);
});

test('v5 facts: keys, titles, names and coordinates are not written a second time in the feed', () => {
  const source = readFileSync(new URL('../../src/ui/phone_apps/everytime_campus.ts', import.meta.url), 'utf8');
  const theirs = [
    LOST_KEY, TAXI_KEY, TAXI_STREAK_KEY, "'taxi.", "'lost_found", LOST_FOUND_TITLE, TAXI_TITLE, ...LOST_ITEMS.map((q) => q.name), ...TAXI_STOPS.map((q) => q.label).filter((label) => !OLD_TALK.some((p) => wordsIn(p).includes(label))),
    ...ROOF_SIGNS.map((q) => q.name), ...PHOTO_FRAME_SITES.map((q) => String(q.x)), ...BANNER_SITES.map((q) => q.label), ...CARPET_SITES.map((q) => q.label),
    ITEM_TOTAL + '개', TITLE_RIDES + '번', STANDS.length + '곳', FRAME_COUNT + '곳', MURAL_SITES.length + '점', ROOF_SIGNS.length + '개', CROSSWALK_SITES.length + '곳', CARPET_SITES.length + '그루', BANNER_SITES.length + '장', SHUTTLE_BUS_SITES.length + '대라고',
  ];
  for (const text of theirs) assert.ok(!source.includes(text), text);
  for (const p of V5_TALK) for (const v of p.at!) if (!Number.isInteger(v)) assert.ok(!source.includes(String(v)), String(v));
});

// ---- V5 deeds

for (const [name, d] of Object.entries(V5_DEEDS)) {
  test('v5 deed: ' + name + ' is on the feed after 2 to 5 seconds, with comments and likes', () => {
    for (const phase of [0, 0.4, 1.1, 1.6, 7.3]) {
      const w = new World({ ...d.before });
      w.go(d.where); w.run(0.2 + phase);
      const start = w.now;
      act(w, d);
      w.run(5 + DT);
      assert.deepEqual(w.deeds.map((p) => p.topic), [d.topic], 'phase ' + phase);
      const { post, at: when } = w.out.find((q) => q.post.topic === d.topic)!, { likes } = post;
      assert.ok(when - start >= 2 && when - start <= 5 + DT, String(when - start));
      w.run(25);
      assert.ok(post.comments.length >= 2 && post.comments.length <= 3, String(post.comments.length));
      assert.ok(post.likes > likes);
      const own = CAMPUS_SCRIPTS[d.topic].posts.filter((p) => p.kind === kindOf(post)).flatMap((p) => p.comments);
      for (const c of post.comments) assert.ok(own.includes(c.text), c.text);
      for (const part of d.says) assert.ok((wordsOf(post) + '\n' + post.place).includes(part as string), part + ' in ' + wordsOf(post));
    }
  });
}

test('v5 deed: two returns one after the other are two posts in other words, the same one again is none', () => {
  const w = new World(); w.run(1);
  for (const mask of [0b1, 0b11, 0b111, 0b111, 0b011, 0b111]) { w.progress[LOST_KEY] = mask; w.pay(RETURN_REASON, 1500); w.run(8); }
  const posts = w.posts('lost_and_found');
  assert.deepEqual(posts.map((p) => p.place), LOST_ITEMS.slice(0, 3).map((q) => q.zone));
  assert.equal(new Set(posts.map((p) => p.title.replace(/‘.*’/, ''))).size, 3);
});

test('v5 deed: the whole set is told once, also when several items come back at once', () => {
  const w = new World({ [LOST_KEY]: ALL_RETURNED - (1 << CARD.index) - (1 << TUMBLER.index) }); w.run(1);
  w.progress[LOST_KEY] = ALL_RETURNED; w.press(); w.run(30); w.press(); w.run(30);
  assert.deepEqual(w.posts('lost_and_found').map(kindOf), ['all']);
});

test('v5 deed: every ride is told, the first full combo and the tenth ride in words of their own', () => {
  const rides = (streakAt: (n: number) => number): string[] => {
    const w = new World(); w.run(1);
    for (let n = 1; n <= 12; n++) { w.go(TAXI_STOPS[n % 8]!.at); w.progress[TAXI_KEY] = n; w.progress[TAXI_STREAK_KEY] = streakAt(n); w.pay(FARE_REASON, 4000); w.run(40); }
    assert.equal(w.posts('taxi_dispatch').length, 12);
    return w.posts('taxi_dispatch').map(kindOf);
  };
  const combo = [1, 2, 3, 4].find((n) => taxiBonus(n) === taxiBonus(99))!;
  assert.equal(combo, 3);
  assert.deepEqual(rides((n) => n), ['ride', 'ride', 'combo', 'ride', 'ride', 'ride', 'ride', 'ride', 'ride', 'master', 'ride', 'ride']);
  assert.deepEqual(rides((n) => Math.min(n, 2)), Array.from({ length: 12 }, (_, i) => (i === 9 ? 'master' : 'ride')));
  assert.deepEqual(rides((n) => (n < 10 ? Math.min(n, 2) : 3)), Array.from({ length: 12 }, (_, i) => (i === 9 ? 'master' : 'ride')), 'the title is the greater deed');
});

test('v5 deed: rides within the cooldown are one post, and both wordings take turns', () => {
  const w = new World(); w.run(1);
  for (let n = 1; n <= 3; n++) { w.progress[TAXI_KEY] = n; w.pay(FARE_REASON, 4000); w.run(8); }
  assert.equal(w.posts('taxi_dispatch').length, 1);
  w.run(30); w.progress[TAXI_KEY] = 4; w.pay(FARE_REASON, 4000); w.run(6);
  assert.equal(new Set(w.posts('taxi_dispatch').map((p) => p.title.includes('친절'))).size, 2);
});

test('v5 deed: both at once come one after the other, and leave the topics of before alone', () => {
  const w = new World({ ...FULL, ...V3_FULL, ...V4_FULL });
  w.run(1); Object.assign(w.progress, V5_FULL); w.press(); w.run(10);
  assert.deepEqual(w.deeds.map((p) => p.topic).sort(), [...V5].sort());
  assert.equal(new Set(w.out.map((q) => q.at)).size, w.out.length);
  // A delivery and a shuttle ride are kept under names much like those of the taxi.
  assert.deepEqual(once({}, { [DONE_KEY]: 1, [BEST_STREAK_KEY]: 1 }).map((p) => p.topic), ['delivery_express']);
  assert.deepEqual(once({}, { [FOUND_KEY]: 1 }).map((p) => p.topic), ['hidden_tigers']);
});

test('v5 deed: the same seed and the same deeds give the same feed', () => {
  const play = (): unknown => { const w = new World(); for (const d of Object.values(V5_DEEDS)) { act(w, d); w.run(12); } return w.out; };
  assert.deepEqual(play(), play());
});

// ---- V5 baseline and broken saves

test('v5 baseline: an old save says nothing, only what is added is told, and a new game starts from nothing', () => {
  const w = new World({ ...V5_FULL });
  for (let i = 0; i < 40; i++) { w.press(); w.run(1); }
  assert.deepEqual(w.deeds, []);
  assert.deepEqual(once({ [LOST_KEY]: 0b00111, [TAXI_KEY]: 5 }, { [LOST_KEY]: 0b01111 }).map((p) => [p.topic, p.place]), [['lost_and_found', LOST_ITEMS[3]!.zone]]);
  w.clearedSave = true; w.press(); w.run(4);
  w.clearedSave = false; w.progress = { [LOST_KEY]: 1, [TAXI_KEY]: 1 }; w.press(); w.run(8);
  assert.equal(topics(w).split(',').sort().join(), 'lost_and_found,taxi_dispatch');
});

test('v5 save: a damaged value says nothing, and does not hide the next real deed', () => {
  const bad: readonly unknown[] = [-1, -64, 0.5, 2.5, Number.NaN, Infinity, -Infinity, 1e300, 1e12, 2 ** 40, 'x', '3', null, undefined, true, {}, [1]];
  for (const [key, topic] of [[LOST_KEY, 'lost_and_found'], [TAXI_KEY, 'taxi_dispatch']] as const) for (const value of bad) {
    const w = new World(), label = key + ' = ' + String(value);
    w.run(1); (w.progress as Record<string, unknown>)[key] = value; w.press(); w.run(6);
    assert.equal(topics(w), '', label);
    w.progress[key] = 1; w.press(); w.run(6);
    assert.deepEqual(w.deeds.map((p) => p.topic), [topic], label);
    assert.doesNotMatch(wordsOf(w.deeds[0]!), /undefined|NaN|Infinity|[{}]/, label);
  }
  for (const mask of [ALL_RETURNED + 1, ALL_RETURNED + 2, 2 ** 31]) assert.deepEqual(once({}, { [LOST_KEY]: mask }), [], String(mask));
});

test('v5 save: a damaged streak is never told, and the ride beside it still is', () => {
  for (const value of [-3, 3.5, Number.NaN, Infinity, 1e300, 1e12, 6, '3', null, {}] as const) {
    const w = new World({ [TAXI_KEY]: 4, [TAXI_STREAK_KEY]: 2 }); w.run(1);
    w.progress[TAXI_KEY] = 5; (w.progress as Record<string, unknown>)[TAXI_STREAK_KEY] = value; w.pay(FARE_REASON, 4000); w.run(40);
    assert.deepEqual(w.posts('taxi_dispatch').map(kindOf), ['ride'], String(value));
    w.progress[TAXI_KEY] = 6; w.progress[TAXI_STREAK_KEY] = 3; w.pay(FARE_REASON, 4000); w.run(6);
    assert.match(w.posts('taxi_dispatch').at(-1)!.title, /콜택시 3연속/, String(value));
  }
  assert.deepEqual(once({ [TAXI_KEY]: 5 }, { [TAXI_STREAK_KEY]: 4 }), [], 'a streak without a ride');
  // A combo that was there before is not told again after its record was broken for a while.
  const w = new World({ [TAXI_KEY]: 5, [TAXI_STREAK_KEY]: 3 }); w.run(1);
  w.progress[TAXI_STREAK_KEY] = Number.NaN; w.press(); w.run(4);
  w.progress[TAXI_KEY] = 6; w.progress[TAXI_STREAK_KEY] = 4; w.pay(FARE_REASON, 4000); w.run(6);
  assert.deepEqual(w.posts('taxi_dispatch').map(kindOf), ['ride']);
});

test('v5 save: a value that breaks and comes back is no news', () => {
  const w = new World({ ...V5_FULL }); w.run(1);
  for (const broken of [Number.NaN, -3, Infinity]) {
    for (const key of Object.keys(V5_FULL)) w.progress[key] = broken;
    w.press(); w.run(4); Object.assign(w.progress, V5_FULL); w.press(); w.run(10);
  }
  assert.deepEqual(w.deeds, []);
});

test('v5 save: a save that throws or is broken does no harm, and works with the real port on a storage', () => {
  const answers: readonly (() => unknown)[] = [() => { throw new Error('storage is blocked'); }, () => null, () => ({ status: 'corrupt' }), () => ({ status: 'ok', save: null }), () => ({ status: 'ok', save: { progress: null } })];
  for (const answer of answers) {
    const w = new World({ ...V5_FULL }); w.run(1); w.answer = answer;
    for (let i = 0; i < 6; i++) { w.pay(FARE_REASON, 100); w.run(1); }
    w.answer = null; w.press(); w.run(8);
    assert.deepEqual(w.deeds, []);
    w.progress[TAXI_KEY] = 15; w.pay(FARE_REASON, 100); w.run(6);
    assert.equal(topics(w), 'taxi_dispatch');
  }
  const cells = new Map<string, string>(), port = createSave({ getItem: (k) => cells.get(k) ?? null, setItem: (k, v) => { cells.set(k, v); }, removeItem: (k) => { cells.delete(k); } });
  const w = new World(); w.answer = () => port.read(); w.feed.reset(); w.run(1);
  port.write(saveOf({ ...V5_FULL })); w.press(); w.run(12);
  assert.deepEqual(w.deeds.map((p) => p.topic).sort(), [...V5].sort());
});

test('v5 reading: somebody on foot at a stop or where something was lost does not keep the feed looking', () => {
  for (const where of [TAXI_STOPS[0]!.at, TAXI_STOPS[6]!.at, lostSpot(CARD), lostSpot(TUMBLER)]) {
    const w = new World({ ...V5_FULL }); w.go(where); w.run(8);
    const { reads } = w; w.run(60);
    assert.ok(w.reads - reads <= 60 / IDLE_LOOK_S, String(w.reads - reads));
  }
});

// ---- V5 everyday talk

const standing = (list: readonly { readonly x: number; readonly z: number }[], posts = V5_TALK): typeof V5_TALK => posts.filter((p) => list.some((q) => q.x === p.at![0] && q.z === p.at![1]));
const TREES = CARPET_SITES.map((q) => q.tree), WALKS = CROSSWALK_SITES.map((q) => ({ x: q.at[0], z: q.at[1] }));

test('v5 talk: 24 new posts, each standing at a place of its module, in the weather and at the hour of the thing', () => {
  assert.deepEqual([CAMPUS_V5_TALK.campus_life.length, CAMPUS_V5_TALK.campus_weather_night.length], [12, 12]);
  const kinds = (list: Parameters<typeof standing>[0]): string => standing(list).map((p) => p.kind).sort().join();
  assert.equal(kinds(PHOTO_FRAME_SITES), 'day,dry,dry,night');
  assert.equal(kinds(MURAL_SITES), 'any,day,dry,dry');
  assert.equal(kinds(ROOF_SIGNS), 'night,night,night,night');
  assert.equal(kinds(WALKS), 'night,night,night,night');
  assert.equal(kinds(TREES), 'dry,dry,rain,rain');
  assert.deepEqual([BANNER_SITES, BOLLARD_SITES, SHUTTLE_BUS_SITES, UMBRELLA_SITES].map(kinds), ['any', 'dry', 'day', 'rain']);
  assert.equal(new Set(V5_TALK.map((p) => p.at!.join())).size, V5_TALK.length);
  for (const p of V5_TALK) assert.ok(p.place && !/[{}]|undefined|NaN|\($| $/.test(wordsIn(p) + p.place), p.title);
  // Nothing of the day in the script of weather and night, where it would come before everything else.
  assert.deepEqual([...new Set(CAMPUS_V5_TALK.campus_weather_night.map((p) => p.kind))].sort(), ['night', 'rain']);
  assert.ok(CAMPUS_V5_TALK.campus_life.every((p) => ['any', 'day', 'dry'].includes(p.kind)));
});

test('v5 talk: arches, murals and signs are described as they are drawn', () => {
  const own = <T extends { readonly x: number; readonly z: number }>(list: readonly T[], p: (typeof V5_TALK)[number]): T => list.find((q) => q.x === p.at![0] && q.z === p.at![1])!;
  const arches = standing(PHOTO_FRAME_SITES);
  assert.equal(arches.length, FRAME_COUNT);
  for (const p of arches) assert.equal(p.place, own(PHOTO_FRAME_SITES, p).title);
  assert.ok(HEADLINE.endsWith('1905') && arches.some((p) => p.body.includes('1905 적힌')));
  assert.ok(wordsIn(arches[0]!).includes(PHOTO_FRAME_SITES[0]!.view.name)); assert.ok(arches[2]!.title.includes(PHOTO_FRAME_SITES[2]!.view.name));
  assert.ok(wordsIn(arches[3]!).includes(FRAME_COUNT + '곳이래'));

  const murals = standing(MURAL_SITES), looks = murals.map((p) => own(MURAL_SITES, p));
  murals.forEach((p, i) => { assert.ok(looks[i]!.label.startsWith(p.place!)); assert.ok(!p.place!.includes(',')); });
  assert.deepEqual(looks.map((q) => [q.zone, q.design]), [['chamsari', 0], ['godae_front', 1], ['beophu', 3], ['godae_front', 2]]);
  assert.match(murals[0]!.title, /참살이길.*호랑이/); assert.match(MURAL_DESIGNS[0].title, /호랑이 포효/);
  for (const word of ['자유', '정의', '진리']) assert.ok(MURAL_DESIGNS[1].words.includes(word) && murals[1]!.title.includes(word));
  assert.ok(MURAL_DESIGNS[3].words.includes('입실렌티') && murals[2]!.title.includes('입실렌티') && looks[2]!.label.includes('빌라'));
  assert.ok(looks[3]!.wall === 'brick' && /벽돌 벽에 커피랑 음악/.test(murals[3]!.title) && murals[3]!.body.includes(MURAL_SITES.length + '점'));

  const neon = standing(ROOF_SIGNS), signs = neon.map((p) => own(ROOF_SIGNS, p));
  assert.deepEqual(signs.map((q) => q.zone), ['goryeodae_ro', 'chamsari', 'ogeori', 'anam_ro']);
  neon.forEach((p, i) => { assert.ok(ROOF_LABELS[signs[i]!.zone].startsWith(p.place!)); assert.ok(!p.place!.includes('(')); if (i < 3) assert.ok(wordsIn(p).includes('‘' + signs[i]!.name + '’')); });
  assert.ok(signs[1]!.sub.includes('순대') && signs[3]!.sub === '증명 · 졸업' && signs[3]!.name.includes('사진관'));
  assert.ok(neon[3]!.body.includes(ROOF_SIGNS.length + '개'));
});

test('v5 talk: crossings, leaves, banners and props are described as they are drawn', () => {
  const walks = standing(WALKS), crossed = walks.map((p) => CROSSWALK_SITES.find((q) => q.at.join() === p.at!.join())!);
  assert.deepEqual(crossed.map((q) => q.road).sort(), ['고려대로', '고려대로', '안암로', '안암로']);
  walks.forEach((p, i) => { assert.ok(crossed[i]!.label.startsWith(p.place!)); assert.ok(!p.place!.includes('(')); });
  assert.ok(walks[0]!.body.includes(crossed[0]!.road)); assert.ok(walks[3]!.body.includes(CROSSWALK_SITES.length + '곳'));

  const leaves = standing(TREES), trees = leaves.map((p) => CARPET_SITES.find((q) => q.tree.x === p.at![0] && q.tree.z === p.at![1])!);
  leaves.forEach((p, i) => { assert.equal(p.place, CARPET_LABELS[trees[i]!.district]); assert.ok(p.title.includes(trees[i]!.tree.kind === 'maple' ? '단풍' : '은행'), p.title); });
  assert.deepEqual(trees.map((q) => q.tree.kind).sort(), ['ginkgo', 'ginkgo', 'maple', 'maple']);
  assert.match(leaves[0]!.body, /바람 불 때마다/); assert.ok(leaves[1]!.body.includes(CARPET_SITES.length + '그루')); for (const p of leaves.slice(2)) assert.match(wordsIn(p), /젖|비 맞은/);

  const [banner] = standing(BANNER_SITES), cloth = BANNER_SITES.find((q) => q.x === banner!.at![0])!, print = BANNER_DESIGNS[cloth.design];
  assert.deepEqual([print.ground, print.big.join(''), banner!.place], ['crimson', '민족고대', cloth.label]);
  assert.ok(banner!.title.includes('크림슨') && banner!.body.includes('민족고대') && banner!.body.includes(BANNER_SITES.length + '장'));
  const [tiger] = standing(BOLLARD_SITES), [bus] = standing(SHUTTLE_BUS_SITES), [rack] = standing(UMBRELLA_SITES);
  assert.equal(BOLLARD_SITES.find((q) => q.x === tiger!.at![0])!.zone, 'main_gate');
  assert.deepEqual([bus!.place, rack!.place], ['교우회관', '중앙도서관']);
  assert.ok(bus!.body.includes(SHUTTLE_BUS_SITES.length + '대') && SHUTTLE_BUS_SITES.some((q) => q.zone === 'science_plaza'));
});

/** Everyday titles in the order in which they come up for somebody who stays at one place. */
function reading(where: readonly [number, number], clock: number, rain: boolean, minutes: number): string[] {
  const w = new World({}, { start: false }); w.environment.setClock(clock * 60); if (rain) w.environment.setWeather('rain', 0);
  w.go(where); w.feed.start(); w.tick();
  const first = w.feed.posts.map((p) => p.title); w.run(minutes * 60, 0.25);
  return [...first, ...w.posts(...DAILY).map((p) => p.title)];
}

test('v5 talk: somebody at the place reads about it first, when hour and weather fit', () => {
  for (const p of V5_TALK) assert.equal(reading(p.at!, p.kind === 'night' ? 23 : 13, p.kind === 'rain', 0)[0], p.title);
  const w = new World(); w.environment.setClock(23 * 60);
  assert.ok(neonOf(w.environment.night) > 0.9 && lightStrength(w.environment.night) > 0.9, 'signs and arches shine at that hour');
});

test('v5 talk: from far away the talk of before is said first, then all of the new one, each in its hour and weather', () => {
  for (const [clock, rain, fits] of [[13, false, ['any', 'dry', 'day']], [23, false, ['any', 'dry', 'night']], [13, true, ['any', 'rain']]] as const) {
    const old = OLD_TALK.filter((p) => (fits as readonly string[]).includes(p.kind)), fresh = V5_TALK.filter((p) => (fits as readonly string[]).includes(p.kind));
    const near = fresh.filter((p) => Math.hypot(p.at![0], p.at![1]) <= 120), size = old.length + fresh.length;
    const titles = reading([0, 0], clock, rain, size * 2.6).slice(0, size);
    assert.deepEqual([...titles].sort(), [...old, ...fresh].map((p) => p.title).sort(), 'everything once before anything twice');
    assert.deepEqual(titles.slice(0, old.length + near.length).sort(), [...old, ...near].map((p) => p.title).sort());
  }
});

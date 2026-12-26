/**
 * NPC dialogue V5: lost things that went back, the taxi of 안암, the highest title of the codex, and the new sights of the campus and its streets.
 * Checked: the words, their facts against the modules that own them, that nobody says where a lost thing lies, when somebody recognises the
 * player, damaged saves, when a line fits, and that callers without deedsV5 get exactly what they got before.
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
import { BEST_STREAK_KEY, DONE_KEY, TAXI_STOPS, TITLE, TITLE_RIDES } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { CODEX_COUNT, CODEX_MILESTONES, CODEX_RANK_KEY, CODEX_RANKS, milestoneById, rankIndexFor } from '../../src/gameplay/campus_codex/catalog.ts';
import { ALL_FOUND, FOUND_KEY, ITEM_TOTAL, LOST_FOUND_TITLE, LOST_ITEMS } from '../../src/gameplay/campus_lost_and_found/catalog.ts';
import { EVENT_COUNT } from '../../src/gameplay/dynamic_events/catalog.ts';
import type { Game } from '../../src/gameplay/game.ts';
import { buildGreeting, buildGreetReply } from '../../src/gameplay/npc_interactions/dialogue.ts';
import {
  CAMPUS_LINES, NO_DEEDS, readTalkDeeds, readTalkDeedsV4, readTalkDeedsV5, RECOGNITIONS, talkDeedsV4Of, talkDeedsV5Of,
} from '../../src/gameplay/npc_interactions/dialogue_campus.ts';
import { CAMPUS_LINES_V3, NO_DEEDS_V3, praiseV3For, RECOGNITIONS_V3 } from '../../src/gameplay/npc_interactions/dialogue_campus_v3.ts';
import { CAMPUS_LINES_V4, isLocalV4, linesV4For, NO_DEEDS_V4, praiseV4For, RECOGNITIONS_V4 } from '../../src/gameplay/npc_interactions/dialogue_campus_v4.ts';
import { CAMPUS_LINES_V5, deedsV5Of, isLocalV5, LEGEND_RANK, linesV5For, NO_DEEDS_V5, praiseV5For, RECOGNITIONS_V5, STREAK_RIDES } from '../../src/gameplay/npc_interactions/dialogue_campus_v5.ts';
import type { DeedIdV5 } from '../../src/gameplay/npc_interactions/dialogue_campus_v5.ts';
import { createNpcInteractions, npcInteractionsOf } from '../../src/gameplay/npc_interactions/module.ts';
import { resolveCampusZone, timeBandOf } from '../../src/gameplay/npc_interactions/types.ts';
import type { CampusZone, DialogueContext, TimeBand } from '../../src/gameplay/npc_interactions/types.ts';
import { glowOf as roofGlow, ROOF_SIGNS } from '../../src/places/anam_rooftop_signs/sites.ts';
import { glowOf as stripGlow } from '../../src/places/anam_smart_crosswalks/materials.ts';
import { CROSSWALK_SITES, STRIP_COUNT } from '../../src/places/anam_smart_crosswalks/sites.ts';
import { DESIGNS } from '../../src/places/anam_street_murals/atlas.ts';
import { MURAL_SITES } from '../../src/places/anam_street_murals/sites.ts';
import { CARPET_SITES, DISTRICT_LABELS } from '../../src/places/campus_autumn_carpet/sites.ts';
import { HEADLINE as ARCH_HEADLINE } from '../../src/places/campus_photo_frames/sign.ts';
import { CAMERA_V_M, FRAME_COUNT, PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { DROOP_M } from '../../src/places/ku_ceremonial_flags/craft.ts';
import { CENTRE_HEIGHT_M, DESIGN, FLAG_SITES, POLE_COUNT, POLES, SIDE_HEIGHT_M } from '../../src/places/ku_ceremonial_flags/sites.ts';
import { HEADLINE as STONE_HEADLINE } from '../../src/places/ku_college_monoliths/plaque.ts';
import { lightStrength as stoneLight, MONOLITH_COUNT, MONOLITH_SITES } from '../../src/places/ku_college_monoliths/sites.ts';
import { BOLLARD_SITES, PROP_SITES, RACK_SITES, TABLE_SITES, UMBRELLA_SITES } from '../../src/places/ku_plaza_props_b4/sites.ts';

const ZONES: readonly CampusZone[] = ['main_campus', 'science', 'chamsari', 'beophu', 'hospital'];
const HOURS: readonly (readonly [TimeBand, number])[] = [['morning', 480], ['lunch', 750], ['afternoon', 960], ['late', 1350], ['late', 60]];
const LINES = ROLES.flatMap((role) => CAMPUS_LINES_V5[role].map((line) => ({ role, ...line })));
const SPOKEN = [...RECOGNITIONS_V5.map((r) => ({ role: r.role, text: r.text })), ...LINES.map((l) => ({ role: l.role, text: l.text }))];
const TEXTS = SPOKEN.map((l) => l.text);
const PRAISE = new Set(RECOGNITIONS_V5.map((r) => r.text)), NEWS = new Set(LINES.map((l) => l.text));
const read = (path: string): string => readFileSync(new URL('../../src/gameplay/npc_interactions/' + path, import.meta.url), 'utf8');
const LEGEND = CODEX_RANKS.at(-1)!;

/** The older sets name the size and the titles of the codex and the number of events, which grow. Hashes leave them out. */
const plain = (t: string): string => {
  const steps = CODEX_RANKS.length;
  return t.replaceAll('도감 ' + CODEX_COUNT + '종', '도감').replaceAll(CODEX_COUNT + '종', '전종').replaceAll(EVENT_COUNT + '종', '여러 종').replaceAll(LEGEND.title, '최고 칭호')
    .replaceAll(CODEX_RANKS[0]!.title, '첫 칭호').replaceAll(CODEX_RANKS[1]!.title, '둘째 칭호').replaceAll(LEGEND.at + '종 이상', '여러 종 이상').replaceAll(steps + '단계', '여러 단계')
    .replaceAll(steps + '번째 칭호', '마지막 칭호').replaceAll('칭호 ' + steps + '개', '칭호 여러 개');
};

const context = (over: Partial<DialogueContext> = {}): DialogueContext => ({
  role: 'student_m', studentRank: 'peer', clockMinutes: 960, timeBand: 'afternoon', weather: 'clear', zone: 'main_campus', credits: 30, warningLevel: 0,
  affinity: 0, recentIncident: false, deeds: NO_DEEDS, deedsV3: NO_DEEDS_V3, deedsV4: NO_DEEDS_V4, deedsV5: NO_DEEDS_V5, heard: new Set(), ...over,
});
const stream = (seed: number): (() => number) => createRandom(seed).stream('npc');
const wordsFor = (deed: DeedIdV5, role: Role): readonly string[] => praiseV5For(role, new Set([deed]));

/** For every deed: a save where it is only just done, and one that is a single step short of it. */
const CASES: Readonly<Record<DeedIdV5, readonly [done: Record<string, number>, short: Record<string, number>]>> = {
  lost_found_first: [{ [FOUND_KEY]: 0b1000 }, { [FOUND_KEY]: 0 }],
  lost_found_all: [{ [FOUND_KEY]: ALL_FOUND }, { [FOUND_KEY]: ALL_FOUND - 1 }],
  taxi_first: [{ [DONE_KEY]: 1 }, { [DONE_KEY]: 0 }],
  taxi_streak: [{ [BEST_STREAK_KEY]: STREAK_RIDES }, { [BEST_STREAK_KEY]: STREAK_RIDES - 1 }],
  taxi_master: [{ [DONE_KEY]: TITLE_RIDES }, { [DONE_KEY]: TITLE_RIDES - 1 }],
  codex_v7_legend: [{ [CODEX_RANK_KEY]: CODEX_RANKS.length - 1 }, { [CODEX_RANK_KEY]: CODEX_RANKS.length - 2 }],
};
const DEEDS = Object.keys(CASES) as DeedIdV5[];

const TOPICS = {
  photo: /포토 아치/, mural: /벽화/, rooftop: /옥상.*네온/, crosswalk: /LED 바닥신호등/, carpet: /낙엽/, flags: /게양대/, monolith: /표지석/, props: /볼라드|거치대|야외 테이블/,
} as const;
type Topic = keyof typeof TOPICS;
const about = (topic: Topic): typeof LINES => LINES.filter((l) => TOPICS[topic].test(l.text));

// ---- the words

test('V5-1. 분량: 업적 반응 40종 이상, 소문·꿀팁 70종 이상, 합계 110종 이상이고 모든 역할이 반응 3종, 소문 5종, 주제 3가지를 넘긴다', () => {
  assert.ok(RECOGNITIONS_V5.length >= 40, 'recognitions: ' + RECOGNITIONS_V5.length);
  assert.ok(LINES.length >= 70, 'lines: ' + LINES.length);
  assert.ok(SPOKEN.length >= 110);
  assert.equal(ROLES.length, 13);
  assert.deepEqual(Object.keys(CAMPUS_LINES_V5).sort(), [...ROLES].sort());
  for (const role of ROLES) {
    const own = CAMPUS_LINES_V5[role], praise = RECOGNITIONS_V5.filter((r) => r.role === role);
    assert.ok(praise.length >= 3 && praise.length <= 5, role + ' recognises ' + praise.length);
    assert.ok(own.length >= 5 && own.length <= 7, role + ' has ' + own.length);
    const topics = Object.values(TOPICS).filter((form) => own.some((l) => form.test(l.text)));
    assert.ok(topics.length >= 5, role + ' knows ' + topics.length + ' topics');
  }
});

test('V5-2. 전수: 중복 0, 미치환 자리표시 0, 한국어, 길이 적정', () => {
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

test('V5-3. 기존 대사와 겹치지 않고, V2, V3, V4 목록은 한 글자도 바뀌지 않았다', () => {
  const old = new Set([
    ...[...RECOGNITIONS, ...RECOGNITIONS_V3, ...RECOGNITIONS_V4].map((r) => r.text),
    ...ROLES.flatMap((role) => [...CAMPUS_LINES[role], ...CAMPUS_LINES_V3[role], ...CAMPUS_LINES_V4[role]].map((l) => l.text)),
  ]);
  const source = read('dialogue.ts');
  for (const t of TEXTS) {
    assert.ok(!old.has(t), t);
    assert.ok(!source.includes(t), t);
  }
  // Taken from main 2c8cb60, before dialogue_campus_v5.ts existed.
  assert.equal(
    createHash('sha256').update(plain(JSON.stringify([CAMPUS_LINES, RECOGNITIONS, CAMPUS_LINES_V3, RECOGNITIONS_V3, CAMPUS_LINES_V4, RECOGNITIONS_V4]))).digest('hex'),
    'f135d41f925bf029231c89b9d2c94dbe33f065e254128423ab2714fa133fa890',
  );
});

test('V5-4. 신규 경관 8가지를 각각 여섯 역할 이상이 전하고, 모든 소문이 그중 하나를 말한다', () => {
  assert.equal(Object.keys(TOPICS).length, 8);
  for (const topic of Object.keys(TOPICS) as Topic[]) assert.ok(new Set(about(topic).map((l) => l.role)).size >= 6, topic);
  assert.deepEqual(LINES.filter((l) => !Object.values(TOPICS).some((form) => form.test(l.text))).map((l) => l.text), []);
  for (const form of [/볼라드/, /우산 거치대/, /야외 테이블/, /킥보드 거치대/]) assert.ok(LINES.filter((l) => form.test(l.text)).length >= 2, String(form));
});

test('V5-5. 말투: 교수는 하게체, 경비원과 의사는 합쇼체, 나머지는 해요체를 쓴다', () => {
  const sentences = (t: string): string[] => t.split(/(?<=[.!?…])\s+/);
  for (const { role, text } of SPOKEN) {
    if (role === 'professor') {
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

test('V5-6. 조사: 따옴표로 묶은 이름과 칭호 뒤의 조사가 받침과 맞는다', () => {
  const closed = (word: string): boolean => (word.charCodeAt(word.length - 1) - 0xac00) % 28 !== 0;
  /** Particles with a form after a final consonant and one after a vowel. */
  const pairs: readonly (readonly [string, string])[] = [['은', '는'], ['이', '가'], ['을', '를'], ['과', '와'], ['이라', '라'], ['이랑', '랑'], ['이로군', '로군'], ['이라는', '라는'], ['이시죠', '시죠'], ['이죠', '죠']];
  const right = new Map(pairs.flatMap(([c, v]) => [[c, true], [v, false]] as const));
  let seen = 0;
  for (const t of TEXTS) for (const [, before, particle] of t.matchAll(/([가-힣])’([가-힣]+)(?=[ ,.?!])/g)) {
    const wants = right.get(particle!);
    if (wants === undefined) { assert.ok(['께는', '도', '에', '께'].includes(particle!), particle + ' in ' + t); continue; }
    assert.equal(wants, closed(before!), t);
    seen++;
  }
  assert.ok(seen >= 12, String(seen));
  // The three titles themselves: two end with a vowel, the highest one of the codex with a consonant.
  assert.deepEqual([LOST_FOUND_TITLE, TITLE, LEGEND.title].map(closed), [false, false, true]);
  for (const wrong of ['’가 되', '’를 ', '’와 ', '’라,', '’라는']) assert.ok(!TEXTS.some((t) => t.includes(LEGEND.title + wrong)), wrong);
});

// ---- the facts

const numbersIn = (form: RegExp): number[] => TEXTS.flatMap((t) => [...t.matchAll(form)].map((m) => Number(m[1]!.replace(',', ''))));
const says = (form: RegExp, right: number): void => {
  const found = numbersIn(form);
  assert.ok(found.length > 0, 'nobody mentions ' + form);
  for (const n of found) assert.equal(n, right, String(form));
};
/** Lines with these words exist, and each of them is told only in the zone given, or everywhere. */
const someone = (form: RegExp): typeof LINES => {
  const found = LINES.filter((l) => form.test(l.text));
  assert.ok(found.length > 0, 'nobody says ' + form);
  return found;
};

test('V5-7. 업적: 수량과 칭호가 세 모듈과 맞고, 칭호를 부르는 사람은 그 업적을 말한다', () => {
  assert.deepEqual([LOST_FOUND_TITLE, TITLE, LEGEND.title], ['안암의 수호천사', '안암 베스트 드라이버', '크림슨 안암의 영원한 전설']);
  assert.deepEqual([ITEM_TOTAL, TITLE_RIDES, STREAK_RIDES, CODEX_COUNT, CODEX_RANKS.length, LEGEND_RANK], [10, 10, 3, 76, 11, 10]);
  const titles: readonly (readonly [DeedIdV5, string])[] = [['lost_found_all', LOST_FOUND_TITLE], ['taxi_master', TITLE], ['codex_v7_legend', LEGEND.title]];
  for (const [deed, title] of titles) {
    const own = RECOGNITIONS_V5.filter((r) => r.deed === deed);
    assert.ok(own.every((r) => r.text.includes('‘' + title + '’')), 'everybody calls the player ' + title);
    assert.ok(RECOGNITIONS_V5.every((r) => r.deed === deed || !r.text.includes(title)) && LINES.every((l) => !l.text.includes(title)), title);
  }
  says(/분실물 (\d+)개/g, ITEM_TOTAL);
  says(/함성도 (\d+)번/g, ITEM_TOTAL);
  says(/운행 (\d+)회/g, TITLE_RIDES);
  says(/(\d+)번 이상 연속/g, STREAK_RIDES);
  says(/(\d+)연속/g, STREAK_RIDES);
  says(/(\d+)번부터/g, STREAK_RIDES);
  says(/도감 (\d+)종/g, CODEX_COUNT);
  says(/(\d+)종 이상/g, LEGEND.at);
  says(/(\d+)단계/g, CODEX_RANKS.length);
  assert.equal(rankIndexFor(LEGEND.at), LEGEND_RANK);
  assert.ok(CODEX_MILESTONES.some((m) => m.id === 'photo_frame_visit') && CODEX_MILESTONES.some((m) => m.id === 'taxi_streak'));
  for (const r of RECOGNITIONS_V5) assert.match(r.text, r.deed.startsWith('lost') ? /분실물/ : r.deed.startsWith('taxi') ? /콜택시/ : /도감/, r.text);
});

test('V5-8. 분실물: 어디에 무엇이 떨어져 있는지는 업적 반응에서도 소문에서도 흘리지 않는다', () => {
  const lost = RECOGNITIONS_V5.filter((r) => r.deed.startsWith('lost_found'));
  assert.ok(lost.length >= 12);
  /** Words that tell a place or a thing. All of them must still be in the catalog. */
  const catalog = LOST_ITEMS.map((q) => [q.name, q.zone, q.hint].join(' ')).join(' ');
  const words = [
    '중앙광장', '민주광장', '정경관', '미래관', '기념관', '경영관', '과학도서관', '녹지운동장', '법학관', '참살이길', '카페', '산책로', '잔디', '벽', '풀밭', '뒤쪽', '하늘정원', '앞에',
    '학생증', '이어폰', '전공책', '장우산', '키링', '파우치', '가운', '머플러', '필통', '형광펜', '텀블러', '열쇠', '충전기',
  ];
  for (const w of words) assert.ok(catalog.includes(w), w);
  const secrets = new Set([...words, ...LOST_ITEMS.flatMap((q) => [q.name, q.zone])]);
  for (const { text } of lost) {
    for (const w of secrets) assert.ok(!text.includes(w), w + ' gives a lost thing away: ' + text);
    assert.doesNotMatch(text, /북쪽|남쪽|동쪽|서쪽|정문|본관|법후|하나스퀘어|애기능|골목|좌표|근처/, text);
  }
  // No rumour speaks of lost things, because the place where it is told would be a hint as well.
  for (const l of LINES) {
    assert.doesNotMatch(l.text, /분실물|잃어버|떨어뜨|주워 주/, l.text);
    for (const q of LOST_ITEMS) assert.ok(!l.text.includes(q.name), l.text);
  }
});

test('V5-9. 수량: 여덟 경관의 숫자가 모두 정본과 맞다', () => {
  const zone = (z: string): number => MURAL_SITES.filter((s) => s.zone === z).length, tree = (k: string): number => CARPET_SITES.filter((s) => s.tree.kind === k).length;
  assert.deepEqual([FRAME_COUNT, MURAL_SITES.length, ROOF_SIGNS.length, CROSSWALK_SITES.length, CARPET_SITES.length, FLAG_SITES.length, POLE_COUNT, MONOLITH_COUNT, PROP_SITES.length], [4, 10, 16, 16, 16, 5, 15, 12, 20]);
  says(/아치(?:가)? (\d+)곳/g, FRAME_COUNT);
  says(/동네 벽화 (\d+)점/g, MURAL_SITES.length);
  says(/참살이길 쪽에만 벽화가 (\d+)점/g, zone('chamsari'));
  says(/그림 (\d+)점/g, zone('chamsari'));
  says(/법후 골목 벽화 (\d+)점/g, zone('beophu'));
  says(/고대앞 벽화 (\d+)점/g, zone('godae_front'));
  says(/옥상 네온(?:이)? (\d+)기/g, ROOF_SIGNS.length);
  says(/바닥신호등[은이] 횡단보도 (\d+)곳/g, CROSSWALK_SITES.length);
  says(/모두 (\d+)줄/g, STRIP_COUNT);
  says(/안암오거리에만 횡단보도 (\d+)곳/g, CROSSWALK_SITES.filter((s) => s.label.startsWith('안암오거리')).length);
  says(/카펫 (\d+)곳/g, CARPET_SITES.length);
  says(/은행나무 (\d+)곳/g, tree('ginkgo'));
  says(/단풍나무 (\d+)곳/g, tree('maple'));
  says(/게양대(?:는)? (\d+)곳/g, FLAG_SITES.length);
  says(/모두 (\d+)기입니다/g, POLE_COUNT);
  says(/깃발 (\d+)장이 한꺼번에/g, POLE_COUNT);
  says(/깃발 (\d+)장이 나란히/g, POLES.length);
  says(/표지석(?:이)? (\d+)기/g, MONOLITH_COUNT);
  says(/(\d+)기 모두 밤에도/g, MONOLITH_COUNT);
  says(/볼라드가 (\d+)쌍/g, BOLLARD_SITES.length / 2);
  says(/킥보드 거치대가 (\d+)곳/g, RACK_SITES.length);
  says(/캠퍼스에 (\d+)곳 있는데, 똑같은 우산/g, UMBRELLA_SITES.length);
  says(/야외 테이블이 (\d+)곳/g, TABLE_SITES.length);
  says(/통틀어 (\d+)곳/g, TABLE_SITES.length);
  says(/([\d.]+)m쯤/g, CAMERA_V_M);
  says(/깃대가 ([\d.]+)m/g, CENTRE_HEIGHT_M);
  // Every number of the new sights is one of those above, or belongs to daily life.
  for (const l of LINES) {
    const rest = l.text.replace(/(\d+)(곳|점|기|줄|장|쌍)|[\d.]+m|1905라는|4\.18 기념탑|1교시|24시|4년/g, '');
    assert.doesNotMatch(rest, /\d/, l.text);
  }
});

test('V5-10. 이름: 따옴표로 부른 이름은 모두 정본에 있고, 구역 대사는 그것이 실제로 서 있는 구역에서만 나온다', () => {
  type Place = { readonly name: string; readonly x: number; readonly z: number };
  const places: readonly Place[] = [
    ...PHOTO_FRAME_SITES.map((s) => ({ name: s.title, x: s.x, z: s.z })), ...MURAL_SITES.map((s) => ({ name: DESIGNS[s.design].title, x: s.x, z: s.z })), ...ROOF_SIGNS,
    ...CROSSWALK_SITES.map((s) => ({ name: s.label, x: s.at[0], z: s.at[1] })), ...MONOLITH_SITES,
  ];
  let seen = 0;
  for (const l of LINES) for (const [, name] of l.text.matchAll(/‘([^’]+)’/g)) {
    const own = places.filter((p) => p.name === name);
    assert.ok(own.length > 0, name + ' is no name: ' + l.text);
    if (l.zone) assert.ok(own.some((p) => resolveCampusZone(p) === l.zone), name + ' does not stand in ' + l.zone);
    seen++;
  }
  assert.ok(seen >= 25, String(seen));
  /** Whoever speaks of a sight only in one zone has one of its kind there. */
  const spots: Readonly<Record<Topic, readonly { readonly x: number; readonly z: number }[]>> = {
    photo: PHOTO_FRAME_SITES, mural: MURAL_SITES, rooftop: ROOF_SIGNS, crosswalk: CROSSWALK_SITES.map((s) => ({ x: s.at[0], z: s.at[1] })), carpet: CARPET_SITES.map((s) => s.tree),
    flags: FLAG_SITES, monolith: MONOLITH_SITES, props: PROP_SITES,
  };
  for (const topic of Object.keys(TOPICS) as Topic[]) for (const l of about(topic)) if (l.zone) assert.ok(spots[topic].some((s) => resolveCampusZone(s) === l.zone), topic + ' in ' + l.zone + ': ' + l.text);
  assert.deepEqual(ZONES.filter((zone) => !LINES.some((l) => l.zone === zone)), [], 'every zone has words of its own');
});

test('V5-11. 자리와 모습: 말로 옮긴 위치와 생김새가 배치와 맞는다', () => {
  const zoned = (form: RegExp, site: { readonly x: number; readonly z: number }): void => { for (const l of someone(form)) if (l.zone) assert.equal(l.zone, resolveCampusZone(site), l.text); };
  const labelled = <T extends { readonly label: string }>(list: readonly T[], form: RegExp): T => { const f = list.filter((s) => form.test(s.label)); assert.ok(f.length >= 1, String(form)); return f[0]!; };
  zoned(/안암역 남쪽.*킥보드 거치대|킥보드 거치대.*안암역 남쪽/, labelled(RACK_SITES, /^안암역 남쪽.*골목 초입/));
  zoned(/민주광장 북쪽 쉼터에 야외 테이블/, labelled(TABLE_SITES, /민주광장 북쪽.*쉼터/));
  zoned(/야외 테이블.*본관 동편 잔디밭/, labelled(TABLE_SITES, /본관 동편 잔디밭/));
  zoned(/사이언스플라자 옆 녹지에 야외 테이블/, labelled(TABLE_SITES, /사이언스플라자.*녹지/));
  zoned(/하나스퀘어 유리건물 출입구 옆에 우산 거치대/, labelled(UMBRELLA_SITES, /하나스퀘어 유리건물 출입구 옆/));
  zoned(/정문 앞 호랑이 볼라드/, labelled(BOLLARD_SITES, /정문 앞/));
  zoned(/정문 안 은행나무/, labelled(CARPET_SITES, /정문 안 은행나무/).tree);
  zoned(/민주광장 단풍 낙엽/, labelled(CARPET_SITES, /민주광장 단풍나무/).tree);
  zoned(/하나스퀘어 게양대/, labelled(FLAG_SITES, /하나스퀘어/));
  // The picture that is named is the one on that wall.
  for (const [words, wall] of [[/국제관 외벽/, /국제관 외벽/], [/체육생활관.*북악산로/, /북악산로, 체육생활관/], [/그림 속 잔/, /^참살이길과.*상가 옆/], [/어흥 포즈/, /^참살이길 서쪽/]] as const) {
    const { title } = DESIGNS[labelled(MURAL_SITES, wall).design];
    for (const l of someone(words)) assert.ok(l.text.includes('‘' + title + '’'), title + ' in ' + l.text);
  }
  someone(/고대앞 벽화.*붉은 벽돌/);
  assert.ok(MURAL_SITES.some((s) => s.zone === 'godae_front' && s.wall === 'brick'));
  // Leaves of both kinds, or of the one that is named.
  const kinds = (d: keyof typeof DISTRICT_LABELS): string[] => CARPET_SITES.filter((s) => s.district === d).map((s) => s.tree.kind).sort();
  someone(new RegExp(DISTRICT_LABELS.aegi_woods + '.*은행잎이랑 단풍잎'));
  someone(new RegExp(DISTRICT_LABELS.main_hall + '.*은행잎과 단풍잎'));
  assert.deepEqual([kinds('aegi_woods'), kinds('main_hall')], [['ginkgo', 'maple'], ['ginkgo', 'maple']]);
  someone(new RegExp(DISTRICT_LABELS.squirrel_trail + ' 단풍'));
  assert.deepEqual(kinds('squirrel_trail'), ['maple']);
  assert.ok(kinds('chamsari').includes('maple') && kinds('central_plaza').every((k) => k === 'ginkgo'));
  // The national flag flies in the middle of every row, on the tallest pole.
  someone(/가운데에 태극기.*조금 더 높/);
  assert.ok(POLES.find((p) => p.id === 'centre')!.design === DESIGN.taegeukgi && CENTRE_HEIGHT_M > SIDE_HEIGHT_M);
  someone(/비에 젖어 축 늘어진/);
  assert.ok(DROOP_M.wet > DROOP_M.dry * 2);
  // What is written on the stones and arches.
  someone(/1905라는/);
  assert.ok(STONE_HEADLINE.endsWith(' 1905') && ARCH_HEADLINE.endsWith(' 1905'));
  assert.ok(MONOLITH_SITES.every((s) => s.english.length > 0) && /Tiger/.test(MONOLITH_SITES.find((s) => s.id === 'tiger_dome')!.english));
  for (const l of about('photo')) if (/본관 건물/.test(l.text)) assert.ok(PHOTO_FRAME_SITES.some((s) => s.view.name === '본관' && l.text.includes('‘' + s.title + '’')), l.text);
  assert.match(DESIGNS[1].title, /^\S+ · \S+ · \S+$/, 'three words');
  // Both signs that show the way stand where the rider says.
  assert.deepEqual([ROOF_SIGNS.find((s) => s.id === 'gym')!.zone, ROOF_SIGNS.find((s) => s.id === 'copy')!.zone], ['ogeori', 'goryeodae_ro']);
  const copy = ROOF_SIGNS.find((s) => s.id === 'copy')!, station = TAXI_STOPS.find((s) => s.id === 'anam_station')!;
  assert.ok(Math.hypot(copy.x - station.at[0], copy.z - station.at[1]) < 60);
  assert.match(copy.sub, /논문 제본/);
  assert.match(ROOF_SIGNS.find((s) => s.id === 'photo')!.sub, /증명 · 졸업/);
  assert.match(ROOF_SIGNS.find((s) => s.id === 'study')!.name, /24시/);
});

test('V5-12. 야간 조건: 옥상 네온과 바닥신호등 이야기는 심야에만 나오고, 그 시간 내내 불빛은 가장 밝다', () => {
  const lit = LINES.filter((l) => /네온|바닥신호등/.test(l.text));
  assert.ok(lit.length >= 16, String(lit.length));
  for (const l of lit) assert.deepEqual(l.bands, ['late'], l.text);
  const { port } = createEnvironment();
  for (let m = 0; m < 1440; m++) if (timeBandOf(m) === 'late') {
    port.setClock(m);
    assert.equal(roofGlow(port.night), 1, 'minute ' + m);
    assert.equal(stripGlow(port.night, 0), stripGlow(1, 0), 'minute ' + m);
    assert.equal(stoneLight(port.night), 1, 'minute ' + m);
  }
  assert.ok(roofGlow(0) === 0 && stripGlow(0, 0) < stripGlow(1, 0));
  for (const role of ROLES) for (const zone of ZONES) for (const weather of ['clear', 'rain'] as const) for (const [timeBand, clockMinutes] of HOURS) {
    const said = linesV5For(context({ role, zone, timeBand, clockMinutes, weather })).filter((l) => /네온|바닥신호등/.test(l.text));
    if (timeBand !== 'late') assert.deepEqual(said, [], role + ' talks of the night by day');
  }
  // Flags that fly in the wind are not praised in the rain.
  for (const l of LINES) if (/펄럭이(면 응원|는 거)|날리는지/.test(l.text)) assert.equal(l.sky, 'dry', l.text);
});

// ---- what the player has done

test('V5-13. 진행도 요약: 업적 6종이 달성하면 켜지고, 한 걸음 모자라면 꺼져 있다', () => {
  assert.equal(deedsV5Of({}).size, 0);
  assert.equal(DEEDS.length, 6);
  for (const deed of DEEDS) {
    const [done, short] = CASES[deed];
    assert.deepEqual([...deedsV5Of(done)], [deed], deed + ' is done, and nothing else is told');
    assert.ok(!deedsV5Of(short).has(deed), deed + ' is not done yet');
  }
  for (const { index } of LOST_ITEMS) assert.deepEqual([...deedsV5Of({ [FOUND_KEY]: 1 << index })], ['lost_found_first'], 'any first thing counts');
  const rule = milestoneById('taxi_streak')!.rule;
  assert.ok(rule.kind === 'count' && rule.target === STREAK_RIDES);
});

test('V5-14. 진행도 요약: 완주 직전에는 낮은 단계를, 완주하면 높은 단계만 말한다', () => {
  assert.deepEqual([...deedsV5Of(CASES.lost_found_all[1])], ['lost_found_first']);
  assert.deepEqual([...deedsV5Of(CASES.taxi_master[1])], ['taxi_first']);
  assert.deepEqual([...deedsV5Of(CASES.codex_v7_legend[1])], []);
  const rides = (done: number, streak: number): string[] => [...deedsV5Of({ [DONE_KEY]: done, [BEST_STREAK_KEY]: streak })];
  assert.deepEqual(rides(2, 2), ['taxi_first']);
  assert.deepEqual(rides(3, 3), ['taxi_first', 'taxi_streak']);
  assert.deepEqual(rides(9, 9), ['taxi_first', 'taxi_streak']);
  assert.deepEqual(rides(10, 10), ['taxi_master']);
  assert.deepEqual(rides(10, 1), ['taxi_master']);
  assert.deepEqual(rides(250, 40), ['taxi_master'], 'the title stays');
  assert.deepEqual([...deedsV5Of(Object.assign({}, ...DEEDS.map((d) => CASES[d][0])))].sort(), ['codex_v7_legend', 'lost_found_all', 'taxi_master']);
});

test('V5-15. 깨진 값: NaN, 무한대, 음수, 소수, 문자열, 범위를 넘은 값은 0으로 치고 던지지 않는다', () => {
  for (const bad of [null, undefined, 7, 'save', [], true, NaN]) assert.equal(deedsV5Of(bad).size, 0);
  const keys = [FOUND_KEY, DONE_KEY, BEST_STREAK_KEY, CODEX_RANK_KEY];
  for (const value of [NaN, Infinity, -Infinity, -1, -1023, 0, 0.5, 1.5, 3.5, 9.99, 10.5, 1023.5, 2 ** 60, '10', '1023', null, undefined, {}, [], [10], true, 10n]) {
    assert.deepEqual([...deedsV5Of(Object.fromEntries(keys.map((k) => [k, value])))], [], String(value));
    for (const key of keys) assert.deepEqual([...deedsV5Of({ [key]: value })], [], key + ' ' + String(value));
  }
  for (const over of [ALL_FOUND + 1, ALL_FOUND * 2 + 1, 1e12]) assert.equal(deedsV5Of({ [FOUND_KEY]: over }).size, 0, 'mask ' + over);
  for (const over of [LEGEND_RANK + 1, 99, 1e12]) assert.equal(deedsV5Of({ [CODEX_RANK_KEY]: over }).size, 0, 'rank ' + over);
  // One damaged value takes nothing away from the others.
  assert.deepEqual([...deedsV5Of({ [FOUND_KEY]: ALL_FOUND + 1, [DONE_KEY]: NaN, [BEST_STREAK_KEY]: STREAK_RIDES, [CODEX_RANK_KEY]: -1 })], ['taxi_streak']);
  assert.deepEqual([...deedsV5Of({ [FOUND_KEY]: 1, [DONE_KEY]: 4, [BEST_STREAK_KEY]: Infinity })], ['lost_found_first', 'taxi_first']);
});

test('V5-16. 세이브 읽기: 한 번만 읽고, 읽을 수 없으면 V4까지의 답은 그대로이며 V5는 업적 없음이다', () => {
  const save = (answer: () => unknown) => ({ read: answer }) as unknown as Parameters<typeof readTalkDeedsV5>[0];
  const trap = new Proxy({}, { get: () => { throw new Error('broken'); } }), none = { deeds: NO_DEEDS, deedsV3: NO_DEEDS_V3, deedsV4: NO_DEEDS_V4 };
  for (const answer of [
    () => ({ status: 'empty' }), () => ({ status: 'corrupt' }), () => { throw new Error('storage'); }, () => null, () => ({ status: 'ok' }),
    () => ({ status: 'ok', save: { progress: null } }), () => ({ status: 'ok', save: { progress: trap } }),
  ]) {
    assert.deepEqual(readTalkDeedsV5(save(answer)), { ...none, deedsV5: NO_DEEDS_V5 });
    assert.deepEqual(readTalkDeedsV4(save(answer)), none);
  }
  let reads = 0;
  const progress = { ...CASES.taxi_master[0], ...CASES.lost_found_first[0] };
  const all = readTalkDeedsV5(save(() => { reads++; return { status: 'ok', save: { progress } }; }));
  assert.equal(reads, 1);
  assert.deepEqual([...all.deedsV5].sort(), ['lost_found_first', 'taxi_master']);
  assert.deepEqual(all, talkDeedsV5Of(progress));
  assert.deepEqual(talkDeedsV4Of(progress), all, 'what npc_talk.ts puts into a talk holds the fifth set');
  assert.deepEqual(talkDeedsV4Of(null), none);
  assert.deepEqual(talkDeedsV5Of(null), { ...none, deedsV5: NO_DEEDS_V5 });
  assert.deepEqual(Object.keys(readTalkDeeds(save(() => ({ status: 'ok', save: { progress } })))), ['deeds', 'deedsV3']);
});

// ---- who recognises the player

test('V5-17. 업적마다 일곱 역할이 서로 다른 말로 알아보고, 달성 전에는 아무도 말하지 않는다', () => {
  for (const deed of DEEDS) {
    const own = RECOGNITIONS_V5.filter((r) => r.deed === deed);
    assert.ok(own.length >= 7 && new Set(own.map((r) => r.role)).size === own.length, deed);
  }
  for (const role of ROLES) {
    const rng = stream(5), ctx = context({ role });
    for (let i = 0; i < 200; i++) assert.ok(!PRAISE.has(buildGreeting(ctx, rng)) && !PRAISE.has(buildGreetReply(ctx, rng)), role);
  }
});

test('V5-18. 세이브에서 첫마디까지: 달성하면 어울리는 역할이 바로 알아보고, 다른 역할은 모른다', () => {
  for (const deed of DEEDS) for (const role of ROLES) for (let seed = 0; seed < 6; seed++) {
    const words = wordsFor(deed, role), said = buildGreeting(context({ role, deedsV5: deedsV5Of(CASES[deed][0]) }), stream(seed));
    if (words.length) assert.ok(words.includes(said), [deed, role, said].join(' | '));
    else assert.ok(!PRAISE.has(said), [deed, role, said].join(' | '));
  }
  const pairs: readonly (readonly [DeedIdV5, Role])[] = [
    ['lost_found_first', 'guard'], ['lost_found_all', 'professor'], ['taxi_first', 'rider'], ['taxi_streak', 'nurse'], ['taxi_master', 'cheerleader'], ['codex_v7_legend', 'ta'],
  ];
  for (const [deed, role] of pairs) assert.ok(wordsFor(deed, role).length > 0, deed + ' ' + role);
});

test('V5-19. 직전 사고와 학사경고가 먼저이고, 네 세대의 업적은 한 번씩 차례로 말한다', () => {
  const deedsV5 = new Set(DEEDS);
  for (const role of ROLES) for (let seed = 0; seed < 10; seed++) {
    const heard = new Set<string>();
    assert.match(buildGreeting(context({ role, deedsV5, heard, recentIncident: true, warningLevel: 2 }), stream(seed)), /소동|사고|소란|놀랐/);
    assert.match(buildGreeting(context({ role, deedsV5, heard, warningLevel: 2 }), stream(seed)), /학사경고 2단계/);
    assert.equal(heard.size, 0);
  }
  const ctx = context({ role: 'rider', deeds: new Set(['speed_all'] as const), deedsV3: new Set(['delivery_master'] as const), deedsV4: new Set(['drift_king'] as const), deedsV5: new Set<DeedIdV5>(['taxi_master', 'lost_found_all']) });
  const rng = stream(11), opening = Array.from({ length: 5 }, () => buildGreeting(ctx, rng));
  const from = (list: readonly { readonly text: string }[]): number => opening.filter((t) => list.some((r) => r.text === t)).length;
  assert.equal(new Set(opening).size, 5);
  assert.deepEqual([from(RECOGNITIONS), from(RECOGNITIONS_V3), from(RECOGNITIONS_V4), from(RECOGNITIONS_V5)], [1, 1, 1, 2]);
});

test('V5-20. 업적이 아무리 많아도 이미 한 칭찬은 첫마디의 4분의 1쯤만 차지하고, 오래된 것부터 돌아가며 말한다', () => {
  const deeds = new Set(RECOGNITIONS.map((r) => r.deed)), deedsV3 = new Set(RECOGNITIONS_V3.map((r) => r.deed)), deedsV4 = new Set(RECOGNITIONS_V4.map((r) => r.deed)), deedsV5 = new Set(DEEDS);
  for (const role of ROLES) for (const known of [{ deeds, deedsV3, deedsV4, deedsV5 }, { deeds: NO_DEEDS, deedsV3: undefined, deedsV4: undefined, deedsV5 }]) {
    const all = [
      ...RECOGNITIONS.filter((r) => r.roles.includes(role) && known.deeds.has(r.deed)).map((r) => r.text), ...(known.deedsV3 ? praiseV3For(role, known.deedsV3) : []),
      ...(known.deedsV4 ? praiseV4For(role, known.deedsV4) : []), ...praiseV5For(role, deedsV5),
    ];
    const { deedsV3: _3, deedsV4: _4, ...rest } = context({ role }), ctx: DialogueContext = { ...rest, deeds: known.deeds, deedsV5, ...(known.deedsV3 && known.deedsV4 ? { deedsV3, deedsV4 } : {}) }, rng = stream(11);
    assert.deepEqual(Array.from(all, () => buildGreeting(ctx, rng)).sort(), [...all].sort(), 'first everything once');
    const again = Array.from({ length: 400 }, () => buildGreeting(ctx, rng)).filter((t) => all.includes(t));
    assert.ok(again.length > 60 && again.length < 145, role + ' ' + again.length);
    for (let i = 0; i + all.length <= again.length; i++) assert.equal(new Set(again.slice(i, i + all.length)).size, all.length, role);
  }
});

// ---- telling the news

test('V5-21. 조건: 비 대사는 비 올 때만, 심야 대사는 심야에만, 구역 대사는 그 구역에서만 나온다', () => {
  for (const role of ROLES) for (const zone of ZONES) for (const [timeBand, clockMinutes] of HOURS) for (const weather of ['clear', 'cloudy', 'rain'] as const) {
    const ctx = context({ role, zone, timeBand, clockMinutes, weather }), fitting = linesV5For(ctx);
    assert.ok(fitting.length >= 2, [role, zone, timeBand, weather].join(' '));
    for (const l of CAMPUS_LINES_V5[role]) {
      const right = (!l.zone || l.zone === zone) && (!l.bands || l.bands.includes(timeBand)) && (!l.sky || (l.sky === 'rain') === (weather === 'rain'));
      assert.equal(fitting.includes(l), right, [zone, clockMinutes, weather, l.text].join(' | '));
      assert.equal(isLocalV5(l), Boolean(l.zone || l.bands || l.sky), l.text);
    }
    const rng = stream(clockMinutes);
    for (let i = 0; i < 8; i++) for (const said of [buildGreeting(ctx, rng), buildGreetReply(ctx, rng)]) {
      assert.ok(said.length >= 10 && said.length <= 130, said);
      const line = LINES.find((l) => said.endsWith(l.text));
      if (line) assert.ok(line.role === role && fitting.some((l) => l.text === line.text), said);
    }
  }
});

test('V5-22. 소문이 실제 대화에 모두 나오고, 다 들려줄 때까지 겹치지 않으며, 지난 세 세대의 이야기도 남아 있다', () => {
  const told = new Set<string>();
  for (const role of ROLES) for (const zone of ZONES) for (const [timeBand, clockMinutes] of HOURS) for (const weather of ['clear', 'rain'] as const) {
    const ctx = context({ role, zone, timeBand, clockMinutes, weather }), rng = stream(3);
    const older = [CAMPUS_LINES, CAMPUS_LINES_V3, CAMPUS_LINES_V4].map((set) => new Set(set[role].map((l) => l.text)));
    const round = Array.from({ length: 100 }, () => buildGreetReply(ctx, rng)), size = round.findIndex((t, i) => round.indexOf(t) < i), once = round.slice(0, size);
    for (const l of linesV5For(ctx)) assert.ok(once.includes(l.text), [role, zone, timeBand, weather, l.text].join(' | '));
    for (const set of older) assert.ok(once.some((t) => set.has(t)), 'the older sets are still told');
    for (let i = 1; i < round.length; i++) assert.notEqual(round[i], round[i - 1]);
    for (const t of round) if (NEWS.has(t)) told.add(t);
  }
  assert.deepEqual([...NEWS].filter((t) => !told.has(t)), []);
  // A line of this place and hour is told as often as those of the older sets, and more often than one that fits always.
  const here: DialogueContext = context({ role: 'student_m', zone: 'chamsari', timeBand: 'late', clockMinutes: 1350 }), count = new Map<string, number>();
  for (let seed = 0; seed < 4000; seed++) { const t = buildGreetReply({ ...here, heard: new Set() }, stream(seed)); count.set(t, (count.get(t) ?? 0) + 1); }
  const mean = (list: readonly { readonly text: string }[]): number => list.reduce((n, l) => n + (count.get(l.text) ?? 0), 0) / list.length;
  const fitting = linesV5For(here), local = fitting.filter(isLocalV5), always = fitting.filter((l) => !isLocalV5(l)), older = linesV4For(here).filter(isLocalV4);
  assert.ok(local.length >= 3 && always.length >= 2 && older.length >= 1);
  assert.ok(Math.abs(mean(local) / mean(older) - 1) < 0.2, mean(local) + ' ' + mean(older));
  assert.ok(mean(local) > mean(always) * 1.5, mean(local) + ' ' + mean(always));
});

test('V5-23. 결정론: 같은 시드는 같은 대화를 만들고 Math.random과 시계는 쓰지 않는다', () => {
  const chat = (seed: number): string[] => {
    const rng = stream(seed), heard = new Set<string>(), deedsV5 = new Set(DEEDS);
    return ROLES.flatMap((role) => Array.from({ length: 6 }, () => [buildGreeting(context({ role, deedsV5, heard }), rng), buildGreetReply(context({ role, deedsV5, heard }), rng)]).flat());
  };
  const real = Math.random;
  Math.random = () => { throw new Error('Math.random was called'); };
  try {
    assert.deepEqual(chat(42), chat(42));
    assert.notDeepEqual(chat(42), chat(43));
  } finally { Math.random = real; }
  for (const file of ['dialogue_campus_v5.ts', 'dialogue_campus.ts', 'npc_talk.ts']) assert.doesNotMatch(read(file), /Math\.random|Date\.now/, file);
});

test('V5-24. 정본: 세이브 키, 수량, 칭호, 이름을 직접 적지 않고 주인 모듈에서 가져온다', () => {
  const source = read('dialogue_campus_v5.ts');
  for (const key of [FOUND_KEY, DONE_KEY, BEST_STREAK_KEY, CODEX_RANK_KEY]) assert.ok(!source.includes(key), key);
  const names = [
    LOST_FOUND_TITLE, TITLE, ...CODEX_RANKS.map((r) => r.title), ...DESIGNS.map((d) => d.title), ...ROOF_SIGNS.map((s) => s.name), ...CROSSWALK_SITES.map((s) => s.label), ...Object.values(DISTRICT_LABELS).filter((n) => / /.test(n)),
  ];
  for (const name of names) assert.ok(!source.includes(name), name);
  for (const s of [...MONOLITH_SITES.map((q) => q.name), ...PHOTO_FRAME_SITES.map((q) => q.title)]) assert.ok(!source.includes('‘' + s + '’'), s);
  assert.doesNotMatch(source, /\d+(종|개|줄|단계|번|회|점|곳|기|쌍|장|연속|m[ 쯤래])|1905/, 'a number of another module');
  const owners: readonly (readonly [string, readonly string[]])[] = [
    ['../campus_lost_and_found/catalog.ts', ['FOUND_KEY', 'maskOf', 'ALL_FOUND', 'ITEM_TOTAL', 'LOST_FOUND_TITLE']],
    ['../anam_taxi_dispatch/catalog.ts', ['DONE_KEY', 'BEST_STREAK_KEY', 'countOf', 'TITLE', 'TITLE_RIDES']],
    ['../campus_codex/catalog.ts', ['CODEX_RANK_KEY', 'CODEX_RANKS', 'CODEX_COUNT', 'milestoneById']],
    ['../../places/campus_photo_frames/sites.ts', ['FRAME_COUNT', 'PHOTO_FRAME_SITES', 'CAMERA_V_M']],
    ['../../places/anam_street_murals/sites.ts', ['MURAL_SITES']], ['../../places/anam_street_murals/atlas.ts', ['DESIGNS']],
    ['../../places/anam_rooftop_signs/sites.ts', ['ROOF_SIGNS']], ['../../places/anam_smart_crosswalks/sites.ts', ['CROSSWALK_SITES', 'STRIP_COUNT']],
    ['../../places/campus_autumn_carpet/sites.ts', ['CARPET_SITES', 'DISTRICT_LABELS']],
    ['../../places/ku_ceremonial_flags/sites.ts', ['SITE_COUNT', 'POLE_COUNT', 'POLES', 'CENTRE_HEIGHT_M']], ['../../places/ku_college_monoliths/sites.ts', ['MONOLITH_SITES', 'MONOLITH_COUNT']],
    ['../../places/ku_plaza_props_b4/sites.ts', ['BOLLARD_SITES', 'UMBRELLA_SITES', 'TABLE_SITES', 'RACK_SITES']],
  ];
  for (const [from, words] of owners) {
    const list = [...source.matchAll(/^import \{([^}]*)\} from '([^']+)'/gm)].filter((m) => m[2] === from).map((m) => m[1]!).join(',');
    for (const word of words) assert.match(list, new RegExp('\\b' + word + '\\b'), word + ' from ' + from);
  }
});

test('V5-25. 하위 호환: deedsV5가 없는 호출은 V4와 글자 하나, 난수 한 번까지 같다', () => {
  const hash = createHash('sha256'), every = {
    deeds: new Set(RECOGNITIONS.map((r) => r.deed)), deedsV3: new Set(RECOGNITIONS_V3.map((r) => r.deed)), deedsV4: new Set(RECOGNITIONS_V4.map((r) => r.deed)),
  };
  let calls = 0;
  for (const role of ROLES) for (const [timeBand, clockMinutes] of HOURS) for (const weather of ['clear', 'cloudy', 'rain'] as const) for (const zone of ZONES) {
    for (const known of [{ deeds: NO_DEEDS, deedsV3: NO_DEEDS_V3, deedsV4: NO_DEEDS_V4 }, every]) {
      const random = createRandom(29).stream('npc'), rng = (): number => { calls++; return random(); };
      const { deedsV5: _, ...ctx } = context({ role, clockMinutes, timeBand, weather, zone, affinity: 2, ...known });
      for (let i = 0; i < 6; i++) hash.update(plain(buildGreeting(ctx, rng) + '|' + buildGreetReply(ctx, rng)) + '|' + calls + '\n');
    }
  }
  // Taken from main 2c8cb60, before dialogue_campus_v5.ts existed.
  assert.deepEqual([calls, hash.digest('hex')], [34559, '820dde293287eda5c40dcc0737fdfd617bdbc34a08ed0102b8dc1b923b5c75d4']);
  // The fifth set counts only together with deeds.
  for (const role of ROLES) {
    const { deeds: _d, deedsV3: _3, deedsV4: _4, ...bare } = context({ role, deedsV5: new Set(DEEDS) }), rng = stream(7);
    for (let i = 0; i < 40; i++) for (const t of [buildGreeting(bare, rng), buildGreetReply(bare, rng)]) assert.ok(!PRAISE.has(t) && !LINES.some((l) => t.endsWith(l.text)), t);
  }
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

test('V5-26. 모듈: 세 활동 모두 세이브에서 대화창까지 이어지고, 대화 한 번에 세이브를 한 번만 읽으며, 직전 사고가 먼저다', async () => {
  // For the title of the codex the older sets have words as well, so any of them may come first.
  const people: readonly (readonly [DeedIdV5, Role])[] = [
    ['lost_found_first', 'barista'], ['lost_found_all', 'doctor'], ['taxi_first', 'shopkeeper'], ['taxi_streak', 'student_m'], ['taxi_master', 'graduate'], ['codex_v7_legend', 'nurse'],
  ];
  assert.deepEqual(people.map(([deed]) => deed), DEEDS);
  for (const [deed, role] of people) {
    const r = await rig(CASES[deed][0]), who = r.meet(role);
    r.box.reads = 0;
    r.step(120);
    assert.equal(r.box.reads, 0, 'no talk');
    const greetings = [r.talk.openTalk(who)!.greeting];
    r.step(120);
    r.talk.choose(2);
    assert.equal(r.box.reads, 1, 'one look for one talk');
    r.talk.close();
    greetings.push(r.talk.openTalk(who)!.greeting);
    const words = wordsFor(deed, role);
    assert.ok(words.includes(greetings[0]!) || (deed === 'codex_v7_legend' && words.includes(greetings[1]!)), [deed, role, ...greetings].join(' | '));
    r.mod.dispose();

    const shaken = await rig(CASES[deed][0]), witness = shaken.meet(role);
    shaken.talk.noteIncident(1, 1);
    assert.match(shaken.talk.openTalk(witness)!.greeting, /소동|사고|소란|놀랐/);
    shaken.mod.dispose();
  }
});

test('V5-27. 모듈: 게임 중에 이룬 업적을 저장 전에도 알아보고, 학사경고가 먼저이며, 진행도는 건드리지 않는다', async () => {
  const r = await rig({}), rider = r.meet('rider'), progress: Record<string, number> = {}, warning = { level: 0 };
  r.talk.attachGame({ g: { progress, money: 0, credits: 0 }, warning } as unknown as Game);
  r.box.reads = 0;
  assert.ok(!PRAISE.has(r.talk.openTalk(rider)!.greeting));
  r.talk.close();
  Object.assign(progress, CASES.taxi_master[0]);
  const before = structuredClone(progress);
  warning.level = 2;
  assert.match(r.talk.openTalk(rider)!.greeting, /학사경고 2단계/);
  r.talk.close();
  warning.level = 0;
  assert.ok(wordsFor('taxi_master', 'rider').includes(r.talk.openTalk(rider)!.greeting));
  assert.equal(r.box.reads, 0);
  assert.deepEqual(progress, before);
  r.talk.attachGame(null);
  r.mod.dispose();
});

test('V5-28. 모듈: 밤의 참살이길에서만 옥상 네온 소문이 나오고, 손상된 세이브에서도 선택지가 끝까지 돌아간다', async () => {
  const roof = ROOF_SIGNS.find((s) => s.id === 'tteok')!, at = { x: roof.x, z: roof.z };
  const askAt = async (clockMinutes: number): Promise<string[]> => {
    const r = await rig({}, clockMinutes, at), shop = r.meet('shopkeeper');
    r.talk.openTalk(shop);
    const told = Array.from({ length: 40 }, () => r.talk.choose(1).reply);
    r.mod.dispose();
    return told;
  };
  const night = await askAt(1350), day = await askAt(750);
  assert.ok(night.some((t) => NEWS.has(t) && t.includes(roof.name)), night.join('\n'));
  assert.ok(day.some((t) => NEWS.has(t)) && !day.some((t) => /네온|바닥신호등/.test(t)), day.join('\n'));

  const bad = await rig({ [FOUND_KEY]: ALL_FOUND + 1, [DONE_KEY]: NaN, [BEST_STREAK_KEY]: -3, [CODEX_RANK_KEY]: 99 }), ta = bad.meet('ta');
  const ses = bad.talk.openTalk(ta)!;
  assert.ok(ses.greeting.length >= 10 && !PRAISE.has(ses.greeting));
  for (const id of [1, 2, 1, 3] as const) assert.ok(bad.talk.choose(id).reply.length > 0);
  bad.mod.dispose();
});

/** Unit tests for src/actors/npc_roles.ts: quarters, KU iconic sub-zones, NAMED rules, roleOf, and standIn. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  NO_SPOTS,
  ROLES,
  isCheerHours,
  quarters,
  roleOf,
  spots,
  standIn,
} from '../../src/actors/npc_roles.ts';
import type { Quarter, Role, SpotFlags, TownMap, Who } from '../../src/actors/npc_roles.ts';

const box = (cx: number, cz: number, half: number): readonly (readonly [number, number])[] => [
  [cx - half, cz - half],
  [cx + half, cz - half],
  [cx + half, cz + half],
  [cx - half, cz + half],
];

const who = (key: string, seed: number, more: Partial<Who> = {}): Who => ({
  key,
  seed,
  tags: null,
  vehicle: null,
  quarter: 'street',
  wears: null,
  ...more,
});

const share = (
  key: string,
  quarter: Quarter,
  role: Role | null,
  extra: Partial<Who> = {},
): number => {
  let n = 0;
  for (let i = 0; i < 1000; i++) {
    if (roleOf(who(key, i / 1000, { quarter, ...extra })) === role) n++;
  }
  return n / 1000;
};

const syntheticMap: TownMap = {
  areas: [
    { kind: 'university', name: '고려대학교 서울캠퍼스', ring: box(0, 0, 500) },
    { kind: 'bleachers', name: '자연계 중앙광장', ring: box(-320, 300, 20) },
    { kind: 'park', name: '인촌기념관 앞 쉼터', ring: box(-240, -120, 15) },
  ],
  buildings: [
    { name: '안암병원 본관', ring: box(-420, -250, 25) },
    { name: '본관', ring: box(-160, -140, 20) },
    { name: '인촌기념관', ring: box(-300, -170, 20) },
    { name: '4.18기념관', ring: box(-120, 140, 15) },
    { name: '공학관', ring: box(-350, 120, 20) },
    { name: '우당교양관', ring: box(-220, 150, 15) },
  ],
  pois: [
    { kind: 'library', name: '고려대학교 중앙광장 열람실', position: { x: -30, y: 0, z: -30 } },
    { kind: 'cafe', name: '스타벅스 안암점', position: { x: 600, y: 0, z: 100 } },
    { kind: 'restaurant', name: '참살이 분식', position: { x: 605, y: 0, z: 104 } },
    { kind: 'convenience', name: '안암 편의점', position: { x: 700, y: 0, z: 100 } },
    { kind: 'restaurant', name: '안암 국밥', position: { x: 706, y: 0, z: 104 } },
  ],
};

test('ROLES includes all 9 original roles plus 4 iconic KU roles', () => {
  for (const role of [
    'student_m',
    'student_f',
    'student_padding',
    'professor',
    'guard',
    'doctor',
    'nurse',
    'shopkeeper',
    'rider',
    'cheerleader',
    'graduate',
    'barista',
    'ta',
  ] as const) {
    assert.ok(ROLES.includes(role), `missing role ${role}`);
  }
  assert.equal(ROLES.length, 13);
});

test('quarters() and spots() classify hospital, campus sub-zones, shops cafes, and street', () => {
  const qAt = quarters(syntheticMap);
  const sAt = spots(syntheticMap);

  assert.equal(qAt(-420, -250), 'hospital');
  assert.equal(qAt(-30, -30), 'campus');
  assert.equal(qAt(602, 102), 'shops');
  assert.equal(qAt(703, 102), 'shops');
  assert.equal(qAt(900, 900), 'street');
  assert.equal(quarters({})(0, 0), 'street');
  assert.deepEqual(spots({})(0, 0), NO_SPOTS);

  // Minju Plaza / Central Plaza / Outdoor stage -> cheer
  assert.equal(sAt(-120, 120).cheer, true, 'near 4.18기념관 (민주광장)');
  assert.equal(sAt(-30, -30).cheer, true, '중앙광장');
  assert.equal(sAt(-320, 300).cheer, true, '노천극장/자연계 중앙광장');

  // Main Hall lawn / Inchon Hall / Central Plaza -> photo
  assert.equal(sAt(-150, -120).photo, true, '본관 잔디');
  assert.equal(sAt(-260, -140).photo, true, '인촌기념관');
  assert.equal(sAt(-30, -30).photo, true, '중앙광장 포토스팟');
  assert.equal(sAt(-320, 300).photo, false, '자연계 중앙광장은 본캠 포토스팟과 구분');

  // Shops cafe vs non-cafe shops
  assert.equal(sAt(602, 102).cafe, true, 'shops cafe proximity');
  assert.equal(sAt(703, 102).cafe, false, 'shops non-cafe proximity');

  // Lecture halls / engineering
  assert.equal(sAt(-350, 120).lecture, true, '공학관');
  assert.equal(sAt(-220, 150).lecture, true, '우당교양관');
  assert.equal(sAt(-420, -250).lecture, false, '병원 제외');
});

test('NAMED matches iconic KU stories and preserves existing role assignments', () => {
  const named = (name: string, key = 'resident'): Role | null =>
    roleOf(who(key, 0.4, { tags: new Set(['mission', 'name:' + name]), quarter: 'hospital' }));

  const cases: readonly (readonly [string, Role | null])[] = [
    // New 4 roles
    ['응원단장', 'cheerleader'],
    ['고대 치어리더', 'cheerleader'],
    ['입실렌티 진행', 'cheerleader'],
    ['고연전 기수', 'cheerleader'],
    ['졸업생 선배', 'graduate'],
    ['학사모 동기', 'graduate'],
    ['석사 연구원', 'graduate'],
    ['박사과정생', 'graduate'],
    ['법후 바리스타', 'barista'],
    ['안암 카페 직원', 'barista'],
    ['연구실 조교', 'ta'],
    ['김 조교', 'ta'],
    ['대학원생', 'ta'],
    // Existing preserved roles
    ['구 조교', 'guard'],
    ['간호사 선생님', 'nurse'],
    ['졸린 의사 선생님', 'doctor'],
    ['지도교수', 'professor'],
    ['학과장님', 'professor'],
    ['퀵 기사님', 'rider'],
    ['토스트 사장님', 'shopkeeper'],
    ['복자 이모', 'shopkeeper'],
    ['캣맘 할머니', null],
    ['파란 잠옷 아이', null],
    ['회진 로봇', null],
    ['종이 호랑이', null],
  ];
  for (const [name, expected] of cases) {
    assert.equal(named(name), expected, `name=${name}`);
  }
});

test('existing quarter distributions remain intact when spots are omitted', () => {
  assert.ok(share('studentB', 'hospital', 'nurse') > 0.5);
  assert.ok(share('studentA', 'hospital', 'doctor') > 0.4);
  assert.ok(share('studentA', 'campus', 'student_m') > 0.5);
  assert.ok(share('studentB', 'campus', 'student_f') > 0.5);
  assert.ok(share('studentD', 'campus', 'student_padding') > 0.2);
  assert.ok(share('resident', 'campus', 'professor') > 0.3);
  assert.ok(share('resident', 'shops', 'shopkeeper') > 0.2);
  assert.ok(share('resident', 'shops', 'rider') > 0.15);
  assert.equal(share('assistant', 'campus', 'guard'), 1);
  assert.equal(share('shopkeeper', 'campus', 'shopkeeper'), 1);
});

test('isCheerHours() restricts cheerleader bursts to afternoon/evening (12:00..22:00)', () => {
  assert.equal(isCheerHours(undefined), true);
  assert.equal(isCheerHours(8 * 60), false, '08:00 morning');
  assert.equal(isCheerHours(11 * 60 + 59), false, '11:59 morning');
  assert.equal(isCheerHours(12 * 60), true, '12:00 noon');
  assert.equal(isCheerHours(15 * 60 + 30), true, '15:30 afternoon');
  assert.equal(isCheerHours(20 * 60), true, '20:00 evening');
  assert.equal(isCheerHours(22 * 60), false, '22:00 night');
  assert.equal(isCheerHours(2 * 60), false, '02:00 late night');
});

test('standIn() maps new roles to safe existing fallbacks and preserves existing stand-ins', () => {
  assert.equal(standIn('cheerleader', 'studentA'), 'student_f');
  assert.equal(standIn('cheerleader', 'studentB'), 'student_f');
  assert.equal(standIn('graduate', 'studentA'), 'student_m');
  assert.equal(standIn('graduate', 'studentB'), 'student_f');
  assert.equal(standIn('graduate', 'studentD'), 'student_f');
  assert.equal(standIn('graduate', 'resident'), 'student_m');
  assert.equal(standIn('barista', 'resident'), 'shopkeeper');
  assert.equal(standIn('barista', 'studentB'), 'shopkeeper');
  assert.equal(standIn('ta', 'resident'), 'student_m');
  assert.equal(standIn('ta', 'studentB'), 'student_m');
  assert.equal(standIn('student_padding', 'studentD'), 'student_f');
  assert.equal(standIn('student_padding', 'studentA'), 'student_m');
  assert.equal(standIn('doctor', 'studentA'), null);
});

test('real world.json landmarks classify cleanly when public/data/world.json is present', (t) => {
  const worldPath = new URL('../../public/data/world.json', import.meta.url);
  if (!existsSync(worldPath)) {
    t.skip('public/data/world.json not present in code-only repo');
    return;
  }
  const w = JSON.parse(readFileSync(worldPath, 'utf8')) as {
    buildings: never[];
    areas: never[];
    pois: { kind: string; name?: string; p: [number, number] }[];
  };
  const map: TownMap = {
    buildings: w.buildings,
    areas: w.areas,
    pois: w.pois.map((p) => ({ kind: p.kind, name: p.name, position: { x: p.p[0], y: 0, z: p.p[1] } })),
  };
  const qAt = quarters(map);
  const sAt = spots(map);

  const checkSpot = (label: string, x: number, z: number, wantQuarter: Quarter, wantFlag: keyof SpotFlags): void => {
    assert.equal(qAt(x, z), wantQuarter, `${label} quarter`);
    assert.equal(sAt(x, z)[wantFlag], true, `${label} spot.${wantFlag}`);
  };
  checkSpot('민주광장', -125, 95, 'campus', 'cheer');
  checkSpot('중앙광장', -34, 4, 'campus', 'cheer');
  checkSpot('자연계 중앙광장/노천', -613, 540, 'campus', 'cheer');
  checkSpot('본관 잔디', -125, -112, 'campus', 'photo');
  checkSpot('인촌기념관 앞', -274, -146, 'campus', 'photo');
  checkSpot('참살이 카페거리', -407, 476, 'shops', 'cafe');
  checkSpot('하나스퀘어 이공계', -725, 371, 'campus', 'lecture');
  checkSpot('우당교양관', -241, 150, 'campus', 'lecture');
});

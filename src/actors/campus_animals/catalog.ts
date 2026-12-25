import type { DogSpec, PigeonSpec, Spot, SquirrelSpec } from './types.ts';

/**
 * Curated, world.json-verified habitats for all 18 living campus & neighborhood animals:
 * - 3 Squirrels: 다람쥐길 (-216, -124 인근) & 애기능 숲길
 * - 3 Neighborhood Dogs: 법후 · 참살이 외곽 · 제기동 평상 인근 (all >= 15m clear of existing E spots)
 * - 12 Pigeons: 중앙광장 (4) · 시계탑 인근 (4) · 본관 잔디 (4)
 *
 * Every coordinate and waypoint is verified against public/data/world.json:
 * - solid ground (outside terrain holes)
 * - outside every building footprint (world.buildingAt === null)
 * - clear of drivable road carriageways (edgeGap >= 1.0m)
 * - dog patrol & interaction zones >= 3.0m clear of every existing E interactable.
 */

export const SQUIRREL_SPECS: readonly SquirrelSpec[] = [
  {
    id: 'squirrel.daramji_1',
    name: '다람쥐길 도토리',
    zone: 'daramji',
    home: [-216, -130],
    patrol: [
      [-216, -130],
      [-219, -130],
      [-216, -133],
      [-213, -130],
    ],
    shelter: [-222, -130],
    tintHex: 0xb86a35,
  },
  {
    id: 'squirrel.daramji_2',
    name: '다람쥐길 청설모',
    zone: 'daramji',
    home: [-210, -127],
    patrol: [
      [-210, -127],
      [-207, -124],
      [-210, -130],
      [-213, -130],
    ],
    shelter: [-216, -133],
    tintHex: 0x8f5d42,
  },
  {
    id: 'squirrel.aegineung',
    name: '애기능 숲다람쥐',
    zone: 'aegineung',
    home: [-636, 484],
    patrol: [
      [-636, 484],
      [-640, 480],
      [-632, 480],
      [-636, 484],
    ],
    shelter: [-640, 484],
    tintHex: 0xc4743b,
  },
];

export const DOG_SPECS: readonly DogSpec[] = [
  {
    id: 'dog.beophu',
    name: '법후 누렁이',
    district: 'beophu',
    home: [33, -557],
    patrol: [
      [33, -557],
      [37, -557],
      [33, -553],
      [29, -553],
    ],
    interactRadius: 2.3,
    coatHex: 0xd9a15b,
    earHex: 0x99652f,
    barkPitch: 1.0,
    petLines: [
      '멍멍! 꼬리가 멈추질 않아요~',
      '월월! 법후 골목 산책 최고다멍!',
      '멍! 귀 뒤 긁어 주니까 기분 좋아멍~',
    ],
    greetLines: [
      '멍멍~ 안녕하세요!',
      '킁킁... 반가운 고대생 냄새다멍!',
    ],
  },
  {
    id: 'dog.chamsari_outer',
    name: '참살이 백구',
    district: 'chamsari_outer',
    home: [-385, 450],
    patrol: [
      [-385, 450],
      [-389, 450],
      [-385, 454],
      [-381, 450],
    ],
    interactRadius: 2.3,
    coatHex: 0xf0ebe0,
    earHex: 0xd9cbb8,
    barkPitch: 1.14,
    petLines: [
      '멍멍! 참살이 외곽 지킴이 백구예요!',
      '왈왈! 간식 없어도 쓰다듬어 주면 행복해멍~',
      '멍~ 오늘도 안전한 안암 산책 되세요!',
    ],
    greetLines: [
      '왈! 이쪽 골목은 내가 잘 안다멍!',
      '멍~ 잠깐 쉬다 가요!',
    ],
  },
  {
    id: 'dog.jegi_pyeongsang',
    name: '제기동 바둑이',
    district: 'jegi_pyeongsang',
    home: [152, 208],
    patrol: [
      [152, 208],
      [156, 208],
      [152, 212],
      [156, 204],
    ],
    interactRadius: 2.3,
    coatHex: 0xc29267,
    earHex: 0x3b2c23,
    barkPitch: 0.9,
    petLines: [
      '멍멍! 평상 앞 단골 손님 반가워요!',
      '월월! 막걸리 향기 맡으며 산책 중이에요~',
      '멍! 동네 어르신들도 나 예뻐해 주신다멍!',
    ],
    greetLines: [
      '멍~ 제기동 평상 구경 왔어요?',
      '월! 꼬리 살랑살랑~',
    ],
  },
];

export const PIGEON_FLOCK_LANDINGS: Readonly<Record<PigeonSpec['flock'], readonly Spot[]>> = {
  central_plaza: [
    [-40, 5],
    [-45, 5],
    [-20, 5],
    [-15, 5],
    [0, -35],
    [0, -45],
  ],
  clocktower: [
    [-145, -125],
    [-142, -125],
    [-145, -121],
    [-139, -127],
    [-125, -118],
    [-128, -115],
  ],
  mainhall_lawn: [
    [-119, -112],
    [-116, -112],
    [-119, -106],
    [-116, -115],
    [-108, -102],
    [-112, -100],
  ],
};

export const PIGEON_SPECS: readonly PigeonSpec[] = [
  // 중앙광장 잔디·가장자리 (4마리)
  { id: 'pigeon.cp_1', flock: 'central_plaza', home: [-40, 5], tintHex: 0x8d97a4, scale: 1.0 },
  { id: 'pigeon.cp_2', flock: 'central_plaza', home: [-45, 5], tintHex: 0x778290, scale: 0.96 },
  { id: 'pigeon.cp_3', flock: 'central_plaza', home: [-20, 5], tintHex: 0xa2abb5, scale: 1.04 },
  { id: 'pigeon.cp_4', flock: 'central_plaza', home: [0, -35], tintHex: 0x6f7986, scale: 0.98 },

  // 시계탑 인근 (4마리)
  { id: 'pigeon.clock_1', flock: 'clocktower', home: [-145, -125], tintHex: 0x8792a0, scale: 1.02 },
  { id: 'pigeon.clock_2', flock: 'clocktower', home: [-142, -125], tintHex: 0x9aa4b0, scale: 0.95 },
  { id: 'pigeon.clock_3', flock: 'clocktower', home: [-145, -121], tintHex: 0x717d8c, scale: 1.0 },
  { id: 'pigeon.clock_4', flock: 'clocktower', home: [-139, -127], tintHex: 0xb1b8c2, scale: 0.97 },

  // 본관 잔디 (4마리)
  { id: 'pigeon.lawn_1', flock: 'mainhall_lawn', home: [-119, -112], tintHex: 0x8893a2, scale: 1.0 },
  { id: 'pigeon.lawn_2', flock: 'mainhall_lawn', home: [-116, -112], tintHex: 0x76818f, scale: 1.03 },
  { id: 'pigeon.lawn_3', flock: 'mainhall_lawn', home: [-119, -106], tintHex: 0xa6afb9, scale: 0.96 },
  { id: 'pigeon.lawn_4', flock: 'mainhall_lawn', home: [-116, -115], tintHex: 0x6c7785, scale: 1.01 },
];

export interface HabitatSpotRef {
  readonly id: string;
  readonly species: 'squirrel' | 'dog' | 'pigeon';
  readonly role: 'home' | 'patrol' | 'shelter' | 'landing';
  readonly at: Spot;
}

/** Flat list of every habitat coordinate used by campus_animals for automated world.json verification. */
export function allHabitatSpots(): readonly HabitatSpotRef[] {
  const out: HabitatSpotRef[] = [];
  for (const sq of SQUIRREL_SPECS) {
    out.push({ id: sq.id, species: 'squirrel', role: 'home', at: sq.home });
    for (const pt of sq.patrol) out.push({ id: sq.id, species: 'squirrel', role: 'patrol', at: pt });
    out.push({ id: sq.id, species: 'squirrel', role: 'shelter', at: sq.shelter });
  }
  for (const dog of DOG_SPECS) {
    out.push({ id: dog.id, species: 'dog', role: 'home', at: dog.home });
    for (const pt of dog.patrol) out.push({ id: dog.id, species: 'dog', role: 'patrol', at: pt });
  }
  for (const pg of PIGEON_SPECS) {
    out.push({ id: pg.id, species: 'pigeon', role: 'home', at: pg.home });
  }
  for (const [flock, spots] of Object.entries(PIGEON_FLOCK_LANDINGS)) {
    for (const pt of spots) {
      out.push({ id: `landing.${flock}`, species: 'pigeon', role: 'landing', at: pt });
    }
  }
  return out;
}

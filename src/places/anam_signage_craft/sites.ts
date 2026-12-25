/**
 * Where every sign hangs or stands, and what is written on it.
 *
 * The places were searched on world.json and on the houses, wires, trees and signs that the city really draws, then written down here. Each
 * one belongs to a place of the map in the same building. A name is only shown where the map allows it on a sign (`sign` in world.json).
 * Pharmacies and karaoke rooms just say what they are. tests/places/anam_signage_craft.test.ts checks all of it against the map again.
 */
import type { SignFont } from './fonts.ts';

export type District = 'chamsari' | 'ogeori' | 'godae_front' | 'beophu';
export type Icon = 'cup' | 'bowl' | 'noodle' | 'chicken' | 'beer' | 'cross' | 'mic' | 'fish' | 'ice' | 'burger' | 'meat' | 'pot' | 'curry' | 'dumpling' | 'pancake' | 'print' | 'rice';

/** Colours of a light box: sheet, letters, second colour, and the metal of the rim. */
export interface LookSpec { readonly ground: string; readonly ink: string; readonly accent: string; readonly rim: number; readonly font: SignFont }
export const LOOKS = {
  cafe: { ground: '#efe6d3', ink: '#3b2719', accent: '#8a5f3c', rim: 0x4a3a2e, font: 'round' },
  cafe_dark: { ground: '#35241a', ink: '#f3e7cf', accent: '#c9a06a', rim: 0x2c2622, font: 'round' },
  amber: { ground: '#d8913a', ink: '#33190c', accent: '#6b2a14', rim: 0x55483c, font: 'black' },
  crimson: { ground: '#8e1f26', ink: '#fbf1dc', accent: '#ecc277', rim: 0x3a3230, font: 'black' },
  pub: { ground: '#17233f', ink: '#f2cf7c', accent: '#d9a441', rim: 0x26282c, font: 'square' },
  pharmacy: { ground: '#0f5a3c', ink: '#ffffff', accent: '#cfe8d2', rim: 0xb4b8b6, font: 'gothic' },
  cobalt: { ground: '#1c418c', ink: '#ffffff', accent: '#f1d58a', rim: 0x8d9296, font: 'square' },
} as const satisfies Readonly<Record<string, LookSpec>>;
export type Look = keyof typeof LOOKS;

export interface Poster { readonly title: readonly string[]; readonly icon: Icon; readonly menu: readonly (readonly [name: string, price: string])[]; readonly ground: string; readonly ink: string; readonly accent: string; /** chalk on a blackboard, otherwise a printed sheet */ readonly chalk: boolean }
export const THEMES = {
  coffee: { title: ['오늘의 커피'], icon: 'cup', menu: [['아메리카노', '2,500'], ['카페라떼', '3,500'], ['바닐라라떼', '4,000'], ['테이크아웃 환영', '']], ground: '#26231f', ink: '#f6efe0', accent: '#dcae72', chalk: true },
  gukbap: { title: ['고대 학식', '국밥'], icon: 'pot', menu: [['돼지국밥', '8,000'], ['순대국밥', '8,500'], ['공깃밥 추가', '1,000']], ground: '#f6ecd7', ink: '#3a1a12', accent: '#9a2a22', chalk: false },
  makgeolli: { title: ['파전·막걸리'], icon: 'pancake', menu: [['해물파전', '15,000'], ['김치전', '12,000'], ['도토리묵', '10,000'], ['막걸리', '4,000']], ground: '#2b3128', ink: '#f4eed8', accent: '#e3bf62', chalk: true },
  burger: { title: ['수제버거'], icon: 'burger', menu: [['치즈버거', '7,500'], ['더블버거', '9,500'], ['감자튀김', '3,500'], ['세트 +3,000', '']], ground: '#f3d9a2', ink: '#3d1c10', accent: '#b0381f', chalk: false },
  bunsik: { title: ['분식·떡볶이'], icon: 'bowl', menu: [['떡볶이', '4,500'], ['모둠튀김', '5,000'], ['순대', '4,500'], ['김밥', '4,000']], ground: '#a92b25', ink: '#fff5e2', accent: '#ffd98b', chalk: false },
  print: { title: ['인쇄·제본'], icon: 'print', menu: [['흑백 출력', '50'], ['컬러 출력', '300'], ['스프링 제본', '3,000'], ['논문·리포트', '']], ground: '#f4f5f1', ink: '#1d2c44', accent: '#1f4f9c', chalk: false },
  chicken: { title: ['치킨·생맥주'], icon: 'chicken', menu: [['후라이드', '18,000'], ['양념치킨', '19,000'], ['생맥주 500', '4,000']], ground: '#1b2740', ink: '#fbf2dc', accent: '#ebb653', chalk: false },
  mala: { title: ['마라탕', '꿔바로우'], icon: 'noodle', menu: [['마라탕 100g', '1,900'], ['마라샹궈', '3,200'], ['꿔바로우', '13,000']], ground: '#7d1a1f', ink: '#fff0d6', accent: '#f0b95e', chalk: false },
  donkatsu: { title: ['돈까스·우동'], icon: 'dumpling', menu: [['등심돈까스', '9,000'], ['치즈돈까스', '10,500'], ['우동', '7,000'], ['곱빼기 +1,500', '']], ground: '#efe4cb', ink: '#33210f', accent: '#a5601f', chalk: false },
  dessert: { title: ['오늘의 디저트'], icon: 'ice', menu: [['인절미빙수', '11,000'], ['딸기빙수', '13,000'], ['치즈케이크', '6,000'], ['붕어빵 2개', '2,000']], ground: '#2c2a30', ink: '#fbf3ea', accent: '#eaa9a0', chalk: true },
  salmon: { title: ['연어·초밥'], icon: 'fish', menu: [['연어덮밥', '12,000'], ['모둠초밥', '14,000'], ['연어사시미', '19,000']], ground: '#f4efe4', ink: '#22303a', accent: '#c65b3a', chalk: false },
  lunch: { title: ['오늘의 점심'], icon: 'rice', menu: [['제육볶음', '8,500'], ['김치찌개', '8,000'], ['된장찌개', '8,000'], ['학생증 할인', '']], ground: '#26352d', ink: '#f6f1de', accent: '#e9cf82', chalk: true },
} as const satisfies Readonly<Record<string, Poster>>;
export type Theme = keyof typeof THEMES;

/** Paint of the wooden leaves. */
export const WOODS = { oak: 0xb98a55, walnut: 0x6d4629, black: 0x2e2c2a } as const;
export type Wood = keyof typeof WOODS;

/** x, z lie on the wall. The sign grows out towards (sin yaw, cos yaw). */
export interface BladeSite {
  readonly id: string; readonly district: District; readonly poi: string; readonly building: string;
  /** One text for each column, read from top to bottom. */ readonly lines: readonly string[]; readonly tag: string; readonly icon: Icon; readonly look: Look;
  readonly x: number; readonly z: number; readonly yaw: number; /** underside of the box above the highest ground below it */ readonly up: number;
}
/** Middle of the four feet. The two posters look towards (sin yaw, cos yaw) and the opposite way, along the pavement. */
export interface BoardSite {
  readonly id: string; readonly district: District; readonly poi: string; readonly building: string; readonly theme: Theme; readonly wood: Wood;
  readonly x: number; readonly z: number; readonly yaw: number; /** drawn pavement above the terrain, 0.13 on raised kerbs */ readonly lift: number;
}

export const BLADES: readonly BladeSite[] = [
  { id: 'blade.univ_pharmacy', district: 'chamsari', poi: '1835508888', building: 'f2b44b98-e046-4f24-bae3-76af4dd2fe93', lines: ['약국'], tag: 'PHARMACY', icon: 'cross', look: 'pharmacy', x: -430.814, z: 198.549, yaw: 0.52135, up: 3.62 },
  { id: 'blade.samtong', district: 'chamsari', poi: '91cc9047-9fbc-4a36-ae72-1dd3255214de', building: '2ecc8ec9-b2d0-4275-8089-291aee583df5', lines: ['삼통치킨'], tag: '치킨·맥주', icon: 'chicken', look: 'pub', x: -411.861, z: 229.375, yaw: 3.05683, up: 3.82 },
  { id: 'blade.sulbing', district: 'chamsari', poi: '1d293fcf-ebe6-4746-a4a6-907d015c6fba', building: '06733299-344a-4536-b7fe-a977d29c5fa6', lines: ['설빙'], tag: '빙수·디저트', icon: 'ice', look: 'cafe', x: -425.365, z: 282.595, yaw: 1.63376, up: 4.42 },
  { id: 'blade.hansul', district: 'chamsari', poi: '13946920529', building: '73ae46e4-b25a-4f49-8039-40df82fbee27', lines: ['한술식당'], tag: '한식', icon: 'rice', look: 'amber', x: -411.683, z: 298.475, yaw: -1.5111, up: 4.62 },
  { id: 'blade.indiya', district: 'chamsari', poi: '13946887641', building: 'a493bfc8-8ba7-459a-93a2-98db4cbde7e6', lines: ['인디야'], tag: '인도요리', icon: 'curry', look: 'amber', x: -424.73, z: 298.872, yaw: -3.13715, up: 3.62 },
  { id: 'blade.gongcha', district: 'chamsari', poi: '0cd8352e-62dc-457c-a167-2bf8cb003d55', building: '964775fe-d052-4453-8613-993e665c4a8f', lines: ['공차'], tag: 'TEA', icon: 'cup', look: 'cafe_dark', x: -411.42, z: 302.82, yaw: -1.52815, up: 4.62 },
  { id: 'blade.moirita', district: 'chamsari', poi: '13946921302', building: 'vw15698-23178', lines: ['모이리타'], tag: '식사·요리', icon: 'dumpling', look: 'crimson', x: -423.736, z: 322.898, yaw: 1.58997, up: 3.82 },
  { id: 'blade.seolleongtang', district: 'chamsari', poi: '13946920473', building: 'd5dec8ec-4222-4041-b86c-95dcb1042180', lines: ['인생설렁탕'], tag: '설렁탕', icon: 'pot', look: 'crimson', x: -424.032, z: 342.132, yaw: 1.61161, up: 4.42 },
  { id: 'blade.nippong', district: 'chamsari', poi: '13946921445', building: '30a49380-2cb2-461e-b792-d6e4c071806b', lines: ['니뽕내뽕'], tag: '짬뽕', icon: 'noodle', look: 'crimson', x: -408.764, z: 342.95, yaw: -1.55801, up: 3.62 },
  { id: 'blade.gwibin', district: 'chamsari', poi: '13946920625', building: '2dd8b60c-40f8-4599-b5a0-4c5b9e98cefb', lines: ['귀빈', '중화요리'], tag: '중화요리', icon: 'noodle', look: 'crimson', x: -407, z: 377.9, yaw: 3.14159, up: 3.82 },
  { id: 'blade.frankburger', district: 'chamsari', poi: '12082209261', building: 'dce5e7f6-8da9-43c2-bd7c-35055116e121', lines: ['프랭크버거'], tag: 'BURGER', icon: 'burger', look: 'amber', x: -405.3, z: 403.9, yaw: 3.14159, up: 3.82 },
  { id: 'blade.samsung_tongdak', district: 'chamsari', poi: 'd30f3a0d-ee34-4bfc-9e7b-dd74a4bb6705', building: 'x-og-60', lines: ['삼성통닭'], tag: '통닭·호프', icon: 'chicken', look: 'pub', x: -417.4, z: 520, yaw: 1.5708, up: 4.62 },
  { id: 'blade.yuseongjip', district: 'chamsari', poi: '13946887673', building: 'vw16216-25303', lines: ['유성집'], tag: '고기구이', icon: 'meat', look: 'crimson', x: -360.779, z: 532.541, yaw: 0.93284, up: 3.62 },
  { id: 'blade.galbijjim', district: 'chamsari', poi: '63352ce9-18e0-41d5-ab95-f1589fe6f6ed', building: '21c6d5f8-59ec-45ac-9dd2-3817dc3914e6', lines: ['짚신매운', '갈비찜'], tag: '갈비찜', icon: 'meat', look: 'amber', x: -392.788, z: 322.45, yaw: -1.54315, up: 3.82 },
  { id: 'blade.karaoke', district: 'chamsari', poi: '32cfc6bf-3425-49d4-8ba8-4df439f34cea', building: 'vw15943-23201', lines: ['노래방'], tag: 'KARAOKE', icon: 'mic', look: 'cobalt', x: -410.907, z: 322.24, yaw: -1.58205, up: 3.82 },
  { id: 'blade.dakhanmari', district: 'ogeori', poi: '3964330732', building: 'vw15386-25878', lines: ['닭한마리'], tag: '닭요리', icon: 'pot', look: 'crimson', x: -455.975, z: 594.985, yaw: 1.13152, up: 3.82 },
  { id: 'blade.ruff', district: 'ogeori', poi: '13854682417', building: '5119c8e5-c470-4249-9aa2-1b8e6df5e4c0', lines: ['러프'], tag: '식사·주류', icon: 'beer', look: 'pub', x: -324.522, z: 624.679, yaw: 3.04264, up: 3.62 },
  { id: 'blade.goryeoseong', district: 'ogeori', poi: 'a43de279-2f78-4298-87f9-664913509e16', building: 'vw15528-25818', lines: ['고려성'], tag: '중화요리', icon: 'noodle', look: 'crimson', x: -447.554, z: 588.497, yaw: 0.93499, up: 3.82 },
  { id: 'blade.bbq', district: 'ogeori', poi: '13854682502', building: 'vw15375-26861', lines: ['비비큐'], tag: '치킨', icon: 'chicken', look: 'pub', x: -469.465, z: 687.858, yaw: -0.94441, up: 3.82 },
  { id: 'blade.cheonggukjang', district: 'ogeori', poi: '13946921464', building: 'vw15202-25770', lines: ['노기순', '청국장'], tag: '청국장', icon: 'pot', look: 'amber', x: -481.776, z: 583.441, yaw: -0.57753, up: 4.42 },
  { id: 'blade.muhwa', district: 'godae_front', poi: '13854682478', building: 'vw21038-19811', lines: ['무화'], tag: '식당', icon: 'rice', look: 'cafe', x: 95.348, z: -32.738, yaw: 2.86311, up: 3.62 },
  { id: 'blade.mellow', district: 'godae_front', poi: '12074320569', building: 'e074c6ce-9f31-410f-bb2d-8e4b98d0bf88', lines: ['멜로우'], tag: 'COFFEE', icon: 'cup', look: 'cafe_dark', x: 169.507, z: 6.774, yaw: 2.99122, up: 3.82 },
  { id: 'blade.cafe_pine', district: 'godae_front', poi: '5d878641-56fe-4535-8745-32cb7c2e4653', building: 'vw21249-20380', lines: ['카페파인'], tag: 'COFFEE', icon: 'cup', look: 'cafe', x: 129.224, z: 44.334, yaw: 0.65516, up: 3.82 },
  { id: 'blade.haemaru', district: 'godae_front', poi: '13854681348', building: '9d60fa59-caea-45c9-8068-42cd721650cf', lines: ['해마루'], tag: '한식', icon: 'bowl', look: 'amber', x: 107.871, z: 26.479, yaw: -2.16192, up: 4.02 },
  { id: 'blade.misik', district: 'godae_front', poi: '13854681343', building: '01fb3c8d-0d1f-427f-bb11-801de8c98f92', lines: ['미식본좌'], tag: '식당', icon: 'bowl', look: 'crimson', x: 132.695, z: -10.683, yaw: 2.78085, up: 3.62 },
  { id: 'blade.hihey', district: 'godae_front', poi: 'b36a99bc-9fe0-44a1-9c17-d54208e259c6', building: 'vw21435-20539', lines: ['하이헤이', '헬로우'], tag: 'COFFEE', icon: 'cup', look: 'cafe', x: 143.118, z: 41.742, yaw: 2.20553, up: 3.82 },
  { id: 'blade.budaejjigae', district: 'godae_front', poi: '8825f043-ac2d-4b5e-a526-ee5ed2c2734b', building: '041df66f-ac2e-4896-b67b-ff8887645623', lines: ['의정부', '부대찌개'], tag: '부대찌개', icon: 'pot', look: 'amber', x: 186.597, z: 14.473, yaw: 2.9979, up: 4.22 },
  { id: 'blade.dorandoran', district: 'beophu', poi: '45c68940-9fa8-40c6-919b-b2493fbe38e7', building: '780ac65b-9473-4c8e-9f7e-43caf66b67c1', lines: ['도란도란'], tag: '아시아요리', icon: 'bowl', look: 'amber', x: 129.809, z: -484.137, yaw: -0.44797, up: 3.82 },
  { id: 'blade.cheongbori', district: 'beophu', poi: '13946920977', building: 'vw21522-15366', lines: ['청보리꼴'], tag: '식당', icon: 'rice', look: 'pub', x: 158.082, z: -466.451, yaw: 3.03278, up: 4.02 },
  { id: 'blade.theventi', district: 'beophu', poi: '1c916ff6-4951-430a-a046-201de85ac178', building: 'vw21654-15393', lines: ['더벤티'], tag: 'COFFEE', icon: 'cup', look: 'cafe_dark', x: 162.111, z: -465.499, yaw: -2.05089, up: 3.82 },
  { id: 'blade.matsikdang', district: 'beophu', poi: '13946921111', building: '1459536129', lines: ['맛식당', '연어랑'], tag: '연어', icon: 'fish', look: 'cobalt', x: 179.06, z: -445.51, yaw: 1.5708, up: 3.82 },
  { id: 'blade.yujeong', district: 'beophu', poi: '72117701-c7e7-4c0d-a829-db4b8c6075aa', building: 'vw20452-14358', lines: ['유정'], tag: '한식', icon: 'bowl', look: 'crimson', x: 53.117, z: -558.188, yaw: 1.47917, up: 3.82 },
];

export const BOARDS: readonly BoardSite[] = [
  { id: 'board.sulbing', district: 'chamsari', poi: '1d293fcf-ebe6-4746-a4a6-907d015c6fba', building: '06733299-344a-4536-b7fe-a977d29c5fa6', theme: 'dessert', wood: 'oak', x: -424.574, z: 282.746, yaw: 0.1175, lift: 0.13 },
  { id: 'board.seolleongtang', district: 'chamsari', poi: '13946920473', building: 'd5dec8ec-4222-4041-b86c-95dcb1042180', theme: 'gukbap', wood: 'walnut', x: -423.522, z: 335.506, yaw: 0.0299, lift: 0.01 },
  { id: 'board.frankburger', district: 'chamsari', poi: '12082209261', building: 'dce5e7f6-8da9-43c2-bd7c-35055116e121', theme: 'burger', wood: 'black', x: -398.3, z: 403.12, yaw: 1.5599, lift: 0 },
  { id: 'board.print', district: 'chamsari', poi: 'c23abf66-e6d7-43e6-83c1-9743386c08a5', building: 'x-og-print', theme: 'print', wood: 'oak', x: -403.06, z: 545.6, yaw: 3.0434, lift: 0 },
  { id: 'board.kimchi_tteokbokki', district: 'chamsari', poi: '13946920717', building: 'x-og-48', theme: 'bunsik', wood: 'walnut', x: -417.62, z: 462.4, yaw: 0.0764, lift: 0.13 },
  { id: 'board.samsung_tongdak', district: 'chamsari', poi: 'd30f3a0d-ee34-4bfc-9e7b-dd74a4bb6705', building: 'x-og-60', theme: 'chicken', wood: 'black', x: -419.1, z: 518.84, yaw: 1.4944, lift: 0 },
  { id: 'board.mala', district: 'chamsari', poi: '8f1f59da-10c8-4fb0-a870-4ce5f1f5ccbb', building: 'fe8afa8f-79ae-4a79-a6fb-8e8985fb8859', theme: 'mala', wood: 'oak', x: -407.96, z: 398.6, yaw: 3.0652, lift: 0 },
  { id: 'board.latteking', district: 'ogeori', poi: '5ab07011-26f5-4a13-aa1f-1a809d17df28', building: 'vw15398-26350', theme: 'coffee', wood: 'walnut', x: -451.922, z: 639.307, yaw: -0.0292, lift: 0.129 },
  { id: 'board.dakhanmari', district: 'ogeori', poi: '3964330732', building: 'vw15386-25878', theme: 'lunch', wood: 'black', x: -455.112, z: 595.17, yaw: -0.5593, lift: 0 },
  { id: 'board.gamaek', district: 'godae_front', poi: '12074633491', building: '51a4d221-4dfc-479b-b724-4eeb25cf9a40', theme: 'makgeolli', wood: 'oak', x: 182.659, z: 11.993, yaw: -0.2098, lift: 0 },
  { id: 'board.hihey', district: 'godae_front', poi: 'b36a99bc-9fe0-44a1-9c17-d54208e259c6', building: 'vw21435-20539', theme: 'coffee', wood: 'walnut', x: 143.865, z: 41.44, yaw: 0.5366, lift: 0 },
  { id: 'board.salmon', district: 'godae_front', poi: '13854682492', building: 'vw21220-20285', theme: 'salmon', wood: 'black', x: 118.565, z: 21.963, yaw: 2.527, lift: 0 },
  { id: 'board.gukbap_univ', district: 'godae_front', poi: '13854682509', building: 'c799a9cd-4a57-4bb9-a563-5e2f9db16b8b', theme: 'gukbap', wood: 'oak', x: 115.906, z: -62.369, yaw: 2.5265, lift: 0 },
  { id: 'board.donkatsu', district: 'beophu', poi: '13946921250', building: '751818ac-d5b7-4580-8ac5-92554ca33072', theme: 'donkatsu', wood: 'walnut', x: 97.546, z: -471.944, yaw: -1.4065, lift: 0 },
  { id: 'board.dorandoran', district: 'beophu', poi: '45c68940-9fa8-40c6-919b-b2493fbe38e7', building: '780ac65b-9473-4c8e-9f7e-43caf66b67c1', theme: 'lunch', wood: 'black', x: 131.51, z: -483.14, yaw: -1.5381, lift: 0 },
];

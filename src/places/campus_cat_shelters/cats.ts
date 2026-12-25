import type { ShelterId } from './sites.ts';

/** Colours of the portrait on the card, sRGB. */
export interface Coat {
  readonly fur: string;
  readonly mark: string;
  readonly muzzle: string;
  readonly eye: string;
  readonly pattern: 'stripes' | 'mask' | 'patches' | 'plain';
}

export interface CatProfile {
  readonly id: ShelterId;
  readonly name: string;
  readonly trait: string;
  readonly spot: string;
  /** One for each day in turn. */
  readonly sayings: readonly [string, string, string];
  readonly coat: Coat;
}

/** In the order of SHELTER_SITES. */
export const CATS: readonly CatProfile[] = [
  {
    id: 'aegineung_cheese', name: '치즈', trait: '앞발만 하얀 노란 줄무늬. 처음 보는 사람에게도 배를 보입니다.', spot: '애기능 산책로에서 볕이 가장 오래 드는 풀밭',
    sayings: ['실험은 내일 해도 돼요. 햇볕은 지금뿐이에요.', '사료 봉지 소리는 강의동에서도 들려요.', '오늘 언덕 순찰은 세 걸음 하고 끝났어요.'],
    coat: { fur: '#e2a04a', mark: '#b96f24', muzzle: '#fbf3e4', eye: '#5f7a3a', pattern: 'stripes' },
  },
  {
    id: 'sk_future_tuxedo', name: '턱시도', trait: '흰 셔츠에 검은 재킷. 발표 날에도 이 차림 그대로입니다.', spot: 'SK미래관과 육생비오톱 사이 잔디 끝',
    sayings: ['발표는 짧게, 낮잠은 길게 하는 편입니다.', '연못 물고기와는 눈인사만 하는 사이예요.', '팀플에서 제가 맡은 일은 자리 지키기입니다.'],
    coat: { fur: '#2b2a2e', mark: '#1a191c', muzzle: '#f8f5ee', eye: '#c9a33a', pattern: 'mask' },
  },
  {
    id: 'squirrel_calico', name: '삼색이', trait: '세 가지 색이 고루 섞인 털. 발소리만 듣고 단골을 알아봅니다.', spot: '인촌기념관 앞 물소리가 들리는 잔디',
    sayings: ['다람쥐와는 도토리로 휴전 중이에요.', '뛰는 사람은 지각, 걷는 사람은 산책이죠.', '간식은 마음만 받을게요. 사료가 제일이에요.'],
    coat: { fur: '#efdcba', mark: '#cf7f35', muzzle: '#fffaf0', eye: '#6d8a45', pattern: 'patches' },
  },
  {
    id: 'minju_black', name: '까망이', trait: '밤이 되면 눈만 보이는 검은 고양이. 응원 소리에도 놀라지 않습니다.', spot: '민주광장 나무 그늘 가운데 가장 짙은 곳',
    sayings: ['그늘에 있으면 아무도 못 찾아요. 밥그릇만 빼고요.', '응원 연습 박자에 맞춰 꼬리를 흔들어요.', '검은 옷 입고 앉아도 괜찮아요. 털이 안 보이니까요.'],
    coat: { fur: '#26242a', mark: '#3a373f', muzzle: '#38353c', eye: '#e0b83e', pattern: 'plain' },
  },
  {
    id: 'central_mackerel', name: '고등어', trait: '회색 바탕에 짙은 줄무늬. 본관 앞길을 하루 두 번 돌아봅니다.', spot: '중앙광장 동쪽 산책로와 맞닿은 잔디',
    sayings: ['잔디밭 순찰 끝. 이상 없음, 배고픔 있음.', '열람실 자리는 없어도 제 자리는 늘 있어요.', '졸업사진에 세 번 나왔어요. 전부 뒷모습으로요.'],
    coat: { fur: '#9b9a94', mark: '#4f4f4d', muzzle: '#efece4', eye: '#7f9a4a', pattern: 'stripes' },
  },
];

/** The saying of a day. Damaged day counters give the first one. */
export function sayingOf(cat: CatProfile, day: unknown): string {
  const n = typeof day === 'number' && Number.isFinite(day) && day > 0 ? Math.floor(day) : 0;
  return cat.sayings[n % cat.sayings.length]!;
}

/** Portrait as the text of an SVG file, 64 units wide. */
export function portrait({ coat }: CatProfile): string {
  const { fur, mark, muzzle, eye, pattern } = coat;
  const path = (d: string, fill: string): string => '<path d="' + d + '" fill="' + fill + '"/>';
  const line = (d: string, color: string, width: number): string => '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="' + width + '" stroke-linecap="round"/>';
  const marks = {
    stripes: line('M32 15v9M25 16l2 7M39 16l-2 7M10 36l7 1M10 43l7-1M54 36l-7 1M54 43l-7-1', mark, 2.6),
    mask: path('M32 27c-3 8-9 12-13 18 3 8 8 11 13 11s10-3 13-11c-4-6-10-10-13-18z', muzzle),
    patches: path('M8 34C8 20 18 14 30 14c1 9-4 19-13 23z', mark) + path('M40 15c9 2 16 9 16 20-7 0-14-6-16-20z', '#38332f'),
    plain: '',
  }[pattern];
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
    + path('M10 6l16 10-14 14zM54 6L38 16l14 14z', fur) + path('M13 12l8 6-7 6zM51 12l-8 6 7 6z', '#d99a94')
    + '<ellipse cx="32" cy="36" rx="24" ry="22" fill="' + fur + '"/>' + marks
    + '<ellipse cx="32" cy="46" rx="10" ry="7.5" fill="' + muzzle + '"/>'
    + [22, 42].map((x) => '<ellipse cx="' + x + '" cy="35" rx="4.4" ry="5" fill="' + eye + '"/><ellipse cx="' + x + '" cy="35" rx="1.7" ry="4.2" fill="#141216"/>').join('')
    + path('M29 42h6l-3 3.4z', '#c9706c') + line('M32 45.5c0 3-4 4-6 2.4M32 45.5c0 3 4 4 6 2.4', pattern === 'plain' ? '#b9b2ad' : '#4a403a', 1.3)
    + '</svg>';
}

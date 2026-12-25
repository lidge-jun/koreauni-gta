/** Shop records for places nobody has surveyed yet. Name and kind come from the map; everything else is assumed. */
import type { BuildingInfo, PoiInfo } from '../../contracts/world.ts';
import type { CityIndex } from '../core/data.ts';
import type { Frame, Rand } from '../core/geo.ts';
import { seeded } from '../core/geo.ts';
import type { Art, Bay, FrontItem, InteriorKind, ShopRecord, SignSpec, TextLine } from './record.ts';

interface Look { kind: InteriorKind; art: Art; palettes: readonly (readonly [bg: string, ink: string, accent: string])[]; items: readonly FrontItem['kind'][] }
const LOOKS: readonly (readonly [RegExp, Look])[] = [
  [/편의점|세븐|7-?eleven|\bcu\b|gs25|이마트24|mini ?stop|convenience|마트|supermarket/i, { kind: 'convenience', art: 'star', palettes: [['#f4f4f0', '#1c6b3a', '#e4761f'], ['#5b2f91', '#ffffff', '#a6d72f'], ['#0f7fc4', '#ffffff', '#5fd0e0']], items: ['table', 'stool', 'bin', 'box'] }],
  [/커피|coffee|cafe|카페|이디야|스타벅스|bakery|베이커리|빵|tea|티|디저트|ice_cream|설빙/i, { kind: 'cafe', art: 'cup', palettes: [['#3a2a20', '#f2dfb8', '#c98d4a'], ['#f3efe6', '#2f2a26', '#7a5a3c'], ['#1f3d36', '#f0ead8', '#b5894e'], ['#20252b', '#ffffff', '#d8b35a']], items: ['aBoard', 'plant', 'table'] }],
  [/치킨|chicken|닭|호프|맥주|beer|\bbar\b|pub|포차|주점|술/i, { kind: 'bar', art: 'beer', palettes: [['#b3201c', '#ffffff', '#ffd23c'], ['#1d1a19', '#ffcf4a', '#d6402a'], ['#e9a01c', '#2a1710', '#8f1b14']], items: ['scooter', 'crates', 'aBoard', 'gasBottles'] }],
  [/버거|burger|피자|pizza|fast_food|토스트|김밥|분식|떡볶이/i, { kind: 'fastfood', art: 'burger', palettes: [['#c7281e', '#ffffff', '#ffc928'], ['#f2c21d', '#5a1a10', '#c7281e'], ['#ffffff', '#c23a1c', '#f0a030']], items: ['aBoard', 'scooter', 'bin'] }],
  [/노래|karaoke|pc|피시|게임|오락|billiard|당구/i, { kind: 'karaoke', art: 'mic', palettes: [['#3c1361', '#ffffff', '#ff5ad1'], ['#101225', '#5cf0ff', '#ff4fa0']], items: ['aBoard', 'bannerStand'] }],
  [/beauty|hair|헤어|미용|네일|salon|살롱|cosmetics|massage/i, { kind: 'salon', art: 'scissors', palettes: [['#f7f3f0', '#3a3034', '#d58aa0'], ['#20232a', '#ffffff', '#c9a875']], items: ['plant', 'aBoard'] }],
  [/bank|은행|estate|부동산|office|여행|optician|안경|통신|mobile|laundry|세탁|수선|약국|pharmacy/i, { kind: 'office', art: 'leaf', palettes: [['#0d4ea0', '#ffffff', '#f3c433'], ['#ffffff', '#1a57a8', '#e2571c'], ['#1c7a4c', '#ffffff', '#f3e04c']], items: ['bannerStand', 'plant'] }],
  [/restaurant|식당|국밥|찌개|고기|갈비|회|초밥|우동|면|탕|반점|밥|족발|부대/i, { kind: 'restaurant', art: 'bowl', palettes: [['#7d1b1b', '#ffffff', '#f2c14e'], ['#f3e6c8', '#2a1a12', '#a5311c'], ['#2b2a28', '#f5efe0', '#c8792c'], ['#14532f', '#ffffff', '#f2d06b'], ['#d9481c', '#ffffff', '#fff0b0']], items: ['crates', 'aBoard', 'scooter', 'plant', 'gasBottles'] }],
];
const OTHER: Look = { kind: 'retail', art: 'star', palettes: [['#e9e4d8', '#2a2622', '#8d6a3a'], ['#25405e', '#ffffff', '#e8c14f'], ['#5b2336', '#f6e8e0', '#d7a65a'], ['#2f5d50', '#ffffff', '#efd384']], items: ['box', 'plant', 'aBoard'] };
const lookOf = (p: PoiInfo): Look => LOOKS.find(([r]) => r.test(p.kind) || r.test(p.name))?.[1] ?? OTHER;
/** Drops branch names in brackets and anything that could be a phone number. */
const label = (n: string): string => n.replace(/\s*[(（].*?[)）]/g, '').replace(/\d{2,4}-\d{3,4}(-\d{4})?/g, '').replace(/[^\p{Script=Hangul}\p{Script=Latin}\p{N} &'.,·!-]/gu, '').trim().slice(0, 16);

/** Invented names for fronts the map says nothing about, so no real shop is claimed to be there. */
const INVENTED: readonly (readonly [kind: string, names: readonly string[]])[] = [
  ['restaurant', ['언덕집 국밥', '삼거리 식당', '할머니 칼국수', '골목 백반', '담장 갈비', '새벽 해장국', '윗동네 부대찌개', '들기름 막국수']], ['chicken', ['막차 치킨', '두마리 통닭', '골목 호프', '달빛 포차']], ['cafe', ['커피 언덕', '느린 오후', '볕드는 집', '카페 사이']], ['convenience', ['골목 마트', '사거리 슈퍼', '햇살 마트']],
  ['laundry', ['하얀 세탁', '번개 세탁소', '동네 수선']], ['estate', ['언덕 부동산', '대학촌 부동산', '열쇠 부동산']], ['hair', ['가위손 미용실', '단발 헤어', '머리하는 날']], ['fast_food', ['엄마손 김밥', '분식 삼거리', '떡볶이 연구소']], ['retail', ['만물 철물', '연필 문구', '복사와 제본', '자전거 병원', '한올 옷수선', '열쇠 도장']], ['karaoke', ['막곡 노래방', '백점 코인노래']],
];
const invented = (r: Rand, b: BuildingInfo, i: number): PoiInfo => { const [kind, names] = r.pick(INVENTED); return { id: `own-${b.id}-${i}`, name: r.pick(names), kind, cuisine: null, position: { x: 0, y: 0, z: 0 }, building: b.id, signAllowed: true } as unknown as PoiInfo; };
const FONTS = ['black', 'gothic', 'square', 'round', 'pen', 'serif'] as const;
export function autoShops(ix: CityIndex, b: BuildingInfo, f: Frame & { length: number }, rand: Rand, /** fill the gaps between known places with invented shops */ invent = true): ShopRecord[] {
  const pois = b.poiIds.map((id) => ix.data.pois.find((p) => p.id === id)).filter((p): p is PoiInfo => p !== undefined && p.signAllowed && label(p.name).length > 1);
  const slots = Math.max(1, Math.round((f.length - 0.6) / rand.range(3.8, 5))), width = Math.floor((f.length - 0.5) / slots * 100) / 100, out: ShopRecord[] = [], start = (f.length - width * slots) / 2;
  if (width < 1.6) return out; const own = seeded(`invented ${b.id}`);
  const stairs = pois.length > slots || b.levels > 2 ? Math.floor(rand() * slots) : -1;
  for (let i = 0; i < slots; i++) out.push(ground(pois[i] ?? (invent && own.chance(pois.length ? 0.45 : 0.72) ? invented(own, b, i) : null), b, f, start + width * i, width, i === stairs && width > 3.4, seeded(`shop ${b.id} ${i}`)));
  pois.slice(slots, slots + Math.max(0, b.levels - 1) * 2 + 1).forEach((p, i) => { const s = upper(p, b, f, i, seeded(`upper ${b.id} ${i}`)); if (s) out.push(s); });
  return out;
}
const at = (f: Frame, u: number): [number, number] => [Math.round((f.x + f.rx * u) * 100) / 100, Math.round((f.z + f.rz * u) * 100) / 100];
const assumed = { name: 'assumed', position: 'assumed', width: 'assumed', floor: 'assumed', front: 'assumed', awning: 'assumed', interior: 'assumed' } as const;

function ground(p: PoiInfo | null, b: BuildingInfo, f: Frame, u0: number, width: number, stairs: boolean, r: Rand): ShopRecord {
  const l = p ? lookOf(p) : OTHER, [bg, ink, accent] = r.pick(l.palettes), name = p ? label(p.name) : '', closed = !p && r.chance(0.55), height = r.range(2.7, 3.0);
  const bays: Bay[] = [], side = stairs ? 1.15 : 0, pier = r.range(0.18, 0.35); let rest = width - pier * 2 - side; bays.push({ kind: 'wall', width: pier });
  if (closed) bays.push({ kind: 'shutter', width: rest });
  else {
    const door = Math.min(rest, r.chance(0.35) && rest > 2.6 ? 1.7 : 1), glass = rest - door, left = r.chance(0.5), win: Bay | null = glass > 0.35 ? { kind: 'window', width: glass, sill: r.pick([0.12, 0.45, 0.8]), panes: Math.max(1, Math.round(glass / 1.05)), folding: l.kind === 'bar' && r.chance(0.5) } : null;
    const d: Bay = { kind: 'door', width: win ? door : rest, style: door > 1.5 ? 'sliding' : r.pick(['swing', 'swing', 'sliding']), recess: r.chance(0.4) ? r.range(0.3, 0.7) : 0 };
    if (left) bays.push(d); if (win) bays.push(win); if (!left) bays.push(d);
  }
  rest = 0; bays.push({ kind: 'wall', width: pier }); if (stairs) bays.push({ kind: 'stairs', width: side, dir: r.chance(0.75) ? 'up' : 'down' });
  const sum = bays.reduce((n, q) => n + q.width, 0); bays[0].width += width - sum;
  const signs: SignSpec[] = [], h = r.range(0.75, 1.05), lit = r.pick(['face', 'face', 'letters', 'spot'] as const), font = r.pick(FONTS);
  if (name) {
    const art = r.chance(0.55), text: TextLine[] = [{ text: name, x: art ? 0.57 : 0.5, y: 0.5, size: font === 'pen' ? 0.72 : 0.54, colour: ink, font }];
    signs.push({ type: lit === 'letters' ? 'channel' : 'fascia', flag: 'assumed', u: 0.05, y: height + 0.04, size: [width - 0.1, h], depth: r.range(0.16, 0.3), bg, lit, text, art: art ? [{ kind: l.art, x: Math.min(0.2, h / width * 0.75), y: 0.5, size: 0.66, colour: accent }] : [], bands: r.chance(0.35) ? [{ from: 0.88, to: 1, colour: accent }] : [] });
    if (r.chance(0.65)) signs.push({ type: 'projecting', flag: 'assumed', u: r.chance(0.5) ? 0.15 : width - 0.15, y: height + h + r.range(0.1, 0.5), size: [0.62, r.range(0.7, 1.9)], depth: 0.2, bg, lit: 'face', text: [{ text: name.replace(/\s/g, '').slice(0, 7), x: 0.5, y: 0.5, size: 0.11, colour: ink, font, stacked: true }] });
  }
  const items: FrontItem[] = []; if (!closed && p) for (const k of l.items) if (r.chance(0.42)) items.push({ kind: k, flag: 'assumed', u: r.range(0.4, width - 0.4), out: r.range(0.4, 0.75), yaw: r.range(-0.35, 0.35), colour: accent, text: name, art: l.art });
  return {
    id: p ? `map-${p.id}` : `none-${b.id}-${u0.toFixed(1)}`, name, category: p?.kind ?? 'vacant', building: b.id, poi: p && !(p.id as string).startsWith('own-') ? p.id : null, position: at(f, u0 + width / 2), width, floor: 0,
    front: { height, bays, frame: r.pick(['#25282a', '#8f969a', '#e4e2dc', '#4a3a2c']), surround: { material: r.pick(['concrete', 'graniteDark', 'wood', 'plaster', 'metalPanel'] as const), colour: r.pick(['#ffffff', '#d8d2c6', '#8c8780', '#5a5049']) }, recess: r.range(0.06, 0.16), step: r.chance(0.6) ? 0.15 : 0.03, transom: r.chance(0.5) ? 0.45 : 0 },
    awning: !closed && p && r.chance(0.42) ? { kind: 'sloped', u: 0, width, y: height - 0.08, depth: r.range(0.7, 1.1), drop: 0.42, colour: r.pick([bg, accent, '#7a1f22', '#1f5a43']), stripe: r.chance(0.3) ? '#f2eee4' : undefined } : null,
    interior: closed ? null : { kind: p ? l.kind : 'dark', depth: r.range(3, 4.6), wall: r.pick(['#efe4d0', '#d9cfc0', '#b98f66', '#f2f0ea', '#8b4a34']), floor: r.pick(['#8a7e70', '#5a4636', '#b8b1a6', '#3f3c3a']), accent, light: r.pick([2900, 3200, 4000, 5200]) },
    signs, outside: items, survey: null, flags: assumed,
  };
}
function upper(p: PoiInfo, b: BuildingInfo, f: Frame & { length: number }, i: number, r: Rand): ShopRecord | null {
  const l = lookOf(p), [bg, ink, accent] = r.pick(l.palettes), name = label(p.name), floor = 1 + Math.floor(i / 2), y = 4.3 + (floor - 1) * 3.2 + 2.1, font = r.pick(FONTS); if (floor >= Math.max(2, b.levels)) return null;
  const w = Math.min(f.length * 0.48, r.range(2.6, 4.2)), u = i % 2 ? f.length - w - 0.3 : 0.3, vertical = r.chance(0.45);
  const main: SignSpec = vertical
    ? { type: 'projecting', flag: 'assumed', u: i % 2 ? w - 0.2 : 0.2, y: y - 1.4, size: [0.8, 2.4], depth: 0.22, bg, lit: 'face', text: [{ text: name.replace(/\s/g, '').slice(0, 7), x: 0.5, y: 0.46, size: 0.115, colour: ink, font, stacked: true }, { text: `${floor + 1}F`, x: 0.5, y: 0.93, size: 0.085, colour: accent, font: 'black' }] }
    : { type: 'fascia', flag: 'assumed', u: 0, y: y - 0.1, size: [w, 0.8], depth: 0.18, bg, lit: 'face', text: [{ text: name, x: 0.46, y: 0.5, size: 0.52, colour: ink, font }, { text: `${floor + 1}F`, x: 0.92, y: 0.7, size: 0.3, colour: accent, font: 'black' }] };
  return { id: `map-${p.id}`, name, category: p.kind, building: b.id, poi: p.id, position: at(f, u + w / 2), width: w, floor, front: null, awning: null, interior: null, signs: [main], outside: [], survey: null, flags: assumed };
}

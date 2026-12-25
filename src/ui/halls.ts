/** The buildings a player can walk into: what they are called on signs in 2026, where their doors are and what their rooms are called. No page and no canvas here. */
import type { PlaceDefinition } from '../contracts/place.ts';

export interface Hall {
  /** id in the place registry */ place: string; name: string;
  /** anchors on open ground in front of the ways in, which a route can reach; the first one carries the mark */ doors: readonly string[];
  /** ids on the map */ buildings: readonly string[];
  /** false for the gate, which is walked through */ rooms: boolean;
}
const hall = (place: string, name: string, doors: readonly string[], buildings: readonly string[], rooms = true): Hall => ({ place, name, doors, buildings, rooms });
export const HALLS: readonly Hall[] = [
  hall('main_hall', '본관', ['main_hall.front', 'main_hall.rear'], ['183044140']),
  hall('main_gate', '정문', ['main_gate.outside', 'main_gate.inside'], ['944932586'], false),
  hall('central_plaza', '중앙광장 지하', ['central_plaza.gate', 'central_plaza.court_left', 'central_plaza.court_right'], []),
  hall('business_main', '경영본관', ['business_main.front'], ['448208838']),
  hall('hyundai_motor', '현대자동차경영관', ['hyundai_motor.street'], ['469055518', '1510209716', '1510209717']),
  hall('inchon_hall', '인촌기념관', ['inchon_hall.front'], ['392749251']),
  hall('sk_future', 'SK미래관', ['sk_future.front'], ['744727180']),
  hall('samsung_centennial', '백주년기념삼성관', ['samsung_centennial.front'], ['435326229']),
  hall('lg_posco', 'LG-POSCO경영관', ['lawn'], ['6913139']),
  hall('central_library', '중앙도서관', ['entrance'], ['469055517']),
  hall('haesong_library', '해송법학도서관', ['haesong_library.door', 'haesong_library.back'], ['448207388']),
  hall('media-hall', '미디어관', ['street'], ['468227413', 'vw17232-21529']),
  hall('jeonggyeong', '상남정경관', ['front', 'rear'], ['172669887']),
  hall('piville', '파이빌99', ['piville.front', 'piville.terrace', 'piville.north'], ['469055523']),
  hall('humanities_hall', '인문사회관', ['humanities_hall.front'], ['1460707417']),
  hall('hana_square', '하나스퀘어', ['hana.gate', 'hana.pavilion'], ['803710534', '804525738']),
  hall('science_library', '과학도서관', ['library.gate'], ['26628700']),
  hall('science_plaza', '자연계 중앙광장', ['science_plaza.gate', 'science_plaza.gate_west', 'science_plaza.gate_east'], []),
  hall('student_union', '한투스퀘어', ['union.gate'], ['435326231']),
  hall('memorial_418', '4.18기념관', ['memorial.gate'], ['435326230']),
  hall('anam_station', '안암역', ['anam.exit2', 'anam.exit1', 'anam.exit3', 'anam.exit4'], []),
  hall('shop_cu', 'CU 고대점', ['shop_cu.door'], ['x-og-56']),
  hall('shop_waffle', '와플앨리', ['shop_waffle.door'], ['4ceead3e-6507-4cc6-ac48-45d5045c3dc1']),
  hall('shop_bunsik', '팡이네분식', ['shop_bunsik.door'], ['x-og-47']),
  hall('chamsari_karaoke', '닥터브이 코인노래연습장', ['chamsari_karaoke.door'], ['91977db1-d0d5-4297-a739-a05989ac1c1a']),
  hall('anam_bakery', '안암책빵', ['anam_bakery.door'], ['vw20405-20313']),
  hall('beophu_cafe', '카페 법후', ['beophu_cafe.door'], ['31318b3c-b997-43db-812c-462e4efc96da']),
  hall('beophu_diner', '법후식당', ['beophu_diner.door'], ['dffe6938-7b11-43a4-941d-bd1c6dae076d']),
  hall('medice-hospital', '안암병원', ['emergency'], ['26628714', '1342060850', '1342060851']),
  hall('hospital_district.atrium', '메디컴플렉스', ['front'], []),
  hall('hospital_district.college', '의과대학', ['door'], ['26628715'], false),
  hall('hospital_district.moonsook', '문숙의학관', ['door'], ['1342060853', '1342060859'], false),
  hall('hospital_district.nursing', '우정간호학관', ['door'], ['448711918'], false),
  hall('hospital_district.pharmacies', '고대약국', ['front'], ['vw14607-22381', 'f4254a24-b36a-47d0-9c43-116fce550b75', '7bb5ac10-cd85-49db-b217-cebec297b5d7']),
  hall('medice-rink', '아이스링크', ['stairs'], ['393234307']),
];
const BY_PLACE = new Map(HALLS.map((q) => [q.place, q])), BY_BUILDING = new Map(HALLS.flatMap((q) => q.buildings.map((id) => [id, q] as const)));
export const hallOfBuilding = (id: string): Hall | null => BY_BUILDING.get(id) ?? null;
/** Name of a building the way people say it: without the university in front. */
export const buildingName = (b: { id: string; name: string | null }): string | null => BY_BUILDING.get(b.id)?.name ?? (b.name?.replace(/^고려대학교\s*(?=\S)/, '') || null);

/** Rooms by the name of their floor in the place files, without the number at its end. The words are those of the signs inside. */
const ROOMS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  main_hall: { hall: '중앙 홀', corridor_l: '복도', corridor_r: '복도', stairs_l: '계단', stairs_r: '계단', tread_l: '계단', tread_r: '계단', landing_l: '계단', landing_r: '계단', passage_l: '복도', passage_r: '복도', lobby_l: '로비', lobby_r: '로비', door: '현관', rear_door: '후문', arch: '현관', porch: '현관', porch_back: '후문', porch_side_l: '현관', porch_side_r: '현관' },
  central_plaza: { b1_atrium_l: 'B1 아트리움', b1_atrium_r: 'B1 아트리움', b1_cafe: 'B1 카페', b1_corridor: 'B1 복도', b1_gate: 'B1 출입구', b1_lobby_l: 'B1 로비', b1_lobby_r: 'B1 로비', b1_lounge: 'B1 라운지', b1_maru: 'B1 마루 라운지', b1_passage: 'B1 연결 통로', b1_vestibule: 'B1 현관' },
  business_main: { lobby: '1층 로비', corridor: '1층 복도', stair_foot: '계단', stair_a: '계단', stair_landing: '계단', stair_b: '계단', upper_hall: '2층 홀', upper_step: '2층 계단', lounge: '2층 라운지', stage: '2층 라운지' },
  hyundai_motor: { entry: '1층 현관', ground: '1층 로비', landing: '계단', seat_steps_l: '아트리움 계단석', seat_steps_r: '아트리움 계단석', hall: 'B1 홀', hall_shaft: 'B1 아트리움', trading: 'B1 KUBS Trading Zone', cafe: 'B1 블루포트 카페' },
  inchon_hall: { lobby: '로비', lobby_open: '로비', gallery_front: '2층 회랑', gallery_side_l: '2층 회랑', gallery_back_l: '2층 회랑', gallery_door_l: '2층 회랑', gallery_side_r: '2층 회랑', gallery_back_r: '2층 회랑', gallery_door_r: '2층 회랑', gallery_edge: '2층 회랑', stair_l: '계단', stair_r: '계단', hall_front: '대강당', hall_row: '대강당 객석', hall_back: '대강당', balcony_back: '대강당 2층', balcony_row: '대강당 2층 객석', stage: '대강당 무대', stage_steps_l: '무대 계단', stage_steps_r: '무대 계단' },
  sk_future: { lobby: '로비', porch_in: '로비', atrium: '아트리움', agora: '아고라', seat: '아고라', f2_left: '2층 회랑', f2_right: '2층 회랑', f2_front: '2층 회랑', f2_back: '2층 회랑', passage: '복도', lounge: '라운지', tier: '라운지 계단석', aisle: '라운지 계단석' },
  samsung_centennial: { atrium: '원형 홀', ring: '2층 회랑', way_back: '2층 회랑', entry: '현관', porch_in: '현관', cafe: '카페', museum: '박물관', museum_neck: '박물관', lounge: '라운지', lounge_neck: '라운지', stair_foot: '계단', stair: '계단', landing: '계단' },
  lg_posco: { lobby: '로비', lobby_l: '로비', lobby_r: '로비', gallery: '갤러리', head: '갤러리', stair: '계단', hall: '강당', link: '강당', lounge: '라운지' },
  central_library: { vestibule: '현관', lobby: '로비', niche_l: '로비', lounge: '라운지', forest: '포레스트존', reading: '열람실', stair: '계단', gallery_f: '2층 회랑', gallery_b: '2층 회랑', gallery_l: '2층 회랑', gallery_r: '2층 회랑', gallery_head: '2층 회랑', gallery_end: '2층 회랑', stacks: '2층 자료실' },
  haesong_library: { hall: '1층 자료실', terrace: '현관 테라스', back: '뒷마당 테라스', stair: '계단', gallery: '2층 회랑', reading: '2층 열람실' },
  'media-hall': { lobby: '로비', lifts: '승강기 앞', passage: '복도', lounge: '라운지', up_west: '2층', up_gallery: '2층 회랑', stair: '계단' },
  jeonggyeong: { lobby: '로비', stairs: '계단', stair_a: '계단', stair_b: '계단', landing: '계단', upper: '2층', corridor: '복도', study: '열람실', hall: '홀', glassroom: '학생휴게실' },
  piville: { cafe: '1층 카페', cafe_door: '1층 카페', cafe_yard_door: '1층 카페', studio: '2층 스튜디오', studio_door: '2층 스튜디오', mezzanine: '3층 미디어 준비실', open_studio: '4층 오픈 스튜디오', open_studio_door: '4층 오픈 스튜디오', s_studio: 'S동 스튜디오', s_studio_door: 'S동 스튜디오', door: '계단', under_stair: '계단', landing: '계단', landing_deck: '계단', stair_1a: '계단', stair_1b: '계단', stair_1_half: '계단', stair_2a: '계단', stair_2b: '계단', stair_2_half: '계단', stair_3a: '계단', stair_3b: '계단', stair_3_half: '계단', stair_4a: '계단', stair_4b: '계단', stair_4_half: '계단', s_stair_a: 'S동 계단', s_stair_b: 'S동 계단', s_stair_c: 'S동 계단', lane_stair: 'S동 계단', court_steps: '마당 계단', court_steps_top: '마당 계단' },
  humanities_hall: { lobby: '1층 로비', atrium: '아트리움', cafe: '1층 카페', lounge: '1층 학생 라운지', hall_back: '대강의실', hall_tier: '대강의실', hall_front: '대강의실', stage_step: '대강의실 무대', stage: '대강의실 무대', stair: '계단', seat: '아트리움 계단석', student_lounge: '2층 학생 라운지', gallery_l: '2층 회랑', gallery_r: '2층 회랑', gallery_back: '2층 회랑', reading: '2층 열람실', corridor: '2층 복도', classroom: '201 강의실', seminar: '202 세미나실' },
  hana_square: {
    west_court: 'B1 서쪽 마당', court_low: '서쪽 마당 계단', court_landing: '서쪽 마당 계단', court_high: '서쪽 마당 계단', east_court: 'B1 동쪽 마당', hall: '1층 로비', hall_stair: '계단', atrium: 'B1 아트리움', stage: 'B1 아트리움', stage_step: 'B1 아트리움', corridor: 'B1 복도', exhibition: 'B1 전시홀',
    cafe: 'B1 카페', lounge: 'B1 피아노 라운지', piano_stage: 'B1 피아노 라운지', passage: 'B1 연결 통로', pavilion_low: 'B1 파빌리온', pavilion: '1층 파빌리온', pav_n_low: '파빌리온 계단', pav_n_high: '파빌리온 계단', pav_n_landing: '파빌리온 계단', pav_s_low: '파빌리온 계단', pav_s_high: '파빌리온 계단', pav_s_landing: '파빌리온 계단',
  },
  science_library: { lobby: '1층 로비', gallery: '2층 회랑', main_low: '계단', main_landing: '계단', main_high: '계단', alpha: '알파 라운지', infinity: '인피니티 라운지', booths: '인피니티 라운지', stacks: '1층 서고', basement: 'B1 연결 통로', basement_well: 'B1 연결 통로', under_low: '계단', under_landing: '계단', under_high: '계단' },
  science_plaza: {
    valley: 'B1 아카데믹 밸리', lawn: 'B1 아카데믹 밸리', garden: 'B1 애기능 정원', stand: '애기능 정원 스탠드', aisle86: '애기능 정원 계단', aisle126: '애기능 정원 계단', bridge: '밸리 다리',
    stair1_low: '선큰 계단', stair1_landing: '선큰 계단', stair1_high: '선큰 계단', stair2_low: '선큰 계단', stair2_landing: '선큰 계단', stair2_high: '선큰 계단', stair2_top: '선큰 계단', stair3_low: '선큰 계단', stair3_landing: '선큰 계단', stair3_high: '선큰 계단',
    b1_corridor: 'B1 복도', b1_atrium: 'B1 웰컴센터', b1_cafe: 'B1 밸리 카페', b1_lounge: 'B1 애기능 라운지', b1_hall: 'B1 다목적홀', b1_stage: 'B1 다목적홀', b1_south: 'B1 스터디 라운지', b1_stair_low: '계단', b1_landing: '계단', b1_stair_high: '계단', f1_head: '1층 스터디 라운지', f1_lounge: '1층 스터디 라운지',
  },
  student_union: { hall: '1층 로비', stair: '계단', second: '2층 라운지' },
  memorial_418: { lobby: '로비', exhibition: '전시실' },
  anam_station: { rest1: '1번 출구 계단', exit1_1: '1번 출구 계단', exit1_2: '1번 출구 계단', rest2: '2번 출구 계단', exit2_1: '2번 출구 계단', rest3: '3번 출구 계단', exit3_1: '3번 출구 계단', rest4: '4번 출구 계단', exit4_1: '4번 출구 계단', exit4_2: '4번 출구 계단', concourse: '지하 대합실', platform: '승강장' },
  shop_cu: { shop: '매장' },
  shop_waffle: { shop: '매장' },
  shop_bunsik: { hall: '홀', end: '홀' },
  chamsari_karaoke: { step: '입구', lounge: '코인노래방·PC 라운지' },
  anam_bakery: { step: '입구', shop: '베이커리·북카페' },
  beophu_cafe: { hall: '홀', bar: '홀', deck: '야외 데크', step: '야외 데크' },
  beophu_diner: { hall: '홀', kitchen: '주방', step: '입구' },
  'medice-hospital': { forecourt: '응급실 앞', lobby: '응급실 로비' },
  'hospital_district.atrium': { lobby: '1층 중앙 로비', lobby_high: '1층 중앙 로비', gallery: '2층 회랑', gallery_side: '2층 회랑', escalator: '에스컬레이터', escalator_head: '에스컬레이터' },
  'hospital_district.pharmacies': { shop: '매장' },
  'medice-rink': { lobby: '로비', landing: '계단', stair: '계단', ice: '빙판', west: '링크 둘레', south: '링크 둘레', north: '링크 둘레', east: '링크 둘레', row: '관중석', aisle: '관중석', garage: '정빙기 차고', ramp: '정빙기 경사로', parking: '주차장' },
};
/** As in src/world/world.ts: how far a floor may lie above the feet, and from which height on a ceiling means open sky. */
const STEP_UP = 0.6, OPEN_AIR = 900;
const inRing = (x: number, z: number, r: readonly (readonly [number, number])[]): boolean => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > z !== r[j][1] > z && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
/** Name of a floor inside its place: 'sk_future.agora_12' is 'agora'. */
export const roomKey = (place: string, floor: string): string => (floor.startsWith(`${place}.`) ? floor.slice(place.length + 1) : floor).replace(/[_-]?\d+$/, '');
export const roomName = (place: string, floor: string): string | null => ROOMS[place]?.[roomKey(place, floor)] ?? null;

export interface Whereabouts { name: string; /** null on the steps in front */ room: string | null; indoors: boolean; /** as it stands on the badge */ text: string }
type P3 = Readonly<{ x: number; y: number; z: number }>;
/** Where somebody stands in a building. at: feet. Null when no floor of the place is under them. */
export function whereIn(p: Pick<PlaceDefinition, 'id' | 'label' | 'floors'>, at: P3): Whereabouts | null {
  let best: PlaceDefinition['floors'][number] | null = null;
  for (const f of p.floors) if (f.y <= at.y + STEP_UP && at.y < f.ceilingY && (!best || f.y > best.y) && inRing(at.x, at.z, f.ring)) best = f;
  if (!best) return null;
  const name = BY_PLACE.get(p.id)?.name ?? p.label.replace(/^고려대학교\s*(?=\S)/, ''), room = roomName(p.id, best.id);
  // The forecourt of the main hall has the height of its roof for a ceiling, so stairs count as inside only when they are named.
  const indoors = best.ceilingY < OPEN_AIR && (best.surface === 'indoor' || best.surface === 'ice' || (best.surface === 'stairs' && room !== null));
  return { name, room, indoors, text: room ? `${name} · ${room}` : indoors ? name : `${name} 앞` };
}

export interface HallMark { hall: Hall; /** the marked door */ x: number; z: number; doors: readonly { x: number; z: number }[] }
/** Doors of all buildings that have been registered. */
export function hallMarks(places: readonly PlaceDefinition[]): HallMark[] {
  return HALLS.flatMap((q) => {
    const p = places.find((v) => v.id === q.place); if (!p) return [];
    const doors = q.doors.map((id) => { const a = p.anchors.find((v) => v.id === id); if (!a) throw new Error(`${q.place} has no anchor '${id}'`); return { x: a.position.x, z: a.position.z }; });
    return [{ hall: q, x: doors[0].x, z: doors[0].z, doors }];
  });
}
/** The door that is closest to a point: where a route to the building ends. */
export const nearestDoor = (m: HallMark, x: number, z: number): { x: number; z: number } => m.doors.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));

export type Box = readonly [x0: number, y0: number, x1: number, y1: number];
export const overlaps = (a: Box, b: Box): boolean => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
export interface Laid { seal: readonly [x: number, y: number]; /** middle of the name; null when it finds no free place */ tag: readonly [x: number, y: number] | null }
const NUDGE = [[0, 0], [0, -1], [1, 0], [-1, 0], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]] as const;
/**
 * Finds places for seals and their names, so that nothing covers anything else. Seals come first and move aside by one width at most;
 * a name stands under its seal, over it or beside it. taken grows by everything that was placed.
 */
export function layOut(items: readonly { x: number; y: number; /** width of the name */ w: number }[], o: { size: number; line: number; fits: (b: Box) => boolean }, taken: Box[]): (Laid | null)[] {
  const { size, line } = o, half = size / 2, box = (x: number, y: number, w: number, h: number): Box => [x - w / 2, y - h / 2, x + w / 2, y + h / 2], free = (b: Box): boolean => o.fits(b) && !taken.some((t) => overlaps(t, b));
  const seals = items.map((q) => { for (const [dx, dy] of NUDGE) { const at = [q.x + dx * (size + 2), q.y + dy * (size + 2)] as const, b = box(at[0], at[1], size, size); if (free(b)) { taken.push(b); return at; } } return null; });
  return items.map((q, i) => {
    const s = seals[i]; if (!s) return null; const down = half + line / 2 + 1, side = half + q.w / 2 + 2;
    for (const [dx, dy] of [
      [0, down], [0, -down], [side, 0], [-side, 0],
      [q.w / 2 - half, down], [half - q.w / 2, down], [q.w / 2 - half, -down], [half - q.w / 2, -down],
      [0, down + line], [0, -down - line],
      [side, down], [-side, down], [side, -down], [-side, -down],
      [q.w / 2 - half, down + line], [half - q.w / 2, down + line], [q.w / 2 - half, -down - line], [half - q.w / 2, -down - line],
      [0, down + line * 2], [0, -down - line * 2],
    ]) { const b = box(s[0] + dx, s[1] + dy, q.w, line); if (free(b)) { taken.push(b); return { seal: s, tag: [s[0] + dx, s[1] + dy] as const }; } }
    return { seal: s, tag: null };
  });
}

/** Buildings to walk into: their names, doors and rooms against the real place files and the real map, and the places of their names on both maps. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PLACE_BUILDING_IDS } from '../../src/contracts/place.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import { toGame } from '../../src/places/campus/landmark.ts';
import { site as centralPlaza } from '../../src/places/campus/generated/central_plaza.ts';
import { site as mainGate } from '../../src/places/campus/generated/main_gate.ts';
import { site as mainHall } from '../../src/places/campus/generated/main_hall.ts';
import { site as bizMain } from '../../src/places/biz_inchon/generated/business_main.ts';
import { site as hyundaiMotor } from '../../src/places/biz_inchon/generated/hyundai_motor.ts';
import { site as inchonHall } from '../../src/places/biz_inchon/generated/inchon_hall.ts';
import { SITES as hanaSci } from '../../src/places/hana_sci/sites.ts';
import { site as sciencePlaza } from '../../src/places/science_plaza/generated/site.ts';
import { SITES as anamInteriors } from '../../src/places/anam_interiors/sites.ts';
import { ROOMS as anamFrontDistrict } from '../../src/places/anam_front_district/rooms.ts';
import { hall as jeonggyeong } from '../../src/places/media_jeonggyeong/generated/jeonggyeong.ts';
import { hall as mediaHall } from '../../src/places/media_jeonggyeong/generated/media_hall.ts';
import { placeSite, type SiteMeta } from '../../src/places/medice/layout.ts';
import { site as haesong } from '../../src/places/campus_gates/generated/haesong.ts';
import { site as piville } from '../../src/places/piville/generated/piville.ts';
import { site as humanitiesHall } from '../../src/places/humanities_hall/generated/humanities_hall.ts';
import { site as library } from '../../src/places/posco_lib/generated/central_library.ts';
import { site as posco } from '../../src/places/posco_lib/generated/lg_posco.ts';
import { site as samsung } from '../../src/places/sk_samsung/generated/samsung_centennial.ts';
import { site as skFuture } from '../../src/places/sk_samsung/generated/sk_future.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';
import { SITES as hospitalDistrict } from '../../src/places/hospital_district/generated/district.ts';
import { HOUSES as beophuHouses } from '../../src/places/beophu_district/generated/houses.ts';
import { buildingName, HALLS, hallMarks, hallOfBuilding, layOut, nearestDoor, overlaps, roomName, whereIn, type Box } from '../../src/ui/halls.ts';

const data = new URL('../../public/', import.meta.url), nav = readFileSync(new URL('data/nav.bin', data));
const world = createWorld(JSON.parse(readFileSync(new URL('data/world.json', data), 'utf8')) as WorldFile, nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength) as ArrayBuffer);
interface Site { id: string; origin: readonly number[]; yaw: number; floors: readonly { id: string; y: number; surface: string; ring: readonly (readonly number[])[]; ceilingY: number }[]; anchors: readonly { id: string; kind: string; position: readonly number[]; yaw: number }[] }
/** What the module of a place registers, without its models. */
const built = (s: Site, label: string): PlaceDefinition => {
  const up = s.origin[1], to = (x: number, z: number): [number, number] => toGame(s as never, x, z), [x0, z0] = to(0, 0);
  return { id: s.id, label, buildingIds: [], center: { x: x0, y: up, z: z0 }, preloadRadius: 1, activeRadius: 1, load: () => Promise.resolve(), unload() {},
    floors: s.floors.map((f) => ({ id: s.id + '.' + f.id, y: f.y + up, surface: f.surface as never, ceilingY: f.ceilingY + up, ring: f.ring.map((p) => to(p[0], p[1])) })), anchors: s.anchors.map((a) => { const [x, z] = to(a.position[0], a.position[2]); return { id: a.id, kind: a.kind as never, position: { x, y: a.position[1] + up, z }, yaw: 0 }; }) };
};
const medice = (file: string): PlaceDefinition => { const m = JSON.parse(readFileSync(new URL('assets/medice/' + file + '.site.json', data), 'utf8')) as SiteMeta, p = placeSite(world, m); return { id: m.id, label: m.label, buildingIds: [], center: { x: p.centre[0], y: p.frame.y, z: p.centre[1] }, preloadRadius: 1, activeRadius: 1, load: () => Promise.resolve(), unload() {}, floors: p.floors, anchors: p.anchors }; };
/** The law library goes by another name in the registry than its folder. */
const haesongLibrary = { ...haesong, id: 'haesong_library', anchors: haesong.anchors.map((a) => ({ ...a, id: 'haesong_library.' + a.id })) };
const beophuPlaces: PlaceDefinition[] = beophuHouses.map((h) => ({ id: h.id, label: h.label, buildingIds: [h.building as never], center: { x: h.origin[0], y: h.origin[1], z: h.origin[2] }, preloadRadius: 1, activeRadius: 1, load: () => Promise.resolve(), unload() {}, floors: h.floors.map((f) => ({ id: h.id + '.' + f.id, y: f.y, surface: f.surface as never, ceilingY: f.ceilingY, ring: f.ring.map((p) => [p[0], p[1]] as [number, number]) })), anchors: h.anchors.map((a) => ({ id: h.id + '.' + a.id, kind: a.kind as never, position: { x: a.position[0], y: a.position[1], z: a.position[2] }, yaw: a.yaw })) }));
const places: PlaceDefinition[] = [built(haesongLibrary, haesong.label), built(piville, piville.label), built(humanitiesHall, humanitiesHall.label), built(mainHall as Site, '고려대학교 본관'), built(mainGate as Site, '고려대학교 정문'), built(centralPlaza as Site, '고려대학교 중앙광장'), built(bizMain as Site, bizMain.label), built(hyundaiMotor as Site, hyundaiMotor.label), built(inchonHall as Site, inchonHall.label), built(skFuture as Site, skFuture.label), built(samsung as Site, samsung.label), built(posco, posco.label), built(library, library.label), built(mediaHall.site as Site, mediaHall.label), built(jeonggyeong.site as Site, jeonggyeong.label), ...hanaSci.map((s) => built(s, s.label)), built(sciencePlaza, sciencePlaza.label), ...anamInteriors.map((s) => built(s, s.label)), ...anamFrontDistrict.map((s) => built(s, s.label)), ...beophuPlaces, medice('hospital'), ...hospitalDistrict.map((s) => built({ ...s, id: 'hospital_district.' + s.id } as Site, s.label)), medice('rink')];
for (const p of places) for (const f of p.floors) world.registerFloor(p.id, f);
/** The way the interface asks: the floor under the feet first, then its room. */
const badge = (x: number, y: number, z: number): string | null => { const id = world.ground(x, z, y)?.placeId, p = id ? places.find((q) => q.id === id) : null; return p ? whereIn(p, { x, y, z })?.text ?? null : null; };
const at = (place: string, anchor: string): [number, number, number] => { const a = places.find((q) => q.id === place)!.anchors.find((q) => q.id === anchor)!; return [a.position.x, a.position.y + 0.02, a.position.z]; };

test('all thirty-five places carry the names of 2026, and every building that a place draws belongs to one', () => {
  assert.deepEqual(HALLS.map((q) => q.name), ['본관', '정문', '중앙광장 지하', '경영본관', '현대자동차경영관', '인촌기념관', 'SK미래관', '백주년기념삼성관', 'LG-POSCO경영관', '중앙도서관', '해송법학도서관', '미디어관', '상남정경관', '파이빌99', '인문사회관', '하나스퀘어', '과학도서관', '자연계 중앙광장', '한투스퀘어', '4.18기념관', '안암역', 'CU 고대점', '와플앨리', '팡이네분식', '닥터브이 코인노래연습장', '안암책빵', '카페 법후', '법후식당', '안암병원', '메디컴플렉스', '의과대학', '문숙의학관', '우정간호학관', '고대약국', '아이스링크']);
  assert.deepEqual(HALLS.flatMap((q) => q.buildings).sort(), [...PLACE_BUILDING_IDS].sort());
  for (const id of PLACE_BUILDING_IDS) { const b = world.building(id as never); if (b) assert.equal(buildingName(b), hallOfBuilding(id)!.name); }
  // The map still has the short name of this one.
  assert.equal(world.building('172669887' as never)!.name, '고려대학교 정경관'); assert.equal(buildingName({ id: '172669887', name: '고려대학교 정경관' }), '상남정경관');
  assert.equal(buildingName({ id: 'x', name: '고려대학교 의과대학' }), '의과대학'); assert.equal(buildingName({ id: 'x', name: '고려대학교' }), '고려대학교'); assert.equal(buildingName({ id: 'x', name: null }), null);
});
test('every marked door stands on open ground and can be reached on foot from the main gate', () => {
  const marks = hallMarks(places); assert.equal(marks.length, 35);
  for (const m of marks) for (const d of m.doors) { const way = world.route({ x: 0, y: 0, z: 0 }, { x: d.x, y: 0, z: d.z }, 'walk'); assert.ok(way && way.length > 1, m.hall.name + ' cannot be reached'); assert.ok(Math.hypot(way.at(-1)!.x - d.x, way.at(-1)!.z - d.z) < 1, m.hall.name); }
  const hana = marks.find((m) => m.hall.name === '하나스퀘어')!; assert.deepEqual(nearestDoor(hana, -690, 350), hana.doors[1]); assert.deepEqual(nearestDoor(hana, -800, 420), hana.doors[0]);
  assert.throws(() => hallMarks([{ ...places[0], anchors: [] }]), /has no anchor/);
});
test('inside, the badge names the building and the room', () => {
  for (const [place, anchor, want] of [
    ['sk_future', 'sk_future.atrium', 'SK미래관 · 아트리움'], ['sk_future', 'sk_future.lobby', 'SK미래관 · 로비'], ['samsung_centennial', 'samsung_centennial.atrium', '백주년기념삼성관 · 원형 홀'], ['samsung_centennial', 'samsung_centennial.museum', '백주년기념삼성관 · 박물관'], ['samsung_centennial', 'samsung_centennial.gallery', '백주년기념삼성관 · 2층 회랑'],
    ['lg_posco', 'lobby', 'LG-POSCO경영관 · 로비'], ['lg_posco', 'hall', 'LG-POSCO경영관 · 강당'], ['central_library', 'reading_room', '중앙도서관 · 열람실'], ['central_library', 'forest_zone', '중앙도서관 · 포레스트존'], ['media-hall', 'lobby', '미디어관 · 로비'], ['jeonggyeong', 'lobby', '상남정경관 · 로비'],
    ['hana_square', 'hana.atrium', '하나스퀘어 · B1 아트리움'], ['science_library', 'library.lobby', '과학도서관 · 1층 로비'], ['medice-hospital', 'desk', '안암병원 · 응급실 로비'], ['medice-rink', 'faceoff', '아이스링크 · 빙판'],
    ['chamsari_karaoke', 'chamsari_karaoke.counter', '닥터브이 코인노래연습장 · 코인노래방·PC 라운지'], ['anam_bakery', 'anam_bakery.counter', '안암책빵 · 베이커리·북카페'],
  ] as const) assert.equal(badge(...at(place, anchor)), want);
  const lounge = places.find((q) => q.id === 'hana_square')!.floors.find((f) => f.id === 'hana_square.lounge')!; assert.equal(badge(lounge.ring.reduce((n, q) => n + q[0], 0) / lounge.ring.length, lounge.y, lounge.ring.reduce((n, q) => n + q[1], 0) / lounge.ring.length), '하나스퀘어 · B1 피아노 라운지');
});
test('a room above another is told apart by the height of the feet', () => {
  const [x, y, z] = at('samsung_centennial', 'samsung_centennial.gallery'); assert.match(badge(x, y, z)!, /2층 회랑$/); assert.doesNotMatch(badge(x, y - 5, z) ?? '', /2층/);
});
test('steps in front count as outside, and the street has no badge of a building', () => {
  const [x, y, z] = at('sk_future', 'sk_future.front'), p = places.find((q) => q.id === 'sk_future')!, step = whereIn(p, { x, y: y + 0.2, z }); if (step) { assert.equal(step.indoors, false); assert.equal(step.text, 'SK미래관 앞'); }
  const porch = p.floors.find((f) => f.id === 'sk_future.porch')!, cx = porch.ring.reduce((s, q) => s + q[0], 0) / 4, cz = porch.ring.reduce((s, q) => s + q[1], 0) / 4, out = whereIn(p, { x: cx, y: porch.y, z: cz })!; assert.equal(out.indoors, false); assert.equal(out.text, 'SK미래관 앞');
  assert.equal(badge(-415, world.terrainHeight(-415, 410), 410), null);
});
test('no room is without a name, and the forecourt of the main hall is no room', () => {
  const bad: string[] = []; for (const p of places) for (const f of p.floors) if ((f.surface === 'indoor' || f.surface === 'ice') && !roomName(p.id, f.id)) bad.push(p.id + ' ' + f.id); assert.deepEqual(bad, []);
  const p = places[0]; for (const f of p.floors.filter((q) => /forecourt|front_step|side_step|bed_/.test(q.id))) { const x = f.ring.reduce((n, q) => n + q[0], 0) / f.ring.length, z = f.ring.reduce((n, q) => n + q[1], 0) / f.ring.length, w = whereIn({ ...p, floors: [f] }, { x, y: f.y, z }); if (w) { assert.equal(w.indoors, false, f.id); assert.equal(w.text, '본관 앞'); } }
});
/** Generous width of a name in the font of the map: a syllable is as wide as it is high. */
const wide = (s: string, px: number): number => [...s].reduce((n, c) => n + (c > 'ᄀ' ? px : px * 0.66), 8);
test('on the map every building shows its mark and its name at every scale, and nothing covers anything', () => {
  const marks = hallMarks(places), b = world.bounds;
  for (const [W, H] of [[990, 800], [1000, 720], [1500, 1080], [2100, 1440]]) for (let k = Math.max(W / (b.maxX - b.minX), H / (b.maxZ - b.minZ)); k <= 5; k *= 1.15) for (const m of marks) {
    // The sheet with this building in its middle, as far as the edge of the map allows.
    const items = marks.map((q) => ({ x: (q.x - m.x) * k + W / 2, y: (q.z - m.z) * k + H / 2, w: wide(q.hall.name, 14) })).filter((q) => q.x > 0 && q.y > 0 && q.x < W && q.y < H), taken: Box[] = [], laid = layOut(items, { size: 22, line: 18, fits: () => true }, taken);
    laid.forEach((q, i) => { assert.ok(q?.tag, 'no place for a name at ' + k.toFixed(2)); assert.ok(Math.hypot(q.seal[0] - items[i].x, q.seal[1] - items[i].y) < 36, 'a mark far from its door'); });
    for (let i = 0; i < taken.length; i++) for (let n = i + 1; n < taken.length; n++) assert.ok(!overlaps(taken[i], taken[n]), 'overlap at ' + k.toFixed(2));
  }
});
test('marks give way to those of the game, and a name without room is left out instead of covering one', () => {
  const task: Box = [90, 90, 110, 110], taken: Box[] = [task], [a] = layOut([{ x: 100, y: 100, w: 60 }], { size: 20, line: 14, fits: () => true }, taken); assert.ok(a?.tag); assert.ok(taken.slice(1).every((b) => !overlaps(b, task)));
  const [tight] = layOut([{ x: 100, y: 100, w: 400 }], { size: 20, line: 14, fits: (b) => b[0] > 60 && b[2] < 140 }, []); assert.deepEqual(tight, { seal: [100, 100], tag: null });
  const [none] = layOut([{ x: 100, y: 100, w: 10 }], { size: 20, line: 14, fits: () => false }, []); assert.equal(none, null);
});

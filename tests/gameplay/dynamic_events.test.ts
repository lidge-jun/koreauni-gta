/**
 * All street events in the real game, without a screen: the map, the physics, the keys, the rules of src/gameplay and this module. A player
 * walks, drives, talks, shoves and takes pictures with the same keys as a person. Needs public/data only.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { allHabitatSpots, DOG_SPECS } from '../../src/actors/campus_animals/catalog.ts';
import { createCamera } from '../../src/app/camera.ts';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createLoop } from '../../src/app/loop.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createPlayer } from '../../src/app/player.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import { createSave } from '../../src/app/save.ts';
import type { Weather } from '../../src/contracts/environment.ts';
import { EntityKind } from '../../src/contracts/entity.ts';
import type { GameEvents } from '../../src/contracts/events.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { JOB_SPOTS, PRESS_SITES } from '../../src/gameplay/campus_jobs/catalog.ts';
import { QUIZ_SPOTS } from '../../src/gameplay/campus_quiz/index.ts';
import { STOPS } from '../../src/gameplay/campus_shuttle_travel/catalog.ts';
import { SPORT_SPOTS } from '../../src/gameplay/campus_sports/catalog.ts';
import { MARKED_PLACES } from '../../src/gameplay/anam_delivery_express/index.ts';
import { SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { COURSES } from '../../src/gameplay/campus_running_club/catalog.ts';
import { TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import type { Content } from '../../src/gameplay/content.ts';
import { checkCatalog, EVENT_COUNT, failsOf, inSeason, MOST_ACTIVE, pointsAt, TRIGGER_M, within, ZONES } from '../../src/gameplay/dynamic_events/catalog.ts';
import type { EventDef, EventSpot } from '../../src/gameplay/dynamic_events/catalog.ts';
import { AFTER_BREAK_S, AFTER_IGNORED_S, AFTER_MISSION_S, APART_M, FORGET_M, RANKS, rankOf, rewardFor, solvedKey } from '../../src/gameplay/dynamic_events/director.ts';
import type { Director } from '../../src/gameplay/dynamic_events/director.ts';
import { edgeOf } from '../../src/gameplay/dynamic_events/hud.ts';
import { createDynamicEvents, directorOf } from '../../src/gameplay/dynamic_events/module.ts';
import type { EventRun } from '../../src/gameplay/dynamic_events/runner.ts';
import type { Surface } from '../../src/contracts/world.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { inspect, restart } from '../../src/gameplay/inspect.ts';
import { openWay } from '../../src/gameplay/kit.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as physicsModule } from '../../src/physics/module.ts';
import { SHELTER_SITES } from '../../src/places/anam_bus_shelters/sites.ts';
import { PATIO_SITES } from '../../src/places/anam_cafe_patios/sites.ts';
import { FLEET_SITES } from '../../src/places/anam_parked_fleet/sites.ts';
import { EXIT_SITES } from '../../src/places/anam_subway_craft/sites.ts';
import { PROP_SITES as V4_SITES } from '../../src/places/anam_v4_props_b2/sites.ts';
import { BIKE_STATIONS } from '../../src/places/campus_bike_stations/sites.ts';
import { BUSKING_SITES } from '../../src/places/campus_busking/sites.ts';
import { SHELTER_SITES as CAT_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { BOOTH_SITES } from '../../src/places/campus_club_fair/sites.ts';
import { HISTORY_SITES } from '../../src/places/campus_history_walk/sites.ts';
import { PROP_SITES as SIGNATURE_SITES } from '../../src/places/ku_signature_props/sites.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { site as centralPlaza } from '../../src/places/campus/generated/central_plaza.ts';
import { toGame } from '../../src/places/campus/landmark.ts';
import { BOARD_SITES } from '../../src/places/campus_boards/sites.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { CHEER_SPOT } from '../../src/places/campus_festival/sites.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import { VIEW_SITES } from '../../src/places/campus_viewpoints/index.ts';
import { sizeOf, STANDS } from '../../src/places/chamsari_life/sites.ts';
import { STANDS as HEROES } from '../../src/places/tripo_heroes/sites.ts';
import { createSimModule } from '../../src/sim/module.ts';
import { createTestApi } from '../../src/testing/api.ts';
import { createWorld } from '../../src/world/world.ts';
import { file, navBuffer, world } from '../world/load.ts';

const read = (n: string): unknown => JSON.parse(readFileSync(new URL('../../public/content/' + n + '.json', import.meta.url), 'utf8'));
const raw = (): { version: number; events: EventDef[] } => read('events/world_events') as { version: number; events: EventDef[] }, catalog = checkCatalog(raw()), { events } = catalog, byId = (id: string): EventDef => events.find((d) => d.id === id)!;
const content = (): Content => checkContent({ activities: read('activities'), map: read('map'), opening: read('opening'), missions: ['story', 'side'].flatMap((d) => (read(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: read(d + '/' + n) }))) }, contentSpecs), all = content();

// ---- where things stand

interface FileRoad { id: string; drive: boolean; tunnel: boolean; width: number; pts: [number, number][] }
const carriageways = (file as unknown as { roads: FileRoad[] }).roads.filter((r) => r.drive && !r.tunnel);
const segment = (x: number, z: number, a: readonly number[], b: readonly number[]): number => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z); };
/** Metres to the nearest kerb, negative on a carriageway, and to the nearest centreline with the width of that road. */
function kerb(x: number, z: number): { edge: number; middle: number; width: number } { let edge = Infinity, middle = Infinity, width = 0; for (const r of carriageways) for (let i = 1; i < r.pts.length; i++) { const d = segment(x, z, r.pts[i - 1], r.pts[i]); edge = Math.min(edge, d - r.width / 2); if (d < middle) { middle = d; width = r.width; } } return { edge, middle, width }; }
const spots = (d: EventDef): [string, EventSpot][] => Object.entries(d.spots);
const nextTo = (x: number, z: number, r: number): string | null => { for (let i = 0; i < 16; i++) for (const k of [0, r]) { const b = world.buildingAt(x + Math.sin(i / 16 * Math.PI * 2) * k, z + Math.cos(i / 16 * Math.PI * 2) * k); if (b) return b.name ?? b.id; } return null; };

test('there are 48 events: 10 on Chamsari-gil, 9 around the gate and the junction, 8 behind the law school, 8 at the hospital and 13 on campus', () => {
  assert.equal(events.length, EVENT_COUNT); assert.deepEqual(events.map((d) => d.no), Array.from({ length: EVENT_COUNT }, (_, i) => i + 1));
  assert.deepEqual(Object.fromEntries(Object.keys(ZONES).map((z) => [z, events.filter((d) => d.zone === z).length])), { chamsari: 10, godae: 9, beophu: 8, hospital: 8, campus: 13 });
  for (const d of events) assert.ok(d.steps.length > 0 && d.success.length > 0 && failsOf(d).every((r) => d.fail[r]), d.id);
});
test('every spot of all events lies on open ground outside buildings, people off the carriageway and vehicles clear of its middle', () => {
  const bad: string[] = []; let n = 0;
  for (const d of events) for (const [name, q] of spots(d)) {
    n++; const at = d.id + '.' + name + ' (' + q.x + ', ' + q.z + ')', g = world.ground(q.x, q.z), k = kerb(q.x, q.z), wall = nextTo(q.x, q.z, q.on === 'lane' ? 1 : 0.45);
    if (!g) { bad.push(at + ' has no ground'); continue; } if (wall) bad.push(at + ' stands in or against ' + wall); if (Math.abs(g.y - world.terrainHeight(q.x, q.z)) > 0.01 || g.placeId !== null) bad.push(at + ' is not on the open terrain');
    if (g.surface === 'water' || g.surface === 'stairs') bad.push(at + ' lies on ' + g.surface); if (world.holes.some((h) => h.ring.some(([x, z]) => Math.hypot(x - q.x, z - q.z) < 0.5))) bad.push(at + ' lies at the rim of an opening');
    for (const [dx, dz] of [[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]) if (Math.abs((world.ground(q.x + dx, q.z + dz)?.y ?? Infinity) - g.y) > 0.31) { bad.push(at + ' lies on a steep edge'); break; }
    if (q.on === 'walk' && k.edge < 0) bad.push(at + ' stands ' + (-k.edge).toFixed(2) + ' m inside a carriageway'); if (q.on === 'lane' && (k.middle < Math.max(1.19, k.width * 0.2 - 0.01) || k.edge < -2.95)) bad.push(at + ' blocks the middle of a road, ' + k.middle.toFixed(2) + ' m of ' + k.width);
  }
  assert.deepEqual(bad, []); assert.equal(n, events.reduce((k, d) => k + Object.keys(d.spots).length, 0)); assert.ok(n > EVENT_COUNT * 5, n + ' spots');
});
test('the first 27 events are what they were before the campus got its own six', () => {
  assert.equal(createHash('sha256').update(JSON.stringify(raw().events.slice(0, 27))).digest('hex'), 'b96b64defa2eb3f14794465b62f8c8cc7f4e7612c801ca0d800529ada8470d15');
  assert.deepEqual(events.slice(27, 33).map((d) => [d.no, d.id, d.zone]), [[28, 'cp-coffee-cart', 'campus'], [29, 'cp-midterm-notes', 'campus'], [30, 'cp-inchon-strings', 'campus'], [31, 'cp-hana-club-flyer', 'campus'], [32, 'cp-aegineung-cat', 'campus'], [33, 'cp-minju-night-cheer', 'campus']]);
});
test('the new campus events keep 3.5 m from whatever else stands or answers E on campus, and room to walk past', () => {
  type Mark = readonly [id: string, x: number, z: number]; const mark = (group: string, l: readonly { id: string; x: number; z: number }[]): Mark[] => l.map((q) => [group + ' ' + q.id, q.x, q.z]), bad: string[] = [];
  const near: Mark[] = [...mark('board', BOARD_SITES), ...BOARD_SITES.map((q): Mark => ['reader of ' + q.id, q.x + Math.sin(q.yaw) * 2, q.z + Math.cos(q.yaw) * 2]), ...mark('clock', CLOCK_SITES), ...mark('viewpoint', VIEW_SITES), ...mark('stall', STALL_SITES), ...mark('shelter', SHELTER_SITES), ...mark('monument', allCampusMonumentSites()), ['cheer stage', CHEER_SPOT[0], CHEER_SPOT[1]],
    ...[...QUIZ_SPOTS, ...STOPS, ...JOB_SPOTS, ...PRESS_SITES, ...allInteractionPoints(), ...allHabitatSpots()].map((q): Mark => [q.id, q.at[0], q.at[1]]), ...SPORT_SPOTS.map((q): Mark => [q.kind, q.at[0], q.at[1]]), ...DOG_SPECS.flatMap((q) => [q.home, ...q.patrol].map((p): Mark => [q.id, p[0], p[1]])), ...events.slice(0, 27).flatMap((d) => spots(d).map(([n, q]): Mark => [d.id + '.' + n, q.x, q.z]))];
  assert.ok(near.length > 300, near.length + ' marks'); assert.ok(near.every(([, x, z]) => Number.isFinite(x) && Number.isFinite(z)));
  for (const d of events.slice(27, 33)) for (const [n, q] of spots(d)) {
    assert.equal(q.on, 'walk'); for (const [id, x, z] of near) { const m = Math.hypot(x - q.x, z - q.z); if (m < 3.5) bad.push(d.id + '.' + n + ' is ' + m.toFixed(2) + ' m from ' + id); } if (kerb(q.x, q.z).edge < 0.8) bad.push(d.id + '.' + n + ' stands at the kerb');
    const c = d.cast.find((k) => k.at === n && k.pace); if (c) { const to = d.spots[c.pace!], m = Math.hypot(to.x - q.x, to.z - q.z); for (let i = 0; i <= m; i += 0.4) { const x = q.x + (to.x - q.x) * i / m, z = q.z + (to.z - q.z) * i / m, g = world.ground(x, z); if (!g || g.placeId !== null || g.surface === 'water' || g.surface === 'stairs' || nextTo(x, z, 0.45) || kerb(x, z).edge < 0) bad.push(d.id + '.' + c.id + ' cannot walk at ' + x.toFixed(1) + ', ' + z.toFixed(1)); } }
  }
  const starts = events.map((d) => ({ d, q: d.spots[d.at] })); for (const a of starts.slice(27, 33)) for (const b of starts) if (a !== b && Math.hypot(a.q.x - b.q.x, a.q.z - b.q.z) < APART_M) bad.push(a.d.id + ' starts beside ' + b.d.id); assert.deepEqual(bad, []);
});
test('the campus has something to offer from morning to night, and the cat waits for rain only', () => {
  const open = (minutes: number, weather: Weather): string[] => events.filter((d) => d.no > 27 && d.no <= 33 && inSeason(d.when, { clockMinutes: minutes, weather })).map((d) => d.id);
  assert.deepEqual(open(540, 'clear'), ['cp-coffee-cart']); assert.deepEqual(open(720, 'cloudy'), ['cp-coffee-cart', 'cp-midterm-notes', 'cp-hana-club-flyer']); assert.deepEqual(open(1080, 'clear'), ['cp-midterm-notes', 'cp-inchon-strings']); assert.deepEqual(open(1260, 'clear'), ['cp-minju-night-cheer']); for (let h = 0; h < 24; h++) assert.deepEqual(open(h * 60, 'rain'), ['cp-aegineung-cat']);
});
test('the first 33 events are what they were before #34 to #40 came, and the seven new ones are spread over all five parts of town', () => {
  assert.equal(createHash('sha256').update(JSON.stringify(raw().events.slice(0, 33))).digest('hex'), '9786210bf8a4c1bcc04d6ed3353ce9689de5c59f1afc3311c942ad991e25cea2');
  assert.deepEqual(events.slice(33, 40).map((d) => [d.no, d.id, d.zone, d.steps.map((q) => q.do).join(' ')]), [
    [34, 'cp-snack-id-cat', 'campus', 'talk follow gather talk'], [35, 'cp-sunset-amp', 'campus', 'talk place rhythm talk'], [36, 'cs-midnight-soup', 'chamsari', 'talk carry'], [37, 'gu-moving-relay', 'beophu', 'haul haul talk'],
    [38, 'og-shower-escort', 'godae', 'talk escort talk'], [39, 'hp-blood-relay', 'hospital', 'talk carry talk carry'], [40, 'cp-finals-snack', 'campus', 'talk place place talk'],
  ]);
  assert.deepEqual(new Set(events.slice(33, 40).map((d) => d.zone)), new Set(Object.keys(ZONES)));
});
test('#34 to #40 keep 3.5 m from every neighbour and every older event, 15 m from the busking stages, and start apart from all others', () => {
  type Mark = readonly [id: string, x: number, z: number]; const mark = (group: string, l: readonly { id: string; x: number; z: number }[]): Mark[] => l.map((q) => [group + ' ' + q.id, q.x, q.z]), pair = (group: string, l: readonly { id: string; at: readonly number[] }[]): Mark[] => l.map((q) => [group + ' ' + q.id, q.at[0], q.at[1]]), bad: string[] = [];
  const groups: Record<string, Mark[]> = {
    cat_shelters: mark('cat shelter', CAT_SITES), busking: mark('busking', BUSKING_SITES), history: mark('history', HISTORY_SITES), running: COURSES.flatMap((c) => [c.start, ...c.checkpoints.map((q) => q.at)].map((p): Mark => ['run ' + c.id, p[0], p[1]])), delivery: pair('delivery', MARKED_PLACES), signature: mark('signature', SIGNATURE_SITES), v4: mark('v4', V4_SITES),
    fair: mark('fair', BOOTH_SITES), bikes: mark('bikes', BIKE_STATIONS), patios: mark('patio', PATIO_SITES), subway: EXIT_SITES.map((q): Mark => ['exit ' + q.id, q.stairs.x, q.stairs.z]), fleet: mark('fleet', FLEET_SITES), traps: SPEED_TRAPS.map((q): Mark => ['trap ' + q.id, q.pole[0], q.pole[1]]), badges: pair('badge', TIGER_BADGES),
    boards: mark('board', BOARD_SITES), readers: BOARD_SITES.map((q): Mark => ['reader of ' + q.id, q.x + Math.sin(q.yaw) * 2, q.z + Math.cos(q.yaw) * 2]), clocks: mark('clock', CLOCK_SITES), views: mark('viewpoint', VIEW_SITES), stalls: mark('stall', STALL_SITES), shelters: mark('shelter', SHELTER_SITES), monuments: mark('monument', allCampusMonumentSites()), festival: [['cheer stage', CHEER_SPOT[0], CHEER_SPOT[1]]],
    quiz: pair('quiz', QUIZ_SPOTS), stops: pair('stop', STOPS), jobs: pair('job', JOB_SPOTS), press: pair('press', PRESS_SITES), interactions: pair('interaction', allInteractionPoints()), animals: pair('animal', allHabitatSpots()), sports: SPORT_SPOTS.map((q): Mark => [q.kind, q.at[0], q.at[1]]), dogs: DOG_SPECS.flatMap((q) => [q.home, ...q.patrol].map((p): Mark => [q.id, p[0], p[1]])),
    map: [all.map.kiosks, all.map.wardrobes, all.map.tigers, all.map.shops, all.map.goods, all.map.homes, all.map.eats, all.map.cats, all.map.rides].flat().map((q): Mark => [q.id, q.at[0], q.at[1]]), offers: [...all.activities, ...all.missions].map((q): Mark => [q.id, q.at[0], q.at[1]]), events: events.slice(0, 33).flatMap((d) => spots(d).map(([n, q]): Mark => [d.id + '.' + n, q.x, q.z])),
  };
  for (const [name, l] of Object.entries(groups)) { assert.ok(l.length > 0, name + ' has places'); assert.ok(l.every(([, x, z]) => Number.isFinite(x) && Number.isFinite(z)), name); } const near = Object.values(groups).flat(); assert.ok(near.length > 700, near.length + ' marks');
  const fresh = events.slice(33, 40); for (const [i, d] of fresh.entries()) for (const [n, q] of spots(d)) {
    for (const [id, x, z] of near) { const m = Math.hypot(x - q.x, z - q.z); if (m < 3.5) bad.push(d.id + '.' + n + ' is ' + m.toFixed(2) + ' m from ' + id); } for (const e of fresh.slice(i + 1)) for (const [k, p] of spots(e)) if (Math.hypot(p.x - q.x, p.z - q.z) < 3.5) bad.push(d.id + '.' + n + ' is beside ' + e.id + '.' + k);
    for (const b of BUSKING_SITES) if (Math.hypot(b.x - q.x, b.z - q.z) < 15) bad.push(d.id + '.' + n + ' is in the music of ' + b.id); if (q.on === 'walk' ? kerb(q.x, q.z).edge < 0.8 : d.id !== 'gu-moving-relay') bad.push(d.id + '.' + n + ' stands at the kerb');
  }
  const starts = events.map((d) => ({ d, q: d.spots[d.at] })); for (const a of starts.slice(33, 40)) for (const b of starts) if (a !== b && Math.hypot(a.q.x - b.q.x, a.q.z - b.q.z) < APART_M) bad.push(a.d.id + ' starts beside ' + b.d.id); assert.deepEqual(bad, []);
});
test('#34 to #40 come at hours and in weather that fit: sunset, night, shower, and blood at any time', () => {
  const open = (minutes: number, weather: Weather): number[] => events.filter((d) => d.no > 33 && d.no <= 40 && inSeason(d.when, { clockMinutes: minutes, weather })).map((d) => d.no);
  assert.deepEqual(open(600, 'clear'), [34, 37, 39]); assert.deepEqual(open(1100, 'cloudy'), [34, 35, 37, 39]); assert.deepEqual(open(1300, 'clear'), [36, 39, 40]); assert.deepEqual(open(60, 'clear'), [36, 39, 40]); assert.deepEqual(open(300, 'clear'), [39]); assert.deepEqual(open(720, 'rain'), [38, 39]); assert.deepEqual(open(1300, 'rain'), [36, 38, 39]);
});
test('nobody stands inside the furniture of the street, and everybody can be reached on foot', () => {
  const bad: string[] = [], stands = [...STANDS.map((q) => ({ x: q.x, z: q.z, r: Math.min(...sizeOf(q.model).slice(0, 2)) + 0.15, id: q.id })), ...HEROES.filter((q) => q.fixedY === null).map((q) => ({ x: q.x, z: q.z, r: 0.9, id: q.id }))];
  for (const d of events) for (const [name, q] of spots(d)) {
    for (const s of stands) if (Math.hypot(s.x - q.x, s.z - q.z) < s.r + 0.2) bad.push(d.id + '.' + name + ' stands in ' + s.id); if (q.on !== 'walk') continue; const p = world.route({ x: 0, y: 0, z: 0 }, { x: q.x, y: 0, z: q.z }, 'walk'); if (!p) { bad.push(d.id + '.' + name + ' has no way from the main gate'); continue; }
    const e = p.at(-1)!, y = world.terrainHeight(e.x, e.z); if (Math.hypot(e.x - q.x, e.z - q.z) > 0.6 && !openWay(world, { ...e, y }, { x: q.x, y: world.terrainHeight(q.x, q.z), z: q.z })) bad.push(d.id + '.' + name + ' is cut off from the end of the way');
  }
  assert.deepEqual(bad, []);
});
test('the key E of an event never collides with an offer that is always there', () => {
  const { map } = all, fixed = [...all.activities.map((a) => ({ id: a.id, at: a.at })), ...all.missions.map((a) => ({ id: a.id, at: a.at })), ...[map.kiosks, map.wardrobes, map.tigers, map.shops, map.goods, map.homes, map.eats, map.cats, map.rides].flat().map((q) => ({ id: q.id, at: q.at }))], bad: string[] = [];
  for (const d of events) { const people = d.steps.flatMap((q) => pointsAt(q).cast).map((c) => d.cast.find((x) => x.id === c)!).filter((c) => d.spots[c.at].on === 'walk' && !c.pace).map((c) => c.at); for (const n of new Set([d.at, ...people])) for (const f of fixed) if (Math.hypot(f.at[0] - d.spots[n].x, f.at[1] - d.spots[n].z) < 3) bad.push(d.id + '.' + n + ' is beside ' + f.id); }
  assert.deepEqual(bad, []);
});
test('time limits leave room for the way: on foot without sprinting all the time, by car at town speed', () => {
  const length = (a: EventSpot, b: EventSpot, mode: 'walk' | 'drive'): number => { const p = world.route({ x: a.x, y: 0, z: a.z }, { x: b.x, y: 0, z: b.z }, mode); assert.ok(p, 'no way'); return p.slice(1).reduce((n, q, i) => n + Math.hypot(q.x - p[i].x, q.z - p[i].z), 0); }, bad: string[] = [];
  for (const d of events) {
    let at = d.spots[d.at], ride = false; const where = (c: string): EventSpot => d.spots[d.cast.find((q) => q.id === c)!.at];
    for (const q of d.steps) {
      const to = q.do === 'carry' ? q.to : q.do === 'drive' ? q.to : q.do === 'gather' ? q.items : q.do === 'place' ? q.spots : q.do === 'escort' ? [q.to] : [], stops = q.do === 'talk' ? [where(q.with)] : to.map((n) => d.spots[n]); if (q.do === 'drive') { at = d.spots[q.at]; ride = true; } let way = 0, from = at;
      for (const s of stops) { way += length(from, s, ride ? 'drive' : 'walk'); from = s; } if (q.do === 'haul') way = length(d.spots[q.from], d.spots[q.to], 'walk') * (2 * q.count - 1); const pace = ride ? 7 : q.do === 'escort' ? Math.min(q.pace, 5.6) * 0.8 : q.do === 'haul' ? q.pace : 4.6;
      if (q.limitS !== undefined && way / pace > q.limitS) bad.push(d.id + ' step ' + q.do + ': ' + way.toFixed(0) + ' m in ' + q.limitS + ' s'); if (stops.length) at = from; if (q.do === 'chase') at = d.spots[q.path.at(-1)!];
    }
  }
  assert.deepEqual(bad, []);
});

// ---- rules without a street

test('a damaged file is refused with the name of the event and the reason', () => {
  const broken = (f: (r: ReturnType<typeof raw>) => void, why: RegExp): void => { const r = raw(); f(r); assert.throws(() => checkCatalog(r), why); }, any = (v: unknown): Record<string, any> => v as Record<string, any>;
  broken((r) => { r.events.pop(); }, new RegExp(EVENT_COUNT + ' events')); broken((r) => { any(r.events[0]).id = r.events[1].id; }, /own ids/); broken((r) => { any(r.events[0]).at = 'nowhere'; }, /cs-busking: at points at the unknown spot/); broken((r) => { any(r.events[3].steps[0]).do = 'dance'; }, /cs-drunk-quarrel: step 1: unknown step 'dance'/);
  broken((r) => { delete any(r.events[14].fail).escaped; }, /wr-parcel-thief: no line for the failure 'escaped'/); broken((r) => { any(r.events[2].cast[0]).as = 'dragon'; }, /unknown archetype 'dragon'/); broken((r) => { any(r.events[4].when).hours = []; }, /when\.hours/); broken((r) => { any(r.events[4].when).weather = ['hail']; }, /weather/);
  broken((r) => { any(r.events[20].steps[0]).who = ['nurse']; }, /only a wheelchair can be pushed/); broken((r) => { any(r.events[1].props).push({ kind: 'amp' }); }, /either at or on/); broken((r) => { any(r.events[1].reward).money = 0; }, /reward needs/); assert.throws(() => checkCatalog(null), /version 1/); assert.throws(() => checkCatalog({ version: 2, events: [] }), /version 1/);
});
test('hours may run past midnight, and rain keeps some events at home while one waits for it', () => {
  assert.ok(within(30, [1200, 120]) && within(1300, [1200, 120]) && !within(600, [1200, 120])); assert.ok(within(600, [600, 700]) && !within(700, [600, 700]));
  const busk = byId('cs-busking'), umbrella = byId('gd-umbrella'); assert.ok(inSeason(busk.when, { clockMinutes: 1300, weather: 'clear' })); assert.ok(!inSeason(busk.when, { clockMinutes: 1300, weather: 'rain' })); assert.ok(!inSeason(busk.when, { clockMinutes: 720, weather: 'clear' }));
  for (const w of ['clear', 'cloudy'] as const) assert.ok(!inSeason(umbrella.when, { clockMinutes: 720, weather: w })); assert.ok(inSeason(umbrella.when, { clockMinutes: 720, weather: 'rain' }));
  // Something can happen in every part of town at some hour of every dry day, and somewhere at any hour.
  for (const z of Object.keys(ZONES)) assert.ok(events.some((d) => d.zone === z && Array.from({ length: 24 }, (_, h) => h * 60).some((m) => inSeason(d.when, { clockMinutes: m, weather: 'clear' }))), z); for (let h = 0; h < 24; h++) for (const w of ['clear', 'rain'] as const) assert.ok(events.filter((d) => inSeason(d.when, { clockMinutes: h * 60, weather: w })).length >= 3, h + ' o’clock, ' + w);
});
test('good work and a good name pay more, credits come once, and rough help earns half the fame', () => {
  const d = byId('og-crossing'); assert.deepEqual(rewardFor(d, { bonus: 0, rough: false }, 0, true), { money: 5000, credits: 1, fame: 8 }); assert.deepEqual(rewardFor(d, { bonus: 1, rough: true }, 0, false), { money: 6300, credits: 0, fame: 4 }); assert.equal(rewardFor(d, { bonus: 0, rough: false }, 240, false).money, 5600);
  assert.equal(rankOf(0), RANKS[0]); assert.equal(rankOf(24.9), RANKS[0]); assert.equal(rankOf(25), RANKS[1]); assert.equal(rankOf(1e6), RANKS.at(-1));
});
test('the arrow at the rim points to what is out of sight', () => {
  assert.equal(edgeOf({ x: 0, y: 0, behind: false }), null); assert.ok(Math.abs(edgeOf({ x: 3, y: 0, behind: false })!) < 0.01); assert.ok(Math.abs(Math.abs(edgeOf({ x: -3, y: 0, behind: false })!) - Math.PI) < 0.01); const back = edgeOf({ x: 0.1, y: 0, behind: true })!; assert.ok(back > Math.PI / 4 && back < Math.PI * 0.75, 'behind the player is at the lower rim');
});

// ---- the game itself

(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (f: (t: number) => void): number => { setImmediate(() => { f(0); }); return 0; };
type Seen = { k: keyof GameEvents; e: any; tick: number };
interface Town { s: Services; d(): Director; run(id: string): EventRun; step(n: number): Promise<void>; at(x: number, z: number, y?: number): Promise<void>; api: ReturnType<typeof createTestApi>; yaw(v: number): void; press(a: 'interact' | 'shove' | 'megaphone'): Promise<void>; log: Seen[]; errors: string[]; modules: GameModule[]; storage: Map<string, string> }
const done = (id: string): [string, SaveV1['missions'][string]] => [id, { state: 'done', step: 0, best: 1 }];
/** Starts in free play: the opening and every part of the story that begins by itself are behind the player. */
const freePlay = (at: { x: number; z: number }, clock: number, over: Partial<SaveV1['player']> = {}, progress: Record<string, number> = {}): SaveV1 => ({ version: 1, seed: 7, savedAt: '2026-12-25T00:00:00.000Z', clockMinutes: clock, player: { position: { x: at.x, y: world.ground(at.x, at.z)?.y ?? 0, z: at.z }, yaw: 0, health: 100, money: 20000, credits: 10, warningPoints: 0, ...over }, missions: Object.fromEntries([...all.missions, { id: 'opening' }].map((m) => done(m.id))), collectibles: [], unlockedRespawns: [], progress });
// A town takes about 40 MB: it goes with its test, or the heap is full before the last event.
const open: Town[] = []; afterEach(() => { for (const t of open.splice(0)) for (const m of [...t.modules].reverse()) m.dispose(); });
async function town(at: { x: number; z: number }, o: { clock?: number; weather?: Weather; live?: boolean; player?: Partial<SaveV1['player']>; progress?: Record<string, number>; catalog?: () => unknown } = {}): Promise<Town> {
  const seed = 7, random = createRandom(seed), errors: string[] = [], storage = new Map<string, string>(), fail = (w: string, e: unknown): void => { if (errors.length < 20) errors.push(w + ': ' + (e instanceof Error ? e.stack : String(e))); }, input = createInput(), entities = createEntityStore(), bus = createEventBus(fail), environment = createEnvironment();
  const none = <T>(name: string): T => new Proxy({}, { get(_, k) { throw new Error(name + '.' + String(k) + ' is not available without a screen'); } }) as T, places = createPlaces(() => s, fail);
  const s: Services = { world: createWorld(file, navBuffer()), physics: none('physics'), sim: createEmptySim(), materials: none('materials'), environment: environment.port, entities, events: bus, input: input.port, assets: none('assets'), places: places.registry, quality: createQuality('low'), save: createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } }), hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), random: (n) => random.stream(n) };
  const cam = createCamera(s, () => { input.frame(); }), player = createPlayer(s, cam.rig), wasm = new Uint8Array(readFileSync(new URL('../../src/sim/pkg/anam_sim_bg.wasm', import.meta.url)));
  const modules: GameModule[] = [environment.module, physicsModule(s), ...(o.live ? [createSimModule({ wasm, navUrl: 'data:application/octet-stream;base64,' + Buffer.from(navBuffer()).toString('base64'), seed })(s)] : []), createGameplay(s, () => Promise.resolve(content())), createDynamicEvents(s, () => Promise.resolve(o.catalog ? o.catalog() : raw())), player.module, cam.module];
  const loop = createLoop(modules, { beforeTick() { entities.beginTick(); input.sample(); }, afterTick() { bus.flush(); }, onError(m, phase, e) { fail(m + '/' + phase, e); } }), log: Seen[] = [];
  for (const k of ['money.changed', 'credits.changed', 'entity.downed', 'entity.damaged', 'crime.reported', 'crowd.startled', 'vehicle.honked', 'vehicle.entered'] as const) bus.on(k, (e) => { log.push({ k, e, tick: loop.tick }); });
  for (const f of centralPlaza.floors) s.world.registerFloor(centralPlaza.id, { id: f.id, y: f.y + centralPlaza.origin[1], surface: f.surface as Surface, ceilingY: f.ceilingY + centralPlaza.origin[1], ring: f.ring.map((q) => toGame(centralPlaza, q[0], q[1])) });
  for (const m of modules) await m.init(); const g = s.world.ground(at.x, at.z)!; player.control.spawn({ x: at.x, y: g.y + 0.02, z: at.z }, 0);
  const api = createTestApi({ s, loop, input, player: player.control, rig: cam.rig, random, seed, begin() { s.hud.screen = 'playing'; input.port.setContext('foot'); }, view: { perf: () => ({ frames: 0, cpuP50: 0, cpuP95: 0, cpuP99: 0, gpuP50: null, gpuP95: null, drawCalls: 0, triangles: 0 }), resetPerf() {} }, errors: { list: [] as never, add: ((_w: string, e: unknown) => { fail('api', e); }) as never, attach() {} }, assets: { pending: 0 }, places });
  await api.start({ seed, save: freePlay(at, o.clock ?? 720, o.player, o.progress) }); environment.port.setWeather(o.weather ?? 'clear', 0); environment.port.timeScale = 0;
  const t: Town = { s, api, log, errors, modules, storage, d: () => { const d = directorOf(s); assert.ok(d, 'the director is at work'); return d; }, run: (id) => { const r = t.d().runs.find((q) => q.def.id === id); assert.ok(r, id + ' runs; ' + JSON.stringify(t.d().runs.map((q) => q.def.id)) + ' ' + errors.join()); return r; }, step: (n) => api.step(n), async at(x, z, y) { await api.teleport({ x, z, ...(y === undefined ? {} : { y }) }); await api.step(3); }, yaw(v) { cam.rig.yaw = v; }, async press(a) { input.port.inject(a, 1, 2); await api.step(4); } };
  await t.step(3); open.push(t); return t;
}
const minuteOf = (d: EventDef): number => { const [a, b] = d.when.hours[0]; return (a + ((b - a + 1440) % 1440 || 1440) / 2) % 1440; };
/** Openings in the terrain belong to places whose floors need their models, which this test does without. */
const opening = (x: number, z: number): boolean => world.holes.some((h) => h.ring.some((a, i) => segment(x, z, a, h.ring[(i + 1) % h.ring.length]) < 6));
/** A free place at a distance from the start of an event, on the map and on foot. */
function outside(d: EventDef, metres: number): { x: number; z: number } { const c = d.spots[d.at]; for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2, x = c.x + Math.sin(a) * metres, z = c.z + Math.cos(a) * metres, g = world.ground(x, z); if (!g || g.placeId !== null || nextTo(x, z, 0.8) || opening(x, z)) continue; const p = world.route({ x, y: 0, z }, { x: c.x, y: 0, z: c.z }, 'walk'), way = p?.reduce((n, q, k) => n + (k ? Math.hypot(q.x - p[k - 1].x, q.z - p[k - 1].z) : 0), 0) ?? Infinity; if (way < metres * 2.2 + 10 && openWay(world, { x, y: g.y, z }, { ...p![0], y: world.terrainHeight(p![0].x, p![0].z) })) return { x, z }; } throw new Error('no free place around ' + d.id); }
/** Leaves a single event on the street, so that a test is about that one. */
const only = (id: string) => (): unknown => { const r = raw(); for (const d of r.events) if (d.id !== id) (d as { when: unknown }).when = { hours: [[1439, 1440]], weather: ['rain'] }; return r; };
const start = async (id: string, o: Parameters<typeof town>[1] = {}): Promise<{ t: Town; r: EventRun; d: EventDef }> => { const d = byId(id), c = outside(d, 16), t = await town(c, { clock: minuteOf(d), weather: d.when.weather[0], catalog: only(id), ...o }); await t.step(30); return { t, r: t.run(id), d }; };

/** Plays with the keys: walks round corners along the ways of the map, runs, drives, and presses what the screen offers. */
class Person {
  private readonly t: Town; private readonly r: EventRun; private side = 1; private route: { x: number; z: number }[] = []; private to = { x: NaN, z: NaN }; private best = Infinity; private bestAt = 0; private n = 0;
  constructor(t: Town, r: EventRun) { this.t = t; this.r = r; }
  get me() { return this.t.s.entities.get(this.t.s.entities.playerId)!; }
  gap(p: { x: number; z: number }): number { return Math.hypot(p.x - this.me.position.x, p.z - this.me.position.z); }
  face(p: { x: number; z: number }): void { this.t.yaw(Math.atan2(-(p.x - this.me.position.x), -(p.z - this.me.position.z))); }
  /** One short stretch towards a place that may move. */
  async toward(p: { x: number; z: number }, run: boolean, ticks = 4): Promise<void> {
    const me = this.me.position; this.n += ticks; if (Math.hypot(p.x - this.to.x, p.z - this.to.z) > 2.5 || this.route.length === 0) { const far = openWay(world, me, { x: p.x, y: world.ground(p.x, p.z)?.y ?? me.y, z: p.z }) ? null : world.route(me, { x: p.x, y: 0, z: p.z }, 'walk'); this.route = [...(far ?? []), { x: p.x, z: p.z }]; this.to = { x: p.x, z: p.z }; this.best = Infinity; this.bestAt = this.n; }
    while (this.route.length > 1 && this.gap(this.route[0]) < 1.1) this.route.shift(); const left = this.gap(this.route[0]) + this.route.length * 3; if (left < this.best - 0.3) { this.best = left; this.bestAt = this.n; } this.face(this.route[0]);
    if (this.n - this.bestAt > 80) { this.side = -this.side; this.t.yaw(Math.atan2(-(this.route[0].x - me.x), -(this.route[0].z - me.z)) + this.side * 1.3); this.t.s.input.inject('moveForward', 1, 30); await this.t.step(30); this.route = []; return; } this.t.s.input.inject('moveForward', 1, ticks); if (run) this.t.s.input.inject('sprint', 1, ticks); await this.t.step(ticks);
  }
  /** Plays with the keys until something is so, or the event is over. */
  async until(there: () => boolean, most = 60 * 240): Promise<void> { for (const from = this.r.t; this.r.phase !== 'over' && !there(); ) { if ((this.r.t - from) * 60 > most) throw new Error(this.r.def.id + ': stuck at step ' + this.r.index); await this.act(); } }
  /** Answers the prompt of the event, if it is on screen. */
  async use(): Promise<boolean> { const p = this.t.s.hud.prompt; if (!p || p.key !== 'E' || !this.r.stage.actions.some((a) => a.text() === p.text)) return false; await this.t.press('interact'); return true; }
  async play(most = 60 * 240): Promise<void> {
    for (const from = this.r.t; this.r.phase !== 'over'; ) { if ((this.r.t - from) * 60 > most) throw new Error(this.r.def.id + ': no end at step ' + this.r.index + ' ' + this.r.step?.do + ', ' + JSON.stringify(this.r.stage.goal)); await this.act(); }
  }
  private async act(): Promise<void> {
    const { r, t } = this, q = r.step!, target = r.stage.target?.at, wait = async (n = 2): Promise<void> => { this.n += n; await t.step(n); }; if (!target) { await wait(); return; }
    switch (q.do) {
      case 'rhythm': if (r.phase === 'live' || r.stage.gauge === null) { if (!(await this.use())) await this.toward(target, false); } else if (r.stage.gauge?.label === '지금!') { await this.use(); await wait(4); } else await wait(1); return;
      case 'signal': if (r.phase === 'live' || this.gap(target) > 2.5) { if (!(await this.use())) await this.toward(target, false); } else if (r.stage.gauge?.label === '차가 멈췄다!') { await this.use(); await wait(10); } else await wait(1); return;
      case 'chase': if (this.gap(target) < 1.7) { this.face(target); t.s.input.inject('moveForward', 1, 3); t.s.input.inject('sprint', 1, 3); await t.press('shove'); this.n += 4; } else await this.toward(target, true); return;
      case 'tame': if (this.gap(target) > 2.1 && !(await this.use())) await this.toward(target, false); else if (!(await this.use())) await wait(5); return;
      case 'follow': if (this.gap(target) > 5.6) await this.toward(target, false); else await wait(3); return;
      case 'shot': { const mid = (q.nearM + q.farM) / 2, g = this.gap(target); if (Math.abs(g - mid) > 0.7) { const me = this.me.position, k = mid / (g || 1), f = r.def.spots.front ?? r.def.spots.road, dir = f && g < mid - 0.7 ? { x: f.x - target.x, z: f.z - target.z } : { x: me.x - target.x, z: me.z - target.z }, l = Math.hypot(dir.x, dir.z) || 1; void k; await this.toward({ x: target.x + (dir.x / l) * mid, z: target.z + (dir.z / l) * mid }, false, 2); return; } this.face(target); await wait(1); if ((r.stage.gauge?.value ?? 0) > 0.88) { await this.use(); await wait(40); } return; }
      case 'escort': { if (r.phase === 'live' || (q.push ? t.s.hud.gauge === null : this.gap(r.where(q.who[0])) > (q.close ? 1.9 : 9))) { if (!(await this.use())) await (r.phase === 'live' || q.push ? this.toward(target, false) : wait(3)); return; } await this.toward(target, !q.push && !q.close); return; }
      case 'drive': await this.ride(target); return;
      case 'carry': if (this.me.vehicle !== null) { await this.ride(target); return; } if (!(await this.use())) await this.toward(target, !q.care); return;
      case 'move': await wait(6); return;
      case 'flyers': case 'settle': if (!(await this.use())) await this.toward(target, false); else await wait(20); return;
      default: if (!(await this.use())) await this.toward(target, q.do !== 'talk' || this.gap(target) > 6); else await wait(10);
    }
  }
  private async ride(p: { x: number; z: number }): Promise<void> {
    const { t } = this; if (this.me.vehicle === null) { if (t.s.hud.prompt?.text.endsWith('타기')) { await t.press('interact'); await t.step(10); this.n += 14; } else await this.toward(p, true); return; }
    const near = this.r.step?.do === 'drive' ? 6 : 7; if (this.gap(p) < near + 1) { t.s.input.inject('handbrake', 1, 20); t.s.input.inject('brake', 0.4, 6); await t.step(20); return; } const way = await t.api.driveTo(p.x, p.z, { radius: near, maxSpeed: 13, timeoutTicks: 60 }); if (!way.ok) return;
    // The lane ends here: brake, and walk the rest if the door is farther than an arm's length from the street.
    t.s.input.inject('handbrake', 1, 30); await t.step(30); if (this.r.phase !== 'over' && this.r.step?.do === 'carry' && this.gap(p) > 8.5) { await t.press('interact'); await t.step(10); }
  }
}

test('an event begins within 75 m of the player and not before, says so, and marks its place', async () => {
  const d = byId('ph-prescription'), far = outside(d, TRIGGER_M + 6), t = await town(far, { clock: minuteOf(d), catalog: only(d.id) }); await t.step(60); assert.equal(t.d().runs.length, 0); assert.equal(t.d().closed(d), 'far');
  const near = outside(d, TRIGGER_M - 4); await t.at(near.x, near.z); await t.step(30); const r = t.run(d.id); assert.equal(r.phase, 'live'); assert.ok(t.s.hud.toasts.some((q) => q.title.includes(d.title)), 'a notice'); const marks = new Set<string>(); for (let i = 0; i < 100; i++) { await t.step(1); marks.add(t.s.hud.markers.find((m) => m.id === r.owner)?.kind ?? 'none'); } assert.deepEqual([...marks].sort(), ['activity', 'objective'], 'the marker pulses');
  for (const c of d.cast) { const e = t.s.entities.get(r.actors.get(c.id)!.id)!; assert.ok(Math.abs(e.position.y - world.ground(e.position.x, e.position.z)!.y) < 0.02, c.id + ' stands on the ground'); } await t.step(120); assert.ok(r.bubbles.length > 0, 'somebody speaks'); assert.deepEqual(t.errors, []);
});
test('at most two events run at once, never the same one twice, and they keep apart', async () => {
  const c = byId('cs-delivery-spill').spots.rider, t = await town({ x: c.x, z: c.z }, { clock: 1140 }); let most = 0;
  for (let i = 0; i < 40; i++) { await t.step(20); const { runs } = t.d(); most = Math.max(most, runs.length); assert.ok(runs.length <= MOST_ACTIVE); assert.equal(new Set(runs.map((r) => r.def.id)).size, runs.length); if (runs.length === 2) assert.ok(Math.hypot(runs[0].start.x - runs[1].start.x, runs[0].start.z - runs[1].start.z) >= APART_M); }
  assert.equal(most, MOST_ACTIVE); assert.throws(() => t.d().begin(t.d().runs[0].def), /cannot begin/); assert.throws(() => t.d().begin(byId('gd-umbrella')), /two others/); assert.deepEqual(t.errors, []);
});
test('the wrong hour, the wrong weather, a warning or a menu keep the street quiet', async () => {
  const d = byId('gd-umbrella'), at = outside(d, 20), t = await town(at, { clock: 720, weather: 'clear', catalog: only(d.id) }); await t.step(60); assert.equal(t.d().closed(d), 'season'); assert.equal(t.d().runs.length, 0); t.s.environment.setWeather('rain', 0); await t.step(30); assert.equal(t.run(d.id).phase, 'live');
  const b = byId('cs-busking'), p = outside(b, 20), u = await town(p, { clock: 720, catalog: only(b.id) }); await u.step(60); assert.equal(u.d().runs.length, 0); u.s.environment.setClock(1300); u.s.hud.screen = 'paused'; await u.step(60); assert.equal(u.d().runs.length, 0); u.s.events.emit('crime.reported', { kind: 'theft', at: { ...u.s.entities.get(u.s.entities.playerId)!.position }, points: 12 }); u.s.hud.screen = 'playing'; await u.step(60); assert.equal(u.s.hud.warning, 1); assert.equal(u.d().runs.length, 0); assert.deepEqual([...t.errors, ...u.errors], []);
});
for (const d of events) test(d.no + '. ' + d.id + ' is solved with the keys, on real ways, and pays', async () => {
  const { t, r } = await start(d.id), before = inspect(); assert.notEqual(r.phase, 'over'); await new Person(t, r).play(); assert.deepEqual(r.outcome?.ok ? 'solved' : r.outcome, 'solved', 'step ' + r.index); await t.step(4); const now = inspect(), paid = t.log.find((x) => x.k === 'money.changed' && x.e.reason === 'event:' + d.id && x.e.delta > 0);
  assert.ok(paid, 'money.changed'); assert.ok(paid.e.delta >= d.reward.money && paid.e.delta <= d.reward.money * 1.5, String(paid.e.delta)); assert.equal(now.hud.money, paid.e.balance, 'the balance on screen is the balance of the game'); assert.equal(now.hud.credits - before.hud.credits, d.reward.credits); assert.equal(now.progress[solvedKey(d.id)], 1); assert.ok(now.progress.fame >= Math.floor(d.reward.fame / 2)); assert.ok(t.s.hud.toasts.some((q) => q.title.startsWith('해결')), 'a receipt');
  assert.ok(t.d().waits(d.id) > d.cooldownS - 60 || t.d().closed(d) === 'running'); const saved = JSON.parse([...t.storage.values()][0]) as SaveV1; assert.equal(saved.progress[solvedKey(d.id)], 1, 'the save knows it');
  // Then the street is as it was: nobody left, nothing in the way, legs free again.
  const c = outside(d, 90); if (t.s.entities.get(t.s.entities.playerId)!.vehicle !== null) { t.s.input.inject('handbrake', 1, 90); await t.step(90); await t.press('interact'); await t.step(20); } await t.at(c.x, c.z); await t.step(60 * 4); assert.equal(t.d().runs.length, 0); for (const k of Object.values(EntityKind)) for (const e of t.s.entities.all(k)) assert.ok(!e.tags.has('event'), e.archetype + ' was left behind'); assert.equal(t.d().closed(d) === 'cooldown' || t.d().waits(d.id) > 0, true, 'it does not come back at once'); assert.deepEqual(t.errors, []);
});
for (const d of events.slice(33, 40)) for (const reason of failsOf(d)) test(d.no + '. ' + d.id + ' is lost with the keys: ' + reason, async () => {
  const { t, r } = await start(d.id, { progress: { fame: 10 } }), me = new Person(t, r), on = (...kinds: string[]) => (): boolean => r.phase === 'engaged' && kinds.includes(r.step?.do ?? ''), idle = async (): Promise<void> => { for (let i = 0; i < 400 && r.phase !== 'over'; i++) await t.step(30); };
  switch (reason) {
    case 'time': await me.until(() => r.phase === 'engaged' && r.step?.limitS !== undefined); assert.notEqual(r.phase, 'over'); await t.step(2); assert.ok(t.s.hud.timer && t.s.hud.objective, 'task and clock are on screen'); await idle(); break;
    case 'left': await me.until(() => r.phase === 'engaged' && r.index > 0 || r.carrying !== null); await t.at(-140, -100); await t.step(4); break;
    case 'hurt': { const who = d.steps.flatMap((q) => (q.do === 'talk' ? [q.with] : []))[0]; for (let i = 0; i < 400 && r.phase !== 'over'; i++) { const w = r.where(who); if (me.gap(w) > 1.4) await me.toward(w, false); else { me.face(w); t.s.input.inject('moveForward', 1, 3); await t.press('shove'); await t.step(34); } } break; }
    case 'downed': await me.until(() => r.phase === 'engaged'); await t.step(30); t.s.events.emit('entity.damaged', { target: me.me.id, source: null, amount: 200, cause: 'fall' }); await t.step(4); break;
    case 'offbeat': await me.until(() => r.step?.do === 'rhythm' && r.stage.gauge !== null); await idle(); break;
    case 'broken': await me.until(on('carry')); for (let i = 0; i < 400 && r.phase !== 'over'; i++) { me.face({ x: me.me.position.x + (i % 40 < 20 ? 0.2 : -0.2), z: me.me.position.z + (i % 40 < 20 ? 5 : -5) }); t.s.input.inject('moveForward', 1, 8); t.s.input.inject('sprint', 1, 8); await t.step(8); } break;
    case 'lost': if (d.steps.some((q) => q.do === 'follow')) { await me.until(on('follow')); for (let i = 0; i < 2000 && r.phase !== 'over'; i++) { const w = r.stage.target!.at; if (me.gap(w) > 1.2) await me.toward(w, true); else { me.face({ x: me.me.position.x - 3, z: me.me.position.z + 5 }); t.s.input.inject('moveForward', 1, 30); t.s.input.inject('sprint', 1, 30); await t.step(30); } } }
      else { await me.until(on('escort')); for (let i = 0; i < 2000 && r.phase !== 'over'; i++) await me.toward(i % 160 < 80 ? { x: r.start.x + 14, z: r.start.z } : { x: r.start.x - 8, z: r.start.z - 6 }, true); } break;
    default: assert.fail('nobody tried to lose ' + d.id + ' by ' + reason);
  }
  assert.deepEqual(r.outcome, { ok: false, reason }, d.id + ' at step ' + r.index); await t.step(3); assert.ok(t.s.hud.toasts.some((q) => q.body === d.fail[reason][1]), 'says why'); assert.ok(!t.log.some((x) => x.k === 'money.changed' && x.e.delta > 0 && x.e.reason === 'event:' + d.id), 'pays nothing');
  assert.equal(inspect().progress[solvedKey(d.id)], undefined); assert.equal(r.carrying, null, 'empty hands'); assert.ok(t.d().waits(d.id) > 0, 'it rests'); assert.equal(t.s.hud.objective, null, 'the task is off the screen'); assert.deepEqual(t.errors, []);
});
test('nobody steps in: the event packs up behind the player and may come back soon', async () => {
  const { t, d } = await start('cs-drunk-quarrel'), c = outside(d, FORGET_M + 8), before = inspect().hud.money; await t.at(c.x, c.z); await t.step(30); assert.equal(t.d().runs.length, 0); assert.ok(t.d().waits(d.id) > AFTER_IGNORED_S - 3 && t.d().waits(d.id) <= AFTER_IGNORED_S); assert.equal(inspect().hud.money, before);
  const back = outside(d, 40); await t.at(back.x, back.z); await t.step(60 * (AFTER_IGNORED_S - 10)); assert.equal(t.d().runs.length, 0, 'still resting'); await t.step(60 * 14); assert.equal(t.run(d.id).phase, 'live'); assert.deepEqual(t.errors, []);
});
test('drunks can be stopped with shoves too: they shove back, and the neighbourhood is only half as pleased', async () => {
  const { t, r, d } = await start('cs-drunk-quarrel'), me = new Person(t, r), health = me.me.health; for (let i = 0; i < 400 && r.phase !== 'over'; i++) { const w = r.stage.target!.at; if (me.gap(w) > 1.5) await me.toward(w, false); else { me.face(w); t.s.input.inject('moveForward', 1, 3); await t.press('shove'); await t.step(34); } }
  assert.deepEqual(r.outcome?.ok, true, JSON.stringify(r.outcome)); assert.ok(r.rough); await t.step(3); assert.equal(inspect().progress.fame, Math.floor(d.reward.fame / 2)); assert.ok(t.log.some((x) => x.k === 'entity.damaged' && x.e.source === me.me.id && x.e.cause === 'melee')); assert.ok(t.log.some((x) => x.k === 'crime.reported' && x.e.kind === 'assault')); assert.ok(me.me.health < health || t.log.some((x) => x.k === 'entity.damaged' && x.e.target === me.me.id), 'somebody shoved back'); assert.deepEqual(t.errors, []);
});
test('whoever hurts the people that asked for help loses the event, the reward and some good name', async () => {
  const { t, r, d } = await start('ph-prescription', { progress: { fame: 10 } }), me = new Person(t, r), money = inspect().hud.money; for (let i = 0; i < 200 && r.phase !== 'over'; i++) { const w = r.where('pharm'); if (me.gap(w) > 1.4) await me.toward(w, false); else { me.face(w); t.s.input.inject('moveForward', 1, 3); await t.press('shove'); await t.step(34); } }
  assert.deepEqual(r.outcome, { ok: false, reason: 'hurt' }); await t.step(3); assert.equal(inspect().progress.fame, 8); assert.equal(inspect().hud.money, money); assert.equal(inspect().progress[solvedKey(d.id)], undefined); assert.deepEqual(t.errors, []);
});
test('too slow, too rough and too far away: every kind of loss ends the event with its own words and without pay', async () => {
  const ends = async (id: string, reason: string, f: (t: Town, r: EventRun, me: Person) => Promise<void>): Promise<Town> => { const { t, r, d } = await start(id), me = new Person(t, r); await f(t, r, me); assert.deepEqual(r.outcome, { ok: false, reason }, id); await t.step(2); assert.ok(t.s.hud.toasts.some((q) => q.body === d.fail[reason][1]), id + ' says why'); assert.ok(!t.log.some((x) => x.k === 'money.changed' && x.e.delta > 0 && x.e.reason === 'event:' + id), id + ' pays nothing'); assert.ok(t.d().waits(id) > 0); assert.equal(t.s.hud.objective, null, 'the task is off the screen'); assert.deepEqual(t.errors, []); return t; };
  const accept = async (r: EventRun, me: Person): Promise<void> => { for (let i = 0; i < 400 && r.phase === 'live'; i++) if (!(await me.use())) await me.toward(r.stage.target!.at, false); assert.equal(r.phase, 'engaged'); };
  const wait = async (t: Town, r: EventRun): Promise<void> => { for (let i = 0; i < 400 && r.phase !== 'over'; i++) await t.step(30); };
  await ends('ph-prescription', 'time', async (t, r, me) => { await accept(r, me); await t.step(60); assert.ok(t.s.hud.timer && t.s.hud.objective && t.s.hud.route, 'task, clock and way are on screen'); await wait(t, r); });
  const left = await ends('ph-prescription', 'left', async (t, r, me) => { await accept(r, me); await t.step(30); assert.ok(r.carrying); await t.at(-140, -100); await t.step(4); }); assert.ok(left.log.some((x) => x.k === 'crime.reported' && x.e.kind === 'theft'), 'running off with the medicine is theft');
  await ends('cs-busking', 'offbeat', async (t, r, me) => { await accept(r, me); await wait(t, r); }); await ends('cs-flyer-battle', 'rival', async (t, r, me) => { await accept(r, me); await wait(t, r); });
  await ends('wr-parcel-thief', 'escaped', wait); await ends('cp-hana-club-flyer', 'rival', async (t, r, me) => { await accept(r, me); await wait(t, r); }); await ends('cp-inchon-strings', 'offbeat', async (t, r, me) => { await accept(r, me); await wait(t, r); });
  await ends('cp-midterm-notes', 'time', async (t, r, me) => { await accept(r, me); await wait(t, r); }); await ends('cp-aegineung-cat', 'left', async (t, r, me) => { for (let i = 0; i < 600 && r.step?.do === 'tame'; i++) if (!(await me.use())) { if (me.gap(r.stage.target!.at) > 2.1) await me.toward(r.stage.target!.at, false); else await t.step(5); } assert.equal(r.step?.do, 'carry'); await t.at(-140, -100); await t.step(4); });
  await ends('cs-delivery-spill', 'broken', async (t, r, me) => { for (let i = 0; i < 600 && r.step?.do === 'gather'; i++) if (!(await me.use())) await me.toward(r.stage.target!.at, true); for (let i = 0; i < 200 && r.phase !== 'over'; i++) { me.face({ x: me.me.position.x + (i % 40 < 20 ? 0.2 : -0.2), z: me.me.position.z + (i % 40 < 20 ? 5 : -5) }); t.s.input.inject('moveForward', 1, 8); t.s.input.inject('sprint', 1, 8); await t.step(8); } });
  await ends('cs-photo-couple', 'blurred', async (t, r, me) => { await accept(r, me); for (let i = 0; i < 600 && r.phase !== 'over'; i++) { me.face({ x: 2 * me.me.position.x - r.where('girl').x, z: 2 * me.me.position.z - r.where('girl').z }); await t.step(2); await me.use(); } });
  await ends('gs-dawn-coffee', 'downed', async (t, r, me) => { await accept(r, me); await t.step(30); t.s.events.emit('entity.damaged', { target: me.me.id, source: null, amount: 200, cause: 'fall' }); await t.step(4); });
});
test('noise belongs to some events: a shout is a beat for the cheer squad and frightens the cat', async () => {
  for (const id of ['gd-cheer', 'cp-minju-night-cheer']) { const a = await start(id), me = new Person(a.t, a.r); for (let i = 0; i < 300 && a.r.phase === 'live'; i++) if (!(await me.use())) await me.toward(a.r.stage.target!.at, false); for (let i = 0; i < 600 && a.r.stage.gauge?.label !== '지금!'; i++) await a.t.step(1); await a.t.press('megaphone'); await a.t.step(2); assert.ok(a.t.log.some((x) => x.k === 'crowd.startled')); assert.match(a.r.stage.goal!, / 1\//, id); assert.deepEqual(a.t.errors, []); }
  const b = await start('cs-cat-beojji'), you = new Person(b.t, b.r); for (let i = 0; i < 300 && b.r.phase === 'live'; i++) await you.toward(b.r.stage.target!.at, false); await b.t.press('megaphone'); await b.t.step(3); assert.ok((b.r.stage.gauge?.value ?? 1) < 1, 'the cat minds'); assert.deepEqual(b.t.errors, []);
});
test('the task runs on the same screen as everything else', async () => {
  const { t, r } = await start('cs-drunk-quarrel'), me = new Person(t, r); for (let i = 0; i < 300 && r.phase === 'live'; i++) if (!(await me.use())) await me.toward(r.stage.target!.at, false); await t.step(2); const { hud } = t.s; assert.ok(hud.objective?.startsWith('취객')); assert.equal(hud.gauge?.label, '진정'); assert.ok(hud.timer!.remainingS < 75); assert.equal(hud.markers.filter((m) => m.kind === 'objective').length, 1); assert.deepEqual(t.errors, []);
});
test('a mission sends the street home, and nothing talks over the offer to try it again', async () => {
  const { t, r, d } = await start('og-crossing', { player: { credits: 130 } }), me = new Person(t, r); for (let i = 0; i < 300 && r.phase === 'live'; i++) if (!(await me.use())) await me.toward(r.stage.target!.at, false); assert.equal(r.phase, 'engaged'); const errand = all.activities.find((a) => a.id === 'delivery')!; await t.at(errand.at[0], errand.at[1]); assert.equal(r.phase, 'engaged', 'still within reach'); assert.equal(t.s.hud.prompt?.text, errand.offer); await t.press('interact'); await t.step(6);
  assert.equal(inspect().running, 'delivery'); assert.equal(t.d().runs.length, 0); for (const k of Object.values(EntityKind)) for (const e of t.s.entities.all(k)) assert.ok(!e.tags.has('event')); assert.ok(!t.s.hud.objective?.startsWith('아이들')); assert.equal(r.outcome, null, 'nobody failed'); assert.ok(t.d().waits(d.id) <= AFTER_BREAK_S);
  t.s.events.emit('entity.damaged', { target: me.me.id, source: null, amount: 200, cause: 'fall' }); await t.step(6); assert.equal(inspect().running, null); assert.equal(inspect().hud.result?.medal, 'fail'); await t.step(60 * 4); const c = outside(d, 20); await t.at(c.x, c.z); let shown = 0; for (; shown < 40 && inspect().hud.result !== null; shown++) { assert.equal(t.d().runs.length, 0); await t.step(30); } await t.step(60 * (AFTER_MISSION_S - 1)); assert.equal(t.d().runs.length, 0, 'a moment of peace'); await t.step(60 * AFTER_BREAK_S); assert.equal(t.run(d.id).phase, 'live', 'then it goes on'); assert.deepEqual(t.errors, []);
});
test('a second success pays money and fame but no credits, and starting over leaves an empty street', async () => {
  const d = byId('hp-wheelchair'), { t, r } = await start(d.id, { progress: { [solvedKey(d.id)]: 1, fame: 30 } }), credits = inspect().hud.credits; await new Person(t, r).play(); await t.step(3); assert.equal(inspect().hud.credits, credits); assert.equal(inspect().progress[solvedKey(d.id)], 2); assert.equal(inspect().progress.fame, 30 + d.reward.fame);
  await t.at(d.spots.elder.x + 4, d.spots.elder.z); restart(7); await t.step(3); for (const k of Object.values(EntityKind)) for (const e of t.s.entities.all(k)) assert.ok(!e.tags.has('event')); await t.step(60); assert.equal(t.d().runs.length, 0, 'the saved street remembers its rest'); assert.equal(inspect().progress.fame, 30 + d.reward.fame, 'the good name was saved'); t.modules.find((m) => m.name === 'dynamic_events')!.reset!(1); assert.equal(directorOf(t.s), null); await t.step(30); assert.equal(t.run(d.id).phase, 'live', 'a new game starts fresh'); assert.deepEqual(t.errors, []);
});
test('real traffic and the crowd keep running next to the events', async () => {
  for (const id of ['cs-cat-beojji', 'hp-wheelchair', 'og-crossing', 'cp-hana-club-flyer']) { const { t, r } = await start(id, { live: true }), before = t.s.sim.stateHash(); await t.step(240); assert.notEqual(t.s.sim.stateHash(), before, id + ': the simulation moves on'); assert.ok([...t.s.entities.all(EntityKind.Ped)].some((e) => e.authority === 'sim'), 'people walk about'); assert.notEqual(r.outcome?.ok, false); assert.deepEqual(t.errors, [], id); }
});

// ---- V4: #41 to #48

import { LOST_ITEMS } from '../../src/gameplay/campus_lost_and_found/catalog.ts';
import { TIGER_SITES } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { TAXI_STOPS } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { LANTERN_SPANS } from '../../src/places/anam_night_lanterns/sites.ts';
import { CROSSWALK_SITES } from '../../src/places/anam_smart_crosswalks/sites.ts';
import { MURAL_SITES } from '../../src/places/anam_street_murals/sites.ts';
import { PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { MONOLITH_SITES } from '../../src/places/ku_college_monoliths/sites.ts';

const V4_FIRST = 40, V4 = events.slice(V4_FIRST), v4 = (no: number): EventDef => V4.find((d) => d.no === no)!;
const metres = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const placeOf = (d: EventDef, who: string): EventSpot => d.spots[d.cast.find((c) => c.id === who)!.at];
/** Somebody of the cast on two legs: the first one listed is the one who asks for help. */
const asks = (d: EventDef): string => d.cast.find((c) => c.as !== 'cat')!.id;

test('V4: the first 40 events are what they were before #41 to #48 came', () => {
  assert.equal(createHash('sha256').update(JSON.stringify(raw().events.slice(0, V4_FIRST))).digest('hex'), '5201e81bec1ff8bdfd5480849e5965e1980f72b65080c42cdc62a59e4f5908dd');
  assert.equal(EVENT_COUNT, 48); assert.equal(events.length, 48);
});
test('V4: #41 to #48 are spread 2, 2, 2, 1 and 1 over the five parts of town and bring at least ten kinds of task', () => {
  assert.deepEqual(V4.map((d) => [d.no, d.id, d.zone, d.steps.map((q) => q.do).join(' ')]), [
    [41, 'cp-family-photo', 'campus', 'talk shot talk'], [42, 'cp-stone-guide', 'campus', 'talk escort talk'],
    [43, 'cs-mural-crowd', 'chamsari', 'clear shot talk'], [44, 'cs-lantern-flyers', 'chamsari', 'talk flyers talk'],
    [45, 'gd-taxi-bag', 'godae', 'talk chase carry'], [46, 'gd-rush-signal', 'godae', 'talk signal'],
    [47, 'gu-lost-kitten', 'beophu', 'tame follow carry'], [48, 'ph-ampoule-carry', 'hospital', 'talk carry talk'],
  ]);
  const count = (l: readonly EventDef[]): Record<string, number> => Object.fromEntries(Object.keys(ZONES).map((z) => [z, l.filter((d) => d.zone === z).length]));
  assert.deepEqual(count(V4), { chamsari: 2, godae: 2, beophu: 1, hospital: 1, campus: 2 });
  assert.deepEqual(count(events.slice(0, V4_FIRST)), { chamsari: 8, godae: 7, beophu: 7, hospital: 7, campus: 11 });
  assert.equal(new Set(V4.flatMap((d) => d.steps.map((q) => q.do))).size, 10);
  const care = v4(48).steps.find((q) => q.do === 'carry'); assert.ok(care?.do === 'carry' && care.care && care.care.run >= 0.05 && care.care.bump >= 0.2, 'the ampoules are fragile');
});
test('V4: hours, weather, rest, reach and pay are what was planned', () => {
  assert.deepEqual(V4.map((d) => [d.no, d.when.hours, d.when.weather.join(' '), d.cooldownS, d.leashM, d.reward.money, d.reward.credits, d.reward.fame]), [
    [41, [[660, 1050]], 'clear cloudy', 420, 90, 5000, 0, 7], [42, [[480, 1080]], 'clear cloudy', 420, 230, 5500, 0, 7],
    [43, [[600, 1110]], 'clear cloudy', 420, 90, 4500, 0, 6], [44, [[1110, 1440], [0, 60]], 'clear cloudy', 420, 90, 4500, 0, 6],
    [45, [[480, 1380]], 'clear cloudy rain', 540, 210, 7500, 0, 9], [46, [[1050, 1200]], 'clear cloudy rain', 420, 90, 5500, 1, 8],
    [47, [[1140, 1440], [0, 180]], 'clear cloudy', 480, 90, 5000, 1, 8], [48, [[540, 1260]], 'clear cloudy rain', 540, 130, 7000, 1, 9],
  ]);
  const open = (minutes: number, weather: Weather): number[] => V4.filter((d) => inSeason(d.when, { clockMinutes: minutes, weather })).map((d) => d.no);
  assert.deepEqual(open(720, 'clear'), [41, 42, 43, 45, 48]); assert.deepEqual(open(1110, 'cloudy'), [44, 45, 46, 48]); assert.deepEqual(open(1150, 'rain'), [45, 46, 48]);
  assert.deepEqual(open(1300, 'clear'), [44, 45, 47]); assert.deepEqual(open(30, 'clear'), [44, 47]); assert.deepEqual(open(300, 'clear'), []);
  // Hard enough to be lost, and never hopeless: a rival leaves about a minute, a thief is slower than the sprint of the player (7.2 m/s), three mistakes are allowed.
  for (const q of V4.flatMap((d) => d.steps)) {
    if (q.do === 'flyers') { assert.ok(q.need * q.rivalEveryS >= 45 && q.need * q.rivalEveryS <= 90, 'the rival takes ' + q.need * q.rivalEveryS + ' s'); assert.ok(q.who.length >= q.need + 2); }
    if (q.do === 'chase') assert.ok(q.pace >= 5 && q.pace <= 6); if (q.do === 'signal' || q.do === 'shot') assert.equal(q.misses, 3); if (q.do === 'signal') assert.ok(q.windowS >= 0.6 && q.windowS * 2 < q.everyS / 2); if (q.do === 'tame') assert.ok(q.seconds >= 3 && q.seconds <= 8); if (q.do === 'follow') assert.ok(q.pace < 3 && q.shyM >= 4);
  }
  // No new event pays more than the hardest old one, or less than the easiest.
  const old = events.slice(0, V4_FIRST).map((d) => d.reward.money); for (const d of V4) assert.ok(d.reward.money >= Math.min(...old) && d.reward.money <= Math.max(...old), d.id);
});
test('V4: every spot keeps 3.5 m from whatever answers E and from every older event, 5.5 m from what lies hidden, and 26 m between the starts', () => {
  type Mark = readonly [id: string, x: number, z: number];
  const mark = (group: string, l: readonly { id: string; x: number; z: number }[]): Mark[] => l.map((q) => [group + ' ' + q.id, q.x, q.z]);
  const pair = (group: string, l: readonly { id: string; at: readonly number[] }[]): Mark[] => l.map((q) => [group + ' ' + q.id, q.at[0], q.at[1]]);
  const groups: Record<string, Mark[]> = {
    cat_shelters: mark('cat shelter', CAT_SITES), busking: mark('busking', BUSKING_SITES), history: mark('history', HISTORY_SITES), running: COURSES.flatMap((c) => [c.start, ...c.checkpoints.map((q) => q.at)].map((p): Mark => ['run ' + c.id, p[0], p[1]])),
    delivery: pair('delivery', MARKED_PLACES), signature: mark('signature', SIGNATURE_SITES), props: mark('v4', V4_SITES), fair: mark('fair', BOOTH_SITES), bikes: mark('bikes', BIKE_STATIONS), patios: mark('patio', PATIO_SITES),
    subway: EXIT_SITES.map((q): Mark => ['exit ' + q.id, q.stairs.x, q.stairs.z]), fleet: mark('fleet', FLEET_SITES), traps: SPEED_TRAPS.map((q): Mark => ['trap ' + q.id, q.pole[0], q.pole[1]]), badges: pair('badge', TIGER_BADGES),
    boards: mark('board', BOARD_SITES), readers: BOARD_SITES.map((q): Mark => ['reader of ' + q.id, q.x + Math.sin(q.yaw) * 2, q.z + Math.cos(q.yaw) * 2]), clocks: mark('clock', CLOCK_SITES), views: mark('viewpoint', VIEW_SITES), stalls: mark('stall', STALL_SITES),
    shelters: mark('shelter', SHELTER_SITES), monuments: mark('monument', allCampusMonumentSites()), festival: [['cheer stage', CHEER_SPOT[0], CHEER_SPOT[1]]], quiz: pair('quiz', QUIZ_SPOTS), stops: pair('stop', STOPS), jobs: pair('job', JOB_SPOTS), press: pair('press', PRESS_SITES),
    interactions: pair('interaction', allInteractionPoints()), animals: pair('animal', allHabitatSpots()), sports: SPORT_SPOTS.map((q): Mark => [q.kind, q.at[0], q.at[1]]), dogs: DOG_SPECS.flatMap((q) => [q.home, ...q.patrol].map((p): Mark => [q.id, p[0], p[1]])),
    map: [all.map.kiosks, all.map.wardrobes, all.map.tigers, all.map.shops, all.map.goods, all.map.homes, all.map.eats, all.map.cats, all.map.rides].flat().map((q): Mark => [q.id, q.at[0], q.at[1]]), offers: [...all.activities, ...all.missions].map((q): Mark => [q.id, q.at[0], q.at[1]]),
    taxis: pair('taxi stop', TAXI_STOPS), signs: TAXI_STOPS.map((q): Mark => ['taxi sign ' + q.id, q.sign[0], q.sign[1]]), frames: mark('photo frame', PHOTO_FRAME_SITES), events: events.slice(0, V4_FIRST).flatMap((d) => spots(d).map(([n, q]): Mark => [d.id + '.' + n, q.x, q.z])),
  };
  const hidden = [...mark('lost', LOST_ITEMS), ...pair('hidden tiger', TIGER_SITES)], bad: string[] = [];
  for (const [name, l] of Object.entries({ ...groups, hidden })) { assert.ok(l.length > 0, name + ' has places'); assert.ok(l.every(([, x, z]) => Number.isFinite(x) && Number.isFinite(z)), name); }
  const near = Object.values(groups).flat(); assert.ok(near.length > 900, near.length + ' marks');
  for (const [i, d] of V4.entries()) for (const [n, q] of spots(d)) {
    for (const [id, x, z] of near) { const m = Math.hypot(x - q.x, z - q.z); if (m < 3.5) bad.push(d.id + '.' + n + ' is ' + m.toFixed(2) + ' m from ' + id); }
    for (const [id, x, z] of hidden) { const m = Math.hypot(x - q.x, z - q.z); if (m < 5.5) bad.push(d.id + '.' + n + ' is ' + m.toFixed(2) + ' m from ' + id); }
    for (const e of V4.slice(i + 1)) for (const [k, p] of spots(e)) if (metres(p, q) < 3.5) bad.push(d.id + '.' + n + ' is beside ' + e.id + '.' + k);
    for (const b of BUSKING_SITES) if (metres(b, q) < 15) bad.push(d.id + '.' + n + ' is in the music of ' + b.id);
    for (const s of MONOLITH_SITES) if (metres(s, q) < 1.6) bad.push(d.id + '.' + n + ' stands in the stone ' + s.id);
    if (q.on === 'walk' ? kerb(q.x, q.z).edge < 0.8 : d.no !== 46) bad.push(d.id + '.' + n + ' stands at the kerb');
  }
  const starts = events.map((d) => ({ d, q: d.spots[d.at] })); for (const a of starts.slice(V4_FIRST)) for (const b of starts) if (a !== b && metres(a.q, b.q) < APART_M) bad.push(a.d.id + ' starts beside ' + b.d.id);
  assert.deepEqual(bad, []);
});
test('V4: whoever paces, steps aside or walks ahead has open ground all the way', () => {
  const bad: string[] = []; let lines = 0;
  const line = (id: string, a: EventSpot, b: EventSpot): void => {
    lines++; const m = metres(a, b); assert.ok(m > 0.5, id + ' goes somewhere');
    for (let i = 0; i <= m; i += 0.4) { const x = a.x + (b.x - a.x) * i / m, z = a.z + (b.z - a.z) * i / m, g = world.ground(x, z); if (!g || g.placeId !== null || g.surface === 'water' || g.surface === 'stairs' || nextTo(x, z, 0.45) || kerb(x, z).edge < 0) { bad.push(id + ' cannot walk at ' + x.toFixed(1) + ', ' + z.toFixed(1)); break; } }
  };
  for (const d of V4) {
    for (const c of d.cast) if (c.pace) line(d.id + '.' + c.id, d.spots[c.at], d.spots[c.pace]);
    for (const q of d.steps) {
      if (q.do === 'clear') for (const [i, who] of q.who.entries()) line(d.id + '.' + who, placeOf(d, who), d.spots[q.aside[i]]);
      // Below 8 m the runner goes straight from one spot to the next, without asking the map for a way.
      if (q.do === 'follow') { let from = placeOf(d, q.who); for (const n of q.path) { assert.ok(metres(from, d.spots[n]) < 8, d.id + '.' + n); line(d.id + '.' + n, from, d.spots[n]); from = d.spots[n]; } }
      if (q.do === 'chase') { let from = placeOf(d, q.who), way = 0; for (const n of q.path) { const p = world.route({ x: from.x, y: 0, z: from.z }, { x: d.spots[n].x, y: 0, z: d.spots[n].z }, 'walk'); assert.ok(p, d.id + '.' + n); way += p.slice(1).reduce((k, e, i) => k + metres(e, p[i]), 0); from = d.spots[n]; } assert.ok(way > 140 && way < 200, d.id + ' runs ' + way.toFixed(0) + ' m'); }
    }
  }
  assert.deepEqual(bad, []); assert.equal(lines, 17);
});
test('V4: the events stand where their stories say', () => {
  const at = (l: readonly { id: string; x: number; z: number }[], id: string): { x: number; z: number } => { const q = l.find((k) => k.id === id); assert.ok(q, id); return q; };
  // 41: whoever takes the picture sees the main hall behind the family.
  const photo = v4(41), hall = PHOTO_FRAME_SITES.find((q) => q.id === 'main_hall')!.view, mom = photo.spots.mom, front = photo.spots.front, a = Math.atan2(mom.x - front.x, mom.z - front.z), b = Math.atan2(hall.x - front.x, hall.z - front.z);
  assert.ok(Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.35, 'the main hall is in the picture'); assert.ok(metres(mom, hall) < 65);
  // 42: from inside the main gate to the stone of the business school.
  assert.ok(metres(v4(42).spots.fresh, { x: 0, z: 0 }) < 40); assert.ok(metres(v4(42).spots.stone, at(MONOLITH_SITES, 'business_school')) < 6);
  // 43: the two pose in front of the tiger mural, and the crowd steps out of the picture.
  const mural = MURAL_SITES.find((q) => q.id === 'chamsari_west')!, crowd = v4(43), ahead = (p: { x: number; z: number }): number => (p.x - mural.x) * Math.sin(mural.yaw) + (p.z - mural.z) * Math.cos(mural.yaw), side = (p: { x: number; z: number }): number => (p.x - mural.x) * Math.cos(mural.yaw) - (p.z - mural.z) * Math.sin(mural.yaw);
  assert.equal(mural.design, 0); for (const n of ['host', 'duo']) { assert.ok(ahead(crowd.spots[n]) > 1.5 && ahead(crowd.spots[n]) < 4, n); assert.ok(Math.abs(side(crowd.spots[n])) < mural.width / 2, n); } assert.ok(ahead(crowd.spots.front) > ahead(crowd.spots.host) + 3);
  for (const n of ['v1', 'v2', 'v3']) assert.ok(Math.abs(side(crowd.spots[n])) < 3.2, n); for (const n of ['a1', 'a2', 'a3']) assert.ok(Math.abs(side(crowd.spots[n])) > 5, n);
  // 44: near the first string of lanterns, once they glow.
  const span = LANTERN_SPANS.find((q) => q.id === 'chamsari_1')!; assert.ok(metres(v4(44).spots.boss, { x: (span.a[0] + span.b[0]) / 2, z: (span.a[1] + span.b[1]) / 2 }) < 15);
  // 45: at the taxi stand of the main gate. 46: both groups wait at their own end of the crossing, the cars on either side of it.
  const stand = TAXI_STOPS.find((q) => q.id === 'main_gate')!; assert.ok(Math.hypot(v4(45).spots.owner.x - stand.at[0], v4(45).spots.owner.z - stand.at[1]) < 12);
  const zebra = CROSSWALK_SITES.find((q) => q.id === 'jegi_junction')!, rush = v4(46), [east, west] = zebra.strips.map(([x, z]) => ({ x, z })), q = rush.steps.find((k) => k.do === 'signal'); assert.ok(q?.do === 'signal'); assert.ok(metres(rush.spots.post, west) < 4);
  for (const [i, who] of q.groups.flat().entries()) { const from = placeOf(rush, who), to: EventSpot = rush.spots[q.exits[i]], left: boolean = metres(from, west) < metres(from, east); assert.ok(metres(from, left ? west : east) < 7.5, who); assert.ok(metres(to, left ? east : west) < 7.5, who + ' gets across'); }
  const middle = { x: zebra.at[0], z: zebra.at[1] }; for (const who of q.cars) { const c = placeOf(rush, who), f = rush.spots[rush.cast.find((k) => k.id === who)!.face!]; assert.equal(c.on, 'lane'); assert.ok(metres(c, middle) > 7 && metres(c, middle) < 16, who + ' stops before the crossing'); assert.ok(metres(f, middle) < metres(c, middle), who + ' faces it'); }
  // 47: in the alley off Gaeunsa-gil. 48: from the pharmacies across Goryeodae-ro to the hospital.
  const gaeunsa = (file as unknown as { roads: { name: string | null; pts: [number, number][] }[] }).roads.filter((r) => r.name === '개운사길'), alley = v4(47).spots.w3; assert.ok(gaeunsa.some((r) => r.pts.slice(1).some((p, i) => segment(alley.x, alley.z, r.pts[i], p) < 8)));
  const amp = v4(48), goryeodae = 220; assert.ok(amp.spots.pharm.z > goryeodae + 10 && amp.spots.dock.z < goryeodae - 10); assert.ok(metres(amp.spots.pharm, amp.spots.dock) > 60);
});
test('V4: every line is Korean, spoken by somebody of the cast, and said only once in the whole town', () => {
  const words = (d: EventDef): { who: string | null; text: string }[] => {
    const lines = [...d.success, ...Object.values(d.fail), ...d.steps.flatMap((q) => [...(q.say ?? []), ...(q.done ?? []), ...('lines' in q ? q.lines : [])])];
    return [...lines.map(([who, text]) => ({ who, text })), ...d.barks.map(([id, text]) => ({ who: d.cast.find((c) => c.id === id)!.name, text })), ...[d.title, d.notice].map((text) => ({ who: null, text }))];
  };
  const common = '쓰러지는 바람에 일이 흐지부지됐습니다.', seen = new Map<string, string>(); for (const d of events.slice(0, V4_FIRST)) for (const l of words(d)) seen.set(l.text, d.id);
  for (const d of V4) {
    const names = new Set(d.cast.map((c) => c.name)); assert.equal(names.size, d.cast.length, d.id + ' has two people of one name'); assert.deepEqual(Object.keys(d.fail).sort(), failsOf(d).sort(), d.id + ' has a line for every loss and no other'); assert.ok(d.barks.length >= 3, d.id);
    for (const { who, text } of words(d)) { assert.ok(who === null || names.has(who), d.id + ': ' + who); assert.match(text, /[가-힣]{2}/, text); assert.doesNotMatch(text, /[A-Za-z]{3,}|\s{2}|^\s|\s$|undefined|TODO/, text); assert.ok(text.length <= 90, text); if (text === common) continue; assert.equal(seen.get(text), undefined, d.id + ' repeats: ' + text); seen.set(text, d.id); }
    for (const q of d.steps) for (const text of [q.goal, q.hint, 'ask' in q ? q.ask : undefined]) if (text !== undefined) { assert.match(text, /[가-힣]{2}/); assert.ok(text.length <= 60, text); }
    for (const q of d.steps.slice(1)) assert.ok(q.limitS !== undefined || q.do === 'flyers', d.id + ' has a clock on ' + q.do);
  }
});
for (const d of V4) test('V4: ' + d.no + '. ' + d.id + ' runs through every step in order, each with its task on screen', async () => {
  const { t, r } = await start(d.id), me = new Person(t, r), seen: string[] = []; assert.notEqual(r.phase, 'over');
  for (const [i, q] of d.steps.entries()) {
    assert.equal(r.index, i, d.id + ' waits at ' + q.do + ' ' + JSON.stringify(r.outcome)); await t.step(1); assert.ok(r.stage.goal?.startsWith(q.goal), r.stage.goal + ' / ' + q.goal); assert.ok(r.stage.target, q.do + ' leads somewhere');
    // The first task is an offer: it comes on screen once somebody steps in, which for a talk is also the end of it.
    if (i === 0 && q.do !== 'talk') await me.until(() => r.phase === 'engaged'); if (r.phase === 'engaged') { await t.step(1); assert.ok(t.s.hud.objective?.startsWith(q.goal), t.s.hud.objective + ' / ' + q.goal); assert.equal(t.s.hud.timer !== null, q.limitS !== undefined, q.do + ' and its clock'); }
    seen.push(q.do); await me.until(() => r.index > i);
  }
  assert.deepEqual(seen, d.steps.map((q) => q.do)); assert.equal(r.outcome?.ok, true, JSON.stringify(r.outcome)); assert.equal(r.rough, false); await t.step(3); assert.equal(inspect().progress.fame, d.reward.fame, 'clean help earns the whole fame'); assert.deepEqual(t.errors, []);
});
for (const d of V4) for (const reason of failsOf(d)) test('V4: ' + d.no + '. ' + d.id + ' is lost with the keys: ' + reason, async () => {
  const { t, r } = await start(d.id, { progress: { fame: 10 } }), me = new Person(t, r), engaged = (kind?: string) => (): boolean => r.phase === 'engaged' && (kind === undefined || r.step?.do === kind), idle = async (): Promise<void> => { for (let i = 0; i < 400 && r.phase !== 'over'; i++) await t.step(30); };
  switch (reason) {
    // The runner's thief is gone before the clock is: there the way back is what takes too long.
    case 'time': await me.until(() => r.phase === 'engaged' && r.step?.limitS !== undefined && !['chase', 'flyers'].includes(r.step.do)); assert.notEqual(r.phase, 'over'); await t.step(2); assert.ok(t.s.hud.timer && t.s.hud.objective, 'task and clock are on screen'); await idle(); break;
    case 'left': await me.until(() => r.phase === 'engaged' && r.index > 0); await t.at(-411.5, 444.2); assert.ok(metres(me.me.position, r.start) > d.leashM, 'far away'); await t.step(4); break;
    case 'hurt': { const who = asks(d); for (let i = 0; i < 400 && r.phase !== 'over'; i++) { const w = r.where(who); if (me.gap(w) > 1.4) await me.toward(w, false); else { me.face(w); t.s.input.inject('moveForward', 1, 3); await t.press('shove'); await t.step(34); } } break; }
    case 'downed': await me.until(engaged()); await t.step(30); t.s.events.emit('entity.damaged', { target: me.me.id, source: null, amount: 200, cause: 'fall' }); await t.step(4); break;
    case 'lost': await me.until(engaged(d.steps.find((q) => q.do === 'escort' || q.do === 'follow')!.do));
      if (r.step?.do === 'escort') { const goal: EventSpot = d.spots.stone; for (let i = 0; i < 2000 && r.phase !== 'over'; i++) await me.toward(goal, true); }
      else for (let i = 0; i < 2000 && r.phase !== 'over'; i++) { const w = r.stage.target!.at; if (me.gap(w) > 1.2) await me.toward(w, true); else { me.face({ x: me.me.position.x - 3, z: me.me.position.z + 5 }); t.s.input.inject('moveForward', 1, 30); t.s.input.inject('sprint', 1, 30); await t.step(30); } } break;
    case 'blurred': await me.until(engaged('shot')); for (let i = 0; i < 600 && r.phase !== 'over'; i++) { const w = r.stage.target!.at; me.face({ x: 2 * me.me.position.x - w.x, z: 2 * me.me.position.z - w.z }); await t.step(2); if (!(await me.use()) && me.gap(w) > 7) await me.toward(w, false); } break;
    case 'rival': await me.until(engaged('flyers')); await idle(); break;
    case 'escaped': await me.until(engaged('chase')); await idle(); break;
    case 'jam': await me.until(() => engaged('signal')() && r.stage.gauge !== null); for (let i = 0; i < 2000 && r.phase !== 'over'; i++) { if (r.stage.gauge?.label !== '차가 멈췄다!') await me.use(); await t.step(5); } break;
    case 'broken': await me.until(engaged('carry')); for (let i = 0; i < 400 && r.phase !== 'over'; i++) { me.face({ x: me.me.position.x + (i % 40 < 20 ? 0.2 : -0.2), z: me.me.position.z + (i % 40 < 20 ? 5 : -5) }); t.s.input.inject('moveForward', 1, 8); t.s.input.inject('sprint', 1, 8); await t.step(8); } break;
    default: assert.fail('nobody tried to lose ' + d.id + ' by ' + reason);
  }
  assert.deepEqual(r.outcome, { ok: false, reason }, d.id + ' at step ' + r.index); await t.step(3); assert.ok(t.s.hud.toasts.some((q) => q.body === d.fail[reason][1]), 'says why'); assert.ok(!t.log.some((x) => x.k === 'money.changed' && x.e.delta > 0 && x.e.reason === 'event:' + d.id), 'pays nothing');
  assert.equal(inspect().progress[solvedKey(d.id)], undefined); assert.equal(inspect().progress.fame, reason === 'hurt' ? 8 : 10); assert.equal(r.carrying, null, 'empty hands'); assert.ok(t.d().waits(d.id) > 0, 'it rests'); assert.equal(t.s.hud.objective, null, 'the task is off the screen'); assert.deepEqual(t.errors, []);
});
test('V4: the kitten rides in the arms of the player while its mother walks ahead, and ends up beside her', async () => {
  const { t, r, d } = await start('gu-lost-kitten'), me = new Person(t, r), kitten = r.critters.get('kitten')!, mother = r.critters.get('mother')!;
  await me.until(() => r.step?.do === 'follow'); assert.ok(kitten.carried); assert.equal(kitten.prop.held, me.me.id); assert.equal(mother.prop.held, mother.id, 'the mother walks by herself');
  await me.until(() => r.step?.do === 'carry'); assert.ok(kitten.carried, 'still in the arms'); assert.ok(metres(mother.at, d.spots.den) < 1.5, 'the mother is home'); await me.play(); assert.equal(r.outcome?.ok, true); assert.ok(metres(kitten.at, d.spots.nest) < 0.1); assert.ok(metres(kitten.at, mother.at) < 3); assert.deepEqual(t.errors, []);
});
test('V4: a megaphone clears the crowd before the mural at once', async () => {
  const { t, r, d } = await start('cs-mural-crowd'), me = new Person(t, r); await me.until(() => me.gap(d.spots.v2) < 3.2); assert.equal(r.step?.do, 'clear'); await t.press('megaphone'); await t.step(60 * 6); assert.equal(r.step?.do, 'shot'); for (const [i, who] of ['v1', 'v2', 'v3'].entries()) assert.ok(metres(r.where(who), d.spots[['a1', 'a2', 'a3'][i]]) < 1.5, who + ' stepped aside'); assert.deepEqual(t.errors, []);
});
test('V4: real traffic and the crowd keep running next to the new events', async () => {
  for (const id of ['cs-lantern-flyers', 'gd-taxi-bag', 'gd-rush-signal', 'ph-ampoule-carry']) { const { t, r } = await start(id, { live: true }), before = t.s.sim.stateHash(); await t.step(240); assert.notEqual(t.s.sim.stateHash(), before, id); assert.ok([...t.s.entities.all(EntityKind.Ped)].some((e) => e.authority === 'sim'), 'people walk about'); assert.notEqual(r.outcome?.ok, false); assert.deepEqual(t.errors, [], id); }
});

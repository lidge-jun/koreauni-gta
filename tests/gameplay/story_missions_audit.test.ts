/**
 * Audit of every outdoor coordinate in the main story (public/content/story) against the real map:
 *   - all 55 missions of story/index.json, with nested places too: patrols, collectables, crowds, walks inside walks
 *   - buildings, terrain openings, water and the edge of the map, from public/data/world.json
 *   - with public/assets present: a player stands at every place among the collision meshes of the campus and can walk away from it
 *   - story.s5-menu is played to its end in all three styles
 * Files that are not part of the public code mirror (public/data, public/assets) make the tests that need them skip with the reason.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { SaveV1 } from '../../src/contracts/save.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { FloorSpec, Surface, WorldQuery } from '../../src/contracts/world.ts';
import type { Mission } from '../../src/gameplay/script/format.ts';
import { readCollision, toGame } from '../../src/places/campus/landmark.ts';
import type { LandmarkSite } from '../../src/places/campus/landmark.ts';
import { site as businessMain } from '../../src/places/biz_inchon/generated/business_main.ts';
import { site as hyundaiMotor } from '../../src/places/biz_inchon/generated/hyundai_motor.ts';
import { site as inchonHall } from '../../src/places/biz_inchon/generated/inchon_hall.ts';
import { site as centralPlaza } from '../../src/places/campus/generated/central_plaza.ts';
import { site as mainGate } from '../../src/places/campus/generated/main_gate.ts';
import { site as mainHall } from '../../src/places/campus/generated/main_hall.ts';
import { site as humanitiesHall } from '../../src/places/humanities_hall/generated/humanities_hall.ts';
import { site as centralLibrary } from '../../src/places/posco_lib/generated/central_library.ts';
import { site as lgPosco } from '../../src/places/posco_lib/generated/lg_posco.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';

const ROOT = new URL('../../', import.meta.url);
const STORY = new URL('public/content/story/', ROOT);
const at = (path: string): URL => new URL(path, ROOT);

/** A body is 0.3 m wide to each side. Closer to a wall than this, people stand in the stone. */
const WALL = 0.6;
/** The parapet of a station exit stands outside its opening in the terrain. */
const OPENING = 1;
/** Metres from the edge of the map. */
const EDGE = 10;
const WATER = /^(water|fountain|pool|swimming_pool)$/;

type Pair = readonly [number, number];
type Ring = readonly Pair[];
interface Spot { readonly file: string; readonly path: string; readonly x: number; readonly z: number }

const readJson = (url: URL): unknown => JSON.parse(readFileSync(url, 'utf8'));
const index = readJson(new URL('index.json', STORY)) as string[];
const missions = index.map((file) => ({ file, data: readJson(new URL(file + '.json', STORY)) as Mission }));

/** Pairs of numbers that are not places: the pause between two events, and hours of the day. */
const NOT_A_PLACE = new Set(['every', 'clock']);
/** Every [x, z] of a mission, however deep it lies. */
function spotsOf(file: string, value: unknown, path = '', key = ''): Spot[] {
  if (Array.isArray(value)) {
    if (value.length === 2 && value.every((n) => typeof n === 'number')) return NOT_A_PLACE.has(key) ? [] : [{ file, path, x: value[0] as number, z: value[1] as number }];
    return value.flatMap((v, i) => spotsOf(file, v, `${path}[${i}]`, key));
  }
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]) => spotsOf(file, v, path ? `${path}.${k}` : k, k));
}
const spots = missions.flatMap(({ file, data }) => spotsOf(file, data));

function inRing(x: number, z: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!, [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
/** Metres to the outline, negative inside. */
function gapTo(x: number, z: number, ring: Ring): number {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j]!, [bx, bz] = ring[i]!, dx = bx - ax, dz = bz - az, q = dx * dx + dz * dz;
    const t = q > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / q)) : 0;
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return inRing(x, z, ring) ? -best : best;
}

const hasWorld = existsSync(at('public/data/world.json')), hasNav = existsSync(at('public/data/nav.bin'));
const noWorld = hasWorld ? false : 'public/data/world.json is not part of the code mirror';
const floorsOf = (site: LandmarkSite): FloorSpec[] => site.floors.map((f) => ({
  id: `${site.id}.${f.id}`, y: f.y + site.origin[1]!, surface: f.surface as Surface, ceilingY: f.ceilingY + site.origin[1]!, ring: f.ring.map((p) => toGame(site, p[0]!, p[1]!)),
}));
let cached: WorldQuery | null = null;
/** The map with the floor of 중앙광장, which lies in an opening of the terrain and is where many missions take place. */
function realWorld(): WorldQuery {
  if (cached) return cached;
  const nav = hasNav ? readFileSync(at('public/data/nav.bin')) : null;
  const world = createWorld(readJson(at('public/data/world.json')) as WorldFile, nav ? (nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength) as ArrayBuffer) : new ArrayBuffer(0));
  for (const f of floorsOf(centralPlaza)) world.registerFloor(centralPlaza.id, f);
  return (cached = world);
}
/** Everything that is wrong with one place, in words. */
function problemsAt(world: WorldQuery, x: number, z: number): string[] {
  const out: string[] = [], { bounds } = world;
  if (x < bounds.minX + EDGE || x > bounds.maxX - EDGE || z < bounds.minZ + EDGE || z > bounds.maxZ - EDGE) return ['outside the map'];
  for (const b of world.buildings) {
    const gap = gapTo(x, z, b.ring);
    if (gap < WALL && !b.holes.some((h) => gapTo(x, z, h) < -WALL)) out.push(gap < 0 ? `inside ${b.name ?? b.id}` : `${gap.toFixed(2)} m from the wall of ${b.name ?? b.id}`);
  }
  const ground = world.ground(x, z);
  for (const h of world.holes) {
    const gap = gapTo(x, z, h.ring); if (gap >= OPENING) continue;
    // 중앙광장 can be walked on, down to its last step. The other openings are stairwells and courts with walls.
    if (h.id !== centralPlaza.id) out.push(gap < 0 ? `in the opening ${h.id}` : `${gap.toFixed(2)} m from the opening ${h.id}`);
    else if (gap < 0 && ground?.placeId !== centralPlaza.id) out.push(`in the opening ${h.id}, where it has no floor`);
  }
  if (!ground || !Number.isFinite(ground.y)) out.push('no ground'); else if (ground.surface === 'water') out.push('in the water');
  for (const a of world.areas) if (WATER.test(a.kind) && inRing(x, z, a.ring)) out.push(`in ${a.name ?? a.kind}`);
  return out;
}

test('the audit reads all 55 missions and every nested place in them', () => {
  const files = readdirSync(STORY).filter((f) => f.endsWith('.json') && f !== 'index.json').map((f) => f.slice(0, -5)).sort();
  assert.deepEqual([...index].sort(), files, 'index.json and the folder differ');
  assert.equal(missions.length, 55);
  for (const { file, data } of missions) { assert.equal(data.id, `story.${file}`); assert.ok(spots.some((s) => s.file === file), `${file} has no place at all`); }
  // Kinds of places that a search for "key":[x,z] does not see.
  for (const [file, path] of [['s8-eve', 'cast.n2.patrol[0]'], ['s4-train', 'steps[1].rules[1].items[1]'], ['s1-lunch', 'places.pb']]) assert.ok(spots.some((s) => s.file === file && s.path === path), `${file} ${path} was not read`);
  assert.deepEqual(spots.filter((s) => /\.(every|clock)$/.test(s.path)), []);
  assert.ok(spots.length > 500, `only ${spots.length} places`);
});

test('no place of the story lies in a building, against a wall, in an opening, in water or off the map', { skip: noWorld }, () => {
  const world = realWorld();
  assert.deepEqual(spots.flatMap((s) => problemsAt(world, s.x, s.z).map((p) => `${s.file} ${s.path} [${s.x}, ${s.z}]: ${p}`)), []);
});

test('every place of the story can be reached on foot', { skip: noWorld || (hasNav ? false : 'public/data/nav.bin is not part of the code mirror') }, () => {
  const world = realWorld(), seen = new Set<string>(), bad: string[] = [];
  for (const s of spots) {
    const key = `${s.x},${s.z}`; if (seen.has(key)) continue; seen.add(key);
    if (!world.route({ x: 0, y: 0, z: 0 }, { x: s.x, y: 0, z: s.z }, 'walk')) bad.push(`${s.file} ${s.path} [${key}]`);
  }
  assert.deepEqual(bad, []);
});

test('the audit still recognises the places that were wrong before', { skip: noWorld }, () => {
  const world = realWorld(), cases: readonly (readonly [string, number, number, RegExp])[] = [
    ['s5-menu, the mover', -396, 207, /anam_exit2/],
    ['s1-lunch and s5-names', -396, 204, /in the opening anam_exit2/],
    ['s8-eve, a patrol', -268, 80, /inside 인문사회관/],
    ['s8-eve, the other patrol', -298, 106, /wall of 고려대학교 정경관/],
    ['s1-shout', -236, 45, /wall of 인문사회관/],
    ['s7-intern and s7-suit', -24, -268, /wall of 중앙도서관/],
    ['s4-train', -421, 382, /from the wall/],
    ['s1-map', -531, 234, /from the wall/],
  ];
  for (const [who, x, z, want] of cases) assert.match(problemsAt(world, x, z).join('; '), want, who);
  assert.deepEqual(problemsAt(world, -60, -45), [], '중앙광장 has a floor');
});

const SOLID: readonly { site: LandmarkSite; dir: string }[] = [
  { site: mainGate, dir: 'campus/main_gate' }, { site: mainHall, dir: 'campus/main_hall' },
  { site: humanitiesHall as unknown as LandmarkSite, dir: 'landmarks/humanities_hall' },
  { site: centralLibrary as unknown as LandmarkSite, dir: 'landmarks/posco_lib/central_library' }, { site: lgPosco as unknown as LandmarkSite, dir: 'landmarks/posco_lib/lg_posco' },
  { site: businessMain as unknown as LandmarkSite, dir: 'landmarks/biz_inchon/business_main' }, { site: hyundaiMotor as unknown as LandmarkSite, dir: 'landmarks/biz_inchon/hyundai_motor' }, { site: inchonHall as unknown as LandmarkSite, dir: 'landmarks/biz_inchon/inchon_hall' },
];
const collisionOf = (dir: string): URL => at(`public/assets/${dir}/collision.bin`);
/** Files that the game without a screen reads, see rink.ts. */
const HARNESS = ['public/assets/medice/rink.site.json', ...['campus/central_plaza', 'landmarks/anam_interiors/anam_station', 'landmarks/hana_sci/hana_square', 'landmarks/piville', 'landmarks/science_plaza'].map((d) => `public/assets/${d}/collision.bin`)];
const noGame = noWorld || (!hasNav || HARNESS.some((f) => !existsSync(at(f))) ? 'public/assets is not part of the code mirror' : false);

test('a player can stand at every place of the story and walk away from it', { skip: noGame || (SOLID.some((q) => !existsSync(collisionOf(q.dir))) ? 'public/assets has no collision meshes of the campus' : false) }, async () => {
  const { harness } = await import('./harness.ts');
  const h = await harness({
    before(s: Services) {
      for (const { site, dir } of SOLID) {
        const b = readFileSync(collisionOf(dir)), mesh = readCollision(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
        s.physics.addStatic(`audit.${site.id}`, { shape: 'trimesh', ...mesh }, { x: site.origin[0]!, y: site.origin[1]!, z: site.origin[2]! }, site.yaw, 'stone');
      }
    },
  });
  const me = (): { x: number; z: number } => { const { x, z } = h.s.entities.get(h.s.entities.playerId)!.position; return { x, z }; };
  /** Of eight directions, how many lead more than 1.2 m away in three quarters of a second. */
  const ways = async (x: number, z: number): Promise<number> => {
    let open = 0;
    for (let d = 0; d < 8; d++) {
      await h.api.teleport({ x, z }); await h.api.step(4); const from = me();
      h.api.look((d * Math.PI) / 4, 0); h.s.input.inject('moveForward', 1, 45); await h.api.step(45);
      const to = me(); if (Math.hypot(to.x - from.x, to.z - from.z) > 1.2) open++;
    }
    return open;
  };
  assert.ok(await ways(-234, 45) < 3, 'the old start of s1-night, between the walls beside 인문사회관, counts as closed in');
  assert.ok(await ways(-72, -34) < 3, 'the old place of the freshman in s2-flood, inside the masonry of 중앙광장, counts as closed in');
  const seen = new Set<string>(), bad: string[] = [];
  for (const s of spots) {
    const key = `${s.x},${s.z}`; if (seen.has(key)) continue; seen.add(key);
    // One wall takes three of the eight directions.
    const open = await ways(s.x, s.z); if (open < 5) bad.push(`${s.file} ${s.path} [${key}]: ${open} of 8 ways are open`);
  }
  assert.deepEqual(bad, []); assert.deepEqual(h.errors, []);
});

test('story.s5-menu: the mover stands on the pavement clear of exit 2 of 안암역', { skip: noWorld }, () => {
  const { data } = missions.find((m) => m.file === 's5-menu')!, [x, z] = (data.cast as Record<string, { at: Pair }>).c!.at, world = realWorld();
  assert.deepEqual(problemsAt(world, x, z), []);
  assert.equal(world.ground(x, z)?.surface, 'sidewalk');
});
for (const n of [0, 1, 2]) test(`story.s5-menu can be played to the end, style ${n + 1} of 3`, { skip: noGame }, async (t) => {
  const [{ content, freeSave, onMissions, player }, { play, STYLES }] = await Promise.all([import('./support.ts'), import('../content/play.ts')]);
  const all = content().missions, own = all.find((d) => d.id === 'story.s5-menu')!, m = own.params.mission as Mission;
  const before = [...all.filter((d) => (d.params.mission as Mission).auto && d.id !== own.id).map((d) => d.id), 'story.s5-dark'];
  const done = { opening: { state: 'done', step: 10, best: 1 }, ...Object.fromEntries(before.map((id) => [id, { state: 'done', step: 0, best: 1 }])) };
  const p = onMissions(await player({ save: freeSave({ clockMinutes: 780, missions: done, player: { position: { x: own.at[0], y: 0, z: own.at[1] }, credits: 20, money: 20000 } }) as SaveV1 }));
  await p.h.api.step(5); await p.h.api.teleport({ x: own.at[0], z: own.at[1] });
  const r = await play(p as never, own.id, STYLES[n]!, { prompt: m.prompt! }), { result, objective } = r.look.hud;
  t.diagnostic(`${r.seconds.toFixed(0)} s, retries ${r.retries}, ${result?.medal}`);
  assert.deepEqual(p.h.errors, []); assert.ok(result, `stuck at '${objective}' ${JSON.stringify(p.h.api.state().player.position)}`); assert.notEqual(result.medal, 'fail', result.line);
});

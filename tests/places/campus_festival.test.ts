/**
 * GameModule campus_festival against the real map: heights, buildings, roadways, trees, every other E spot, and the cheer in the
 * running Game with its prompt, confetti, sound, money and saved progress.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, test } from 'node:test';
import { Color, InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import { allHabitatSpots } from '../../src/actors/campus_animals/catalog.ts';
import { BEOJJI_HOME } from '../../src/actors/street_life/types.ts';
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
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { campusLamps } from '../../src/city/props/lanterns.ts';
import { treesOf } from '../../src/city/props/plants.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import { chunkOf } from '../../src/contracts/world.ts';
import type { Surface } from '../../src/contracts/world.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import type { Content } from '../../src/gameplay/content.ts';
import { Game } from '../../src/gameplay/game.ts';
import { contentSpecs, createGameplay } from '../../src/gameplay/module.ts';
import { BOARDS } from '../../src/gameplay/sandbox/rooms_plan.ts';
import { allInteractionPoints } from '../../src/gameplay/world_interactions/catalog.ts';
import { createWorldInteractions } from '../../src/gameplay/world_interactions/module.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { createModule as physicsModule } from '../../src/physics/module.ts';
import { site as centralPlaza } from '../../src/places/campus/generated/central_plaza.ts';
import { toGame } from '../../src/places/campus/landmark.ts';
import {
  BANNER,
  BANNER_TEXTS,
  CHEER_AGAIN_S,
  CHEER_DAY_KEY,
  CHEER_KEY,
  CHEER_LINE,
  CHEER_PROMPT,
  CHEER_REWARD_WON,
  CHEER_SOUND_S,
  CHEER_SPOT,
  CHEER_STAGE,
  CONFETTI_COUNT,
  CONFETTI_S,
  CRIMSON,
  CULL_DISTANCE_M,
  CheerSynth,
  FestivalSystem,
  GARLAND_SPANS,
  GOLD,
  IVORY,
  MAX_DRAW_CALLS,
  MIN_OVERHEAD_CLEARANCE_M,
  MIN_SPOT_CLEARANCE_M,
  buildFestivalLayout,
  createCampusFestival,
  createModule,
  groundY,
  stageToWorld,
} from '../../src/places/campus_festival/index.ts';
import type { SynthAudioContext } from '../../src/places/campus_festival/index.ts';
import { RECTS, SHEET_PX, bannerLines, bannerRect, rectUv } from '../../src/places/campus_festival/textures.ts';
import { allCampusMonumentSites } from '../../src/places/campus_monuments/sites.ts';
import { WorldClearanceIndex } from '../../src/places/landmark_craft/clearance.ts';
import { MINJU_STAGE_SITE } from '../../src/places/night_campus/sites.ts';
import { createWorld } from '../../src/world/world.ts';
import { file, navBuffer } from '../world/load.ts';

const root = new URL('../../', import.meta.url);
const text = (rel: string): string => readFileSync(new URL(rel, root), 'utf8');
const json = (rel: string): unknown => JSON.parse(text('public/content/' + rel + '.json'));

/** The map with the floors that the campus module lays over the opening of 중앙광장. */
function realWorld(): Services['world'] {
  const world = createWorld(file, navBuffer());
  for (const f of centralPlaza.floors) {
    world.registerFloor(centralPlaza.id, {
      id: f.id,
      y: f.y + centralPlaza.origin[1]!,
      surface: f.surface as Surface,
      ceilingY: f.ceilingY + centralPlaza.origin[1]!,
      ring: f.ring.map((p) => toGame(centralPlaza, p[0]!, p[1]!)),
    });
  }
  return world;
}
const world = realWorld();
const index = new WorldClearanceIndex(world);
const layout = buildFestivalLayout(world);

const camera = (x: number, z: number): PerspectiveCamera => {
  const c = new PerspectiveCamera(60, 1.6, 0.1, 4000);
  c.position.set(x, groundY(world, x, z) + 3, z);
  return c;
};
const nearStage = (): PerspectiveCamera => camera(CHEER_SPOT[0], CHEER_SPOT[1]);

/** Corners of every instance that is drawn, on the map. */
function* corners(mesh: InstancedMesh): Generator<{ i: number; p: Vector3 }> {
  const m = new Matrix4();
  const at = mesh.geometry.getAttribute('position');
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    for (let k = 0; k < at.count; k++) yield { i, p: new Vector3().fromBufferAttribute(at, k).applyMatrix4(m) };
  }
}
const layerOf = (sys: FestivalSystem, name: string): InstancedMesh => {
  const m = sys.meshes.find((q) => q.name === 'campus_festival.' + name);
  assert.ok(m instanceof InstancedMesh, name);
  return m;
};

/** Everything of the module that stands on the ground. */
const standing: { id: string; x: number; z: number }[] = [
  ...layout.masts.map((m, i) => ({ id: 'mast ' + i + ' of ' + GARLAND_SPANS[m.span]!.id, x: m.x, z: m.z })),
  ...[-1, -0.5, 0, 0.5, 1].flatMap((a) => [-1, 0, 1].map((b) => {
    const [x, z] = stageToWorld(a * CHEER_STAGE.halfW, b * CHEER_STAGE.halfD);
    return { id: 'podium ' + a + ' ' + b, x, z };
  })),
  { id: 'E spot', x: CHEER_SPOT[0], z: CHEER_SPOT[1] },
];
/** Points along every wire and across every banner. */
const overhead: { id: string; x: number; z: number }[] = [
  ...GARLAND_SPANS.flatMap((s) => Array.from({ length: 41 }, (_, i) => ({ id: s.id, x: s.a[0] + (s.b[0] - s.a[0]) * i / 40, z: s.a[1] + (s.b[1] - s.a[1]) * i / 40 }))),
  ...layout.banners.flatMap((b) => [-0.5, 0, 0.5].map((k) => ({ id: 'banner of ' + GARLAND_SPANS[b.span]!.id, x: b.x + Math.cos(b.yaw) * k * BANNER.width, z: b.z - Math.sin(b.yaw) * k * BANNER.width }))),
];

interface FakeAudio {
  readonly ctx: SynthAudioContext;
  readonly counts: Record<string, number>;
  readonly times: number[];
  writes: number;
  closed: number;
}
/** Refuses every number that a browser would refuse. */
function fakeAudio(currentTime = 2): FakeAudio {
  const out = { counts: {} as Record<string, number>, times: [] as number[], writes: 0, closed: 0 } as { -readonly [K in keyof FakeAudio]: FakeAudio[K] };
  const time = (t: number): void => { assert.ok(Number.isFinite(t) && t >= 0, 'time ' + t); out.times.push(t); };
  const param = (): AudioParam => ({
    setValueAtTime(v: number, t: number) { assert.ok(Number.isFinite(v), 'value ' + v); time(t); out.writes++; return this; },
    exponentialRampToValueAtTime(v: number, t: number) { assert.ok(Number.isFinite(v) && v > 0, 'ramp to ' + v); time(t); out.writes++; return this; },
  }) as unknown as AudioParam;
  const node = (kind: string, extra: object = {}): never => {
    out.counts[kind] = (out.counts[kind] ?? 0) + 1;
    return { connect() {}, start: time, stop: time, ...extra } as never;
  };
  out.ctx = {
    currentTime,
    sampleRate: 48000,
    state: 'running',
    destination: {} as AudioDestinationNode,
    async resume() {},
    async close() { out.closed++; },
    createOscillator: () => node('oscillator', { type: 'sine', frequency: param() }),
    createGain: () => node('gain', { gain: param() }),
    createBiquadFilter: () => node('filter', { type: 'lowpass', frequency: param(), Q: param() }),
    createBuffer: (_c: number, n: number, rate: number) => { const data = new Float32Array(n); return { sampleRate: rate, getChannelData: () => data } as unknown as AudioBuffer; },
    createBufferSource: () => node('noise', { buffer: null, loop: false }),
  };
  return out;
}

const content: Content = checkContent(
  {
    activities: json('activities'),
    map: json('map'),
    opening: json('opening'),
    missions: ['story', 'side'].flatMap((d) => (json(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: json(d + '/' + n) }))),
  },
  contentSpecs,
);

/** The Game of each Services, noted on its ticks. */
const running = new WeakMap<Services, Game>();
const script = Game.prototype.script;
Game.prototype.script = function (this: Game, c): void {
  running.set(this.s, this);
  script.call(this, c);
};
const gameOf = (s: Services): Game => {
  const game = running.get(s);
  assert.ok(game, 'the game does not run');
  return game;
};

/** The real Game with physics, player, input and saving; without traffic and without a screen. */
async function play(o: { progress?: Record<string, number> } = {}) {
  const storage = new Map<string, string>();
  const errors: string[] = [];
  const note = (where: string, e: unknown): void => { errors.push(where + ': ' + (e instanceof Error ? e.stack : String(e))); };
  const random = createRandom(77);
  const input = createInput();
  const entities = createEntityStore();
  const events = createEventBus(note);
  const environment = createEnvironment();
  const places = createPlaces(() => s, note);
  const none = <T>(name: string): T => new Proxy({}, { get: (_, k) => { throw new Error(name + '.' + String(k) + ' is not available'); } }) as T;
  const s: Services = {
    world: realWorld(), physics: none('physics'), sim: createEmptySim(), materials: none('materials'), environment: environment.port,
    entities, events, input: input.port, assets: none('assets'), places: places.registry, quality: createQuality('low'),
    save: createSave({ getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => { storage.set(k, v); }, removeItem: (k) => { storage.delete(k); } }),
    hud: emptyHud(), scene: new Scene(), camera: new PerspectiveCamera(60, 1, 0.12, 5000), random: (n) => random.stream(n),
  };
  const cam = createCamera(s, () => { input.frame(); });
  const player = createPlayer(s, cam.rig);
  const audio = fakeAudio();
  const gameplay = createGameplay(s, async () => content);
  const others = createWorldInteractions(s, { headless: true, audioContext: null });
  const festival = createCampusFestival(s, { audioContext: audio.ctx });
  const modules: GameModule[] = [environment.module, physicsModule(s), gameplay, others, festival, player.module, cam.module];
  const loop = createLoop(modules, {
    beforeTick() { entities.beginTick(); input.sample(); },
    afterTick() { events.flush(); },
    onError: (m, phase, e) => { note(m + '/' + phase, e); },
  });
  await modules[1]!.init();
  for (const m of modules) if (m !== modules[1]) await m.init();
  const [x, z] = CHEER_SPOT;
  const y = s.world.ground(x, z)!.y + 0.02;
  player.control.spawn({ x, y, z }, 0);
  s.save.write({
    version: 1, seed: 77, savedAt: '2026-05-22T09:00:00.000Z', clockMinutes: 720,
    player: { position: { x, y, z }, yaw: 0, health: 100, money: 5000, credits: 0, warningPoints: 0 },
    missions: { opening: { state: 'done', step: 0, best: 1 } },
    collectibles: [], unlockedRespawns: [], progress: { day: 3, ...o.progress },
  });
  s.hud.screen = 'playing';
  input.port.setContext('foot');
  loop.runTicks(3);
  const place = (px: number, pz: number): void => {
    const pos = { x: px, y: s.world.ground(px, pz)!.y + 0.02, z: pz };
    s.physics.character(entities.playerId)!.teleport(pos, 0);
    entities.mutate(entities.playerId, 'physics', (e) => { e.position = pos; e.velocity = { x: 0, y: 0, z: 0 }; });
  };
  place(x, z);
  loop.runTicks(2);
  const press = (): void => {
    input.port.inject('interact', 1, 1);
    loop.runTicks(3);
  };
  const saved = (): Record<string, number> => {
    const r = s.save.read();
    assert.equal(r.status, 'ok');
    return r.status === 'ok' ? r.save.progress : {};
  };
  const end = (): void => { for (const m of [...modules].reverse()) m.dispose(); };
  return { s, loop, errors, audio, festival, gameplay, place, press, saved, end };
}

describe('campus_festival: places on the real map', () => {
  test('1. ten garlands cover the whole campus axis with all four slogans', () => {
    assert.ok(GARLAND_SPANS.length >= 6 && GARLAND_SPANS.length <= 10, 'six to ten garlands');
    assert.deepEqual([...new Set(GARLAND_SPANS.map((s) => s.zone))].sort(), ['central_plaza', 'main_gate', 'main_hall', 'minju_plaza']);
    assert.equal(new Set(GARLAND_SPANS.map((s) => s.id)).size, GARLAND_SPANS.length);
    assert.deepEqual([...BANNER_TEXTS], ['입실렌티', '민족고대', '필승 전승 압승', '안암의 함성']);
    assert.deepEqual([...new Set(layout.banners.map((b) => b.text))].sort(), [0, 1, 2, 3]);
    assert.equal(layout.banners.length, GARLAND_SPANS.length * 2);
    for (const s of layout.spans) {
      assert.ok(s.length >= 8 && s.length <= 20, s.id + ' is ' + s.length.toFixed(1) + ' m long');
      assert.ok(s.pennants >= 12, s.id + ' has ' + s.pennants + ' pennants');
    }
  });

  test('2. every drawn corner of wires, pennants and banners is at least 4.6 m above the ground below it', () => {
    const scene = new Scene();
    const sys = new FestivalSystem({ scene, world });
    let lowest = Infinity;
    for (const name of ['pennants', 'banners']) {
      for (const { i, p } of corners(layerOf(sys, name))) {
        const clear = p.y - groundY(world, p.x, p.z);
        lowest = Math.min(lowest, clear);
        assert.ok(clear >= MIN_OVERHEAD_CLEARANCE_M, name + ' ' + i + ' hangs at ' + clear.toFixed(2) + ' m');
      }
    }
    assert.ok(lowest < 5.5, 'the test looks at real cloth');
    for (const s of layout.spans) for (const [what, m] of [['wire', s.minWireM], ['pennant', s.minPennantM], ['banner', s.minBannerM]] as const) assert.ok(m >= MIN_OVERHEAD_CLEARANCE_M, s.id + ' ' + what + ' ' + m.toFixed(2));
    assert.equal(MIN_OVERHEAD_CLEARANCE_M, 4.6);
    sys.dispose();
  });

  test('3. masts reach their wires on sloping ground', () => {
    for (const m of layout.masts) {
      const site = GARLAND_SPANS[m.span]!;
      let top = -Infinity;
      for (let i = 0; i <= 12; i++) top = Math.max(top, groundY(world, site.a[0] + (site.b[0] - site.a[0]) * i / 12, site.a[1] + (site.b[1] - site.a[1]) * i / 12));
      assert.ok(top + 6.7 <= m.y + 7.4 && top + 6.7 > m.y + 5, site.id);
    }
  });

  test('4. nothing touches a building, neither on the ground nor overhead', () => {
    for (const p of [...standing, ...overhead]) {
      assert.equal(world.buildingAt(p.x, p.z), null, p.id);
      // Rooms with E spots of their own lie inside the outlines, so this keeps their distance as well.
      const gap = index.buildingDistance(p.x, p.z, 14);
      assert.ok(gap >= 3, p.id + ' is ' + gap.toFixed(2) + ' m from a building');
    }
  });

  test('5. nothing stands on or hangs above a roadway', () => {
    for (const p of [...standing, ...overhead]) {
      const gap = index.roadEdgeDistance(p.x, p.z);
      assert.ok(gap >= 1.5, p.id + ' is ' + gap.toFixed(2) + ' m from a kerb');
    }
  });

  test('6. masts, podium and E spot stand on dry open ground', () => {
    for (const p of standing) {
      const g = world.ground(p.x, p.z);
      assert.ok(g, p.id + ' has no ground');
      assert.ok(g.surface !== 'water' && g.surface !== 'indoor' && g.surface !== 'stairs', p.id + ' stands on ' + g.surface);
    }
    const heights = standing.filter((p) => p.id.startsWith('podium')).map((p) => groundY(world, p.x, p.z));
    assert.ok(Math.max(...heights) - Math.min(...heights) < 0.7, 'the skirts of the podium reach the lowest ground');
  });

  test('7. every existing E spot is at least 3 m away', () => {
    const map = json('map') as Record<'eats' | 'cats' | 'shops' | 'kiosks' | 'wardrobes' | 'homes' | 'tigers', { id: string; at: [number, number] }[]> & { statue: { at: [number, number] }; jeon: { at: [number, number] }; travel: { stops: { id: string; at: [number, number] }[] }[] };
    const spots: { id: string; at: readonly [number, number] }[] = [
      ...allInteractionPoints(),
      ...(json('ku_activities') as { activities: { id: string; at: [number, number] }[] }).activities,
      ...(json('activities') as { id: string; at?: [number, number] }[]).flatMap((a) => (a.at ? [{ id: a.id, at: a.at }] : [])),
      ...map.eats, ...map.cats, ...map.shops, ...map.kiosks, ...map.wardrobes, ...map.homes, ...map.tigers,
      { id: 'statue', at: map.statue.at }, { id: 'jeon', at: map.jeon.at }, ...map.travel.flatMap((t) => t.stops),
      ...BOARDS.map(([x, z, yaw], i) => ({ id: 'board ' + i, at: [x - Math.sin(yaw) * 1.1, z - Math.cos(yaw) * 1.1] as const })),
      { id: 'beojji', at: [BEOJJI_HOME.x, BEOJJI_HOME.z] },
      ...allHabitatSpots().filter((h) => h.species === 'dog'),
    ];
    assert.ok(spots.length > 120, 'only ' + spots.length + ' spots were found');
    for (const p of standing) for (const q of spots) {
      const gap = Math.hypot(p.x - q.at[0], p.z - q.at[1]);
      assert.ok(gap >= MIN_SPOT_CLEARANCE_M, p.id + ' is ' + gap.toFixed(2) + ' m from ' + q.id);
    }
    assert.equal(MIN_SPOT_CLEARANCE_M, 3);
  });

  test('8. people and marks of missions and street events keep 3 m as well', () => {
    const found: [string, number, number][] = [];
    const walk = (o: unknown, where: string): void => {
      if (Array.isArray(o)) {
        if (o.length === 2 && typeof o[0] === 'number' && typeof o[1] === 'number') found.push([where, o[0], o[1]]);
        o.forEach((v) => { walk(v, where); });
      } else if (o && typeof o === 'object') {
        const { x, z } = o as { x?: unknown; z?: unknown };
        if (typeof x === 'number' && typeof z === 'number') found.push([where, x, z]);
        for (const [k, v] of Object.entries(o)) walk(v, where + '.' + k);
      }
    };
    for (const d of ['story', 'side']) for (const n of json(d + '/index') as string[]) walk(json(d + '/' + n), n);
    walk(json('events/world_events'), 'events');
    assert.ok(found.length > 300);
    for (const p of standing) for (const [id, x, z] of found) assert.ok(Math.hypot(p.x - x, p.z - z) >= 3, p.id + ' stands at ' + id);
  });

  test('9. the night stage, the 4.18 monument, lanterns and steles keep more than 3 m', () => {
    const n = MINJU_STAGE_SITE;
    const box = (p: { x: number; z: number }, q: { x: number; z: number; yaw: number; halfW: number; halfD: number }): number => {
      const dx = p.x - q.x, dz = p.z - q.z, s = Math.sin(q.yaw), c = Math.cos(q.yaw);
      return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - q.halfW), Math.max(0, Math.abs(dx * s + dz * c) - q.halfD));
    };
    for (const p of [...standing, ...overhead]) assert.ok(box(p, n) >= 3, p.id + ' comes close to the night stage');
    for (const p of standing) for (const q of allCampusMonumentSites()) assert.ok(box(p, q) >= 3, p.id + ' comes close to ' + q.id);
  });

  test('10. wires stay out of the trees and masts out of the lanterns of the city generator', () => {
    const ix = new CityIndex(cityData(world, []));
    const chunks = new Set(overhead.flatMap((p) => [-10, 0, 10].flatMap((a) => [-10, 0, 10].map((b) => chunkOf(p.x + a, p.z + b)))));
    const trees = [...chunks].flatMap((c) => [...treesOf(ix, c)]);
    assert.ok(trees.length > 50);
    for (const p of overhead) for (const t of trees) assert.ok(Math.hypot(p.x - t.x, p.z - t.z) >= 2.5, p.id + ' runs through a tree');
    for (const m of layout.masts) for (const l of campusLamps(ix)) assert.ok(Math.hypot(m.x - l.x, m.z - l.z) >= 1.5, 'mast at a lantern');
  });

  test('11. the height is found on the seams between the floors of 중앙광장', () => {
    let gaps = 0;
    for (let z = -84; z <= 45; z++) for (const x of [-20, -9, 0, 9, 20]) {
      const [gx, gz] = toGame(centralPlaza, x, z);
      if (world.ground(gx, gz) === null) gaps++;
      const y = groundY(world, gx, gz);
      assert.ok(Math.abs(y - world.terrainHeight(gx, gz)) < 1.5, 'height ' + y + ' at ' + gx + ', ' + gz);
    }
    assert.ok(gaps > 0, 'the plain query does have gaps there');
  });
});

describe('campus_festival: drawing', () => {
  test('12. at most six draw calls, no lights, no shadows, no colliders', async () => {
    let colliders = 0;
    const scene = new Scene();
    const s = { scene, world, camera: nearStage(), environment: { night: 0, rain: 0 }, physics: { addStatic: () => ++colliders } } as unknown as Services;
    const m = createModule(s);
    assert.equal(m.name, 'campus_festival');
    await m.init();
    await m.init();
    assert.equal(scene.children.filter((c) => c.name === 'campus_festival').length, 1, 'a second init changes nothing');
    let draws = 0;
    scene.traverse((o) => {
      assert.ok(!('isLight' in o), o.name + ' is a light');
      if (!(o instanceof Mesh)) return;
      draws++;
      assert.equal(o.castShadow, false, o.name);
      assert.ok(!Array.isArray(o.material), o.name + ' would need one draw call for each material');
    });
    assert.ok(draws <= MAX_DRAW_CALLS && MAX_DRAW_CALLS === 6, draws + ' draw calls');
    assert.equal(colliders, 0);
    m.dispose();
  });

  test('13. pennants are crimson, ivory and gold triangles', () => {
    const sys = new FestivalSystem({ scene: new Scene(), world });
    const mesh = layerOf(sys, 'pennants');
    assert.equal(mesh.geometry.getAttribute('position').count, 3);
    const colors = mesh.geometry.getAttribute('aColor');
    const seen = new Set<number>();
    for (let i = 0; i < mesh.count; i++) seen.add(new Color(colors.getX(i), colors.getY(i), colors.getZ(i)).getHex());
    assert.deepEqual([...seen].sort(), [0x8b0029, 0xf6f1e7, 0xc5a059].sort());
    assert.deepEqual([CRIMSON, IVORY, GOLD], [0x8b0029, 0xf6f1e7, 0xc5a059]);
    sys.dispose();
  });

  test('14. the sheet holds four banners and the podium pictures without overlap', () => {
    const all = [...BANNER_TEXTS.map((_, i) => bannerRect(i)), ...Object.values(RECTS)];
    for (const [i, [x, y, w, h]] of all.entries()) {
      assert.ok(x >= 0 && y >= 0 && x + w <= SHEET_PX && y + h <= SHEET_PX);
      const [u0, v0, u1, v1] = rectUv(all[i]!);
      assert.ok(u0 < u1 && v0 < v1 && u0 >= 0 && v1 <= 1);
      for (const [a, b, c, d] of all.slice(i + 1)) assert.ok(x + w <= a || a + c <= x || y + h <= b || b + d <= y, 'pictures overlap');
    }
    assert.deepEqual(bannerLines('입실렌티'), ['입', '실', '렌', '티']);
    assert.deepEqual(bannerLines('필승 전승 압승'), ['필승', '전승', '압승']);
    assert.deepEqual(bannerLines('안암의 함성'), ['안', '암', '의', '', '함', '성']);
  });

  test('15. whatever is drawn lies within 130 m of the camera, and nothing is drawn from afar', () => {
    const cam = camera(0, 0);
    const sys = new FestivalSystem({ scene: new Scene(), world, camera: cam });
    const seen = new Set<number>();
    for (const [x, z] of [[0, 0], [-85, 110], [-130, -115], [-60, -50], [-20, 60], [60, 40]] as const) {
      cam.position.set(x, 10, z);
      sys.update(0);
      const { visibleSpans, stageVisible } = sys.stats();
      seen.add(visibleSpans);
      for (const name of ['frame', 'pennants', 'banners']) for (const { p } of corners(layerOf(sys, name))) assert.ok(Math.hypot(p.x - x, p.z - z) <= CULL_DISTANCE_M + 1e-3, name + ' beyond the limit');
      assert.equal(stageVisible, Math.hypot(CHEER_STAGE.x - x, CHEER_STAGE.z - z) + CHEER_STAGE.halfW <= 130);
    }
    assert.ok(seen.size > 2, 'the set changes on the way');
    cam.position.set(900, 10, 900);
    sys.update(0);
    assert.equal(sys.stats().visibleDrawCalls, 0);
    cam.position.set(-60, 10, -50);
    sys.update(0);
    assert.ok(sys.stats().visibleSpans >= 6, 'garlands come back');
    // Colours and slogans move together with their instances.
    const banners = layerOf(sys, 'banners');
    const m = new Matrix4();
    for (let i = 0; i < banners.count; i++) {
      banners.getMatrixAt(i, m);
      const b = layout.banners.find((q) => Math.hypot(q.x - m.elements[12]!, q.z - m.elements[14]!) < 0.01)!;
      assert.equal(banners.geometry.getAttribute('aText').getX(i), b.text);
    }
    sys.dispose();
  });

  test('16. confetti flies for four seconds and costs nothing otherwise', () => {
    const sys = new FestivalSystem({ scene: new Scene(), world, camera: nearStage() });
    const { mesh } = sys.confetti;
    assert.equal(mesh.count, 0);
    assert.equal(mesh.visible, false);
    assert.equal(sys.stats().visibleDrawCalls, 4);
    sys.burst();
    let most = 0, highest = -Infinity, t = 0;
    const floor = Math.min(...standing.filter((p) => p.id.startsWith('podium')).map((p) => groundY(world, p.x, p.z)));
    while (sys.confetti.active) {
      sys.update(0.05);
      t += 0.05;
      most = Math.max(most, mesh.count);
      for (const { p } of corners(mesh)) {
        assert.ok(Number.isFinite(p.x + p.y + p.z));
        assert.ok(p.y > floor - 0.15, 'paper below the ground');
        assert.ok(Math.hypot(p.x - CHEER_STAGE.x, p.z - CHEER_STAGE.z) < 12, 'paper far from the podium');
        highest = Math.max(highest, p.y - floor);
      }
      assert.ok(t < 6);
    }
    assert.ok(Math.abs(t - CONFETTI_S) < 0.11 && CONFETTI_S === 4, 'took ' + t.toFixed(2) + ' s');
    assert.equal(most, CONFETTI_COUNT);
    assert.ok(highest > 5, 'rises to ' + highest.toFixed(1) + ' m');
    assert.equal(mesh.count, 0);
    assert.equal(mesh.visible, false);
    sys.dispose();
  });

  test('17. broken numbers from outside do no harm', () => {
    const env = { night: Number.NaN, rain: Number.POSITIVE_INFINITY };
    const cam = nearStage();
    const sys = new FestivalSystem({ scene: new Scene(), world, camera: cam, environment: env as unknown as Services['environment'] });
    sys.burst();
    for (const dt of [Number.NaN, -1, Infinity, 1e9]) sys.update(dt);
    cam.position.x = Number.NaN;
    sys.update(0.016);
    for (const { p } of corners(sys.confetti.mesh)) assert.ok(Number.isFinite(p.x + p.y + p.z));
    sys.dispose();
  });
});

describe('campus_festival: sound', () => {
  test('18. drum, brass and crowd last four seconds and never write a bad number', () => {
    for (const now of [0, 2, Number.NaN, -5]) for (const volume of [0, 1, Number.NaN, 7]) {
      const a = fakeAudio(now);
      const synth = new CheerSynth(a.ctx);
      assert.equal(synth.cheer(volume), true);
      assert.ok(a.counts.oscillator! > 50, 'brass and drum');
      assert.ok(a.counts.noise! >= 10, 'sticks and crowd');
      assert.ok(a.writes > 200);
      const start = Number.isFinite(now) && now > 0 ? now : 0;
      assert.ok(Math.max(...a.times) <= start + CHEER_SOUND_S + 0.35, 'ends in time');
      synth.dispose();
      assert.equal(a.closed, 0, 'a context from outside is not closed');
      assert.equal(synth.cheer(), false);
    }
  });

  test('19. without Web Audio the cheer stays silent, and an own context is closed once', () => {
    assert.equal(new CheerSynth(null).cheer(), false);
    assert.equal(typeof globalThis.AudioContext, 'undefined');
    assert.equal(new CheerSynth().cheer(), false);
    const a = fakeAudio();
    const g = globalThis as { AudioContext?: unknown };
    g.AudioContext = function () { return a.ctx; };
    try {
      const synth = new CheerSynth();
      assert.equal(synth.cheer(), true);
      synth.dispose();
      synth.dispose();
      assert.equal(a.closed, 1);
    } finally { delete g.AudioContext; }
  });
});

describe('campus_festival: the cheer in the running game', () => {
  test('20. E in front of the podium brings sound, confetti, notice, subtitle, money and a saved count', async () => {
    const g = await play();
    assert.deepEqual(g.s.hud.prompt, { key: 'E', text: CHEER_PROMPT });
    assert.equal(CHEER_PROMPT, '입실렌티 응원 구호 외치기');
    assert.ok(g.s.hud.markers.some((m) => m.id === 'festival:cheer'));
    const before = g.s.hud.money;
    g.press();
    assert.equal(g.s.hud.money, before + 1000);
    assert.equal(CHEER_REWARD_WON, 1000);
    assert.equal(CHEER_LINE, '민족고대! 입실렌티! 필승 전승 압승!');
    const toast = g.s.hud.toasts.find((t) => t.title === CHEER_LINE);
    assert.ok(toast);
    assert.equal(toast.tone, 'good');
    assert.match(toast.body, /1회째.*1,000원/);
    assert.equal(g.s.hud.subtitle?.text, CHEER_LINE);
    assert.ok(g.audio.counts.oscillator! > 50);
    assert.ok(g.festival.system!.confetti.active);
    assert.equal(g.saved()[CHEER_KEY], 1);
    assert.equal(CHEER_KEY, 'festival.cheer');
    assert.equal(g.saved()[CHEER_DAY_KEY], 4, 'day 3, kept as day + 1');
    assert.deepEqual(g.errors, []);
    g.end();
  });

  test('21. the prompt rests until the paper has settled, then the count goes on without more money', async () => {
    const g = await play();
    g.press();
    const money = g.s.hud.money;
    assert.equal(g.s.hud.prompt?.text, undefined);
    g.press();
    assert.equal(g.saved()[CHEER_KEY], 1, 'no second cheer at once');
    g.loop.runTicks(Math.ceil(CHEER_AGAIN_S * 60) + 2);
    assert.equal(g.s.hud.prompt?.text, CHEER_PROMPT);
    g.press();
    assert.equal(g.s.hud.money, money, 'once a day');
    assert.equal(g.saved()[CHEER_KEY], 2);
    assert.equal(g.s.hud.toasts.at(-1)!.tone, 'info');

    // The next game day pays again.
    gameOf(g.s).g.progress.day = 4;
    g.loop.runTicks(Math.ceil(CHEER_AGAIN_S * 60) + 2);
    g.press();
    assert.equal(g.s.hud.money, money + 1000);
    assert.equal(g.saved()[CHEER_KEY], 3);
    assert.deepEqual(g.errors, []);
    g.end();
  });

  test('22. a loaded game remembers the count and that today was paid', async () => {
    const g = await play({ progress: { [CHEER_KEY]: 7, [CHEER_DAY_KEY]: 4 } });
    const money = g.s.hud.money;
    g.press();
    assert.equal(g.s.hud.money, money);
    assert.equal(g.saved()[CHEER_KEY], 8);
    // And once more through the save that was just written.
    g.gameplay.reset!(77);
    g.festival.reset!(77);
    g.loop.runTicks(5);
    assert.equal(g.festival.spot!.count, 8);
    assert.equal(g.festival.spot!.paidToday, true);
    assert.deepEqual(g.errors, []);
    g.end();
  });

  test('23. on a lucky day the notice names the sum that arrived', async () => {
    const g = await play({ progress: { 'statue.met': 1, luckUntilDay: 9 } });
    const money = g.s.hud.money;
    g.press();
    assert.equal(g.s.hud.money, money + 1100);
    assert.match(g.s.hud.toasts.at(-1)!.body, /1,100원/);
    g.end();
  });

  test('24. another prompt in reach keeps E, also when it is farther away', async () => {
    const g = await play();
    const { sandbox } = gameOf(g.s);
    // Below the wrapper of the festival, as every other module.
    let used = 0, on = true;
    g.festival.reset!(0);
    const before = sandbox.offers;
    sandbox.offers = () => {
      const base = before.call(sandbox);
      return { markers: base.markers, actions: [...base.actions, { id: 'other', at: [CHEER_SPOT[0] + 1.5, CHEER_SPOT[1]] as const, radius: 2, text: () => (on ? '다른 일' : null), act: () => { used++; } }] };
    };
    g.loop.runTicks(2);
    assert.equal(g.s.hud.prompt?.text, '다른 일');
    g.press();
    assert.equal(used, 1);
    assert.equal(g.saved()[CHEER_KEY], undefined);
    on = false;
    g.loop.runTicks(2);
    assert.equal(g.s.hud.prompt?.text, CHEER_PROMPT, 'a hidden offer does not count');
    assert.deepEqual(g.errors, []);
    g.end();
  });

  test('25. no offer far away, during a pursuit, behind a menu or during a mission', async () => {
    const g = await play();
    const game = gameOf(g.s);
    const [x, z] = stageToWorld(0, CHEER_STAGE.spotAhead + CHEER_STAGE.spotRadius + 0.6);
    g.place(x, z);
    g.loop.runTicks(2);
    assert.notEqual(g.s.hud.prompt?.text, CHEER_PROMPT);
    g.place(...CHEER_SPOT);
    g.loop.runTicks(2);
    assert.equal(g.s.hud.prompt?.text, CHEER_PROMPT);

    const offered = (): boolean => game.sandbox.offers().actions.some((a) => a.id === 'festival:cheer');
    assert.equal(offered(), true);
    g.s.hud.screen = 'paused';
    assert.equal(offered(), false);
    g.s.hud.screen = 'playing';
    game.warning.reset(60);
    assert.ok(game.warning.level > 0);
    assert.equal(offered(), false);
    game.warning.reset(0);
    game.missions.begin(game.missions.def('shop'));
    assert.equal(offered(), false);
    g.end();
  });

  test('26. dispose may be repeated, leaves nothing behind and init starts anew', async () => {
    const g = await play();
    const { sandbox } = gameOf(g.s);
    const wrapped = sandbox.offers;
    g.press();
    const freed = new Set<string>();
    const meshes = g.festival.system!.meshes;
    for (const m of meshes) m.geometry.addEventListener('dispose', () => { freed.add(m.name); });
    g.festival.dispose();
    g.festival.dispose();
    assert.equal(freed.size, meshes.length);
    assert.equal(g.s.scene.children.some((c) => c.name === 'campus_festival'), false);
    assert.notEqual(sandbox.offers, wrapped, 'the offers are the old ones again');
    assert.equal(sandbox.offers().actions.some((a) => a.id === 'festival:cheer'), false);
    g.loop.runTicks(5);
    g.loop.runFrame(0.016, 1);
    await g.festival.init();
    g.loop.runTicks(2);
    g.loop.runFrame(0.016, 1);
    assert.equal(g.s.hud.prompt?.text, CHEER_PROMPT);

    // A module that wrapped the offers later keeps its place; ours then only passes on what it gets.
    const inner = sandbox.offers;
    const outer = (): ReturnType<typeof inner> => inner.call(sandbox);
    sandbox.offers = outer;
    g.festival.dispose();
    assert.equal(sandbox.offers, outer);
    assert.equal(sandbox.offers().actions.some((a) => a.id === 'festival:cheer'), false);
    assert.deepEqual(g.errors, []);
    g.end();
  });
});

describe('campus_festival: delivery', () => {
  const importLine = "import { createModule as campusFestival } from '../places/campus_festival/module.ts';";

  test('27. the wiring patch only adds the module right behind nightCampus', () => {
    const modules = text('src/app/modules.ts');
    const wired = modules.includes(importLine);
    if (wired) assert.match(modules, /nightCampus, (?:kuNightFacadeUplights, )?campusFestival,/);
    const patch = new URL('patches/w9_campus_festival_wiring.patch', root);
    if (!existsSync(patch)) {
      assert.ok(wired, 'neither the patch nor the finished wiring is there');
      return;
    }
    const lines = readFileSync(patch, 'utf8').split('\n');
    assert.deepEqual(lines.filter((l) => l.startsWith('diff ')), ['diff --git a/src/app/modules.ts b/src/app/modules.ts']);
    const added = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1));
    const removed = lines.filter((l) => l.startsWith('-') && !l.startsWith('---')).map((l) => l.slice(1));
    assert.equal(added.length, 2);
    assert.equal(removed.length, 1);
    assert.equal(added[0], importLine);
    assert.equal(added[1]!.replace('nightCampus, campusFestival,', 'nightCampus,'), removed[0]);
    if (!wired) assert.ok(modules.includes(removed[0]!), 'the patch no longer fits src/app/modules.ts');
  });

  test('28. the sources use no outside files, no clock and no unseeded chance', () => {
    const dir = new URL('src/places/campus_festival/', root);
    for (const name of readdirSync(dir)) {
      const code = readFileSync(new URL(name, dir), 'utf8');
      assert.doesNotMatch(code, /Math\.random|Date\.now|PointLight\(|fetch\(|addStatic|\.(png|jpe?g|webp|glb|mp3|ogg|wav)\b/, name);
      // A plain import would pull the whole of src/gameplay into the bundle of this place.
      assert.doesNotMatch(code, /^(?:import|export) (?!type\b)[^;]*from '\.\.\/\.\.\/(?:gameplay|ui|actors|audio)\//m, name);
    }
  });
});

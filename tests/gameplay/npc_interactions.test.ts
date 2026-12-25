/**
 * Comprehensive verification of Lane W4-INT2 (`npc_interactions` GameModule):
 * - Context-aware 1:1 3D NPC dialogue (time/weather/zone/role/credits/warning/incident)
 * - 3-choice panel actions ([1] greet +1 affinity, [2] directions/rumors, [3] ₩1,500 gift +2 affinity / insufficient funds)
 * - Persistent SaveV1.progress['npc.affinity'] & SaveV1.progress['shop.stamps'] (validated with gameplay/save.ts load())
 * - Wave 2 indoor spots (hospital atrium kiosk, pharmacy 60s shield, beophu cafe/diner, coin karaoke 6-beat rhythm, anam bakery)
 * - Existing anam_interiors shops + campus major bookshelves + 12m grand piano NPC applause/nod reaction
 * - Mission / vehicle / indoor-prop guards and clean dispose()/reset() teardown
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createEmptySim } from '../../src/app/no_sim.ts';
import { createPlaces } from '../../src/app/places.ts';
import { createQuality } from '../../src/app/quality.ts';
import { createRandom } from '../../src/app/random.ts';
import type { BuildingInfo, WorldQuery } from '../../src/contracts/world.ts';
import { ROLES } from '../../src/actors/npc_roles.ts';
import type { Role } from '../../src/actors/npc_roles.ts';
import { cue } from '../../src/audio/cues.ts';
import { EntityKind, makeEntityId } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { Anchor, AnchorKind, PlaceDefinition } from '../../src/contracts/place.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { checkContent } from '../../src/gameplay/content.ts';
import type { Content } from '../../src/gameplay/content.ts';
import { Game } from '../../src/gameplay/game.ts';
import { contentSpecs } from '../../src/gameplay/module.ts';
import {
  buildDirectionReply,
  buildGreetReply,
  buildGreeting,
} from '../../src/gameplay/npc_interactions/dialogue.ts';
import {
  KARAOKE_BEATS,
  KARAOKE_BEAT_DURATION_S,
  KaraokeSynth,
  PHARMACY_SHIELD_S,
} from '../../src/gameplay/npc_interactions/indoor_spots.ts';
import { createNpcInteractions, npcInteractionsOf } from '../../src/gameplay/npc_interactions/module.ts';
import { PANEL_CSS } from '../../src/gameplay/npc_interactions/panel.ts';
import { RegularBook } from '../../src/gameplay/npc_interactions/regular.ts';
import {
  KARAOKE_BEST_SAVE_KEY,
  KARAOKE_PLAYS_SAVE_KEY,
  NPC_AFFINITY_SAVE_KEY,
  NPC_GIFT_PRICE,
  PIANO_REACT_RADIUS_M,
  SHOP_STAMPS_SAVE_KEY,
  packRoleAffinities,
  resolveCampusZone,
  timeBandOf,
  unpackRoleAffinities,
} from '../../src/gameplay/npc_interactions/types.ts';
import type { DialogueContext } from '../../src/gameplay/npc_interactions/types.ts';
import { load as loadSave } from '../../src/gameplay/save.ts';
import { createInput } from '../../src/input/keyboard.ts';
import { site as anamBakery } from '../../src/places/anam_front_district/generated/anam_bakery.ts';
import { site as chamsariKaraoke } from '../../src/places/anam_front_district/generated/chamsari_karaoke.ts';
import { anchorsOf as afdAnchorsOf, toMap as afdToMap } from '../../src/places/anam_front_district/site.ts';
import { site as shopBunsik } from '../../src/places/anam_interiors/generated/shop_bunsik.ts';
import { site as shopCu } from '../../src/places/anam_interiors/generated/shop_cu.ts';
import { site as shopWaffle } from '../../src/places/anam_interiors/generated/shop_waffle.ts';
import { anchorsOf as aiAnchorsOf, toGame as aiToGame } from '../../src/places/anam_interiors/site.ts';
import { HOUSES as BEOPHU_HOUSES } from '../../src/places/beophu_district/generated/houses.ts';
import { toGame as campusToGame } from '../../src/places/campus/landmark.ts';
import { site as hanaSquare } from '../../src/places/hana_sci/generated/hana_square.ts';
import { site as scienceLibrary } from '../../src/places/hana_sci/generated/science_library.ts';
import { SITES as HOSPITAL_SITES } from '../../src/places/hospital_district/generated/district.ts';
import { hall as jeonggyeongHall } from '../../src/places/media_jeonggyeong/generated/jeonggyeong.ts';
import { site as centralLibrary } from '../../src/places/posco_lib/generated/central_library.ts';
import { site as skFuture } from '../../src/places/sk_samsung/generated/sk_future.ts';
import type { WorldFile } from '../../src/world/data.ts';
import { SURFACE_PARAMS } from '../../src/world/surface.ts';

const worldJsonPath = new URL('../../public/data/world.json', import.meta.url);
const rawWorld: WorldFile | null = existsSync(worldJsonPath)
  ? (JSON.parse(readFileSync(worldJsonPath, 'utf8')) as WorldFile)
  : null;

function createTestWorld(): WorldQuery {
  const buildings: BuildingInfo[] = (rawWorld?.buildings ?? []).map((b) => ({
    id: b.id as BuildingInfo['id'],
    name: b.name,
    kind: b.kind,
    source: b.source,
    heightSource: b.heightSource,
    baseY: b.baseY,
    topGroundY: b.topGroundY,
    roofY: b.roofY,
    levels: b.levels,
    area: 100,
    ring: b.ring,
    holes: b.holes ?? [],
    chunk: '0_0',
    owner: 'city',
    poiIds: [],
  }));
  const pois = (rawWorld?.pois ?? []).map((p) => {
    const raw = p as unknown as { id: string; name: string; kind: string; position?: { x: number; y: number; z: number }; at?: readonly [number, number]; building?: string | null; signAllowed?: boolean };
    const pos = raw.position ?? { x: raw.at?.[0] ?? 0, y: 0, z: raw.at?.[1] ?? 0 };
    return { id: raw.id, name: raw.name, kind: raw.kind, position: pos, building: raw.building ?? null, signAllowed: raw.signAllowed ?? true };
  });
  const areas = rawWorld?.areas ?? [];
  return {
    bounds: { minX: -1200, minZ: -1200, maxX: 1200, maxZ: 1200 },
    terrain: { x0: -1200, z0: -1200, step: 10, nx: 2, nz: 2, h: new Float32Array(4) },
    buildings,
    roads: [],
    pois: pois as unknown as WorldQuery['pois'],
    areas: areas as unknown as WorldQuery['areas'],
    points: [],
    holes: [],
    attribution: [],
    terrainHeight: () => 0,
    ground: (_x, _z, fromY) => ({ y: fromY !== undefined ? Math.max(0, fromY - 0.5) : 0, normal: { x: 0, y: 1, z: 0 }, surface: 'sidewalk', placeId: null }),
    surfaceParams: (s) => SURFACE_PARAMS[s],
    nearestRoad: () => null,
    route: (from, to) => [{ ...from }, { ...to }],
    building: () => null,
    buildingAt: () => null,
    buildingsIn: () => 0,
    findByName: () => [],
    registerFloor: () => () => {},
  };
}

const readJson = (rel: string): unknown =>
  JSON.parse(readFileSync(new URL('../../public/content/' + rel + '.json', import.meta.url), 'utf8'));

const allContent: Content = checkContent(
  {
    activities: readJson('activities'),
    map: readJson('map'),
    opening: readJson('opening'),
    missions: ['story', 'side'].flatMap((d) =>
      (readJson(d + '/index') as string[]).map((n) => ({ file: d + '/' + n, data: readJson(d + '/' + n) })),
    ),
  },
  contentSpecs,
);

function makeMemorySave() {
  let stored: SaveV1 | null = null;
  return {
    read(): { status: 'ok'; save: SaveV1 } | { status: 'empty' } | { status: 'corrupt' } {
      return stored ? { status: 'ok', save: structuredClone(stored) } : { status: 'empty' };
    },
    write(s: SaveV1): void {
      stored = structuredClone(s);
    },
    clear(): void {
      stored = null;
    },
    peek(): SaveV1 | null {
      return stored;
    },
  };
}

function makePlaceFromWave2(kind: 'hospital' | 'beophu' | 'anam_front' | 'anam_interiors' | 'campus', id: string): PlaceDefinition {
  if (kind === 'hospital') {
    const site = HOSPITAL_SITES.find((s) => s.id === id)!;
    const [, up] = site.origin;
    const anchors: Anchor[] = site.anchors.map((a) => {
      const [x, z] = campusToGame(site, a.position[0]!, a.position[2]!);
      return { id: a.id, kind: a.kind as AnchorKind, position: { x, y: a.position[1]! + up!, z }, yaw: a.yaw + site.yaw };
    });
    const [cx, cz] = campusToGame(site, (site.footprint[0]! + site.footprint[1]!) / 2, (site.footprint[2]! + site.footprint[3]!) / 2);
    return {
      id: `hospital_district.${site.id}`,
      label: site.label,
      buildingIds: [],
      center: { x: cx, y: up!, z: cz },
      preloadRadius: 320,
      activeRadius: 60,
      anchors,
      floors: [],
      async load() {},
      unload() {},
    };
  }
  if (kind === 'beophu') {
    const h = BEOPHU_HOUSES.find((q) => q.id === id)!;
    const midX = h.ring.reduce((n, p) => n + p[0]!, 0) / h.ring.length;
    const midZ = h.ring.reduce((n, p) => n + p[1]!, 0) / h.ring.length;
    return {
      id: h.id,
      label: h.label,
      buildingIds: [],
      center: { x: midX, y: h.origin[1]!, z: midZ },
      preloadRadius: 320,
      activeRadius: 40,
      anchors: h.anchors.map((a) => ({
        id: `${h.id}.${a.id}`,
        kind: a.kind as AnchorKind,
        position: { x: a.position[0]!, y: a.position[1]!, z: a.position[2]! },
        yaw: a.yaw,
      })),
      floors: [],
      async load() {},
      unload() {},
    };
  }
  if (kind === 'anam_front') {
    const site = id === 'chamsari_karaoke' ? chamsariKaraoke : anamBakery;
    const [cx, cz] = afdToMap(site, site.centre[0]!, site.centre[2]!);
    return {
      id: site.id,
      label: site.label,
      buildingIds: [],
      center: { x: cx, y: site.centre[1]!, z: cz },
      preloadRadius: 320,
      activeRadius: 40,
      anchors: afdAnchorsOf(site),
      floors: [],
      async load() {},
      unload() {},
    };
  }
  if (kind === 'anam_interiors') {
    const site = id === 'shop_cu' ? shopCu : id === 'shop_waffle' ? shopWaffle : shopBunsik;
    const [cx, cz] = aiToGame(site, site.centre[0]!, site.centre[2]!);
    return {
      id: site.id,
      label: site.label,
      buildingIds: [],
      center: { x: cx, y: site.centre[1]!, z: cz },
      preloadRadius: 320,
      activeRadius: 40,
      anchors: aiAnchorsOf(site),
      floors: [],
      async load() {},
      unload() {},
    };
  }
  const map = {
    central_library: centralLibrary,
    science_library: scienceLibrary,
    hana_square: hanaSquare,
    sk_future: skFuture,
    jeonggyeong: jeonggyeongHall.site,
  } as const;
  const s = map[id as keyof typeof map];
  const [ox, oy, oz] = s.origin;
  const c = Math.cos(s.yaw);
  const sn = Math.sin(s.yaw);
  const toG = (x: number, z: number): [number, number] => [ox + x * c + z * sn, oz - x * sn + z * c];
  const anchors: Anchor[] = s.anchors.map((a) => {
    const [x, z] = toG(a.position[0]!, a.position[2]!);
    return { id: a.id, kind: a.kind as AnchorKind, position: { x, y: oy + a.position[1]!, z }, yaw: a.yaw + s.yaw };
  });
  return {
    id,
    label: id,
    buildingIds: [],
    center: { x: ox, y: oy, z: oz },
    preloadRadius: 320,
    activeRadius: 60,
    anchors,
    floors: [],
    async load() {},
    unload() {},
  };
}

interface TestRig {
  s: Services;
  input: ReturnType<typeof createInput>;
  save: ReturnType<typeof makeMemorySave>;
  mod: GameModule;
  simTaken: Set<number>;
  simReleased: Set<number>;
  game: Game | null;
  step(dt?: number, ticks?: number): void;
  setPlayer(x: number, y: number, z: number, hp?: number): void;
}

async function createRig(opts: { withGame?: boolean; money?: number; clockMinutes?: number; registerAllPlaces?: boolean } = {}): Promise<TestRig> {
  const world = createTestWorld();
  const entities = createEntityStore();
  const events = createEventBus(() => {});
  const input = createInput();
  const quality = createQuality('low');
  const save = makeMemorySave();
  const hud = emptyHud();
  hud.screen = 'playing';
  hud.money = opts.money ?? 10000;
  hud.stamina = 0.8;
  const env = createEnvironment();
  env.port.setClock(opts.clockMinutes ?? 720);
  const random = createRandom(42);

  const simTaken = new Set<number>();
  const simReleased = new Set<number>();
  const baseSim = createEmptySim();
  const sim = {
    ...baseSim,
    takeover(id: number) { simTaken.add(id); },
    release(id: number) { simReleased.add(id); },
  };

  // Minimal physics port for unit tests (character teleport/input no-op, raycast/sphereCast safe).
  const chars = new Map<number, { id: number; profile: 'foot'; velocity: { x: number; y: number; z: number }; grounded: boolean; stamina: number; setInput(): void; teleport(p: { x: number; y: number; z: number }, yaw: number): void }>();
  const physics = {
    step() {},
    addStatic() {},
    removeOwner() {},
    createCharacter(id: number, p: { x: number; y: number; z: number }) {
      const h = {
        id,
        profile: 'foot' as const,
        velocity: { x: 0, y: 0, z: 0 },
        grounded: true,
        stamina: 1,
        setInput() {},
        teleport(np: { x: number; y: number; z: number }, yaw: number) {
          entities.mutate(id as never, entities.get(id as never)!.authority, (e) => {
            e.position = { ...np };
            e.yaw = yaw;
          });
        },
      };
      chars.set(id, h);
      return h;
    },
    createVehicle() { return null as never; },
    character(id: number) { return (chars.get(id) ?? null) as never; },
    vehicle() { return null; },
    remove(id: number) { chars.delete(id); },
    impulse() {},
    raycast() { return null; },
    sphereCast(_o: unknown, _d: unknown, _r: number, max: number) { return max; },
    dispose() { chars.clear(); },
  };

  let sRef!: Services;
  const placesHost = createPlaces(() => sRef, () => {});
  const places = placesHost.registry;

  const s: Services = {
    world,
    physics: physics as never,
    sim: sim as never,
    materials: {} as never,
    environment: env.port,
    entities,
    events,
    input: input.port,
    assets: { has: () => false, load: async () => ({}) as never, release() {}, stats: () => ({}) as never } as never,
    places,
    quality,
    save: save as never,
    hud,
    scene: new Scene(),
    camera: new PerspectiveCamera(60, 16 / 9, 0.1, 1000),
    random: (name) => random.stream(name),
  };
  sRef = s;

  // Spawn player on foot
  const startY = world.terrainHeight(0, 0);
  entities.spawn(EntityKind.Player, {
    authority: 'physics',
    archetype: 'player',
    position: { x: 0, y: startY, z: 0 },
    yaw: 0,
    health: 100,
    maxHealth: 100,
  });
  physics.createCharacter(entities.playerId, { x: 0, y: startY, z: 0 });

  if (opts.registerAllPlaces) {
    places.register(makePlaceFromWave2('hospital', 'atrium'));
    places.register(makePlaceFromWave2('hospital', 'pharmacies'));
    places.register(makePlaceFromWave2('beophu', 'beophu_cafe'));
    places.register(makePlaceFromWave2('beophu', 'beophu_diner'));
    places.register(makePlaceFromWave2('anam_front', 'chamsari_karaoke'));
    places.register(makePlaceFromWave2('anam_front', 'anam_bakery'));
    places.register(makePlaceFromWave2('anam_interiors', 'shop_cu'));
    places.register(makePlaceFromWave2('anam_interiors', 'shop_waffle'));
    places.register(makePlaceFromWave2('anam_interiors', 'shop_bunsik'));
    places.register(makePlaceFromWave2('campus', 'central_library'));
    places.register(makePlaceFromWave2('campus', 'science_library'));
    places.register(makePlaceFromWave2('campus', 'hana_square'));
    places.register(makePlaceFromWave2('campus', 'sk_future'));
    places.register(makePlaceFromWave2('campus', 'jeonggyeong'));
  }

  let game: Game | null = null;
  if (opts.withGame) {
    game = new Game(s, allContent);
  }

  const mod = createNpcInteractions(s, { headless: true });
  await mod.init();

  let tick = 0;
  let timeS = 0;

  if (game) {
    // Run 1 initial tick so Game.begin() finishes, then mark opening done for free-play testing.
    tick++;
    timeS += 1 / 60;
    input.sample();
    game.script({ tick, dt: 1 / 60, timeS });
    game.g.missions.opening = { state: 'done', step: 0, best: 1 };
    game.opening.reset();
    game.missions.clear();
    game.g.money = opts.money ?? 10000;
    mod.tick?.script?.({ tick, dt: 1 / 60, timeS });
    game.resolve({ tick, dt: 1 / 60, timeS });
    mod.tick?.resolve?.({ tick, dt: 1 / 60, timeS });
    events.flush();
  }

  return {
    s,
    input,
    save,
    mod,
    simTaken,
    simReleased,
    game,
    step: (dt = 1 / 60, ticks = 1): void => {
      for (let i = 0; i < ticks; i++) {
        tick++;
        timeS += dt;
        input.sample();
        if (game) game.script({ tick, dt, timeS });
        mod.tick?.script?.({ tick, dt, timeS });
        if (game) game.resolve({ tick, dt, timeS });
        mod.tick?.resolve?.({ tick, dt, timeS });
        events.flush();
      }
    },
    setPlayer: (x: number, y: number, z: number, hp = 100): void => {
      const me = entities.get(entities.playerId)!;
      entities.mutate(me.id, me.authority, (e) => {
        e.position = { x, y, z };
        e.health = hp;
        e.downedS = 0;
      });
    },
  };
}

// ---------------------------------------------------------------------------
// 1. Contextual dialogue engine tests
// ---------------------------------------------------------------------------

test('1. 맥락 대사: 시간대(아침/점심/오후/심야) 및 역할별 한국어 대사 분기', () => {
  const rng = createRandom(7).stream('dlg');
  const bands = [
    { min: 480, band: 'morning' },
    { min: 750, band: 'lunch' },
    { min: 960, band: 'afternoon' },
    { min: 1350, band: 'late' },
  ] as const;

  for (const role of ['student_m', 'professor', 'guard', 'doctor', 'nurse', 'shopkeeper', 'rider'] as const) {
    const seen = new Set<string>();
    for (const b of bands) {
      assert.equal(timeBandOf(b.min), b.band);
      const ctx: DialogueContext = {
        role,
        studentRank: 'peer',
        clockMinutes: b.min,
        timeBand: b.band,
        weather: 'clear',
        zone: 'main_campus',
        credits: 30,
        warningLevel: 0,
        affinity: 0,
        recentIncident: false,
      };
      const line = buildGreeting(ctx, rng);
      assert.ok(line.length >= 10, `expected lively Korean greeting for ${role}/${b.band}`);
      seen.add(line);
    }
    assert.equal(seen.size, 4, `role ${role} must differentiate all 4 time bands`);
  }
});

test('2. 맥락 대사: 날씨(비 vs 맑음)와 5개 캠퍼스 구역(본캠/이공계/참살이/법후/병원) 반영', () => {
  assert.equal(resolveCampusZone({ x: -605, z: 65 }), 'hospital');
  assert.equal(resolveCampusZone({ x: -650, z: 380 }), 'science');
  assert.equal(resolveCampusZone({ x: -405, z: 490 }), 'chamsari');
  assert.equal(resolveCampusZone({ x: 88, z: -550 }), 'beophu');
  assert.equal(resolveCampusZone({ x: 0, z: 0 }), 'main_campus');

  const clearCtx: DialogueContext = {
    role: 'student_f',
    studentRank: 'senior',
    clockMinutes: 900,
    timeBand: 'afternoon',
    weather: 'clear',
    zone: 'beophu',
    credits: 40,
    warningLevel: 0,
    affinity: 1,
    recentIncident: false,
  };
  const rainCtx: DialogueContext = { ...clearCtx, weather: 'rain' };
  const clearLine = buildGreeting(clearCtx, () => 0);
  const rainLine = buildGreeting(rainCtx, () => 0);
  assert.notEqual(clearLine, rainLine);
  assert.match(rainLine, /비|빗길/);

  const greetReply = buildGreetReply(clearCtx, () => 0);
  assert.match(greetReply, /법후/);
});

test('3. 맥락 대사: 학사경고 상태, 고학점(80+), 직전 주변 사고 반영', () => {
  const base: DialogueContext = {
    role: 'guard',
    studentRank: 'peer',
    clockMinutes: 800,
    timeBand: 'lunch',
    weather: 'clear',
    zone: 'main_campus',
    credits: 85,
    warningLevel: 0,
    affinity: 0,
    recentIncident: false,
  };
  const incidentLine = buildGreeting({ ...base, recentIncident: true }, () => 0);
  assert.match(incidentLine, /소동|조심|괜찮/);

  const warnLine = buildGreeting({ ...base, warningLevel: 2 }, () => 0);
  assert.match(warnLine, /학사경고 2단계/);

  const profHighCred = buildGreeting({ ...base, role: 'professor', credits: 92 }, () => 0);
  assert.match(profHighCred, /92학점|졸업/);

  const dirLine = buildDirectionReply(
    base,
    [{ label: '고대약국 카운터', kind: 'shop', direction: '서쪽', distanceM: 45 }],
    () => 0,
  );
  assert.match(dirLine, /서쪽/);
  assert.match(dirLine, /45m/);
  assert.match(dirLine, /고대약국 카운터/);
});

// ---------------------------------------------------------------------------
// 2. 3D NPC 1:1 E-key talk, 1/2/3 choices, gift & SaveV1 persistence
// ---------------------------------------------------------------------------

test('4. 3D NPC 반경 2.6m E키 대화 개시 및 적대/다운/원거리 제외', async () => {
  const rig = await createRig();
  const ctrl = npcInteractionsOf(rig.s)!;
  const y = rig.s.world.terrainHeight(0, 0);
  rig.setPlayer(0, y, 0);

  // Far NPC (5m), hostile NPC (1.5m), downed NPC (1.2m) -> none should be talkable
  rig.s.entities.spawn(EntityKind.Ped, { authority: 'script', archetype: 'studentA', position: { x: 5, y, z: 0 } });
  rig.s.entities.spawn(EntityKind.Ped, { authority: 'script', archetype: 'studentA', position: { x: 1.5, y, z: 0 }, tags: new Set(['hostile']) });
  rig.s.entities.spawn(EntityKind.Ped, { authority: 'script', archetype: 'studentA', position: { x: 1.2, y, z: 0 }, downedS: 3 });

  rig.step();
  assert.equal(ctrl.talk.nearestCandidate, null);

  // Friendly doctor NPC within 2.0m
  const docId = rig.s.entities.spawn(EntityKind.Ped, {
    authority: 'script',
    archetype: 'resident',
    position: { x: 0, y, z: 2.0 },
    tags: new Set(['role:doctor']),
  });
  rig.step();
  assert.equal(ctrl.talk.snapshot().candidate?.id, docId);
  assert.equal(ctrl.talk.snapshot().candidate?.role, 'doctor');
  assert.match(rig.s.hud.prompt?.text ?? '', /의사 선생님에게 말 걸기/);

  // Press E -> opens 3-choice talk session without pausing game
  rig.input.port.inject('interact', 1, 1);
  rig.step();
  assert.equal(rig.s.hud.screen, 'playing');
  assert.equal(ctrl.talk.activeSession?.npcId, docId);
  assert.equal(ctrl.talk.activeSession?.choices.length, 3);
  rig.mod.dispose();
});

test('5. 선택지 [1] 인사(+1 호감도) · [2] 길/소문 안내 · SaveV1.progress["npc.affinity"] 영속 저장 및 재로딩', async () => {
  const rig = await createRig({ registerAllPlaces: true });
  const ctrl = npcInteractionsOf(rig.s)!;
  const y = rig.s.world.terrainHeight(0, 0);
  rig.setPlayer(0, y, 0);

  const profId = rig.s.entities.spawn(EntityKind.Ped, {
    authority: 'script',
    archetype: 'resident',
    position: { x: 1.4, y, z: 0 },
    tags: new Set(['role:professor']),
  });
  rig.step();
  const ses = ctrl.talk.openTalk(profId);
  assert.ok(ses);
  assert.equal(ses.affinity, 0);

  // Choice [1]: greet -> affinity +1 and persisted
  const r1 = ctrl.talk.choose(1);
  assert.equal(r1.ok, true);
  assert.equal(r1.affinity, 1);
  assert.equal(ctrl.talk.affinityOf('professor'), 1);

  const saved = rig.save.peek();
  assert.ok(saved);
  assert.ok((saved.progress[NPC_AFFINITY_SAVE_KEY] ?? 0) > 0);
  assert.equal(saved.progress['npc.affinity.professor'], 1);
  // Must pass strict gameplay/save.ts validation!
  const loaded = loadSave(rig.save as never);
  assert.equal(loaded.status, 'loaded');

  // Choice [2]: ask directions -> includes cardinal direction & distance to nearest landmark
  const r2 = ctrl.talk.choose(2);
  assert.equal(r2.ok, true);
  assert.match(r2.reply, /(북|남|동|서).*m/);

  // Simulate reload on a fresh module instance reading the same SavePort
  rig.mod.dispose();
  const mod2 = createNpcInteractions(rig.s, { headless: true });
  await mod2.init();
  assert.equal(npcInteractionsOf(rig.s)!.talk.affinityOf('professor'), 1);
  mod2.dispose();
});

test('6. 선택지 [3] 커피/간식 선물(₩1,500) 성공: 호감도 +2, 체력 회복, 감사 말풍선, 역할 보답', async () => {
  const rig = await createRig({ money: 5000 });
  const ctrl = npcInteractionsOf(rig.s)!;
  const y = rig.s.world.terrainHeight(0, 0);
  rig.setPlayer(0, y, 0, 45);

  const shopNpc = rig.s.entities.spawn(EntityKind.Ped, {
    authority: 'script',
    archetype: 'shopkeeper',
    position: { x: 0, y, z: 1.6 },
    tags: new Set(['role:shopkeeper']),
  });
  rig.step();
  ctrl.talk.openTalk(shopNpc);
  const res = ctrl.talk.choose(3);
  assert.equal(res.ok, true);
  assert.equal(res.moneySpent, NPC_GIFT_PRICE);
  assert.equal(res.affinity, 2);
  // Shopkeeper gifts back ₩600 pocket money: 5000 - 1500 + 600 = 4100
  assert.equal(rig.s.hud.money, 4100);
  // Player healed +25 (45 -> 70)
  assert.equal(rig.s.entities.get(rig.s.entities.playerId)!.health, 70);
  // Floating gratitude bubble emitted
  assert.ok(ctrl.panel.listBubbles().some((b) => b.tag === 'gift' && b.entityId === shopNpc));
  rig.mod.dispose();
});

test('7. 선택지 [3] 잔액 부족 시 차감·호감도 변화 없이 경고 응답', async () => {
  const rig = await createRig({ money: 900 });
  const ctrl = npcInteractionsOf(rig.s)!;
  const y = rig.s.world.terrainHeight(0, 0);
  rig.setPlayer(0, y, 0);

  const riderId = rig.s.entities.spawn(EntityKind.Ped, {
    authority: 'script',
    archetype: 'resident',
    position: { x: 1.2, y, z: 0 },
    tags: new Set(['role:rider']),
  });
  rig.step();
  ctrl.talk.openTalk(riderId);
  const res = ctrl.talk.choose(3);
  assert.equal(res.ok, false);
  assert.equal(res.moneySpent, 0);
  assert.equal(rig.s.hud.money, 900);
  assert.equal(ctrl.talk.affinityOf('rider'), 0);
  assert.equal(ctrl.talk.activeSession?.replyTone, 'warn');
  assert.match(res.reply, /잔액이 부족/);
  rig.mod.dispose();
});

test('8. SaveV1.progress["npc.affinity"] 9개 역할 무손실 패킹·언패킹 검증', () => {
  const input = Object.fromEntries(ROLES.map((r, i) => [r, i % 6])) as Record<Role, number>;
  const packed = packRoleAffinities(input);
  assert.ok(Number.isSafeInteger(packed) && packed >= 0);
  const unpacked = unpackRoleAffinities(packed);
  for (const r of ROLES) {
    assert.equal(unpacked[r], input[r], `role ${r} round-trip mismatch`);
  }
});

// ---------------------------------------------------------------------------
// 3. Wave 2 & existing indoor spots + Regular Stamps + Karaoke + Piano
// ---------------------------------------------------------------------------

test('9. 실내 스팟 자동 활성화: 장소 미등록 시 0개, Wave 2 등록 시 실제 좌표로 자동 활성', async () => {
  const rigEmpty = await createRig({ registerAllPlaces: false });
  assert.equal(npcInteractionsOf(rigEmpty.s)!.indoor.resolvedSpots().length, 0);
  rigEmpty.mod.dispose();

  const rigFull = await createRig({ registerAllPlaces: true });
  const ids = new Set(npcInteractionsOf(rigFull.s)!.indoor.resolvedSpots().map((q) => q.id));
  for (const expected of [
    'ni:hospital.kiosk',
    'ni:hospital.pharmacy',
    'ni:beophu_cafe.order',
    'ni:beophu_cafe.seat',
    'ni:beophu_diner.order',
    'ni:beophu_diner.seat',
    'ni:chamsari_karaoke.booth',
    'ni:anam_bakery.book',
    'ni:anam_bakery.bread',
    'ni:shop_cu.order',
    'ni:shop_waffle.order',
    'ni:shop_bunsik.order',
    'ni:central_library.major_shelf',
    'ni:science_library.major_shelf',
    'ni:hana_square.major_shelf',
    'ni:sk_future.major_shelf',
    'ni:jeonggyeong.major_shelf',
  ]) {
    assert.ok(ids.has(expected), `missing resolved indoor spot ${expected}`);
  }
  rigFull.mod.dispose();
});

test('10. 안암병원 아트리움 키오스크 건강검진 체크 & 고대약국 ₩2,500 완충 + 60초 보호막 피해 흡수', async () => {
  const rig = await createRig({ registerAllPlaces: true, money: 5000 });
  const ctrl = npcInteractionsOf(rig.s)!;
  const y = rig.s.world.terrainHeight(0, 0);
  rig.setPlayer(0, y, 0, 55);

  // Atrium lobby checkup kiosk
  const kioskRes = ctrl.indoor.interactSpot('ni:hospital.kiosk');
  assert.equal(kioskRes.ok, true);
  assert.match(ctrl.indoor.activeCard?.title ?? '', /건강검진/);
  assert.equal(rig.s.entities.get(rig.s.entities.playerId)!.health, 70);

  // Pharmacy counter: ₩2,500 -> full HP + full stamina + 60s shield
  const pharmRes = ctrl.indoor.interactSpot('ni:hospital.pharmacy');
  assert.equal(pharmRes.ok, true);
  assert.equal(pharmRes.pricePaid, 2500);
  assert.equal(rig.s.hud.money, 2500);
  assert.equal(rig.s.entities.get(rig.s.entities.playerId)!.health, 100);
  assert.equal(ctrl.indoor.shieldS, PHARMACY_SHIELD_S);

  // Simulate player taking 30 damage while shield is active -> shield absorbs it!
  rig.s.entities.mutate(rig.s.entities.playerId, 'physics', (e) => { e.health = 70; });
  rig.s.events.emit('entity.damaged', { target: rig.s.entities.playerId, source: null, amount: 30, cause: 'melee' });
  rig.step();
  assert.equal(rig.s.entities.get(rig.s.entities.playerId)!.health, 100);
  assert.match(rig.s.hud.gauge?.label ?? '', /약국 보호막/);
  rig.mod.dispose();
});

test('11. 법후 카페·백반식당 주문 + 테이블 착석 회복 작동', async () => {
  const rig = await createRig({ registerAllPlaces: true, money: 15000 });
  const ctrl = npcInteractionsOf(rig.s)!;
  const y = rig.s.world.terrainHeight(0, 0);
  rig.setPlayer(0, y, 0, 40);

  assert.equal(ctrl.indoor.interactSpot('ni:beophu_cafe.order').ok, true);
  assert.equal(rig.s.entities.get(rig.s.entities.playerId)!.health, 55);
  assert.equal(ctrl.regular.stampsOf('beophu_cafe'), 1);

  assert.equal(ctrl.indoor.interactSpot('ni:beophu_cafe.seat').ok, true);
  assert.equal(rig.s.entities.get(rig.s.entities.playerId)!.health, 80);

  rig.setPlayer(0, y, 0, 35);
  assert.equal(ctrl.indoor.interactSpot('ni:beophu_diner.seat').ok, true);
  assert.equal(rig.s.entities.get(rig.s.entities.playerId)!.health, 65);

  const dinerOrder = ctrl.indoor.interactSpot('ni:beophu_diner.order');
  assert.equal(dinerOrder.ok, true);
  assert.equal(dinerOrder.pricePaid, 6000);
  assert.equal(rig.s.entities.get(rig.s.entities.playerId)!.health, 100);
  assert.equal(ctrl.regular.stampsOf('beophu_diner'), 1);
  rig.mod.dispose();
});

test('12. 안암앞 코인노래연습장 ₩500 6박자 타이밍 판정(PERFECT/GOOD/MISS), 스트레스 버프 및 점수 영속 기록', async () => {
  const rig = await createRig({ registerAllPlaces: true, money: 3000 });
  const ctrl = npcInteractionsOf(rig.s)!;
  const y = rig.s.world.terrainHeight(0, 0);
  rig.setPlayer(0, y, 0, 60);

  const start = ctrl.indoor.interactSpot('ni:chamsari_karaoke.booth');
  assert.equal(start.ok, true);
  assert.equal(start.pricePaid, 500);
  assert.equal(ctrl.indoor.isKaraokeActive, true);

  // Beat 0: center (~0.425s) -> PERFECT
  rig.step(0.425, 1);
  assert.equal(ctrl.indoor.hitKaraokeBeat(), 'perfect');

  // Beat 1: slightly off center (+0.18s from center = 1.455s) -> GOOD
  rig.step(KARAOKE_BEAT_DURATION_S + 0.18, 1);
  assert.equal(ctrl.indoor.hitKaraokeBeat(), 'good');

  // Beat 2: very early (0.05s into beat = 1.75s) -> MISS
  rig.step(0.30, 1);
  assert.equal(ctrl.indoor.hitKaraokeBeat(), 'miss');

  // Finish remaining beats cleanly on center -> PERFECT for beats 3, 4, 5
  for (let b = 3; b < KARAOKE_BEATS; b++) {
    const target = (b + 0.5) * KARAOKE_BEAT_DURATION_S;
    const now = b * KARAOKE_BEAT_DURATION_S;
    const snap = ctrl.indoor.karaokeState();
    const curElapsed = snap.beatIndex * KARAOKE_BEAT_DURATION_S + snap.beatPhase * KARAOKE_BEAT_DURATION_S;
    const delta = Math.max(0.05, target - curElapsed);
    rig.step(delta, 1);
    if (ctrl.indoor.isKaraokeActive) {
      assert.equal(ctrl.indoor.hitKaraokeBeat(), 'perfect', `beat ${b} should be perfect (now=${now})`);
    }
  }

  // Advance past end of 6th beat
  rig.step(0.6, 2);
  assert.equal(ctrl.indoor.isKaraokeActive, false);
  const snap = ctrl.indoor.snapshot();
  // 4 perfect (80) + 1 good (12) + 1 miss (0) = 92 / 120 = 77점
  assert.equal(snap.karaokeBest, 77);
  assert.equal(snap.karaokePlays, 1);
  assert.ok(snap.stressReliefS > 80);
  assert.equal(rig.s.entities.get(rig.s.entities.playerId)!.health, 90);
  assert.equal(ctrl.regular.stampsOf('chamsari_karaoke'), 1);

  const saved = rig.save.peek()!;
  assert.equal(saved.progress[KARAOKE_BEST_SAVE_KEY], 77);
  assert.equal(saved.progress[KARAOKE_PLAYS_SAVE_KEY], 1);
  assert.equal(loadSave(rig.save as never).status, 'loaded');
  rig.mod.dispose();
});

test('13. 안암책빵 오늘의 책 한 구절(집중 버프) & 갓 구운 빵 구매 회복', async () => {
  const rig = await createRig({ registerAllPlaces: true, money: 5000 });
  const ctrl = npcInteractionsOf(rig.s)!;
  const y = rig.s.world.terrainHeight(0, 0);
  rig.setPlayer(0, y, 0, 40);

  const bookRes = ctrl.indoor.interactSpot('ni:anam_bakery.book');
  assert.equal(bookRes.ok, true);
  assert.match(ctrl.indoor.activeCard?.title ?? '', /오늘의 책 한 구절/);
  assert.ok(ctrl.indoor.focusS >= 60);

  const breadRes = ctrl.indoor.interactSpot('ni:anam_bakery.bread');
  assert.equal(breadRes.ok, true);
  assert.equal(breadRes.pricePaid, 3000);
  assert.equal(rig.s.entities.get(rig.s.entities.playerId)!.health, 90);
  assert.equal(ctrl.regular.stampsOf('anam_bakery'), 1);
  rig.mod.dispose();
});

test('14. 단골 스탬프 3회 방문 승급 + 20% 할인 + 사장님 단골 환영 대사 + SaveV1.progress["shop.stamps"] 영속성', async () => {
  const rig = await createRig({ registerAllPlaces: true, money: 20000 });
  const ctrl = npcInteractionsOf(rig.s)!;

  // Visits 1, 2, 3 at full price ₩2,500
  const v1 = ctrl.indoor.interactSpot('ni:beophu_cafe.order');
  assert.equal(v1.pricePaid, 2500);
  assert.equal(v1.regular, false);

  const v2 = ctrl.indoor.interactSpot('ni:beophu_cafe.order');
  assert.equal(v2.pricePaid, 2500);
  assert.equal(v2.regular, false);

  const v3 = ctrl.indoor.interactSpot('ni:beophu_cafe.order');
  assert.equal(v3.pricePaid, 2500);
  assert.equal(v3.regular, true);
  assert.equal(ctrl.regular.isRegular('beophu_cafe'), true);

  // Visit 4: 20% discount -> ₩2,000!
  const v4 = ctrl.indoor.interactSpot('ni:beophu_cafe.order');
  assert.equal(v4.pricePaid, 2000);
  assert.equal(ctrl.regular.stampsOf('beophu_cafe'), 4);

  // Verify SaveV1.progress['shop.stamps'] persistence and owner welcome dialogue
  const saved = rig.save.peek()!;
  assert.equal(saved.progress[SHOP_STAMPS_SAVE_KEY], 4);
  assert.equal(saved.progress['shop.stamps.beophu_cafe'], 4);
  assert.equal(loadSave(rig.save as never).status, 'loaded');

  const book2 = new RegularBook();
  book2.loadFromProgress(saved.progress);
  assert.equal(book2.isRegular('beophu_cafe'), true);
  assert.equal(book2.priceFor(2500, 'beophu_cafe'), 2000);
  const visit5 = book2.recordVisit('beophu_cafe');
  assert.match(visit5.ownerLine, /단골|20%/);
  rig.mod.dispose();
});

test('15. 도서관·하나스퀘어·SK미래관·정경관 전공서적 서가 지식 카드 및 집중 버프', async () => {
  const rig = await createRig({ registerAllPlaces: true });
  const ctrl = npcInteractionsOf(rig.s)!;

  for (const id of [
    'ni:central_library.major_shelf',
    'ni:science_library.major_shelf',
    'ni:hana_square.major_shelf',
    'ni:sk_future.major_shelf',
    'ni:jeonggyeong.major_shelf',
  ]) {
    const res = ctrl.indoor.interactSpot(id);
    assert.equal(res.ok, true, `${id} failed`);
    assert.ok(ctrl.indoor.activeCard !== null);
    assert.ok(ctrl.indoor.activeCard!.body.length > 12);
    assert.ok(ctrl.indoor.focusS >= 60);
  }
  rig.mod.dispose();
});

test('16. 그랜드피아노 연주 시 주변 12m NPC 멈춤·고개 끄덕임·박수 말풍선 반응 (12m 초과 제외 및 sim 반환)', async () => {
  const rig = await createRig({ registerAllPlaces: true });
  const ctrl = npcInteractionsOf(rig.s)!;
  const y = rig.s.world.terrainHeight(0, 0);
  rig.setPlayer(0, y, 0);

  // One script ped at 5m, one sim ped at 8m, one ped outside 12m (16m)
  const nearScript = rig.s.entities.spawn(EntityKind.Ped, {
    authority: 'script',
    archetype: 'studentA',
    position: { x: 5, y, z: 0 },
  });
  const nearSim = makeEntityId(EntityKind.Ped, 1, 77);
  rig.s.entities.adopt(nearSim, {
    authority: 'sim',
    archetype: 'studentB',
    position: { x: 0, y, z: 8 },
  });
  const farPed = rig.s.entities.spawn(EntityKind.Ped, {
    authority: 'script',
    archetype: 'studentC',
    position: { x: PIANO_REACT_RADIUS_M + 4, y, z: 0 },
  });

  // Trigger grand piano audio cue
  cue('piano', 0);
  rig.step(0.1, 1);

  const reacting = ctrl.indoor.snapshot().pianoReactingIds;
  assert.ok(reacting.includes(nearScript));
  assert.ok(reacting.includes(nearSim));
  assert.ok(!reacting.includes(farPed));
  assert.ok(rig.simTaken.has(nearSim));
  assert.ok(ctrl.panel.listBubbles().some((b) => b.tag === 'piano' && b.entityId === nearScript));

  // Wait past reaction duration (~4.5s) -> sim ped released back to 'sim'
  rig.step(0.5, 11);
  assert.equal(ctrl.indoor.snapshot().pianoReactingIds.length, 0);
  assert.ok(rig.simReleased.has(nearSim));
  assert.equal(rig.s.entities.get(nearSim)!.authority, 'sim');
  rig.mod.dispose();
});

// ---------------------------------------------------------------------------
// 4. Guards, CSS isolation, KaraokeSynth NaN safety & dispose cleanup
// ---------------------------------------------------------------------------

test('17. 미션 중 / 차량 탑승 중 / 실내 프롭 인접 시 NPC 1:1 E키 대화 가드 작동', async () => {
  const rig = await createRig({ withGame: true, registerAllPlaces: true, money: 8000 });
  const ctrl = npcInteractionsOf(rig.s)!;
  // Place player at a clean spot away from fixed mission/eat start markers
  const px = 120;
  const pz = -120;
  const y = rig.s.world.terrainHeight(px, pz);
  rig.setPlayer(px, y, pz);

  const ped = rig.s.entities.spawn(EntityKind.Ped, {
    authority: 'script',
    archetype: 'studentA',
    position: { x: px + 1.5, y, z: pz },
  });
  rig.step();
  assert.equal(ctrl.talk.nearestCandidate?.id, ped);

  // Case 0: Active mission/opening -> suppresses NPC talk & closes open talk
  ctrl.talk.openTalk(ped);
  assert.ok(ctrl.talk.activeSession !== null);
  rig.game!.g.missions.opening = { state: 'active', step: 0, best: null };
  rig.step();
  assert.equal(ctrl.isFree, false);
  assert.equal(ctrl.talk.activeSession, null);
  assert.equal(ctrl.talk.nearestCandidate, null);
  rig.game!.g.missions.opening = { state: 'done', step: 0, best: 1 };
  rig.game!.opening.reset();
  rig.game!.missions.clear();
  rig.setPlayer(px, y, pz);
  rig.s.entities.mutate(rig.s.entities.playerId, 'physics', (e) => { e.vehicle = null; });
  rig.step(0.6, 1);
  assert.equal(ctrl.isFree, true);
  assert.equal(ctrl.talk.snapshot().candidate?.id, ped);

  // Case A: Vehicle parked nearby -> suppresses NPC talk
  const car = rig.s.entities.spawn(EntityKind.Vehicle, {
    authority: 'physics',
    archetype: 'scooter',
    position: { x: px + 2.0, y, z: pz },
  });
  rig.step();
  assert.equal(ctrl.talk.snapshot().candidate, null);
  rig.s.entities.despawn(car);
  rig.step();
  assert.equal(ctrl.talk.snapshot().candidate?.id, ped);

  // Case B: Open talk, then enter a vehicle -> session auto-closes
  ctrl.talk.openTalk(ped);
  assert.ok(ctrl.talk.activeSession !== null);
  rig.s.entities.mutate(rig.s.entities.playerId, 'physics', (e) => { e.vehicle = ped; });
  rig.step();
  assert.equal(ctrl.talk.activeSession, null);
  rig.s.entities.mutate(rig.s.entities.playerId, 'physics', (e) => { e.vehicle = null; });

  // Case C: Stand right on an indoor prop (hospital kiosk) with a ped beside player -> indoor prop wins
  const kiosk = ctrl.indoor.resolvedSpots().find((q) => q.id === 'ni:hospital.kiosk')!;
  rig.setPlayer(kiosk.x, kiosk.y, kiosk.z);
  rig.s.entities.mutate(ped, 'script', (e) => { e.position = { x: kiosk.x + 1.2, y: kiosk.y, z: kiosk.z }; });
  rig.step(0.6, 1);
  assert.equal(ctrl.talk.nearestCandidate, null);

  // Case D: HUD screen switches away from 'playing' -> not free
  rig.setPlayer(px, y, pz);
  rig.s.entities.mutate(ped, 'script', (e) => { e.position = { x: px + 1.2, y, z: pz }; });
  rig.s.hud.screen = 'paused';
  rig.step();
  assert.equal(ctrl.isFree, false);
  assert.equal(ctrl.talk.nearestCandidate, null);
  rig.mod.dispose();
});

test('18. KaraokeSynth Web Audio AudioParam NaN/비양수 방어 및 PANEL_CSS :where(.ni-root) 스코프 격리', () => {
  const scheduled: number[] = [];
  const fakeParam = {
    setValueAtTime(v: number, t: number) {
      assert.ok(Number.isFinite(v) && Number.isFinite(t) && t >= 0);
      scheduled.push(v);
    },
    exponentialRampToValueAtTime(v: number, t: number) {
      assert.ok(Number.isFinite(v) && v > 0 && Number.isFinite(t) && t >= 0);
      scheduled.push(v);
    },
  };
  const fakeCtx = {
    currentTime: NaN,
    sampleRate: 48000,
    state: 'running' as AudioContextState,
    destination: {} as AudioDestinationNode,
    async resume() {},
    async close() {},
    createOscillator: () => ({ type: 'triangle', frequency: fakeParam, connect() {}, start() {}, stop() {} }),
    createGain: () => ({ gain: fakeParam, connect() {} }),
    createBiquadFilter: () => ({}),
    createBuffer: () => ({}),
    createBufferSource: () => ({}),
  };
  const synth = new KaraokeSynth(fakeCtx as never);
  synth.note(NaN, -5, 0);
  synth.grade('perfect');
  synth.grade('miss');
  assert.ok(scheduled.length >= 12);
  synth.dispose();

  // Every selector line in PANEL_CSS must be scoped under :where(.ni-root)
  const rules = PANEL_CSS.split('\n').filter((l) => l.includes('{'));
  assert.ok(rules.length >= 15);
  for (const r of rules) {
    assert.ok(r.trim().startsWith(':where(.ni-root)'), `unscoped CSS rule: ${r}`);
  }
});

test('19. dispose() 및 reset() 정리: 세션·말풍선·대여 NPC·큐 리스너·컨트롤러 완전 해제', async () => {
  const rig = await createRig({ registerAllPlaces: true, money: 5000 });
  const ctrl = npcInteractionsOf(rig.s)!;
  const y = rig.s.world.terrainHeight(0, 0);
  rig.setPlayer(0, y, 0);

  const simPed = makeEntityId(EntityKind.Ped, 1, 91);
  rig.s.entities.adopt(simPed, { authority: 'sim', archetype: 'studentA', position: { x: 1.5, y, z: 0 } });
  rig.step();

  ctrl.talk.openTalk(simPed);
  rig.step();
  assert.ok(rig.simTaken.has(simPed));
  assert.ok(ctrl.panel.bubbleCount > 0);

  // reset() clears active state & releases borrowed sim ped
  rig.mod.reset?.(99);
  assert.equal(ctrl.talk.activeSession, null);
  assert.equal(ctrl.panel.bubbleCount, 0);
  assert.ok(rig.simReleased.has(simPed));

  // dispose() detaches controller and cue listeners
  rig.mod.dispose();
  assert.equal(npcInteractionsOf(rig.s), null);

  // Subsequent piano cue must not crash or react after dispose
  cue('piano', 1);
  assert.equal(ctrl.indoor.snapshot().pianoReactingIds.length, 0);
});

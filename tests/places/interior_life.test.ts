import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Mesh, PerspectiveCamera, Scene } from 'three/webgpu';
import type { EnvironmentPort, Weather } from '../../src/contracts/environment.ts';
import type { Services } from '../../src/contracts/loop.ts';
import {
  ACTIVATION_RADIUS,
  MAX_DRAW_CALLS,
  MIN_PASSAGE_CLEARANCE,
  MODULE_NAME,
  STATIC_BOARD_SPECS,
  buildInteriorCatalog,
  computeHospitalQueueState,
  createInteriorLife,
  createModule,
  zoneDistanceXZ,
} from '../../src/places/interior_life/module.ts';
import {
  pointInAnyRing2D,
  propCornersXZ,
  propDistanceToPathXZ,
  propDistanceToPointXZ,
} from '../../src/places/interior_life/catalog.ts';
import type { InteriorCategory, StaticBoardId } from '../../src/places/interior_life/catalog.ts';
import {
  HospitalQueueBoardTexture,
  STATIC_ATLAS_COLS,
  STATIC_ATLAS_ROWS,
  createStaticInteriorAtlas,
  staticBoardUvRect,
} from '../../src/places/interior_life/textures.ts';

const ROOT_URL = new URL('../../', import.meta.url);
const ROOT_DIR = ROOT_URL.pathname;

interface MutableEnv extends EnvironmentPort {
  clockMinutes: number;
  night: number;
  weather: Weather;
  rain: number;
  wetness: number;
}

function createHarness(startX = 900, startZ = 900, initialClock = 14 * 60) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 4000);
  camera.position.set(startX, 10, startZ);

  const env: MutableEnv = {
    clockMinutes: initialClock,
    sunDirection: { x: 0.3, y: 0.8, z: 0.4 },
    night: 0,
    weather: 'clear',
    rain: 0,
    wetness: 0,
    timeScale: 1,
    setClock(m: number) {
      env.clockMinutes = ((m % 1440) + 1440) % 1440;
    },
    setWeather(w: Weather) {
      env.weather = w;
      env.rain = w === 'rain' ? 1 : 0;
      env.wetness = env.rain;
    },
  };

  let physicsCalls = 0;
  const physicsProxy = new Proxy(
    {},
    {
      get() {
        physicsCalls++;
        return () => {
          physicsCalls++;
        };
      },
    },
  );

  const services = {
    scene,
    camera,
    environment: env,
    physics: physicsProxy,
  } as unknown as Services;

  return {
    services,
    scene,
    camera,
    env,
    get physicsCalls() {
      return physicsCalls;
    },
  };
}

test('1. module registers cleanly as interior_life with zero physics colliders', async () => {
  const h = createHarness();
  const mod = createModule(h.services);
  assert.equal(mod.name, MODULE_NAME);
  assert.equal(mod.name, 'interior_life');
  await mod.init();

  const root = h.scene.getObjectByName('interior_life');
  assert.ok(root, 'interior_life root group must be attached to scene');
  assert.equal(h.physicsCalls, 0, 'interior_life must create zero physics colliders');

  mod.dispose();
});

test('2. catalog covers all required Korea Univ & Anam interior categories and Korean copy', () => {
  const zones = buildInteriorCatalog();
  assert.ok(zones.length >= 14, `expected at least 14 interior zones, got ${zones.length}`);

  const categories = new Set<InteriorCategory>(zones.map((z) => z.category));
  const required: InteriorCategory[] = [
    'cafe',
    'diner',
    'convenience',
    'karaoke',
    'bakery',
    'hospital',
    'pharmacy',
    'library',
  ];
  for (const cat of required) {
    assert.ok(categories.has(cat), `missing required interior category: ${cat}`);
  }

  // Verify required Korean signage text specs
  assert.ok(STATIC_BOARD_SPECS.cafe_menu.headline.includes('아메리카노 3,500'));
  assert.ok(STATIC_BOARD_SPECS.cafe_menu.headline.includes('고대라떼 4,500'));
  assert.ok(STATIC_BOARD_SPECS.cafe_menu.headline.includes('바스크치즈케이크'));

  assert.ok(STATIC_BOARD_SPECS.diner_menu.headline.includes('제육덮밥 8,000'));
  assert.ok(STATIC_BOARD_SPECS.diner_menu.headline.includes('김치찌개 8,500'));
  assert.ok(STATIC_BOARD_SPECS.diner_menu.headline.includes('공기밥 추가 1,000'));

  assert.ok(STATIC_BOARD_SPECS.cu_promo.headline.includes('1+1 에너지드링크'));
  assert.ok(STATIC_BOARD_SPECS.karaoke_price.headline.includes('2곡 500원'));
  assert.ok(STATIC_BOARD_SPECS.karaoke_price.headline.includes('5곡 1,000원'));
  assert.ok(STATIC_BOARD_SPECS.bakery_board.headline.includes('오늘의 소금빵'));
  assert.ok(STATIC_BOARD_SPECS.bakery_board.headline.includes('고대크림빵'));
  assert.ok(STATIC_BOARD_SPECS.pharmacy_guide.title.includes('조제'));
  assert.ok(STATIC_BOARD_SPECS.library_seats.title.includes('열람실 좌석 현황'));
});

test('3. spatial safety: every prop center and all 4 XZ footprint corners lie inside real indoor floor polygons', () => {
  const zones = buildInteriorCatalog();
  let checkedProps = 0;

  for (const zone of zones) {
    assert.ok(zone.floorRings.length > 0, `${zone.id} must have indoor floor rings`);
    for (const prop of zone.props) {
      checkedProps++;
      assert.ok(
        pointInAnyRing2D(prop.worldX, prop.worldZ, zone.floorRings),
        `prop ${prop.id} center (${prop.worldX.toFixed(2)}, ${prop.worldZ.toFixed(2)}) outside ${zone.id} floor rings`,
      );
      const corners = propCornersXZ(prop);
      for (let i = 0; i < corners.length; i++) {
        const [cx, cz] = corners[i]!;
        assert.ok(
          pointInAnyRing2D(cx, cz, zone.floorRings),
          `prop ${prop.id} corner ${i} (${cx.toFixed(2)}, ${cz.toFixed(2)}) outside ${zone.id} floor rings`,
        );
      }
    }
  }
  assert.ok(checkedProps >= 30, `expected >= 30 interior props, checked ${checkedProps}`);
});

test('4. vertical bounds: every prop sits strictly between floorY and ceilingY', () => {
  const zones = buildInteriorCatalog();
  for (const zone of zones) {
    for (const prop of zone.props) {
      assert.ok(
        prop.minY >= zone.floorY - 1e-4,
        `prop ${prop.id} minY=${prop.minY.toFixed(3)} dips below floorY=${zone.floorY.toFixed(3)}`,
      );
      assert.ok(
        prop.maxY <= zone.ceilingY - 0.03,
        `prop ${prop.id} maxY=${prop.maxY.toFixed(3)} clips ceilingY=${zone.ceilingY.toFixed(3)}`,
      );
      if (prop.overhead) {
        assert.ok(
          prop.minY >= zone.floorY + 2.0,
          `overhead prop ${prop.id} minY=${prop.minY.toFixed(3)} must clear >= 2.0m headroom above floorY=${zone.floorY.toFixed(3)}`,
        );
      }
    }
  }
});

test('5. doorway safety: every prop maintains >= 1.8m clearance from every door opening', () => {
  const zones = buildInteriorCatalog();
  for (const zone of zones) {
    assert.ok(zone.doorPoints.length > 0, `${zone.id} must declare door positions`);
    for (const prop of zone.props) {
      for (const [dx, dz] of zone.doorPoints) {
        const dist = propDistanceToPointXZ(prop, dx, dz);
        assert.ok(
          dist >= MIN_PASSAGE_CLEARANCE,
          `prop ${prop.id} is only ${dist.toFixed(2)}m from door (${dx.toFixed(2)}, ${dz.toFixed(2)}) in ${zone.id} (must be >= ${MIN_PASSAGE_CLEARANCE}m)`,
        );
      }
    }
  }
});

test('6. walking corridor safety: non-overhead props preserve >= 1.8m clearance from indoor walk paths', () => {
  const zones = buildInteriorCatalog();
  for (const zone of zones) {
    assert.ok(zone.walkPaths.length > 0, `${zone.id} must declare walk paths`);
    for (const prop of zone.props) {
      if (prop.overhead) continue;
      for (const path of zone.walkPaths) {
        const dist = propDistanceToPathXZ(prop, path);
        assert.ok(
          dist >= MIN_PASSAGE_CLEARANCE,
          `prop ${prop.id} in ${zone.id} is ${dist.toFixed(2)}m from walking path (must be >= ${MIN_PASSAGE_CLEARANCE}m)`,
        );
      }
    }
  }
});

test('7. signage orientation: every board and display faces into its room toward the interior', () => {
  const zones = buildInteriorCatalog();
  for (const zone of zones) {
    for (const prop of zone.props) {
      if (prop.kind !== 'board' && prop.kind !== 'hospital_queue') continue;
      // Normal must be unit-length and step 0.35m in front of the board must stay inside the room!
      const nLen = Math.hypot(prop.normalX, prop.normalZ);
      assert.ok(Math.abs(nLen - 1) < 1e-4, `prop ${prop.id} normal not normalized`);
      const frontX = prop.worldX + prop.normalX * 0.35;
      const frontZ = prop.worldZ + prop.normalZ * 0.35;
      assert.ok(
        pointInAnyRing2D(frontX, frontZ, zone.floorRings),
        `board ${prop.id} appears to face into wall rather than interior of ${zone.id}`,
      );
    }
  }
});

test('8. total GPU draw calls strictly <= 8, PointLight === 0, and castShadow === false everywhere', async () => {
  const h = createHarness();
  const mod = createInteriorLife(h.services);
  await mod.init();
  const sys = mod.system!;

  const totalDraws = sys.totalDrawCalls();
  assert.ok(totalDraws > 0 && totalDraws <= MAX_DRAW_CALLS, `totalDrawCalls=${totalDraws} must be in 1..${MAX_DRAW_CALLS}`);
  assert.equal(sys.pointLightCount(), 0, 'interior_life must create zero PointLights');
  assert.equal(sys.shadowCasterCount(), 0, 'interior_life must set castShadow=false on every mesh');

  sys.root.traverse((o) => {
    assert.equal((o as { isPointLight?: boolean }).isPointLight, undefined, 'no PointLight allowed');
    if (o instanceof Mesh) {
      assert.equal(o.castShadow, false, `mesh ${o.name} must have castShadow=false`);
    }
  });

  mod.dispose();
});

test('9. 28m culling: completely hidden (0 visible draw calls) when outside 28m of all interiors', async () => {
  const h = createHarness(900, 900);
  const mod = createInteriorLife(h.services);
  await mod.init();
  const sys = mod.system!;

  assert.equal(ACTIVATION_RADIUS, 28);
  assert.equal(sys.activeZoneIds().length, 0, 'no zone should be active at (900, 900)');
  assert.equal(sys.visibleDrawCalls(), 0, 'outside 28m must render 0 visible draw calls');

  sys.root.traverse((o) => {
    if (o instanceof Mesh) {
      assert.equal(o.visible, false, `mesh ${o.name} must be hidden outside 28m`);
      if (o instanceof InstancedMesh) {
        assert.equal(o.count, 0, `InstancedMesh ${o.name} count must be 0 outside 28m`);
      }
    }
  });

  mod.dispose();
});

test('10. 28m activation: entering each zone activates it and leaving beyond 28m returns to 0 draw calls', async () => {
  const h = createHarness(900, 900);
  const mod = createInteriorLife(h.services);
  await mod.init();
  const sys = mod.system!;

  for (const zone of sys.zones) {
    h.camera.position.set(zone.centerX, zone.centerY, zone.centerZ);
    mod.frame!.stream!({ frameDt: 1 / 60, alpha: 1, tick: 1 });

    const active = sys.activeZoneIds();
    assert.ok(active.includes(zone.id), `zone ${zone.id} should activate when player is at its center`);
    assert.ok(sys.visibleDrawCalls() > 0, `zone ${zone.id} should render > 0 draw calls when inside`);
    assert.ok(sys.visibleDrawCalls() <= MAX_DRAW_CALLS, `visibleDrawCalls must remain <= ${MAX_DRAW_CALLS}`);
  }

  // Move far away again -> must immediately drop back to 0 draw calls
  h.camera.position.set(-1500, 10, -1500);
  mod.frame!.stream!({ frameDt: 1 / 60, alpha: 1, tick: 2 });
  assert.equal(sys.activeZoneIds().length, 0);
  assert.equal(sys.visibleDrawCalls(), 0);

  mod.dispose();
});

test('11. exact 28m boundary threshold: active at <= 27.5m and hidden at >= 28.5m', async () => {
  const h = createHarness(900, 900);
  const mod = createInteriorLife(h.services);
  await mod.init();
  const sys = mod.system!;

  // Pick an isolated zone (beophu_cafe is far from all other zones)
  const cafe = sys.zones.find((z) => z.id === 'beophu_cafe')!;
  assert.ok(cafe);

  // Move strictly east of cafe.maxX to measure exact distance from polygon boundary
  let probeX = cafe.maxX + 20;
  const probeZ = cafe.centerZ;
  // Binary search exact 28m point along +X ray from cafe
  let lo = cafe.maxX;
  let hi = cafe.maxX + 50;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) * 0.5;
    if (zoneDistanceXZ(cafe, mid, probeZ) < ACTIVATION_RADIUS) lo = mid;
    else hi = mid;
  }
  const edgeX = (lo + hi) * 0.5;

  // Just inside 28m (edgeX - 0.5m) -> active
  probeX = edgeX - 0.5;
  sys.updateStream(probeX, probeZ);
  assert.ok(sys.activeZoneIds().includes('beophu_cafe'), 'must be active at ~27.5m');
  assert.ok(sys.visibleDrawCalls() > 0);

  // Just outside 28m (edgeX + 0.5m) -> hidden (0 draw calls)
  probeX = edgeX + 0.5;
  sys.updateStream(probeX, probeZ);
  assert.ok(!sys.activeZoneIds().includes('beophu_cafe'), 'must be culled at ~28.5m');
  assert.equal(sys.visibleDrawCalls(), 0);

  mod.dispose();
});

test('12. hospital digital queue board updates smoothly & deterministically from environment.clockMinutes', async () => {
  // Pure function checks across outpatient & evening/ER hours
  const sMorning = computeHospitalQueueState(9 * 60 + 0); // 09:00
  const sMidday = computeHospitalQueueState(12 * 60 + 30); // 12:30
  const sAfternoon = computeHospitalQueueState(16 * 60 + 0); // 16:00
  const sNight = computeHospitalQueueState(21 * 60 + 15); // 21:15

  assert.equal(sMorning.mode, 'outpatient');
  assert.equal(sMidday.mode, 'outpatient');
  assert.equal(sAfternoon.mode, 'outpatient');
  assert.equal(sNight.mode, 'evening_er');

  assert.equal(sMorning.timeLabel, '09:00');
  assert.equal(sNight.timeLabel, '21:15');
  assert.ok(sMidday.receptionNumber > sMorning.receptionNumber, 'queue number must progress from morning to midday');
  assert.ok(sAfternoon.receptionNumber > sMidday.receptionNumber, 'queue number must progress from midday to afternoon');
  assert.ok(sMorning.receptionTicket.startsWith('A-'));
  assert.ok(sNight.receptionTicket.startsWith('E-'));

  // Live module integration: redraws only when hospital_atrium is active within 28m
  const h = createHarness(900, 900, 10 * 60);
  const mod = createInteriorLife(h.services);
  await mod.init();
  const sys = mod.system!;
  const atrium = sys.zones.find((z) => z.id === 'hospital_atrium')!;
  const initialRedraws = sys.hospitalQueueRedraws;

  // Far away (>28m): advancing clock does NOT trigger canvas redraws
  h.env.setClock(10 * 60 + 10);
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
  assert.equal(sys.hospitalQueueRedraws, initialRedraws, 'must not redraw hospital board when >28m away');

  // Enter hospital atrium (<28m): immediately syncs & redraws
  h.camera.position.set(atrium.centerX, atrium.centerY, atrium.centerZ);
  mod.frame!.stream!({ frameDt: 1 / 60, alpha: 1, tick: 2 });
  const afterEnterRedraws = sys.hospitalQueueRedraws;
  assert.ok(afterEnterRedraws > initialRedraws, 'entering hospital atrium must sync queue display');
  const firstTicket = sys.queueState.receptionTicket;

  // Advance clock by 6 minutes while inside -> ticket advances and triggers redraw
  h.env.setClock(10 * 60 + 16);
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 3 });
  assert.ok(sys.hospitalQueueRedraws > afterEnterRedraws, 'advancing clockMinutes inside hospital must redraw board');
  assert.notEqual(sys.queueState.receptionTicket, firstTicket, 'waiting number must advance with clockMinutes');

  mod.dispose();
});

test('13. karaoke mirrorball spins and neon pulse advances only while inside 28m (0 PointLights)', async () => {
  const h = createHarness(900, 900);
  const mod = createInteriorLife(h.services);
  await mod.init();
  const sys = mod.system!;
  const karaoke = sys.zones.find((z) => z.id === 'chamsari_karaoke')!;

  // Far away -> pulseTime does not advance
  mod.frame!.animate!({ frameDt: 0.1, alpha: 1, tick: 1 });
  assert.equal(sys.currentPulseTime, 0, 'karaoke pulse should stay idle when >28m away');

  // Approach karaoke (<28m)
  h.camera.position.set(karaoke.centerX, karaoke.centerY, karaoke.centerZ);
  mod.frame!.stream!({ frameDt: 1 / 60, alpha: 1, tick: 2 });
  const yawBefore = sys.mirrorballRotationY;
  mod.frame!.animate!({ frameDt: 0.2, alpha: 1, tick: 3 });

  assert.ok(sys.currentPulseTime > 0, 'karaoke pulseTime must advance when active');
  assert.notEqual(sys.mirrorballRotationY, yawBefore, 'mirrorball must rotate smoothly when active');
  assert.equal(sys.pointLightCount(), 0, 'karaoke neon/mirrorball must use 0 PointLights');

  mod.dispose();
});

test('14. night environment factor updates smoothly across day/night transitions', async () => {
  const h = createHarness(900, 900);
  const mod = createInteriorLife(h.services);
  await mod.init();
  const sys = mod.system!;

  assert.equal(sys.nightFactor, 0);
  h.env.night = 0.85;
  mod.frame!.animate!({ frameDt: 1 / 60, alpha: 1, tick: 1 });
  assert.ok(Math.abs(sys.nightFactor - 0.85) < 1e-6);

  mod.dispose();
});

test('15. static signage atlas covers all 8 unique non-overlapping UV cells inside [0, 1]', () => {
  const boardIds = Object.keys(STATIC_BOARD_SPECS) as StaticBoardId[];
  assert.equal(boardIds.length, STATIC_ATLAS_COLS * STATIC_ATLAS_ROWS);

  const seenCells = new Set<number>();
  for (const id of boardIds) {
    const spec = STATIC_BOARD_SPECS[id];
    assert.ok(!seenCells.has(spec.cellIndex), `duplicate atlas cell index ${spec.cellIndex}`);
    seenCells.add(spec.cellIndex);

    const [u0, v0, du, dv] = staticBoardUvRect(id);
    assert.ok(u0 >= 0 && u0 + du <= 1, `UV U out of [0,1] for ${id}`);
    assert.ok(v0 >= 0 && v0 + dv <= 1, `UV V out of [0,1] for ${id}`);
    assert.ok(du > 0.2 && dv > 0.4, `UV cell too small for ${id}`);
  }

  const atlas = createStaticInteriorAtlas();
  assert.ok(atlas, 'static atlas texture must construct cleanly in Node and browser');
  atlas.dispose();

  const live = new HospitalQueueBoardTexture(13 * 60);
  assert.equal(live.update(13 * 60), false, 'same clock minute must not redundantly redraw');
  assert.equal(live.update(13 * 60 + 5), true, 'new clock minute must trigger redraw');
  live.dispose();
});

test('16. dispose() cleanly releases all scene objects and is safely idempotent', async () => {
  const h = createHarness();
  const mod = createInteriorLife(h.services);
  await mod.init();
  const sys = mod.system!;

  const waffle = sys.zones.find((z) => z.id === 'shop_waffle')!;
  sys.updateStream(waffle.centerX, waffle.centerZ);
  assert.ok(sys.visibleDrawCalls() > 0);
  assert.ok(h.scene.getObjectByName('interior_life'));

  mod.dispose();
  assert.equal(mod.system, null);
  assert.equal(sys.isDisposed, true);
  assert.equal(h.scene.getObjectByName('interior_life'), undefined, 'root must be removed from scene');
  assert.equal(sys.totalDrawCalls(), 0, 'all meshes must be detached after dispose');

  // Calling dispose and frame hooks again must be a safe no-op
  assert.doesNotThrow(() => {
    mod.dispose();
    sys.dispose();
    sys.updateStream(waffle.centerX, waffle.centerZ);
    sys.updateAnimate(0.1);
  });
});

test('17. stats() telemetry accurately reports active zones, draw calls, lights, and shadow casters', async () => {
  const h = createHarness(900, 900);
  const mod = createInteriorLife(h.services);
  await mod.init();
  const sys = mod.system!;

  const farStats = sys.stats();
  assert.equal(farStats.zoneCount, sys.zones.length);
  assert.equal(farStats.activeZoneCount, 0);
  assert.equal(farStats.visibleDrawCalls, 0);
  assert.equal(farStats.pointLightCount, 0);
  assert.equal(farStats.shadowCasterCount, 0);
  assert.ok(farStats.totalDrawCalls <= MAX_DRAW_CALLS);
  assert.equal(farStats.disposed, false);

  const bakery = sys.zones.find((z) => z.id === 'anam_bakery')!;
  sys.updateStream(bakery.centerX, bakery.centerZ);
  const nearStats = sys.stats();
  assert.ok(nearStats.activeZoneCount >= 1);
  assert.ok(nearStats.visibleDrawCalls > 0 && nearStats.visibleDrawCalls <= MAX_DRAW_CALLS);

  mod.dispose();
});

test('18. interiorLife is wired into src/app/modules.ts after hospitalDistrict and campusTerraces', () => {
  const modulesText = readFileSync(new URL('src/app/modules.ts', ROOT_URL), 'utf8');
  assert.ok(
    modulesText.includes("import { createModule as interiorLife } from '../places/interior_life/module.ts';"),
    'src/app/modules.ts must import interiorLife from ../places/interior_life/module.ts',
  );
  assert.match(
    modulesText,
    /hospitalDistrict, campusTerraces,(?: \w+,)* interiorLife, actors/,
    'src/app/modules.ts must place interiorLife after campusTerraces and before actors in MODULES',
  );
});

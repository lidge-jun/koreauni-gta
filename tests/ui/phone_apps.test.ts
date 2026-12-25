import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createEntityStore } from '../../src/app/entities.ts';
import { createEventBus } from '../../src/app/events.ts';
import { createRandom } from '../../src/app/random.ts';
import { cue, radioState } from '../../src/audio/cues.ts';
import { EntityKind, type EntityId } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { InputContext } from '../../src/contracts/input.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { Vec3 } from '../../src/contracts/math.ts';
import type { RoadHit, RoadId } from '../../src/contracts/world.ts';
import { settings } from '../../src/ui/settings.ts';
import { PHONE_APPS_CSS } from '../../src/ui/phone_apps/styles.ts';
import {
  AnamCarService,
  DISPATCH_COOLDOWN_S,
  EverytimeFeed,
  FEED_TEMPLATES,
  PhotoModeController,
  REPAIR_COST,
  RadioWidget,
  createModule,
  findDispatchSpot,
  isTypingTarget,
} from '../../src/ui/phone_apps/index.ts';

interface MockEnv {
  s: Services;
  flush: () => void;
  playerId: EntityId;
  teleports: { id: EntityId; p: Vec3; yaw: number }[];
  createdVehicles: { id: EntityId; archetype: string; p: Vec3; yaw: number }[];
  removedBodies: EntityId[];
  setNearestRoad: (hit: RoadHit | null) => void;
  setBuildingBlock: (fn: (x: number, z: number) => boolean) => void;
}

function makeServices(seed = 42): MockEnv {
  const entities = createEntityStore();
  const events = createEventBus((w, e) => {
    throw new Error(`event error in ${w}: ${String(e)}`);
  });
  const rng = createRandom(seed);
  const hud = emptyHud();
  hud.screen = 'playing';
  hud.money = 5000;

  let clockMinutes = 14 * 60 + 20;
  let weather: 'clear' | 'cloudy' | 'rain' = 'clear';
  let timeScale = 1;
  let inputContext: InputContext = 'foot';

  const teleports: MockEnv['teleports'] = [];
  const createdVehicles: MockEnv['createdVehicles'] = [];
  const removedBodies: EntityId[] = [];
  const vehicleCtrls = new Map<EntityId, { teleport: (p: Vec3, yaw: number) => void }>();

  let roadHit: RoadHit | null = {
    roadId: 'r-anam' as RoadId,
    kind: 'secondary',
    name: '안암로',
    segment: 0,
    t: 0.5,
    point: { x: 18, y: 12, z: 6 },
    tangent: { x: 0, y: 0, z: -1 },
    distance: 14,
    width: 9,
    oneway: false,
  };
  let buildingBlock = (_x: number, _z: number): boolean => false;

  const playerId = entities.spawn(EntityKind.Player, {
    authority: 'physics',
    archetype: 'player',
    position: { x: 4, y: 12, z: 6 },
    yaw: 0,
    health: 100,
    maxHealth: 100,
  });

  const camPos = {
    x: 4,
    y: 14,
    z: 11,
    set(x: number, y: number, z: number) {
      this.x = x;
      this.y = y;
      this.z = z;
    },
  };
  const camRot = {
    x: 0,
    y: 0,
    z: 0,
    set(x: number, y: number, z: number) {
      this.x = x;
      this.y = y;
      this.z = z;
    },
  };
  const lookedAt: Vec3 = { x: 0, y: 0, z: 0 };
  const camera = {
    fov: 60,
    position: camPos,
    rotation: camRot,
    lookAt(x: number, y: number, z: number) {
      lookedAt.x = x;
      lookedAt.y = y;
      lookedAt.z = z;
    },
    updateProjectionMatrix() {},
    updateMatrixWorld() {},
    __lookedAt: lookedAt,
  };

  const s = {
    entities,
    events,
    hud,
    camera,
    scene: { userData: {} },
    random: (name: string) => rng.stream(name),
    environment: {
      get clockMinutes() {
        return clockMinutes;
      },
      sunDirection: { x: 0, y: 1, z: 0 },
      get night() {
        return clockMinutes >= 19 * 60 || clockMinutes < 6 * 60 ? 1 : 0;
      },
      get weather() {
        return weather;
      },
      rain: 0,
      wetness: 0,
      get timeScale() {
        return timeScale;
      },
      set timeScale(v: number) {
        timeScale = v;
      },
      setClock(m: number) {
        clockMinutes = ((m % 1440) + 1440) % 1440;
      },
      setWeather(w: 'clear' | 'cloudy' | 'rain') {
        weather = w;
      },
    },
    input: {
      get context() {
        return inputContext;
      },
      setContext(c: InputContext) {
        inputContext = c;
      },
      value: () => 0,
      pressed: () => false,
      released: () => false,
      look: { dx: 0, dy: 0 },
      inject() {},
    },
    world: {
      ground: (_x: number, _z: number) => ({ y: 12, normal: { x: 0, y: 1, z: 0 }, surface: 'asphalt' as const, placeId: null }),
      nearestRoad: () => roadHit,
      buildingAt: (x: number, z: number) => (buildingBlock(x, z) ? ({ id: 'b1' } as never) : null),
      buildingsIn: () => 0,
    },
    places: {
      all: () => [],
      get: () => null,
    },
    physics: {
      createVehicle(id: EntityId, archetype: string, p: Vec3, yaw: number) {
        createdVehicles.push({ id, archetype, p: { ...p }, yaw });
        const ctrl = {
          id,
          speed: 0,
          rpm: 0,
          wheels: [],
          feel: {} as never,
          thrown: null,
          setInput() {},
          teleport(tp: Vec3, tyaw: number) {
            teleports.push({ id, p: { ...tp }, yaw: tyaw });
          },
        };
        vehicleCtrls.set(id, ctrl);
        return ctrl;
      },
      vehicle(id: EntityId) {
        return vehicleCtrls.get(id) ?? null;
      },
      character: () => null,
      remove(id: EntityId) {
        removedBodies.push(id);
        vehicleCtrls.delete(id);
      },
    },
  } as unknown as Services;

  return {
    s,
    flush: () => events.flush(),
    playerId,
    teleports,
    createdVehicles,
    removedBodies,
    setNearestRoad: (hit) => {
      roadHit = hit;
    },
    setBuildingBlock: (fn) => {
      buildingBlock = fn;
    },
  };
}

// ---- 1. Everytime Live Feed Tests ----

test('EverytimeFeed: publishes delayed posts (2-5s) for crash, hydrant, piano, crime, mission, and entity.downed with zero unfilled placeholders', () => {
  const { s, flush, playerId } = makeServices(101);
  const feed = new EverytimeFeed(s);
  const published: string[] = [];
  feed.onPublish = (p) => {
    published.push(p.topic);
  };
  feed.start();

  // Check template integrity first
  for (const [topic, tmpl] of Object.entries(FEED_TEMPLATES)) {
    assert.ok(tmpl.posts.length >= 2, `${topic} needs >= 2 posts`);
    assert.ok(tmpl.comments.length >= 3, `${topic} needs >= 3 comments`);
  }

  // Trigger a car crash near player on 안암로
  const carId = s.entities.spawn(EntityKind.Vehicle, {
    authority: 'physics',
    archetype: 'sedan',
    position: { x: 6, y: 12, z: 6 },
    yaw: 0,
  });
  s.events.emit('vehicle.collided', { vehicle: carId, other: null, impulse: 4200, at: { x: 6, y: 12, z: 6 } });
  flush();

  // Must NOT publish immediately (2-5s delay)
  feed.tick(1.0);
  assert.equal(feed.posts.length, 0);
  assert.equal(feed.pendingCount, 1);

  // Advance past 5s: post appears with resolved place name
  for (let i = 0; i < 60; i++) feed.tick(0.1);
  assert.equal(feed.posts.length, 1);
  assert.equal(feed.posts[0]!.topic, 'crash');
  assert.equal(feed.posts[0]!.place, '안암로');
  assert.ok(!/[{}]/.test(feed.posts[0]!.title + feed.posts[0]!.body));

  // Hydrant burst: vehicle.collided (other: null) + crowd.startled (radius: 12) at same spot
  s.events.emit('vehicle.collided', { vehicle: carId, other: null, impulse: 3200, at: { x: 10, y: 12, z: 6 } });
  s.events.emit('crowd.startled', { at: { x: 10, y: 12, z: 6 }, radius: 12 });
  flush();

  // Piano cue (even without money.changed)
  cue('piano', 0);

  // Crime, mission, entity.downed
  s.events.emit('crime.reported', { kind: 'theft', at: { x: 5, y: 12, z: 6 }, points: 12 });
  s.events.emit('mission.changed', { id: 'deliver-1', state: 'completed', step: 3 });
  s.events.emit('entity.downed', { id: playerId, by: null });
  flush();

  // Advance 25 seconds so all queued posts publish and grow likes + comments
  for (let i = 0; i < 250; i++) feed.tick(0.1);

  assert.ok(published.includes('hydrant'), `expected hydrant in ${published.join(',')}`);
  assert.ok(published.includes('piano'), `expected piano in ${published.join(',')}`);
  assert.ok(published.includes('crime_theft'), `expected crime_theft in ${published.join(',')}`);
  assert.ok(published.includes('mission_done'), `expected mission_done in ${published.join(',')}`);
  assert.ok(published.includes('player_downed'), `expected player_downed in ${published.join(',')}`);

  for (const post of feed.posts) {
    assert.ok(post.likes > 0, `post ${post.topic} should accumulate likes`);
    assert.ok(post.comments.length >= 2, `post ${post.topic} should accumulate anonymous comments`);
    assert.ok(!/[{}]/.test(post.title + post.body + post.comments.map((c) => c.text).join('')));
  }

  // Interactive like toggle, comment, and markAllRead
  const first = feed.posts[0]!;
  const beforeLikes = first.likes;
  assert.equal(feed.toggleLike(first.id), true);
  assert.equal(first.likes, beforeLikes + 1);
  assert.equal(feed.toggleLike(first.id), false);
  assert.equal(first.likes, beforeLikes);

  const added = feed.addUserComment(first.id, '저도 방금 지나갔어요');
  assert.ok(added && added.who === '익명(나)');
  assert.ok(feed.unreadCount > 0);
  feed.markAllRead();
  assert.equal(feed.unreadCount, 0);

  feed.dispose();
  // After dispose, events must not enqueue anything
  s.events.emit('crime.reported', { kind: 'assault', at: { x: 4, y: 12, z: 6 }, points: 10 });
  flush();
  assert.equal(feed.pendingCount, 0);
});

test('EverytimeFeed: deduplicates repeated events within cooldown window', () => {
  const { s, flush } = makeServices(202);
  const feed = new EverytimeFeed(s);
  feed.start();

  const carId = s.entities.spawn(EntityKind.Vehicle, {
    authority: 'physics',
    archetype: 'taxi',
    position: { x: 5, y: 12, z: 6 },
    yaw: 0,
  });

  // Emit 5 consecutive crashes within 1 second
  for (let i = 0; i < 5; i++) {
    s.events.emit('vehicle.collided', { vehicle: carId, other: null, impulse: 5000, at: { x: 5, y: 12, z: 6 } });
    flush();
    feed.tick(0.2);
  }
  assert.equal(feed.pendingCount, 1);

  for (let i = 0; i < 60; i++) feed.tick(0.1);
  assert.equal(feed.posts.length, 1);

  // Another crash before cooldown (22s) expires is still ignored
  s.events.emit('vehicle.collided', { vehicle: carId, other: null, impulse: 5000, at: { x: 5, y: 12, z: 6 } });
  flush();
  assert.equal(feed.pendingCount, 0);

  // After cooldown passes, a new crash is accepted again
  for (let i = 0; i < 200; i++) feed.tick(0.1);
  s.events.emit('vehicle.collided', { vehicle: carId, other: null, impulse: 5000, at: { x: 5, y: 12, z: 6 } });
  flush();
  assert.equal(feed.pendingCount, 1);

  feed.dispose();
});

// ---- 2. Photo Mode Tests ----

test('PhotoModeController: pauses gameplay, orbits/pans/zooms camera, applies time & filter presets, and restores full state on exit', () => {
  const { s } = makeServices(303);
  const mockCanvas = {
    width: 640,
    height: 360,
    style: { filter: '' },
  } as unknown as HTMLCanvasElement;

  const photo = new PhotoModeController(s, mockCanvas);

  // Guard: cannot enter while on title screen
  s.hud.screen = 'title';
  assert.equal(photo.enter(), false);
  assert.equal(photo.active, false);

  // Enter while playing
  s.hud.screen = 'playing';
  const origClock = s.environment.clockMinutes;
  const origTimeScale = s.environment.timeScale;
  const origFov = s.camera.fov;
  const origCamX = s.camera.position.x;

  assert.equal(photo.enter(), true);
  assert.equal(photo.active, true);
  assert.equal(s.hud.screen, 'paused');
  assert.equal(s.environment.timeScale, 0);
  assert.equal(s.input.context, 'menu');

  // Orbit, zoom, and WASD pan
  const startYaw = photo.yaw;
  const startRadius = photo.radius;
  const startTargetX = photo.target.x;
  const startTargetZ = photo.target.z;

  photo.orbit(0.6, 0.3);
  assert.notEqual(photo.yaw, startYaw);
  photo.orbit(0, 10); // pitch clamp check
  assert.ok(photo.pitch <= 1.35 && photo.pitch >= -1.25);

  photo.zoom(0.5);
  assert.ok(photo.radius < startRadius);
  photo.zoom(0.001); // min radius clamp
  assert.ok(photo.radius >= 1.4);
  photo.zoom(1000); // max radius clamp
  assert.ok(photo.radius <= 38);

  photo.setKeyHeld('KeyW', true);
  photo.setKeyHeld('KeyE', true);
  photo.stepStream(0.05);
  photo.setKeyHeld('KeyW', false);
  photo.setKeyHeld('KeyE', false);
  assert.ok(
    Math.hypot(photo.target.x - startTargetX, photo.target.z - startTargetZ) > 0.05,
    'WASD should pan orbit target',
  );

  // Time presets & filter presets
  photo.setTimePreset('sunset');
  assert.equal(s.environment.clockMinutes, 17 * 60 + 55);
  photo.setTimePreset('night');
  assert.equal(s.environment.clockMinutes, 21 * 60 + 30);
  photo.setTimePreset('day');
  assert.equal(s.environment.clockMinutes, 13 * 60 + 30);
  photo.setTimePreset('current');
  assert.equal(s.environment.clockMinutes, origClock);

  photo.setFilterPreset('film');
  assert.ok(mockCanvas.style.filter.includes('sepia'));
  photo.setFilterPreset('mono');
  assert.ok(mockCanvas.style.filter.includes('grayscale'));

  photo.setFov(40);
  assert.equal(s.camera.fov, 40);

  // Exit restores every single field cleanly
  assert.equal(photo.exit(), true);
  assert.equal(photo.active, false);
  assert.equal(s.hud.screen, 'playing');
  assert.equal(s.input.context, 'foot');
  assert.equal(s.environment.clockMinutes, origClock);
  assert.equal(s.environment.timeScale, origTimeScale);
  assert.equal(s.camera.fov, origFov);
  assert.equal(s.camera.position.x, origCamX);
  assert.equal(mockCanvas.style.filter, '');

  photo.dispose();
});

test('PhotoModeController: PNG capture exports image/png with filename and revokes object URLs on dispose', async () => {
  const { s } = makeServices(304);
  const downloads: { href: string; download: string }[] = [];
  const revoked: string[] = [];
  const g = globalThis as unknown as Record<string, unknown>;
  const prevDoc = g.document;
  const prevCreateUrl = URL.createObjectURL;
  const prevRevokeUrl = URL.revokeObjectURL;

  const mock2d = {
    filter: 'none',
    font: '',
    textAlign: '',
    textBaseline: '',
    lineWidth: 1,
    lineJoin: '',
    strokeStyle: '',
    fillStyle: '',
    drawImage() {},
    createRadialGradient() {
      return { addColorStop() {} };
    },
    fillRect() {},
    strokeText() {},
    fillText() {},
  };

  g.document = {
    pointerLockElement: null,
    createElement(tag: string) {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => mock2d,
          toBlob(cb: (b: Blob | null) => void, mime: string) {
            assert.equal(mime, 'image/png');
            cb(new Blob([new Uint8Array([137, 80, 78, 71])], { type: mime }));
          },
        };
      }
      const a = {
        href: '',
        download: '',
        click() {
          downloads.push({ href: a.href, download: a.download });
        },
      };
      return a;
    },
  };
  URL.createObjectURL = () => 'blob:mock-png-1';
  URL.revokeObjectURL = (u: string) => {
    revoked.push(u);
  };

  try {
    const viewCanvas = { width: 1280, height: 720, style: { filter: '' } } as unknown as HTMLCanvasElement;
    const photo = new PhotoModeController(s, viewCanvas);
    assert.equal(photo.enter(), true);
    photo.setFilterPreset('film');
    assert.equal(photo.requestCapture(), true);
    photo.flushCapture();
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(photo.photos.length, 1);
    assert.equal(downloads.length, 1);
    assert.ok(downloads[0]!.download.endsWith('.png'));
    assert.equal(downloads[0]!.href, 'blob:mock-png-1');

    photo.dispose();
    assert.deepEqual(revoked, ['blob:mock-png-1']);
  } finally {
    g.document = prevDoc;
    URL.createObjectURL = prevCreateUrl;
    URL.revokeObjectURL = prevRevokeUrl;
  }
});

// ---- 3. AnamCar Dispatch & Emergency Repair Tests ----

test('AnamCarService: locates nearest road avoiding buildings, dispatches vehicle with fare deduction, and repairs damaged/flipped vehicles', () => {
  const env = makeServices(404);
  const { s, flush, playerId } = env;
  env.setNearestRoad({
    roadId: 'r-chamsari' as RoadId,
    kind: 'residential',
    name: '고려대로24길',
    segment: 0,
    t: 0.5,
    point: { x: 20, y: 12, z: 6 },
    tangent: { x: 0, y: 0, z: -1 },
    distance: 16,
    width: 8,
    oneway: false,
  });

  // Block the exact first kerb candidate so findDispatchSpot shifts cleanly
  env.setBuildingBlock((x, z) => Math.hypot(x - 21.92, z - 6) < 0.8);

  const spot = findDispatchSpot(s, { x: 4, y: 12, z: 6 });
  assert.ok(spot);
  assert.equal(spot.roadName, '참살이길');
  assert.ok(Math.abs(spot.yaw) < 1e-6, 'tangent (0, 0, -1) aligns to yaw 0');
  assert.ok(Math.hypot(spot.position.x - 21.92, spot.position.z - 6) >= 0.8, 'should avoid blocked building spot');

  const moneyEvents: { delta: number; reason: string }[] = [];
  s.events.on('money.changed', (e) => {
    moneyEvents.push({ delta: e.delta, reason: e.reason });
  });

  const anamcar = new AnamCarService(s);
  anamcar.start();

  // Dispatch taxi (1,800 won)
  const call1 = anamcar.callVehicle('taxi');
  flush();
  assert.equal(call1.ok, true);
  assert.ok(call1.vehicleId !== null);
  assert.equal(call1.roadName, '참살이길');
  assert.equal(call1.cost, 1800);
  assert.equal(anamcar.balance(), 3200);
  assert.equal(env.createdVehicles.length, 1);
  assert.equal(env.createdVehicles[0]!.archetype, 'taxi');
  const taxi = s.entities.get(call1.vehicleId)!;
  assert.ok(taxi.tags.has('own') && taxi.tags.has('anamcar'));
  assert.equal(moneyEvents[0]?.reason, 'anamcar');
  assert.equal(moneyEvents[0]?.delta, -1800);

  // Cooldown blocks immediate second dispatch
  const callDuringCd = anamcar.callVehicle('kickboard');
  assert.equal(callDuringCd.ok, false);

  // Advance cooldown and call scooter -> previous unoccupied taxi is despawned cleanly
  anamcar.tick(DISPATCH_COOLDOWN_S + 0.1);
  const call2 = anamcar.callVehicle('scooter');
  flush();
  assert.equal(call2.ok, true);
  assert.ok(env.removedBodies.includes(call1.vehicleId));
  assert.equal(s.entities.get(call1.vehicleId), null);
  assert.equal(anamcar.balance(), 2200);

  // Put player inside scooter, inflict heavy collision & flip it
  const scooterId = call2.vehicleId!;
  s.entities.mutate(playerId, 'physics', (e) => {
    e.vehicle = scooterId;
  });
  s.entities.mutate(scooterId, 'physics', (e) => {
    e.roll = 1.4;
  });
  s.events.emit('vehicle.collided', { vehicle: scooterId, other: null, impulse: 1800, at: { x: 20, y: 12, z: 6 } });
  flush();

  const statusBefore = anamcar.getRepairStatus();
  assert.equal(statusBefore.vehicleId, scooterId);
  assert.equal(statusBefore.flipped, true);
  assert.equal(statusBefore.needsRepair, true);
  assert.ok(statusBefore.damagePct > 0);

  // Emergency repair restores health, zeroes damage, rights vehicle via teleport, charges REPAIR_COST
  const rep = anamcar.repairCurrentVehicle();
  flush();
  assert.equal(rep.ok, true);
  assert.equal(rep.cost, REPAIR_COST);
  assert.equal(anamcar.balance(), 2200 - REPAIR_COST);
  assert.equal(env.teleports.length, 1);
  assert.equal(env.teleports[0]!.id, scooterId);
  const repairedScooter = s.entities.get(scooterId)!;
  assert.equal(repairedScooter.health, repairedScooter.maxHealth);
  assert.equal(repairedScooter.roll, 0);
  assert.equal(anamcar.getRepairStatus().needsRepair, false);

  // Insufficient funds rejects expensive sedan (2,500 > 1,200 remaining)
  anamcar.tick(DISPATCH_COOLDOWN_S + 0.1);
  const callPoor = anamcar.callVehicle('sedan');
  assert.equal(callPoor.ok, false);

  // No road found returns graceful error
  env.setNearestRoad(null);
  const callNoRoad = anamcar.callVehicle('kickboard');
  assert.equal(callNoRoad.ok, false);

  anamcar.dispose();
});

// ---- 4. Anam FM Radio Widget Tests ----

test('RadioWidget: syncs channel/volume/toast on R cycle and cleans up subscriptions on dispose', () => {
  const prevRadio = { ...radioState.now };
  const prevMusic = settings.now.music;

  const radio = new RadioWidget();
  let changes = 0;
  radio.onChange = () => {
    changes++;
  };
  radio.start();

  try {
    radioState.set({ station: 0, onPhone: false, song: null });
    radio.cycleOnFoot();
    const s1 = radio.snapshot();
    assert.equal(s1.stationId, 1);
    assert.equal(s1.onPhone, true);
    assert.equal(s1.frequency, 'FM 91.9');
    assert.equal(s1.stationName, '참살이 에프엠');
    assert.equal(s1.toastVisible, true);

    radio.setVolume(0.45);
    assert.equal(radio.snapshot().volumePct, 45);

    // Toast auto-hides after 4s
    radio.tick(4.0);
    assert.equal(radio.snapshot().toastVisible, false);

    // External radioState change (e.g., R key in vehicle) re-shows toast
    radioState.set({ station: 2, song: '막차는 떠나고' });
    const s2 = radio.snapshot();
    assert.equal(s2.stationName, '막차 라디오');
    assert.equal(s2.song, '막차는 떠나고');
    assert.equal(s2.toastVisible, true);

    // Dispose stops listening
    radio.dispose();
    const beforeDisposeChanges = changes;
    radioState.set({ station: 1, song: '노을 진 골목' });
    assert.equal(changes, beforeDisposeChanges);
  } finally {
    radioState.set(prevRadio);
    settings.set('music', prevMusic);
  }
});

// ---- 5. Full Module Lifecycle, Key Guards & Zero-Leak Dispose Test ----

test('createModule + PhoneAppsView: guards keys during title/input, handles K/Escape/R cleanly, and removes all DOM & listeners on dispose()', async () => {
  // Minimal DOM & window shim so we can verify real DOM mounting, key guards, and zero listener leaks.
  class FakeClassList {
    readonly #set = new Set<string>();
    add(...names: string[]) {
      for (const n of names) this.#set.add(n);
    }
    remove(...names: string[]) {
      for (const n of names) this.#set.delete(n);
    }
    toggle(name: string, force?: boolean) {
      const on = force === undefined ? !this.#set.has(name) : force;
      if (on) this.#set.add(name);
      else this.#set.delete(name);
      return on;
    }
    contains(name: string) {
      return this.#set.has(name);
    }
  }

  class FakeElement {
    tagName: string;
    className = '';
    classList = new FakeClassList();
    dataset: Record<string, string> = {};
    style: Record<string, string> = {};
    textContent = '';
    hidden = false;
    disabled = false;
    value = '';
    type = '';
    placeholder = '';
    maxLength = 0;
    min = '';
    max = '';
    step = '';
    href = '';
    download = '';
    src = '';
    alt = '';
    offsetWidth = 0;
    parentNode: FakeElement | null = null;
    children: FakeElement[] = [];
    attrs = new Map<string, string>();
    listeners = new Map<string, Set<(...args: unknown[]) => void>>();

    constructor(tag: string) {
      this.tagName = tag.toUpperCase();
    }
    setAttribute(k: string, v: string) {
      this.attrs.set(k, v);
    }
    getAttribute(k: string) {
      return this.attrs.get(k) ?? null;
    }
    append(...nodes: FakeElement[]) {
      for (const n of nodes) {
        n.parentNode = this;
        this.children.push(n);
      }
    }
    replaceChildren(...nodes: FakeElement[]) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this.append(...nodes);
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    addEventListener(type: string, fn: (...args: unknown[]) => void) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type)!.add(fn);
    }
    removeEventListener(type: string, fn: (...args: unknown[]) => void) {
      this.listeners.get(type)?.delete(fn);
    }
    click() {
      for (const fn of this.listeners.get('click') ?? []) fn({});
    }
  }

  const uiHost = new FakeElement('div');
  const viewCanvas = new FakeElement('canvas');
  const head = new FakeElement('head');
  const body = new FakeElement('body');
  const winListeners = new Map<string, Set<(...args: unknown[]) => void>>();

  const g = globalThis as unknown as Record<string, unknown>;
  const savedGlobals = { window: g.window, document: g.document, location: g.location };

  const fakeWindow = {
    addEventListener(type: string, fn: (...args: unknown[]) => void) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (...args: unknown[]) => void) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchKey(code: string, target: unknown = null, repeat = false) {
      const ev = { code, target, repeat, preventDefault() {}, stopImmediatePropagation() {} };
      for (const fn of [...(winListeners.get('keydown') ?? [])]) fn(ev);
    },
  };

  const fakeDocument = {
    head,
    body,
    pointerLockElement: null,
    exitPointerLock() {},
    getElementById(id: string) {
      if (id === 'ui') return uiHost;
      if (id === 'view') return viewCanvas;
      return null;
    },
    createElement(tag: string) {
      return new FakeElement(tag);
    },
    createElementNS(_ns: string, tag: string) {
      return new FakeElement(tag);
    },
  };

  g.window = fakeWindow;
  g.document = fakeDocument;
  g.location = { search: '?test=1' };

  try {
    assert.equal(isTypingTarget({ tagName: 'INPUT' } as unknown as EventTarget), true);
    assert.equal(isTypingTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget), true);
    assert.equal(isTypingTarget({ isContentEditable: true } as unknown as EventTarget), true);
    assert.equal(isTypingTarget({ tagName: 'DIV' } as unknown as EventTarget), false);

    const { s } = makeServices(505);
    const mod = createModule(s);
    assert.equal(mod.name, 'phone_apps');
    await mod.init();

    assert.equal(uiHost.children.length, 1, 'mounts .pa-root inside #ui');
    assert.equal(head.children.length, 1, 'injects <style> in head');
    assert.ok((winListeners.get('keydown')?.size ?? 0) > 0, 'attaches keydown listener');

    // 1. KeyK must NOT trigger Photo Mode on title screen
    s.hud.screen = 'title';
    fakeWindow.dispatchKey('KeyK');
    assert.equal(uiHost.classList.contains('pa-photo-active'), false);

    // 2. KeyK must NOT trigger Photo Mode while typing inside an <input>
    s.hud.screen = 'playing';
    fakeWindow.dispatchKey('KeyK', { tagName: 'INPUT' });
    assert.equal(uiHost.classList.contains('pa-photo-active'), false);

    // 3. KeyK DOES enter Photo Mode while playing -> hides HUD & pauses
    fakeWindow.dispatchKey('KeyK');
    assert.equal(uiHost.classList.contains('pa-photo-active'), true);
    assert.equal(s.hud.screen, 'paused');

    // 4. Escape exits Photo Mode and restores HUD & playing state
    fakeWindow.dispatchKey('Escape');
    assert.equal(uiHost.classList.contains('pa-photo-active'), false);
    assert.equal(s.hud.screen, 'playing');

    // 5. Re-enter Photo Mode and call dispose() -> must restore state & remove every DOM node and window listener
    fakeWindow.dispatchKey('KeyK');
    assert.equal(uiHost.classList.contains('pa-photo-active'), true);

    mod.dispose();

    assert.equal(uiHost.classList.contains('pa-photo-active'), false, 'clears photo-active class on dispose');
    assert.equal(s.hud.screen, 'playing', 'restores hud.screen on dispose');
    assert.equal(uiHost.children.length, 0, 'removes .pa-root from #ui on dispose');
    assert.equal(head.children.length, 0, 'removes <style> from head on dispose');
    for (const [eventName, set] of winListeners) {
      assert.equal(set.size, 0, `window listener '${eventName}' leaked after dispose()`);
    }
  } finally {
    g.window = savedGlobals.window;
    g.document = savedGlobals.document;
    g.location = savedGlobals.location;
  }
});

test('layout: ledger, phone buttons, slips and keys share no pixel in the right column at any window size', () => {
  const ui = readFileSync(new URL('../../src/ui/ui.css', import.meta.url), 'utf8');
  // The numbers below, as the two style sheets have them. When one of these changes, the comparison has to follow.
  for (const [where, rule] of [
    [PHONE_APPS_CSS, 'top: calc(var(--hud-gap) + 2.8 * var(--hud-em));'], [PHONE_APPS_CSS, 'top: calc(var(--hud-gap) + 14.4 * var(--hud-em));'],
    [PHONE_APPS_CSS, '--hud-em: clamp(14px, calc(9px + 0.47vw), 26px);'], [PHONE_APPS_CSS, '--hud-em: clamp(16px, calc(11px + 0.52vw), 30px);'],
    [ui, 'font:400 clamp(14px,calc(9px + .47vw),26px)'], [ui, '.ui.large{font-size:clamp(16px,calc(11px + .52vw),30px)}'],
    [ui, '.hud{--cards:0px;--dock:62px}'], [ui, '@media (max-width:960px){.hud{--dock:66px}}'],
    [ui, '.tape{--low:calc(var(--gap) + 8em);--high:max(calc(var(--gap) + 2.8em + var(--dock)),calc(var(--cards) + 10px));right:var(--gap);bottom:var(--low);width:19em;height:min(27em,calc(100vh - var(--low) - var(--high)));overflow:hidden;'],
    [ui, '.hud.riding .tape{--low:calc(var(--gap) + 14.5em)}'], [ui, '--high:max(calc(var(--gap) + 14.4em + var(--dock)),calc(var(--cards) + 10px))}'],
  ] as const) assert.ok(where.includes(rule), rule);
  // Rows of 36 or 40 pixels, 5 of padding and 1 of border on both sides.
  assert.match(PHONE_APPS_CSS, /\n\.pa-dock-btn \{[^}]*min-height: 36px;/);
  assert.match(PHONE_APPS_CSS, /\.pa-dock-btn \{\s*min-height: 40px;/);
  for (const [w, h] of [[3840, 2160], [2560, 1440], [1920, 1080], [1366, 768], [1280, 720], [1024, 768], [960, 640]] as const) {
    for (const large of [false, true]) for (const riding of [false, true]) for (const pursuit of [false, true]) {
      const name = [w, h, large, riding, pursuit].join(' '), em = large ? Math.min(30, Math.max(16, 11 + 0.0052 * w)) : Math.min(26, Math.max(14, 9 + 0.0047 * w)), gap = 1.5 * em;
      const dock = gap + (pursuit ? 14.4 : 2.8) * em, dockEnd = dock + (w <= 960 ? 52 : 48);
      const low = gap + (riding ? 14.5 : 8) * em, high = gap + (pursuit ? 14.4 : 2.8) * em + (w <= 960 ? 66 : 62), tape = h - low - Math.min(27 * em, h - low - high);
      // The ledger is one line of 1.45em with .4em above and below, the notice ends 13.95em below the margin.
      assert.ok(dock >= gap + (pursuit ? 13.95 : 2.25) * em + 4, name + ': ledger or notice');
      assert.ok(tape >= dockEnd + 10, name + ': buttons');
      assert.ok(h - low > tape, name + ': there is a box');
      // The keys are four rows, 7.5em, and the instruments with them 13.7em.
      assert.ok(low >= gap + (riding ? 13.7 : 7.5) * em, name + ': keys');
    }
  }
});

test('layout: the phone buttons make way for cards in their corner and for maps and quizzes', () => {
  const rule = /#ui:has\(([^)]*)\) \.pa-dock \{\s*opacity: 0;\s*visibility: hidden;\s*pointer-events: none;/.exec(PHONE_APPS_CSS)?.[1]?.split(', ');
  assert.deepEqual(rule, ['.pc-receipt.on', '.ccx-card', '.verdict.on', '.ccx-panel', '.cst-map', '.cq-root']);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { radioState } from '../../src/audio/cues.ts';
import { EntityKind, makeEntityId } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { InputPort } from '../../src/contracts/input.ts';
import type { Services } from '../../src/contracts/loop.ts';
import type { RideFeel } from '../../src/contracts/physics.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { DAMAGE_LABELS, Hud, readRadioDisplay, REDLINE_RPM } from '../../src/ui/hud.ts';
import { CAMPUS_DISTRICTS, CAMPUS_LANDMARKS, compassBearing, placeLandmarkDots, Radar, resolveDistrict } from '../../src/ui/radar.ts';
import { damageOfRide, gearOfRide, isDriftingRide, rideOf, rpmOfRide, type Ride } from '../../src/ui/ride.ts';
import { DEFAULTS } from '../../src/ui/settings.ts';
import type { Carto } from '../../src/ui/carto.ts';
import type { Guide } from '../../src/ui/waypoint.ts';

class MiniClassList {
  #set = new Set<string>();
  syncFrom(v: string): void { this.#set = new Set(v.split(/\s+/).filter(Boolean)); }
  toString(): string { return [...this.#set].join(' '); }
  add(...c: string[]): void { for (const x of c) this.#set.add(x); }
  remove(...c: string[]): void { for (const x of c) this.#set.delete(x); }
  contains(c: string): boolean { return this.#set.has(c); }
  toggle(c: string, force?: boolean): boolean {
    const on = force ?? !this.#set.has(c);
    if (on) this.#set.add(c);
    else this.#set.delete(c);
    return on;
  }
}

interface DrawOp {
  op: string;
  args: unknown[];
}

class FakeCtx {
  readonly ops: DrawOp[] = [];
  fillStyle = '';
  strokeStyle = '';
  lineWidth = 1;
  lineCap = 'butt';
  lineJoin = 'miter';
  font = '';
  textAlign = 'start';
  textBaseline = 'alphabetic';
  setTransform(...args: unknown[]): void { this.ops.push({ op: 'setTransform', args }); }
  clearRect(...args: unknown[]): void { this.ops.push({ op: 'clearRect', args }); }
  fillRect(...args: unknown[]): void { this.ops.push({ op: 'fillRect', args }); }
  save(): void { this.ops.push({ op: 'save', args: [] }); }
  restore(): void { this.ops.push({ op: 'restore', args: [] }); }
  beginPath(): void { this.ops.push({ op: 'beginPath', args: [] }); }
  closePath(): void { this.ops.push({ op: 'closePath', args: [] }); }
  clip(): void { this.ops.push({ op: 'clip', args: [] }); }
  translate(...args: unknown[]): void { this.ops.push({ op: 'translate', args }); }
  rotate(...args: unknown[]): void { this.ops.push({ op: 'rotate', args }); }
  scale(...args: unknown[]): void { this.ops.push({ op: 'scale', args }); }
  arc(...args: unknown[]): void { this.ops.push({ op: 'arc', args }); }
  moveTo(...args: unknown[]): void { this.ops.push({ op: 'moveTo', args }); }
  lineTo(...args: unknown[]): void { this.ops.push({ op: 'lineTo', args }); }
  bezierCurveTo(...args: unknown[]): void { this.ops.push({ op: 'bezierCurveTo', args }); }
  roundRect(...args: unknown[]): void { this.ops.push({ op: 'roundRect', args }); }
  fill(...args: unknown[]): void { this.ops.push({ op: 'fill', args: [this.fillStyle, ...args] }); }
  stroke(...args: unknown[]): void { this.ops.push({ op: 'stroke', args: [this.strokeStyle, ...args] }); }
  drawImage(...args: unknown[]): void { this.ops.push({ op: 'drawImage', args }); }
  fillText(text: string, ...args: unknown[]): void { this.ops.push({ op: 'fillText', args: [text, ...args] }); }
  strokeText(text: string, ...args: unknown[]): void { this.ops.push({ op: 'strokeText', args: [text, ...args] }); }
  measureText(text: string): { width: number } { return { width: text.length * 8 }; }
}

class MiniEl {
  readonly tag: string;
  readonly attrs = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly classList = new MiniClassList();
  children: (MiniEl | string)[] = [];
  parentElement: MiniEl | null = null;
  width = 0;
  height = 0;
  clientWidth = 200;
  offsetHeight = 48;
  #text = '';
  #ctx: FakeCtx | null = null;

  constructor(tag: string) {
    this.tag = tag.toLowerCase();
  }
  get className(): string { return this.classList.toString(); }
  set className(v: string) { this.classList.syncFrom(v); }
  get textContent(): string {
    return this.children.length ? this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('') : this.#text;
  }
  set textContent(v: string) { this.children = []; this.#text = v; }
  setAttribute(k: string, v: string): void {
    if (k === 'class') this.className = v;
    else this.attrs.set(k, v);
  }
  getAttribute(k: string): string | null {
    return k === 'class' ? this.className : (this.attrs.get(k) ?? null);
  }
  append(...nodes: (MiniEl | string)[]): void {
    for (const n of nodes) {
      if (n instanceof MiniEl) {
        n.remove();
        n.parentElement = this;
      }
      this.children.push(n);
    }
  }
  replaceChildren(...nodes: (MiniEl | string)[]): void {
    for (const c of this.children) if (c instanceof MiniEl) c.parentElement = null;
    this.children = [];
    this.#text = '';
    this.append(...nodes);
  }
  remove(): void {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }
  addEventListener(): void {}
  getContext(type: string): FakeCtx | null {
    if (type !== '2d') return null;
    this.#ctx ??= new FakeCtx();
    return this.#ctx;
  }
  findAll(pred: (el: MiniEl) => boolean, out: MiniEl[] = []): MiniEl[] {
    for (const c of this.children) {
      if (typeof c === 'string') continue;
      if (pred(c)) out.push(c);
      c.findAll(pred, out);
    }
    return out;
  }
  find(pred: (el: MiniEl) => boolean): MiniEl | null {
    return this.findAll(pred)[0] ?? null;
  }
}

function withFakeDom<T>(fn: () => T): T {
  const g = globalThis as unknown as Record<string, unknown>;
  const prevDoc = g.document;
  g.document = {
    createElement: (tag: string) => new MiniEl(tag),
    createElementNS: (_ns: string, tag: string) => new MiniEl(tag),
  };
  try {
    return fn();
  } finally {
    g.document = prevDoc;
  }
}

const calmFeel = (over: Partial<RideFeel> = {}): RideFeel => ({
  state: 'ground',
  lean: 0,
  wheelie: 0,
  airS: 0,
  shock: 0,
  slide: 0,
  accelAhead: 0,
  accelSide: 0,
  stride: 0,
  strideHz: 0,
  tip: 0,
  charge: 0,
  surge: 0,
  comfort: 1,
  ...over,
});

const stubInput: InputPort = {
  context: 'vehicle',
  setContext() {},
  value: () => 0,
  pressed: () => false,
  released: () => false,
  look: { dx: 0, dy: 0 },
  inject() {},
};

const makeRide = (over: Partial<Ride> = {}): Ride => ({
  kind: 'car',
  id: makeEntityId(EntityKind.Vehicle, 1, 1),
  label: '세단',
  speed: 15,
  top: 28,
  feel: calmFeel(),
  engine: true,
  ...over,
});

test('gearOfRide computes N at rest, R in reverse, 1..6 across speed bands, and honours physics gearShown', () => {
  assert.equal(gearOfRide(0, 28, calmFeel(), 0), 'N');
  assert.equal(gearOfRide(2.5, 28, calmFeel(), -2.5), 'R');
  assert.equal(gearOfRide(0.2, 28, calmFeel({ accelAhead: -1.1 }), -0.2), 'R');
  assert.equal(gearOfRide(2.0, 28, calmFeel(), 2.0), '1');
  assert.equal(gearOfRide(6.0, 28, calmFeel(), 6.0), '2');
  assert.equal(gearOfRide(10.5, 28, calmFeel(), 10.5), '3');
  assert.equal(gearOfRide(15.0, 28, calmFeel(), 15.0), '4');
  assert.equal(gearOfRide(20.0, 28, calmFeel(), 20.0), '5');
  assert.equal(gearOfRide(25.5, 28, calmFeel(), 25.5), '6');

  // Physics gearbox override
  assert.equal(gearOfRide(0, 28, calmFeel(), 0, -1), 'R');
  assert.equal(gearOfRide(10, 28, calmFeel(), 10, 0), 'N');
  assert.equal(gearOfRide(10, 28, calmFeel(), 10, 4), '4');
  assert.equal(gearOfRide(30, 28, calmFeel(), 30, 9), '6');
});

test('rpmOfRide stays within [0, 1], rises with speed/accel/surge, and passes through engine RPM', () => {
  const idle = rpmOfRide(0, 28, calmFeel(), 'N');
  assert.ok(idle >= 0 && idle < 0.25, `idle rpm ${idle}`);

  const lowG2 = rpmOfRide(4.5, 28, calmFeel(), '2');
  const highG2 = rpmOfRide(8.2, 28, calmFeel(), '2');
  assert.ok(highG2 > lowG2, 'rpm increases toward top of gear band');

  const topG6 = rpmOfRide(28, 28, calmFeel({ accelAhead: 3 }), '6');
  assert.ok(topG6 >= REDLINE_RPM && topG6 <= 1, `top rpm ${topG6} reaches redline`);

  const enginePass = rpmOfRide(12, 28, calmFeel({ surge: 0.5 }), '3', 0.8);
  assert.ok(Math.abs(enginePass - 0.84) < 1e-6);
  assert.equal(rpmOfRide(28, 28, calmFeel({ surge: 1 }), '6', 0.99), 1);
});

test('isDriftingRide distinguishes real high-speed slides from foot movement or slow turns', () => {
  assert.equal(isDriftingRide({ kind: 'car', engine: true, speed: 12, feel: calmFeel({ slide: 0.65 }) }), true);
  assert.equal(isDriftingRide({ kind: 'scooter', engine: true, speed: 9, feel: calmFeel({ state: 'slide', slide: 0.2 }) }), true);
  assert.equal(isDriftingRide({ kind: 'tiger', engine: false, speed: 10, feel: calmFeel({ slide: 0.5 }) }), true);
  assert.equal(isDriftingRide({ kind: 'car', engine: true, speed: 2.5, feel: calmFeel({ slide: 0.8 }) }), false);
  assert.equal(isDriftingRide({ kind: 'foot', engine: false, speed: 6, feel: calmFeel({ slide: 0.9 }) }), false);
  assert.equal(isDriftingRide({ kind: 'car', engine: true, speed: 18, feel: null }), false);
});

test('damageOfRide classifies intact, light, medium, and heavy states from vehicle damage, health and crash shock', () => {
  assert.deepEqual(damageOfRide(100, 100, { engine: 1, worst: 0, stage: 0 }, calmFeel()), { ratio: 0, level: 'none' });
  assert.equal(damageOfRide(100, 100, { engine: 0.9, worst: 0.2, stage: 1 }, calmFeel()).level, 'light');
  assert.equal(damageOfRide(100, 100, { engine: 0.55, worst: 0.4, stage: 2 }, calmFeel()).level, 'medium');
  assert.equal(damageOfRide(100, 100, { engine: 0.2, worst: 0.75, stage: 3 }, calmFeel()).level, 'heavy');
  assert.equal(damageOfRide(60, 100, null, calmFeel()).level, 'medium');
  assert.equal(damageOfRide(100, 100, null, calmFeel({ shock: 5.5 })).level, 'light');
});

test('rideOf populates enriched telemetry from Services for vehicle, tiger, and foot', () => {
  const carId = makeEntityId(EntityKind.Vehicle, 1, 10);
  const tigerId = makeEntityId(EntityKind.Animal, 1, 11);
  const playerId = makeEntityId(EntityKind.Player, 1, 1);

  const carEntity = {
    id: carId,
    kind: EntityKind.Vehicle,
    authority: 'physics' as const,
    position: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    roll: 0,
    velocity: { x: 0, y: 0, z: -14 },
    health: 80,
    maxHealth: 100,
    archetype: 'sedan',
    downedS: 0,
    vehicle: null,
    tags: new Set<string>(),
  };
  const tigerEntity = {
    ...carEntity,
    id: tigerId,
    kind: EntityKind.Animal,
    archetype: 'tiger',
    velocity: { x: 0, y: 0, z: -11 },
    health: 100,
  };
  const player = {
    ...carEntity,
    id: playerId,
    kind: EntityKind.Player,
    archetype: 'player',
    velocity: { x: 0, y: 0, z: -2 },
    vehicle: carId as typeof carId | null,
  };

  const services = {
    entities: {
      get: (id: number) => (id === carId ? carEntity : id === tigerId ? tigerEntity : id === playerId ? player : null),
    },
    physics: {
      vehicle: (id: number) => (id === carId ? {
        id: carId,
        speed: -4.2,
        rpm: 0.72,
        wheels: [],
        feel: calmFeel({ slide: 0.55 }),
        thrown: null,
        gearShown: -1,
        damage: { engine: 0.5, worst: 0.45, stage: 2 },
        setInput() {},
        teleport() {},
      } : null),
      character: (id: number) => (id === tigerId ? { profile: 'tiger', feel: calmFeel({ accelAhead: 2.2 }) } : { profile: 'foot', feel: calmFeel() }),
    },
  } as unknown as Services;

  const carRide = rideOf(services, player);
  assert.equal(carRide.kind, 'car');
  assert.equal(carRide.engine, true);
  assert.equal(carRide.gear, 'R');
  assert.equal(carRide.rpm, 0.72);
  assert.equal(carRide.damageLevel, 'medium');
  assert.equal(carRide.drifting, true);

  const tigerRide = rideOf(services, { ...player, vehicle: tigerId });
  assert.equal(tigerRide.kind, 'tiger');
  assert.equal(tigerRide.engine, false);
  assert.ok(tigerRide.gear && tigerRide.gear !== 'N' && tigerRide.gear !== 'R');

  const footRide = rideOf(services, { ...player, vehicle: null });
  assert.equal(footRide.kind, 'foot');
  assert.equal(footRide.engine, false);
});

test('Hud renders bottom-right driving cluster with km/h, gear badge, 3px RPM bar, and redline styling', () => {
  withFakeDom(() => {
    const hud = new Hud();
    const root = hud.root as unknown as MiniEl;
    const br = root.find((e) => e.classList.contains('br'))!;
    const cluster = br.find((e) => e.classList.contains('cluster'))!;
    assert.ok(cluster, 'driving cluster is mounted in bottom-right .br');
    assert.equal(cluster.classList.contains('on'), false, 'hidden initially before riding');

    hud.ride(
      makeRide({ speed: 22.5, top: 28, rpm: 0.9, gear: '5', feel: calmFeel({ charge: 0.6 }) }),
      stubInput,
      0,
      DEFAULTS,
      0.016,
    );

    assert.equal(cluster.classList.contains('on'), true);
    assert.equal(root.classList.contains('riding'), true);
    assert.equal(cluster.dataset.ride, 'car');
    assert.equal(cluster.find((e) => e.classList.contains('kmh'))?.textContent, '81');
    const gear = cluster.find((e) => e.classList.contains('gear'))!;
    assert.equal(gear.textContent, '5');
    assert.equal(gear.dataset.gear, '5');
    assert.equal(gear.classList.contains('redline'), true);

    const rpmTrack = cluster.find((e) => e.classList.contains('rpm-track'))!;
    assert.equal(rpmTrack.classList.contains('redline'), true);
    assert.equal(rpmTrack.getAttribute('aria-valuenow'), '90');
    assert.equal(rpmTrack.find((e) => e.classList.contains('rpm-fill'))?.style.transform, 'scaleX(0.9)');
    assert.equal(cluster.find((e) => e.classList.contains('boost'))?.classList.contains('on'), true);

    hud.dispose();
  });
});

test('Hud displays DRIFT badge while drifting and understated damage indicator on body damage', () => {
  withFakeDom(() => {
    const hud = new Hud();
    const root = hud.root as unknown as MiniEl;
    const cluster = root.find((e) => e.classList.contains('cluster'))!;
    const driftBadge = cluster.find((e) => e.classList.contains('badge-drift'))!;
    const dmgBadge = cluster.find((e) => e.classList.contains('badge-dmg'))!;

    hud.ride(
      makeRide({ speed: 15, feel: calmFeel({ slide: 0.72 }), damageLevel: 'heavy' }),
      stubInput,
      0,
      DEFAULTS,
      0.016,
    );
    assert.equal(driftBadge.classList.contains('on'), true);
    assert.equal(driftBadge.textContent, 'DRIFT');
    assert.equal(dmgBadge.classList.contains('on'), true);
    assert.equal(dmgBadge.textContent, DAMAGE_LABELS.heavy);
    assert.equal(dmgBadge.dataset.level, 'heavy');
    assert.equal(cluster.classList.contains('drifting'), true);
    assert.equal(cluster.classList.contains('damaged'), true);

    // Clear drift & repair body damage
    hud.ride(
      makeRide({ speed: 12, feel: calmFeel({ slide: 0 }), damageLevel: 'none', damage: 0 }),
      stubInput,
      0,
      DEFAULTS,
      0.016,
    );
    assert.equal(driftBadge.classList.contains('on'), false);
    assert.equal(dmgBadge.classList.contains('on'), false);
    assert.equal(dmgBadge.dataset.level, undefined);

    hud.dispose();
  });
});

test('Hud cleanly hides driving cluster on foot and keeps cluster visible even when key strip is toggled off', () => {
  withFakeDom(() => {
    const hud = new Hud();
    const root = hud.root as unknown as MiniEl;
    const cluster = root.find((e) => e.classList.contains('cluster'))!;

    hud.ride(makeRide({ kind: 'scooter', label: '배달 스쿠터', speed: 11, top: 17 }), stubInput, 0, { ...DEFAULTS, keys: false }, 0.016);
    assert.equal(cluster.classList.contains('on'), true, 'cluster remains visible when keys=false');
    assert.equal(root.classList.contains('nokeys'), true);

    // Dismount onto foot
    hud.ride(makeRide({ kind: 'foot', id: null, label: '도보', speed: 3, top: 7.2, engine: false }), stubInput, 0, DEFAULTS, 0.016);
    assert.equal(cluster.classList.contains('on'), false, 'cluster hidden on foot');
    assert.equal(root.classList.contains('riding'), false);
    assert.equal(cluster.find((e) => e.classList.contains('badge-drift'))?.classList.contains('on'), false);
    assert.equal(cluster.find((e) => e.classList.contains('badge-dmg'))?.classList.contains('on'), false);
    assert.equal(cluster.find((e) => e.classList.contains('fm-mini'))?.classList.contains('on'), false);

    hud.dispose();
  });
});

test('Anam FM mini display safely queries phone_apps or audio radioState, handles errors, and hides on non-engine rides', () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const prevWin = g.window;
  const prevRadio = { ...radioState.now };

  try {
    // 1) Reads phone_apps radio widget when mounted
    g.window = {
      __phoneApps: {
        radio: {
          snapshot: () => ({ stationId: 2, stationName: '막차 라디오', frequency: 'FM 104.3', song: '막차는 떠나고' }),
        },
      },
    };
    const fromPhone = readRadioDisplay();
    assert.equal(fromPhone.frequency, 'FM 104.3');
    assert.equal(fromPhone.channel, '막차 라디오');
    assert.equal(fromPhone.active, true);

    // 2) Safely falls back to audio radioState when phone_apps throws or is unconnected
    g.window = {
      __phoneApps: {
        radio: {
          snapshot: () => { throw new Error('disconnected'); },
        },
      },
    };
    radioState.set({ station: 1, song: '노을 진 골목' });
    const fromAudio = readRadioDisplay();
    assert.equal(fromAudio.frequency, 'FM 91.9');
    assert.equal(fromAudio.channel, '참살이 에프엠');
    assert.equal(fromAudio.active, true);

    // 3) Handles station 0 cleanly
    radioState.set({ station: 0 });
    const offState = readRadioDisplay();
    assert.equal(offState.frequency, 'OFF');
    assert.equal(offState.active, false);

    // 4) Mounted in Hud only for engine rides, hidden for tiger
    radioState.set({ station: 1, song: '노을 진 골목' });
    delete g.window;
    withFakeDom(() => {
      const hud = new Hud();
      const root = hud.root as unknown as MiniEl;
      const fm = root.find((e) => e.classList.contains('fm-mini'))!;

      hud.ride(makeRide({ kind: 'car', engine: true }), stubInput, 0, DEFAULTS, 0.016);
      assert.equal(fm.classList.contains('on'), true);
      assert.equal(fm.find((e) => e.classList.contains('fm-freq'))?.textContent, 'FM 91.9');
      assert.equal(fm.find((e) => e.classList.contains('fm-chan'))?.textContent, '참살이 에프엠');

      hud.ride(makeRide({ kind: 'tiger', label: '호랑이', engine: false }), stubInput, 0, DEFAULTS, 0.016);
      assert.equal(fm.classList.contains('on'), false, 'tiger has no car FM radio');

      hud.dispose();
    });
  } finally {
    radioState.set(prevRadio);
    if (prevWin === undefined) delete g.window;
    else g.window = prevWin;
  }
});

test('resolveDistrict resolves major KU campus and Anam districts accurately with fallback', () => {
  assert.ok(CAMPUS_DISTRICTS.length >= 15);
  assert.equal(resolveDistrict(-29.5, -28.5), '중앙광장');
  assert.equal(resolveDistrict(-153.2, -136.6), '본관');
  assert.equal(resolveDistrict(-160, 148), '민주광장');
  assert.equal(resolveDistrict(-410, 425), '참살이길');
  assert.equal(resolveDistrict(-412, 610), '안암오거리');
  assert.equal(resolveDistrict(35, -535), '법후');
  assert.equal(resolveDistrict(-95, -325), '법후');
  assert.equal(resolveDistrict(-620, 125), '안암병원');
  assert.equal(resolveDistrict(4.5, -0.8), '정문');
  assert.equal(resolveDistrict(-430, 214), '안암역');
  assert.equal(resolveDistrict(-635, 465), '자연계 캠퍼스');
  assert.equal(resolveDistrict(1200, 1200), '안암동');
  assert.equal(resolveDistrict(Number.NaN, 0), '안암동');
});

test('compassBearing maps radar heading radians to 8-point N/E/S/W Korean bearings', () => {
  assert.deepEqual(compassBearing(0), { code: 'N', label: '북', degrees: 0 });
  assert.deepEqual(compassBearing(-Math.PI / 2), { code: 'E', label: '동', degrees: 90 });
  assert.deepEqual(compassBearing(Math.PI), { code: 'S', label: '남', degrees: 180 });
  assert.deepEqual(compassBearing(Math.PI / 2), { code: 'W', label: '서', degrees: 270 });
  assert.equal(compassBearing(-Math.PI / 4).code, 'NE');
  assert.equal(compassBearing(-Math.PI / 4).label, '북동');
});

test('placeLandmarkDots places micro-dots cleanly while avoiding existing radar markers, center, and dot overlap', () => {
  assert.ok(CAMPUS_LANDMARKS.length >= 12);
  const sample = [
    { id: 'a', name: 'A', x: 10, z: 0, kind: 'activity' as const },
    { id: 'b', name: 'B', x: 50, z: 0, kind: 'landmark' as const },
    { id: 'c', name: 'C', x: 54, z: 0, kind: 'landmark' as const }, // too close to B
    { id: 'd', name: 'D', x: 80, z: 0, kind: 'activity' as const }, // occupied by marker
    { id: 'e', name: 'E', x: 200, z: 0, kind: 'landmark' as const }, // outside radar
  ];
  const placed = placeLandmarkDots(
    sample,
    (x, z) => (Math.hypot(x, z) <= 100 ? [100 + x, 100 + z] : null),
    [[180, 100]], // marker at D
    [100, 100], // center
    18,
    10,
  );
  assert.deepEqual(placed.map((p) => p.dot.id), ['b']);
});

test('Radar mounts top N/compass and bottom Korean district labels, renders North N pip and micro-dots, and disposes cleanly', () => {
  withFakeDom(() => {
    const world = { bounds: { minX: -800, minZ: -700, maxX: 300, maxZ: 800 } } as unknown as WorldQuery;
    const carto = { draw() {} } as unknown as Carto;
    const radar = new Radar(world, carto, []);
    const dial = new MiniEl('div');
    const canvasEl = radar.canvas as unknown as MiniEl;
    dial.append(canvasEl);
    radar.resize();

    const guide = { route: null, target: null, next: 0 } as unknown as Guide;
    radar.draw(
      { x: -29.5, z: -28.5, heading: -Math.PI / 2, facing: 0, speed: 6, driving: true },
      emptyHud(),
      guide,
      0,
      0.016,
    );

    assert.equal(radar.currentDistrict, '중앙광장');
    assert.equal(radar.currentBearing.code, 'E');
    assert.equal(canvasEl.dataset.district, '중앙광장');
    assert.equal(canvasEl.dataset.bearing, 'E');
    assert.equal((radar.topLabel as unknown as MiniEl).parentElement, dial);
    assert.equal((radar.bottomLabel as unknown as MiniEl).parentElement, dial);
    assert.equal((radar.topLabel as unknown as MiniEl).textContent, 'N동');
    assert.equal((radar.bottomLabel as unknown as MiniEl).textContent, '중앙광장');

    const ctx = canvasEl.getContext('2d')!;
    const nTexts = ctx.ops.filter((o) => o.op === 'fillText' && o.args[0] === 'N');
    assert.ok(nTexts.length >= 1, 'rotating N compass pip is drawn on radar rim');

    // Move to 참살이길 and verify label updates cleanly
    radar.draw(
      { x: -410, z: 425, heading: 0, facing: 0, speed: 0, driving: false },
      emptyHud(),
      guide,
      0,
      0.016,
    );
    assert.equal(radar.currentDistrict, '참살이길');
    assert.equal((radar.bottomLabel as unknown as MiniEl).textContent, '참살이길');
    assert.equal((radar.topLabel as unknown as MiniEl).textContent, 'N북');

    // Dispose detaches chrome and is idempotent
    radar.dispose();
    assert.equal(canvasEl.parentElement, null);
    assert.equal((radar.topLabel as unknown as MiniEl).parentElement, null);
    assert.equal((radar.bottomLabel as unknown as MiniEl).parentElement, null);
    assert.doesNotThrow(() => radar.dispose());
  });
});

test('CSS enforces KU Editorial Paperwork palette, 3px RPM track, 1px hairlines, and 100% clear center viewport', () => {
  const css = readFileSync(new URL('../../src/ui/ui.css', import.meta.url), 'utf8');

  // KU Editorial palette tokens
  assert.ok(css.includes('#8b0029'), 'KU Crimson #8b0029 present');
  assert.ok(css.includes('#f6f1e7'), 'Warm paper/ivory #f6f1e7 present');
  assert.ok(css.includes('#1a1715'), 'Editorial ink #1a1715 present');
  assert.ok(css.includes('tabular-nums'), 'tabular-nums monospace numbers enforced');

  // 3px thin RPM bar & redline crimson
  const rpmBlock = /\.rpm-track\{[^}]+\}/.exec(css)?.[0] ?? '';
  assert.ok(/height\s*:\s*3px/.test(rpmBlock), '.rpm-track has thin 3px height');
  assert.ok(/\.rpm-track\.redline\s+\.rpm-fill\{[^}]*var\(--crimson\)/.test(css), 'redline RPM fill turns KU crimson');

  // Corner anchoring — never intrude into screen center
  const brBlock = /(?:^|\n)\.br\{[^}]+\}/.exec(css)?.[0] ?? '';
  const blBlock = /(?:^|\n)\.bl\{[^}]+\}/.exec(css)?.[0] ?? '';
  const clusterBlock = /\.speed\.cluster\{[^}]+\}/.exec(css)?.[0] ?? '';
  assert.ok(/right\s*:\s*var\(--gap\)/.test(brBlock) && /bottom\s*:\s*var\(--gap\)/.test(brBlock), '.br anchored bottom-right');
  assert.ok(!/left\s*:\s*50%|top\s*:\s*50%/.test(brBlock), '.br never centered');
  assert.ok(/left\s*:\s*var\(--gap\)/.test(blBlock) && /bottom\s*:\s*var\(--gap\)/.test(blBlock), '.bl anchored bottom-left');
  assert.ok(!/left\s*:\s*50%|top\s*:\s*50%/.test(blBlock), '.bl never centered');
  assert.ok(!/left\s*:\s*50%|top\s*:\s*50%/.test(clusterBlock), '.speed.cluster never centered');
  assert.ok(/border\s*:\s*1px\s+solid/.test(clusterBlock), '.speed.cluster uses restrained 1px hairline border');
  assert.ok(!/border-left\s*:/.test(clusterBlock), 'no one-sided accent bar on driving cluster');
  assert.ok(/\.hud\.nokeys\s+\.strip\{display:none\}/.test(css), 'nokeys hides only key strip, preserving driving cluster');
});

test('Hud.dispose cancels pending receipt timers, detaches root from host, and is idempotent', () => {
  withFakeDom(() => {
    const host = new MiniEl('div');
    const hud = new Hud();
    const root = hud.root as unknown as MiniEl;
    host.append(root);
    assert.equal(root.parentElement, host);

    const state = emptyHud();
    state.toasts = [{ id: 1, title: '안내', body: '테스트 영수증', tone: 'info', untilTick: 100 }];
    hud.update(state, 540, DEFAULTS);
    // Trigger receipt removal timer
    state.toasts = [];
    hud.update(state, 541, DEFAULTS);

    hud.dispose();
    assert.equal(root.parentElement, null, 'HUD root detached on dispose');
    assert.doesNotThrow(() => hud.dispose(), 'second dispose is safe');
  });
});

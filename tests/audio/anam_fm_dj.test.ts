/**
 * Tests of the GameModule 'anam_fm_dj': three stations and their keys, earphones, cars, the host and his pauses, finite AudioParams,
 * the older radio on R, the on-air card, dispose() and the wiring patch. From 33 on: campus life, small places, short hours and answers to
 * what the player has done.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { radioState } from '../../src/audio/cues.ts';
import type { CampusAudioContextLike } from '../../src/audio/campus_ambience/safe_audio.ts';
import {
  CARD_S, CHANNEL_KEY, channelOf, CHANNELS, COOLDOWN_MAX_S, COOLDOWN_MIN_S, createAnamFmDj, createModule, dayPartOf, distanceTo, DJ_LINES,
  FeatLog, featsOf, fits, hourLine, hourName, KUBS_JINGLE, LinePicker, LOOKAHEAD_S, MAX_VOICES, MODULE_NAME, overlaps, POWER_KEY, RadioSynth,
  readChoice, skyOf, SONGS, SPOTS, spotsAt, stepChannel, TalkTimer, writeChoice, zoneAt, ZONES,
  type AnamFmDjOptions, type AnamFmDjStats, type ChannelId, type DayPart, type DjLine, type FeatId, type Moment, type Sky, type SpotId, type ZoneId,
} from '../../src/audio/anam_fm_dj/index.ts';
import type { EntityId } from '../../src/contracts/entity.ts';
import { emptyHud } from '../../src/contracts/hud.ts';
import type { GameModule, Services } from '../../src/contracts/loop.ts';
import type { SaveV1 } from '../../src/contracts/save.ts';
import { recordKey, SPEED_TRAPS } from '../../src/gameplay/anam_speed_traps/catalog.ts';
import { CODEX_MILESTONES, codexKey } from '../../src/gameplay/campus_codex/catalog.ts';
import { ALL_SOLVED, QUESTION_COUNT } from '../../src/gameplay/campus_quiz/catalog.ts';
import { Game } from '../../src/gameplay/game.ts';
import { ANAM_12_LANDMARKS, photoStampKey } from '../../src/gameplay/photo_challenge/catalog.ts';
import { badgeKey, TIGER_BADGES } from '../../src/gameplay/tiger_badges/catalog.ts';
import { linesAt, SHELTER_SITES } from '../../src/places/anam_bus_shelters/sites.ts';
import { ALL_TASTED, STALL_COUNT } from '../../src/places/anam_food_stalls/sites.ts';
import { ALL_READ } from '../../src/places/campus_boards/sites.ts';
import { CLOCK_SITES } from '../../src/places/campus_clocks/sites.ts';
import { ALL_SEEN, VIEW_COUNT } from '../../src/places/campus_viewpoints/sites.ts';
import { settings } from '../../src/ui/settings.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

// ---- an AudioContext that refuses every number a real one would refuse

interface Node_ { kind: string; outs: unknown[]; connected: boolean; started: number | null; stopped: number | null; onended?: (() => void) | null; loop?: boolean; params: Param[] }
interface Param { name: string; value: number; calls: number; last: number }

function strictAudio() {
  const nodes: Node_[] = [];
  let calls = 0;
  const ok = (v: number, what: string): void => {
    calls++;
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(what + ' got ' + v);
  };
  const time = (v: number, what: string): void => { ok(v, what); if (v < 0) throw new RangeError(what + ' got ' + v); };
  const param = (name: string, initial: number): Param => {
    let value = initial;
    const p = {
      name, calls: 0, last: initial,
      get value() { return value; },
      set value(v: number) { ok(v, name); value = p.last = v; p.calls++; },
      setValueAtTime(v: number, t: number) { ok(v, name); time(t, name); p.last = v; p.calls++; },
      setTargetAtTime(v: number, t: number, c: number) { ok(v, name); time(t, name); time(c, name); assert.ok(c > 0); p.last = v; p.calls++; },
      linearRampToValueAtTime(v: number, t: number) { ok(v, name); time(t, name); p.last = v; p.calls++; },
      exponentialRampToValueAtTime(v: number, t: number) { ok(v, name); time(t, name); assert.ok(v > 0, name + ' ramps to 0'); p.last = v; p.calls++; },
      cancelScheduledValues(t: number) { time(t, name); },
    };
    return p;
  };
  const node = (kind: string, params: Record<string, number> = {}, source = false): Node_ => {
    const made = Object.entries(params).map(([k, v]) => [k, param(kind + '.' + k, v)] as const);
    const n: Node_ & Record<string, unknown> = {
      kind, outs: [], connected: false, started: null, stopped: null, params: made.map(([, p]) => p), ...Object.fromEntries(made),
      connect(to: unknown) { n.outs.push(to); n.connected = true; return to; },
      disconnect() { n.outs.length = 0; n.connected = false; },
    };
    if (source) {
      n.onended = null;
      n.start = (at = 0, offset = 0) => { time(at, kind + '.start'); time(offset, kind + '.offset'); assert.equal(n.started, null); n.started = at; };
      n.stop = (at = 0) => { time(at, kind + '.stop'); assert.notEqual(n.started, null, 'stop before start'); n.stopped = at; };
    }
    nodes.push(n);
    return n;
  };
  const ctx = {
    currentTime: 0, sampleRate: 8000, state: 'running' as AudioContextState, closed: 0, destination: node('Destination'),
    createGain: () => node('Gain', { gain: 1 }),
    createBiquadFilter: () => node('Filter', { frequency: 350, Q: 1 }),
    createOscillator: () => node('Osc', { frequency: 440 }, true),
    createBufferSource: () => node('Noise', {}, true),
    createBuffer: (_c: number, length: number) => ({ length, copyToChannel(a: Float32Array) { for (const v of a) ok(v, 'sample'); } }),
    resume() { ctx.state = 'running'; return Promise.resolve(); },
    suspend() { ctx.state = 'suspended'; return Promise.resolve(); },
    close() { ctx.closed++; ctx.state = 'closed'; return Promise.resolve(); },
  };
  /** Moves the clock and reports sources that have ended, as a browser does. */
  const pass = (seconds: number): void => {
    if (ctx.state !== 'running') return;
    ctx.currentTime += seconds;
    for (const n of nodes) if (n.stopped !== null && n.stopped <= ctx.currentTime && n.onended) { const f = n.onended; n.onended = null; f(); }
  };
  return { ctx: ctx as typeof ctx & CampusAudioContextLike, nodes, pass, get calls() { return calls; } };
}
type Audio = ReturnType<typeof strictAudio>;
/** Sources that would still be heard. */
const alive = (a: Audio): Node_[] => a.nodes.filter((n) => n.started !== null && n.connected);

// ---- a page with just enough DOM

class El {
  readonly tagName: string; className = ''; textContent = ''; hidden = false; dataset: Record<string, string> = {}; attributes = new Map<string, string>();
  children: El[] = []; parent: El | null = null; isContentEditable = false;
  box = { left: 0, top: 0, right: 0, bottom: 0 };
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  readonly classList = {
    add: (c: string): void => { if (!this.classList.contains(c)) this.className = (this.className + ' ' + c).trim(); },
    remove: (c: string): void => { this.className = this.className.split(' ').filter((x) => x !== c).join(' '); },
    toggle: (c: string, on?: boolean): void => { if (on ?? !this.classList.contains(c)) this.classList.add(c); else this.classList.remove(c); },
    contains: (c: string): boolean => this.className.split(' ').includes(c),
  };
  setAttribute(k: string, v: string): void { this.attributes.set(k, v); }
  append(...els: (El | string)[]): void { for (const e of els) if (typeof e === 'string') this.textContent += e; else { e.parent = this; this.children.push(e); } }
  replaceChildren(...els: El[]): void { this.children = []; this.append(...els); }
  remove(): void { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  getBoundingClientRect() { return { ...this.box, width: this.box.right - this.box.left, height: this.box.bottom - this.box.top }; }
  find(c: string): El | null { if (this.classList.contains(c)) return this; for (const e of this.children) { const f = e.find(c); if (f) return f; } return null; }
}

function page() {
  const g = globalThis as unknown as Record<string, unknown>;
  const kept = Object.fromEntries(['document', 'addEventListener', 'removeEventListener'].map((k) => [k, Object.getOwnPropertyDescriptor(g, k)]));
  const listeners = new Map<string, Set<(e: unknown) => void>>();
  const on = (type: string, f: (e: unknown) => void): void => { (listeners.get(type) ?? listeners.set(type, new Set()).get(type)!).add(f); };
  const no = (type: string, f: (e: unknown) => void): void => { listeners.get(type)?.delete(f); };
  const ui = new El('div'), head = new El('head'), body = new El('body');
  const state = { modal: false, neighbours: [] as El[], active: null as El | null };
  const document = {
    head, body, hidden: false,
    get activeElement() { return state.active; },
    createElement(tag: string) { const e = new El(tag); Object.defineProperty(e, 'box', { get: () => (e.classList.contains('afm-card') ? { left: e.classList.contains('narrow') ? 522 : 450, right: e.classList.contains('narrow') ? 758 : 830, top: 58, bottom: 116 } : { left: 0, right: 0, top: 0, bottom: 0 }) }); return e; },
    getElementById: (id: string) => (id === 'ui' ? ui : null),
    querySelector: () => (state.modal ? new El('div') : null),
    querySelectorAll: () => state.neighbours,
    addEventListener: (t: string, f: (e: unknown) => void) => { on('document:' + t, f); },
    removeEventListener: (t: string, f: (e: unknown) => void) => { no('document:' + t, f); },
  };
  const put = (k: string, value: unknown): void => { Object.defineProperty(g, k, { value, configurable: true, writable: true }); };
  put('document', document); put('addEventListener', on); put('removeEventListener', no);
  return {
    ui, head, document, state,
    count: () => [...listeners.values()].reduce((n, s) => n + s.size, 0),
    fire(type: string, e: unknown = {}): void { for (const f of [...(listeners.get(type) ?? [])]) f(e); },
    key(code: string, more: Record<string, unknown> = {}): boolean {
      let prevented = false;
      const e = { code, target: null, repeat: false, isComposing: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault() { prevented = true; }, ...more };
      for (const f of [...(listeners.get('keydown') ?? [])]) f(e);
      return prevented;
    },
    restore(): void { for (const [k, d] of Object.entries(kept)) if (d) Object.defineProperty(g, k, d); else delete g[k]; },
  };
}

// ---- the game around the module

const PLAYER = 1 as EntityId, RIDE = 99 as EntityId;

function world(progress: Record<string, number> | null = null) {
  const me = { id: PLAYER, archetype: 'player', position: { x: 300, y: 0, z: 300 }, vehicle: null as EntityId | null };
  const ride = { id: RIDE, archetype: 'sedan', position: me.position, vehicle: null };
  const env = { clockMinutes: 15 * 60, weather: 'clear', rain: 0, wetness: 0, night: 0 };
  const hud = emptyHud(); hud.screen = 'playing';
  const handlers = new Map<string, Set<(e: unknown) => void>>();
  const input = { context: 'foot' };
  const s = {
    environment: env, hud, input, scene: { userData: {} as Record<string, unknown>, children: [] as unknown[] }, camera: { position: { x: 0, y: 2, z: 0 } },
    entities: { playerId: PLAYER, get: (id: EntityId) => (id === PLAYER ? me : id === RIDE ? ride : null) },
    events: { on(k: string, f: (e: unknown) => void) { (handlers.get(k) ?? handlers.set(k, new Set()).get(k)!).add(f); return () => { handlers.get(k)!.delete(f); }; }, emit() {} },
    save: { read: () => (progress ? { status: 'ok', save: { progress } as unknown as SaveV1 } : { status: 'empty' }) },
  } as unknown as Services;
  return {
    s, me, env, hud, input,
    handlers: () => [...handlers.values()].reduce((n, h) => n + h.size, 0),
    enter(archetype = 'sedan'): void { ride.archetype = archetype; me.vehicle = RIDE; for (const f of handlers.get('vehicle.entered') ?? []) f({ vehicle: RIDE, actor: PLAYER }); },
    leave(): void { me.vehicle = null; },
    goto(x: number, z: number): void { me.position.x = x; me.position.z = z; },
  };
}

interface Rig { p: ReturnType<typeof page>; w: ReturnType<typeof world>; a: Audio; m: GameModule; stats: AnamFmDjStats; run(seconds: number, each?: () => void): void; card(): El }

async function rig(f: (r: Rig) => void | Promise<void>, o: { progress?: Record<string, number>; options?: AnamFmDjOptions } = {}): Promise<void> {
  const p = page(), w = world(o.progress ?? null), a = strictAudio();
  const before = { ...radioState.now };
  radioState.set({ station: 1, onPhone: false, song: null });
  const m = createAnamFmDj(w.s, { createContext: () => a.ctx, startImmediately: true, ...o.options });
  try {
    await m.init();
    const stats = w.s.scene.userData.anamFmDjStats as AnamFmDjStats;
    await f({
      p, w, a, m, stats,
      run(seconds, each) { for (let t = 0; t < seconds - 1e-9; t += 0.05) { each?.(); m.frame!.ui!({ frameDt: 0.05, alpha: 0, tick: 0 }); a.pass(0.05); } },
      card: () => p.ui.find('afm-card')!,
    });
  } finally { m.dispose(); p.restore(); radioState.set(before); }
}
const shownText = (r: Rig): string | null => (r.card().classList.contains('on') ? r.card().find('afm-text')!.textContent : null);

const at = (o: Partial<Moment> = {}): Moment => ({ channel: 1, part: 'afternoon', sky: 'clear', zone: null, ...o });
const seq = (seed = 7): (() => number) => { let v = (seed * 7919473) % 2147483647; return () => { v = (v * 16807) % 2147483647; return v / 2147483647; }; };

// ==== stations, time, weather, place

test('01. the dial has 89.1 KUBS, 93.5 lo-fi and 101.9 cheering, and turns without an end', () => {
  assert.deepEqual(CHANNELS.map((c) => c.frequency), ['89.1', '93.5', '101.9']);
  assert.match(channelOf(1).name, /KUBS 고려대 방송국/); assert.match(channelOf(2).name, /로파이·야간 재즈/); assert.match(channelOf(3).name, /민족고대 응원가/);
  assert.deepEqual(([1, 2, 3] as ChannelId[]).map((c) => stepChannel(c, 1)), [2, 3, 1]);
  assert.deepEqual(([1, 2, 3] as ChannelId[]).map((c) => stepChannel(c, -1)), [3, 1, 2]);
});

test('02. parts of the day, weather and names of hours', () => {
  const parts: [number, DayPart][] = [[540, 'morning'], [660, 'lunch'], [839, 'lunch'], [840, 'afternoon'], [1080, 'evening'], [1320, 'night'], [0, 'night'], [359, 'night'], [360, 'morning'], [1440 + 540, 'morning'], [-60, 'night']];
  for (const [m, part] of parts) assert.equal(dayPartOf(m), part, String(m));
  assert.equal(dayPartOf(NaN), 'lunch');
  assert.deepEqual([skyOf('clear', 0), skyOf('cloudy', 0), skyOf('rain', 0), skyOf('clear', 0.8), skyOf('storm', 0), skyOf(undefined, NaN)], ['clear', 'cloudy', 'rain', 'rain', 'rain', 'clear']);
  assert.deepEqual([0, 9, 12, 18].map(hourName), ['자정', '오전 9시', '낮 12시', '오후 6시']);
  assert.match(hourLine(0), /자정을/); assert.match(hourLine(9), /오전 9시를.*1교시/);
});

test('03. all eight zones are found where they are on the map', () => {
  const spots: [number, number, ZoneId][] = [[0, 0, 'main_gate'], [-60, -45, 'central_plaza'], [-145, -130, 'main_hall'], [-410, 425, 'chamsari'], [-429, 581, 'anam_ogeori'], [84, -548, 'beophu'], [-4, -524, 'beophu'], [-700, 134, 'hospital'], [-685, 636, 'science'], [-660, 408, 'science']];
  for (const [x, z, id] of spots) assert.equal(zoneAt(x, z)?.id, id, id);
  assert.equal(ZONES.length, 8); assert.equal(zoneAt(600, 600), null); assert.equal(zoneAt(NaN, 0), null); assert.equal(zoneAt(0, Infinity), null);
  assert.equal(distanceTo(ZONES.find((q) => q.id === 'chamsari')!, -412, 400), 0);
});

test('04. zones agree with buildings and bus stops of world.json', { skip: !existsSync(ROOT + 'public/data/world.json') && 'public/data/world.json is not here' }, () => {
  const map = JSON.parse(readFileSync(ROOT + 'public/data/world.json', 'utf8')) as { buildings: { name: string | null; ring: [number, number][] }[]; points: { name: string | null; p: [number, number] }[] };
  const house = (name: string): ZoneId | undefined => { const { ring } = map.buildings.find((b) => b.name === name)!; return zoneAt(ring.reduce((n, q) => n + q[0], 0) / ring.length, ring.reduce((n, q) => n + q[1], 0) / ring.length)?.id; };
  assert.equal(house('고려대학교 정문'), 'main_gate'); assert.equal(house('본관'), 'main_hall'); assert.equal(house('고려대학교 안암병원'), 'hospital'); assert.equal(house('공학관'), 'science');
  for (const q of map.points.filter((v) => v.name === '안암동로터리' || v.name === '안암로타리')) assert.equal(zoneAt(...q.p)?.id, 'anam_ogeori', q.name!);
});

// ==== the host

test('05. at least 24 different Korean lines, short enough for the card', () => {
  assert.ok(DJ_LINES.length >= 24, String(DJ_LINES.length));
  assert.equal(new Set(DJ_LINES.map((l) => l.id)).size, DJ_LINES.length); assert.equal(new Set(DJ_LINES.map((l) => l.text)).size, DJ_LINES.length);
  for (const l of DJ_LINES) { assert.match(l.text, /[가-힣]/); assert.ok(l.text.length <= 48, l.text); }
  assert.ok(DJ_LINES.filter((l) => l.kind === 'flash').length >= 5);
});

test('06. every hour, weather, station and zone has lines of its own', () => {
  for (const part of ['morning', 'lunch', 'afternoon', 'evening', 'night'] as DayPart[]) assert.ok(DJ_LINES.filter((l) => l.parts?.includes(part) && !l.zone).length >= 2, part);
  for (const q of ZONES) assert.ok(DJ_LINES.filter((l) => l.zone === q.id).length >= 2, q.id);
  for (const c of CHANNELS) assert.ok(DJ_LINES.some((l) => l.channel === c.id));
  const text = (id: string): string => DJ_LINES.find((l) => l.id === id)!.text;
  assert.match(text('morning_rush'), /지각/); assert.match(text('lunch_menu'), /참살이/); assert.match(text('afternoon_gap'), /공강/); assert.match(text('night_library'), /중도/);
  assert.match(text('rain_umbrella'), /우산/); assert.match(text('rain_puddle'), /웅덩이/);
});

test('07. a chosen line always fits hour, weather, place and station', () => {
  const picker = new LinePicker(seq());
  for (const channel of [1, 2, 3] as ChannelId[]) for (const part of ['morning', 'lunch', 'afternoon', 'evening', 'night'] as DayPart[]) for (const sky of ['clear', 'cloudy', 'rain'] as Sky[]) for (const zone of [null, ...ZONES.map((q) => q.id)]) for (let i = 0; i < 6; i++) {
    const m = at({ channel, part, sky, zone }), line = picker.pick(m); assert.ok(line && fits(line, m)); picker.remember(line);
  }
});

test('08. the place is talked about first, lines rest before they return, and rain that has just begun is news', () => {
  let local = 0; for (let i = 0; i < 200; i++) if (new LinePicker(seq(i + 1)).pick(at({ zone: 'hospital' }))!.zone === 'hospital') local++;
  assert.ok(local > 110, String(local));
  const picker = new LinePicker(seq(3)), heard: string[] = [];
  for (let i = 0; i < 40; i++) { const l = picker.pick(at({ zone: 'chamsari', part: 'lunch' }))!; picker.remember(l); if (i) assert.notEqual(l.id, heard[heard.length - 1]); heard.push(l.id); }
  assert.equal(new Set(heard.slice(0, 6)).size, 6);
  for (let i = 1; i < 30; i++) assert.deepEqual(new LinePicker(seq(i)).pick(at({ sky: 'rain', zone: 'main_gate' }), (l) => l.sky?.[0] === 'rain')!.sky, ['rain']);
});

test('09. TalkTimer waits 35 to 55 seconds', () => {
  for (const r of [0, 0.5, 1, NaN, 7]) { const t = new TalkTimer(() => r); t.spoke(); assert.ok(t.cooldownS >= COOLDOWN_MIN_S && t.cooldownS <= COOLDOWN_MAX_S); }
  const t = new TalkTimer(() => 0); assert.equal(t.ready, false); for (let i = 0; i < 61; i++) t.update(0.1); assert.equal(t.ready, true);
  t.spoke(); for (let i = 0; i < 349; i++) t.update(0.1); assert.equal(t.ready, false); t.update(0.2); assert.equal(t.ready, true); t.update(NaN); assert.ok(Number.isFinite(t.sinceTalkS));
});

test('10. in a running game talks follow the scene and keep 35 to 55 seconds apart', () => rig((r) => {
  r.w.env.clockMinutes = 9 * 60 + 10; r.w.goto(0, 0); r.w.enter(); let now = 0, talks = 0; const times: number[] = [];
  r.run(420, () => { now += 0.05; if (r.stats.talks !== talks) { talks = r.stats.talks; times.push(now); const l = DJ_LINES.find((q) => q.id === r.stats.lastLine)!; assert.ok(fits(l, at({ part: 'morning', zone: 'main_gate' })), l.id); } });
  assert.ok(times.length >= 7, String(times.length)); times.slice(1).forEach((t, i) => { const gap = t - times[i]!; assert.ok(gap >= COOLDOWN_MIN_S - 0.1 && gap <= COOLDOWN_MAX_S + 0.2, String(gap)); });
}));

test('11. rain makes the next talk a rain talk', () => rig((r) => {
  r.w.enter(); r.run(12); const before = r.stats.talks; assert.equal(before, 1); r.w.env.weather = 'rain'; r.w.env.rain = 1; r.run(56);
  assert.equal(r.stats.talks, before + 1); assert.deepEqual(DJ_LINES.find((l) => l.id === r.stats.lastLine)!.sky, ['rain']); assert.equal(r.stats.sky, 'rain');
}));

test('12. KUBS gives a time signal on the hour, the other stations do not', async () => {
  await rig((r) => {
    r.w.env.clockMinutes = 8 * 60 + 58; r.w.enter(); r.run(4, () => { r.w.env.clockMinutes += 0.05; }); assert.equal(r.stats.talks, 0);
    r.run(6); assert.equal(r.stats.lastLine, 'hour'); assert.match(r.stats.lastText!, /오전 9시/); assert.equal(r.card().dataset.kind, 'hour');
  });
  await rig((r) => { r.w.env.clockMinutes = 8 * 60 + 58; r.w.enter(); r.run(12, () => { r.w.env.clockMinutes += 0.05; }); assert.notEqual(r.stats.lastLine, 'hour'); }, { progress: { [CHANNEL_KEY]: 2 } });
});

// ==== keys, cars, earphones

test('13. a car starts the last station by itself and getting out ends it', () => rig((r) => {
  r.run(1); assert.equal(r.stats.onAir, false); assert.equal(alive(r.a).length, 0);
  r.w.enter(); r.run(1); assert.equal(r.stats.onAir, true); assert.equal(r.stats.channel, 3); assert.equal(r.stats.mode, 'car'); assert.ok(alive(r.a).length > 0); assert.match(r.card().find('afm-freq')!.textContent, /101\.9/);
  r.w.leave(); r.run(3); assert.equal(r.stats.onAir, false); assert.equal(alive(r.a).length, 0); assert.equal(r.a.ctx.state, 'suspended', 'nobody listens');
  r.w.enter('bus'); r.run(1); assert.equal(r.a.ctx.state, 'running'); assert.ok(alive(r.a).length > 0);
}, { progress: { [CHANNEL_KEY]: 3 } }));

test('14. [ and ] change the station in a car, 0 switches off and on', () => rig((r) => {
  r.w.enter(); r.run(0.5); const seen: number[] = [];
  for (const code of ['BracketRight', 'BracketRight', 'BracketRight', 'BracketLeft', 'BracketLeft']) { assert.equal(r.p.key(code), true); r.run(0.6); seen.push(r.stats.channel); }
  assert.deepEqual(seen, [2, 3, 1, 3, 2]);
  r.p.key('Digit0'); r.run(1); assert.equal(r.stats.onAir, false); assert.equal(r.stats.power, 'off'); assert.equal(alive(r.a).length, 0); assert.match(shownText(r)!, /껐습니다/); assert.deepEqual(r.card().find('afm-keys')!.children.map((k) => k.children[0]!.textContent + k.textContent), ['0다시 켜기']);
  r.w.leave(); r.run(0.5); r.w.enter(); r.run(1); assert.equal(r.stats.onAir, false, 'off stays off in the next car');
  r.p.key('Digit0'); r.run(0.5); assert.equal(r.stats.onAir, true); assert.equal(r.stats.channel, 2);
  r.p.key('Digit0'); r.run(0.5); r.p.key('BracketRight'); r.run(0.5); assert.deepEqual([r.stats.onAir, r.stats.channel], [true, 2], 'the first press brings the last station back');
}));

test('15. on foot it is silent until ] puts the earphones in', () => rig((r) => {
  r.run(2); assert.equal(r.p.key('BracketLeft'), false); r.run(0.2); assert.deepEqual([r.stats.onAir, r.stats.channel], [false, 1]);
  r.p.key('BracketRight'); r.run(0.5); assert.deepEqual([r.stats.onAir, r.stats.earphones, r.stats.mode], [true, true, 'foot']); assert.ok(alive(r.a).length > 0);
  r.p.key('BracketLeft'); r.run(0.5); assert.equal(r.stats.channel, 3);
  r.p.key('BracketRight'); r.run(1); assert.equal(r.stats.onAir, false); assert.equal(alive(r.a).length, 0);
  r.p.key('Digit0'); r.run(0.2); assert.equal(r.stats.onAir, true); r.p.key('Digit0'); r.run(0.2); assert.equal(r.stats.onAir, false);
}));

test('16. a kickboard, a tiger and a chair have no radio', () => rig((r) => {
  for (const ride of ['kickboard', 'tiger', 'officeChair']) { r.w.enter(ride); r.run(0.5); assert.deepEqual([r.stats.mode, r.stats.onAir], ['foot', false], ride); r.w.leave(); r.run(0.1); }
  r.w.enter('scooter'); r.run(0.5); assert.equal(r.stats.onAir, true);
}));

test('17. keys are ignored while typing, in menus, with modifiers and behind open drawers', () => rig((r) => {
  const still = (what: string): void => { r.run(0.1); assert.equal(r.stats.earphones, false, what); };
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) { assert.equal(r.p.key('BracketRight', { target: { tagName } }), false); still(tagName); }
  r.p.key('BracketRight', { target: { tagName: 'DIV', isContentEditable: true } }); still('editable');
  r.p.state.active = new El('input'); r.p.key('BracketRight'); still('focus'); r.p.state.active = null;
  for (const more of [{ repeat: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }]) { r.p.key('BracketRight', more); still(JSON.stringify(more)); }
  for (const screen of ['title', 'paused', 'map', 'phone', 'credits'] as const) { r.w.hud.screen = screen; assert.equal(r.p.key('BracketRight'), false); still(screen); } r.w.hud.screen = 'playing';
  r.w.input.context = 'menu'; r.p.key('BracketRight'); still('menu'); r.w.input.context = 'foot';
  r.p.state.modal = true; r.p.key('BracketRight'); r.p.key('Digit0'); still('drawer'); r.p.state.modal = false;
  r.p.key('BracketRight'); r.run(0.1); assert.equal(r.stats.earphones, true);
}));

test('18. the choice is kept in SaveV1.progress of the running game', () => rig((r) => {
  assert.deepEqual(readChoice({ [CHANNEL_KEY]: 2 }), { channel: 2, power: 'on' }); assert.deepEqual(readChoice({ [CHANNEL_KEY]: 2, [POWER_KEY]: 1 }), { channel: 2, power: 'off' });
  for (const v of [0, 4, 1.5, NaN]) assert.equal(readChoice({ [CHANNEL_KEY]: v }), null); assert.equal(readChoice(null), null);
  const p: Record<string, number> = { day: 3 }; writeChoice(p, { channel: 3, power: 'off' }); assert.deepEqual(p, { day: 3, [CHANNEL_KEY]: 3, [POWER_KEY]: 1 }); writeChoice(p, { channel: 1, power: 'on' }); assert.deepEqual(p, { day: 3, [CHANNEL_KEY]: 1 });

  // The module learns about the game on its first tick. Whatever else that tick does is not the matter here.
  const game = { s: r.w.s, g: { progress: { [CHANNEL_KEY]: 2 } as Record<string, number> } };
  try { Game.prototype.script.call(game as unknown as Game, { tick: 0, dt: 1 / 60, timeS: 0 }); } catch { /* this game has no other parts */ }
  r.w.enter(); r.run(0.2); assert.equal(r.stats.channel, 2); r.p.key('BracketRight'); r.run(0.1); assert.equal(game.g.progress[CHANNEL_KEY], 3);
  r.p.key('Digit0'); assert.equal(game.g.progress[POWER_KEY], 1); r.p.key('Digit0'); assert.equal(POWER_KEY in game.g.progress, false);
  game.g.progress = { [CHANNEL_KEY]: 1 }; r.run(0.1); assert.equal(r.stats.channel, 1, 'another save is read again');
}));

// ==== the older radio, missions, danger

test('19. only one of the two radios is heard', () => rig((r) => {
  assert.equal(radioState.now.station, 0, 'the older one waits from the start');
  radioState.set({ station: 2 }); r.w.enter(); assert.equal(radioState.now.station, 0, 'set aside before the first frame in the car'); r.run(0.5); assert.equal(r.stats.onAir, true);
  radioState.next(); r.run(1); assert.deepEqual([r.stats.onAir, r.stats.power], [false, 'base'], 'R hands over'); assert.notEqual(radioState.now.station, 0); assert.equal(alive(r.a).length, 0);
  r.p.key('BracketRight'); r.run(0.5); assert.deepEqual([r.stats.onAir, radioState.now.station], [true, 0]);
  r.w.leave(); r.run(0.2); r.p.key('BracketRight'); r.run(0.2); assert.equal(r.stats.earphones, true); radioState.set({ station: 1, onPhone: true }); r.run(0.2); assert.deepEqual([r.stats.earphones, r.stats.onAir], [false, false]);
  r.w.enter(); r.run(0.2); assert.deepEqual([r.stats.onAir, radioState.now.station], [false, 1], 'the phone keeps playing in the car');
  r.p.key('Digit0'); r.run(0.2); assert.deepEqual([r.stats.onAir, radioState.now.station], [false, 0], '0 is silence');
}));

test('20. subtitles, clocks and results are never touched, and the card gives way at once', () => rig((r) => {
  r.w.enter(); r.w.hud.subtitle = { speaker: '조교', text: '거기 서세요', untilTick: 1e9 }; const line = r.w.hud.subtitle, copy = structuredClone(r.w.hud);
  r.run(70); assert.equal(r.stats.talks, 0); assert.equal(shownText(r), null); assert.equal(r.w.hud.subtitle, line); assert.deepEqual(r.w.hud, copy);
  r.w.hud.subtitle = null; r.run(1.5); assert.equal(r.stats.talks, 0, 'a pause between two subtitles is no invitation'); r.run(1); assert.equal(r.stats.talks, 1); assert.ok(shownText(r));
  r.w.hud.subtitle = line; r.run(0.05); assert.equal(shownText(r), null); r.w.hud.subtitle = null;
  for (const set of [() => { r.w.hud.timer = { label: '배달', remainingS: 60, warnBelowS: 10 }; }, () => { r.w.hud.gauge = { label: '집중', value: 0.5, goodWhenHigh: true }; }, () => { r.w.hud.result = { title: '완료', line: '', rewards: [], medal: 'gold' }; }, () => { r.w.hud.warning = 2; }]) {
    const talks: number = r.stats.talks; set(); r.run(60); assert.equal(r.stats.talks, talks); r.w.hud.timer = r.w.hud.gauge = r.w.hud.result = null; r.w.hud.warning = 0;
  }
}));

test('21. a pursuit and a timed task have their own music', () => rig((r) => {
  r.w.enter(); r.run(1); r.w.hud.warning = 1; r.run(1); assert.deepEqual([r.stats.onAir, r.stats.heard], [true, false]); assert.equal(alive(r.a).length, 0);
  r.w.hud.warning = 0; r.run(0.5); assert.equal(r.stats.heard, true); assert.ok(alive(r.a).length > 0);
  r.w.hud.timer = { label: '배달', remainingS: 60, warnBelowS: 10 }; r.run(1); assert.equal(alive(r.a).length, 0);
}));

// ==== the card

test('22. the card sits at 64px, takes no clicks, fades after 4.5 seconds and its CSS stays inside', () => rig((r) => {
  const css = r.p.head.children[0]!.textContent;
  for (const rule of css.replace(/@media[^{]*\{([\s\S]*?)\}\s*\}/g, '$1}').matchAll(/([^{}]+)\{/g)) for (const one of rule[1]!.split(',')) assert.ok(one.trim().startsWith(':where(.afm-root)'), one);
  assert.match(css, /\.afm-card \{[^}]*top: 64px[^}]*left: 50%[^}]*pointer-events: none/); assert.equal(r.p.ui.children[0]!.className, 'afm-root');
  r.w.enter(); r.run(0.1); assert.ok(shownText(r)); r.run(CARD_S - 0.2); assert.ok(shownText(r)); r.run(0.2); assert.equal(shownText(r), null);
  r.run(3); assert.equal(r.stats.talks, 1); assert.equal(shownText(r), r.stats.lastText); r.run(CARD_S + 0.1); assert.equal(shownText(r), null);
}));

test('23. the card never overlaps a neighbour: it waits, and leaves when one arrives', () => rig((r) => {
  const near = new El('div'); near.box = { left: 600, right: 1000, top: 90, bottom: 200 }; r.p.state.neighbours = [near];
  r.w.enter(); r.run(30); assert.equal(shownText(r), null); assert.equal(r.stats.talks, 0);
  r.p.state.neighbours = []; r.run(1.2); assert.equal(r.stats.talks, 1); assert.ok(shownText(r));
  r.p.state.neighbours = [near]; r.run(0.15); assert.equal(shownText(r), null);
  near.box = { left: 761, right: 866, top: 22, bottom: 70 }; r.run(60); assert.equal(r.stats.talks, 2, 'a narrow card fits beside it'); assert.ok(r.card().classList.contains('narrow'));
  assert.equal(overlaps({ left: 0, top: 0, right: 10, bottom: 10 }, { left: 10, top: 0, right: 20, bottom: 10 }), false);
}));

// ==== sound

test('24. every station plays its own piece with finite values and stays below the voice limit', () => {
  for (const channel of [1, 2, 3] as ChannelId[]) {
    const a = strictAudio(), synth = new RadioSynth(a.ctx, seq()); synth.tune(channel); let most = 0;
    const bar = (60 / SONGS[channel].bpm) * 4; for (let t = 0; t < bar * 18; t += 0.05) { synth.update(); a.pass(0.05); most = Math.max(most, synth.telemetry.voices); }
    assert.ok(synth.telemetry.notes > 150, channel + ': ' + synth.telemetry.notes); assert.ok(most > 3 && most < MAX_VOICES, channel + ': ' + most); assert.equal(synth.telemetry.jingles, channel === 1 ? 2 : 0);
    for (const n of a.nodes) if (n.started !== null) assert.ok(n.stopped !== null && n.stopped > n.started && n.started <= a.ctx.currentTime + LOOKAHEAD_S + 4, 'every source ends');
    synth.dispose();
  }
  assert.ok(KUBS_JINGLE.length >= 5);
});

test('25. NaN, Infinity and negative numbers reach no AudioParam', () => rig((r) => {
  const bad = [NaN, Infinity, -Infinity, -1, 1e300]; let i = 0; r.w.enter();
  r.run(20, () => { const v = bad[i++ % bad.length]!; r.w.env.clockMinutes = v; r.w.env.rain = v; r.w.goto(v, bad[i % bad.length]!); r.m.frame!.ui!({ frameDt: v, alpha: v, tick: 0 }); });
  for (const v of bad) { const a = strictAudio(), synth = new RadioSynth(a.ctx, () => v); synth.setVolumes(v, v); synth.setDuck(v); synth.tune(1); (a.ctx as { currentTime: number }).currentTime = v; for (const c of [2, 3, 1] as const) { synth.tune(c); synth.update(); synth.chimeHour(); synth.cueTalk(true); } synth.dispose(); assert.ok(a.calls > 50); for (const n of a.nodes) for (const p of n.params) assert.ok(Number.isFinite(p.last) && Number.isFinite(p.value)); }
  for (const n of r.a.nodes) for (const p of n.params) assert.ok(Number.isFinite(p.last), p.name);
}));

test('26. leaving a station ends its sounds, a pause of the page is skipped, and volume follows the sliders', () => {
  const a = strictAudio(), synth = new RadioSynth(a.ctx, seq()); for (const c of [1, 2, 3, 1, 2] as ChannelId[]) { synth.tune(c); synth.update(); a.pass(0.1); }
  for (let i = 0; i < 12; i++) { synth.update(); a.pass(0.05); } assert.equal(synth.telemetry.buses, 1);
  const before = synth.telemetry.notes; a.ctx.currentTime += 600; synth.update(); assert.ok(synth.telemetry.notes - before < 30, 'nothing is caught up'); synth.tune(null); synth.update(); a.pass(1); synth.update(); assert.equal(synth.sounding, false); assert.equal(alive(a).length, 0);
  synth.setVolumes(1, 0); assert.equal(a.nodes.filter((n) => n.outs.includes(a.ctx.destination))[0]!.params[0]!.last, 0);
});

test('27. works without AudioContext, document and window', async () => {
  const before = { ...radioState.now }, w = world(), m = createModule(w.s); assert.equal(m.name, MODULE_NAME); assert.equal(typeof document, 'undefined');
  await m.init(); w.enter(); for (let i = 0; i < 400; i++) m.frame!.ui!({ frameDt: 0.05, alpha: 0, tick: i }); const stats = w.s.scene.userData.anamFmDjStats as AnamFmDjStats; assert.equal(stats.onAir, true); assert.equal(stats.talks, 1); m.reset!(1); m.dispose(); m.dispose(); radioState.set(before);
  await rig((r) => { r.w.enter(); r.run(1); assert.equal(r.stats.state, 'headless'); assert.ok(shownText(r)); }, { options: { createContext: () => null } });
});

test('28. the sound waits for a first key or click and sleeps with the page', () => rig((r) => {
  r.w.enter(); r.run(1); assert.equal(r.stats.state, 'waiting'); assert.equal(alive(r.a).length, 0); r.p.fire('pointerdown'); r.run(0.5); assert.ok(alive(r.a).length > 0);
  r.p.document.hidden = true; r.p.fire('document:visibilitychange'); assert.equal(r.a.ctx.state, 'suspended'); r.run(2); assert.equal(r.a.ctx.state, 'suspended'); r.p.document.hidden = false; r.p.fire('document:visibilitychange'); assert.equal(r.a.ctx.state, 'running');
}, { options: { startImmediately: false } }));

test('29. dispose() leaves nothing behind, can be repeated, and init() starts again', () => rig(async (r) => {
  r.w.enter(); r.run(10); const listening = r.p.count(); assert.ok(listening >= 4); r.m.dispose(); r.m.dispose();
  assert.equal(r.p.count(), 0); assert.equal(r.w.handlers(), 0); assert.equal(r.p.ui.children.length, 0); assert.equal(r.p.head.children.length, 0); assert.equal(r.a.ctx.closed, 1); assert.equal(alive(r.a).length, 0); assert.equal(r.a.nodes.filter((n) => n.connected).length, 0);
  assert.equal(r.w.s.scene.userData.anamFmDjStats, undefined); assert.equal(radioState.now.station, 1, 'the older radio is back'); const calls = r.a.calls; settings.set('music', settings.now.music === 0.5 ? 0.6 : 0.5); assert.equal(r.a.calls, calls);
  r.p.key('BracketRight'); r.m.frame!.ui!({ frameDt: 0.05, alpha: 0, tick: 0 }); assert.equal(r.a.calls, calls); await r.m.init(); assert.equal(r.p.count(), listening); assert.equal(r.p.ui.children.length, 1);
}));

test('30. reset() ends the talk and takes the earphones out', () => rig((r) => {
  r.p.key('BracketRight'); r.run(7); assert.equal(r.stats.talks, 1); r.m.reset!(5); assert.equal(shownText(r), null); r.run(1); assert.deepEqual([r.stats.earphones, r.stats.onAir], [false, false]); assert.equal(alive(r.a).length, 0);
}));

test('31. no sound files, no 3D objects, no lights, no colliders, no timers and no Math.random', () => rig((r) => {
  r.w.enter(); r.run(5); assert.equal((r.w.s.scene as unknown as { children: unknown[] }).children.length, 0);
  const dir = ROOT + 'src/audio/anam_fm_dj/', files = readdirSync(dir); assert.ok(files.every((f) => f.endsWith('.ts')), files.join()); let bytes = 0;
  for (const f of files) { bytes += statSync(dir + f).size; assert.doesNotMatch(readFileSync(dir + f, 'utf8'), /from 'three|PointLight|addStatic|addDynamic|setTimeout|setInterval|Math\.random|Date\.now|fetch\(|\.(mp3|ogg|wav|m4a|opus)\b/, f); }
  assert.ok(bytes < 100_000);
}));

test('32. patches/w10_anam_fm_dj_wiring.patch adds one import and one entry right after campusAmbience', () => {
  const now = readFileSync(ROOT + 'src/app/modules.ts', 'utf8'), file = ROOT + 'patches/w10_anam_fm_dj_wiring.patch', patch = readFileSync(file, 'utf8');
  const wired = now.includes("from '../audio/anam_fm_dj/module.ts'");
  const added = patch.split('\n').filter((l) => /^\+(?!\+\+)/.test(l)), removed = patch.split('\n').filter((l) => /^-(?!--)/.test(l));
  assert.equal(added.length, 2); assert.equal(removed.length, 1); assert.equal(added[0], "+import { createModule as anamFmDj } from '../audio/anam_fm_dj/module.ts';"); assert.equal(added[1]!.slice(1).replace('campusAmbience, anamFmDj', 'campusAmbience'), removed[0]!.slice(1));
  assert.deepEqual([...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]), ['src/app/modules.ts']);
  if (wired) assert.match(now, /campusAmbience, anamFmDj\b/); else execFileSync('git', ['apply', '--check', file], { cwd: ROOT, stdio: 'pipe' });
});

// ==== version 2: campus life

const FIRST = 42, PARTS: DayPart[] = ['morning', 'lunch', 'afternoon', 'evening', 'night'], SKIES: Sky[] = ['clear', 'cloudy', 'rain'];
const CLOCKS: Record<DayPart, number[]> = { morning: [480], lunch: [720], afternoon: [900, 1030], evening: [1085, 1200], night: [1380, 180] };
const NEW = DJ_LINES.slice(FIRST), lineOf = (id: string | null): DjLine | undefined => DJ_LINES.find((l) => l.id === id);
/** A save in which everything has been done. */
const everything = (): Record<string, number> => ({
  'stalls.tasted': ALL_TASTED, 'shuttle.rides': 7, 'quiz.solved': ALL_SOLVED, 'boards.read': ALL_READ, 'views.seen': ALL_SEEN,
  ...Object.fromEntries([...ANAM_12_LANDMARKS.map((l) => photoStampKey(l.id)), ...TIGER_BADGES.map((b) => badgeKey(b.id)), ...CODEX_MILESTONES.map((c) => codexKey(c.id))].map((k) => [k, 1])),
  ...Object.fromEntries(SPEED_TRAPS.map((t) => [recordKey(t.id), t.starsKmh[2] * 10])),
});
/** Gives the module a running game, as its first tick does. */
const play = (s: Services, progress: Record<string, number>): { g: { progress: Record<string, number> } } => {
  const game = { s, g: { progress } };
  try { Game.prototype.script.call(game as unknown as Game, { tick: 0, dt: 1 / 60, timeS: 0 }); } catch { /* this game has no other parts */ }
  return game;
};

test('33. the first 42 lines are unchanged and at least 40 new ones follow, all short, Korean and different', () => {
  assert.equal(createHash('sha256').update(JSON.stringify(DJ_LINES.slice(0, FIRST))).digest('hex'), '042c90d8689a309b08f2dce88f321369f8dc261186e68574a222c87245bedc04');
  assert.ok(NEW.filter((l) => !l.feat).length >= 40, String(NEW.length)); assert.ok(DJ_LINES.length >= 64);
  const bare = DJ_LINES.map((l) => l.text.replace(/[^가-힣0-9]/g, '')); assert.equal(new Set(bare).size, bare.length);
  for (const l of NEW) { assert.ok(l.text.length >= 20 && l.text.length <= 44, l.text.length + ' ' + l.text); assert.match(l.text, /[.!?]$/, l.id); assert.doesNotMatch(l.text, /\s\s|undefined|NaN|[A-Za-z]{5,}/, l.id); }
});

test('34. each station talks about campus life in its own way', () => {
  const said = (channel: ChannelId): string => NEW.filter((l) => l.channel === channel).map((l) => l.text).join('\n');
  for (const word of ['셔틀', '전망대', '게시판', '대자보', '시계탑', '상식 퀴즈', '포차', '승차대', '273번', '144번', '인공폭포', '비오톱', '단속', '등굣길', '출근길', '해가 집니다', '비 오는', '밤']) assert.ok(said(1).includes(word), 'KUBS ' + word);
  for (const word of ['중도', '하나스퀘어', '다람쥐길', '전망대', '국물', '노을', '새벽', '골목']) assert.ok(said(2).includes(word), 'lo-fi ' + word);
  for (const word of ['민주광장', '본관', '정문', '셔틀', '자연계', '호랑이 배지', '도감', '단속']) assert.ok(said(3).includes(word), 'cheering ' + word);
  for (const word of ['토스트', '호떡', '어묵', '떡볶이', '컵밥']) assert.ok(NEW.some((l) => l.text.includes(word)), word);
  for (const c of [1, 2, 3] as ChannelId[]) assert.ok(NEW.filter((l) => l.channel === c).length >= 10, String(c));
});

test('35. what the hosts say about numbers and buses agrees with the map', () => {
  const text = (id: string): string => lineOf(id)!.text, buses = (id: string): string[] => linesAt(SHELTER_SITES.find((q) => q.id === id)!).map((l) => l.id).sort();
  assert.deepEqual(buses('anam_station'), ['ku_shuttle', 'seoul_273']); assert.deepEqual(buses('anam_ogeori'), ['seoul_144']);
  assert.match(text('station_bus'), /273번과 고대 셔틀이 섭니다\. 144번은 오거리/); assert.match(text('ogeori_bus'), /144번입니다\. 273번과 셔틀은 안암역/);
  assert.deepEqual([STALL_COUNT, VIEW_COUNT, QUESTION_COUNT, CLOCK_SITES.length, TIGER_BADGES.length, SPEED_TRAPS.length, ANAM_12_LANDMARKS.length], [5, 5, 20, 4, 15, 6, 12]);
  assert.match(text('stalls_open'), /다섯/); assert.match(text('view_count'), /다섯/); assert.match(text('quiz_call'), /스무/); assert.match(text('kubs_night_clock'), /네 곳/); assert.match(text('cheer_badge_hunt'), /열다섯/); assert.match(text('did_speed_all'), /여섯/);
});

test('36. small places are found on the map, speed cameras only by drivers', () => {
  const spots: [number, number, SpotId][] = [[-446, 201, 'anam_station'], [-371, 197, 'anam_station'], [-95, 88, 'minju_plaza'], [-101, -394, 'law_back'], [-253, -70, 'inchon_hill'], [-545, 357, 'black_wall'], [-57, 80, 'biotope']];
  for (const [x, z, id] of spots) assert.ok(spotsAt(x, z, false).includes(id), id);
  for (const t of SPEED_TRAPS) { assert.ok(spotsAt(...t.at, true).includes('speed_road'), t.id); assert.ok(!spotsAt(...t.at, false).includes('speed_road'), t.id); }
  for (const [x, z] of [[600, 600], [NaN, 0], [0, Infinity], [0, 0]] as const) assert.deepEqual(spotsAt(x, z, true), []);
  for (const q of SPOTS) assert.ok(DJ_LINES.some((l) => l.spot === q.id), q.id);
});

test('37. a line asks for its place, minutes and deed, and fits nowhere while they are unknown', () => {
  const sunset = lineOf('kubs_sunset')!, dawn = lineOf('lofi_dawn')!, tent = lineOf('station_tent')!, snack = lineOf('did_snack')!;
  assert.deepEqual([1019, 1020, 1069, 1070].map((clock) => fits(sunset, at({ part: 'afternoon', clock }))), [false, true, true, false]);
  assert.equal(fits(sunset, at({ clock: 1030, sky: 'rain' })), false); assert.equal(fits(sunset, at()), false); assert.equal(fits(sunset, at({ clock: NaN })), false);
  assert.deepEqual([119, 120, 359, 360].map((clock) => fits(dawn, at({ channel: 2, part: 'night', clock }))), [false, true, true, false]);
  assert.equal(fits(tent, at({ part: 'night', spots: ['anam_station'] })), true); assert.equal(fits(tent, at({ part: 'night', spots: ['biotope'] })), false); assert.equal(fits(tent, at({ part: 'night' })), false);
  assert.equal(fits(snack, at({ feats: new Set<FeatId>(['snack']) })), true); assert.equal(fits(snack, at({ feats: new Set<FeatId>(['quiz']) })), false); assert.equal(fits(snack, at()), false);
});

test('38. every single line is heard somewhere, always at a moment it fits', () => {
  const heard = new Set<string>(), feats = new Set(Object.keys(featsOf(null)) as FeatId[]);
  const places: Pick<Moment, 'zone' | 'spots'>[] = [{ zone: null, spots: [] }, ...ZONES.map((q) => ({ zone: q.id, spots: [] })), ...SPOTS.map((q) => { const [x, z] = q.at[0]!; return { zone: zoneAt(x, z)?.id ?? null, spots: spotsAt(x, z, true) }; })];
  for (const channel of [1, 2, 3] as ChannelId[]) for (const part of PARTS) for (const clock of CLOCKS[part]) for (const sky of SKIES) for (const place of places) {
    assert.equal(dayPartOf(clock), part); const picker = new LinePicker(seq(clock + channel)), m: Moment = { channel, part, sky, clock, feats, ...place };
    for (let i = 0; i < 40; i++) { const l = picker.pick(m)!; assert.ok(fits(l, m), l.id); picker.remember(l); heard.add(l.id); }
  }
  assert.deepEqual(DJ_LINES.filter((l) => !heard.has(l.id)).map((l) => l.id), []);
});

test('39. deeds are read as their own modules count them', () => {
  const none = featsOf({}), all = featsOf(everything()); assert.ok(Object.values(none).every((n) => n === 0));
  assert.deepEqual(all, { snack: 5, snack_all: 1, shuttle: 7, quiz: 20, quiz_all: 1, photo: 12, photo_all: 1, speed3: 6, speed_all: 1, badge: 15, badge_all: 1, board: 8, view: 5, codex: CODEX_MILESTONES.length });
  const trap = SPEED_TRAPS[0]!, fast = trap.starsKmh[2] * 10; assert.equal(featsOf({ [recordKey(trap.id)]: fast }).speed3, 1); assert.equal(featsOf({ [recordKey(trap.id)]: fast - 1 }).speed3, 0, 'two stars');
  assert.deepEqual([featsOf({ 'stalls.tasted': 0b101 }).snack, featsOf({ 'quiz.solved': 0b111 }).quiz, featsOf({ 'codex.rank': 3, 'codex.earned': 900 }).codex], [2, 3, 0]);
  for (const id of Object.keys(none)) assert.ok(DJ_LINES.some((l) => l.feat === id && !l.channel && !l.parts && !l.sky && !l.zone && !l.spot && !l.hours), id + ' is answered on every station');
});

test('40. damaged values count as nothing done', () => {
  for (const p of [null, undefined, 7, 'save', [], NaN, true, () => 1, Object.create(null)]) assert.ok(Object.values(featsOf(p)).every((n) => n === 0));
  for (const v of [NaN, Infinity, -Infinity, -1, 'x', '3', null, {}, [], true, 5n, Symbol('x')]) {
    const now = featsOf(Object.fromEntries(Object.keys(everything()).map((k) => [k, v]))); for (const [id, n] of Object.entries(now)) assert.equal(n, 0, id + ' ' + String(v));
  }
  for (const v of [1e300, 0.5, 2 ** 31]) for (const n of Object.values(featsOf(Object.fromEntries(Object.keys(everything()).map((k) => [k, v]))))) assert.ok(Number.isFinite(n) && n >= 0);
});

test('41. a new deed is news until somebody has talked about it, an old one is not', () => {
  const log = new FeatLog(); log.look({ 'stalls.tasted': 1 }); assert.deepEqual([[...log.done], [...log.fresh]], [['snack'], []]);
  log.look({ 'stalls.tasted': 1, 'shuttle.rides': 1 }); assert.deepEqual([...log.fresh], ['shuttle']); log.look({ 'stalls.tasted': 1, 'shuttle.rides': 1 }); assert.deepEqual([...log.fresh], ['shuttle'], 'it waits');
  log.spoken('shuttle'); log.look({ 'stalls.tasted': 1, 'shuttle.rides': 1 }); assert.equal(log.fresh.size, 0); log.look({ 'stalls.tasted': 1, 'shuttle.rides': 2 }); assert.deepEqual([...log.fresh], ['shuttle']);
  log.look(null); assert.equal(log.done.size, 0); log.reset(); log.look(everything()); assert.equal(log.fresh.size, 0, 'another save');

  const feats = new Set<FeatId>(['snack', 'quiz']), share = (m: Partial<Moment>, id: FeatId): number => { let n = 0; for (let i = 0; i < 200; i++) if (new LinePicker(seq(i + 1)).pick(at({ zone: 'hospital', ...m }))!.feat === id) n++; return n; };
  const news = share({ feats, fresh: new Set<FeatId>(['quiz']) }, 'quiz'), old = share({ feats }, 'quiz'); assert.ok(news > 120, 'news ' + news); assert.ok(old > 0 && old < 40, 'old ' + old); assert.equal(share({}, 'quiz'), 0);
});

test('42. in a running game the host answers soon after the deed, and only once in a while', () => rig((r) => {
  const game = play(r.w.s, { 'quiz.solved': 1 }), said: string[] = []; let talks = 0;
  const listen = (seconds: number): void => { r.run(seconds, () => { if (r.stats.talks !== talks) { talks = r.stats.talks; said.push(r.stats.lastLine!); } }); };
  // Not on the full hour, when KUBS would begin with its time signal.
  r.w.env.clockMinutes = 15 * 60 + 20; r.w.enter(); listen(10); assert.equal(said.length, 1); const before = structuredClone(game.g.progress);
  game.g.progress['stalls.tasted'] = 0b100; listen(COOLDOWN_MAX_S * 3); assert.ok(said.slice(1).some((id) => lineOf(id)!.feat === 'snack'), said.join());
  listen(600); assert.ok(said.filter((id) => lineOf(id)?.feat).length < said.length / 2, said.join()); assert.ok(said.every((id) => lineOf(id)!.feat !== 'photo'));
  assert.deepEqual({ ...game.g.progress, 'stalls.tasted': 0 }, { ...before, 'stalls.tasted': 0 }, 'the radio only reads');
}));

test('43. missing, broken and throwing saves never stop the radio', async () => {
  const before = { ...radioState.now };
  const saves: unknown[] = [
    undefined, null, { read: () => { throw new Error('storage is blocked'); } }, { read: () => undefined }, { read: () => null }, { read: () => ({ status: 'corrupt' }) }, { read: () => ({ status: 'ok' }) },
    ...[null, 'x', 5, [], { 'stalls.tasted': 'soup', 'quiz.solved': -3, 'speedtrap.goryeodaero': NaN, 'shuttle.rides': {}, [CHANNEL_KEY]: 'x', [POWER_KEY]: [] }].map((progress) => ({ read: () => ({ status: 'ok', save: { progress } }) })),
  ];
  for (const save of saves) {
    const w = world(); (w.s as unknown as { save: unknown }).save = save; const m = createModule(w.s);
    try { await m.init(); w.enter(); for (let i = 0; i < 2600; i++) m.frame!.ui!({ frameDt: 0.05, alpha: 0, tick: i }); const stats = w.s.scene.userData.anamFmDjStats as AnamFmDjStats; assert.ok(stats.talks >= 3); assert.equal(stats.channel, 1); assert.equal(lineOf(stats.lastLine)!.feat, undefined); m.reset!(1); m.frame!.ui!({ frameDt: 0.05, alpha: 0, tick: 0 }); }
    finally { m.dispose(); radioState.set(before); }
  }
});

test('44. the stored save is parsed once, however long the radio plays', async () => {
  const before = { ...radioState.now }, w = world(everything()), read = w.s.save.read; let reads = 0, feats = 0, talks = 0;
  (w.s.save as { read: () => unknown }).read = () => { reads++; return read(); }; const m = createModule(w.s);
  try {
    await m.init(); w.enter(); const stats = w.s.scene.userData.anamFmDjStats as AnamFmDjStats;
    for (let i = 0; i < 12_000; i++) { m.frame!.ui!({ frameDt: 0.05, alpha: 0, tick: i }); if (stats.talks !== talks) { talks = stats.talks; if (lineOf(stats.lastLine)?.feat) feats++; } }
    assert.equal(reads, 1); assert.ok(talks >= 10); assert.ok(feats > 0 && feats < talks, feats + ' of ' + talks);
  } finally { m.dispose(); radioState.set(before); }
});

test('45. the host names the small place the player is at, and no speed camera to a walker', () => rig((r) => {
  const told = (seconds: number): DjLine[] => { const said: DjLine[] = []; let talks = r.stats.talks; r.run(seconds, () => { if (r.stats.talks !== talks) { talks = r.stats.talks; said.push(lineOf(r.stats.lastLine)!); } }); return said; };
  r.w.env.clockMinutes = 20 * 60 + 20; r.w.goto(-456, 199); r.p.key('BracketRight'); assert.ok(told(170).some((l) => l.spot === 'anam_station'));
  const trap = SPEED_TRAPS.find((t) => t.id === 'jongamro_beophu')!; r.w.goto(...trap.at); assert.ok(told(300).every((l) => l.spot !== 'speed_road'));
  r.w.enter(); assert.ok(told(170).some((l) => l.spot === 'speed_road'));
}));

test('46. a long tour of all places and stations stays finite and leaves nothing behind', () => rig((r) => {
  const game = play(r.w.s, {}), done = Object.entries(everything()), stops = [...ZONES.map((q) => q.from), ...SPOTS.map((q) => q.at[0]!)]; let i = 0; r.w.enter();
  r.run(600, () => {
    if (i % 60 === 0) { const [key, value] = done[(i / 60) % done.length]!; game.g.progress[key] = i % 420 === 0 ? NaN : value; }
    if (i % 400 === 0) r.w.goto(...stops[(i / 400) % stops.length]!);
    if (i % 2400 === 0) r.p.key('BracketRight');
    if (i % 1600 === 0) { const wet = (i / 1600) % 2; r.w.env.weather = wet ? 'rain' : 'clear'; r.w.env.rain = wet; }
    r.w.env.clockMinutes = (17 * 60 + i++ * 0.05) % 1440;
  });
  assert.ok(r.stats.talks >= 10, String(r.stats.talks)); for (const n of r.a.nodes) for (const p of n.params) assert.ok(Number.isFinite(p.last) && Number.isFinite(p.value), p.name);
  assert.ok(alive(r.a).length < MAX_VOICES * 4); assert.equal((r.w.s.scene as unknown as { children: unknown[] }).children.length, 0);
  r.m.dispose(); assert.equal(alive(r.a).length, 0); assert.equal(r.a.nodes.filter((n) => n.connected).length, 0); assert.deepEqual([r.p.count(), r.w.handlers(), r.p.ui.children.length, r.p.head.children.length], [0, 0, 0, 0]);
}));

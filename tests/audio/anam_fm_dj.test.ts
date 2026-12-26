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
  assert.ok(bytes < 165_000);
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
  assert.deepEqual([STALL_COUNT, VIEW_COUNT, QUESTION_COUNT, CLOCK_SITES.length, TIGER_BADGES.length, SPEED_TRAPS.length, ANAM_12_LANDMARKS.length], [5, 5, 30, 4, 15, 6, 12]);
  assert.match(text('stalls_open'), /다섯/); assert.match(text('view_count'), /다섯/); assert.match(text('quiz_call'), /서른/); assert.match(text('kubs_night_clock'), /네 곳/); assert.match(text('cheer_badge_hunt'), /열다섯/); assert.match(text('did_speed_all'), /여섯/);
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
  assert.deepEqual(all, { snack: 5, snack_all: 1, shuttle: 7, quiz: 30, quiz_all: 1, photo: 12, photo_all: 1, speed3: 6, speed_all: 1, badge: 15, badge_all: 1, board: 8, view: 5, codex: CODEX_MILESTONES.length });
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

// ==== version 3: the club fair, food trucks, café terraces, line 6, bikes and the running club

import { ALL_LINES, LINES_V3, newFeatsOf, REACTIONS_V3 } from '../../src/audio/anam_fm_dj/index.ts';
import { FAIR_CLOSES_MIN, FAIR_OPENS_MIN } from '../../src/audio/campus_life_sfx/sites.ts';
import { ACE_TITLE, COMPLETE_KEY, COURSES, recordKey as runKey, starsOf } from '../../src/gameplay/campus_running_club/catalog.ts';
import { LINE_SIGNS } from '../../src/places/anam_bus_shelters/sites.ts';
import { PATIO_SITES } from '../../src/places/anam_cafe_patios/sites.ts';
import { STALL_SITES } from '../../src/places/anam_food_stalls/sites.ts';
import { EXIT_SITES } from '../../src/places/anam_subway_craft/sites.ts';
import { BIKE_STATIONS, BIKES_PER_STATION } from '../../src/places/campus_bike_stations/sites.ts';
import { BOOTH_TEXTS } from '../../src/places/campus_club_fair/booths.ts';
import { ALL_VISITED, BOOTH_COUNT, BOOTH_SITES, VISITED_KEY } from '../../src/places/campus_club_fair/sites.ts';
import { TRUCK_SITES } from '../../src/places/ku_signature_props/sites.ts';

const BEFORE_V3 = 122, anyLine = (id: string | null): DjLine | undefined => ALL_LINES.find((l) => l.id === id), words = (id: string): string => anyLine(id)!.text;
const NUMERALS = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];
/** Three stars on the first n courses, at the slowest time that still earns them. */
const golds = (n: number): Record<string, number> => Object.fromEntries(COURSES.slice(0, n).map((c) => [runKey(c.id), c.goldS * 10]));
const NEW_FEATS: FeatId[] = ['club', 'club_all', 'run3', 'run_all'];

test('47. the 122 older lines are unchanged and at least 60 new ones follow, none longer than 42 letters', () => {
  assert.equal(createHash('sha256').update(JSON.stringify(DJ_LINES.slice(0, BEFORE_V3))).digest('hex'), '6df594bb76f3110ccbfdc877ebb970765473053cf32192759ca246374efbc0cb');
  assert.ok(DJ_LINES.length >= 182, String(DJ_LINES.length)); assert.ok(LINES_V3.length >= 60); assert.deepEqual(DJ_LINES.slice(BEFORE_V3), LINES_V3); assert.deepEqual(ALL_LINES, [...DJ_LINES, ...REACTIONS_V3]);
  assert.equal(new Set(ALL_LINES.map((l) => l.id)).size, ALL_LINES.length); assert.equal(new Set(ALL_LINES.map((l) => l.text.replace(/[^가-힣0-9]/g, ''))).size, ALL_LINES.length);
  for (const l of [...LINES_V3, ...REACTIONS_V3]) {
    assert.ok(l.text.length >= 20 && l.text.length <= 42, l.text.length + ' ' + l.text); assert.match(l.text, /[.!?]$/, l.id);
    assert.doesNotMatch(l.text, /\s\s|undefined|NaN|null|[A-Za-z]{5,}/, l.id); assert.doesNotMatch(l.text, /최고|최강|완벽|역대급|미쳤|대박|존나|씨발|개꿀/, l.id);
  }
});

test('48. every word behind a line is understood as a station, a time, a sky, a place or a deed', () => {
  const zones: string[] = ZONES.map((q) => q.id), spots: string[] = SPOTS.map((q) => q.id), feats = [...Object.keys(featsOf(null)), ...Object.keys(newFeatsOf(null))];
  const all = [...zones, ...spots, ...feats, ...PARTS, ...SKIES, 'late', 'dry', 'flash']; assert.equal(new Set(all).size, all.length, 'no word has two meanings');
  for (const l of ALL_LINES) {
    if (l.zone) assert.ok(zones.includes(l.zone), l.id); if (l.spot) assert.ok(spots.includes(l.spot), l.id); if (l.feat) assert.ok(feats.includes(l.feat), l.id);
    for (const p of l.parts ?? []) assert.ok(PARTS.includes(p), l.id); for (const k of l.sky ?? []) assert.ok(SKIES.includes(k), l.id); if (l.hours) assert.ok(l.hours[0] < l.hours[1] && l.hours[1] <= 1440, l.id);
  }
  assert.deepEqual(anyLine('patio_lamp'), { id: 'patio_lamp', text: words('patio_lamp'), kind: 'dj', channel: 2, spot: 'cafe_patio', parts: ['evening'], sky: ['clear', 'cloudy'] });
  assert.deepEqual(anyLine('fair_band'), { id: 'fair_band', text: words('fair_band'), kind: 'flash', channel: 1, spot: 'minju_plaza', hours: [FAIR_OPENS_MIN, FAIR_CLOSES_MIN] });
});

test('49. every station talks about the new sights in its own way', () => {
  const said = (channel: ChannelId): string => LINES_V3.filter((l) => l.channel === channel).map((l) => l.text).join('\n');
  for (const word of ['동아리 박람회', '밴드', '호영회', '안암나눔', 'KU-BOT', '푸드트럭', '타임어택', '안암역 출구', '고려대역 출구', '통학', '6호선', '따릉이', '273번', '144번']) assert.ok(said(1).includes(word), 'KUBS ' + word);
  for (const word of ['카페 테라스', '참살이길', '법후', '비 오는 날', '스마트 승차대', '막차', '시계탑', '밤']) assert.ok(said(2).includes(word), 'lo-fi ' + word);
  for (const word of ['민주광장 응원단', '러닝 크루', '스프린트', '크림슨 푸드트럭', '캠퍼스', '박수', '머플러']) assert.ok(said(3).includes(word), 'cheering ' + word);
  for (const c of [1, 2, 3] as ChannelId[]) assert.ok(LINES_V3.filter((l) => l.channel === c).length >= 15, String(c));
  assert.ok(LINES_V3.every((l) => l.channel)); assert.ok(LINES_V3.filter((l) => l.channel === 3).every((l) => l.text.includes('!'))); assert.ok(LINES_V3.filter((l) => l.channel === 2).every((l) => !l.text.includes('!')));
  // Every club has its tent mentioned.
  for (const [kind, word] of Object.entries({ cheer: '응원단', band: '밴드', photo: '호영회', robotics: 'KU-BOT', volunteer: '안암나눔', goods: '굿즈' })) { assert.ok(BOOTH_TEXTS.find((q) => q.id === kind)!.name.includes(word), kind); assert.ok(LINES_V3.some((l) => l.text.includes(word)), word); }
});

test('50. numbers, prices, names and buses agree with the modules that own them', () => {
  const n = (count: number): string => NUMERALS[count]!, won = (kind: string): string => STALL_SITES.find((q) => q.kind === kind)!.priceWon.toLocaleString('ko-KR') + '원';
  assert.ok(words('fair_open').includes(n(BOOTH_COUNT) + ' 곳')); assert.ok(words('did_club_all').includes(n(BOOTH_COUNT) + ' 곳')); assert.ok(words('cheer_fair').includes(n(BOOTH_COUNT) + ' 곳'));
  assert.ok(words('truck_two').includes(n(TRUCK_SITES.length) + ' 대')); assert.ok(words('run_open').includes(n(COURSES.length) + ' 코스')); assert.ok(words('patio_ten').includes(n(PATIO_SITES.length) + ' 곳'));
  assert.ok(words('patio_four').includes(n(PATIO_SITES.filter((q) => q.district === 'chamsari').length) + ' 곳')); assert.ok(words('patio_law').includes(n(PATIO_SITES.filter((q) => q.district === 'beophu').length) + ' 곳'));
  assert.ok(words('anam_exits').includes(n(EXIT_SITES.filter((q) => q.station === 'anam').length) + ' 곳')); assert.ok(words('ku_exits').includes(n(EXIT_SITES.filter((q) => q.station === 'korea_univ').length) + ' 곳'));
  assert.ok(words('bike_six').includes(n(BIKE_STATIONS.length) + ' 곳') && words('bike_six').includes(n(BIKES_PER_STATION) + ' 대')); assert.ok(words('bike_gate').includes(BIKE_STATIONS.find((q) => q.id === 'main_gate')!.number));
  assert.ok(words('toast_price').includes(won('toast'))); assert.ok(words('tent_price').includes(won('tent')));
  for (const c of COURSES) assert.equal(words('run_' + c.id), `${c.name}, ${c.place}에서 ${c.lengthM}미터입니다.`);
  const course = (id: string): (typeof COURSES)[number] => COURSES.find((c) => c.id === id)!;
  assert.ok(words('cheer_gold').includes(course('plaza_loop').goldS + '초')); assert.equal(starsOf(course('plaza_loop'), course('plaza_loop').goldS * 10), 3); assert.ok(words('cheer_trail').includes(course('squirrel_trail').lengthM + '미터')); assert.ok(words('cheer_street').includes(course('anam_street_run').lengthM + '미터'));
  for (const id of ['cheer_stars', 'did_run_all', 'did_ace_cheer']) assert.ok(words(id).includes(n(COURSES.length * 3) + ' 개'), id); for (const id of ['did_run_all', 'did_ace_cheer']) assert.ok(words(id).includes(ACE_TITLE), id);

  // Buses: the kind and the number are those on the signs, the colour is the one that is painted there, and the line halts where the host says.
  const stops = (id: string): string[] => linesAt(SHELTER_SITES.find((q) => q.id === id)!).map((l) => l.id), rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const { seoul_273: green, seoul_144: blue } = LINE_SIGNS, [r1, g1, b1] = rgb(green.colour) as [number, number, number], [r2, g2, b2] = rgb(blue.colour) as [number, number, number];
  assert.ok(g1 > r1 && g1 > b1, 'green'); assert.ok(b2 > r2 && b2 > g2, 'blue'); assert.deepEqual([green.number, green.kind, blue.number, blue.kind], ['273', '지선', '144', '간선']);
  assert.equal(words('bus_colours'), `초록 ${green.kind} ${green.number}번은 안암역, 파랑 ${blue.kind} ${blue.number}번은 안암오거리입니다.`); assert.ok(words('ku_bus').includes(`초록 ${green.kind} ${green.number}번`));
  assert.ok(stops('anam_station').includes('seoul_273') && stops('korea_univ_station').includes('seoul_273') && stops('anam_ogeori').includes('seoul_144')); assert.ok(!stops('korea_univ_station').includes('seoul_144'));
  for (const l of ALL_LINES) { if (/273번/.test(l.text)) assert.doesNotMatch(l.text, /간선 273|파랑 지선|파랑 273/, l.id); if (/144번/.test(l.text)) assert.doesNotMatch(l.text, /지선 144|초록 간선|초록 144/, l.id); }
});

test('51. the new places lie exactly where their modules put them', () => {
  const spot = (id: SpotId) => SPOTS.find((q) => q.id === id)!, xz = (list: readonly { x: number; z: number }[]): number[][] => list.map((q) => [q.x, q.z]);
  assert.deepEqual(spot('club_fair').at, xz(BOOTH_SITES)); assert.deepEqual(spot('cafe_patio').at, xz(PATIO_SITES)); assert.deepEqual(spot('bike_station').at, xz(BIKE_STATIONS)); assert.deepEqual(spot('run_start').at, COURSES.map((c) => c.start));
  assert.deepEqual(spot('ku_station').at, xz(EXIT_SITES.filter((q) => q.station === 'korea_univ').map((q) => q.stairs))); assert.deepEqual([...spot('truck_minju').at, ...spot('truck_hana').at], xz(TRUCK_SITES)); assert.deepEqual(TRUCK_SITES.map((q) => q.zone), ['minju_plaza', 'hana_square']);
  for (const q of SPOTS) for (const [x, z] of q.at) { assert.ok(spotsAt(x, z, true).includes(q.id), q.id); assert.ok(!spotsAt(x + q.radius + 900, z + 2000, true).includes(q.id), q.id); }
  // The lines that name a plaza are told on that plaza.
  for (const b of BOOTH_SITES.filter((q) => q.zone === 'minju_plaza')) assert.ok(spotsAt(b.x, b.z, false).includes('minju_plaza'), b.id); for (const b of BOOTH_SITES.filter((q) => q.zone === 'main_hall')) assert.equal(zoneAt(b.x, b.z)?.id, 'main_hall', b.id);
  for (const q of EXIT_SITES.filter((e) => e.station === 'anam' && e.exit <= 2)) assert.ok(spotsAt(q.stairs.x, q.stairs.z, false).includes('anam_station'), q.id); assert.equal(zoneAt(TRUCK_SITES[1]!.x, TRUCK_SITES[1]!.z)?.id, 'science');
});

test('52. the fair is only talked about while it is open, terraces not in the rain, and the last train only at night', () => {
  const every = SPOTS.map((q) => q.id), told = (id: string, clock: number, sky: Sky = 'clear'): boolean => { const l = anyLine(id)!; return fits(l, { channel: l.channel ?? 1, part: dayPartOf(clock), sky, zone: l.zone ?? null, clock, spots: every }); };
  for (const l of LINES_V3.filter((q) => /부스|박람회/.test(q.text) && q.id !== 'fair_over')) assert.deepEqual([FAIR_OPENS_MIN - 1, FAIR_OPENS_MIN, FAIR_CLOSES_MIN - 1, FAIR_CLOSES_MIN].map((m) => told(l.id, m)), [false, true, true, false], l.id);
  assert.deepEqual([FAIR_CLOSES_MIN - 1, FAIR_CLOSES_MIN, 1439, 0].map((m) => told('fair_over', m)), [false, true, true, false]);
  for (const id of ['last_train', 'last_anam', 'last_ku']) assert.deepEqual([1319, 1320, 1439, 0, 720].map((m) => told(id, m)), [false, true, true, false, false], id);
  for (const id of ['patio_ten', 'patio_ice', 'patio_four', 'patio_law']) { assert.ok(told(id, 900), id); assert.ok(!told(id, 900, 'rain'), id); assert.ok(!told(id, 180), id); }
  for (const id of ['patio_wet', 'rain_cup', 'rain_glass', 'rain_roof']) { assert.ok(told(id, 900, 'rain'), id); assert.ok(!told(id, 900), id); }
  // Twelve hours of a fair are not as special as the few minutes of a sunset, so other talks keep their share.
  let fair = 0; for (let i = 0; i < 200; i++) if (new LinePicker(seq(i + 1)).pick(at({ clock: 900 }))!.id === 'fair_open') fair++; assert.ok(fair > 0 && fair < 40, String(fair));
});

test('53. club fair and running club are counted by their own keys', () => {
  assert.deepEqual(newFeatsOf(null), { club: 0, club_all: 0, run3: 0, run_all: 0 }); assert.deepEqual(newFeatsOf({ [VISITED_KEY]: 1 }), { club: 1, club_all: 0, run3: 0, run_all: 0 });
  assert.deepEqual([newFeatsOf({ [VISITED_KEY]: ALL_VISITED - 1 }).club, newFeatsOf({ [VISITED_KEY]: ALL_VISITED - 1 }).club_all], [BOOTH_COUNT - 1, 0]); assert.deepEqual([newFeatsOf({ [VISITED_KEY]: ALL_VISITED }).club, newFeatsOf({ [VISITED_KEY]: ALL_VISITED }).club_all], [BOOTH_COUNT, 1]);
  for (const c of COURSES) assert.deepEqual([c.goldS * 10, c.goldS * 10 + 1, c.bronzeS * 10].map((v) => newFeatsOf({ [runKey(c.id)]: v }).run3), [1, 0, 0], c.id);
  assert.deepEqual([0, 1, 2, 3].map((n) => newFeatsOf(golds(n)).run3), [0, 1, 2, 3]); assert.equal(newFeatsOf(golds(3)).run_all, 0, 'the title comes with its own key'); assert.deepEqual(newFeatsOf({ ...golds(3), [COMPLETE_KEY]: 1 }), { club: 0, club_all: 0, run3: 3, run_all: 1 });
  // The speed cameras have a record key and a complete key as well.
  assert.equal(newFeatsOf(everything()).run3, 0); assert.equal(newFeatsOf({ 'speedtrap.complete': 1 }).run_all, 0); assert.ok(Object.values(featsOf({ ...golds(3), [COMPLETE_KEY]: 1, [VISITED_KEY]: ALL_VISITED })).every((v) => v === 0));
});

test('54. each new deed is answered on every station, and all answers are heard', () => {
  for (const id of NEW_FEATS) assert.ok(REACTIONS_V3.some((l) => l.feat === id && !l.channel && !l.parts && !l.sky && !l.zone && !l.spot && !l.hours), id);
  const heard = new Set<string>(), feats = new Set(NEW_FEATS);
  for (const channel of [1, 2, 3] as ChannelId[]) { const picker = new LinePicker(seq(channel)), m = at({ channel, feats, fresh: feats }); for (let i = 0; i < 60; i++) { const l = picker.pick(m)!; assert.ok(fits(l, m)); picker.remember(l); heard.add(l.id); } }
  assert.deepEqual(REACTIONS_V3.filter((l) => !heard.has(l.id)).map((l) => l.id), []); for (const l of REACTIONS_V3) { assert.equal(fits(l, at({ channel: l.channel ?? 1 })), false, 'nothing is known'); assert.equal(fits(l, at({ channel: l.channel ?? 1, feats: new Set<FeatId>(['snack']) })), false); }
});

test('55. damaged values of the fair and the running club count as nothing done', () => {
  const keys = [VISITED_KEY, COMPLETE_KEY, ...COURSES.map((c) => runKey(c.id))]; for (const p of [undefined, 7, 'save', [], true, Object.create(null)]) assert.ok(Object.values(newFeatsOf(p)).every((n) => n === 0));
  for (const v of [NaN, Infinity, -Infinity, -1, 0, 0.5, 1e300, '1', '3', null, undefined, {}, [], [1], true, 5n, Symbol('x')]) assert.ok(Object.values(newFeatsOf(Object.fromEntries(keys.map((k) => [k, v])))).every((n) => n === 0), String(v));
  assert.equal(newFeatsOf({ [VISITED_KEY]: ALL_VISITED + 1 }).club, 0); assert.equal(newFeatsOf({ [VISITED_KEY]: 1.5 }).club, 0); assert.equal(newFeatsOf({ [COMPLETE_KEY]: 2 }).run_all, 0);
});

test('56. a first tent, the last tent, three stars and the title are news once, and an old save is not', () => {
  const log = new FeatLog(), fresh = (progress: Record<string, number>): FeatId[] => { log.look(progress); const ids = [...log.fresh]; for (const id of ids) log.spoken(id); return ids; };
  assert.deepEqual(fresh({}), []); assert.deepEqual(fresh({ [VISITED_KEY]: 1 }), ['club']); assert.deepEqual(fresh({ [VISITED_KEY]: 1 }), []); assert.deepEqual(fresh({ [VISITED_KEY]: ALL_VISITED }), ['club', 'club_all']);
  const save = { [VISITED_KEY]: ALL_VISITED }; assert.deepEqual(fresh({ ...save, [runKey(COURSES[0]!.id)]: COURSES[0]!.bronzeS * 10 }), [], 'one star'); assert.deepEqual(fresh({ ...save, ...golds(1) }), ['run3']); assert.deepEqual(fresh({ ...save, ...golds(3), [COMPLETE_KEY]: 1 }), ['run3', 'run_all']);
  log.reset(); assert.deepEqual(fresh({ ...save, ...golds(3), [COMPLETE_KEY]: 1 }), [], 'another save'); assert.ok(NEW_FEATS.every((id) => log.done.has(id)));
});

test('57. in a running game the host answers to the fair and to the running club, and writes nothing', () => rig((r) => {
  const game = play(r.w.s, {}); let talks = 0; const said: string[] = [];
  const answered = (id: FeatId, change: Record<string, number>): void => { said.length = 0; Object.assign(game.g.progress, change); const saved = structuredClone(game.g.progress); r.run(COOLDOWN_MAX_S * 4, () => { if (r.stats.talks !== talks) { talks = r.stats.talks; said.push(r.stats.lastLine!); } }); assert.ok(said.some((l) => anyLine(l)?.feat === id), id + ': ' + said.join()); assert.deepEqual(game.g.progress, saved); };
  r.w.env.clockMinutes = 15 * 60 + 20; r.w.enter(); r.run(10); talks = r.stats.talks;
  answered('club', { [VISITED_KEY]: 1 }); answered('club_all', { [VISITED_KEY]: ALL_VISITED }); answered('run3', golds(1)); answered('run_all', { ...golds(3), [COMPLETE_KEY]: 1 });
}));

test('58. the new places are named by the host when the player is there', () => rig((r) => {
  const told = (seconds: number): DjLine[] => { const said: DjLine[] = []; let talks = r.stats.talks; r.run(seconds, () => { if (r.stats.talks !== talks) { talks = r.stats.talks; said.push(anyLine(r.stats.lastLine)!); } }); return said; };
  r.w.env.clockMinutes = 15 * 60 + 20; r.p.key('BracketRight');
  for (const [id, p] of [['club_fair', BOOTH_SITES[5]!], ['truck_hana', TRUCK_SITES[1]!], ['ku_station', EXIT_SITES.find((q) => q.id === 'korea_univ_3')!.stairs], ['cafe_patio', PATIO_SITES[9]!], ['bike_station', BIKE_STATIONS[4]!]] as const) {
    r.w.goto(p.x, p.z); let found = false; for (let i = 0; i < 3 && !found; i++) { found = told(300).some((l) => l.spot === id); r.p.key('BracketLeft'); } assert.ok(found, id);
  }
}));

test('59. the same game hears the same talks, without Math.random and Date.now, and reads the save once', async () => {
  const before = { ...radioState.now }, random = Math.random, now = Date.now, tours: string[][] = [];
  try {
    for (let n = 0; n < 2; n++) {
      const w = world({ [VISITED_KEY]: ALL_VISITED, ...golds(3), [COMPLETE_KEY]: 1 }), read = w.s.save.read; let reads = 0, talks = 0; const said: string[] = [];
      (w.s.save as { read: () => unknown }).read = () => { reads++; return read(); }; const m = createModule(w.s); Math.random = Date.now = () => { throw new Error('not in here'); };
      await m.init(); w.enter(); const stats = w.s.scene.userData.anamFmDjStats as AnamFmDjStats;
      for (let i = 0; i < 24_000; i++) { if (i % 2000 === 0) { const p = SPOTS[(i / 2000) % SPOTS.length]!.at[0]!; w.goto(p[0], p[1]); } m.frame!.ui!({ frameDt: 0.05, alpha: 0, tick: i }); if (stats.talks !== talks) { talks = stats.talks; said.push(stats.lastLine!); } }
      m.dispose(); Math.random = random; Date.now = now; assert.equal(reads, 1); tours.push(said);
    }
  } finally { Math.random = random; Date.now = now; radioState.set(before); }
  assert.ok(tours[0]!.length >= 20); assert.deepEqual(tours[0], tours[1]); assert.ok(tours[0]!.some((id) => NEW_FEATS.includes(anyLine(id)?.feat as FeatId)), 'an old deed is mentioned now and then');
});

test('60. a frame without a talk makes no objects', () => {
  // In a process of its own, because the other tests change how the engine compiles the frame. So little time passes that the host never speaks.
  const script = `
    const { createAnamFmDj } = await import(process.argv[1] + 'src/audio/anam_fm_dj/index.ts'), { emptyHud } = await import(process.argv[1] + 'src/contracts/hud.ts');
    const me = { archetype: 'player', position: { x: -134, y: 0, z: -93 }, vehicle: 2 }, ride = { archetype: 'sedan', position: me.position, vehicle: null }, hud = emptyHud(); hud.screen = 'playing';
    const s = { environment: { clockMinutes: 900, weather: 'clear', rain: 0, wetness: 0, night: 0 }, hud, input: { context: 'foot' }, scene: { userData: {}, children: [] }, events: { on: () => () => {} }, entities: { playerId: 1, get: (id) => (id === 1 ? me : ride) }, save: { read: () => ({ status: 'empty' }) } };
    const m = createAnamFmDj(s, { createContext: () => null, startImmediately: true }), step = { frameDt: 1e-6, alpha: 0, tick: 0 }; await m.init();
    const run = (n) => { const from = process.memoryUsage().heapUsed; for (let i = 0; i < n; i++) m.frame.ui(step); return (process.memoryUsage().heapUsed - from) / n; };
    run(50000); const each = Array.from({ length: 11 }, () => run(10000)).sort((a, b) => a - b); console.log(JSON.stringify({ bytes: each[5], heard: s.scene.userData.anamFmDjStats.heard, zone: s.scene.userData.anamFmDjStats.zone }));`;
  const { bytes, heard, zone } = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script, ROOT], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) as { bytes: number; heard: boolean; zone: string };
  // A few numbers that the engine keeps on the heap. One small object for each zone or frame would be far more.
  assert.deepEqual([heard, zone], [true, 'main_hall']); assert.ok(bytes <= 100, bytes + ' bytes in a frame');
});

test('61. a tour of the new places with broken values stays finite, and dispose() leaves nothing behind', async () => {
  await rig((r) => {
    const game = play(r.w.s, {}); r.w.enter(); let i = 0; const deeds = [{ [VISITED_KEY]: NaN }, { [VISITED_KEY]: ALL_VISITED }, golds(2), { [COMPLETE_KEY]: -1 }, { ...golds(3), [COMPLETE_KEY]: 1 }];
    r.run(400, () => { if (i % 500 === 0) { const p = SPOTS[(7 + i / 500) % SPOTS.length]!.at[0]!; r.w.goto(p[0], p[1]); Object.assign(game.g.progress, deeds[(i / 500) % deeds.length]); } if (i % 1700 === 0) r.p.key('BracketRight'); i++; });
    assert.ok(r.stats.talks >= 7); for (const n of r.a.nodes) for (const p of n.params) assert.ok(Number.isFinite(p.last) && Number.isFinite(p.value), p.name);
    r.m.dispose(); r.m.dispose(); assert.equal(alive(r.a).length, 0); assert.equal(r.a.nodes.filter((n) => n.connected).length, 0); assert.deepEqual([r.p.count(), r.w.handlers(), r.p.ui.children.length, r.p.head.children.length], [0, 0, 0, 0]); assert.equal(r.w.s.scene.userData.anamFmDjStats, undefined);
  });
});

// ==== version 4: drift zones, lanterns at night, sports, buskers, history panels, cats, coffee, the quiz, street news and eight new deeds

import { featsV4Of, LINES_V4, numeral, REACTIONS_V4, RIDER_DELIVERIES, SPOKEN_LINES } from '../../src/audio/anam_fm_dj/index.ts';
import { createEnvironment } from '../../src/app/environment.ts';
import { DONE_KEY, PICKUP_HUBS } from '../../src/gameplay/anam_delivery_express/catalog.ts';
import { COMPLETE_KEY as DRIFT_COMPLETE_KEY, COMPLETE_TITLE as DRIFT_TITLE, DRIFT_ZONES, recordKey as driftKey, TOTAL_STARS, ZONE_COUNT } from '../../src/gameplay/anam_drift_zones/catalog.ts';
import { ALL_FOUND, COMPLETE_TITLE as STATUE_TITLE, FOUND_KEY, TIGER_TOTAL } from '../../src/gameplay/campus_hidden_tigers/catalog.ts';
import { MILESTONES, QUIZ_SPOTS, ROUND_SIZE } from '../../src/gameplay/campus_quiz/catalog.ts';
import { EVENT_COUNT, inSeason, type Catalog } from '../../src/gameplay/dynamic_events/catalog.ts';
import { glowOf, LANTERN_SPANS } from '../../src/places/anam_night_lanterns/sites.ts';
import { KIOSK_SITES } from '../../src/places/anam_v4_props_b2/sites.ts';
import { BUSKING_SITES, isPerforming, TIP_WON } from '../../src/places/campus_busking/sites.ts';
import { ALL_FED, COMPLETE_TITLE as CAT_TITLE, FED_KEY, SHELTER_COUNT, SHELTER_SITES as CAT_SITES } from '../../src/places/campus_cat_shelters/sites.ts';
import { COMPLETE_TITLE as HISTORY_TITLE, HISTORY_SITES } from '../../src/places/campus_history_walk/sites.ts';
import { PROP_SITES } from '../../src/places/campus_sports_craft/sites.ts';

const BEFORE_V4 = 182, V4_FEATS = ['feed', 'feed_all', 'ride', 'rider', 'statue', 'statue_all', 'drift', 'drift_all'] as const satisfies readonly FeatId[];
const V4_SPOTS: SpotId[] = ['drift_gaeunsa', 'drift_inchon', 'drift_ogeori', 'drift_beophu', 'lantern_chamsari', 'lantern_beophu', 'lantern_anam', 'nokji_field', 'hwajeong_gym', 'aegineung', 'busking_minju', 'busking_chamsari', 'busking_hana', 'history_panel', 'cat_shelter', 'coffee_kiosk', 'quiz_spot'];
const spoken = (id: string | null): DjLine | undefined => SPOKEN_LINES.find((l) => l.id === id), wordsV4 = (id: string): string => spoken(id)!.text;
const NOTHING = Object.fromEntries(V4_FEATS.map((id) => [id, 0]));
/** The lowest scores that still earn three stars, in the first n zones. */
const drifts = (n: number): Record<string, number> => Object.fromEntries(DRIFT_ZONES.slice(0, n).map((q) => [driftKey(q.id), q.goals[2]]));
const allV4 = (): Record<string, number> => ({ [FED_KEY]: ALL_FED, [DONE_KEY]: RIDER_DELIVERIES, [FOUND_KEY]: ALL_FOUND, ...drifts(ZONE_COUNT), [DRIFT_COMPLETE_KEY]: 1 });
/** Whether a line may be told at its own place at this minute. */
const toldAt = (l: DjLine, clock: number, sky: Sky): boolean => fits(l, { channel: l.channel ?? 1, part: dayPartOf(clock), sky, zone: l.zone ?? null, clock, spots: l.spot ? [l.spot] : [] });
const minutes = Array.from({ length: 1440 }, (_, m) => m);
/** Hours of talk need no sound, and the strict AudioContext above keeps every note it ever played. */
const silent = { options: { createContext: () => null } };

test('62. the 188 older lines are unchanged, and at least 60 new ones make 248 or more', () => {
  assert.equal(createHash('sha256').update(JSON.stringify([...DJ_LINES.slice(0, BEFORE_V4), ...REACTIONS_V3])).digest('hex'), '0c32ec94ecd9087f776148b566ab957a6e9f96e7024beef1c0872506e933199b');
  assert.deepEqual(DJ_LINES.slice(BEFORE_V4), LINES_V4); assert.deepEqual(LINES_V3.slice(BEFORE_V4 - BEFORE_V3), LINES_V4); assert.deepEqual(SPOKEN_LINES, [...ALL_LINES, ...REACTIONS_V4]);
  assert.ok(LINES_V4.length >= 60, String(LINES_V4.length)); assert.equal(REACTIONS_V4.length, 8); assert.ok(ALL_LINES.length >= 248, String(ALL_LINES.length));
  assert.equal(new Set(SPOKEN_LINES.map((l) => l.id)).size, SPOKEN_LINES.length); assert.equal(new Set(SPOKEN_LINES.map((l) => l.text.replace(/[^가-힣0-9]/g, ''))).size, SPOKEN_LINES.length);
  for (const l of [...LINES_V4, ...REACTIONS_V4]) {
    assert.ok(l.text.length >= 20 && l.text.length <= 42, l.text.length + ' ' + l.text); assert.match(l.text, /[.!?]$/, l.id);
    assert.doesNotMatch(l.text, /\s\s|undefined|NaN|null|\[object|[A-Za-z]{5,}/, l.id); assert.doesNotMatch(l.text, /최고|최강|완벽|역대급|미쳤|대박|존나|씨발|개꿀/, l.id);
  }
});

test('63. every new sight has its talk, and each station keeps its own voice', () => {
  const said = (channel: ChannelId): string => LINES_V4.filter((l) => l.channel === channel).map((l) => l.text).join('\n');
  for (const word of ['드리프트 존', '헤어핀', '초롱', '녹지운동장', '화정체육관', '애기능', '버스킹', '역사 산책', '급식소', '키오스크', '상식 퀴즈', '황금 호랑이', '퀵배달', '거리 소식', '붕어빵', '구급차']) assert.ok(said(1).includes(word), 'KUBS ' + word);
  for (const word of ['S커브', '초롱', '녹지운동장', '화정체육관', '애기능', '버스킹', '연도', '밥그릇', '키오스크', '퀴즈', '새벽']) assert.ok(said(2).includes(word), 'lo-fi ' + word);
  for (const word of ['드리프트', '초롱', '녹지운동장', '화정체육관', '애기능', '버스킹', '패널', '고양이', '커피', '서른 문항', '라이더', '응원봉']) assert.ok(said(3).includes(word), 'cheering ' + word);
  for (const c of [1, 2, 3] as ChannelId[]) assert.ok(LINES_V4.filter((l) => l.channel === c).length >= 15, String(c));
  assert.ok(LINES_V4.filter((l) => l.channel === 3).every((l) => l.text.includes('!'))); assert.ok(LINES_V4.filter((l) => l.channel === 2).every((l) => !l.text.includes('!')));
});

test('64. the new places lie exactly where their modules put them, and drift zones are for drivers', () => {
  const lies = (id: SpotId): readonly (readonly [number, number])[] => SPOTS.find((q) => q.id === id)!.at, xz = (list: readonly { x: number; z: number }[]): number[][] => list.map((q) => [q.x, q.z]);
  assert.deepEqual(SPOTS.slice(-V4_SPOTS.length).map((q) => q.id), V4_SPOTS); for (const id of V4_SPOTS) assert.ok(LINES_V4.some((l) => l.spot === id), id);
  for (const [id, zone] of [['drift_gaeunsa', 'gaeunsa_hairpin'], ['drift_inchon', 'inchon_hill_bend'], ['drift_ogeori', 'anam_ogeori_corner'], ['drift_beophu', 'beophu_s_curve']] as const) {
    assert.deepEqual(lies(id), DRIFT_ZONES.find((q) => q.id === zone)!.points.map(([x, z]) => [x, z]), id);
    for (const [x, z] of lies(id)) { assert.ok(spotsAt(x, z, true).includes(id), id); assert.ok(!spotsAt(x, z, false).includes(id), id + ' on foot'); }
  }
  for (const [id, district] of [['lantern_chamsari', 'chamsari'], ['lantern_beophu', 'beophu'], ['lantern_anam', 'godae_ap']] as const) assert.deepEqual(lies(id), LANTERN_SPANS.filter((q) => q.district === district).map((q) => [(q.a[0] + q.b[0]) / 2, (q.a[1] + q.b[1]) / 2]), id);
  for (const id of ['nokji_field', 'hwajeong_gym', 'aegineung'] as const) assert.deepEqual(lies(id), xz(PROP_SITES.filter((q) => q.zone === id)), id);
  for (const [id, stage] of [['busking_minju', 'minju_square'], ['busking_chamsari', 'chamsari_corner'], ['busking_hana', 'hana_square']] as const) assert.deepEqual(lies(id), xz(BUSKING_SITES.filter((q) => q.id === stage)), id);
  assert.deepEqual(lies('history_panel'), xz(HISTORY_SITES)); assert.deepEqual(lies('cat_shelter'), xz(CAT_SITES)); assert.deepEqual(lies('coffee_kiosk'), xz(KIOSK_SITES)); assert.deepEqual(lies('quiz_spot'), QUIZ_SPOTS.map((q) => q.at));
  for (const id of V4_SPOTS.slice(4)) for (const [x, z] of lies(id)) assert.ok(spotsAt(x, z, false).includes(id), id);
  // Lines that name one panel or one cat are told around it.
  const hall = HISTORY_SITES.find((q) => q.id === 'main_hall_1934')!, black = CAT_SITES.find((q) => q.id === 'minju_black')!; assert.equal(zoneAt(hall.x, hall.z)?.id, 'main_hall'); assert.equal(spoken('history_hall')!.zone, 'main_hall'); assert.ok(spotsAt(black.x, black.z, false).includes('minju_plaza')); assert.equal(spoken('cat_minju')!.spot, 'minju_plaza');
});

test('65. lanterns are only talked about while they shine, at every minute of the day', () => {
  const lanterns = LINES_V4.filter((l) => l.text.includes('초롱')), { port } = createEnvironment(); assert.ok(lanterns.length >= 8, String(lanterns.length)); assert.ok(lanterns.filter((l) => l.spot?.startsWith('lantern_')).length >= 7);
  for (const l of lanterns) {
    let told = 0; for (const m of minutes) for (const sky of SKIES) if (toldAt(l, m, sky)) { told++; port.setClock(m); assert.ok(glowOf(port.night) > 0.9, l.id + ' at ' + m); }
    assert.ok(told >= 700, l.id + ' ' + told);
  }
  for (const id of ['lantern_chamsari', 'lantern_beophu', 'lantern_anam'] as const) { const [x, z] = SPOTS.find((q) => q.id === id)!.at[0]!, m = (clock: number): Moment => ({ channel: 2, part: dayPartOf(clock), sky: 'clear', zone: null, clock, spots: spotsAt(x, z, false) }); const told = (clock: number): number => LINES_V4.filter((l) => l.spot === id && fits(l, m(clock))).length; assert.ok(told(1200) > 0 && told(180) > 0, id); assert.equal(told(720), 0, id); }
  // Whatever says evening, night or dawn is not told in daylight either.
  for (const l of LINES_V4.filter((q) => /밤길|오르는 밤|늦은 밤|새벽|해가 진|밤 응원/.test(q.text))) for (const m of [480, 720, 900, 1030]) for (const sky of SKIES) assert.ok(!toldAt(l, m, sky), l.id + ' at ' + m);
});

test('66. buskers are only announced while they play', () => {
  const stages = LINES_V4.filter((l) => /버스킹|이 무대|재즈/.test(l.text) && l.id !== 'busk_rain'); assert.ok(stages.length >= 7);
  for (const l of stages) { let told = 0; for (const m of minutes) for (const sky of SKIES) if (toldAt(l, m, sky)) { told++; assert.ok(isPerforming({ clockMinutes: m, weather: sky, rain: sky === 'rain' ? 1 : 0 }), l.id + ' at ' + m + ' ' + sky); } assert.ok(told > 0, l.id); }
  for (const sky of SKIES) assert.equal(toldAt(spoken('busk_rain')!, 1100, sky), sky === 'rain');
});

test('67. street news keeps the hours, the weather and the place of the event behind it', () => {
  const { events } = JSON.parse(readFileSync(ROOT + 'public/content/events/world_events.json', 'utf8')) as Catalog; assert.equal(events.length, EVENT_COUNT);
  const behind: Record<string, number> = { news_bun: 5, news_flyer: 3, news_school: 8, news_siren: 20, news_gown: 27, news_parked: 17, news_umbrella: 13, news_dawn: 18, news_garden: 25, news_strings: 30, news_snack: 40, cheer_sticks: 33, cheer_flag: 9, cheer_late_run: 10 };
  for (const l of LINES_V4.filter((q) => q.id.startsWith('news_') && q.id !== 'news_forty')) assert.ok(behind[l.id], l.id);
  for (const [id, no] of Object.entries(behind)) {
    const l = spoken(id)!, e = events.find((q) => q.no === no)!, at0 = e.spots[e.at]!; let told = 0;
    for (const m of minutes) for (const sky of SKIES) if (toldAt(l, m, sky)) { told++; assert.ok(inSeason(e.when, { clockMinutes: m, weather: sky }), id + ' at ' + m + ' ' + sky); }
    assert.ok(told > 0, id); if (l.zone) assert.equal(zoneAt(at0.x, at0.z)?.id, l.zone, id); if (l.spot) assert.ok(spotsAt(at0.x, at0.z, false).includes(l.spot), id);
  }
});

test('68. numbers, names and titles agree with the modules that own them', () => {
  assert.deepEqual([1, 2, 5, 10, 11, 12, 20, 21, 30, 40, 99, 100, 0].map(numeral), ['한', '두', '다섯', '열', '열한', '열두', '스무', '스물한', '서른', '마흔', '아흔아홉', '100', '0']);
  const has = (id: string, ...parts: string[]): void => { for (const p of parts) assert.ok(wordsV4(id).includes(p), id + ' ' + p); };
  has('drift_open', numeral(ZONE_COUNT) + ' 곳', numeral(TOTAL_STARS) + ' 개'); has('cheer_drift', numeral(TOTAL_STARS) + ' 개', DRIFT_TITLE);
  DRIFT_ZONES.forEach((q, i) => has(['drift_hairpin', 'drift_hill', 'drift_corner', 'drift_curve'][i]!, q.name));
  for (const [id, district] of [['lantern_six', 'chamsari'], ['lantern_law', 'beophu']] as const) has(id, numeral(LANTERN_SPANS.filter((q) => q.district === district).length) + ' 줄');
  has('field_goals', numeral(PROP_SITES.filter((q) => q.kind === 'goal').length) + ' 개'); has('cheer_flags', numeral(PROP_SITES.filter((q) => q.kind === 'corner_flag').length) + ' 개'); for (const kind of ['pullup_bars', 'parallel_bars']) assert.ok(PROP_SITES.some((q) => q.kind === kind && q.zone === 'hwajeong_gym'), kind);
  has('busk_three', numeral(BUSKING_SITES.length) + ' 곳', '오후 3시'); has('busk_song', BUSKING_SITES.find((q) => q.id === 'minju_square')!.song); has('busk_tip', TIP_WON.toLocaleString('ko-KR') + '원');
  has('history_six', numeral(HISTORY_SITES.length) + ' 곳', '1905년'); has('history_hall', '1934년'); has('cheer_history', numeral(HISTORY_SITES.length) + ' 곳', HISTORY_TITLE);
  has('cat_five', numeral(SHELTER_COUNT) + ' 곳'); has('cat_minju', CAT_SITES.find((q) => q.id === 'minju_black')!.name); has('kiosk_three', numeral(KIOSK_SITES.length) + ' 곳');
  has('quiz_thirty', numeral(QUESTION_COUNT) + ' 문항'); has('quiz_mark', numeral(ROUND_SIZE) + ' 문제'); has('cheer_quiz', numeral(QUESTION_COUNT) + ' 문항', MILESTONES.find((q) => q.at === QUESTION_COUNT)!.title);
  has('statue_ten', numeral(TIGER_TOTAL) + ' 개'); has('rider_hubs', numeral(PICKUP_HUBS.length) + ' 곳'); has('news_forty', numeral(EVENT_COUNT) + ' 가지');
  has('did_feed_all', numeral(SHELTER_COUNT) + ' 곳', CAT_TITLE); has('did_rider', numeral(RIDER_DELIVERIES) + ' 번'); has('did_statue_all', numeral(TIGER_TOTAL) + ' 개', STATUE_TITLE); has('did_drift_all', numeral(TOTAL_STARS) + ' 개', DRIFT_TITLE);
  assert.deepEqual([STATUE_TITLE, DRIFT_TITLE, RIDER_DELIVERIES], ['고대 황금호랑이 수호자', '안암 드리프트 킹', 5]);
});

test('69. the eight new deeds are counted by the keys of their modules', () => {
  const only = (progress: unknown, ...ids: string[]): void => assert.deepEqual(featsV4Of(progress), { ...NOTHING, ...Object.fromEntries(ids.map((id) => [id, 1])) });
  only(null); only({}); only(allV4(), ...V4_FEATS);
  for (let i = 0; i < SHELTER_COUNT; i++) { only({ [FED_KEY]: 1 << i }, 'feed'); only({ [FED_KEY]: ALL_FED ^ (1 << i) }, 'feed'); } only({ [FED_KEY]: ALL_FED }, 'feed', 'feed_all');
  only({ [DONE_KEY]: 1 }, 'ride'); only({ [DONE_KEY]: 4 }, 'ride'); only({ [DONE_KEY]: 5 }, 'ride', 'rider'); only({ [DONE_KEY]: 400 }, 'ride', 'rider');
  for (let i = 0; i < TIGER_TOTAL; i++) { only({ [FOUND_KEY]: 1 << i }, 'statue'); only({ [FOUND_KEY]: ALL_FOUND ^ (1 << i) }, 'statue'); } only({ [FOUND_KEY]: ALL_FOUND }, 'statue', 'statue_all');
  for (const q of DRIFT_ZONES) { only({ [driftKey(q.id)]: q.goals[0] - 1 }); only({ [driftKey(q.id)]: q.goals[0] }, 'drift'); only({ ...drifts(ZONE_COUNT), [DRIFT_COMPLETE_KEY]: 1, [driftKey(q.id)]: q.goals[2] - 1 }, 'drift'); }
  only(drifts(ZONE_COUNT), 'drift'); only({ [DRIFT_COMPLETE_KEY]: 1 }); only({ ...drifts(ZONE_COUNT), [DRIFT_COMPLETE_KEY]: 1 }, 'drift', 'drift_all');
  // The older deeds do not notice the new keys, nor the new ones the older keys.
  assert.deepEqual(featsOf(allV4()), featsOf(null)); assert.deepEqual(newFeatsOf(allV4()), newFeatsOf(null)); only({ ...everything(), ...golds(3), [COMPLETE_KEY]: 1, [VISITED_KEY]: ALL_VISITED });
});

test('70. damaged values of the new keys count as nothing done', () => {
  const keys = Object.keys(allV4()); for (const p of [undefined, null, 7, 'save', [], true, NaN, () => 1, Object.create(null)]) assert.deepEqual(featsV4Of(p), NOTHING);
  for (const v of [NaN, Infinity, -Infinity, -1, 0, 0.5, '1', '31', null, undefined, {}, [], [1], true, 5n, Symbol('x')]) assert.deepEqual(featsV4Of(Object.fromEntries(keys.map((k) => [k, v]))), NOTHING, String(v));
  assert.deepEqual(featsV4Of({ [FED_KEY]: ALL_FED + 1, [FOUND_KEY]: ALL_FOUND + 1 }), NOTHING); assert.deepEqual(featsV4Of({ [FED_KEY]: 1.5, [FOUND_KEY]: 1.5 }), NOTHING);
  for (const v of [2, -1, NaN, '1', true]) assert.equal(featsV4Of({ ...drifts(ZONE_COUNT), [DRIFT_COMPLETE_KEY]: v }).drift_all, 0, String(v)); for (const v of [1e300, 2 ** 31]) assert.ok(Object.values(featsV4Of(Object.fromEntries(keys.map((k) => [k, v])))).every((n) => n === 0 || n === 1));
});

test('71. each new deed has one answer on every station, and all eight are heard', () => {
  assert.deepEqual(REACTIONS_V4.map((l) => l.feat), V4_FEATS); for (const l of REACTIONS_V4) assert.deepEqual(Object.keys(l).sort(), ['feat', 'id', 'kind', 'text'], l.id);
  for (const channel of [1, 2, 3] as ChannelId[]) for (const id of V4_FEATS) {
    const feats = new Set<FeatId>([id]); let news = 0; for (let i = 0; i < 100; i++) if (new LinePicker(seq(i + 1)).pick(at({ channel, feats, fresh: feats }))!.feat === id) news++; assert.ok(news > 50, id + ' ' + news);
    const l = REACTIONS_V4.find((q) => q.feat === id)!; assert.equal(fits(l, at({ channel })), false); assert.equal(fits(l, at({ channel, feats: new Set(V4_FEATS.filter((q) => q !== id)) })), false, id);
  }
});

test('72. the first and the last are news once, more of the same is not, and an old save is not', () => {
  const log = new FeatLog(), fresh = (progress: Record<string, number>): FeatId[] => { log.look(progress); const ids = [...log.fresh]; for (const id of ids) log.spoken(id); return ids; };
  assert.deepEqual(fresh({}), []); assert.deepEqual(fresh({ [FED_KEY]: 1 }), ['feed']); assert.deepEqual(fresh({ [FED_KEY]: 3 }), [], 'the second bowl'); assert.deepEqual(fresh({ [FED_KEY]: ALL_FED }), ['feed_all']);
  const fed = { [FED_KEY]: ALL_FED }; assert.deepEqual([1, 2, 4, 5, 6].map((n) => fresh({ ...fed, [DONE_KEY]: n })), [['ride'], [], [], ['rider'], []]);
  const rode = { ...fed, [DONE_KEY]: 6 }; assert.deepEqual([1, 3, ALL_FOUND].map((n) => fresh({ ...rode, [FOUND_KEY]: n })), [['statue'], [], ['statue_all']]);
  const found = { ...rode, [FOUND_KEY]: ALL_FOUND }; assert.deepEqual(fresh({ ...found, ...drifts(1) }), ['drift']); assert.deepEqual(fresh({ ...found, ...drifts(3) }), []); assert.deepEqual(fresh({ ...found, ...drifts(4), [DRIFT_COMPLETE_KEY]: 1 }), ['drift_all']);
  log.reset(); assert.deepEqual(fresh(allV4()), [], 'another save'); assert.ok(V4_FEATS.every((id) => log.done.has(id)));
});

test('73. in a running game the host answers to all eight deeds, and writes nothing', () => rig((r) => {
  const game = play(r.w.s, {}); let talks = 0; const said: string[] = [];
  const answered = (id: FeatId, change: Record<string, number>): void => { said.length = 0; Object.assign(game.g.progress, change); const saved = structuredClone(game.g.progress); r.run(COOLDOWN_MAX_S * 5, () => { if (r.stats.talks !== talks) { talks = r.stats.talks; said.push(r.stats.lastLine!); assert.equal(spoken(r.stats.lastLine)?.text, r.stats.lastText); } }); assert.ok(said.some((l) => spoken(l)?.feat === id), id + ': ' + said.join()); assert.deepEqual(game.g.progress, saved); };
  r.w.env.clockMinutes = 15 * 60 + 20; r.w.enter(); r.run(10); talks = r.stats.talks;
  answered('feed', { [FED_KEY]: 1 }); answered('feed_all', { [FED_KEY]: ALL_FED }); answered('ride', { [DONE_KEY]: 1 }); answered('rider', { [DONE_KEY]: 5 }); answered('statue', { [FOUND_KEY]: 1 }); answered('statue_all', { [FOUND_KEY]: ALL_FOUND }); answered('drift', drifts(1)); answered('drift_all', { ...drifts(4), [DRIFT_COMPLETE_KEY]: 1 });
}, silent));

test('74. the host names every new place when the player is there, and drift zones only to a driver', () => rig((r) => {
  const told = (seconds: number): DjLine[] => { const said: DjLine[] = []; let talks = r.stats.talks; r.run(seconds, () => { if (r.stats.talks !== talks) { talks = r.stats.talks; if (r.stats.lastLine !== 'hour') said.push(spoken(r.stats.lastLine)!); } }); return said; };
  const visit = (id: SpotId): boolean => { const [x, z] = SPOTS.find((q) => q.id === id)!.at[0]!; r.w.goto(x, z); for (let i = 0; i < 9; i++) { if (told(300).some((l) => l.spot === id)) return true; r.p.key('BracketLeft'); } return false; };
  r.w.env.clockMinutes = 20 * 60 + 20; r.p.key('BracketRight'); for (const id of V4_SPOTS.slice(4)) assert.ok(visit(id), id);
  const [x, z] = SPOTS.find((q) => q.id === 'drift_beophu')!.at[0]!; r.w.goto(x, z); assert.ok(told(400).every((l) => !l.spot?.startsWith('drift_'))); r.w.enter(); for (const id of V4_SPOTS.slice(0, 4)) assert.ok(visit(id), id);
  // The same lane at noon: not a word about lanterns.
  r.w.leave(); r.w.env.clockMinutes = 12 * 60 + 20; for (const id of ['lantern_chamsari', 'lantern_beophu', 'lantern_anam'] as const) { const [lx, lz] = SPOTS.find((q) => q.id === id)!.at[0]!; r.w.goto(lx, lz); assert.ok(told(200).every((l) => !l.text.includes('초롱')), id); }
}, silent));

test('75. with an old save of version 4 the same game hears the same talks, and damaged keys never stop the radio', async () => {
  const before = { ...radioState.now }, random = Math.random, now = Date.now, stops = V4_SPOTS.map((id) => SPOTS.find((q) => q.id === id)!.at[0]!);
  const tour = async (progress: Record<string, unknown>): Promise<string[]> => {
    const w = world(progress as Record<string, number>), m = createModule(w.s), said: string[] = []; let talks = 0;
    try {
      Math.random = Date.now = () => { throw new Error('not in here'); }; await m.init(); w.enter(); w.env.clockMinutes = 19 * 60 + 5; const stats = w.s.scene.userData.anamFmDjStats as AnamFmDjStats;
      for (let i = 0; i < 24_000; i++) { if (i % 1400 === 0) w.goto(...stops[(i / 1400) % stops.length]!); m.frame!.ui!({ frameDt: 0.05, alpha: 0, tick: i }); if (stats.talks !== talks) { talks = stats.talks; said.push(stats.lastLine!); } }
    } finally { m.dispose(); Math.random = random; Date.now = now; radioState.set(before); }
    return said;
  };
  const first = await tour(allV4()); assert.ok(first.length >= 20); assert.deepEqual(await tour(allV4()), first); assert.ok(first.some((id) => (V4_FEATS as readonly unknown[]).includes(spoken(id)?.feat)), 'an old deed is mentioned now and then');
  for (const v of [NaN, 'x', {}, null, -5, 5n]) { const said = await tour(Object.fromEntries(Object.keys(allV4()).map((k) => [k, v]))); assert.ok(said.length >= 20); assert.ok(said.every((id) => spoken(id) && !spoken(id)!.feat), String(v)); }
});
// ==== version 5: photo arches, murals, rooftop signs, lit crossings, autumn leaves, flags, name stones, things on the squares, and seven new deeds

import { BEST_STREAK, CODEX_LEGEND, featsV5Of, HOST_LINES, LINES_V5, REACTIONS_V5 } from '../../src/audio/anam_fm_dj/index.ts';
import { BEST_STREAK_KEY, comboBonus, DONE_KEY as TAXI_KEY, TITLE as TAXI_TITLE, TITLE_RIDES } from '../../src/gameplay/anam_taxi_dispatch/catalog.ts';
import { CODEX_COUNT, CODEX_RANKS, milestoneById, rankIndexFor } from '../../src/gameplay/campus_codex/catalog.ts';
import { ALL_FOUND as ALL_RETURNED, FOUND_KEY as LOST_KEY, ITEM_TOTAL, LOST_FOUND_TITLE, LOST_ITEMS } from '../../src/gameplay/campus_lost_and_found/catalog.ts';
import { glowOf as neonGlow, pointOf as beforeSign, ROOF_SIGNS, ZONE_LABELS } from '../../src/places/anam_rooftop_signs/sites.ts';
import { CROSSWALK_SITES } from '../../src/places/anam_smart_crosswalks/sites.ts';
import { DESIGNS } from '../../src/places/anam_street_murals/atlas.ts';
import { MURAL_SITES, pointOf as beforeWall } from '../../src/places/anam_street_murals/sites.ts';
import { nextAngle } from '../../src/places/campus_autumn_carpet/materials.ts';
import { CARPET_SITES, DISTRICT_LABELS } from '../../src/places/campus_autumn_carpet/sites.ts';
import { lightStrength as archLight, PHOTO_FRAME_SITES } from '../../src/places/campus_photo_frames/sites.ts';
import { DESIGN, FLAG_SITES, lightStrength as flagLight, POLE_COUNT, POLES } from '../../src/places/ku_ceremonial_flags/sites.ts';
import { lightStrength as stoneLight, MONOLITH_SITES } from '../../src/places/ku_college_monoliths/sites.ts';
import { BOLLARD_SITES, RACK_SITES, TABLE_SITES, UMBRELLA_SITES } from '../../src/places/ku_plaza_props_b4/sites.ts';

const BEFORE_V5 = 255, V5_FEATS = ['back', 'back_all', 'taxi', 'taxi_combo', 'taxi_master', 'codex_legend', 'codex_all'] as const satisfies readonly FeatId[];
const hostLine = (id: string | null): DjLine | undefined => HOST_LINES.find((l) => l.id === id), wordsV5 = (id: string): string => hostLine(id)!.text;
const sha = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');
/** The lines about each of the eight sights, by the beginning of their ids or by their place. */
const SIGHTS_V5: Record<string, { ids: RegExp; spots: SpotId[]; least: number }> = {
  campus_photo_frames: { ids: /^arch_|^cheer_(arch|group)$/, spots: ['arch_plaza', 'arch_hall', 'arch_minju', 'arch_hana'], least: 6 },
  anam_street_murals: { ids: /^mural_|^cheer_(wave|roar)$/, spots: ['mural_tiger', 'mural_motto', 'mural_music', 'mural_wave'], least: 6 },
  anam_rooftop_signs: { ids: /^neon_|^cheer_(gym|song)$/, spots: ['neon_goryeodae', 'neon_chamsari', 'neon_ogeori', 'neon_anam'], least: 6 },
  anam_smart_crosswalks: { ids: /^led_|^cheer_led$/, spots: ['led_crossing', 'led_gate', 'led_ogeori', 'led_ku', 'led_hospital'], least: 6 },
  campus_autumn_carpet: { ids: /^leaf_|^cheer_(maple|gold_leaf|wet_leaf)$/, spots: ['leaf_gold', 'leaf_crimson', 'leaf_plaza', 'leaf_trail', 'leaf_woods'], least: 8 },
  ku_ceremonial_flags: { ids: /^pole_|^cheer_poles?$/, spots: ['flag_row', 'flag_business'], least: 6 },
  ku_college_monoliths: { ids: /^stone_|^cheer_(dome|stone)$/, spots: ['name_stone', 'stone_library', 'stone_law', 'stone_future', 'stone_science', 'stone_dome'], least: 6 },
  ku_plaza_props_b4: { ids: /^(bollard|umbrella|table|rack)_|^cheer_(bollard|table|rack)$/, spots: ['tiger_bollard', 'umbrella_stand', 'picnic_table', 'scooter_rack'], least: 8 },
};
const V5_SPOTS = Object.values(SIGHTS_V5).flatMap((q) => q.spots), sightOf = (l: DjLine): string | undefined => Object.keys(SIGHTS_V5).find((k) => SIGHTS_V5[k]!.ids.test(l.id));
const GENERAL_V5 = LINES_V5.filter((l) => !sightOf(l)), NOTHING_V5 = Object.fromEntries(V5_FEATS.map((id) => [id, 0]));
const pages = (n: number): Record<string, number> => Object.fromEntries(CODEX_MILESTONES.slice(0, n).map((m) => [codexKey(m.id), 1]));
const allV5 = (): Record<string, number> => ({ [LOST_KEY]: ALL_RETURNED, [TAXI_KEY]: TITLE_RIDES, [BEST_STREAK_KEY]: BEST_STREAK, ...pages(CODEX_COUNT) });
/** Every minute and sky at which a line is told at its own place. */
const momentsOf = (l: DjLine): [minute: number, sky: Sky][] => minutes.flatMap((m) => SKIES.filter((sky) => toldAt(l, m, sky)).map((sky): [number, Sky] => [m, sky]));

test('76. all 269 older lines and 31 older places are unchanged, and version 5 follows them', () => {
  const older = [...DJ_LINES.slice(0, BEFORE_V5), ...REACTIONS_V3]; assert.equal(older.length, 261); assert.equal(sha(older), 'c869e58cf5ae039ecd903c879ca59220931e84f45be5642aacf0fe157dd0fe91');
  assert.equal(REACTIONS_V4.length, 8); assert.equal(sha([...older, ...REACTIONS_V4]), '5d240b6c35774625129bd4eb6c2d73196dbe0b0421a3614c2caedeee28abd77c');
  assert.equal(sha(SPOTS.filter((q) => !V5_SPOTS.includes(q.id))), '7138ecf3fccf10437052c83a79a6aa4eee47b6a2d22209e664c1436f56c1bc0f');
  assert.deepEqual(DJ_LINES.slice(BEFORE_V5), LINES_V5); assert.deepEqual(LINES_V4.slice(-LINES_V5.length), LINES_V5); assert.deepEqual(HOST_LINES, [...SPOKEN_LINES, ...REACTIONS_V5]);
});

test('77. at least 80 new lines: 52 about the sights, 18 about autumn, the night and Anam, and 10 answers', () => {
  assert.ok(LINES_V5.length + REACTIONS_V5.length >= 80); assert.ok(LINES_V5.length - GENERAL_V5.length >= 52); assert.ok(GENERAL_V5.length >= 18, String(GENERAL_V5.length)); assert.ok(REACTIONS_V5.length >= 10);
  for (const [name, { ids, spots, least }] of Object.entries(SIGHTS_V5)) {
    const about = LINES_V5.filter((l) => ids.test(l.id)); assert.ok(about.length >= least, name + ' ' + about.length); for (const c of [1, 2, 3] as ChannelId[]) assert.ok(about.some((l) => l.channel === c), name + ' on ' + c);
    for (const l of about) if (l.spot) assert.ok(spots.includes(l.spot), l.id); for (const id of spots) assert.ok(about.some((l) => l.spot === id), id);
  }
  for (const l of GENERAL_V5) assert.ok(!l.spot && !l.zone && (l.parts || l.sky), l.id + ' is told anywhere, but not always');
  for (const part of PARTS) assert.ok(GENERAL_V5.filter((l) => l.parts?.includes(part)).length >= 3, part);
});

test('78. ids and words of all versions are different, and the new ones are short, clean and true to their station', () => {
  assert.equal(new Set(HOST_LINES.map((l) => l.id)).size, HOST_LINES.length); assert.equal(new Set(HOST_LINES.map((l) => l.text.replace(/[^가-힣0-9]/g, ''))).size, HOST_LINES.length);
  for (const l of [...LINES_V5, ...REACTIONS_V5]) {
    assert.ok(l.text.length >= 20 && l.text.length <= 42, l.text.length + ' ' + l.text); assert.match(l.text, /[가-힣].*[.!?]$/, l.id);
    assert.doesNotMatch(l.text, /\s\s|undefined|NaN|null|\[object|\$|[A-Za-z]{5,}/, l.id); assert.doesNotMatch(l.text, /최고|최강|완벽|역대급|미쳤|대박|존나|씨발|개꿀/, l.id);
    if (l.channel === 2) assert.ok(!l.text.includes('!'), l.id); if (l.channel === 3) assert.ok(l.text.includes('!'), l.id);
  }
  assert.ok(LINES_V5.every((l) => l.channel)); for (const c of [1, 2, 3] as ChannelId[]) assert.ok(LINES_V5.filter((l) => l.channel === c).length >= 20, String(c));
});

test('79. the new places lie exactly where their modules put them, for walkers and drivers', () => {
  const lies = (id: SpotId): readonly (readonly [number, number])[] => SPOTS.find((q) => q.id === id)!.at, xz = (list: readonly { x: number; z: number }[]): number[][] => list.map((q) => [q.x, q.z]);
  const arches = (['central_plaza', 'main_hall', 'minju_square', 'hana_square'] as const).map((id) => PHOTO_FRAME_SITES.filter((q) => q.id === id)); assert.deepEqual(SIGHTS_V5.campus_photo_frames!.spots.map(lies), arches.map(xz));
  assert.deepEqual(SIGHTS_V5.anam_street_murals!.spots.map(lies), [0, 1, 2, 3].map((n) => MURAL_SITES.filter((q) => q.design === n).map((q) => beforeWall(q, 0, 4))));
  assert.deepEqual(SIGHTS_V5.anam_rooftop_signs!.spots.map(lies), ['goryeodae_ro', 'chamsari', 'ogeori', 'anam_ro'].map((zone) => ROOF_SIGNS.filter((q) => q.zone === zone).map((q) => beforeSign(q, 0, 8))));
  const across = (label: RegExp): number[][] => CROSSWALK_SITES.filter((q) => label.test(q.label)).map((q) => [...q.at]); assert.deepEqual(SIGHTS_V5.anam_smart_crosswalks!.spots.map(lies), [/./, /^고려대 정문 앞$/, /^안암오거리 /, /^고려대역 /, /^안암병원 /].map(across));
  const leaves = (f: (q: (typeof CARPET_SITES)[number]) => boolean): number[][] => xz(CARPET_SITES.filter(f).map((q) => q.tree));
  assert.deepEqual(SIGHTS_V5.campus_autumn_carpet!.spots.map(lies), [leaves((q) => q.maple < 0.5), leaves((q) => q.maple > 0.5), ...['central_plaza', 'squirrel_trail', 'aegi_woods'].map((d) => leaves((q) => q.district === d))]);
  assert.deepEqual(lies('flag_row'), xz(FLAG_SITES)); assert.deepEqual(lies('flag_business'), xz(FLAG_SITES.filter((q) => q.id === 'business'))); assert.deepEqual(lies('name_stone'), xz(MONOLITH_SITES));
  for (const [id, stone] of [['stone_library', 'central_library'], ['stone_law', 'school_of_law'], ['stone_future', 'sk_future_hall'], ['stone_science', 'science_library'], ['stone_dome', 'tiger_dome']] as const) assert.deepEqual(lies(id), xz(MONOLITH_SITES.filter((q) => q.id === stone)), id);
  assert.deepEqual(SIGHTS_V5.ku_plaza_props_b4!.spots.map(lies), [BOLLARD_SITES, UMBRELLA_SITES, TABLE_SITES, RACK_SITES].map(xz));
  for (const id of V5_SPOTS) { const q = SPOTS.find((s) => s.id === id)!; assert.ok(q.at.length > 0 && q.radius >= 10 && q.radius <= 30 && !q.driving, id); for (const [x, z] of q.at) for (const driving of [false, true]) { assert.ok(spotsAt(x, z, driving).includes(id), id); assert.ok(spotsAt(x + q.radius - 0.01, z, driving).includes(id), id); } }
  assert.equal(new Set(SPOTS.map((q) => q.id)).size, SPOTS.length); assert.equal(SPOTS.length, 31 + V5_SPOTS.length); assert.ok(SPOTS.every((q) => /[가-힣]/.test(q.label)));
});

test('80. numbers are those of the modules', () => {
  // With the space before it, because 열다섯 곳 ends with 다섯 곳.
  const has = (id: string, ...parts: string[]): void => { for (const p of parts) assert.ok((' ' + wordsV5(id)).includes(' ' + p), id + ' ' + p); }, some = <T>(list: readonly T[], f: (q: T) => boolean): string => numeral(list.filter(f).length);
  has('arch_four', milestoneById('photo_frame_visit')!.title, numeral(PHOTO_FRAME_SITES.length) + ' 곳'); has('mural_ten', numeral(MURAL_SITES.length) + ' 곳'); has('neon_all', numeral(ROOF_SIGNS.length) + ' 개'); has('led_all', numeral(CROSSWALK_SITES.length) + ' 곳'); has('leaf_all', numeral(CARPET_SITES.length) + ' 곳');
  has('pole_all', numeral(FLAG_SITES.length) + ' 곳', numeral(FLAG_SITES.length * POLES.length) + ' 기'); has('cheer_poles', numeral(POLE_COUNT) + ' 기'); has('stone_all', numeral(MONOLITH_SITES.length) + ' 기');
  has('bollard_all', numeral(BOLLARD_SITES.length) + ' 개'); has('table_all', numeral(TABLE_SITES.length) + ' 곳'); has('rack_all', numeral(RACK_SITES.length) + ' 곳');
  has('mural_street', some(MURAL_SITES, (q) => q.zone === 'chamsari') + ' 곳'); has('mural_law', some(MURAL_SITES, (q) => q.zone === 'beophu') + ' 곳'); has('led_three', some(CROSSWALK_SITES, (q) => q.label.startsWith('안암오거리')) + ' 곳');
  assert.deepEqual([PHOTO_FRAME_SITES, MURAL_SITES, ROOF_SIGNS, CROSSWALK_SITES, CARPET_SITES, FLAG_SITES, MONOLITH_SITES].map((q) => numeral(q.length)), ['네', '열', '열여섯', '열여섯', '열여섯', '다섯', '열두']);
});

test('81. names are those of the modules, and none of them is written a second time in lines_v5.ts', () => {
  const sign = (id: string): string => "'" + ROOF_SIGNS.find((q) => q.id === id)!.name + "'", stone = (id: string): string => MONOLITH_SITES.find((q) => q.id === id)!.name, first = (label: string): string => label.split(' ')[0]!;
  for (const [id, name, zone] of [['neon_study', 'study', 'neon_goryeodae'], ['neon_books', 'books', 'neon_goryeodae'], ['neon_supper', 'tteok', 'neon_chamsari'], ['neon_comics', 'comics', 'neon_chamsari'], ['cheer_song', 'karaoke', 'neon_chamsari'], ['neon_game', 'pc', 'neon_ogeori'], ['cheer_gym', 'gym', 'neon_ogeori'], ['neon_photo', 'photo', 'neon_anam']] as const) {
    assert.ok(wordsV5(id).includes(sign(name)), id); assert.equal(hostLine(id)!.spot, zone); const q = ROOF_SIGNS.find((s) => s.id === name)!, [x, z] = beforeSign(q, 0, 8); assert.ok(spotsAt(x, z, false).includes(zone), id + ' is told below its own sign');
  }
  assert.ok(wordsV5('neon_game').startsWith(ZONE_LABELS.ogeori)); assert.ok(wordsV5('neon_photo').startsWith(ZONE_LABELS.anam_ro));
  for (const [id, name, spot] of [['stone_study', 'central_library', 'stone_library'], ['stone_verdict', 'school_of_law', 'stone_law'], ['stone_rest', 'sk_future_hall', 'stone_future'], ['stone_notes', 'science_library', 'stone_science'], ['cheer_dome', 'tiger_dome', 'stone_dome']] as const) { assert.ok(wordsV5(id).startsWith(stone(name) + ' 표지석'), id); assert.equal(hostLine(id)!.spot, spot); }
  assert.ok(wordsV5('leaf_lane').startsWith(DISTRICT_LABELS.central_plaza)); assert.ok(wordsV5('leaf_squirrel').startsWith(DISTRICT_LABELS.squirrel_trail)); assert.ok(wordsV5('leaf_forest').startsWith(DISTRICT_LABELS.aegi_woods));
  assert.ok(wordsV5('pole_square').startsWith(FLAG_SITES.find((q) => q.id === 'business')!.label.split(',')[0]!)); assert.ok(wordsV5('led_first').startsWith(CROSSWALK_SITES.find((q) => q.id === 'main_gate')!.label));
  for (const [id, site] of [['led_wait', 'ku_station_north'], ['led_slow', 'anam_hospital_gate'], ['led_three', 'anam_ogeori_north']] as const) assert.ok(wordsV5(id).startsWith(first(CROSSWALK_SITES.find((q) => q.id === site)!.label)), id);
  const source = readFileSync(ROOT + 'src/audio/anam_fm_dj/lines_v5.ts', 'utf8'), rows = source.slice(source.indexOf('export const LINES_V5')).replace(/^\s*\/[/*].*$/gm, '');
  for (const name of [...ROOF_SIGNS.map((q) => q.name), ...MONOLITH_SITES.map((q) => q.name), ...Object.values(DISTRICT_LABELS).filter((q) => q.includes(' ')), ...PHOTO_FRAME_SITES.map((q) => q.view.name), ...CROSSWALK_SITES.map((q) => q.label), DESIGNS[3].words[0]!, LOST_FOUND_TITLE, TAXI_TITLE, ...CODEX_RANKS.map((q) => q.title)]) assert.ok(!rows.includes(name), name);
  assert.doesNotMatch(rows, /(^|[^가-힣])(두|세|네|다섯|여섯|일곱|여덟|아홉|열[가-힣]*) (곳|기|개|종)|\d+(종|기|곳|개)|-?\d+\.\d+/m, 'neither numbers nor coordinates');
});

test('82. what a line shows is really there: views, designs, flags', () => {
  for (const q of PHOTO_FRAME_SITES) { const dx = q.view.x - q.x, dz = q.view.z - q.z, d = Math.hypot(dx, dz); assert.ok((-Math.sin(q.yaw) * dx - Math.cos(q.yaw) * dz) / d > 0.9, q.id + ': the landmark is behind the arch'); }
  for (const [id, site] of [['arch_view', 'central_plaza'], ['arch_tower', 'minju_square'], ['arch_glass', 'hana_square'], ['cheer_group', 'main_hall']] as const) assert.ok(wordsV5(id).includes(PHOTO_FRAME_SITES.find((q) => q.id === site)!.view.name), id);
  assert.match(DESIGNS[0].title, /호랑이/); assert.equal(DESIGNS[1].title.replaceAll(' · ', ', '), '자유, 정의, 진리'); assert.ok(wordsV5('mural_words').includes('자유, 정의, 진리')); assert.match(wordsV5('mural_read'), /세 낱말/); assert.match(DESIGNS[2].title, /뮤직.*카페/); assert.ok(DESIGNS[3].title.startsWith('입실렌티') && wordsV5('cheer_wave').startsWith('입실렌티'));
  assert.ok(MURAL_SITES.some((q) => q.zone === 'chamsari' && q.design === 0), 'a tiger to look for'); const law = MURAL_SITES.filter((q) => q.zone === 'beophu'); assert.equal(new Set(law.map((q) => q.design)).size, law.length, 'all different');
  // u grows to the right of the person who looks at the row.
  assert.equal(POLES.find((q) => q.u === 0)!.design, DESIGN.taegeukgi); assert.equal(POLES.find((q) => q.u < 0)!.design, DESIGN.crimson); assert.match(wordsV5('pole_three'), /가운데가 태극기, 그 왼쪽이 크림슨 교기/);
});

test('83. leaves and flags fly under a clear sky, and are wet in the rain', () => {
  assert.ok(nextAngle(0, 0.05, 0) > nextAngle(0, 0.05, 1) * 10, 'the wind plays with dry leaves only'); const autumn = LINES_V5.filter((l) => sightOf(l) === 'campus_autumn_carpet' || sightOf(l) === 'ku_ceremonial_flags');
  const flying = autumn.filter((l) => /흩날|날립|날리는|맴돕|구릅|바람을 타고/.test(l.text)), wet = autumn.filter((l) => /젖|빗방울|비에/.test(l.text)); assert.ok(flying.length >= 6, String(flying.length)); assert.ok(wet.length >= 5, String(wet.length));
  for (const l of flying) { const told = momentsOf(l); assert.equal(told.length, 1440, l.id); assert.ok(told.every(([, sky]) => sky === 'clear'), l.id); }
  for (const l of wet) { const told = momentsOf(l); assert.equal(told.length, 1440, l.id); assert.ok(told.every(([, sky]) => sky === 'rain'), l.id); }
  for (const id of ['leaf_gold', 'leaf_crimson'] as const) for (const list of [flying, wet]) assert.ok(list.some((l) => l.spot === id), id);
  for (const l of LINES_V5.filter((q) => /젖은|가을비|비 내리는|비가 잦아|물기/.test(q.text))) assert.deepEqual(l.sky, ['rain'], l.id); for (const l of LINES_V5.filter((q) => /맑은|하늘이 높은/.test(q.text))) assert.deepEqual(l.sky, ['clear'], l.id);
  for (const id of ['table_all', 'table_lunch', 'cheer_table']) assert.ok(momentsOf(hostLine(id)!).every(([, sky]) => sky !== 'rain'), id);
});

test('84. signs and lamps are only talked about while they shine, at every minute of the day', () => {
  const { port } = createEnvironment(), light: [RegExp, (night: number) => number][] = [[/^neon_|^cheer_(gym|song)$/, neonGlow], [/^arch_lamp$/, archLight], [/^pole_lamp$/, flagLight], [/^stone_lamp$/, stoneLight]]; let lines = 0;
  for (const [ids, strength] of light) for (const l of LINES_V5.filter((q) => ids.test(q.id))) { lines++; const told = momentsOf(l); assert.ok(told.length > 0, l.id); for (const [m] of told) { port.setClock(m); assert.ok(strength(port.night) > 0.9, l.id + ' at ' + m); } }
  assert.ok(lines >= 13, String(lines)); assert.equal(LINES_V5.filter((l) => /불이 (켜|들어)|불빛|등이 켜|간판/.test(l.text)).every((l) => l.parts?.every((p) => p === 'evening' || p === 'night')), true);
  for (const id of ['led_all', 'led_phone', 'led_wait', 'cheer_led']) assert.deepEqual(hostLine(id)!.parts, ['evening', 'night'], id);
});

test('85. words about a time of the day are only told at that time', () => {
  for (const [word, parts] of [[/등굣길|아침/, ['morning']], [/점심/, ['lunch']], [/저녁(?!으로)/, ['evening']], [/밤/, ['evening', 'night']], [/늦게|하나둘 꺼집/, ['night']]] as [RegExp, DayPart[]][]) {
    const lines = LINES_V5.filter((l) => word.test(l.text)); assert.ok(lines.length >= 2, String(word)); for (const l of lines) for (const [m] of momentsOf(l)) assert.ok(parts.includes(dayPartOf(m)), l.id + ' at ' + m);
  }
});

test('86. every new line is heard at a moment it fits', () => {
  const heard = new Set<string>(), feats = new Set<FeatId>(V5_FEATS), places = [{ zone: null, spots: [] as SpotId[] }, ...ZONES.map((q) => ({ zone: q.id as ZoneId | null, spots: [] as SpotId[] })), ...V5_SPOTS.flatMap((id) => SPOTS.find((q) => q.id === id)!.at.map(([x, z]) => ({ zone: zoneAt(x, z)?.id ?? null, spots: spotsAt(x, z, false) })))];
  for (const channel of [1, 2, 3] as ChannelId[]) for (const part of PARTS) for (const sky of SKIES) for (const place of places) {
    const clock = CLOCKS[part][0]!, picker = new LinePicker(seq(clock + channel)), m: Moment = { channel, part, sky, clock, feats, ...place }; for (let i = 0; i < 30; i++) { const l = picker.pick(m)!; assert.ok(fits(l, m), l.id); picker.remember(l); heard.add(l.id); }
  }
  assert.deepEqual([...LINES_V5, ...REACTIONS_V5].filter((l) => !heard.has(l.id)).map((l) => l.id), []);
});

test('87. the seven new deeds are counted by the keys of their modules', () => {
  const only = (progress: unknown, ...ids: string[]): void => assert.deepEqual(featsV5Of(progress), { ...NOTHING_V5, ...Object.fromEntries(ids.map((id) => [id, 1])) });
  only(null); only({}); only(allV5(), ...V5_FEATS);
  for (let i = 0; i < ITEM_TOTAL; i++) { only({ [LOST_KEY]: 1 << i }, 'back'); only({ [LOST_KEY]: ALL_RETURNED ^ (1 << i) }, 'back'); } only({ [LOST_KEY]: ALL_RETURNED }, 'back', 'back_all');
  only({ [TAXI_KEY]: 1 }, 'taxi'); only({ [TAXI_KEY]: TITLE_RIDES - 1 }, 'taxi'); only({ [TAXI_KEY]: TITLE_RIDES }, 'taxi', 'taxi_master'); only({ [TAXI_KEY]: 400, [BEST_STREAK_KEY]: 1 }, 'taxi', 'taxi_master');
  only({ [TAXI_KEY]: 5, [BEST_STREAK_KEY]: BEST_STREAK - 1 }, 'taxi'); only({ [TAXI_KEY]: BEST_STREAK, [BEST_STREAK_KEY]: BEST_STREAK }, 'taxi', 'taxi_combo'); only({ [TAXI_KEY]: 9, [BEST_STREAK_KEY]: 9 }, 'taxi', 'taxi_combo');
  only(pages(CODEX_LEGEND.at - 1)); only(pages(CODEX_LEGEND.at), 'codex_legend'); only(pages(CODEX_COUNT - 1), 'codex_legend'); only(pages(CODEX_COUNT), 'codex_legend', 'codex_all'); only({ 'codex.rank': 10, 'codex.earned': 1e6, 'codex.missions': 99 });
  assert.equal(rankIndexFor(CODEX_LEGEND.at), CODEX_RANKS.length - 1); assert.equal(rankIndexFor(CODEX_LEGEND.at - 1), CODEX_RANKS.length - 2); assert.equal(CODEX_MILESTONES.length, CODEX_COUNT);
  assert.deepEqual([BEST_STREAK, comboBonus(BEST_STREAK) > comboBonus(BEST_STREAK - 1), comboBonus(BEST_STREAK) === comboBonus(TITLE_RIDES)], [3, true, true]); assert.equal((milestoneById('taxi_streak')!.rule as { target: number }).target, BEST_STREAK);
});

test('88. older and newer deeds do not notice the keys of each other', () => {
  const { codex, ...rest } = featsOf(allV5()), { codex: none, ...nothing } = featsOf(null); assert.deepEqual([codex, none], [CODEX_COUNT, 0]); assert.deepEqual(rest, nothing); assert.deepEqual(newFeatsOf(allV5()), newFeatsOf(null)); assert.deepEqual(featsV4Of(allV5()), featsV4Of(null));
  assert.deepEqual(featsV5Of({ ...allV4(), ...golds(3), [COMPLETE_KEY]: 1, [VISITED_KEY]: ALL_VISITED }), NOTHING_V5); assert.deepEqual(featsV5Of(everything()), { ...NOTHING_V5, codex_legend: 1, codex_all: 1 });
  // Statues and lost things both keep a set of ten bits, deliveries and taxi rides both a count.
  assert.notEqual(LOST_KEY, FOUND_KEY); assert.notEqual(TAXI_KEY, DONE_KEY);
});

test('89. damaged values of the new keys count as nothing done', () => {
  const keys = Object.keys(allV5()); for (const p of [undefined, null, 7, 'save', [], true, NaN, () => 1, Object.create(null)]) assert.deepEqual(featsV5Of(p), NOTHING_V5);
  for (const v of [NaN, Infinity, -Infinity, -1, 0, '1', '1023', null, undefined, {}, [], [1], true, 5n, Symbol('x')]) assert.deepEqual(featsV5Of(Object.fromEntries(keys.map((k) => [k, v]))), NOTHING_V5, String(v));
  for (const v of [ALL_RETURNED + 1, 1.5, 0.5, 2 ** 31, 1e300, -ALL_RETURNED]) assert.deepEqual(featsV5Of({ [LOST_KEY]: v }), NOTHING_V5, String(v)); for (const v of [0.5, 0.999]) assert.deepEqual(featsV5Of({ [TAXI_KEY]: v, [BEST_STREAK_KEY]: v }), NOTHING_V5);
  assert.equal(featsV5Of({ [BEST_STREAK_KEY]: 7 }).taxi_combo, 0, 'a streak without rides'); assert.equal(featsV5Of({ [TAXI_KEY]: 2, [BEST_STREAK_KEY]: 3 }).taxi_combo, 0, 'more in a row than at all');
  for (const v of [1e300, 2 ** 31]) assert.ok(Object.values(featsV5Of(Object.fromEntries(keys.map((k) => [k, v])))).every((n) => n === 0 || n === 1));
});

test('90. every new deed is answered on every station, and only when it was done', () => {
  assert.deepEqual([...new Set(REACTIONS_V5.map((l) => l.feat))], [...V5_FEATS]); for (const l of REACTIONS_V5) assert.ok(!l.parts && !l.sky && !l.zone && !l.spot && !l.hours, l.id);
  for (const id of V5_FEATS) { assert.ok(REACTIONS_V5.some((l) => l.feat === id && !l.channel), id); assert.ok(REACTIONS_V5.some((l) => l.feat === id && l.channel === 3), id + ' is cheered'); }
  for (const channel of [1, 2, 3] as ChannelId[]) for (const id of V5_FEATS) {
    const feats = new Set<FeatId>([id]); let news = 0; for (let i = 0; i < 100; i++) if (new LinePicker(seq(i + 1)).pick(at({ channel, feats, fresh: feats }))!.feat === id) news++; assert.ok(news > 50, id + ' ' + news);
    for (const l of REACTIONS_V5.filter((q) => q.feat === id)) { assert.equal(fits(l, at({ channel })), false); assert.equal(fits(l, at({ channel, feats: new Set(V5_FEATS.filter((q) => q !== id)) })), false, l.id); }
  }
});

test('91. what was just done stays the first thing to talk about, at any hour and on any station', () => {
  const feats = new Set<FeatId>(['taxi']);
  for (const channel of [1, 2, 3] as ChannelId[]) for (const part of PARTS) for (const sky of SKIES) { let news = 0; for (let i = 0; i < 200; i++) if (new LinePicker(seq(i + 1)).pick(at({ channel, part, sky, clock: CLOCKS[part][0]!, feats, fresh: feats }))!.feat) news++; assert.ok(news > 100, [channel, part, sky, news].join(' ')); }
});

test('92. titles and numbers of the answers are those of the modules', () => {
  const has = (id: string, ...parts: string[]): void => { for (const p of parts) assert.ok((' ' + wordsV5(id).replaceAll("'", '')).includes(' ' + p), id + ' ' + p); };
  has('did_return_all', numeral(ITEM_TOTAL) + ' 개', LOST_FOUND_TITLE); has('did_angel_cheer', numeral(ITEM_TOTAL) + ' 개', LOST_FOUND_TITLE); has('did_combo', numeral(BEST_STREAK) + ' 번 연속'); has('did_combo_cheer', numeral(BEST_STREAK) + ' 번 연속'); has('did_driver', numeral(TITLE_RIDES) + ' 번', TAXI_TITLE); has('did_driver_cheer', TAXI_TITLE);
  has('did_legend', numeral(CODEX_RANKS.length) + ' 개', CODEX_RANKS.at(-1)!.title); has('did_legend_cheer', CODEX_RANKS.at(-1)!.title); has('did_codex_all', CODEX_COUNT + '종'); has('did_codex_cheer', CODEX_COUNT + '종');
  assert.deepEqual([LOST_FOUND_TITLE, TAXI_TITLE, CODEX_LEGEND.title, CODEX_COUNT, CODEX_RANKS.length, ITEM_TOTAL, TITLE_RIDES], ['안암의 수호천사', '안암 베스트 드라이버', '크림슨 안암의 영원한 전설', 76, 11, 10, 10]);
});

test('93. nobody on the radio says what was lost or where it lies', () => {
  const lost = [...LINES_V5, ...REACTIONS_V5].filter((l) => /분실|잃어버린|주인|수호천사|돌려준/.test(l.text)); assert.deepEqual(lost.map((l) => l.id), REACTIONS_V5.filter((l) => l.feat?.startsWith('back')).map((l) => l.id)); assert.ok(lost.length >= 4);
  const secrets = new Set(LOST_ITEMS.flatMap((q) => [q.name, ...q.name.split(' '), q.zone, ...q.zone.split(' '), ...q.hint.split(' ')]).filter((w) => w.length > 1 && !['있어요', '주인'].includes(w))); assert.ok(secrets.has('텀블러') && secrets.has('민주광장') && secrets.has('산책로'));
  for (const l of lost) { for (const w of secrets) assert.ok(!l.text.includes(w), l.id + ' says ' + w); for (const q of [...ZONES, ...SPOTS]) assert.ok(!l.text.includes(q.label), l.id + ' names ' + q.label); assert.ok(!l.zone && !l.spot, l.id); }
});

test('94. the first and the last are news once, more of the same is not, and an old save is not', () => {
  const log = new FeatLog(), fresh = (progress: Record<string, number>): FeatId[] => { log.look(progress); const ids = [...log.fresh]; for (const id of ids) log.spoken(id); return ids; };
  assert.deepEqual(fresh({}), []); assert.deepEqual([1, 3, 0b111111, ALL_RETURNED, ALL_RETURNED].map((n) => fresh({ [LOST_KEY]: n })), [['back'], [], [], ['back_all'], []]);
  const back = { [LOST_KEY]: ALL_RETURNED }, ride = (done: number, streak: number): FeatId[] => fresh({ ...back, [TAXI_KEY]: done, [BEST_STREAK_KEY]: streak }); assert.deepEqual([ride(1, 1), ride(2, 2), ride(3, 3), ride(4, 4), ride(9, 4), ride(10, 4), ride(11, 5)], [['taxi'], [], ['taxi_combo'], [], [], ['taxi_master'], []]);
  const drove = { ...back, [TAXI_KEY]: 11, [BEST_STREAK_KEY]: 5 }; assert.deepEqual([1, 71, 72, 73, 76].map((n) => fresh({ ...drove, ...pages(n) }).filter((id) => id !== 'codex')), [[], [], ['codex_legend'], [], ['codex_all']]);
  log.reset(); assert.deepEqual(fresh(allV5()), [], 'another save'); assert.ok(V5_FEATS.every((id) => log.done.has(id)));
});

test('95. in a running game the host answers to all seven deeds, and writes nothing', () => rig((r) => {
  const game = play(r.w.s, {}); let talks = 0; const said: string[] = [];
  const answered = (id: FeatId, change: Record<string, number>): void => { said.length = 0; Object.assign(game.g.progress, change); const saved = structuredClone(game.g.progress); r.run(COOLDOWN_MAX_S * 5, () => { if (r.stats.talks !== talks) { talks = r.stats.talks; said.push(r.stats.lastLine!); assert.equal(hostLine(r.stats.lastLine)?.text, r.stats.lastText); } }); assert.ok(said.some((l) => hostLine(l)?.feat === id), id + ': ' + said.join()); assert.deepEqual(game.g.progress, saved); };
  r.w.env.clockMinutes = 15 * 60 + 20; r.w.enter(); r.run(10); talks = r.stats.talks;
  answered('back', { [LOST_KEY]: 1 }); answered('back_all', { [LOST_KEY]: ALL_RETURNED }); answered('taxi', { [TAXI_KEY]: 1, [BEST_STREAK_KEY]: 1 }); answered('taxi_combo', { [TAXI_KEY]: 3, [BEST_STREAK_KEY]: 3 }); answered('taxi_master', { [TAXI_KEY]: TITLE_RIDES }); answered('codex_legend', pages(CODEX_LEGEND.at)); answered('codex_all', pages(CODEX_COUNT));
}, silent));

test('96. the host names every new place when the player is there', () => rig((r) => {
  const told = (id: SpotId): boolean => { let talks = r.stats.talks, found = false; r.run(300, () => { if (r.stats.talks !== talks) { talks = r.stats.talks; found ||= hostLine(r.stats.lastLine)?.spot === id; } }); return found; };
  r.w.env.clockMinutes = 20 * 60 + 20; r.p.key('BracketRight');
  for (const id of V5_SPOTS) { const [x, z] = SPOTS.find((q) => q.id === id)!.at[0]!; r.w.goto(x, z); let found = false; for (let i = 0; i < 9 && !found; i++) { found = told(id); r.p.key('BracketLeft'); } assert.ok(found, id); }
}, silent));

test('97. in the rain the running host speaks of wet leaves and never of leaves in the wind', () => rig((r) => {
  const { at: trees } = SPOTS.find((q) => q.id === 'leaf_crimson')!, listen = (seconds: number): string[] => { const said: string[] = []; let talks = r.stats.talks; r.run(seconds, () => { if (r.stats.talks !== talks) { talks = r.stats.talks; said.push(r.stats.lastText!); } }); return said; };
  const [x, z] = trees.find((p) => zoneAt(...p) === null)!; r.w.goto(x, z); r.w.env.clockMinutes = 15 * 60 + 20; r.p.key('BracketRight');
  const dry = listen(1500); assert.ok(dry.some((t) => t.includes('맴돕니다')), dry.join()); assert.ok(dry.every((t) => !/젖/.test(t)));
  r.w.env.weather = 'rain'; r.w.env.rain = 1; listen(CARD_S + 1); r.p.key('BracketLeft'); r.p.key('BracketLeft'); const wet = listen(1500); assert.equal(r.stats.channel, 2); assert.ok(wet.some((t) => t.includes('젖은 단풍잎')), wet.join()); assert.ok(wet.every((t) => !/흩날|맴돕|날립|구릅/.test(t)));
}, silent));

test('98. with a save of version 5 the same game hears the same talks and reads the save once, and damaged keys never stop the radio', async () => {
  const before = { ...radioState.now }, random = Math.random, now = Date.now, stops = V5_SPOTS.map((id) => SPOTS.find((q) => q.id === id)!.at[0]!);
  const tour = async (progress: Record<string, unknown>): Promise<string[]> => {
    const w = world(progress as Record<string, number>), read = w.s.save.read, said: string[] = []; let talks = 0, reads = 0; (w.s.save as { read: () => unknown }).read = () => { reads++; return read(); }; const m = createModule(w.s);
    try {
      Math.random = Date.now = () => { throw new Error('not in here'); }; await m.init(); w.enter(); w.env.clockMinutes = 19 * 60 + 5; const stats = w.s.scene.userData.anamFmDjStats as AnamFmDjStats;
      for (let i = 0; i < 34_000; i++) { if (i % 1000 === 0) w.goto(...stops[(i / 1000) % stops.length]!); m.frame!.ui!({ frameDt: 0.05, alpha: 0, tick: i }); if (stats.talks !== talks) { talks = stats.talks; said.push(stats.lastLine!); } }
    } finally { m.dispose(); Math.random = random; Date.now = now; radioState.set(before); }
    assert.equal(reads, 1); return said;
  };
  const first = await tour(allV5()); assert.ok(first.length >= 28, String(first.length)); assert.deepEqual(await tour(allV5()), first); assert.ok(first.some((id) => V5_SPOTS.includes(hostLine(id)?.spot as SpotId))); assert.ok(first.some((id) => (V5_FEATS as readonly unknown[]).includes(hostLine(id)?.feat)), 'an old deed is mentioned now and then');
  for (const v of [NaN, 'x', {}, null, -5, 5n]) { const said = await tour(Object.fromEntries(Object.keys(allV5()).map((k) => [k, v]))); assert.ok(said.length >= 28); assert.ok(said.every((id) => hostLine(id) && !hostLine(id)!.feat), String(v)); }
});

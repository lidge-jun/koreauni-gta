/** What a room does to the sound: walls keep the street out, stone echoes, and every kind of room has a background of its own. Runs on a graph of plain objects in place of Web Audio. */
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import type { Services } from '../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import { BEDS, renderBed } from '../../src/audio/beds.ts';
import { Mixer } from '../../src/audio/mixer.ts';
import { lengthOf, notesOf, PIECES } from '../../src/audio/piano.ts';
import { ACOUSTICS, echo, muffle, Rooms, SPACES, TRAIN, trainAt } from '../../src/audio/rooms.ts';
import type { Zone } from '../../src/audio/rooms.ts';
import { beaconAt, bedLevels, Surroundings } from '../../src/audio/surroundings.ts';
import type { Shots, Stage } from '../../src/audio/voices.ts';
import { SignalPlan, lightsAt } from '../../src/city/props/signal_phase.ts';
import { frameOf, inFrame } from '../../src/gameplay/sandbox/interiors.ts';
import { PLACES } from '../../src/gameplay/sandbox/rooms_plan.ts';
import { harness } from '../gameplay/harness.ts';
import type { Harness } from '../gameplay/harness.ts';
import { world } from '../world/load.ts';
import { buildings } from './buildings.ts';

interface Param { value: number; to: number }
interface Node { kind: string; out: Node[]; gain: Param; frequency: Param; buffer: { id?: string; length?: number } | null; on: boolean }
function graph(): { ctx: BaseAudioContext & { currentTime: number }; nodes: Node[] } {
  const nodes: Node[] = [], param = (value = 0): Param & Record<string, unknown> => { const q = { value, to: value, setTargetAtTime(v: number) { q.to = v; }, setValueAtTime(v: number) { q.to = v; }, linearRampToValueAtTime(v: number) { q.to = v; }, cancelScheduledValues() {} }; return q; };
  const node = (kind: string) => (): Node => { const n = { kind, out: [] as Node[], buffer: null, on: false, connect(o: Node) { n.out.push(o); return o; }, disconnect() { n.out.length = 0; }, start() { n.on = true; }, stop() { n.on = false; } } as unknown as Node & Record<string, unknown>; for (const k of ['gain', 'frequency', 'Q', 'threshold', 'ratio', 'knee', 'attack', 'release', 'playbackRate', 'positionX', 'positionY', 'positionZ']) n[k] = param(k === 'gain' || k === 'playbackRate' ? 1 : 0); nodes.push(n); return n; };
  const ctx = { currentTime: 0, sampleRate: 8000, destination: node('speakers')(), createBuffer: (_c: number, length: number) => ({ length, copyToChannel() {} }) } as Record<string, unknown>; for (const k of ['Gain', 'Analyser', 'DynamicsCompressor', 'WaveShaper', 'BiquadFilter', 'Convolver', 'BufferSource', 'Panner']) ctx['create' + k] = node(k); return { ctx: ctx as never, nodes };
}
let h: Harness, places: PlaceDefinition[];
before(async () => { let ready: Promise<unknown> = Promise.resolve(); h = await harness({ before: (s) => { ({ places, ready } = buildings(s)); } }); await ready; });
const spot = (id: string): { x: number; y: number; z: number } => { for (const [place, plan] of Object.entries(PLACES)) for (const q of plan.spots) if (q.id === id) { const f = frameOf(places.find((o) => o.id === place)!, plan.ref)!, [x, z] = inFrame(f, q.at[0], q.at[2]); return { x, y: f.y + q.at[1] + 0.02, z }; } throw new Error(id); };

test('walls take the treble and the level of the street, also of sounds that already play, and give them back outside', () => {
  const { ctx } = graph(), mix = new Mixer(ctx), street = mix.out('effects', true) as unknown as Node, wind = mix.out('ambience', true) as unknown as Node, room = mix.out('effects', false) as unknown as Node;
  assert.equal(street.kind, 'BiquadFilter'); assert.notEqual(street, room); assert.equal(street.frequency.value, 20000); mix.shelter(1);
  for (const n of [street, wind]) { assert.ok(n.frequency.to < 500, n.frequency.to + ' Hz'); assert.ok(n.out[0].gain.to < 0.45); } assert.equal(room.gain.to, 1, 'the room itself stays clear'); mix.shelter(0.6); assert.ok(street.frequency.to > 1000 && street.frequency.to < 4000); mix.shelter(0); assert.equal(street.frequency.to, 20000); assert.equal(street.out[0].gain.to, 1);
  let last = Infinity; for (let k = 0; k <= 1; k += 0.1) { const m = muffle(k); assert.ok(m.hz < last && m.gain > 0.3); last = m.hz; }
});
test('the echo starts with the room, changes with it and ends outdoors', () => {
  const { ctx, nodes } = graph(), mix = new Mixer(ctx), room = mix.out('effects', false) as unknown as Node, sends = (): number[] => room.out.filter((n) => n.out[0]?.kind === 'Convolver').map((n) => n.gain.to);
  assert.deepEqual(sends(), []); mix.space('stone', 0.5); assert.deepEqual(sends(), [0.5]); assert.ok(nodes.find((n) => n.kind === 'Convolver')!.buffer!.length! > 8000 * 2); mix.space('room', 0.2); assert.deepEqual(sends(), [0, 0.2]); mix.space(null, 0); assert.deepEqual(sends(), [0, 0]); mix.space('stone', 0.4); assert.deepEqual(sends(), [0.4, 0], 'the echo of a room is made once');
  for (const k of Object.keys(SPACES) as (keyof typeof SPACES)[]) { const l = echo(k, 8000, false), r = echo(k, 8000, true), e = (d: Float32Array, a: number, b: number): number => { let n = 0; for (let i = Math.floor(d.length * a); i < d.length * b; i++) n += d[i] ** 2; return n; }; assert.ok(l.every(Number.isFinite) && l.some((v, i) => v !== r[i])); assert.ok(e(l, 0, 0.3) > 20 * e(l, 0.6, 1), k + ' fades'); }
});
test('echoes are made ahead of the first room, one channel at a time', async () => {
  const { ctx, nodes } = graph(); let made = 0, rests = 0; const create = ctx.createBuffer; (ctx as { createBuffer: unknown }).createBuffer = (...a: Parameters<typeof create>) => { made++; return create(...a); }; const mix = new Mixer(ctx); await mix.prepare(() => { rests++; return Promise.resolve(); });
  assert.equal(made, Object.keys(SPACES).length); assert.equal(rests, 2 * made); assert.equal(nodes.filter((n) => n.kind === 'Convolver').length, 0); mix.space('stone', 0.5); mix.space('ice', 0.4); assert.equal(made, Object.keys(SPACES).length, 'nothing is left to do at the door');
});
test('each room of the campus is heard as what it is, and the street is outside', () => {
  const rooms = new Rooms(h.s), want: Record<string, Zone> = { 'central.reading': 'library', 'sci.stacks': 'library', 'sci.alpha': 'study', 'sk.study': 'study', 'sangnam.study': 'study', 'sangnam.glass': 'study', 'samsung.cafe': 'cafe', 'hana.cafe': 'cafe', 'posco.cafe': 'cafe', 'hana.piano': 'lounge', 'hana.exhibition': 'hall', 'samsung.museum': 'hall', 'sk.guide': 'atrium', 'media.lounge': 'lounge' };
  for (const [id, zone] of Object.entries(want)) assert.equal(rooms.at(spot(id))?.zone, zone, id); assert.equal(rooms.at({ x: 0, y: h.s.world.terrainHeight(0, 0), z: 0 }), null);
  const p = spot('central.reading'); rooms.update(p, 1); assert.ok(rooms.shut > 0.9); assert.equal(rooms.elsewhere(spot('central.guide')), false); assert.equal(rooms.elsewhere(spot('hana.cafe')), true); assert.equal(rooms.elsewhere({ x: 0, y: 40, z: 0 }), true); rooms.update({ x: 0, y: h.s.world.terrainHeight(0, 0), z: 0 }, 1); assert.equal(rooms.now, null); assert.equal(rooms.shut, 0);
  assert.equal(ACOUSTICS.library.step, 'wood'); assert.equal(ACOUSTICS.atrium.step, 'marble'); assert.ok(ACOUSTICS.library.talk < 0.1 && ACOUSTICS.cafe.talk > 0.5); assert.ok(SPACES.stone.seconds > 2 * SPACES.room.seconds);
});
test('walking from the campus into the library and the cafe changes the background', async () => {
  const { ctx, nodes } = graph(), mix = new Mixer(ctx), rooms = new Rooms(h.s), { s } = h, lib = { table: { files: new Proxy({}, { get: () => ({ loop: [0, 10] }) }), shots: {} }, get: (id: string) => ({ id }), hold() {} };
  const stage = { s: s as Services, mix, lib, fail: (e: unknown) => { throw e; }, rng: () => 0.5, shelter: null, rooms } as unknown as Stage, played: string[] = [], around = new Surroundings(stage, { play: (n: string) => { played.push(n); } } as unknown as Shots);
  const level = (id: string): number => { const n = nodes.find((q) => q.kind === 'BufferSource' && q.on && q.buffer?.id === id); return n ? n.out[0].out[0].gain.to : 0; }, stay = async (at: { x: number; y?: number; z: number }): Promise<void> => { await h.api.teleport(at); await h.api.step(10); for (let i = 0; i < 80; i++) { ctx.currentTime += 0.1; const me = s.entities.get(s.entities.playerId)!; rooms.update(me.position, 0.1); around.update(false, true, 0, 0.1); } };
  await stay({ x: -150, z: -60 }); assert.ok(level('bed_leaves') > 0.4, 'leaves on the campus'); assert.equal(level('bed_library') + level('bed_cafe'), 0);
  await stay(spot('central.reading')); assert.equal(rooms.now?.zone, 'library'); assert.ok(level('bed_library') > 0.9); assert.equal(level('bed_cafe'), 0); assert.ok(played.includes('ui_page') || played.includes('step_wood2'), 'small sounds of the room'); const quiet = level('murmur');
  await stay(spot('hana.cafe')); assert.equal(rooms.now?.zone, 'cafe'); assert.ok(level('bed_cafe') > 0.9); assert.equal(level('bed_library'), 0); assert.ok(level('murmur') > quiet + 0.3); assert.ok(played.includes('cup') || played.includes('steam'));
  await stay({ x: -150, z: -60 }); assert.equal(level('bed_cafe'), 0); around.dispose(); assert.deepEqual(nodes.filter((n) => n.kind === 'BufferSource' && n.on), []);
});
test('leaves belong to the campus, and trains pass below the station now and then', () => {
  const at = { university: true, mainRoad: 200, water: 300, surface: 'grass', night: 0, rain: 0, covered: false }; assert.ok(bedLevels(at).leaves > 0.7); assert.equal(bedLevels({ ...at, university: false }).leaves, 0); assert.ok(bedLevels({ ...at, mainRoad: 10 }).leaves < 0.1);
  let on = 0, top = 0; for (let t = 0; t < 1200; t++) { const v = trainAt(t, 0); assert.ok(v >= 0 && v <= 1); if (v > 0.05) on++; top = Math.max(top, v); } assert.ok(top > 0.95); assert.ok(on / 1200 > 0.15 && on / 1200 < 0.45, (on / 1200).toFixed(2)); assert.ok(TRAIN.lasts < TRAIN.every / 4);
});
test('a crossing sings for blind people only while the green man shows, and only nearby', () => {
  const { zebras } = new SignalPlan(world.nav), z = zebras.find((q) => q.control)!, at = { x: z.ax, z: z.az }; let sang = 0, silent = 0; const only = [z];
  for (let t = 0; t < 60 * 200; t += 20) { const b = beaconAt(only, at, t), { walk } = lightsAt(z.control, t); assert.equal(b !== null, walk === 'green' || walk === 'blink'); if (b) { sang++; assert.equal(b.sound, Math.abs(z.dz) > Math.abs(z.dx) ? 'cuckoo' : 'chirp'); assert.equal(beaconAt(only, { x: at.x + 200, z: at.z + 200 }, t), null); } else silent++; } assert.ok(sang > 0 && silent > 0);
  assert.ok(new Set(zebras.filter((q) => q.control).map((q) => Math.abs(q.dz) > Math.abs(q.dx))).size === 2, 'both kinds of bird are used');
});
test('made backgrounds have no seam and an even level, and the piano pieces are whole', async () => {
  for (const id of Object.keys(BEDS)) { const d = await renderBed(id, 8000); let sum = 0, step = 0; for (let i = 0; i < d.length; i++) { sum += d[i] ** 2; if (i) step = Math.max(step, Math.abs(d[i] - d[i - 1])); } assert.ok(Math.abs(Math.sqrt(sum / d.length) / BEDS[id].rms - 1) < 0.02, id); assert.ok(Math.abs(d[0] - d[d.length - 1]) <= step, id + ' clicks'); assert.ok(d.every((v) => Math.abs(v) < 0.9), id); }
  for (const [id, q] of Object.entries(PIECES)) { assert.equal(q.tune.length, q.bars.length * q.eighths, id); const notes = notesOf(q); assert.ok(lengthOf(q) > 8 && lengthOf(q) < 25, id + ' ' + lengthOf(q)); assert.ok(notes.length > 40 && notes.every((n) => n.midi >= 28 && n.midi <= 96 && n.for > 0 && n.at < lengthOf(q)), id); }
});


import { EntityKind, type EntityId } from '../contracts/entity.ts';
import type { Vec3 } from '../contracts/math.ts';
import { SignalPlan, lightsAt } from '../city/props/signal_phase.ts';
import type { Zebra } from '../city/props/signal_phase.ts';
import type { World } from '../world/world.ts';
import { ACOUSTICS, trainAt } from './rooms.ts';
import type { Shots, Stage } from './voices.ts';
import { Loop } from './voices.ts';

export interface Spot { university: boolean; /** metres */ mainRoad: number; water: number; surface: string | null; night: number; rain: number; covered: boolean }
export type BedName = 'campus' | 'street' | 'night' | 'stream' | 'leaves' | 'rink' | 'indoor';
/** Share of each background recording for a place and hour. What belongs outside keeps its level in a room: the walls take it away, see Mixer.shelter. */
export function bedLevels(q: Spot): Record<BedName, number> {
  const out: Record<BedName, number> = { campus: 0, street: 0, night: 0, stream: 0, leaves: 0, rink: q.surface === 'ice' ? 1 : 0, indoor: q.surface === 'indoor' ? 1 : 0 };
  const road = Math.min(1, Math.max(0, 1 - (q.mainRoad - 12) / 70)), leafy = q.university ? 1 - road * 0.7 : 0.15, dry = 1 - q.rain * 0.55, dark = q.night;
  out.campus = leafy * (1 - dark) * dry; out.night = dark * (0.5 + 0.5 * leafy) * dry; out.street = (q.university ? road * 0.8 : 0.45 + 0.55 * road) * (1 - 0.45 * dark) * dry; out.stream = Math.min(1, Math.max(0, 1 - (q.water - 8) / 40)); out.leaves = q.university ? (1 - road) * dry * (0.8 - 0.25 * dark) : 0; return out;
}
const inside = (x: number, z: number, ring: readonly (readonly [number, number])[]): boolean => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [d, e] = ring[j]; if (b > z !== e > z && x < ((d - a) * (z - b)) / (e - b) + a) c = !c; } return c; };

/** Metres within which the sound of a crossing is heard. */
const BEACON = 24;
/** The sound that leads blind people over the nearest crossing with a green man: a cuckoo from north to south, chirps from east to west. Null where people have to wait. */
export function beaconAt(zebras: readonly Zebra[], p: { x: number; z: number }, tick: number): { x: number; z: number; sound: 'cuckoo' | 'chirp'; pause: number } | null {
  let best: { x: number; z: number; sound: 'cuckoo' | 'chirp'; pause: number } | null = null, d = BEACON;
  for (const q of zebras) for (const [x, z] of [[q.ax, q.az], [q.bx, q.bz]]) { const e = Math.hypot(x - p.x, z - p.z); if (e >= d) continue; const { walk } = lightsAt(q.control, tick); if (walk !== 'green' && walk !== 'blink') continue; d = e; const cuckoo = Math.abs(q.dz) > Math.abs(q.dx); best = { x, z, sound: cuckoo ? 'cuckoo' : 'chirp', pause: (cuckoo ? 1.7 : 1.35) * (walk === 'blink' ? 0.6 : 1) }; }
  return best;
}
/** Background of the place, weather, voices of people nearby, signals and animals. */
export class Surroundings {
  readonly #o: Stage; readonly #shots: Shots; readonly #beds: Record<BedName, Loop>; readonly #rain: Loop; readonly #roof: Loop; readonly #crowd: Loop; /** voices in the same room */ readonly #talk: Loop; readonly #rooms: Readonly<Record<'bed_library' | 'bed_cafe', Loop>>; readonly #train: Loop; readonly #stations: readonly Vec3[]; readonly #campus: readonly (readonly (readonly [number, number])[])[]; readonly #water: readonly Vec3[]; readonly #big: readonly Vec3[]; readonly #zebras: readonly Zebra[]; readonly #ids: EntityId[] = [];
  #wait = 0; #levels: Record<BedName, number> = { campus: 0, street: 0, night: 0, stream: 0, leaves: 0, rink: 0, indoor: 0 }; #people = 0; #inside = 0; #station = 0; #near = 0; #life = 3; #beep = 0; #growl = 4; #screech = 3; #thunder = 20; #covered = false;
  constructor(o: Stage, shots: Shots) {
    this.#o = o; this.#shots = shots; const w = o.s.world, bed = (n: BedName): Loop => new Loop(o, `bed_${n}`, 'ambience', null, n !== 'rink' && n !== 'indoor'); this.#beds = { leaves: bed('leaves'), campus: bed('campus'), street: bed('street'), night: bed('night'), stream: bed('stream'), rink: bed('rink'), indoor: bed('indoor') };
    this.#rain = new Loop(o, 'rain_open', 'ambience', null, true); this.#roof = new Loop(o, 'rain_roof', 'ambience', null); this.#crowd = new Loop(o, 'murmur', 'ambience', null, true); this.#talk = new Loop(o, 'murmur', 'ambience', null); this.#rooms = { bed_library: new Loop(o, 'bed_library', 'ambience', null), bed_cafe: new Loop(o, 'bed_cafe', 'ambience', null) }; this.#train = new Loop(o, 'bed_subway', 'ambience', null); this.#stations = w.points.filter((p) => p.kind === 'subway_entrance' && p.ref !== null).map((p) => p.position); this.#campus = w.areas.filter((a) => a.kind === 'university').map((a) => a.ring); this.#zebras = new SignalPlan((w as World).nav).zebras;
    this.#water = [...w.areas.filter((a) => a.kind === 'water' || a.kind === 'fountain').flatMap((a) => a.ring.map(([x, z]) => ({ x, y: 0, z }))), ...w.roads.filter((r) => r.name === '정릉천동로').flatMap((r) => r.points)]; this.#big = w.roads.filter((r) => ['primary', 'secondary', 'trunk'].includes(r.kind)).flatMap((r) => r.points);
  }
  update(vehicle: boolean, playing: boolean, tick: number, dt: number): void {
    const { s, rooms } = this.#o, room = rooms.now, sound = room && ACOUSTICS[room.zone], e = s.environment, me = s.entities.get(s.entities.playerId); if (!me) return; const p = me.position; this.#wait -= dt;
    if (this.#wait <= 0) {
      this.#wait = 0.5; const near = (list: readonly Vec3[]): number => { let d = Infinity; for (const v of list) d = Math.min(d, (v.x - p.x) ** 2 + (v.z - p.z) ** 2); return Math.sqrt(d); }, g = s.world.ground(p.x, p.z, p.y); this.#covered = room !== null;
      this.#levels = bedLevels({ university: this.#campus.some((r) => inside(p.x, p.z, r)), mainRoad: near(this.#big), water: near(this.#water), surface: room ? (room.zone === 'rink' ? 'ice' : 'indoor') : g?.surface ?? null, night: e.night, rain: e.rain, covered: this.#covered });
      this.#ids.length = 0; s.entities.query(p.x, p.z, 32, [EntityKind.Ped], this.#ids); this.#inside = 0; if (room) for (const id of this.#ids) { const e = s.entities.get(id); if (e && rooms.at(e.position)?.placeId === room.placeId) this.#inside++; } this.#people = this.#ids.length - this.#inside;
      let d = Infinity; this.#stations.forEach((v) => { const q = Math.hypot(v.x - p.x, v.z - p.z); if (q < d) { d = q; this.#station = v.x < -200 ? 0 : 1; } }); this.#near = Math.max(0, Math.min(1, 1 - (d - 12) / 55));
    }
    for (const n of Object.keys(this.#beds) as BedName[]) this.#beds[n].set(this.#levels[n] * (vehicle ? 0.55 : 1), 1, vehicle ? 2600 : 20000, 0.9);
    this.#rain.set(e.rain * (vehicle ? 0.35 : 0.85), 1, vehicle ? 1800 : 20000, 0.5); this.#roof.set(vehicle && !this.#covered ? e.rain * 0.8 : 0, 1, 20000, 0.3); this.#crowd.set(Math.min(0.9, Math.sqrt(this.#people / 28)) * (vehicle ? 0.4 : 1), 1, vehicle ? 1800 : 20000, 0.7);
    // Voices of the room: always a few, more when people stand in it.
    this.#talk.set(sound ? Math.min(0.8, sound.talk + Math.sqrt(this.#inside / 40) * (0.25 + sound.talk)) : 0, 1, sound ? sound.clear : 20000, 0.6); for (const n of ['bed_library', 'bed_cafe'] as const) this.#rooms[n].set(sound?.bed === n ? sound.level : 0, 1, 20000, 0.6);
    this.#train.set(this.#near > 0 ? this.#near * trainAt(tick / 60, this.#station) * (vehicle ? 0.3 : 0.9) : 0, 1, 20000, 0.5);
    if (!playing) return;
    // Sound for blind pedestrians, only while the green man shows. It comes faster when he blinks.
    this.#beep -= dt; if (this.#beep <= 0) { const b = beaconAt(this.#zebras, p, tick); this.#beep = b ? b.pause : 0.25; if (b) this.#shots.play(b.sound, { at: { x: b.x, y: s.world.terrainHeight(b.x, b.z) + 1.2, z: b.z }, near: 4, gain: 0.3, outdoors: true }); }
    if (sound && sound.life.length && (this.#life -= dt) <= 0) { const { rng } = this.#o, [name, gain, from, to] = sound.life[Math.floor(rng() * sound.life.length)], a = rng() * Math.PI * 2, far = 4 + rng() * 7; this.#life = (from + rng() * (to - from)) / sound.life.length; this.#shots.play(name, { at: { x: p.x + Math.cos(a) * far, y: p.y + 1, z: p.z + Math.sin(a) * far }, near: 4, gain, outdoors: false }); }
    this.#growl -= dt; if (this.#growl <= 0) { this.#growl = 6 + this.#o.rng() * 8; this.#ids.length = 0; s.entities.query(p.x, p.z, 45, [EntityKind.Animal], this.#ids); const id = this.#ids.find((v) => v !== me.vehicle); const t = id === undefined ? null : s.entities.get(id); if (t) this.#shots.play(this.#o.rng() < 0.3 ? 'chuff' : 'growl', { at: t.position, near: 7, gain: 0.8, from: t.id }); }
    this.#screech -= dt; if (this.#screech <= 0) { this.#screech = 5 + this.#o.rng() * 5; for (const b of s.entities.all(EntityKind.Boss)) if (Math.hypot(b.position.x - p.x, b.position.z - p.z) < 160) this.#shots.play('screech', { at: b.position, near: 22, gain: 0.8, from: b.id }); }
    if (e.rain > 0.7) { this.#thunder -= dt; if (this.#thunder <= 0) { this.#thunder = 28 + this.#o.rng() * 50; this.#shots.play('thunder', { bus: 'ambience', outdoors: true, gain: 0.35 + this.#o.rng() * 0.4, cut: 1500 }); } }
  }
  dispose(): void { for (const l of [...Object.values(this.#beds), this.#rain, this.#roof, this.#crowd, this.#talk, ...Object.values(this.#rooms), this.#train]) l.dispose(); }
}

/** Which room the player is in, what it sounds like and how much of the street comes in. Works on the floors and doors that places register, so it knows no building model. */
import type { PlaceDefinition } from '../contracts/place.ts';
import type { Vec3 } from '../contracts/math.ts';
import type { Services } from '../contracts/loop.ts';
import { insideRing, project } from '../world/geometry.ts';
import { isFiniteVec } from '../physics/vec.ts';
import { safeClamp } from './polish/safe_param.ts';
import type { FloorSpec, RoadInfo, WorldQuery } from '../contracts/world.ts';

/** atrium: tall stone lobby; hall: corridors and exhibitions; lounge: people sit and talk; study: they sit and work. */
export type Zone = 'atrium' | 'hall' | 'lounge' | 'study' | 'library' | 'cafe' | 'clinic' | 'rink';
export type Space = 'stone' | 'room' | 'soft' | 'ice';
export interface Acoustics {
  readonly space: Space; /** level of the echo, 0..1 */ readonly wet: number;
  /** what the soles hit */ readonly step: 'marble' | 'wood' | 'indoor';
  /** voices that belong to the room even when nobody is drawn, 0..1, and how clear they are, Hz */ readonly talk: number; readonly clear: number;
  /** made background, see beds.ts */ readonly bed: 'bed_library' | 'bed_cafe' | null; readonly level: number;
  /** small sounds now and then: name, level, shortest and longest pause in seconds */ readonly life: readonly (readonly [name: string, gain: number, from: number, to: number])[];
}
export const ACOUSTICS: Readonly<Record<Zone, Acoustics>> = {
  atrium: { space: 'stone', wet: 0.5, step: 'marble', talk: 0.3, clear: 2600, bed: null, level: 0, life: [['step_marble1', 0.16, 5, 14]] },
  hall: { space: 'stone', wet: 0.34, step: 'marble', talk: 0.1, clear: 1500, bed: null, level: 0, life: [['step_marble2', 0.12, 9, 22]] },
  lounge: { space: 'room', wet: 0.24, step: 'marble', talk: 0.38, clear: 4200, bed: 'bed_cafe', level: 0.45, life: [['cup', 0.12, 9, 20]] },
  study: { space: 'soft', wet: 0.22, step: 'indoor', talk: 0.12, clear: 1300, bed: 'bed_library', level: 0.8, life: [['ui_page', 0.16, 7, 18]] },
  library: { space: 'room', wet: 0.2, step: 'wood', talk: 0.05, clear: 900, bed: 'bed_library', level: 1, life: [['ui_page', 0.2, 5, 15], ['step_wood2', 0.09, 12, 30]] },
  cafe: { space: 'room', wet: 0.2, step: 'wood', talk: 0.55, clear: 6500, bed: 'bed_cafe', level: 1, life: [['cup', 0.26, 2.5, 8], ['steam', 0.22, 14, 34]] },
  clinic: { space: 'soft', wet: 0.26, step: 'marble', talk: 0.08, clear: 1400, bed: null, level: 0, life: [] },
  rink: { space: 'ice', wet: 0.42, step: 'indoor', talk: 0.12, clear: 2200, bed: null, level: 0, life: [] },
};
/** Rooms by the name of their floor. The first rule that fits wins, the last one is for the rest of the building. */
const ZONES: Readonly<Record<string, readonly (readonly [RegExp, Zone])[]>> = {
  main_hall: [[/./, 'hall']],
  sk_future: [[/^(lounge|tier|aisle)/, 'study'], [/^(atrium|agora|seat|f2|lobby|porch)/, 'atrium'], [/./, 'hall']],
  samsung_centennial: [[/^cafe/, 'cafe'], [/^lounge/, 'study'], [/^museum/, 'hall'], [/./, 'atrium']],
  lg_posco: [[/^hall$/, 'cafe'], [/^lounge/, 'study'], [/^lobby/, 'atrium'], [/./, 'hall']],
  central_library: [[/^lounge/, 'study'], [/^(vestibule|lobby|niche)/, 'hall'], [/./, 'library']],
  'media-hall': [[/^lounge/, 'lounge'], [/^lifts/, 'hall'], [/./, 'atrium']],
  jeonggyeong: [[/^(study|glassroom)/, 'study'], [/./, 'hall']],
  hana_square: [[/^cafe/, 'cafe'], [/^(lounge|piano)/, 'lounge'], [/^(hall$|hall_stair|atrium|stage|pavilion|pav_)/, 'atrium'], [/./, 'hall']],
  science_library: [[/^(alpha|infinity|booths)/, 'study'], [/^(stacks|gallery)/, 'library'], [/^(lobby|main)/, 'atrium'], [/./, 'hall']],
  'medice-hospital': [[/./, 'clinic']],
  'medice-rink': [[/^(lobby|landing|garage|stair)/, 'hall'], [/./, 'rink']],
};
const shortName = (id: string): string => id.slice(id.lastIndexOf('.') + 1);
export const zoneOf = (placeId: string, floorId: string): Zone => ZONES[placeId]?.find(([q]) => q.test(shortName(floorId)))?.[1] ?? 'hall';

/** Steps between two walls or below the ceiling of a room are inside; steps in front of a door are not. */
const LOW = 6;
export const roofed = (p: Pick<PlaceDefinition, 'floors'>, f: FloorSpec): boolean => f.surface === 'indoor' || f.surface === 'ice' || (f.surface === 'stairs' && (f.ceilingY - f.y < LOW || p.floors.some((q) => q.surface === 'indoor' && Math.abs(q.ceilingY - f.ceilingY) < 0.01)));

export interface Room { readonly placeId: string; readonly floorId: string; readonly zone: Zone }
/** How closed the walls are around a point, 0..1: an open door lets some of the street in. */
export function shutAt(p: Pick<PlaceDefinition, 'anchors'>, at: Vec3): number {
  let d = Infinity; for (const a of p.anchors) if (a.kind === 'door' && Math.abs(a.position.y - at.y) < 2.5) d = Math.min(d, Math.hypot(a.position.x - at.x, a.position.z - at.z)); return 1 - 0.4 * Math.max(0, 1 - d / 9);
}
/** Tone and level of everything outside for ears behind walls. */
export const muffle = (shut: number): { hz: number; gain: number } => {
  const v = safeClamp(shut, 0, 1);
  return { hz: 20000 * (420 / 20000) ** v, gain: 1 - 0.62 * v };
};

// The ambient layers also use Rooms with only a ground query.
interface RoomServices {
  readonly world: Pick<WorldQuery, 'ground'> & Partial<Pick<WorldQuery, 'roads' | 'terrainHeight'>>;
  readonly places: Services['places'];
}

export class Rooms {
  now: Room | null = null; /** 0 under the open sky, up to 1 deep inside */ shut = 0;
  private readonly s: RoomServices; private wait = 0;
  #tunnels?: readonly RoadInfo[];
  constructor(s: RoomServices) { this.s = s; }
  /** Tunnel paths in the map have surface heights. Only use their footprint
   * below ground, and let registered floors (including the subway) win. */
  #tunnel(p: Vec3): Room | null {
    const { world } = this.s;
    if (!world.roads || !world.terrainHeight || world.terrainHeight(p.x, p.z) - p.y < 2) return null;
    this.#tunnels ??= world.roads.filter((road) => road.tunnel);
    for (const { id, width, points } of this.#tunnels) {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], u = project(p.x, p.z, a.x, a.z, b.x, b.z);
        if (Math.hypot(p.x - a.x - (b.x - a.x) * u, p.z - a.z - (b.z - a.z) * u) <= width / 2)
          return { placeId: 'tunnel.' + id, floorId: id, zone: 'hall' };
      }
    }
    return null;
  }
  at(p: Vec3): Room | null {
    if (!isFiniteVec(p)) return null;
    const g = this.s.world.ground(p.x, p.z, p.y);
    if (!g) return this.#tunnel(p);
    if (g.placeId === null) return null;
    const place = this.s.places.get(g.placeId); if (!place) return null;
    const f = place.floors.find((q) => Math.abs(q.y - g.y) < 1e-3 && p.y < q.ceilingY && insideRing(p.x, p.z, q.ring)); return f && roofed(place, f) ? { placeId: place.id, floorId: f.id, zone: zoneOf(place.id, f.id) } : null;
  }
  /** True for a sound that has to come through the walls of the room the player is in. */
  elsewhere(p: Vec3): boolean { return this.now === null || this.at(p)?.placeId !== this.now.placeId; }
  update(p: Vec3, dt: number): void {
    if ((this.wait -= dt) > 0 || !isFiniteVec(p)) return;
    this.wait = 0.12; this.now = this.at(p);
    const place = this.now && this.s.places.get(this.now.placeId);
    this.shut = place ? shutAt(place, p) : this.now ? 1 : 0;
  }
  reset(): void { this.wait = 0; this.now = null; this.shut = 0; }
}

/** seconds: time to fall by 60 dB. hz: what is left of the treble at first. pre: seconds until the first wall answers. */
export const SPACES: Readonly<Record<Space, { seconds: number; hz: number; pre: number }>> = { stone: { seconds: 2.3, hz: 4600, pre: 0.02 }, room: { seconds: 0.85, hz: 5600, pre: 0.007 }, soft: { seconds: 0.42, hz: 3000, pre: 0.004 }, ice: { seconds: 2.9, hz: 3400, pre: 0.032 } };
/** One channel of the echo of a room: a few early walls, then noise that falls and gets darker. */
export function echo(space: Space, sr: number, right: boolean): Float32Array<ArrayBuffer> {
  const { seconds, hz, pre } = SPACES[space], n = Math.ceil(seconds * sr), start = Math.round(pre * sr);
  let a = right ? 20260917 : 20260301; const r = (): number => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 2147483648 - 1; }, out = new Float32Array(n); let y = 0;
  for (let i = start; i < n; i++) { const t = (i - start) / sr, k = 1 - Math.exp(-2 * Math.PI * hz * (0.25 + 0.75 * Math.exp(-3 * t / seconds)) / sr); y += k * (r() - y); out[i] = y * Math.exp(-6.9078 * t / seconds) * Math.min(1, t / 0.004) * Math.min(1, (n - 1 - i) / (0.02 * sr)); }
  for (let k = 0; k < 6; k++) { const i = start + Math.round((0.003 + k * (pre + 0.004) * (0.8 + 0.3 * Math.abs(r()))) * sr); if (i < n) out[i] += r() * 0.7 / (k + 1); }
  return out;
}

/** Seconds between two trains of one direction, and how long one is felt above the platform. */
export const TRAIN = { every: 96, lasts: 15 } as const;
/** Strength of the trains below a station, 0..1. Two directions that do not keep step. */
export function trainAt(seconds: number, station: number): number {
  const one = (shift: number, every: number): number => { const t = (((seconds + shift) % every) + every) % every; return t < TRAIN.lasts ? Math.sin(Math.PI * t / TRAIN.lasts) ** 1.4 : 0; };
  return Math.min(1, one(station * 31, TRAIN.every) + 0.8 * one(40 + station * 17, TRAIN.every * 1.17));
}


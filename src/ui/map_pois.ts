/**
 * Places for the campus map that come from the modules that build them: the photo landmarks (안암 12경), the exits of the two
 * subway stations and the bus stops. No coordinate is written down here, so a landmark that moves takes its mark on the map with it.
 */
import type { SavePort } from '../contracts/save.ts';
import type { WorldQuery } from '../contracts/world.ts';
import { ANAM_12_LANDMARKS, photoStampKey } from '../gameplay/photo_challenge/catalog.ts';
import { MODULE_NAME as MONUMENTS, MONUMENT_418_SITE } from '../places/campus_monuments/sites.ts';
import { LINES } from '../places/campus_transit/routes.ts';
import type { StationId } from '../places/landmark_craft/subway_exits.ts';

export type PoiGroup = 'photo12' | 'transit';
export interface MapPoi {
  readonly id: string; readonly group: PoiGroup; readonly kind: 'photo' | 'exit' | 'stop';
  readonly name: string; /** second line in the list */ readonly note: string;
  readonly x: number; readonly z: number;
  /** number of a subway exit, drawn on its seal */ readonly number: string | null;
  /** further words the search finds it by */ readonly words: readonly string[];
}
export const POI_GROUPS: Readonly<Record<PoiGroup, string>> = { photo12: '안암 12경', transit: '교통(역·정류장)' };

/** The twelve photo landmarks. One that a module of its own builds stands where that module puts it. */
export function photoPois(): MapPoi[] {
  return ANAM_12_LANDMARKS.map((l): MapPoi => {
    const built = l.worldRef === `${MONUMENTS}/${MONUMENT_418_SITE.id}` ? MONUMENT_418_SITE : null;
    return { id: l.id, group: 'photo12', kind: 'photo', name: l.name, note: l.district, x: built?.x ?? l.at[0], z: built?.z ?? l.at[1], number: null, words: [l.shortName, l.district, POI_GROUPS.photo12] };
  });
}
/** Ids of the landmarks whose stamp is in the saved game. */
export function stampedIn(save: Pick<SavePort, 'read'>): Set<string> {
  const r = save.read(), progress = r.status === 'ok' ? r.save.progress : {};
  return new Set(ANAM_12_LANDMARKS.filter((l) => (progress[photoStampKey(l.id)] ?? 0) > 0).map((l) => l.id));
}

const STATIONS: Readonly<Record<StationId, { name: string; exits: number }>> = { anam: { name: '안암역', exits: 4 }, korea_univ: { name: '고려대역', exits: 6 } };
/**
 * Exits of 안암역 and 고려대역. landmark_craft finds them among the points of the map by the same rule and then moves each canopy
 * aside until it stands clear of road and stairs. The map leads to the stairs themselves, which landmark_craft keeps as rawX and rawZ.
 */
export function exitPois(world: Pick<WorldQuery, 'points'>): MapPoi[] {
  const found = new Map<string, MapPoi>();
  for (const p of world.points) {
    const ref = p.kind === 'subway_entrance' ? p.ref?.trim() ?? '' : '', station: StationId = p.position.x < 0 ? 'anam' : 'korea_univ', { name, exits } = STATIONS[station], id = `subway_${station}_${ref}`;
    if (!/^[1-9]$/.test(ref) || Number(ref) > exits || found.has(id)) continue;
    found.set(id, { id, group: 'transit', kind: 'exit', name: `${name} ${ref}번 출구`, note: '지하철 6호선', x: p.position.x, z: p.position.z, number: ref, words: ['지하철 6호선'] });
  }
  return [...found.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}
/** Stops of the campus shuttle and the buses 273 and 144. Lines that halt at the same kerb share one mark, under the name that says most. */
export function stopPois(): MapPoi[] {
  const kerbs = new Map<string, { id: string; name: string; at: readonly [number, number]; lines: string[]; words: string[] }>();
  for (const l of LINES) for (const s of l.stops) {
    const line = /\d+번/.exec(l.label)?.[0] ?? '셔틀', key = s.at.join(), k = kerbs.get(key);
    if (!k) { kerbs.set(key, { id: `stop_${l.id}_${s.id}`, name: s.name, at: s.at, lines: [line], words: [l.label, s.name] }); continue; }
    if (s.name.length > k.name.length) k.name = s.name;
    if (!k.lines.includes(line)) k.lines.push(line);
    k.words.push(l.label, s.name);
  }
  return [...kerbs.values()].map((k): MapPoi => ({ id: k.id, group: 'transit', kind: 'stop', name: `${k.name} 정류장`, note: `${k.lines.join(' · ')} 버스`, x: k.at[0], z: k.at[1], number: null, words: k.words }));
}
export const mapPois = (world: Pick<WorldQuery, 'points'>): MapPoi[] => [...photoPois(), ...exitPois(world), ...stopPois()];

const INITIALS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', FINALS = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
/** Number of a syllable among 가..힣, or -1. */
const syllable = (c: string | undefined): number => { const n = (c?.charCodeAt(0) ?? 0) - 0xac00; return n >= 0 && n < 11172 ? n : -1; };
const initial = (c: string | undefined): string | null => { const n = syllable(c); return n < 0 ? null : INITIALS[Math.floor(n / 588)]!; };
export const plain = (s: string): string => s.normalize('NFC').toLowerCase().replace(/[\s·.,()\-_/'"]/g, '');
/** Whether the query stands at a place of the text. The last syllable may still be half typed: 아 and 암 both lead to 아마. */
function standsAt(text: string, query: string, at: number): boolean {
  for (let i = 0; i < query.length; i++) {
    const q = query[i]!, t = text[at + i]; if (q === t) continue; if (t === undefined) return false;
    if (INITIALS.includes(q)) { if (initial(t) === q) continue; return false; }
    const a = syllable(q), b = syllable(t); if (i < query.length - 1 || a < 0 || b < 0) return false;
    const end = a % 28; if (end === 0) return a === b - (b % 28);
    return a - end === b && initial(text[at + i + 1]) === FINALS[end];
  }
  return true;
}
/** Position of a query in a text, both without spaces and marks, or -1. Initials such as ㅈㅇㄷㅅㄱ find 중앙도서관. */
export function indexIn(text: string, query: string): number {
  const t = plain(text), q = plain(query); if (!q) return -1;
  for (let i = 0; i + q.length <= t.length; i++) if (standsAt(t, q, i)) return i;
  return -1;
}
/** Best first: the exact name, then names that begin with the query, contain it, and those another word leads to. Nearer places win a tie. */
export function search<T extends { label: string; words?: readonly string[]; d: number }>(all: readonly T[], query: string): T[] {
  const q = plain(query);
  return all.flatMap((v) => {
    const i = indexIn(v.label, q), rank = plain(v.label) === q ? 0 : i === 0 ? 1 : i > 0 ? 2 : v.words?.some((w) => indexIn(w, q) >= 0) ? 3 : -1;
    return rank < 0 ? [] : [{ v, rank }];
  }).sort((a, b) => a.rank - b.rank || a.v.d - b.v.d).map((r) => r.v);
}

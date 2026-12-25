import type { EnvironmentPort } from '../contracts/environment.ts';
import { LANDMARKS } from '../world/landmarks.ts';
import { checkMission, toActivity } from './script/format.ts';
import type { Mission } from './script/format.ts';

/** Everything that designers change lives in public/content. x and z are metres on the map; heights always come from WorldQuery. */
export type Spot = readonly [x: number, z: number];
export type Line = readonly [speaker: string | null, text: string];
export interface Lines { start: readonly Line[]; success: readonly string[]; gold: readonly string[]; /** by reason */ fail: Readonly<Record<string, string>> }
export interface ActivityDef {
  id: string; kind: string; title: string; offer: string; at: Spot; /** radians */ yaw: number; /** credits needed */ unlock: number;
  /** seconds, 0 = no limit */ limitS: number; warnBelowS: number;
  gold: number; better: 'low' | 'high'; unit: '초' | '점' | '%' | '명' | '℃' | '골';
  money: number; credits: number; /** Ability key written to progress on the first clear. */ grants?: string;
  weather?: EnvironmentPort['weather']; night?: boolean; lines: Lines; params: Readonly<Record<string, unknown>>;
}
export interface PlaceSpot { id: string; label: string; at: Spot }
export interface Shop extends PlaceSpot { quest: 'flyers' | 'supplies' | 'guests'; request: string; thanks: string }
export interface Tiger extends PlaceSpot { hint: string }
/** Quick ways between places that a mission has opened. */
export interface Travel { id: string; flag: string; verb: string; question: string; arrived: string; /** game minutes */ minutes: number; /** Only stops where the player has been. */ visited: boolean; stops: readonly PlaceSpot[] }
/** A shop where E buys something at once. */
export interface Eat extends PlaceSpot { kind: 'cafe' | 'meal' | 'gacha'; item: string; price: number }
export interface SpeedTrap extends PlaceSpot { /** foot of the camera */ pole: Spot; limitKmh: number }
export type LitterType = 'cone' | 'sign' | 'box';
export interface StreetCat { id: string; name: string; at: Spot; coat: 'orange' | 'grey' | 'tuxedo' | 'calico' | 'black'; hint: string }
export interface Goods extends PlaceSpot { key: string; price: number; line: string }
export interface MapContent {
  kiosks: readonly PlaceSpot[]; wardrobes: readonly PlaceSpot[]; wardrobePrice: number;
  tigers: readonly Tiger[]; shops: readonly Shop[]; goods: readonly Goods[];
  statue: PlaceSpot & { snackPrice: number; outfitPrice: number };
  travel: readonly Travel[]; /** Rooms to rent, by the flag of the mission's choice. */ homes: readonly (PlaceSpot & { flag: string })[];
  /** Secret missions the old men in the park know about. */ rumors: readonly { id: string; at: Spot; text: string }[]; jeon: { at: Spot; label: string };
  /** What stays in the streets after a mission. */ traces: { lights: { flag: string; from: Spot; to: Spot }; posters: { flag: string; at: readonly Spot[] } }; /** How to use a reward, by flag. */ how: Readonly<Record<string, string>>;
  eats: readonly Eat[]; speedTraps: readonly SpeedTrap[]; litter: readonly { type: LitterType; at: Spot }[]; cats: readonly StreetCat[];
  /** Vehicles that stand around. */ rides: readonly { id: string; type: 'kickboard' | 'scooter' | 'patrolCart'; at: Spot }[];
  hospital: { at: Spot; yaw: number; quietAt: Spot; quietRadius: number }; office: { at: Spot; yaw: number };
  lines: Readonly<Record<string, readonly string[]>>;
}
export type OpeningStep =
  | { type: 'flyover'; seconds: number; clock: number; spawn: Spot; yaw: number; path: readonly (readonly [x: number, above: number, z: number])[]; look: readonly (readonly [x: number, above: number, z: number])[]; lines: readonly Line[] }
  | { type: 'say'; lines: readonly Line[]; seconds: number }
  | { type: 'goto'; to: Spot; radius: number; objective: string; hint: string | null; vehicle: string | null; vehicleAt: Spot | null; lines: readonly Line[] }
  | { type: 'activity'; id: string; override: Partial<Omit<ActivityDef, 'id' | 'kind'>>; retry: boolean }
  | { type: 'shadow'; seconds: number; to: Spot; lines: readonly Line[] };
export interface Opening { id: 'opening'; steps: readonly OpeningStep[]; end: readonly Line[] }
export interface Content { activities: readonly ActivityDef[]; map: MapContent; opening: Opening; /** Written missions, already turned into activities. */ missions: readonly ActivityDef[] }

const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isSpot = (v: unknown): v is Spot => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
/** Parameter types an activity can ask for. */
export type ParamType = 'mission' | 'number' | 'text' | 'spot' | 'spots' | 'lines' | 'texts' | 'numbers';
const isLine = (v: unknown): v is Line => Array.isArray(v) && v.length === 2 && (v[0] === null || typeof v[0] === 'string') && typeof v[1] === 'string' && v[1].length > 0;
const CHECK: Record<ParamType, (v: unknown) => boolean> = {
  mission: obj,
  number: (v) => typeof v === 'number' && Number.isFinite(v), text: (v) => typeof v === 'string' && v.length > 0, spot: isSpot,
  spots: (v) => Array.isArray(v) && v.length > 0 && v.every(isSpot), lines: (v) => Array.isArray(v) && v.length > 0 && v.every(isLine),
  texts: (v) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string'), numbers: (v) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'number'),
};
export const checkParams = (d: ActivityDef, spec: Readonly<Record<string, ParamType>>): string[] => [
  ...Object.entries(spec).filter(([k, t]) => !CHECK[t](d.params[k])).map(([k, t]) => `${d.id}: params.${k} must be a ${t}`),
  ...Object.keys(d.params).filter((k) => !Object.hasOwn(spec, k)).map((k) => `${d.id}: params.${k} is not used by '${d.kind}'`),
];

export interface RawContent { activities: unknown; map: unknown; opening: unknown; /** file name and content of everything listed in story/index.json and side/index.json */ missions: readonly { file: string; data: unknown }[] }
/** Refuses content that would only fail in the middle of a game. */
export function checkContent(raw: RawContent, kinds: Readonly<Record<string, Readonly<Record<string, ParamType>>>>): Content {
  const bad: string[] = [], { activities, map, opening } = raw;
  if (!Array.isArray(activities) || !obj(map) || !obj(opening) || !Array.isArray(opening.steps)) throw new Error('content: activities, map or opening has the wrong shape');
  const ids = new Set<string>();
  for (const d of activities as ActivityDef[]) {
    if (!d.id || ids.has(d.id)) bad.push(`activity '${d.id}': missing or repeated id`);
    ids.add(d.id);
    if (!Object.hasOwn(kinds, d.kind)) { bad.push(`${d.id}: unknown kind '${d.kind}'`); continue; }
    if (!isSpot(d.at)) bad.push(`${d.id}: at must be [x, z]`);
    for (const k of ['yaw', 'unlock', 'limitS', 'warnBelowS', 'gold', 'money', 'credits'] as const) if (typeof d[k] !== 'number' || !Number.isFinite(d[k])) bad.push(`${d.id}: ${k} must be a number`);
    if (!d.lines || !d.lines.start.every(isLine) || d.lines.success.length === 0 || d.lines.gold.length === 0 || Object.keys(d.lines.fail).length === 0) bad.push(`${d.id}: lines need start, success, gold and fail`);
    bad.push(...checkParams(d, kinds[d.kind]));
  }
  const m = map as unknown as MapContent;
  for (const [k, list] of [['kiosks', m.kiosks], ['wardrobes', m.wardrobes], ['tigers', m.tigers], ['shops', m.shops], ['goods', m.goods], ['homes', m.homes], ['eats', m.eats], ['speedTraps', m.speedTraps], ['travel stops', Array.isArray(m.travel) ? (m.travel as readonly Travel[]).flatMap((t) => t.stops.map((q) => ({ ...q, id: `${t.id}.${q.id}` }))) : []]] as const) {
    if (!Array.isArray(list) || list.length === 0) { bad.push(`map.${k} is empty`); continue; }
    const seen = new Set<string>();
    for (const p of list as readonly PlaceSpot[]) { if (!p.id || seen.has(p.id) || !isSpot(p.at) || !p.label) bad.push(`map.${k}: '${p.id}' needs its own id, label and [x, z]`); seen.add(p.id); }
  }
  for (const s of (opening as unknown as Opening).steps) if (s.type === 'activity' && !ids.has(s.id)) bad.push(`opening: unknown activity '${s.id}'`);
  for (const [k, list] of [['litter', m.litter], ['cats', m.cats], ['rides', m.rides]] as const) if (!Array.isArray(list) || !(list as readonly { at: Spot }[]).every((q) => isSpot(q.at))) bad.push(`map.${k}: every entry needs [x, z]`);
  if (Array.isArray(m.eats)) for (const e of m.eats) if (!(e.price > 0) || !['cafe', 'meal', 'gacha'].includes(e.kind) || !e.item) bad.push(`map.eats: '${e.id}' needs kind, item and price`);
  if (!obj(m.how) || !Array.isArray(m.rumors) || !isSpot(m.jeon?.at) || !isSpot(m.traces?.lights?.from) || !isSpot(m.traces.lights.to) || !m.traces.posters?.at?.every(isSpot)) bad.push('map: how, rumors, jeon or traces has the wrong shape'); else for (const r of m.rumors) if (!isSpot(r.at) || !raw.missions.some((f) => (f.data as Mission | null)?.id === r.id)) bad.push(`map.rumors: '${r.id}' is not a mission with a place`);
  const all = new Set([...ids, 'opening', ...raw.missions.map((f) => (f.data as Mission | null)?.id).filter((x): x is string => typeof x === 'string')]), seen = new Set<string>();
  for (const { file, data } of raw.missions) {
    bad.push(...checkMission(data, { missions: all, activities: ids, landmarks: new Set(Object.keys(LANDMARKS)) }).map((b) => `${file}: ${b}`));
    const id = (data as Mission | null)?.id; if (id !== undefined && seen.has(id)) bad.push(`${file}: the id '${id}' is used twice`); if (id !== undefined) seen.add(id);
  }
  if (bad.length) throw new Error(`content has ${bad.length} problem(s):\n  ${bad.join('\n  ')}`);
  return { activities: activities as ActivityDef[], map: m, opening: opening as unknown as Opening, missions: raw.missions.map((f) => toActivity(f.data as Mission)) };
}
export async function fetchContent(base: string): Promise<RawContent> {
  const get = async (name: string): Promise<unknown> => { const url = new URL(`content/${name}.json`, base), r = await fetch(url); if (!r.ok) throw new Error(`${url.pathname}: HTTP ${r.status}`); return r.json(); };
  const [activities, map, opening] = await Promise.all([get('activities'), get('map'), get('opening')]);
  const lists = await Promise.all((['story', 'side'] as const).map(async (dir) => { const names = await get(`${dir}/index`); if (!Array.isArray(names) || !names.every((n) => typeof n === 'string')) throw new Error(`content/${dir}/index.json must be a list of file names without .json`); return (names as string[]).map((n) => `${dir}/${n}`); }));
  const missions = await Promise.all(lists.flat().map(async (file) => ({ file, data: await get(file) })));
  return { activities, map, opening, missions };
}

import { ARCHETYPES } from '../../contracts/archetypes.ts';
import type { ArchetypeKey } from '../../contracts/archetypes.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { EnvironmentPort, Weather } from '../../contracts/environment.ts';
import type { StreetCat } from '../content.ts';
import type { Line } from '../content.ts';

/** Street events: what they are made of, and the check that refuses a file which would only fail in the middle of a game. */
export const ZONES = { chamsari: '참살이길', godae: '고대앞·안암오거리', beophu: '법후·개운사길·원룸촌', hospital: '안암병원·의과대·약국거리', campus: '캠퍼스' } as const;
export type Zone = keyof typeof ZONES;
export const PROPS = ['amp', 'mic', 'guitar', 'tipcase', 'foodbox', 'flyers', 'batter', 'treat', 'baton', 'flag', 'suitcase', 'umbrella', 'movingbox', 'parcel', 'coffee', 'medicine', 'bloodbox', 'triangle', 'beacon', 'acorns', 'camera', 'bench', 'sign', 'schoolbag'] as const;
export type PropKind = (typeof PROPS)[number];

/** Bodies that src/actors cannot draw: a cat, and somebody sitting in a wheelchair. */
export const CRITTERS = ['cat', 'wheelchair'] as const;
export type Critters = (typeof CRITTERS)[number];
export const isCritter = (as: string): as is Critters => (CRITTERS as readonly string[]).includes(as);

/** walk: off every carriageway. lane: a vehicle at the side of a road, clear of the centreline. Heights always come from WorldQuery. */
export interface EventSpot { x: number; z: number; on: 'walk' | 'lane' }
/** hours: spans of the clock in minutes, [from, to); a span may run past midnight. */
export interface When { hours: readonly (readonly [from: number, to: number])[]; weather: readonly Weather[] }
export interface CastDef {
  id: string; name: string; at: string;
  as: ArchetypeKey | Critters; coat?: StreetCat['coat'];
  /** Looks at this spot or person; vehicles point at it. */ face?: string;
  /** Walks to and fro between its place and this spot. */ pace?: string;
  tags?: readonly string[];
}
/** at: a spot, or on: somebody who holds it. solid: people cannot walk through it. */
export interface PropDef { kind: PropKind; at?: string; on?: string; face?: string; solid?: boolean }

interface StepBase { /** Shown as the task. */ goal: string; hint?: string; limitS?: number; say?: readonly Line[]; done?: readonly Line[] }
export type StepDef = StepBase & (
  | { do: 'talk'; with: string; ask: string; times?: number; lines: readonly Line[]; cost?: number }
  | { do: 'gather'; items: readonly string[]; prop: PropKind; ask: string }
  | { do: 'place'; spots: readonly string[]; prop: PropKind; ask: string }
  /** care: what running and bumping cost, per second and per bump, out of 1. */
  | { do: 'carry'; /** Left out when the player carries an animal. */ item?: PropKind; to: readonly string[]; ask: string; care?: { label: string; run: number; bump: number } }
  | { do: 'haul'; item: PropKind; from: string; to: string; count: number; pace: number; take: string; ask: string }
  /** close: has to stay under the player's umbrella. push: the player pushes the first person, slowly. */
  | { do: 'escort'; who: readonly string[]; to: string; pace: number; loseM: number; close?: { withinM: number; label: string; loseS: number }; push?: { label: string; most: number } }
  | { do: 'chase'; who: string; path: readonly string[]; pace: number; startM: number; loseM: number }
  /** Either talked down with E or stopped with a shove. */
  | { do: 'settle'; who: readonly string[]; talks: number; ask: string; lines: readonly Line[] }
  | { do: 'rhythm'; at: string; radius: number; beats: number; need: number; everyS: number; windowS: number; ask: string; /** A shout counts as a beat. */ shout?: boolean; /** Noise ends it. */ quiet?: boolean }
  | { do: 'signal'; at: string; groups: readonly (readonly string[])[]; exits: readonly string[]; cars: readonly string[]; everyS: number; windowS: number; misses: number; ask: string }
  | { do: 'flyers'; who: readonly string[]; need: number; rivalEveryS: number; ask: string }
  /** One of them owns the car, a different one every time. */
  | { do: 'find'; who: readonly string[]; car: string; ask: string; wrong: readonly Line[]; right: Line }
  | { do: 'tame'; who: string; nearM: number; seconds: number; ask: string }
  | { do: 'follow'; who: string; path: readonly string[]; pace: number; shyM: number; loseM: number }
  | { do: 'shot'; at: readonly string[]; shots: number; misses: number; nearM: number; farM: number; ask: string }
  | { do: 'drive'; vehicle: ArchetypeKey; at: string; face: string; to: readonly string[]; radius: number; passengers?: readonly string[]; /** Said on the way, one for every stop but the last. */ stops?: readonly Line[]; rival?: { who: string; pace: number } }
  | { do: 'clear'; who: readonly string[]; aside: readonly string[]; ask: string }
  /** Somebody or something goes its way while the player watches. */
  | { do: 'move'; who: string; path: readonly string[]; pace: number });
export type StepKind = StepDef['do'];
type Step<K extends StepKind> = Extract<StepDef, { do: K }>;
export type { Step as StepOf };

export interface EventDef {
  id: string; no: number; zone: Zone; title: string; /** One line on the notice when it begins. */ notice: string;
  at: string; when: When; cooldownS: number; /** Metres from the start at which a running event is lost. */ leashM: number;
  reward: { money: number; /** first time only */ credits: number; fame: number };
  spots: Readonly<Record<string, EventSpot>>; cast: readonly CastDef[]; props: readonly PropDef[];
  /** Said over the heads of the cast while nobody has stepped in: cast id and text. */ barks: readonly (readonly [who: string, text: string])[];
  steps: readonly StepDef[]; success: readonly Line[]; fail: Readonly<Record<string, Line>>;
}
export interface Catalog { version: 1; events: readonly EventDef[] }

export const TRIGGER_M = 75, MOST_ACTIVE = 2, EVENT_COUNT = 40;
/** Reasons that every event can end for. */
export const COMMON_FAILS = ['time', 'left', 'hurt', 'downed'] as const;
/** Reasons that only some steps know. */
const STEP_FAILS: Partial<Record<StepKind, readonly string[]>> = { carry: ['broken'], escort: ['lost'], chase: ['escaped'], rhythm: ['offbeat'], signal: ['jam'], flyers: ['rival'], follow: ['lost'], shot: ['blurred'], drive: ['rival'] };
export const failsOf = (d: EventDef): string[] => [...new Set([...COMMON_FAILS, ...d.steps.flatMap((q) => (q.do === 'drive' && !q.rival ? [] : q.do === 'carry' && !q.care ? [] : STEP_FAILS[q.do] ?? []))])];

export const within = (minutes: number, [from, to]: readonly [number, number]): boolean => (from <= to ? minutes >= from && minutes < to : minutes >= from || minutes < to);
export const inSeason = (w: When, env: Pick<EnvironmentPort, 'clockMinutes' | 'weather'>): boolean => w.weather.includes(env.weather) && w.hours.some((h) => within(env.clockMinutes, h));

const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown): boolean => Array.isArray(v), some = (v: unknown): boolean => Array.isArray(v) && v.length > 0;
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const num = (v: unknown, min = 0): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min;
const isLine = (v: unknown): v is Line => Array.isArray(v) && v.length === 2 && (v[0] === null || text(v[0])) && text(v[1]);
/** What each kind of step points at: names of spots, and names of cast members. */
export function pointsAt(q: StepDef): { spots: readonly string[]; cast: readonly string[]; numbers: readonly number[]; texts: readonly string[] } {
  switch (q.do) {
    case 'talk': return { spots: [], cast: [q.with], numbers: [q.times ?? 1, q.cost ?? 1], texts: [q.ask] };
    case 'gather': return { spots: q.items, cast: [], numbers: [q.items.length], texts: [q.ask] };
    case 'place': return { spots: q.spots, cast: [], numbers: [q.spots.length], texts: [q.ask] };
    case 'carry': return { spots: q.to, cast: [], numbers: [q.to.length, ...(q.care ? [q.care.run, q.care.bump] : [])], texts: [q.ask] };
    case 'haul': return { spots: [q.from, q.to], cast: [], numbers: [q.count, q.pace], texts: [q.ask, q.take] };
    case 'escort': return { spots: [q.to], cast: q.who, numbers: [q.who.length, q.pace, q.loseM, ...(q.close ? [q.close.withinM, q.close.loseS] : []), ...(q.push ? [q.push.most] : [])], texts: [] };
    case 'chase': return { spots: q.path, cast: [q.who], numbers: [q.path.length, q.pace, q.startM, q.loseM], texts: [] };
    case 'settle': return { spots: [], cast: q.who, numbers: [q.who.length, q.talks], texts: [q.ask] };
    case 'rhythm': return { spots: [q.at], cast: [], numbers: [q.radius, q.beats, q.need, q.everyS, q.windowS], texts: [q.ask] };
    case 'signal': return { spots: [q.at, ...q.exits], cast: [...q.groups.flat(), ...q.cars], numbers: [q.groups.length, q.everyS, q.windowS, q.misses], texts: [q.ask] };
    case 'flyers': return { spots: [], cast: q.who, numbers: [q.need, q.rivalEveryS], texts: [q.ask] };
    case 'find': return { spots: [], cast: [...q.who, q.car], numbers: [q.who.length - 1], texts: [q.ask] };
    case 'tame': return { spots: [], cast: [q.who], numbers: [q.nearM, q.seconds], texts: [q.ask] };
    case 'follow': return { spots: q.path, cast: [q.who], numbers: [q.path.length, q.pace, q.shyM, q.loseM], texts: [] };
    case 'shot': return { spots: [], cast: q.at, numbers: [q.at.length, q.shots, q.misses, q.nearM, q.farM], texts: [q.ask] };
    case 'drive': return { spots: [q.at, q.face, ...q.to], cast: [...(q.passengers ?? []), ...(q.rival ? [q.rival.who] : [])], numbers: [q.to.length, q.radius, ...(q.rival ? [q.rival.pace] : [])], texts: [] };
    case 'clear': return { spots: q.aside, cast: q.who, numbers: [q.who.length], texts: [q.ask] };
    case 'move': return { spots: q.path, cast: [q.who], numbers: [q.path.length, q.pace], texts: [] };
    default: throw new Error(`unknown step '${String((q as { do?: unknown }).do)}'`);
  }
}
function checkEvent(d: EventDef): string[] {
  const bad: string[] = [], say = (m: string): void => { bad.push(`${d.id ?? '?'}: ${m}`); };
  if (!text(d.id) || !text(d.title) || !text(d.notice)) say('needs id, title and notice');
  if (!Object.hasOwn(ZONES, d.zone)) say(`unknown zone '${String(d.zone)}'`);
  if (!obj(d.spots) || !list(d.cast) || !list(d.props) || !some(d.steps) || !some(d.barks)) { say('needs spots, cast, props, barks and at least one step'); return bad; }
  const spot = (n: unknown, what: string): void => { if (typeof n !== 'string' || !Object.hasOwn(d.spots, n)) say(`${what} points at the unknown spot '${String(n)}'`); };
  for (const [n, q] of Object.entries(d.spots)) if (!num(q.x, -1e5) || !num(q.z, -1e5) || !['walk', 'lane'].includes(q.on)) say(`spot '${n}' needs x, z and on`);
  spot(d.at, 'at');
  if (!some(d.when?.hours) || !d.when.hours.every((h) => h.length === 2 && h.every((m) => num(m) && m <= 1440) && h[0] !== h[1])) say('when.hours needs spans of minutes');
  if (!some(d.when?.weather) || !d.when.weather.every((w) => ['clear', 'cloudy', 'rain'].includes(w))) say('when.weather needs known kinds of weather');
  if (!num(d.cooldownS, 60) || !num(d.leashM, TRIGGER_M)) say('cooldownS has to be 60 or more, leashM not below the trigger distance');
  if (!num(d.reward?.money, 100) || !num(d.reward.credits) || !Number.isInteger(d.reward.credits) || !num(d.reward.fame, 1)) say('reward needs money, credits and fame');
  const ids = new Set<string>(), kindOf = new Map<string, EntityKind | Critters>();
  for (const c of d.cast) {
    if (!text(c.id) || ids.has(c.id) || !text(c.name)) say(`cast '${c.id}' needs its own id and a name`); ids.add(c.id);
    if (isCritter(c.as)) kindOf.set(c.id, c.as); else if (!Object.hasOwn(ARCHETYPES, c.as)) say(`cast '${c.id}' has the unknown archetype '${c.as}'`); else kindOf.set(c.id, ARCHETYPES[c.as].kind);
    if (c.as === 'cat' && !c.coat) say(`cat '${c.id}' needs a coat`);
    spot(c.at, `cast '${c.id}'`); if (c.pace !== undefined) spot(c.pace, `cast '${c.id}'`);
  }
  for (const c of d.cast) if (c.face !== undefined && !ids.has(c.face)) spot(c.face, `cast '${c.id}'`);
  for (const p of d.props) {
    if (!PROPS.includes(p.kind)) say(`unknown prop '${String(p.kind)}'`);
    if ((p.at === undefined) === (p.on === undefined)) say(`prop '${p.kind}' needs either at or on`); else if (p.at !== undefined) spot(p.at, `prop '${p.kind}'`); else if (!ids.has(p.on!)) say(`prop '${p.kind}' is held by the unknown '${p.on}'`);
    if (p.face !== undefined && !ids.has(p.face)) spot(p.face, `prop '${p.kind}'`);
  }
  for (const b of d.barks) if (!isLine(b) || !ids.has(b[0] as string)) say('barks need somebody of the cast and a text');
  for (const [i, q] of d.steps.entries()) {
    const at = `step ${i + 1}`; let p; try { p = pointsAt(q); } catch (e) { say(`${at}: ${e instanceof Error ? e.message : String(e)}`); continue; }
    if (!text(q.goal)) say(`${at} needs a goal`); if (q.limitS !== undefined && !num(q.limitS, 5)) say(`${at}: limitS has to be 5 or more`);
    for (const n of p.spots) spot(n, at); for (const n of p.cast) if (!ids.has(n)) say(`${at} points at the unknown '${n}'`);
    if (!p.numbers.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)) say(`${at}: every number has to be above 0`); if (!p.texts.every(text)) say(`${at}: a prompt is missing`);
    const lines = [...(q.say ?? []), ...(q.done ?? []), ...(q.do === 'talk' || q.do === 'settle' ? q.lines : []), ...(q.do === 'find' ? [...q.wrong, q.right] : []), ...(q.do === 'drive' ? q.stops ?? [] : [])]; if (!lines.every(isLine)) say(`${at}: a line needs a speaker or null, and a text`);
    if ((q.do === 'talk' || q.do === 'settle') && q.lines.length === 0) say(`${at} needs lines`); if (q.do === 'find' && q.wrong.length === 0) say(`${at} needs answers of those who are wrong`);
    if (q.do === 'clear' && q.aside.length !== q.who.length) say(`${at}: everybody needs a place to step aside`);
    if (q.do === 'signal' && q.exits.length !== q.groups.flat().length) say(`${at}: everybody needs a place on the other side`);
    if (q.do === 'rhythm' && (q.need > q.beats || q.windowS * 2 >= q.everyS)) say(`${at}: more beats needed than there are, or windows that touch`);
    if (q.do === 'flyers' && q.need > q.who.length) say(`${at}: more flyers than people`); if (q.do === 'shot' && q.nearM >= q.farM) say(`${at}: nearM has to be below farM`);
    if ((q.do === 'tame' || q.do === 'follow') && kindOf.get(q.who) !== 'cat') say(`${at}: '${q.who}' is no animal`);
    if (q.do === 'find' && kindOf.get(q.car) !== EntityKind.Vehicle) say(`${at}: '${q.car}' is no car`);
    const people = q.do === 'find' || q.do === 'settle' || q.do === 'flyers' || (q.do === 'escort' && !q.push) ? q.who : q.do === 'chase' ? [q.who] : [];
    if (q.do === 'escort' && q.push && kindOf.get(q.who[0]) !== 'wheelchair') say(`${at}: only a wheelchair can be pushed`);
    if (people.some((n) => kindOf.get(n) !== EntityKind.Ped)) say(`${at} is for people only`);
    if (q.do === 'drive' && (!Object.hasOwn(ARCHETYPES, q.vehicle) || ARCHETYPES[q.vehicle].kind !== EntityKind.Vehicle)) say(`${at}: '${q.vehicle}' is no vehicle`);
  }
  if (!some(d.success) || !d.success.every(isLine)) say('needs lines for a success');
  if (!obj(d.fail)) say('needs lines for failures'); else for (const r of failsOf(d)) if (!isLine(d.fail[r])) say(`no line for the failure '${r}'`);
  return bad;
}
export function checkCatalog(raw: unknown): Catalog {
  if (!obj(raw) || raw.version !== 1 || !Array.isArray(raw.events)) throw new Error('world_events: version 1 with a list of events is expected');
  const list = raw.events as EventDef[], bad = list.flatMap(checkEvent), ids = new Set(list.map((d) => d.id)), numbers = new Set(list.map((d) => d.no));
  if (list.length !== EVENT_COUNT || ids.size !== list.length || numbers.size !== list.length || !list.every((d) => Number.isInteger(d.no) && d.no >= 1 && d.no <= EVENT_COUNT)) bad.push(`${EVENT_COUNT} events with their own ids and numbers are expected, found ${list.length}`);
  if (bad.length) throw new Error(`world_events has ${bad.length} problem(s):\n  ${bad.join('\n  ')}`);
  return raw as unknown as Catalog;
}
export async function fetchCatalog(base: string): Promise<unknown> {
  const url = new URL('content/events/world_events.json', base), r = await fetch(url); if (!r.ok) throw new Error(`${url.pathname}: HTTP ${r.status}`); return r.json();
}

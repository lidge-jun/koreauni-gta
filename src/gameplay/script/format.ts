import { ARCHETYPES } from '../../contracts/archetypes.ts';
import { ACTIONS } from '../../contracts/input.ts';
import { LANDMARKS } from '../../world/landmarks.ts';
import type { LandmarkKey } from '../../world/landmarks.ts';
import type { ActivityDef, Line, Spot } from '../content.ts';
import { isSpot } from '../content.ts';

/**
 * Missions written as data. public/content/README.md explains the format for writers; this file is what the game accepts.
 * Adding a word is fine at any time. Changing or removing one needs a new FORMAT number.
 */
export const FORMAT = 1;

/** Field types. A question mark makes the field optional. */
type Type = 'points' | 'num' | 'bool' | 'text' | 'texts' | 'lines' | 'place' | 'places' | 'who' | 'whos' | 'cond' | 'conds' | 'acts' | 'key' | 'keys' | 'time' | 'times' | 'nums' | 'range' | 'pairs' | 'subjects' | 'odds' | 'changes' | 'step' | 'reason' | 'gauge' | 'weather' | 'style' | 'event' | 'yes' | 'item' | 'inside' | 'flagCond' | 'flagAct';
export type Field = Type | `${Type}?`;
export type Shape = Field | Readonly<Record<string, Field>>;

/** One word per condition object, for example { "near": { "to": "@door", "r": 5 } }. */
export const CONDITIONS = {
  all: 'conds', any: 'conds', not: 'cond',
  near: { who: 'who?', to: 'place', r: 'num' }, far: { who: 'who?', to: 'place', r: 'num' },
  gauge: { id: 'gauge', atLeast: 'num?', atMost: 'num?' }, var: { name: 'text', atLeast: 'num?', atMost: 'num?', is: 'num?' },
  flag: 'flagCond', done: 'text', credits: 'num', money: 'num', after: 'num', clock: 'times', weather: 'weather', night: 'bool',
  seat: 'text', riding: 'text', speed: { atLeast: 'num?', atMost: 'num?' }, still: 'num', held: 'key', pressed: 'key', airborne: 'num',
  warning: { atLeast: 'num?', atMost: 'num?' }, holding: 'item', inside: 'inside', surface: 'text', event: 'event', photo: 'text', streak: 'num', left: 'num',
} as const satisfies Record<string, Shape>;
/** Conditions without a value before a mission has started. */
const INSIDE = ['near', 'far', 'gauge', 'var', 'after', 'left', 'still', 'airborne', 'holding', 'event', 'photo', 'streak'];
export const ACTIONS_DO = {
  say: 'lines', toast: { title: 'text', body: 'text', tone: 'text?' }, set: 'pairs', add: 'pairs', gauge: 'pairs', flag: 'flagAct',
  spawn: 'whos', remove: 'whos', walk: { who: 'who', to: 'place', speed: 'num?', then: 'acts?' }, follow: { who: 'whos', gap: 'num?', speed: 'num?' }, stop: 'whos', face: { who: 'who', to: 'place' }, tag: { who: 'who', add: 'text?', remove: 'text?' }, down: { who: 'who', seconds: 'num' },
  give: { item: 'text', label: 'text' }, drop: 'yes', crime: { kind: 'text', points: 'num' }, weather: { to: 'weather', seconds: 'num?' }, clock: 'time', money: 'num',
  shot: { path: 'points', look: 'place', height: 'num?', seconds: 'num' },
  startle: { at: 'place?', r: 'num' }, boost: { seconds: 'num', speed: 'num' }, stumble: 'num', hurt: 'num', seat: 'who', place: { to: 'place', yaw: 'num?' }, freeze: 'bool', time: 'num',
  random: 'odds', if: { when: 'cond', then: 'acts', else: 'acts?' }, goto: 'step', fail: 'reason', finish: 'yes',
} as const satisfies Record<string, Shape>;
export const RULES = {
  timer: { seconds: 'num', label: 'text?', warn: 'num?', end: 'acts?' },
  gauge: { id: 'text', label: 'text', start: 'num?', max: 'num?', perSecond: 'num?', good: 'text?', show: 'bool?', changes: 'changes?', empty: 'acts?', full: 'acts?' },
  chaser: { who: 'whos', speed: 'num', delay: 'num?', catch: 'num?', hold: 'num?', sight: 'num?', lose: 'num?', caught: 'acts?', lost: 'acts?' },
  rival: { who: 'who', to: 'place', speed: 'num', delay: 'num?', arrive: 'acts' },
  carry: { item: 'text', label: 'text', top: 'num?', dropOn: 'texts?', dropped: 'acts?' },
  balance: { id: 'gauge', sway: 'num', steer: 'num?', from: 'num?', spill: 'num' },
  stealth: { id: 'gauge', watchers: 'whos', range: 'num', angle: 'num', fill: 'num', cool: 'num?', noise: 'num?' },
  rhythm: { bpm: 'num', keys: 'keys', gauge: 'gauge?', hit: 'num?', miss: 'num?', window: 'num?' },
  mash: { keys: 'keys', gauge: 'gauge', add: 'num', slowest: 'num?' },
  photo: { subjects: 'subjects', shot: 'acts?', bad: 'acts?' },
  collect: { items: 'places', label: 'text', r: 'num?', count: 'text', take: 'acts?', icon: 'text?' },
  crowd: { style: 'style', from: 'place', to: 'place', count: 'num', tags: 'texts?' },
  followers: { who: 'whos', gap: 'num?', speed: 'num?', stray: 'num?', count: 'text', lost: 'acts?' },
  escort: { who: 'who', to: 'place', r: 'num?', gap: 'num?', speed: 'num?', stray: 'num?', warn: 'text?', arrive: 'acts?', lost: 'acts?', lose: 'num?' },
  wind: { x: 'num', z: 'num', gust: 'num?' },
  ride: { profile: 'text', who: 'who?' },
  limit: { speed: 'num' },
  random: { every: 'range', pick: 'odds', most: 'num?' },
  near: { who: 'who', r: 'num', seconds: 'num', done: 'acts' },
} as const satisfies Record<string, Readonly<Record<string, Field>>>;
export const EVENTS = ['bump', 'miss', 'crash', 'land', 'shout', 'horn', 'shove', 'hurt', 'enter', 'exit'] as const;
export type EventName = (typeof EVENTS)[number];
const STYLES = ['crossing', 'oncoming', 'row', 'flyers', 'standing'];
const PROFILES = ['tiger', 'skate', 'chair'];
const WEATHERS = ['clear', 'cloudy', 'rain'];

export type Place = Spot | string;
export type Condition = { readonly [K in keyof typeof CONDITIONS]?: unknown };
export type Action = { readonly [K in keyof typeof ACTIONS_DO]?: unknown };
export type Rule = { readonly type: keyof typeof RULES } & Readonly<Record<string, unknown>>;
export interface Odds { weight?: number; when?: Condition; do: readonly Action[] }
export interface Change { on?: EventName; while?: Condition; add: number }
export interface Subject { of: Place; label: string; min?: number; max: number }
export interface CastMember { type: string; name?: string; at: Place; yaw?: number; later?: boolean; solid?: boolean; tags?: readonly string[]; speed?: number; patrol?: readonly Place[]; drive?: boolean; brave?: boolean }
export interface Talk { who?: string; at?: Place; r?: number; text: string; when?: Condition; do: readonly Action[]; again?: boolean }
export interface Answer { text: string; do: readonly Action[] }
export interface Ask { who?: string; text: string; answers: readonly Answer[]; seconds?: number; silence?: readonly Action[] }
export interface Trigger { when: Condition; do: readonly Action[]; again?: number }
export interface BonusGoal {
  id: string; label: string; when: Condition; on?: 'live' | 'leave';
  money?: number; gold?: number; line?: Line; do?: readonly Action[];
}
export interface RewardBranch { when: Condition; money?: number; flags?: readonly string[]; note?: string }
export interface Step {
  id: string; objective?: string; hint?: string; to?: Place; label?: string; checkpoint?: boolean;
  enter?: readonly Action[]; rules?: readonly Rule[]; talk?: readonly Talk[]; ask?: Ask; on?: readonly Trigger[];
  /** Optional bonus challenges within this step. */ bonus?: readonly BonusGoal[];
  /** When this holds the step is over. Without it, only an action can leave the step. */ goal?: Condition; leave?: readonly Action[]; next?: string;
  /** Runs one of the built-in activities as this step. */ play?: { activity: string; override?: Record<string, unknown>; lost?: string };
}
export interface Mission {
  format: number; id: string; title: string; chapter?: string; at?: Place; yaw?: number; radius?: number; prompt?: string; auto?: boolean; delay?: number; when?: Condition; repeat?: boolean;
  intro: readonly Line[]; success: readonly string[]; gold: readonly string[]; fail: Readonly<Record<string, string>>;
  reward: { money: number; credits: number; flags?: readonly string[]; note?: string; branches?: readonly RewardBranch[] };
  medal: { by: string; better: 'low' | 'high'; gold: number; unit: '초' | '점' | '%' | '명' | '℃' | '골' };
  places?: Readonly<Record<string, Spot>>; cast?: Readonly<Record<string, CastMember>>; vars?: Readonly<Record<string, number>>;
  rules?: readonly Rule[]; on?: readonly Trigger[]; steps: readonly Step[];
}

const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
export const minutes = (v: string): number => Number(v.slice(0, 2)) * 60 + Number(v.slice(3));
/** Letters shown to the player for the keys a mission may use. */
export const KEY_ACTIONS = { W: 'moveForward', A: 'moveLeft', S: 'moveBack', D: 'moveRight', Space: 'jump', F: 'shove', C: 'crouch', E: 'interact', Q: 'megaphone', Shift: 'sprint' } as const;
export type KeyName = keyof typeof KEY_ACTIONS;

export interface Known { /** Ids of all missions and activities. */ missions: ReadonlySet<string>; activities: ReadonlySet<string>; /** Names after '#'. */ landmarks: ReadonlySet<string> }
/** Every problem in a mission, each with the path to the word that is wrong. */
export function checkMission(raw: unknown, known: Known): string[] {
  const bad: string[] = [];
  if (!obj(raw)) return ['the file must contain one object'];
  const m = raw as unknown as Mission, name = text(m.id) ? m.id : '?', say = (path: string, what: string): void => { bad.push(`${name}: ${path} ${what}`); };
  const cast = obj(m.cast) ? m.cast : {}, places = obj(m.places) ? m.places : {}, steps = Array.isArray(m.steps) ? m.steps : [], ids = new Set(steps.map((s) => s?.id)), vars = new Set(Object.keys(obj(m.vars) ? m.vars : {}));
  const every = [...(Array.isArray(m.rules) ? m.rules : []), ...steps.flatMap((s) => (Array.isArray(s?.rules) ? s.rules : []))].filter(obj) as Rule[];
  const gauges = new Set(every.filter((r) => r.type === 'gauge').map((r) => r.id)), items = new Set([...every.filter((r) => r.type === 'carry').map((r) => r.item), ...[...JSON.stringify(raw).matchAll(/"give":\{"item":"([^"]+)"/g)].map((x) => x[1])]);
  const only = (o: Record<string, unknown>, keys: readonly string[], path: string): void => { for (const k of Object.keys(o)) if (!keys.includes(k)) say(`${path}.${k}`, `is not a word of the format (known: ${keys.join(', ')})`); };
  const isPlace = (v: unknown): boolean => isSpot(v) || (typeof v === 'string' && (v === 'player' || (v.startsWith('@') ? Object.hasOwn(places, v.slice(1)) : v.startsWith('#') ? known.landmarks.has(v.slice(1)) : Object.hasOwn(cast, v))));
  const list = (v: unknown, path: string, f: (x: unknown, p: string) => void, least = 1): void => { if (!Array.isArray(v) || v.length < least) say(path, 'must be a list'); else v.forEach((x, i) => { f(x, `${path}[${i}]`); }); };
  const one = (table: Readonly<Record<string, Shape>>, what: string) => (v: unknown, path: string): void => {
    if (!obj(v) || Object.keys(v).length !== 1) { say(path, `must be an object with exactly one ${what}`); return; }
    const [k] = Object.keys(v), shape = table[k];
    if (!shape) { say(`${path}.${k}`, `is not a known ${what} (known: ${Object.keys(table).join(', ')})`); return; }
    if (typeof shape === 'string') field(shape, v[k], `${path}.${k}`); else fields(shape, v[k], `${path}.${k}`);
  };
  const cond = one(CONDITIONS, 'condition'), act = one(ACTIONS_DO, 'action'), acts = (v: unknown, p: string): void => { list(v, p, act, 0); };
  const fields = (shape: Readonly<Record<string, Field>>, v: unknown, path: string, extra: readonly string[] = []): void => {
    if (!obj(v)) { say(path, 'must be an object'); return; }
    only(v, [...Object.keys(shape), ...extra], path);
    for (const [k, t] of Object.entries(shape)) { if (v[k] === undefined) { if (!t.endsWith('?')) say(`${path}.${k}`, 'is missing'); } else field(t, v[k], `${path}.${k}`); }
  };
  const odds = (v: unknown, p: string): void => { list(v, p, (x, q) => { fields({ weight: 'num?', when: 'cond?', do: 'acts' }, x, q); }); };
  const field = (t: Field, v: unknown, p: string): void => {
    const need = (ok: boolean, what: string): void => { if (!ok) say(p, what); };
    switch (t.replace('?', '') as Type) {
      case 'num': need(num(v), 'must be a number'); break;
      case 'points': need(Array.isArray(v) && v.length >= 2 && v.length <= 8 && v.every((q) => Array.isArray(q) && q.length === 3 && q.every(num)), 'must be 2 to 8 points [x, metres above the ground, z]'); break;
      case 'bool': need(typeof v === 'boolean', 'must be true or false'); break;
      case 'yes': need(v === true, 'must be true'); break;
      case 'text': need(text(v), 'must be text'); break;
      case 'texts': list(v, p, (x, q) => { if (!text(x)) say(q, 'must be text'); }); break;
      case 'lines': list(v, p, (x, q) => { if (!(Array.isArray(x) && x.length === 2 && (x[0] === null || text(x[0])) && text(x[1]))) say(q, 'must be [speaker or null, text]'); else if ((x[1] as string).length > 70) say(q, `has ${(x[1] as string).length} characters; subtitles hold 70`); }); break;
      case 'place': need(isPlace(v), 'must be [x, z], "player", a cast id, "@place" or "#landmark"'); break;
      case 'places': list(v, p, (x, q) => { if (!isPlace(x)) say(q, 'is not a place'); }); break;
      case 'who': need(v === 'player' || (typeof v === 'string' && Object.hasOwn(cast, v)), 'must be a cast id'); break;
      case 'whos': list(v, p, (x, q) => { if (typeof x !== 'string' || !Object.hasOwn(cast, x)) say(q, 'must be a cast id'); }); break;
      case 'cond': cond(v, p); break;
      case 'conds': list(v, p, cond); break;
      case 'acts': acts(v, p); break;
      case 'odds': odds(v, p); break;
      case 'key': need((ACTIONS as readonly unknown[]).includes(v), `must be one of ${ACTIONS.join(', ')}`); break;
      case 'keys': list(v, p, (x, q) => { if (typeof x !== 'string' || !Object.hasOwn(KEY_ACTIONS, x)) say(q, `must be one of ${Object.keys(KEY_ACTIONS).join(', ')}`); }, 2); break;
      case 'time': need(isTime(v), 'must be "HH:MM"'); break;
      case 'times': need(Array.isArray(v) && v.length === 2 && v.every(isTime), 'must be ["HH:MM", "HH:MM"]'); break;
      case 'nums': list(v, p, (x, q) => { if (!num(x)) say(q, 'must be a number'); }); break;
      case 'range': need(Array.isArray(v) && v.length === 2 && v.every(num) && (v[0] as number) > 0 && (v[0] as number) <= (v[1] as number), 'must be [least, most] seconds'); break;
      case 'pairs': if (!obj(v)) say(p, 'must be an object of numbers'); else for (const [k, x] of Object.entries(v)) { if (!num(x)) say(`${p}.${k}`, 'must be a number'); if (p.endsWith('.gauge') ? !gauges.has(k) : !vars.has(k)) say(`${p}.${k}`, p.endsWith('.gauge') ? 'is not a gauge of this mission' : 'must be listed in vars'); } break;
      case 'subjects': if (!obj(v) || !Object.keys(v).length) say(p, 'must name at least one subject'); else for (const [k, x] of Object.entries(v)) fields({ of: 'place', label: 'text', min: 'num?', max: 'num' }, x, `${p}.${k}`); break;
      case 'changes': list(v, p, (x, q) => { fields({ on: 'event?', while: 'cond?', add: 'num' }, x, q); if (obj(x) && (x.on === undefined) === (x.while === undefined)) say(q, 'needs either on or while'); }); break;
      case 'step': need(v === 'end' || ids.has(v as string), 'is not a step of this mission'); break;
      case 'reason': need(typeof v === 'string' && obj(m.fail) && text(m.fail[v]), 'needs a line under fail'); break;
      case 'gauge': need(gauges.has(v), 'is not a gauge of this mission'); break;
      case 'item': need(items.has(v), 'is not something this mission hands out'); break;
      case 'weather': need(WEATHERS.includes(v as string), `must be one of ${WEATHERS.join(', ')}`); break;
      case 'style': need(STYLES.includes(v as string), `must be one of ${STYLES.join(', ')}`); break;
      case 'event': need((EVENTS as readonly unknown[]).includes(v), `must be one of ${EVENTS.join(', ')}`); break;
      case 'inside':
        if (text(v)) break;
        if (!obj(v)) { say(p, 'must be a place id or { place?, at?, r?, tag?, who? }'); break; }
        fields({ place: 'text?', at: 'place?', r: 'num?', tag: 'text?', who: 'who?' }, v, p);
        if (v.place === undefined && v.at === undefined && v.tag === undefined) say(p, 'needs at least one of place, at or tag');
        break;
      case 'flagCond':
        if (text(v)) break;
        if (!obj(v)) { say(p, 'must be text or { name, is? }'); break; }
        fields({ name: 'text', is: 'bool?' }, v, p);
        break;
      case 'flagAct':
        if (text(v)) break;
        if (!obj(v)) { say(p, 'must be text or { name, value? }'); break; }
        fields({ name: 'text', value: 'bool?' }, v, p);
        break;
    }
  };
  const rules = (v: unknown, p: string): void => { list(v, p, (x, q) => {
    if (!obj(x) || typeof x.type !== 'string' || !Object.hasOwn(RULES, x.type)) { say(q, `needs a type (known: ${Object.keys(RULES).join(', ')})`); return; }
    fields(RULES[x.type as keyof typeof RULES], x, q, ['type']);
    if (x.type === 'ride' && !PROFILES.includes(x.profile as string)) say(`${q}.profile`, `must be one of ${PROFILES.join(', ')}`);
    if (x.type === 'ride' && x.profile !== 'skate' && x.who === undefined) say(`${q}.who`, 'is needed: a tiger or a chair from the cast');
    if ((x.type === 'collect' || x.type === 'followers') && !vars.has(x.count as string)) say(`${q}.count`, 'must be listed in vars');
  }, 0); };
  const triggers = (v: unknown, p: string): void => { list(v, p, (x, q) => { fields({ when: 'cond', do: 'acts', again: 'num?' }, x, q); }, 0); };

  only(raw, ['format', 'id', 'title', 'chapter', 'at', 'yaw', 'radius', 'prompt', 'auto', 'delay', 'when', 'repeat', 'intro', 'success', 'gold', 'fail', 'reward', 'medal', 'places', 'cast', 'vars', 'rules', 'on', 'steps'], 'mission');
  if (m.format !== FORMAT) say('format', `must be ${FORMAT}`);
  if (!text(m.id) || !/^(story|side)\.[a-z0-9-]+$/.test(m.id)) say('id', 'must look like story.first-day or side.lost-umbrella');
  if (!text(m.title)) say('title', 'is missing');
  if (!m.auto && (!isPlace(m.at) || !text(m.prompt))) say('at', 'and prompt are needed unless the mission is auto');
  if (m.at !== undefined && !isPlace(m.at)) say('at', 'is not a place');
  if (m.when !== undefined) { cond(m.when, 'when'); for (const w of INSIDE) if (JSON.stringify(m.when).includes(`"${w}":`)) say(`when.${w}`, 'only has a value while a mission runs'); }
  field('lines', m.intro, 'intro'); field('texts', m.success, 'success'); field('texts', m.gold, 'gold');
  if (!obj(m.fail)) say('fail', 'must be an object of lines'); else for (const k of ['downed', 'caught', ...(every.some((r) => r.type === 'timer' && r.end === undefined) ? ['time'] : [])]) if (!text(m.fail[k])) say(`fail.${k}`, 'needs a line');
  if (!obj(m.reward) || !num(m.reward.money) || !num(m.reward.credits)) say('reward', 'needs money and credits'); else {
    only(m.reward, ['money', 'credits', 'flags', 'note', 'branches'], 'reward');
    if (m.reward.branches !== undefined) list(m.reward.branches, 'reward.branches', (x, q) => { fields({ when: 'cond', money: 'num?', flags: 'texts?', note: 'text?' }, x, q); }, 0);
  }
  if (!obj(m.medal) || !num(m.medal.gold) || !['low', 'high'].includes(m.medal.better) || !(m.medal.by === 'time' || (m.medal.by?.startsWith('gauge:') && gauges.has(m.medal.by.slice(6))) || (m.medal.by?.startsWith('var:') && vars.has(m.medal.by.slice(4))))) say('medal', 'needs by (time, gauge:<id> or var:<name>), better (low or high), gold and unit');
  for (const [k, v] of Object.entries(places)) if (!isSpot(v)) say(`places.${k}`, 'must be [x, z]');
  for (const [k, v] of Object.entries(cast)) {
    const c = v as CastMember, p = `cast.${k}`;
    if (k === 'player') say(p, 'is reserved'); if (!obj(v)) { say(p, 'must be an object'); continue; }
    fields({ type: 'text', name: 'text?', at: 'place', yaw: 'num?', later: 'bool?', solid: 'bool?', tags: 'texts?', speed: 'num?', patrol: 'places?', drive: 'bool?', brave: 'bool?' }, v, p);
    if (!Object.hasOwn(ARCHETYPES, c.type) || c.type === 'player') say(`${p}.type`, `must be one of ${Object.keys(ARCHETYPES).filter((a) => a !== 'player').join(', ')}`);
  }
  if (m.rules !== undefined) rules(m.rules, 'rules'); if (m.on !== undefined) triggers(m.on, 'on');
  if (!steps.length) say('steps', 'needs at least one step'); if (ids.size !== steps.length) say('steps', 'has a repeated or missing id');
  const bonusIds = new Set<string>();
  steps.forEach((s, i) => {
    const p = `steps[${i}]${text(s?.id) ? ` (${s.id})` : ''}`; if (!obj(s)) { say(p, 'must be an object'); return; }
    fields({ id: 'text', objective: 'text?', hint: 'text?', to: 'place?', label: 'text?', checkpoint: 'bool?', enter: 'acts?', goal: 'cond?', leave: 'acts?', next: 'step?' }, s, p, ['rules', 'talk', 'ask', 'on', 'play', 'bonus']);
    if (s.id === 'end') say(p, 'end is reserved');
    if (s.rules !== undefined) rules(s.rules, `${p}.rules`); if (s.on !== undefined) triggers(s.on, `${p}.on`);
    if (s.bonus !== undefined) list(s.bonus, `${p}.bonus`, (x, q) => {
      fields({ id: 'text', label: 'text', when: 'cond', on: 'text?', money: 'num?', gold: 'num?', do: 'acts?' }, x, q, ['line']);
      if (obj(x)) {
        if (text(x.id)) { if (bonusIds.has(x.id)) say(`${q}.id`, `repeats bonus id '${x.id}'`); else bonusIds.add(x.id); }
        if (x.on !== undefined && x.on !== 'live' && x.on !== 'leave') say(`${q}.on`, 'must be live or leave');
        if (x.line !== undefined) {
          if (!(Array.isArray(x.line) && x.line.length === 2 && (x.line[0] === null || text(x.line[0])) && text(x.line[1]))) say(`${q}.line`, 'must be [speaker or null, text]');
          else if ((x.line[1] as string).length > 70) say(`${q}.line`, `has ${(x.line[1] as string).length} characters; subtitles hold 70`);
        }
      }
    }, 0);
    if (s.talk !== undefined) list(s.talk, `${p}.talk`, (x, q) => { fields({ who: 'who?', at: 'place?', r: 'num?', text: 'text', when: 'cond?', do: 'acts', again: 'bool?' }, x, q); if (obj(x) && !x.who && !x.at) say(q, 'needs who or at'); });
    if (s.ask !== undefined) { fields({ who: 'who?', text: 'text', seconds: 'num?', silence: 'acts?' }, s.ask, `${p}.ask`, ['answers']); const answers: unknown = obj(s.ask) ? (s.ask as Record<string, unknown>).answers : undefined; list(answers, `${p}.ask.answers`, (x, q) => { fields({ text: 'text', do: 'acts' }, x, q); }, 2); if (Array.isArray(answers) && answers.length > 3) say(`${p}.ask.answers`, 'holds at most three'); }
    if (s.play !== undefined) { const play: unknown = s.play; if (!obj(play) || typeof play.activity !== 'string' || !known.activities.has(play.activity)) say(`${p}.play.activity`, `must be one of ${[...known.activities].join(', ')}`); else { only(play, ['activity', 'override', 'lost'], `${p}.play`); if (play.lost !== undefined) field('step', play.lost, `${p}.play.lost`); } }
    if (!s.goal && !s.play && !(Array.isArray(s.rules) && s.rules.some((r) => obj(r) && r.type === 'escort')) && !JSON.stringify([s.talk, s.ask, s.on, s.rules, s.enter]).match(/"(goto|finish|fail)"/) && !JSON.stringify([m.on, m.rules]).match(/"(goto|finish)"/)) say(p, 'can never end: add goal, play, or an action with goto, finish or fail');
  });
  for (const k of JSON.stringify(raw).matchAll(/"done":"([^"]+)"/g)) if (!known.missions.has(k[1])) say('done', `names the unknown mission '${k[1]}'`);
  return bad;
}

/** Written missions look like any other activity to the rest of the game. */
export function toActivity(m: Mission): ActivityDef {
  const at = typeof m.at === 'string' ? (m.at.startsWith('@') ? m.places![m.at.slice(1)] : [LANDMARKS[m.at.slice(1) as LandmarkKey].x, LANDMARKS[m.at.slice(1) as LandmarkKey].z] as const) : m.at ?? [0, 0];
  return {
    id: m.id, kind: 'script', title: m.title, offer: m.prompt ?? m.title, at, yaw: m.yaw ?? 0, unlock: 0, limitS: 0, warnBelowS: 0, gold: m.medal.gold, better: m.medal.better, unit: m.medal.unit,
    money: m.reward.money, credits: m.reward.credits, lines: { start: m.intro, success: m.success, gold: m.gold, fail: m.fail }, params: { mission: m },
  };
}

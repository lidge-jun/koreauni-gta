import { ARCHETYPES } from '../../contracts/archetypes.ts';
import type { ArchetypeKey } from '../../contracts/archetypes.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { Line, Spot } from '../content.ts';

/** SaveV1.progress keys for KU signature activities (non-negative finite numbers). */
export const KU_FAME_KEY = 'fame';
export const KU_REASON = 'ku_act:';
export const kuCountKey = (id: string): string => `ku_act.${id}`;
export const kuBestKey = (id: string): string => `ku_act.${id}.best`;

export const KU_ACTIVITY_COUNT = 5;
export const KU_RHYTHM_KEYS = ['W', 'A', 'S', 'D', 'SPACE'] as const;
export type RhythmKey = (typeof KU_RHYTHM_KEYS)[number];

export interface AltSpot {
  readonly label: string;
  readonly at: Spot;
  readonly y?: number;
  readonly yaw?: number;
}

export interface KuReward {
  readonly money: number;
  readonly credits: number;
  readonly fame: number;
}

export interface KuLines {
  readonly start: readonly Line[];
  readonly success: readonly Line[];
  readonly fail: Readonly<Record<string, Line>>;
}

export interface CheerSection {
  readonly name: string;
  readonly bpm: number;
  readonly pattern: readonly RhythmKey[];
}

export interface CheerParams {
  readonly sections: readonly CheerSection[];
  readonly perfectS: number;
  readonly goodS: number;
  readonly needHits: number;
  readonly crowdCount: number;
  readonly cheers: readonly string[];
}

export interface BungeoppangOrder {
  readonly menu: string;
  readonly customer: string;
  readonly cookRate: number;
  readonly goldMin: number;
  readonly goldMax: number;
  readonly pay: number;
}

export interface BungeoppangParams {
  readonly limitS: number;
  readonly maxBurns: number;
  readonly orders: readonly BungeoppangOrder[];
}

export interface CramParams {
  readonly limitS: number;
  readonly drowsyRate: number;
  readonly drowsyRamp: number;
  readonly gainPerHit: number;
  readonly wakePerHit: number;
  readonly wrongPenalty: number;
  readonly baseCoffees: number;
  readonly coffeeWake: number;
  readonly coffeeBoostS: number;
  readonly coffeeMult: number;
}

export interface ShuttleStop {
  readonly name: string;
  readonly at: Spot;
  readonly targetS: number;
  readonly passengers: number;
}

export interface ShuttleParams {
  readonly limitS: number;
  readonly vehicle: ArchetypeKey;
  readonly spawnAt: Spot;
  readonly spawnYaw: number;
  readonly stopRadius: number;
  readonly precisionRadius: number;
  readonly dwellS: number;
  readonly maxStopSpeed: number;
  readonly onTimeBonus: number;
  readonly precisionBonus: number;
  readonly perPassengerBonus: number;
  readonly stops: readonly ShuttleStop[];
}

export interface ScooterDelivery {
  readonly name: string;
  readonly food: string;
  readonly at: Spot;
  readonly limitS: number;
  readonly tip: number;
}

export interface ScooterParams {
  readonly vehicle: ArchetypeKey;
  readonly spawnAt: Spot;
  readonly spawnYaw: number;
  readonly arriveRadius: number;
  readonly maxStopSpeed: number;
  readonly collisionScale: number;
  readonly minDamage: number;
  readonly maxDamage: number;
  readonly deliveries: readonly ScooterDelivery[];
}

interface KuActivityBase {
  readonly id: string;
  readonly title: string;
  readonly zone: string;
  readonly offer: string;
  readonly at: Spot;
  readonly y?: number;
  readonly altSpots?: readonly AltSpot[];
  readonly yaw: number;
  readonly radius: number;
  readonly reward: KuReward;
  readonly lines: KuLines;
}

export type KuActivityDef =
  | (KuActivityBase & { readonly kind: 'cheer'; readonly params: CheerParams })
  | (KuActivityBase & { readonly kind: 'bungeoppang'; readonly params: BungeoppangParams })
  | (KuActivityBase & { readonly kind: 'cram'; readonly params: CramParams })
  | (KuActivityBase & { readonly kind: 'shuttle'; readonly params: ShuttleParams })
  | (KuActivityBase & { readonly kind: 'scooter'; readonly params: ScooterParams });

export type KuActivityKind = KuActivityDef['kind'];

export interface KuActivityCatalog {
  readonly version: 1;
  readonly activities: readonly KuActivityDef[];
}

const FAIL_REASONS: Readonly<Record<KuActivityKind, readonly string[]>> = {
  cheer: ['offbeat', 'downed', 'quit'],
  bungeoppang: ['burned', 'time', 'downed', 'quit'],
  cram: ['asleep', 'time', 'downed', 'quit'],
  shuttle: ['time', 'rough', 'downed', 'quit'],
  scooter: ['ruined', 'time', 'downed', 'quit'],
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const isNum = (v: unknown, min = -Infinity): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min;
const isSpot = (v: unknown): v is Spot => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);
const isLine = (v: unknown): v is Line => Array.isArray(v) && v.length === 2 && (v[0] === null || isText(v[0])) && isText(v[1]);

function checkOne(d: KuActivityDef): string[] {
  const bad: string[] = [];
  const say = (m: string): void => { bad.push(`${d.id ?? '?'}: ${m}`); };
  if (!isText(d.id) || !isText(d.title) || !isText(d.zone) || !isText(d.offer)) say('needs id, title, zone, offer');
  if (!isSpot(d.at) || !isNum(d.yaw) || !isNum(d.radius, 0.5)) say('needs valid at, yaw, radius');
  if (d.y !== undefined && !isNum(d.y)) say('y must be finite');
  if (d.altSpots !== undefined) {
    if (!Array.isArray(d.altSpots)) say('altSpots must be an array');
    else for (const a of d.altSpots) if (!isObj(a) || !isText(a.label) || !isSpot(a.at)) say('invalid altSpot');
  }
  if (!isObj(d.reward) || !isNum(d.reward.money, 100) || !isNum(d.reward.credits, 0) || !Number.isInteger(d.reward.credits) || !isNum(d.reward.fame, 1)) {
    say('reward needs money >= 100, integer credits >= 0, fame >= 1');
  }
  if (!isObj(d.lines) || !Array.isArray(d.lines.start) || d.lines.start.length === 0 || !d.lines.start.every(isLine)) say('lines.start invalid');
  if (!isObj(d.lines) || !Array.isArray(d.lines.success) || d.lines.success.length === 0 || !d.lines.success.every(isLine)) say('lines.success invalid');
  const reqFails = FAIL_REASONS[d.kind];
  if (!reqFails) { say(`unknown kind '${String(d.kind)}'`); return bad; }
  if (!isObj(d.lines?.fail)) say('lines.fail missing');
  else for (const r of reqFails) if (!isLine(d.lines.fail[r])) say(`missing fail line '${r}'`);

  switch (d.kind) {
    case 'cheer': {
      const p = d.params;
      if (!isObj(p) || !Array.isArray(p.sections) || p.sections.length === 0) { say('cheer needs sections'); break; }
      let totalBeats = 0;
      for (const sec of p.sections) {
        if (!isText(sec.name) || !isNum(sec.bpm, 40) || !Array.isArray(sec.pattern) || sec.pattern.length === 0) say('invalid cheer section');
        else {
          for (const k of sec.pattern) if (!(KU_RHYTHM_KEYS as readonly string[]).includes(k)) say(`unknown rhythm key '${String(k)}'`);
          totalBeats += sec.pattern.length;
        }
      }
      if (!isNum(p.perfectS, 0.02) || !isNum(p.goodS, p.perfectS) || !isNum(p.needHits, 1) || p.needHits > totalBeats) say('invalid cheer timing/needHits');
      if (!isNum(p.crowdCount, 1) || !Array.isArray(p.cheers) || p.cheers.length === 0) say('invalid cheer crowd/cheers');
      break;
    }
    case 'bungeoppang': {
      const p = d.params;
      if (!isObj(p) || !isNum(p.limitS, 20) || !isNum(p.maxBurns, 1) || !Array.isArray(p.orders) || p.orders.length === 0) { say('invalid bungeoppang params'); break; }
      for (const o of p.orders) {
        if (!isText(o.menu) || !isText(o.customer) || !isNum(o.cookRate, 0.05) || !isNum(o.goldMin, 0.1) || !isNum(o.goldMax, o.goldMin + 0.05) || o.goldMax >= 0.99 || !isNum(o.pay, 100)) {
          say(`invalid order '${o?.menu ?? '?'}'`);
        }
      }
      break;
    }
    case 'cram': {
      const p = d.params;
      if (!isObj(p) || !isNum(p.limitS, 20) || !isNum(p.drowsyRate, 0.005) || !isNum(p.drowsyRamp, 0) || !isNum(p.gainPerHit, 1) || !isNum(p.wakePerHit, 0.01) || !isNum(p.wrongPenalty, 0) || !isNum(p.baseCoffees, 1) || !isNum(p.coffeeWake, 0.1) || !isNum(p.coffeeBoostS, 1) || !isNum(p.coffeeMult, 1)) {
        say('invalid cram params');
      }
      break;
    }
    case 'shuttle': {
      const p = d.params;
      if (!isObj(p) || !isNum(p.limitS, 30) || !Object.hasOwn(ARCHETYPES, p.vehicle) || ARCHETYPES[p.vehicle].kind !== EntityKind.Vehicle) { say('invalid shuttle vehicle/limit'); break; }
      if (!isSpot(p.spawnAt) || !isNum(p.spawnYaw) || !isNum(p.stopRadius, 2) || !isNum(p.precisionRadius, 1) || !isNum(p.dwellS, 0.1) || !isNum(p.maxStopSpeed, 0.5)) say('invalid shuttle spawn/stop params');
      if (!Array.isArray(p.stops) || p.stops.length < 2) say('shuttle needs at least 2 stops');
      else for (const st of p.stops) if (!isText(st.name) || !isSpot(st.at) || !isNum(st.targetS, 5) || !isNum(st.passengers, 1)) say(`invalid shuttle stop '${st?.name ?? '?'}'`);
      break;
    }
    case 'scooter': {
      const p = d.params;
      if (!isObj(p) || !Object.hasOwn(ARCHETYPES, p.vehicle) || ARCHETYPES[p.vehicle].kind !== EntityKind.Vehicle) { say('invalid scooter vehicle'); break; }
      if (!isSpot(p.spawnAt) || !isNum(p.spawnYaw) || !isNum(p.arriveRadius, 2) || !isNum(p.maxStopSpeed, 0.5) || !isNum(p.collisionScale, 0.5) || !isNum(p.minDamage, 1) || !isNum(p.maxDamage, p.minDamage)) say('invalid scooter params');
      if (!Array.isArray(p.deliveries) || p.deliveries.length !== 3) say('scooter blitz requires exactly 3 consecutive deliveries');
      else for (const dl of p.deliveries) if (!isText(dl.name) || !isText(dl.food) || !isSpot(dl.at) || !isNum(dl.limitS, 10) || !isNum(dl.tip, 100)) say(`invalid delivery '${dl?.name ?? '?'}'`);
      break;
    }
  }
  return bad;
}

export function checkKuCatalog(raw: unknown): KuActivityCatalog {
  if (!isObj(raw) || raw.version !== 1 || !Array.isArray(raw.activities)) {
    throw new Error('ku_activities: version 1 with an activities array is expected');
  }
  const list = raw.activities as KuActivityDef[];
  const bad = list.flatMap(checkOne);
  const ids = new Set(list.map((d) => d.id));
  const kinds = new Set(list.map((d) => d.kind));
  if (list.length !== KU_ACTIVITY_COUNT || ids.size !== KU_ACTIVITY_COUNT || kinds.size !== KU_ACTIVITY_COUNT) {
    bad.push(`expected ${KU_ACTIVITY_COUNT} distinct KU activities (cheer, bungeoppang, cram, shuttle, scooter), got ${list.length}`);
  }
  if (bad.length > 0) throw new Error(`ku_activities has ${bad.length} problem(s):\n  ${bad.join('\n  ')}`);
  return raw as unknown as KuActivityCatalog;
}

export async function fetchKuCatalog(base: string): Promise<unknown> {
  const url = new URL('content/ku_activities.json', base);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url.pathname}: HTTP ${r.status}`);
  return r.json();
}

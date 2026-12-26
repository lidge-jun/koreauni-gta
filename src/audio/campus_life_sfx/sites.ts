/**
 * Where the food stalls, bus shelters, viewpoints, subway exits, café terraces, club tents, bike stations, cat shelters, food trucks,
 * pickup places, sports grounds, lantern strings, coffee kiosks, ceremonial flags, autumn leaves and taxi stands of the campus are heard,
 * and when. Pure functions without Web Audio.
 *
 * No coordinate is written down here. The sixteen lists come from the modules that draw them. Everything that runs once per frame
 * returns plain numbers or writes into an object of the caller, so it leaves no garbage behind.
 */

import { DELIVERY_ORDERS, PICKUP_HUBS, wantedAt } from '../../gameplay/anam_delivery_express/catalog.ts';
import { STANDS } from '../../gameplay/anam_taxi_dispatch/catalog.ts';
import { SHELTER_SITES } from '../../places/anam_bus_shelters/sites.ts';
import { PATIO_SITES } from '../../places/anam_cafe_patios/sites.ts';
import { STALL_SITES } from '../../places/anam_food_stalls/sites.ts';
import { glowOf, LANTERN_SPANS } from '../../places/anam_night_lanterns/sites.ts';
import { EXIT_SITES } from '../../places/anam_subway_craft/sites.ts';
import { KIOSK_SITES } from '../../places/anam_v4_props_b2/sites.ts';
import { CARPET_SITES } from '../../places/campus_autumn_carpet/sites.ts';
import { BIKE_STATIONS } from '../../places/campus_bike_stations/sites.ts';
import { SHELTER_SITES as CAT_SITES } from '../../places/campus_cat_shelters/sites.ts';
import { BOOTH_SITES } from '../../places/campus_club_fair/sites.ts';
import { smooth01 } from '../../places/campus_skies/sites.ts';
import { PROP_SITES as SPORT_PROPS } from '../../places/campus_sports_craft/sites.ts';
import { VIEW_SITES } from '../../places/campus_viewpoints/sites.ts';
import { FLAG_SITES } from '../../places/ku_ceremonial_flags/sites.ts';
import { TRUCK_SITES } from '../../places/ku_signature_props/sites.ts';
import { falloff } from '../campus_water_sfx/sites.ts';

export { BIKE_STATIONS, BOOTH_SITES, CAT_SITES, EXIT_SITES, PATIO_SITES, PICKUP_HUBS, SHELTER_SITES, STALL_SITES, TRUCK_SITES, VIEW_SITES };
export { KIOSK_SITES, LANTERN_SPANS, SPORT_PROPS };
export { CARPET_SITES, FLAG_SITES, STANDS };

// ---- space

/** Nothing is heard from these distances on, metres. */
export const STALL_RADIUS_M = 22;
export const SHELTER_RADIUS_M = 18;
export const VIEW_RADIUS_M = 28;
/** Rain on the glass of a shelter or on the cloth of a stall. */
export const CANOPY_RADIUS_M = 16;
/** Trains below the stairs, the terrace of a café, a tent of the club fair, and a bike station. */
export const EXIT_RADIUS_M = 24;
export const PATIO_RADIUS_M = 18;
export const BOOTH_RADIUS_M = 24;
export const BIKE_RADIUS_M = 16;
/** Grass and cats at a feeding station, a crimson food truck, and a pickup place for deliveries. */
export const CAT_RADIUS_M = 16;
export const TRUCK_RADIUS_M = 22;
export const HUB_RADIUS_M = 24;
/** A sports ground from its middle, a string of lanterns across a lane, and a coffee kiosk. */
export const SPORT_RADIUS_M = 42;
export const LANTERN_RADIUS_M = 16;
export const KIOSK_RADIUS_M = 16;
/** A row of flagpoles, the leaves below a tree, and the taxis that wait at a stand. */
export const FLAG_RADIUS_M = 28;
export const CARPET_RADIUS_M = 18;
export const TAXI_RADIUS_M = 22;

export interface Spot { readonly id: string; readonly x: number; readonly z: number }

/** Objects of one shape. With a different shape for every list, the engine would store each coordinate anew whenever nearest() reads it. */
const spot = (id: string, x: number, z: number): Spot => ({ id, x, z });
/** The sound of a train comes up the stairs. */
export const EXIT_SPOTS: readonly Spot[] = EXIT_SITES.map((q) => spot(q.id, q.stairs.x, q.stairs.z));
export const PATIO_SPOTS: readonly Spot[] = PATIO_SITES.map((q) => spot(q.id, q.x, q.z));
export const BOOTH_SPOTS: readonly Spot[] = BOOTH_SITES.map((q) => spot(q.id, q.x, q.z));
export const BIKE_SPOTS: readonly Spot[] = BIKE_STATIONS.map((q) => spot(q.id, q.x, q.z));
export const CAT_SPOTS: readonly Spot[] = CAT_SITES.map((q) => spot(q.id, q.x, q.z));
export const TRUCK_SPOTS: readonly Spot[] = TRUCK_SITES.map((q) => spot(q.id, q.x, q.z));
export const HUB_SPOTS: readonly Spot[] = PICKUP_HUBS.map((q) => spot(q.id, q.at[0], q.at[1]));
/** The stations below the exits. All exits of one station hear the same train. */
export const STATIONS = [...new Set(EXIT_SITES.map((q) => q.station))];
/** For each exit: index into STATIONS. */
export const EXIT_STATION: readonly number[] = EXIT_SITES.map((q) => STATIONS.indexOf(q.station));
/** The tent of the cheering squad, and the one of the band. */
export const CHEER_BOOTH: Spot | null = BOOTH_SPOTS.find((q) => q.id === 'cheer') ?? null;
export const BAND_BOOTH: Spot | null = BOOTH_SPOTS.find((q) => q.id === 'band') ?? null;

/** Written out, because Math.hypot() makes an array in every call and this runs for every spot in every frame. */
export function distanceTo(s: Spot, x: number, z: number): number {
  const dx = s.x - x;
  const dz = s.z - z;
  return Math.sqrt(dx * dx + dz * dz);
}

/** Index of the closest spot nearer than radius, or -1. A broken position is out of reach. */
export function nearest(spots: readonly Spot[], x: number, z: number, radius: number): number {
  let best = -1;
  let gap = radius;
  for (let i = 0; i < spots.length; i++) {
    const d = distanceTo(spots[i]!, x, z);
    if (d < gap) {
      gap = d;
      best = i;
    }
  }
  return best;
}

export interface LifePlace { readonly kind: string; readonly spots: readonly Spot[]; readonly radius: number }
/** Every kind of place that this module gives a sound to, with the distance from which on none of its sounds is heard. */
export const LIFE_PLACES: readonly LifePlace[] = [
  { kind: 'food_stall', spots: STALL_SITES, radius: STALL_RADIUS_M },
  { kind: 'bus_shelter', spots: SHELTER_SITES, radius: SHELTER_RADIUS_M },
  { kind: 'viewpoint', spots: VIEW_SITES, radius: VIEW_RADIUS_M },
  { kind: 'subway_exit', spots: EXIT_SPOTS, radius: EXIT_RADIUS_M },
  { kind: 'cafe_patio', spots: PATIO_SPOTS, radius: PATIO_RADIUS_M },
  { kind: 'club_booth', spots: BOOTH_SPOTS, radius: BOOTH_RADIUS_M },
  { kind: 'bike_station', spots: BIKE_SPOTS, radius: BIKE_RADIUS_M },
  { kind: 'cat_shelter', spots: CAT_SPOTS, radius: CAT_RADIUS_M },
  { kind: 'food_truck', spots: TRUCK_SPOTS, radius: TRUCK_RADIUS_M },
  { kind: 'delivery_hub', spots: HUB_SPOTS, radius: HUB_RADIUS_M },
];

// ---- the places of the fourth version. Their list stands apart, so that the one above stays as it is.

/** The middle of the area that the equipment of one sports ground covers. On the football pitch the four corner flags set its size. */
const middleOf = (zone: string): Spot => {
  const props = SPORT_PROPS.filter((p) => p.zone === zone);
  const half = (v: readonly number[]): number => (Math.min(...v) + Math.max(...v)) / 2;
  return spot(zone, half(props.map((p) => p.x)), half(props.map((p) => p.z)));
};
/** One spot for each sports ground, in the order of campus_sports_craft. */
export const SPORT_SPOTS: readonly Spot[] = [...new Set(SPORT_PROPS.map((p) => p.zone))].map(middleOf);
/** Below the middle of every string of lanterns. */
export const LANTERN_SPOTS: readonly Spot[] = LANTERN_SPANS.map((q) => spot(q.id, (q.a[0] + q.b[0]) / 2, (q.a[1] + q.b[1]) / 2));
export const KIOSK_SPOTS: readonly Spot[] = KIOSK_SITES.map((q) => spot(q.id, q.x, q.z));
export const LIFE_PLACES_V4: readonly LifePlace[] = [
  { kind: 'sports_courts', spots: SPORT_SPOTS, radius: SPORT_RADIUS_M },
  { kind: 'night_lanterns', spots: LANTERN_SPOTS, radius: LANTERN_RADIUS_M },
  { kind: 'coffee_kiosks', spots: KIOSK_SPOTS, radius: KIOSK_RADIUS_M },
];

// ---- the places of the fifth version, again in a list of their own

/** At the pole in the middle of every row. */
export const FLAG_SPOTS: readonly Spot[] = FLAG_SITES.map((q) => spot(q.id, q.x, q.z));
const mean = (v: readonly number[]): number => v.reduce((n, a) => n + a, 0) / v.length;
/** In the middle of the leaves, which the wind has carried away from the trunk. */
export const CARPET_SPOTS: readonly Spot[] = CARPET_SITES.map((q) => spot(q.id, mean(q.patches.map((p) => p[0])), mean(q.patches.map((p) => p[1]))));
/** At the car that waits, on the road. */
export const TAXI_SPOTS: readonly Spot[] = STANDS.map((q) => spot(q.id, q.at[0], q.at[1]));
export const LIFE_PLACES_V5: readonly LifePlace[] = [
  { kind: 'ceremonial_flags', spots: FLAG_SPOTS, radius: FLAG_RADIUS_M },
  { kind: 'autumn_carpet', spots: CARPET_SPOTS, radius: CARPET_RADIUS_M },
  { kind: 'taxi_stands', spots: TAXI_SPOTS, radius: TAXI_RADIUS_M },
];

const OLDER_PLACES: readonly LifePlace[] = [...LIFE_PLACES, ...LIFE_PLACES_V4];
/** How closely a listener stands at any place of the first four versions, open or closed: 1 at its middle, 0 out of reach of all. */
export function olderCloseness(x: number, z: number): number {
  let most = 0;
  for (let i = 0; i < OLDER_PLACES.length; i++) {
    const { spots, radius } = OLDER_PLACES[i]!;
    const k = nearest(spots, x, z, radius);
    if (k >= 0) most = Math.max(most, falloff(distanceTo(spots[k]!, x, z), radius));
  }
  return most;
}
/** Below this share of the closeness of an older place, nothing is left of a place of the fifth version. */
export const YIELD_BELOW = 0.6;
/**
 * Some flags, leaves and taxis stand beside a stall, a tent or a truck. Whoever is much closer to that one hears it exactly as before, also
 * its silence after hours. 1 where the new place is at least as close, and always in its own middle.
 */
export function yieldTo(older: number, spots: readonly Spot[], radius: number, x: number, z: number): number {
  const i = nearest(spots, x, z, radius);
  if (i < 0) return 0;
  return older > 0 ? smooth01(YIELD_BELOW, 1, falloff(distanceTo(spots[i]!, x, z), radius) / older) : 1;
}

const EVERY_PLACE: readonly LifePlace[] = [...OLDER_PLACES, ...LIFE_PLACES_V5];
/** True while any of these places is in reach. */
export function nearAnyPlace(x: number, z: number): boolean {
  for (let i = 0; i < EVERY_PLACE.length; i++) {
    const p = EVERY_PLACE[i]!;
    if (nearest(p.spots, x, z, p.radius) >= 0) return true;
  }
  return false;
}

/** Horizontal unit vector to the right of the camera. Zero puts everything in the middle. */
export interface Aim { x: number; z: number }
/** Reads the first column of the camera matrix, laid flat. */
export function aim(out: Aim, elements: ArrayLike<number> | null | undefined): void {
  const x = elements?.[0] ?? 0;
  const z = elements?.[2] ?? 0;
  const n = Math.hypot(x, z);
  const good = Number.isFinite(n) && n > 1e-6;
  out.x = good ? x / n : 0;
  out.z = good ? z / n : 0;
}

// ---- night and rain, each 0..1. Broken numbers give silence.

export const COOK_NIGHT_START = 0.25;
export const COOK_STORM = 0.7;
/** The griddle of a stall by day, for guests on foot. */
const COOK_DAY = 0.45;

/** Every stall cooks from dusk on. By day only guests on foot hear it. A downpour keeps the guests away and covers the rest. */
export function cookStrength(night: number, rain: number, onFoot: boolean): number {
  if (!Number.isFinite(night) || !Number.isFinite(rain)) return 0;
  const dark = night >= COOK_NIGHT_START ? 0.6 + 0.4 * smooth01(COOK_NIGHT_START, 0.6, night) : 0;
  return Math.max(dark, onFoot ? COOK_DAY : 0) * (1 - 0.6 * smooth01(0.45, COOK_STORM, rain));
}

/** Rain covers part of the wind in the pines. */
export const windStrength = (rain: number): number => (Number.isFinite(rain) ? 1 - 0.4 * smooth01(0.1, 0.8, rain) : 0);

export const CANOPY_RAIN_START = 0.12;
export const canopyStrength = (rain: number): number => (rain >= CANOPY_RAIN_START && rain < Infinity ? 0.35 + 0.65 * smooth01(CANOPY_RAIN_START, 0.75, rain) : 0);
/** Share of the dense patter that a shower adds to the single drops. */
export const downpour = (rain: number): number => (Number.isFinite(rain) ? smooth01(0.3, 0.9, rain) : 0);

// ---- the hours of trains, cafés, the fair and bikes, each 0..1. The same number sets how loud they are and how often they are heard.

const DAY_MIN = 1440;
/** 1 from one time of day to another, also across midnight, and 0 elsewhere. It swells over the minutes before and fades over those after. */
export function between(clockMinutes: number, from: number, to: number, fadeMin: number): number {
  if (!Number.isFinite(clockMinutes)) return 0;
  const after = (((clockMinutes - from) % DAY_MIN) + DAY_MIN) % DAY_MIN;
  const span = (to - from + DAY_MIN) % DAY_MIN;
  if (after <= span) return 1;
  return Math.max(0, 1 - Math.min(after - span, DAY_MIN - after) / fadeMin);
}

/** Rain sends people away, and wet chairs and saddles keep some of them away for a while. An unknown wetness counts as dry. */
export const dryStrength = (rain: number, wetness: number): number =>
  Number.isFinite(rain) ? (1 - 0.95 * smooth01(0.08, 0.5, rain)) * (Number.isFinite(wetness) ? 1 - 0.35 * smooth01(0.3, 0.9, wetness) : 1) : 0;

/** After the last train only works trains run, 01:00 to 05:00. */
export const LAST_TRAIN_MIN = 60;
export const FIRST_TRAIN_MIN = 300;
export const NIGHT_TRAINS = 0.18;
export const trainService = (clockMinutes: number): number =>
  Number.isFinite(clockMinutes) ? 1 - (1 - NIGHT_TRAINS) * between(clockMinutes, LAST_TRAIN_MIN, FIRST_TRAIN_MIN, 10) : 0;

/** Terraces are busy from 08:00 to 22:30. */
export const PATIO_OPENS_MIN = 480;
export const PATIO_CLOSES_MIN = 1350;
const PATIO_NIGHT = 0.08;
export const patioStrength = (clockMinutes: number, rain: number, wetness: number): number =>
  Number.isFinite(clockMinutes) ? (PATIO_NIGHT + (1 - PATIO_NIGHT) * between(clockMinutes, PATIO_OPENS_MIN, PATIO_CLOSES_MIN, 20)) * dryStrength(rain, wetness) : 0;

/** The fair is on from 09:00 to 21:00 and silent at night. */
export const FAIR_OPENS_MIN = 540;
export const FAIR_CLOSES_MIN = 1260;
export const fairStrength = (clockMinutes: number, rain: number, wetness: number): number =>
  between(clockMinutes, FAIR_OPENS_MIN, FAIR_CLOSES_MIN, 20) * dryStrength(rain, wetness);

/** Few people ride between 23:00 and 05:30. */
export const BIKE_NIGHT_FROM_MIN = 1380;
export const BIKE_NIGHT_TO_MIN = 330;
const BIKE_NIGHT = 0.12;
export const bikeStrength = (clockMinutes: number, rain: number, wetness: number): number =>
  Number.isFinite(clockMinutes) ? (1 - (1 - BIKE_NIGHT) * between(clockMinutes, BIKE_NIGHT_FROM_MIN, BIKE_NIGHT_TO_MIN, 30)) * dryStrength(rain, wetness) : 0;

// ---- cats, food trucks and pickup places, each 0..1

/** What steady rain leaves of a sound. It is reached at rain 0.5. */
const inRain = (rain: number, left: number): number => (Number.isFinite(rain) ? 1 - (1 - left) * smooth01(0.08, 0.5, rain) : 0);
/** Minutes from opening to full business, and from the last guests to closing. */
export const OPENING_MIN = 10;
/** Exactly 0 outside the opening hours, which may pass midnight. It swells over the first minutes and fades over the last ones. */
const whileOpen = (clockMinutes: number, opens: number, closes: number): number =>
  between(clockMinutes, opens + OPENING_MIN, closes - OPENING_MIN, OPENING_MIN);

/** Cats are there day and night. In the rain they stay under the roof of the shelter. */
export const CAT_RAIN = 0.35;
export const catStrength = (rain: number): number => inRain(rain, CAT_RAIN);

/** The trucks sell from 09:00 to 21:00. ku_signature_props draws them all day and knows no hours, so they are set here. */
export const TRUCK_OPENS_MIN = 540;
export const TRUCK_CLOSES_MIN = 1260;
export const TRUCK_RAIN = 0.4;
export const truckStrength = (clockMinutes: number, rain: number): number => whileOpen(clockMinutes, TRUCK_OPENS_MIN, TRUCK_CLOSES_MIN) * inRain(rain, TRUCK_RAIN);

/** True for an hour of the day in which people order at every pickup place. */
const hubsBusy = (hour: number): boolean => PICKUP_HUBS.every((h) => DELIVERY_ORDERS.some((o) => o.hubId === h.id && wantedAt(o, hour * 60)));
const HOURS: readonly number[] = Array.from({ length: 24 }, (_, hour) => hour);
/** The hours that all pickup places share in the order catalogue: 07:00 to 02:00, past midnight. */
export const HUB_OPENS_MIN = 60 * HOURS.findIndex((h) => hubsBusy(h) && !hubsBusy(h - 1));
export const HUB_CLOSES_MIN = 60 * HOURS.findIndex((h) => !hubsBusy(h) && hubsBusy(h - 1));
/** Food is ordered in any weather. */
export const hubStrength = (clockMinutes: number): number => whileOpen(clockMinutes, HUB_OPENS_MIN, HUB_CLOSES_MIN);

// ---- sports grounds, lantern strings and coffee kiosks, each 0..1

/** Exactly 0 from the rain on that is heard on roofs. The first drops already send people away. */
export const DRY_UNTIL_RAIN = 0.02;
const onlyDry = (rain: number): number => (Number.isFinite(rain) ? 1 - smooth01(DRY_UNTIL_RAIN, CANOPY_RAIN_START, rain) : 0);

/** People play from 08:00 to 20:00 while it is dry. */
export const SPORT_OPENS_MIN = 480;
export const SPORT_CLOSES_MIN = 1200;
export const sportStrength = (clockMinutes: number, rain: number): number => whileOpen(clockMinutes, SPORT_OPENS_MIN, SPORT_CLOSES_MIN) * onlyDry(rain);

/** The lanterns are heard as far as they shine, on dry nights. */
export const lanternStrength = (night: number, rain: number): number => glowOf(night) * onlyDry(rain);

/** The kiosks sell coffee from 08:00 to 21:00, below their awning in any weather. */
export const KIOSK_OPENS_MIN = 480;
export const KIOSK_CLOSES_MIN = 1260;
export const kioskStrength = (clockMinutes: number): number => whileOpen(clockMinutes, KIOSK_OPENS_MIN, KIOSK_CLOSES_MIN);

// ---- flags, fallen leaves and taxi stands, each 0..1, day and night

const share = (v: number): number => (v > 0 && v < Infinity ? Math.min(1, v) : 0);
/** Water in the cloth, 0..1: the larger one of rain and wetness, as ku_ceremonial_flags draws it. An unknown wetness counts as dry. */
export const clothWater = (rain: number, wetness: number): number => Math.max(share(rain), share(wetness));
/** What a soaked cloth loses of its swing. The same number as WET_CALM of ku_ceremonial_flags, whose file would bring three.js along. */
export const FLAG_WET_CALM = 0.55;
export const flagStrength = (rain: number, wetness: number): number => (Number.isFinite(rain) ? 1 - FLAG_WET_CALM * clothWater(rain, wetness) : 0);
/** Share of the treble that is left of a flag. Heavy cloth sounds dull. */
const FLAG_WET_DULL = 0.6;
export const flagClarity = (rain: number, wetness: number): number => 1 - FLAG_WET_DULL * clothWater(rain, wetness);

/** Leaves begin to stick together at the first of these values of wetness, and none of them moves from the second one on. */
export const LEAVES_DAMP = 0.1;
export const LEAVES_SOAKED = 0.4;
/** Exactly 0 from rain 0.12 or wetness 0.4 on, where wet leaves lie flat. An unknown wetness counts as dry. */
export const carpetStrength = (rain: number, wetness: number): number =>
  onlyDry(rain) * (Number.isFinite(wetness) ? 1 - smooth01(LEAVES_DAMP, LEAVES_SOAKED, wetness) : 1);

/** Taxis wait at any hour and in any weather. More of them come for both rush hours and for the last guests, and fewer before dawn. */
export const TAXI_BUSY_MIN = [[450, 570], [1050, 1170], [1290, 90]] as const;
export const TAXI_DAWN_MIN = [180, 300] as const;
export const TAXI_USUAL = 0.85;
export const TAXI_DAWN = 0.65;
const TAXI_FADE_MIN = 30;
export function taxiStrength(clockMinutes: number): number {
  if (!Number.isFinite(clockMinutes)) return 0;
  let busy = 0;
  for (let i = 0; i < TAXI_BUSY_MIN.length; i++) busy = Math.max(busy, between(clockMinutes, TAXI_BUSY_MIN[i]![0], TAXI_BUSY_MIN[i]![1], TAXI_FADE_MIN));
  return TAXI_USUAL + (1 - TAXI_USUAL) * busy - (TAXI_USUAL - TAXI_DAWN) * between(clockMinutes, TAXI_DAWN_MIN[0], TAXI_DAWN_MIN[1], TAXI_FADE_MIN);
}

// ---- one train

/** Shortest and longest time from one train to the next by day, seconds. At night it is divided by trainService(). */
export const TRAIN_GAP_S = [24, 42] as const;
/** The rumble grows until the train brakes at the platform, where the chime plays. Then the train leaves. Seconds after the first rumble. */
export const TRAIN_ARRIVES_S = 5;
export const TRAIN_PASS_S = 13;
/** Seconds, and the strength that is reached then: it comes, brakes, stands, speeds up and is gone. */
const TRAIN_COURSE = [[0, 0], [4.2, 1], [5.8, 0.35], [7, 0.35], [9, 0.85], [TRAIN_PASS_S, 0]] as const;
/** 0..1: how strongly the ground trembles this long after the first rumble. */
export function trainSwell(seconds: number): number {
  if (!(seconds > 0)) return 0;
  for (let i = 1; i < TRAIN_COURSE.length; i++) {
    const to = TRAIN_COURSE[i]!;
    if (seconds >= to[0]) continue;
    const from = TRAIN_COURSE[i - 1]!;
    return from[1] + (to[1] - from[1]) * smooth01(from[0], to[0], seconds);
  }
  return 0;
}

// ---- when a bus is announced

/** Shortest and longest pause between two chimes of one shelter, seconds. */
export const CHIME_GAP_S = [35, 65] as const;
/** Whoever arrives at a shelter hears nothing for this long, seconds. */
export const SETTLE_S = 5;
/** Real seconds around the full hour that belong to campus_ambience and to the carillon of campus_clocks, which answers it. */
export const BELLS_BEFORE_S = 4;
export const BELLS_AFTER_S = 16;

/** True while the bells of the campus ring, or are about to. */
export function bellsNear(clockMinutes: number, timeScale: number): boolean {
  // With a much faster clock the hours follow each other so closely that nobody could keep out of their way.
  if (!Number.isFinite(clockMinutes) || !(timeScale > 0) || 60 / timeScale < CHIME_GAP_S[0]) return false;
  const minute = ((clockMinutes % 60) + 60) % 60;
  return minute / timeScale < BELLS_AFTER_S || (60 - minute) / timeScale < BELLS_BEFORE_S;
}

/** Seconds until the next chime: a random gap, moved within CHIME_GAP_S to where no bell rings. */
export function chimeGap(rng: () => number, clockMinutes: number, timeScale: number): number {
  const [from, to] = CHIME_GAP_S;
  const gap = from + rng() * (to - from);
  for (let shift = 0; shift <= to - from; shift += 0.5) {
    if (gap + shift <= to && !bellsNear(clockMinutes + (gap + shift) * timeScale, timeScale)) return gap + shift;
    if (gap - shift >= from && !bellsNear(clockMinutes + (gap - shift) * timeScale, timeScale)) return gap - shift;
  }
  return gap;
}

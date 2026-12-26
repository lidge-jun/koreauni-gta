/**
 * GameModule 'campus_life_sfx': the griddles of the food stalls, the chime of the bus shelters, the wind at the viewpoints, rain on the
 * roofs of shelters and stalls, trains below the subway exits, café terraces, the club fair, the bike stations, the cat shelters, the
 * crimson food trucks, the pickup places for deliveries, the sports grounds, the lantern strings, the coffee kiosks, the ceremonial flags,
 * the autumn leaves and the taxi stands. Everything is computed, no sound file is loaded and nothing is drawn.
 * Register at the end of the list, right after 'campusWaterSfx', in src/app/modules.ts (patches/w17_campus_life_sfx_wiring.patch).
 *
 * The AudioContext is made when something first comes into reach after the first click or key. Nodes are made once it is running, and it
 * rests while nothing is in reach. The output is 0 on the title, in the pause menu, on the map, in the credits, indoors, in a hidden tab
 * and with a slider at 0.
 */

import type { EntityState } from '../../contracts/entity.ts';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { settings } from '../../ui/settings.ts';
import type { AnamFmDjStats } from '../anam_fm_dj/module.ts';
import { safeClamp } from '../campus_ambience/safe_audio.ts';
import { falloff, panOf } from '../campus_water_sfx/sites.ts';
import { radioState } from '../cues.ts';
import { kindOfEngine } from '../engines.ts';
import { Rooms } from '../rooms.ts';
import { LifeSfxEngine, type LifeAudioContext } from './mixer.ts';
import {
  aim,
  BAND_BOOTH,
  bellsNear,
  BIKE_RADIUS_M,
  BIKE_SPOTS,
  bikeStrength,
  BOOTH_RADIUS_M,
  BOOTH_SPOTS,
  CANOPY_RADIUS_M,
  canopyStrength,
  CARPET_RADIUS_M,
  CARPET_SPOTS,
  carpetStrength,
  CAT_RADIUS_M,
  CAT_SPOTS,
  catStrength,
  CHEER_BOOTH,
  chimeGap,
  cookStrength,
  distanceTo,
  downpour,
  EXIT_RADIUS_M,
  EXIT_SPOTS,
  EXIT_STATION,
  fairStrength,
  FLAG_RADIUS_M,
  FLAG_SPOTS,
  flagClarity,
  flagStrength,
  HUB_RADIUS_M,
  HUB_SPOTS,
  hubStrength,
  KIOSK_RADIUS_M,
  KIOSK_SPOTS,
  kioskStrength,
  LANTERN_RADIUS_M,
  LANTERN_SPOTS,
  lanternStrength,
  nearAnyPlace,
  nearest,
  olderCloseness,
  PATIO_RADIUS_M,
  PATIO_SPOTS,
  patioStrength,
  SETTLE_S,
  SHELTER_RADIUS_M,
  SHELTER_SITES,
  SPORT_RADIUS_M,
  SPORT_SPOTS,
  sportStrength,
  STALL_RADIUS_M,
  STALL_SITES,
  STATIONS,
  TAXI_RADIUS_M,
  TAXI_SPOTS,
  taxiStrength,
  TRAIN_ARRIVES_S,
  TRAIN_GAP_S,
  TRAIN_PASS_S,
  trainService,
  trainSwell,
  TRUCK_RADIUS_M,
  TRUCK_SPOTS,
  truckStrength,
  VIEW_RADIUS_M,
  VIEW_SITES,
  windStrength,
  yieldTo,
  type Aim,
  type Spot,
} from './sites.ts';
import {
  ALL_SHOT_NAMES, CAT_CALLS, CAT_GAP_S, CHIMES, numbers, ORDER_CALLS, ORDER_GAP_S, SHOT_GAP_S, SHOTS,
  type Call, type EngineBedName, type LifeShotName, type ShotNameV3,
} from './synth.ts';

export const MODULE_NAME = 'campus_life_sfx';

/** Kept in scene.userData.campusLifeSfxStats. */
export interface CampusLifeSfxStats {
  state: 'waiting' | 'headless' | 'disposed' | AudioContextState;
  /** The game can be heard here. False means that the output is 0. */
  open: boolean;
  /** 0..1 at the ears, before volume and ducking */
  stall: number;
  wind: number;
  /** rain on the glass of a shelter, and on the cloth of a stall */
  glass: number;
  canvas: number;
  /** the train below the closest exit, talk on a terrace, and the crowd of the fair */
  train: number;
  patio: number;
  fair: number;
  /** what a bell at the closest bike station would reach */
  bikes: number;
  /** grass and cats at a feeding station, the closest food truck, and the closest pickup place */
  cat_shelter: number;
  food_truck: number;
  delivery_hub: number;
  /** the closest sports ground, string of lanterns and coffee kiosk */
  sports_courts: number;
  night_lanterns: number;
  coffee_kiosks: number;
  /** the closest row of flags, carpet of dry leaves and taxi stand */
  ceremonial_flags: number;
  autumn_carpet: number;
  taxi_stands: number;
  /** id of the shelter whose chime is in reach */
  shelter: string | null;
  chimes: number;
  /** id of the subway exit in reach */
  exit: string | null;
  /** Single sounds played so far, by name. */
  readonly shots: Record<LifeShotName, number>;
  /** Somebody stands still or looks at a view, 0..1. */
  calm: number;
  duck: number;
  beds: number;
}

export interface CampusLifeSfxOptions {
  /** Makes the AudioContext; null plays without sound. */
  readonly createContext?: () => LifeAudioContext | null;
  /** Does not wait for the first key or click. */
  readonly startImmediately?: boolean;
}

const SEED = 20261226;
/** The context rests after this long without anything to hear, seconds. */
const IDLE_S = 1;
const RESUME_EVERY_S = 1;
/** Pause between two looks at the walls around the player, seconds. */
const LOOK_S = 0.12;

/** A radio that is heard, somebody who speaks, a closed car and an open ride, as in campus_ambience and campus_water_sfx. */
const RADIO = { gain: 0.25, hz: 2200 };
const TALK_GAIN = 0.65;
const CAR = { gain: 0.55, hz: 2600 };
const RIDE_GAIN = 0.8;
const OPEN_HZ = 18000;

/** Standing within this distance for this long counts as standing still, metres and seconds. */
const STILL_M = 0.4;
const STILL_S = 1;
/** The wind of a walker, next to that of somebody who stands still: 1. */
const WALK_WIND = 0.78;
/** Caption of campus_viewpoints, on the page while a view is shown. */
const VIEW_CLASS = 'cv-root';

/** A single sound that would reach the ears below this level is left out, so that it costs nothing. */
const HEARD = 0.01;
/** Sounds that come by chance. The arrival of a train follows its timetable. */
const CHANCE = ['steam', 'clink', 'drum', 'strum', 'bell', 'dock'] as const;
/** Sounds that keep their pause in any weather: the cats of the shelters, and the order bell of the pickup places. */
interface Caller { readonly spots: readonly Spot[]; readonly radius: number; readonly gap: readonly [number, number]; readonly names: readonly ShotNameV3[]; readonly calls: readonly Call[] }
const CATS = 0;
const ORDERS = 1;
const CALLERS: readonly Caller[] = [
  { spots: CAT_SPOTS, radius: CAT_RADIUS_M, gap: CAT_GAP_S, names: ['meow', 'purr'], calls: CAT_CALLS },
  { spots: HUB_SPOTS, radius: HUB_RADIUS_M, gap: ORDER_GAP_S, names: ['order'], calls: ORDER_CALLS },
];

const defaultContext = (): LifeAudioContext | null => {
  const Ctor = (globalThis as { AudioContext?: new (o?: AudioContextOptions) => AudioContext }).AudioContext;
  return typeof Ctor === 'function' ? new Ctor({ latencyHint: 'interactive' }) as unknown as LifeAudioContext : null;
};
const settle = (p: Promise<void> | void): void => { void Promise.resolve(p).catch(() => { /* the browser decides when sound may start */ }); };
const pageHidden = (): boolean => typeof document !== 'undefined' && document.hidden === true;
const finiteAt = (p: { readonly x: number; readonly y: number; readonly z: number } | null | undefined): boolean => !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);

export function createCampusLifeSfx(s: Services, options: CampusLifeSfxOptions = {}): GameModule {
  const stats: CampusLifeSfxStats = {
    state: 'waiting', open: false, stall: 0, wind: 0, glass: 0, canvas: 0, train: 0, patio: 0, fair: 0, bikes: 0, cat_shelter: 0, food_truck: 0, delivery_hub: 0,
    sports_courts: 0, night_lanterns: 0, coffee_kiosks: 0,
    ceremonial_flags: 0, autumn_carpet: 0, taxi_stands: 0,
    shelter: null, chimes: 0, exit: null, shots: { arrival: 0, steam: 0, clink: 0, drum: 0, strum: 0, bell: 0, dock: 0, meow: 0, purr: 0, order: 0 }, calm: 0, duck: 1, beds: 0,
  };
  let live = false;
  let off: (() => void)[] = [];
  let ctx: LifeAudioContext | null = null;
  let engine: LifeSfxEngine | null = null;
  /** The engine while its context runs. A context that sleeps gets no node and no value. */
  let out: LifeSfxEngine | null = null;
  let rooms: Rooms | null = null;
  let views: { readonly length: number } | null = null;
  let awake = false;
  let noSound = false;
  /** Something is in reach that should be heard now. */
  let wanted = false;

  let idleS = 0;
  let resumeS = 0;
  let lookS = 0;
  let covered = false;
  /** Filled anew in every frame. */
  const right: Aim = { x: 0, z: 0 };
  const still = { x: 0, z: 0, s: 0 };
  /** One bus timetable for each shelter. It runs on while nobody is there. */
  let tables: (() => number)[] = [];
  const dueS: number[] = [];
  /** Shelter in reach during the last frame, or -1. */
  let at = -1;
  /** For each station: seconds until the next train, and since the first rumble of the last one. */
  let lines: (() => number)[] = [];
  const nextS: number[] = [];
  const passS: number[] = [];
  /** For each sound of CHANCE: seconds until it comes next, and how often it was drawn. */
  let dice: (() => number)[] = [];
  const waitS: number[] = [];
  const turn: number[] = [];
  /** For each entry of CALLERS: seconds until the next call, and which one it will be. */
  let callDice: (() => number)[] = [];
  const callS: number[] = [];
  const nextCall: number[] = [];

  const volumes = (): void => { engine?.setVolumes(settings.now.master, settings.now.ambience); };

  // ---- the context

  /** Makes the context, wakes it, and makes the engine once it is running. Costs nothing while the browser holds the sound back. */
  const run = (dt: number): void => {
    if (wanted && awake && !ctx && !noSound) {
      try { ctx = (options.createContext ?? defaultContext)(); } catch { /* the browser has no sound device or no free context */ }
      if (!ctx) noSound = true;
    }
    if (!ctx) return;
    resumeS = Math.max(0, resumeS - dt);
    if (wanted) {
      idleS = 0;
      if (ctx.state === 'running') {
        if (!engine) {
          engine = new LifeSfxEngine(ctx, SEED);
          volumes();
        }
      } else if (resumeS <= 0) {
        resumeS = RESUME_EVERY_S;
        settle(ctx.resume?.());
      }
      return;
    }
    idleS += dt;
    if (idleS > IDLE_S && ctx.state === 'running') rest();
  };
  const rest = (): void => {
    idleS = 0;
    engine?.silence();
    if (ctx?.state === 'running') settle(ctx.suspend?.());
  };

  // ---- where the player is

  /** True under a roof with walls: every room, stairwell and hall. */
  const indoors = (p: EntityState['position'], dt: number): boolean => {
    lookS -= dt;
    if (lookS > 0) return covered;
    lookS = LOOK_S;
    rooms?.update(p, LOOK_S);
    covered = (rooms?.now ?? null) !== null || s.world?.ground(p.x, p.z, p.y)?.surface === 'indoor';
    return covered;
  };

  /** Standing still, or looking at a view of campus_viewpoints. Grows within a second, so that the wind swells. */
  const calm = (x: number, z: number, dt: number): number => {
    const moved = !(Math.hypot(x - still.x, z - still.z) <= STILL_M);
    if (moved) {
      still.x = x;
      still.z = z;
      still.s = 0;
    } else still.s += dt;
    const goal = still.s >= STILL_S || (views !== null && views.length > 0) ? 1 : 0;
    return stats.calm + safeClamp(goal - stats.calm, -dt * 1.5, dt * 1.5, 0);
  };

  /** Radio, talk and vehicles in front of the campus. */
  const duck = (ride: Readonly<EntityState> | null): void => {
    let gain = 1;
    let hz = OPEN_HZ;
    const dj = (s.scene?.userData?.anamFmDjStats as AnamFmDjStats | undefined)?.heard === true;
    const radio = radioState.now;
    if (dj || (radio.station !== 0 && (radio.onPhone || ride !== null))) {
      gain *= RADIO.gain;
      hz = RADIO.hz;
    }
    if (ride) {
      const kind = kindOfEngine(ride.archetype);
      const car = kind === 'car' || kind === 'diesel';
      gain *= car ? CAR.gain : RIDE_GAIN;
      if (car) hz = Math.min(hz, CAR.hz);
    }
    if (s.hud.subtitle) gain *= TALK_GAIN;
    stats.duck = gain;
    out?.setPlace(gain, hz);
  };

  // ---- what is heard

  /**
   * One background at the closest spot of a list. Returns its level at the ears. clear: 0..1 how much treble is left, else by distance.
   * bright: share of the treble by distance that is left.
   */
  const bed = (name: EngineBedName, spots: readonly Spot[], radius: number, strength: number, x: number, z: number, dense = 0, clear = -1, bright = 1): number => {
    const i = strength > 0 ? nearest(spots, x, z, radius) : -1;
    if (i < 0) {
      out?.setBed(name, 0, 0, 0);
      return 0;
    }
    const q = spots[i]!;
    const close = falloff(distanceTo(q, x, z), radius);
    const level = close * strength;
    out?.setBed(name, level, panOf(q.x - x, q.z - z, right), clear < 0 ? close * bright : clear, dense);
    return level;
  };

  /** Lets the timetables run and rings at the shelter in reach. */
  const buses = (x: number, z: number, dt: number): void => {
    const { clockMinutes, timeScale } = s.environment;
    const here = nearest(SHELTER_SITES, x, z, SHELTER_RADIUS_M);
    if (here >= 0 && here !== at) dueS[here] = Math.max(dueS[here]!, SETTLE_S);
    at = here;
    stats.shelter = here >= 0 ? SHELTER_SITES[here]!.id : null;
    for (let i = 0; i < dueS.length; i++) {
      dueS[i] = dueS[i]! - dt;
      if (dueS[i]! > 0) continue;
      // The clock was set, or a guest has just arrived: the bells of the campus go first. A sleeping context would ring too late.
      if (i === here && (bellsNear(clockMinutes, timeScale) || (ctx !== null && ctx.state !== 'running'))) continue;
      const rng = tables[i]!;
      const variant = Math.floor(rng() * CHIMES.length);
      dueS[i] = chimeGap(rng, clockMinutes, timeScale);
      if (i !== here) continue;
      const q = SHELTER_SITES[i]!;
      if (out?.chime(variant, falloff(distanceTo(q, x, z), SHELTER_RADIUS_M), panOf(q.x - x, q.z - z, right))) stats.chimes++;
    }
  };

  /** Moves one kind of single sound with the listener. Returns its level at the ears. */
  const follow = (name: LifeShotName, q: Spot | null, radius: number, strength: number, x: number, z: number): number => {
    const level = q && strength > 0 ? falloff(distanceTo(q, x, z), radius) * strength : 0;
    out?.follow(name, level, q && level > 0 ? panOf(q.x - x, q.z - z, right) : 0);
    return level;
  };
  const play = (name: LifeShotName, variant: number, q: Spot, level: number, x: number, z: number): boolean => {
    const played = level >= HEARD && out !== null && out.shot(name, variant, level, panOf(q.x - x, q.z - z, right));
    if (played) stats.shots[name]++;
    return played;
  };

  /** A sound that comes by chance, and less often in rain and at night. Returns the level at which it would reach the ears. */
  const chance = (i: number, q: Spot | null, radius: number, strength: number, x: number, z: number, dt: number): number => {
    const name = CHANCE[i]!;
    const level = follow(name, q, radius, strength, x, z);
    waitS[i] = waitS[i]! - dt * strength;
    if (waitS[i]! > 0) return level;
    const [from, to] = SHOT_GAP_S[name];
    const rng = dice[i]!;
    waitS[i] = from + rng() * (to - from);
    const n = SHOTS[name].length;
    // The chords follow each other, everything else is drawn.
    const variant = name === 'strum' ? turn[i]! % n : Math.floor(rng() * n);
    turn[i] = turn[i]! + 1;
    if (q) play(name, variant, q, level, x, z);
    return level;
  };

  /** Lets the trains of both stations run, and brings the one below the exit in reach up the stairs. True while an exit is in reach. */
  const trains = (x: number, z: number, dt: number): boolean => {
    const { clockMinutes, timeScale } = s.environment;
    const service = trainService(clockMinutes);
    const here = nearest(EXIT_SPOTS, x, z, EXIT_RADIUS_M);
    const q = here >= 0 ? EXIT_SPOTS[here]! : null;
    const station = here >= 0 ? EXIT_STATION[here]! : -1;
    stats.exit = q?.id ?? null;
    const level = follow('arrival', q, EXIT_RADIUS_M, service, x, z);
    for (let i = 0; i < lines.length; i++) {
      const before = passS[i]!;
      passS[i] = before + dt;
      if (before < TRAIN_ARRIVES_S && passS[i]! >= TRAIN_ARRIVES_S && q && station === i && !bellsNear(clockMinutes, timeScale)) {
        // Drawing a number here would change the timetable for whoever listens.
        play('arrival', Math.floor(nextS[i]!) % SHOTS.arrival.length, q, level, x, z);
      }
      nextS[i] = nextS[i]! - dt * service;
      if (nextS[i]! > 0) continue;
      nextS[i] = TRAIN_GAP_S[0] + lines[i]!() * (TRAIN_GAP_S[1] - TRAIN_GAP_S[0]);
      passS[i] = 0;
    }
    const swell = station >= 0 ? trainSwell(passS[station]!) : 0;
    stats.train = bed('train', EXIT_SPOTS, EXIT_RADIUS_M, service * swell, x, z, 0, swell);
    return level >= HEARD;
  };

  /** Subway exits, café terraces, the club fair and bike stations. True while one of them is to be heard. */
  const places = (x: number, z: number, dt: number): boolean => {
    const { clockMinutes, rain, wetness } = s.environment;
    const train = trains(x, z, dt);

    const guests = patioStrength(clockMinutes, rain, wetness);
    stats.patio = bed('patio', PATIO_SPOTS, PATIO_RADIUS_M, guests, x, z);
    const patio = PATIO_SPOTS[nearest(PATIO_SPOTS, x, z, PATIO_RADIUS_M)] ?? null;
    chance(0, patio, PATIO_RADIUS_M, guests, x, z, dt);
    chance(1, patio, PATIO_RADIUS_M, guests, x, z, dt);

    const crowd = fairStrength(clockMinutes, rain, wetness);
    stats.fair = bed('fair', BOOTH_SPOTS, BOOTH_RADIUS_M, crowd, x, z);
    chance(2, CHEER_BOOTH, BOOTH_RADIUS_M, crowd, x, z, dt);
    chance(3, BAND_BOOTH, BOOTH_RADIUS_M, crowd, x, z, dt);

    const riders = bikeStrength(clockMinutes, rain, wetness);
    const bikes = BIKE_SPOTS[nearest(BIKE_SPOTS, x, z, BIKE_RADIUS_M)] ?? null;
    chance(4, bikes, BIKE_RADIUS_M, riders, x, z, dt);
    stats.bikes = chance(5, bikes, BIKE_RADIUS_M, riders, x, z, dt);
    return train || stats.patio > 0 || stats.fair > 0 || stats.bikes >= HEARD;
  };

  /** Draws the pause before the next call, and the call. */
  const drawCall = (i: number): void => {
    const { gap, calls } = CALLERS[i]!;
    const rng = callDice[i]!;
    callS[i] = gap[0] + rng() * (gap[1] - gap[0]);
    nextCall[i] = Math.floor(rng() * calls.length);
  };
  /** Lets one entry of CALLERS wait, and call from the closest place. A call that is due waits until the sound device is ready for it. */
  const calling = (i: number, strength: number, x: number, z: number, dt: number): void => {
    const { spots, radius, names, calls } = CALLERS[i]!;
    const q = spots[nearest(spots, x, z, radius)] ?? null;
    let level = 0;
    for (let k = 0; k < names.length; k++) level = follow(names[k]!, q, radius, strength, x, z);
    callS[i] = callS[i]! - dt;
    if (callS[i]! > 0) return;
    const call = calls[nextCall[i]!]!;
    if (q && level >= HEARD && !noSound && !play(call.name, call.variant, q, level, x, z)) return;
    drawCall(i);
  };

  /** Cat shelters, food trucks and pickup places. True while one of them is to be heard. */
  const corners = (x: number, z: number, dt: number): boolean => {
    const { clockMinutes, rain } = s.environment;
    const cats = catStrength(rain);
    stats.cat_shelter = bed('cat_shelter', CAT_SPOTS, CAT_RADIUS_M, cats, x, z);
    calling(CATS, cats, x, z, dt);
    stats.food_truck = bed('food_truck', TRUCK_SPOTS, TRUCK_RADIUS_M, truckStrength(clockMinutes, rain), x, z);
    const orders = hubStrength(clockMinutes);
    stats.delivery_hub = bed('delivery_hub', HUB_SPOTS, HUB_RADIUS_M, orders, x, z);
    calling(ORDERS, orders, x, z, dt);
    return stats.cat_shelter > 0 || stats.food_truck > 0 || stats.delivery_hub > 0;
  };

  /** Sports grounds, lantern strings and coffee kiosks. True while one of them is to be heard. */
  const leisure = (x: number, z: number): boolean => {
    const { clockMinutes, night, rain } = s.environment;
    stats.sports_courts = bed('sports_courts', SPORT_SPOTS, SPORT_RADIUS_M, sportStrength(clockMinutes, rain), x, z);
    stats.night_lanterns = bed('night_lanterns', LANTERN_SPOTS, LANTERN_RADIUS_M, lanternStrength(night, rain), x, z);
    stats.coffee_kiosks = bed('coffee_kiosks', KIOSK_SPOTS, KIOSK_RADIUS_M, kioskStrength(clockMinutes), x, z);
    return stats.sports_courts > 0 || stats.night_lanterns > 0 || stats.coffee_kiosks > 0;
  };

  /** Flags, fallen leaves and taxi stands. True while one of them is to be heard. */
  const squares = (x: number, z: number): boolean => {
    const { clockMinutes, rain, wetness } = s.environment;
    const older = olderCloseness(x, z);
    const cloth = flagStrength(rain, wetness) * yieldTo(older, FLAG_SPOTS, FLAG_RADIUS_M, x, z);
    stats.ceremonial_flags = bed('ceremonial_flags', FLAG_SPOTS, FLAG_RADIUS_M, cloth, x, z, 0, -1, flagClarity(rain, wetness));
    const dry = carpetStrength(rain, wetness) * yieldTo(older, CARPET_SPOTS, CARPET_RADIUS_M, x, z);
    stats.autumn_carpet = bed('autumn_carpet', CARPET_SPOTS, CARPET_RADIUS_M, dry, x, z);
    const cars = taxiStrength(clockMinutes) * yieldTo(older, TAXI_SPOTS, TAXI_RADIUS_M, x, z);
    stats.taxi_stands = bed('taxi_stands', TAXI_SPOTS, TAXI_RADIUS_M, cars, x, z);
    return stats.ceremonial_flags > 0 || stats.autumn_carpet > 0 || stats.taxi_stands > 0;
  };

  const nothing = (): void => {
    stats.stall = stats.wind = stats.glass = stats.canvas = stats.calm = 0;
    stats.train = stats.patio = stats.fair = stats.bikes = 0;
    stats.cat_shelter = stats.food_truck = stats.delivery_hub = 0;
    stats.sports_courts = stats.night_lanterns = stats.coffee_kiosks = 0;
    stats.ceremonial_flags = stats.autumn_carpet = stats.taxi_stands = 0;
    stats.shelter = stats.exit = null;
    still.s = 0;
    at = -1;
  };

  const frame = (frameDt: number): void => {
    const dt = safeClamp(frameDt, 0, 0.1, 0);
    const screen = s.hud?.screen;
    const playing = screen === 'playing' || screen === 'phone' || screen === 'result';
    const env = s.environment;
    const me = s.entities?.get(s.entities.playerId) ?? null;
    const p = finiteAt(me?.position) ? me!.position : finiteAt(s.camera?.position) ? s.camera.position : null;
    const { master, ambience } = settings.now;
    let open = playing && p !== null && !!env && Number.isFinite(env.night) && Number.isFinite(env.rain) && Number.isFinite(frameDt) && master > 0 && ambience > 0 && !pageHidden();
    wanted = false;
    if (open && p) {
      if (!nearAnyPlace(p.x, p.z)) lookS = 0;
      else if (indoors(p, dt)) open = false;
    }
    stats.open = open;
    out = ctx?.state === 'running' ? engine : null;
    out?.setOpen(open);
    if (open && p) {
      out?.beginFrame();
      const ride = me && me.vehicle !== null ? s.entities.get(me.vehicle) ?? null : null;
      // Neither the tiger nor the office chair has a window, an engine or a radio.
      const onFoot = ride === null || ride.archetype === 'tiger' || ride.archetype === 'officeChair';
      duck(onFoot ? null : ride);
      aim(right, s.camera?.matrixWorld?.elements);
      stats.calm = calm(p.x, p.z, dt);
      const patter = canopyStrength(env.rain);
      const dense = downpour(env.rain);
      stats.stall = bed('stall', STALL_SITES, STALL_RADIUS_M, cookStrength(env.night, env.rain, onFoot), p.x, p.z);
      stats.wind = bed('wind', VIEW_SITES, VIEW_RADIUS_M, windStrength(env.rain) * (WALK_WIND + (1 - WALK_WIND) * stats.calm), p.x, p.z);
      stats.glass = bed('glass', SHELTER_SITES, CANOPY_RADIUS_M, patter, p.x, p.z, dense);
      stats.canvas = bed('canvas', STALL_SITES, CANOPY_RADIUS_M, patter, p.x, p.z, dense);
      buses(p.x, p.z, dt);
      const more = places(p.x, p.z, dt);
      const corner = corners(p.x, p.z, dt);
      const pastime = leisure(p.x, p.z);
      const square = squares(p.x, p.z);
      wanted = more || corner || pastime || square || stats.stall > 0 || stats.wind > 0 || stats.glass > 0 || stats.canvas > 0 || stats.shelter !== null;
    } else nothing();
    run(dt);
    stats.beds = engine?.beds ?? 0;
    stats.state = ctx?.state ?? (noSound ? 'headless' : 'waiting');
  };

  const clear = (): void => {
    engine?.silence();
    rooms?.reset();
    tables = SHELTER_SITES.map((_, i) => numbers(SEED + i * 7919));
    // The first bus of the day may be close: any part of a gap may already have passed.
    for (let i = 0; i < tables.length; i++) dueS[i] = SETTLE_S + tables[i]!() * chimeGap(tables[i]!, Number.NaN, 1);
    // The same for the first train. No train is on its way yet.
    lines = STATIONS.map((_, i) => numbers(SEED + 40009 + i * 7919));
    for (let i = 0; i < lines.length; i++) {
      nextS[i] = lines[i]!() * TRAIN_GAP_S[0];
      passS[i] = TRAIN_PASS_S;
    }
    dice = CHANCE.map((_, i) => numbers(SEED + 80021 + i * 7919));
    for (let i = 0; i < dice.length; i++) {
      waitS[i] = dice[i]!() * SHOT_GAP_S[CHANCE[i]!][1];
      turn[i] = 0;
    }
    callDice = CALLERS.map((_, i) => numbers(SEED + 120011 + i * 7919));
    for (let i = 0; i < CALLERS.length; i++) {
      drawCall(i);
      // Any part of the first pause may already have passed.
      callS[i] = callS[i]! * callDice[i]!();
    }
    idleS = resumeS = lookS = 0;
    covered = wanted = false;
    stats.chimes = 0;
    for (const name of ALL_SHOT_NAMES) stats.shots[name] = 0;
    nothing();
  };

  const dispose = (): void => {
    if (!live) return;
    live = false;
    for (const f of off) f();
    off = [];
    engine?.dispose();
    engine = out = null;
    if (ctx) settle(ctx.close?.());
    ctx = null;
    rooms = null;
    views = null;
    wanted = false;
    nothing();
    stats.open = false;
    stats.beds = 0;
    stats.state = 'disposed';
    if (s.scene?.userData?.campusLifeSfxStats === stats) delete s.scene.userData.campusLifeSfxStats;
  };

  return {
    name: MODULE_NAME,

    async init() {
      dispose();
      live = true;
      awake = options.startImmediately ?? false;
      noSound = false;
      stats.state = 'waiting';
      rooms = s.world && s.places ? new Rooms(s) : null;
      clear();
      if (s.scene?.userData) s.scene.userData.campusLifeSfxStats = stats;
      off.push(settings.on(volumes));

      if (typeof globalThis.addEventListener === 'function') {
        const wake = (): void => {
          awake = true;
          // Some browsers only allow this inside the click itself.
          if (wanted && ctx && ctx.state !== 'running') settle(ctx.resume?.());
        };
        for (const type of ['pointerdown', 'keydown'] as const) {
          globalThis.addEventListener(type, wake, true);
          off.push(() => { globalThis.removeEventListener(type, wake, true); });
        }
      }
      if (typeof document !== 'undefined') {
        // This list follows the page by itself, so a frame only reads its length.
        if (typeof document.getElementsByClassName === 'function') views = document.getElementsByClassName(VIEW_CLASS);
        if (typeof document.addEventListener === 'function') {
          // Frames stop in a hidden tab, so the sound has to stop here. The next frame after it starts again.
          const onVisibility = (): void => {
            if (document.hidden) {
              engine?.setOpen(false);
              rest();
            }
            resumeS = 0;
          };
          document.addEventListener('visibilitychange', onVisibility);
          off.push(() => { document.removeEventListener('visibilitychange', onVisibility); });
        }
      }
    },

    frame: { ui({ frameDt }) { if (live) frame(frameDt); } },
    reset() { if (live) clear(); },
    dispose,
  };
}

export const createModule: ModuleFactory = (s): GameModule => createCampusLifeSfx(s);

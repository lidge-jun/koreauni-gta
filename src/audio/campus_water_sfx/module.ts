/**
 * GameModule 'campus_water_sfx': waterfalls, fountains and streams of the campus, bird calls by day and crickets at night.
 * Register at the end of the list, right after 'anamFmDj', in src/app/modules.ts (patches/w13_campus_water_sfx_wiring.patch).
 *
 * It follows the rules of the sound that is already there: the sliders of ui/settings.ts, the rooms of audio/rooms.ts, and the ducking of
 * campus_ambience. Nothing is heard on the title, in the pause menu, on the map or in the credits. The AudioContext is made after the
 * first click or key, and it rests while nothing is in reach.
 */

import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { settings } from '../../ui/settings.ts';
import type { AnamFmDjStats } from '../anam_fm_dj/module.ts';
import { safeClamp } from '../campus_ambience/safe_audio.ts';
import { computeDuckingState } from '../campus_ambience/zones.ts';
import { radioState } from '../cues.ts';
import { kindOfEngine } from '../engines.ts';
import { Rooms } from '../rooms.ts';
import { numbers } from './buffers.ts';
import { WaterSfxEngine, type WaterAudioContext } from './engine.ts';
import {
  BIRD_PAUSE_S,
  BIRD_RADIUS_M,
  birdAt,
  birdStrength,
  chorusAt,
  cricketStrength,
  falloff,
  flockNear,
  panOf,
  readConditions,
  rightOf,
  WATER_SOURCES,
  waterLevel,
  type Right,
  type Sky,
} from './sites.ts';

export const MODULE_NAME = 'campus_water_sfx';

/** Kept in scene.userData.campusWaterSfxStats. */
export interface CampusWaterSfxStats {
  state: 'waiting' | 'headless' | 'disposed' | AudioContextState;
  /** The game is being played and every input is a number. False means that the output is 0. */
  open: boolean;
  /** 0..1 for each of WATER_SOURCES at the ears, before volume and ducking */
  readonly water: Record<string, number>;
  crickets: number;
  /** id of the flock in reach */
  flock: string | null;
  birdCalls: number;
  duck: number;
  beds: number;
}

export interface CampusWaterSfxOptions {
  /** Makes the AudioContext; null plays without sound. */
  readonly createContext?: () => WaterAudioContext | null;
  /** Does not wait for the first key or click. */
  readonly startImmediately?: boolean;
}

const SEED = 20261225;
/** The context rests after this long without anything to hear, seconds. */
const IDLE_S = 1;
const RESUME_EVERY_S = 1;
/** Pause between two looks at the walls around the player, seconds. */
const LOOK_S = 0.12;
/** Inside a closed car, as in audio/surroundings.ts. */
const CAR = { gain: 0.55, hz: 2600 };
/** While somebody speaks, as in audio/module.ts. */
const TALK_GAIN = 0.65;

const defaultContext = (): WaterAudioContext | null => {
  const Ctor = (globalThis as { AudioContext?: new (o?: AudioContextOptions) => AudioContext }).AudioContext;
  return typeof Ctor === 'function' ? new Ctor({ latencyHint: 'interactive' }) as unknown as WaterAudioContext : null;
};
const settle = (p: Promise<void> | void): void => { void Promise.resolve(p).catch(() => { /* the browser decides when sound may start */ }); };
const pageHidden = (): boolean => typeof document !== 'undefined' && document.hidden === true;

export function createCampusWaterSfx(s: Services, options: CampusWaterSfxOptions = {}): GameModule {
  const stats: CampusWaterSfxStats = {
    state: 'waiting', open: false, water: Object.fromEntries(WATER_SOURCES.map((w) => [w.id, 0])), crickets: 0, flock: null, birdCalls: 0, duck: 1, beds: 0,
  };
  let live = false;
  let off: (() => void)[] = [];
  let ctx: WaterAudioContext | null = null;
  let engine: WaterSfxEngine | null = null;
  let rooms: Rooms | null = null;
  let awake = false;
  let noSound = false;
  /** Something is in reach that should be heard now. */
  let wanted = false;

  let rng = numbers(SEED);
  let birdS = 0;
  let idleS = 0;
  let resumeS = 0;
  let lookS = 0;
  let shut = 0;

  const pause = (): number => BIRD_PAUSE_S[0] + rng() * (BIRD_PAUSE_S[1] - BIRD_PAUSE_S[0]);
  const volumes = (): void => { engine?.setVolumes(settings.now.master, settings.now.ambience); };

  const start = (): void => {
    if (engine || noSound) return;
    let made: WaterAudioContext | null = null;
    try { made = (options.createContext ?? defaultContext)(); } catch { /* the browser has no sound device or no free context */ }
    if (!made) {
      noSound = true;
      return;
    }
    ctx = made;
    engine = new WaterSfxEngine(made, SEED);
    volumes();
  };

  /** Lets the context run while something is wanted, and rest otherwise. */
  const run = (dt: number): void => {
    if (!ctx || !engine) return;
    resumeS = Math.max(0, resumeS - dt);
    if (wanted) {
      idleS = 0;
      if (ctx.state !== 'running' && resumeS <= 0) {
        resumeS = RESUME_EVERY_S;
        settle(ctx.resume?.());
      }
      return;
    }
    idleS += dt;
    if (idleS > IDLE_S && ctx.state === 'running') {
      idleS = 0;
      engine.silence();
      settle(ctx.suspend?.());
    }
  };

  // ---- where the player is

  const player = () => s.entities?.get(s.entities.playerId) ?? null;

  /** 0 under the sky, up to 1 behind closed walls. */
  const walls = (dt: number): number => {
    lookS -= dt;
    if (lookS > 0) return shut;
    lookS = LOOK_S;
    const p = player()?.position ?? s.camera?.position;
    if (!p || !Number.isFinite(p.x + p.y + p.z)) return shut;
    rooms?.update(p, LOOK_S);
    shut = safeClamp(rooms?.shut ?? 0, 0, 1, 0);
    // Places without a room of their own still say what the floor is made of.
    if (shut === 0 && s.world?.ground(p.x, p.z, p.y)?.surface === 'indoor') shut = 1;
    return shut;
  };

  const place = (sky: Sky, dt: number): { gain: number; hz: number } => {
    const me = player();
    const ride = me && me.vehicle !== null ? s.entities.get(me.vehicle) : null;
    const engineKind = ride ? kindOfEngine(ride.archetype) : null;
    const dj = (s.scene?.userData?.anamFmDjStats as AnamFmDjStats | undefined)?.heard === true;
    const radio = radioState.now;
    const duck = computeDuckingState({
      weather: s.environment.weather,
      rain: sky.rain,
      radioStation: dj ? 1 : radio.station,
      radioOnPhone: dj || radio.onPhone,
      inVehicle: ride !== null && ride?.archetype !== 'tiger' && ride?.archetype !== 'officeChair',
      paused: false,
      indoorShut: walls(dt),
    });
    const car = engineKind === 'car' || engineKind === 'diesel';
    return {
      gain: duck.ambienceGain * (car ? CAR.gain : 1) * (s.hud.subtitle ? TALK_GAIN : 1),
      hz: car ? Math.min(CAR.hz, duck.lowpassHz) : duck.lowpassHz,
    };
  };

  // ---- what is heard

  /** Returns true when any water is in reach. */
  const water = (x: number, z: number, right: Right, sky: Sky): boolean => {
    let any = false;
    WATER_SOURCES.forEach((w, i) => {
      const dx = w.x - x;
      const dz = w.z - z;
      const d = Math.hypot(dx, dz);
      const level = waterLevel(w, d, sky);
      stats.water[w.id] = level;
      if (level > 0) any = true;
      engine?.setWater(i, level, panOf(dx, dz, right), falloff(d, w.radius));
    });
    return any;
  };

  const crickets = (x: number, z: number, right: Right, sky: Sky): boolean => {
    const strength = cricketStrength(sky);
    const chorus = strength > 0 ? chorusAt(x, z, right) : { level: 0, pan: 0 };
    stats.crickets = chorus.level * strength;
    engine?.setChorus(stats.crickets, chorus.pan);
    return stats.crickets > 0;
  };

  const birds = (x: number, z: number, right: Right, sky: Sky, dt: number): boolean => {
    const strength = birdStrength(sky);
    const flock = strength > 0 ? flockNear(x, z) : null;
    stats.flock = flock?.id ?? null;
    if (!flock) return false;
    // A resting context stands still in time: calls would pile up and sound together later.
    if (!engine || ctx?.state !== 'running') return true;
    birdS -= dt;
    if (birdS > 0) return true;
    birdS = pause();
    const b = birdAt(flock, rng(), x, z);
    const dx = b.x - x;
    const dz = b.z - z;
    // The height of the flock keeps even the closest bird soft.
    const level = strength * falloff(Math.hypot(dx, dz, flock.height), BIRD_RADIUS_M + flock.height);
    if (engine.call(flock.species, level, panOf(dx, dz, right), rng)) stats.birdCalls++;
    return true;
  };

  const nothing = (): void => {
    for (const w of WATER_SOURCES) stats.water[w.id] = 0;
    stats.crickets = 0;
    stats.flock = null;
  };

  const frame = (frameDt: number): void => {
    const dt = safeClamp(frameDt, 0, 0.1, 0);
    const screen = s.hud?.screen;
    const playing = screen === 'playing' || screen === 'phone' || screen === 'result';
    const sky = readConditions(s.environment);
    const at = s.camera?.position;
    const open = playing && sky !== null && at !== undefined && Number.isFinite(at.x) && Number.isFinite(at.z) && Number.isFinite(frameDt);
    stats.open = open;
    if (open && awake) start();
    engine?.prepare();
    engine?.setOpen(open);
    wanted = false;
    if (open) {
      const { gain, hz } = place(sky, dt);
      stats.duck = gain;
      engine?.setPlace(gain, hz);
      const right = rightOf(s.camera.matrixWorld?.elements);
      const w = water(at.x, at.z, right, sky);
      const c = crickets(at.x, at.z, right, sky);
      const b = birds(at.x, at.z, right, sky, dt);
      wanted = (w || c || b) && settings.now.master > 0 && settings.now.ambience > 0 && !pageHidden();
    } else {
      nothing();
    }
    run(dt);
    stats.beds = engine?.telemetry.beds ?? 0;
    stats.state = ctx?.state ?? (noSound ? 'headless' : 'waiting');
  };

  const clear = (): void => {
    engine?.silence();
    rooms?.reset();
    rng = numbers(SEED);
    birdS = pause();
    idleS = resumeS = lookS = shut = 0;
    wanted = false;
    stats.birdCalls = 0;
    nothing();
  };

  const dispose = (): void => {
    if (!live) return;
    live = false;
    for (const f of off) f();
    off = [];
    engine?.dispose();
    engine = null;
    if (ctx) settle(ctx.close?.());
    ctx = null;
    rooms = null;
    wanted = false;
    nothing();
    stats.open = false;
    stats.beds = 0;
    stats.state = 'disposed';
    if (s.scene?.userData?.campusWaterSfxStats === stats) delete s.scene.userData.campusWaterSfxStats;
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
      if (s.scene?.userData) s.scene.userData.campusWaterSfxStats = stats;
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
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        // Frames stop in a hidden tab. The next frame after it wakes the context again.
        const onVisibility = (): void => {
          if (document.hidden && ctx?.state === 'running') settle(ctx.suspend?.());
          resumeS = 0;
        };
        document.addEventListener('visibilitychange', onVisibility);
        off.push(() => { document.removeEventListener('visibilitychange', onVisibility); });
      }
    },

    frame: { ui({ frameDt }) { if (live) frame(frameDt); } },
    reset() { if (live) clear(); },
    dispose,
  };
}

export const createModule: ModuleFactory = (s): GameModule => createCampusWaterSfx(s);

/**
 * Independent GameModule `campus_ambience` (wired immediately after `audioPolish` in `src/app/modules.ts`).
 *
 * Delivers 0 MB pure Web Audio procedural campus soundscapes:
 * 1. KU Main Hall (-145, -130) & Central Plaza (-30, -36) hourly Westminster bell chime
 * 2. Line 6 Anam Station (Exits 1-4) & Korea Univ. Station (Exits 1-6) 18m proximity marimba chime (25s cooldown)
 * 3. Democracy Plaza (-160, 148) & Chamsari-gil (-410, 425) night (18:30-23:30) dry-weather acoustic guitar busking (38m)
 * 4. Smooth auto-ducking for car/phone radio, rain, pause, and indoor entry.
 *
 * Safe in headless Node environments without `AudioContext`.
 */

import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { settings } from '../../ui/settings.ts';
import { radioState } from '../cues.ts';
import { Rooms } from '../rooms.ts';
import { safeClamp, safeFinite, type CampusAudioContextLike } from './safe_audio.ts';
import { CampusAmbienceEngine } from './synth_engine.ts';
import {
  buildCampusAmbienceAnchors,
  computeClockTowerAudibility,
  computeDuckingState,
  DEFAULT_CAMPUS_AMBIENCE_ANCHORS,
  findNearestBuskingSpot,
  findNearestSubwayExit,
  HourlyChimeTracker,
  isBuskingTime,
  SubwayChimeScheduler,
  type BuskingSpotId,
  type CampusAmbienceAnchors,
  type DuckingReason,
} from './zones.ts';

export const MODULE_NAME = 'campus_ambience';

export interface CampusAmbienceStats {
  state: 'waiting' | 'headless' | 'disposed' | AudioContextState;
  clockChimeCount: number;
  lastChimeHour: number | null;
  clockAudibility: number;
  subwayChimeCount: number;
  nearestSubwayExit: string | null;
  subwayCooldownS: number;
  buskingActive: boolean;
  buskingSpot: BuskingSpotId | null;
  buskingNoteCount: number;
  buskingGain: number;
  ambienceDuckGain: number;
  duckingReason: DuckingReason;
}

export interface CampusAmbienceModuleOptions {
  /** Optional AudioContext factory for deterministic mock Web Audio testing. */
  readonly createContext?: () => CampusAudioContextLike | null;
  /** Initialize Web Audio engine immediately in `init()` instead of waiting for user gesture. */
  readonly startImmediately?: boolean;
  /** Optional override for reading radio state (defaults to `radioState.now`). */
  readonly readRadio?: () => { readonly station: number; readonly onPhone: boolean };
}

function defaultCreateContext(): CampusAudioContextLike | null {
  const Ctor = (globalThis as { AudioContext?: new (opts?: AudioContextOptions) => AudioContext }).AudioContext;
  if (typeof Ctor !== 'function') return null;
  return new Ctor({ latencyHint: 'interactive' }) as unknown as CampusAudioContextLike;
}

export function createCampusAmbienceModule(
  s: Services,
  options: CampusAmbienceModuleOptions = {},
): GameModule {
  const stats: CampusAmbienceStats = {
    state: 'waiting',
    clockChimeCount: 0,
    lastChimeHour: null,
    clockAudibility: 0,
    subwayChimeCount: 0,
    nearestSubwayExit: null,
    subwayCooldownS: 0,
    buskingActive: false,
    buskingSpot: null,
    buskingNoteCount: 0,
    buskingGain: 0,
    ambienceDuckGain: 1,
    duckingReason: 'none',
  };

  const off: (() => void)[] = [];
  const chimeTracker = new HourlyChimeTracker();
  const subwayScheduler = new SubwayChimeScheduler();

  let anchors: CampusAmbienceAnchors = DEFAULT_CAMPUS_AMBIENCE_ANCHORS;
  let rooms: Rooms | null = null;
  let ctx: CampusAudioContextLike | null = null;
  let engine: CampusAmbienceEngine | null = null;
  let ownsContext = false;
  let disposed = false;

  const readRadio = options.readRadio ?? (() => radioState.now);

  const applyVolumes = (): void => {
    if (!engine) return;
    const v = settings.now;
    engine.setVolumes(v.master, v.ambience);
  };

  const startEngine = (): void => {
    if (disposed) return;
    if (ctx && engine) {
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        const hidden = typeof document !== 'undefined' && document.hidden;
        if (!hidden) void Promise.resolve(ctx.resume()).catch(() => {});
      }
      stats.state = ctx.state ?? 'running';
      return;
    }
    const created = options.createContext ? options.createContext() : defaultCreateContext();
    if (!created) {
      stats.state = 'headless';
      return;
    }
    ctx = created;
    ownsContext = true;
    engine = new CampusAmbienceEngine(ctx, 20260707);
    applyVolumes();
    if (typeof ctx.resume === 'function') {
      void Promise.resolve(ctx.resume()).catch(() => {});
    }
    stats.state = ctx.state ?? 'running';
  };

  const readPlayerPos = (): { x: number; y: number; z: number } => {
    const me = s.entities?.get(s.entities.playerId)?.position;
    if (me && Number.isFinite(me.x) && Number.isFinite(me.y) && Number.isFinite(me.z)) {
      return { x: me.x, y: me.y, z: me.z };
    }
    const cam = s.camera?.position;
    if (cam && Number.isFinite(cam.x) && Number.isFinite(cam.y) && Number.isFinite(cam.z)) {
      return { x: cam.x, y: cam.y, z: cam.z };
    }
    return { x: 0, y: 0, z: 0 };
  };

  const readListenerPos = (): { x: number; y: number; z: number } => {
    return readPlayerPos();
  };

  const isPlayerInRadioVehicle = (): boolean => {
    const me = s.entities?.get(s.entities.playerId);
    if (!me || me.vehicle === null) return false;
    const veh = s.entities.get(me.vehicle);
    if (veh && (veh.archetype === 'tiger' || veh.archetype === 'officeChair')) return false;
    return true;
  };

  return {
    name: MODULE_NAME,

    async init() {
      disposed = false;
      anchors = buildCampusAmbienceAnchors(s.world);
      rooms = s.world && s.places ? new Rooms(s) : null;

      if (s.scene?.userData) {
        s.scene.userData.campusAmbienceStats = stats;
      }

      off.push(
        settings.on(() => {
          applyVolumes();
        }),
      );

      if (options.startImmediately) {
        startEngine();
      } else if (typeof globalThis.addEventListener === 'function') {
        const wake = (): void => { startEngine(); };
        for (const ev of ['pointerdown', 'keydown'] as const) {
          globalThis.addEventListener(ev, wake, true);
        }
        off.push(() => {
          for (const ev of ['pointerdown', 'keydown'] as const) {
            globalThis.removeEventListener(ev, wake, true);
          }
        });
      } else {
        stats.state = 'headless';
      }

      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        const onVis = (): void => {
          if (!ctx || disposed) return;
          if (document.hidden) {
            if (typeof ctx.suspend === 'function') void Promise.resolve(ctx.suspend()).catch(() => {});
          } else if (typeof ctx.resume === 'function') {
            void Promise.resolve(ctx.resume()).catch(() => {});
          }
        };
        document.addEventListener('visibilitychange', onVis);
        off.push(() => { document.removeEventListener('visibilitychange', onVis); });
      }
    },

    frame: {
      ui({ frameDt }) {
        if (disposed) return;
        const dt = safeClamp(frameDt, 0, 0.1, 0);

        const playerPos = readPlayerPos();
        const listenerPos = readListenerPos();
        const inVehicle = isPlayerInRadioVehicle();

        // Indoor detection via Rooms + ground surface fallback
        let indoorShut = 0;
        if (rooms && Number.isFinite(playerPos.x) && Number.isFinite(playerPos.y) && Number.isFinite(playerPos.z)) {
          rooms.update(playerPos, dt);
          indoorShut = safeClamp(rooms.shut, 0, 1, 0);
        }
        if (indoorShut === 0 && s.world?.ground && Number.isFinite(playerPos.x) && Number.isFinite(playerPos.z)) {
          const g = s.world.ground(playerPos.x, playerPos.z, safeFinite(playerPos.y, 0));
          if (g?.surface === 'indoor') indoorShut = 1;
        }

        const screen = s.hud?.screen ?? 'playing';
        const paused = screen === 'paused' || screen === 'title' || screen === 'credits' || screen === 'map';
        const radio = readRadio();

        const duck = computeDuckingState({
          weather: s.environment?.weather ?? 'clear',
          rain: s.environment?.rain ?? 0,
          radioStation: radio?.station ?? 0,
          radioOnPhone: Boolean(radio?.onPhone),
          inVehicle,
          paused,
          indoorShut,
        });

        engine?.applyDucking(duck);

        // 1) KU Main Hall & Central Plaza hourly Westminster bell tower chime
        const clockMinutes = s.environment?.clockMinutes ?? NaN;
        const clockAudibility = computeClockTowerAudibility(listenerPos.x, listenerPos.z, anchors.clockTowers);
        const sharpHour = chimeTracker.update(clockMinutes);

        if (sharpHour !== null && duck.allowTriggers && clockAudibility > 0.01) {
          if (engine) {
            if (engine.playClockChime(sharpHour, clockAudibility)) {
              stats.clockChimeCount = engine.telemetry.clockChimeCount;
              stats.lastChimeHour = sharpHour;
            }
          } else {
            stats.clockChimeCount++;
            stats.lastChimeHour = sharpHour;
          }
        }

        // 2) Line 6 Anam / Korea Univ. Station 18m exit proximity chime (25s cooldown)
        const nearbyExit = findNearestSubwayExit(playerPos.x, playerPos.z, anchors.subwayExits);
        const triggeredExit = subwayScheduler.update(nearbyExit, dt, duck.allowTriggers);
        if (triggeredExit) {
          if (engine) {
            if (engine.playSubwayChime(triggeredExit.exit.station, triggeredExit.exit.exitNumber, triggeredExit.proximity)) {
              stats.subwayChimeCount = engine.telemetry.subwayChimeCount;
            }
          } else {
            stats.subwayChimeCount++;
          }
        }

        // 3) Democracy Plaza & Chamsari-gil night (18:30-23:30) dry-weather acoustic guitar busking (38m)
        const buskingSpot = findNearestBuskingSpot(playerPos.x, playerPos.z, anchors.buskingSpots);
        const buskingActive =
          Boolean(buskingSpot) &&
          isBuskingTime(clockMinutes) &&
          duck.allowBusking;
        const effectiveBuskingGain = buskingActive && buskingSpot
          ? safeClamp(buskingSpot.proximity * duck.buskingGain, 0, 1, 0)
          : 0;

        if (engine) {
          engine.updateBusking(buskingActive, effectiveBuskingGain, dt, buskingSpot?.spot.id ?? null);
          stats.buskingNoteCount = engine.telemetry.buskingNoteCount;
        }

        // Sync telemetry stats
        stats.state = disposed ? 'disposed' : (ctx?.state ?? (engine ? 'running' : 'headless'));
        stats.clockAudibility = clockAudibility;
        stats.nearestSubwayExit = nearbyExit?.exit.id ?? null;
        stats.subwayCooldownS = subwayScheduler.cooldownS;
        stats.buskingActive = buskingActive;
        stats.buskingSpot = buskingActive && buskingSpot ? buskingSpot.spot.id : null;
        stats.buskingGain = engine ? engine.telemetry.buskingDuckGain : effectiveBuskingGain;
        stats.ambienceDuckGain = engine ? engine.telemetry.ambienceDuckGain : duck.ambienceGain;
        stats.duckingReason = duck.reason;
      },
    },

    reset() {
      chimeTracker.reset();
      subwayScheduler.reset();
      rooms?.reset();
      engine?.reset();
      stats.lastChimeHour = null;
      stats.nearestSubwayExit = null;
      stats.subwayCooldownS = 0;
      stats.buskingActive = false;
      stats.buskingSpot = null;
      stats.buskingGain = 0;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      for (const unsub of off.splice(0, off.length)) {
        try { unsub(); } catch { /* noop */ }
      }
      if (engine) {
        engine.dispose();
        engine = null;
      }
      if (ctx && ownsContext && typeof ctx.close === 'function') {
        void Promise.resolve(ctx.close()).catch(() => {});
      }
      ctx = null;
      ownsContext = false;
      rooms = null;
      stats.buskingActive = false;
      stats.buskingSpot = null;
      stats.buskingGain = 0;
      stats.state = 'disposed';
    },
  };
}

export const createModule: ModuleFactory = (s): GameModule => createCampusAmbienceModule(s);

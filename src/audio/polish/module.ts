/**
 * Independent GameModule `audio_polish` (registered right after `audio`).
 * Provides Web Audio synthesized Anam spatial soundscapes, hourly KU clock tower chimes,
 * surface/weather footstep detail, impact sub-bass punch + auto ducking, and strict NaN safety.
 */

import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { settings } from '../../ui/settings.ts';
import { ACOUSTICS, Rooms } from '../rooms.ts';
import { safeClamp, safeFinite } from './safe_param.ts';
import { AudioPolishEngine, type PolishAudioContextLike, type PolishEngineTelemetry } from './synth_engine.ts';
import {
  buildAnamAnchors,
  ClockChimeTracker,
  computeSoundscapeMix,
  DEFAULT_ANAM_ANCHORS,
  type AnamAnchors,
  type SoundscapeMix,
} from './zones.ts';

export interface AudioPolishStats {
  state: 'waiting' | 'disposed' | AudioContextState;
  subwayStation: 'anam' | 'korea_univ' | null;
  subwayRumble: number;
  pochaSizzle: number;
  alleyMurmur: number;
  clockTowerAudibility: number;
  hospitalErProximity: number;
  indoorShut: number;
  indoorCutoffHz: number;
  chimeCount: number;
  sirenCount: number;
  punchCount: number;
  lastFootstep: string | null;
}

export interface PolishModuleOptions {
  /** Custom AudioContext factory (for deterministic headless unit testing). */
  readonly createContext?: () => PolishAudioContextLike;
  /** Start synth engine immediately in init() instead of waiting for DOM pointerdown/keydown. */
  readonly startImmediately?: boolean;
}

function defaultCreateContext(): PolishAudioContextLike | null {
  const Ctor = (globalThis as { AudioContext?: new (opts?: AudioContextOptions) => AudioContext }).AudioContext;
  if (typeof Ctor !== 'function') return null;
  return new Ctor({ latencyHint: 'interactive' }) as unknown as PolishAudioContextLike;
}

export function createPolishModule(s: Services, options: PolishModuleOptions = {}): GameModule {
  const stats: AudioPolishStats = {
    state: 'waiting',
    subwayStation: null,
    subwayRumble: 0,
    pochaSizzle: 0,
    alleyMurmur: 0,
    clockTowerAudibility: 0,
    hospitalErProximity: 0,
    indoorShut: 0,
    indoorCutoffHz: 18000,
    chimeCount: 0,
    sirenCount: 0,
    punchCount: 0,
    lastFootstep: null,
  };

  const off: (() => void)[] = [];
  const chimeTracker = new ClockChimeTracker();
  let anchors: AnamAnchors = DEFAULT_ANAM_ANCHORS;
  let rooms: Rooms | null = null;
  let ctx: PolishAudioContextLike | null = null;
  let engine: AudioPolishEngine | null = null;
  let ownsContext = false;
  let disposed = false;
  let elapsedS = 0;
  let lastMix: SoundscapeMix | null = null;

  const applyVolumes = (): void => {
    if (!engine) return;
    const v = settings.now;
    engine.setVolumes(v.master, v.ambience, v.effects);
  };

  const startEngine = (): void => {
    if (disposed) return;
    if (ctx && engine) {
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        const hidden = typeof document !== 'undefined' && document.hidden;
        if (!hidden) void Promise.resolve(ctx.resume()).catch(() => {});
      }
      return;
    }
    const created = options.createContext ? options.createContext() : defaultCreateContext();
    if (!created) return;
    ctx = created;
    ownsContext = true;
    engine = new AudioPolishEngine(ctx, 20261225);
    applyVolumes();
    if (typeof ctx.resume === 'function') {
      void Promise.resolve(ctx.resume()).catch(() => {});
    }
    stats.state = ctx.state ?? 'running';
  };

  const readListenerPos = (): { x: number; y: number; z: number } => {
    const cam = s.camera?.position;
    if (cam && Number.isFinite(cam.x) && Number.isFinite(cam.y) && Number.isFinite(cam.z)) {
      return { x: cam.x, y: cam.y, z: cam.z };
    }
    const me = s.entities?.get(s.entities.playerId)?.position;
    if (me && Number.isFinite(me.x) && Number.isFinite(me.y) && Number.isFinite(me.z)) {
      return { x: me.x, y: me.y, z: me.z };
    }
    return { x: 0, y: 0, z: 0 };
  };

  const syncStats = (mix: SoundscapeMix, tel: PolishEngineTelemetry | null): void => {
    stats.state = disposed ? 'disposed' : (ctx?.state ?? (engine ? 'running' : 'waiting'));
    stats.subwayStation = mix.subwayStation;
    stats.subwayRumble = mix.subwayRumble;
    stats.pochaSizzle = mix.pochaSizzle;
    stats.alleyMurmur = mix.alleyMurmur;
    stats.clockTowerAudibility = mix.clockTowerAudibility;
    stats.hospitalErProximity = mix.hospitalErProximity;
    stats.indoorShut = mix.indoor.shut;
    stats.indoorCutoffHz = mix.indoor.cutoffHz;
    if (tel) {
      stats.chimeCount = tel.chimeCount;
      stats.sirenCount = tel.sirenCount;
      stats.punchCount = tel.punchCount;
      stats.lastFootstep = tel.lastFootstep;
    }
  };

  return {
    name: 'audio_polish',
    async init() {
      disposed = false;
      anchors = buildAnamAnchors(s.world);
      rooms = new Rooms(s);
      if (s.scene?.userData) {
        s.scene.userData.audioPolishStats = stats;
      }

      off.push(
        settings.on(() => {
          applyVolumes();
        }),
        s.events.on('footstep', ({ id, surface, speed }) => {
          if (disposed || !engine) return;
          const pos = s.entities.get(id)?.position;
          const isPlayer = id === s.entities.playerId;
          const room = pos && rooms && surface !== 'ice' && surface !== 'water' ? rooms.at(pos) : null;
          const indoorFloor = room ? ACOUSTICS[room.zone].step : surface === 'indoor' ? 'indoor' : null;
          const leafProx = lastMix?.campusLeafProximity ?? 0;
          engine.triggerFootstep({
            surface,
            speed,
            wetness: s.environment.wetness,
            rain: s.environment.rain,
            indoorFloor,
            campusLeafProximity: leafProx,
            isPlayer,
          });
          if (lastMix) syncStats(lastMix, engine.telemetry);
        }),
        s.events.on('vehicle.collided', ({ vehicle, impulse }) => {
          if (disposed || !engine) return;
          const me = s.entities.get(s.entities.playerId);
          const isPlayer = me?.vehicle === vehicle;
          engine.triggerImpact({ kind: 'vehicle', magnitude: impulse, isPlayer });
          if (lastMix) syncStats(lastMix, engine.telemetry);
        }),
        s.events.on('entity.damaged', ({ target, source, amount, cause }) => {
          if (disposed || !engine || cause === 'vehicle') return;
          const isPlayer = target === s.entities.playerId || source === s.entities.playerId;
          engine.triggerImpact({ kind: cause, magnitude: amount, isPlayer });
          if (lastMix) syncStats(lastMix, engine.telemetry);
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
        elapsedS += dt;

        const pos = readListenerPos();
        const mePos = s.entities.get(s.entities.playerId)?.position ?? pos;
        let indoorShut = 0;
        if (rooms && Number.isFinite(mePos.x) && Number.isFinite(mePos.y) && Number.isFinite(mePos.z)) {
          rooms.update(mePos, dt);
          indoorShut = safeClamp(rooms.shut, 0, 1, 0);
        }
        if (indoorShut === 0 && Number.isFinite(mePos.x) && Number.isFinite(mePos.z)) {
          const g = s.world.ground(mePos.x, mePos.z, safeFinite(mePos.y, 0));
          if (g?.surface === 'indoor') indoorShut = 1;
        }

        const mix = computeSoundscapeMix(
          {
            x: pos.x,
            y: pos.y,
            z: pos.z,
            clockMinutes: s.environment.clockMinutes,
            rain: s.environment.rain,
            wetness: s.environment.wetness,
            indoorShut,
            timeS: elapsedS,
          },
          anchors,
        );
        lastMix = mix;

        const sharpHour = chimeTracker.update(s.environment.clockMinutes);

        if (engine) {
          const h = s.hud;
          const pausedOrMap = h.screen === 'paused' || h.screen === 'map';
          const talking = h.subtitle !== null && h.screen === 'playing';
          const hudScale = pausedOrMap ? 0.25 : talking ? 0.65 : 1;

          engine.update(mix, dt, hudScale);

          if (sharpHour !== null && mix.clockTowerAudibility > 0.02) {
            engine.triggerClockChime(sharpHour, mix.clockTowerAudibility, mix.indoor.shut);
          }
        }

        syncStats(mix, engine?.telemetry ?? null);
      },
    },

    reset() {
      chimeTracker.reset();
      rooms?.reset();
      elapsedS = 0;
      lastMix = null;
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
      lastMix = null;
      stats.state = 'disposed';
    },
  };
}

export const createModule: ModuleFactory = (s): GameModule => createPolishModule(s);

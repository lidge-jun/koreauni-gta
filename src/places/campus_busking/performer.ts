/**
 * Brings the music of 'campus_busking' into the game: who plays, how far away the player is, and what the band gives way to.
 * Without Web Audio everything runs on silently.
 */
import { computeClockTowerAudibility } from '../../audio/campus_ambience/zones.ts';
import { safeClamp } from '../../audio/campus_ambience/safe_audio.ts';
import { radioState } from '../../audio/cues.ts';
import { kindOfEngine } from '../../audio/engines.ts';
import { Rooms } from '../../audio/rooms.ts';
import type { Services } from '../../contracts/loop.ts';
import { settings } from '../../ui/settings.ts';
import { ANSWER_DELAY_S, chimeFalloff, CHIME_SOURCES, HourTracker, nearestSource, pealOf } from '../campus_clocks/chime.ts';
import { AUDIBLE_M, ENCORE_S, falloff, isPerforming, nearestSite } from './sites.ts';
import type { BuskingSite, BuskingSiteId } from './sites.ts';
import { BuskingBand } from './synth.ts';
import type { BuskingAudioContext } from './synth.ts';

export interface PerformerOptions {
  /** Makes the AudioContext; null plays without sound. */
  readonly createContext?: () => BuskingAudioContext | null;
  /** Does not wait for the first key or click. */
  readonly startImmediately?: boolean;
}
export interface PerformerStats {
  state: 'waiting' | 'headless' | 'disposed' | AudioContextState;
  /** The stage that can be heard, whether or not there is a sound device. */
  activeId: BuskingSiteId | null;
  /** 0..1 at the ears by distance and walls, before yielding and the volume sliders. */
  level: number;
  pan: number;
  /** 1 in peace, less while something more important sounds. */
  giving: number;
  /** Seconds left of the encore. */
  encoreS: number;
}

/** What the music keeps while each of these is going on. */
export const YIELD = { pursuit: 0.25, bells: 0.35, radio: 0.2, talk: 0.65, car: 0.55 } as const;
/** The last bell of a peal has mostly faded after this many seconds. */
const BELL_TAIL_S = 2.5;
const LOOK_S = 0.12;
/** The context rests after this long without music. Seconds. */
const IDLE_S = 3;

const defaultContext = (): BuskingAudioContext | null => {
  const Ctor = (globalThis as { AudioContext?: new (o?: AudioContextOptions) => AudioContext }).AudioContext;
  return typeof Ctor === 'function' ? new Ctor({ latencyHint: 'interactive' }) as unknown as BuskingAudioContext : null;
};
const settle = (p: Promise<void> | void): void => { void Promise.resolve(p).catch(() => { /* the browser decides when sound may start */ }); };
const pageHidden = (): boolean => typeof document !== 'undefined' && document.hidden === true;

export class BuskingPerformer {
  readonly stats: PerformerStats = { state: 'waiting', activeId: null, level: 0, pan: 0, giving: 1, encoreS: 0 };
  /** A line that this module has put on the screen itself does not count as talk. */
  ownLine: string | null = null;
  readonly #s: Services;
  readonly #options: PerformerOptions;
  readonly #hours = new HourTracker();
  readonly #rooms: Rooms | null;
  #off: (() => void)[] = [];
  #ctx: BuskingAudioContext | null = null;
  #band: BuskingBand | null = null;
  #awake: boolean;
  #noSound = false;
  #disposed = false;
  #bellS = 0;
  #lookS = 0;
  #shut = 0;
  #idleS = 0;

  constructor(s: Services, options: PerformerOptions = {}) {
    this.#s = s;
    this.#options = options;
    this.#awake = options.startImmediately ?? false;
    this.#rooms = s.world && s.places ? new Rooms(s) : null;
    this.#off.push(settings.on(() => { this.#volumes(); }));
    if (typeof globalThis.addEventListener === 'function') {
      const wake = (): void => { this.#awake = true; };
      for (const type of ['pointerdown', 'keydown'] as const) {
        globalThis.addEventListener(type, wake, true);
        this.#off.push(() => { globalThis.removeEventListener(type, wake, true); });
      }
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      // Frames stop in a hidden tab, so the music has to stop here.
      const onVisibility = (): void => { if (document.hidden) this.#rest(); };
      document.addEventListener('visibilitychange', onVisibility);
      this.#off.push(() => { document.removeEventListener('visibilitychange', onVisibility); });
    }
  }

  get band(): BuskingBand | null { return this.#band; }
  #volumes(): void { this.#band?.setVolumes(settings.now.master, settings.now.ambience); }

  #start(): void {
    if (this.#band || this.#noSound) return;
    try {
      this.#ctx = (this.#options.createContext ?? defaultContext)();
      if (this.#ctx) this.#band = new BuskingBand(this.#ctx);
    } catch { /* no sound device or no free context */ }
    this.#noSound = this.#band === null;
    this.#volumes();
  }

  #rest(): void {
    this.#band?.play(null);
    this.#band?.silence();
    this.#idleS = 0;
    if (this.#ctx?.state === 'running') settle(this.#ctx.suspend?.());
  }

  /** 0 under the sky, up to 1 behind closed walls. */
  #walls(x: number, y: number, z: number, dt: number): number {
    this.#lookS -= dt;
    if (this.#lookS > 0) return this.#shut;
    this.#lookS = LOOK_S;
    this.#rooms?.update({ x, y, z }, LOOK_S);
    this.#shut = safeClamp(this.#rooms?.shut ?? 0, 0, 1, 0);
    if (this.#shut === 0 && this.#s.world?.ground(x, z, y)?.surface === 'indoor') this.#shut = 1;
    return this.#shut;
  }

  /** Real seconds for which the bells of this hour can be heard here. */
  #pealS(hour: number, x: number, z: number): number {
    const others = computeClockTowerAudibility(x, z) > 0.01;
    const near = nearestSource(x, z);
    const own = near >= 0 && chimeFalloff(Math.hypot(CHIME_SOURCES[near].x - x, CHIME_SOURCES[near].z - z)) > 0.02;
    if (!own) return others ? ANSWER_DELAY_S : 0;
    const peal = pealOf(hour);
    return (others ? ANSWER_DELAY_S : 0) + peal[peal.length - 1].at + BELL_TAIL_S;
  }

  /** What is left of the music while something more important sounds. */
  #give(car: boolean): number {
    const { sim, hud, scene } = this.#s;
    const state = sim?.pursuit?.state;
    let v = state === 'chasing' || state === 'searching' || (hud?.warning ?? 0) > 0 ? YIELD.pursuit : 1;
    if (this.#bellS > 0) v = Math.min(v, YIELD.bells);
    const radio = radioState.now;
    const dj = (scene?.userData?.anamFmDjStats as { heard?: boolean } | undefined)?.heard === true;
    if (dj || (radio.station !== 0 && (radio.onPhone || car))) v = Math.min(v, YIELD.radio);
    if (hud?.subtitle && hud.subtitle.text !== this.ownLine) v *= YIELD.talk;
    return car ? v * YIELD.car : v;
  }

  /** Once per frame. dt: real seconds. */
  update(frameDt: number): void {
    if (this.#disposed) return;
    const dt = safeClamp(frameDt, 0, 0.1, 0);
    const { stats } = this;
    const { hud, environment, entities, camera } = this.#s;
    const open = (hud?.screen === 'playing' || hud?.screen === 'phone' || hud?.screen === 'result') && !pageHidden();
    stats.encoreS = Math.max(0, stats.encoreS - dt);
    this.#bellS = Math.max(0, this.#bellS - dt);
    const me = entities?.get(entities.playerId) ?? null;
    const at = me?.position ?? camera?.position;
    const hour = this.#hours.update(environment?.clockMinutes ?? Number.NaN, dt);
    if (hour !== null && at) this.#bellS = this.#pealS(hour, at.x, at.z);

    const site = open && at && isPerforming(environment) ? nearestSite(at, AUDIBLE_M) : null;
    let level = 0;
    if (site && at) {
      level = this.#hear(site, at, dt);
      const ride = me && me.vehicle !== null ? entities.get(me.vehicle) : null;
      const engine = ride ? kindOfEngine(ride.archetype) : null;
      stats.giving = this.#give(engine === 'car' || engine === 'diesel');
    }
    stats.level = level;
    stats.activeId = level > 0 ? site!.id : null;
    if (stats.activeId === null) stats.encoreS = 0;
    this.#sound(open, dt);
    stats.state = this.#ctx?.state ?? (this.#noSound ? 'headless' : 'waiting');
  }

  /** Level and side of a stage for the listener. */
  #hear(site: BuskingSite, at: Readonly<{ x: number; y: number; z: number }>, dt: number): number {
    const dx = site.x - at.x;
    const dz = site.z - at.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    const m = this.#s.camera?.matrixWorld?.elements;
    const right = m ? Math.sqrt(m[0] * m[0] + m[2] * m[2]) : 0;
    const side = m && right > 1e-6 ? (dx * m[0] + dz * m[2]) / (right * Math.max(5, d)) : 0;
    this.stats.pan = safeClamp(side * 0.7, -0.7, 0.7, 0);
    // Even beside an open door the walls count as more than half shut, so every room is silent.
    return safeClamp(falloff(d) * Math.max(0, 1 - 2.5 * this.#walls(at.x, at.y, at.z, dt)), 0, 1, 0);
  }

  #sound(open: boolean, dt: number): void {
    const { stats } = this;
    if (stats.activeId !== null && this.#awake) this.#start();
    const band = this.#band;
    if (!band) return;
    band.setOpen(open && stats.activeId !== null);
    band.setPlace(stats.level, stats.pan, 1800 + 5200 * stats.level, stats.giving);
    if (stats.activeId !== null) {
      this.#idleS = 0;
      if (this.#ctx!.state === 'suspended') settle(this.#ctx!.resume?.());
      band.play(stats.activeId);
      band.update();
      return;
    }
    band.play(null);
    if (this.#ctx!.state !== 'running') return;
    band.update();
    this.#idleS += dt;
    if (this.#idleS > IDLE_S) this.#rest();
  }

  /** The stage in reach plays livelier for ENCORE_S. */
  encore(): void {
    if (this.#disposed || this.stats.activeId === null) return;
    this.stats.encoreS = ENCORE_S;
    this.#band?.startEncore();
  }
  applaud(): void {
    if (!this.#disposed && this.stats.activeId !== null) this.#band?.applaud();
  }

  reset(): void {
    this.#hours.reset();
    this.#rooms?.reset();
    this.#rest();
    this.#bellS = this.#lookS = this.#shut = 0;
    this.ownLine = null;
    Object.assign(this.stats, { activeId: null, level: 0, pan: 0, giving: 1, encoreS: 0 });
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const f of this.#off) f();
    this.#off = [];
    this.#band?.dispose();
    this.#band = null;
    if (this.#ctx) settle(this.#ctx.close?.());
    this.#ctx = null;
    Object.assign(this.stats, { state: 'disposed', activeId: null, level: 0, encoreS: 0 });
  }
}

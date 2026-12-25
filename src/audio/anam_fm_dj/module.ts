/**
 * GameModule 'anam_fm_dj': three radio stations around Korea University, played by the synthesizer in synth.ts, with a host who knows the
 * hour, the weather, the place and what the player has done around it.
 *
 * Cars play the last station by themselves. On foot the radio is silent until the player puts in earphones.
 *   in a car   [ and ] change the station, 0 switches off and on
 *   on foot    ] puts the earphones in and out, [ changes the station while they are in, 0 works like ]
 *
 * src/audio has an older radio on R (radioState). Only one of the two is heard: this module sets the older one to station 0, and steps
 * back as soon as the player picks a station there.
 */

import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { settings } from '../../ui/settings.ts';
import { safeClamp, type CampusAudioContextLike } from '../campus_ambience/safe_audio.ts';
import { HourlyChimeTracker } from '../campus_ambience/zones.ts';
import { cue, radioState } from '../cues.ts';
import { kindOfEngine } from '../engines.ts';
import { OnAirCard, type CardText } from './card.ts';
import { channelOf, DEFAULT_CHANNEL, stepChannel, type ChannelId } from './channels.ts';
import { clockOf, dayPartOf, skyOf, zoneAt, type DayPart, type Sky, type ZoneId } from './context.ts';
import { FeatLog } from './feats.ts';
import { hourLine, LinePicker, TalkTimer, type Moment } from './lines.ts';
import { noteGames, progressOf, readChoice, storedProgress, writeChoice, type Power } from './memory.ts';
import { spotsAt } from './spots.ts';
import { RadioSynth } from './synth.ts';

export const MODULE_NAME = 'anam_fm_dj';

export type RadioMode = 'car' | 'foot';

/** Kept in scene.userData.anamFmDjStats, and in window.__anamFmDj for parts that do not know the scene. */
export interface AnamFmDjStats {
  state: 'waiting' | 'headless' | 'disposed' | AudioContextState;
  channel: ChannelId;
  frequency: string;
  station: string;
  mode: RadioMode;
  /** Switch of the car radio. */
  power: Power;
  earphones: boolean;
  /** The player has chosen to hear this radio here. */
  onAir: boolean;
  /** It is really heard; false during a pursuit, a timed task and on the title. */
  heard: boolean;
  part: DayPart;
  sky: Sky;
  zone: ZoneId | null;
  talks: number;
  lastLine: string | null;
  lastText: string | null;
  cooldownS: number;
}

declare global {
  interface Window {
    __anamFmDj?: Readonly<AnamFmDjStats>;
  }
}

export interface AnamFmDjOptions {
  /** Makes the AudioContext; null plays without sound. */
  readonly createContext?: () => CampusAudioContextLike | null;
  /** Does not wait for the first key or click. */
  readonly startImmediately?: boolean;
}

/** Silence after a subtitle, so that a conversation is not cut in two. */
const AFTER_SUBTITLE_S = 2;
/** Pause before the host tries again when the place for the card was taken. */
const RETRY_S = 1;
/** An hour that could not be announced within this time is old news. */
const HOUR_NEWS_S = 15;
const RESUME_EVERY_S = 1;
const IDLE_S = 1;
/** Colours the scene only, so game randomness stays the same with and without radio. */
const SEED = 19050505;

const numbers = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return a / 4294967296;
  };
};

const defaultContext = (): CampusAudioContextLike | null => {
  const Ctor = (globalThis as { AudioContext?: new (o?: AudioContextOptions) => AudioContext }).AudioContext;
  return typeof Ctor === 'function' ? new Ctor({ latencyHint: 'interactive' }) as unknown as CampusAudioContextLike : null;
};

const isTyping = (target: EventTarget | null | undefined): boolean => {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null | undefined;
  return el?.isContentEditable === true || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el?.tagName ?? '');
};

/** Drawers, camera views and conversations that are open while hud.screen still says 'playing'. */
const OPEN_MODALS = '#ui.pa-photo-active, .ui.shooting, .pa-drawer.on, .ccx-panel, .ni-root:not([hidden]) .ni-card:not([hidden])';
const modalOpen = (): boolean =>
  typeof document !== 'undefined' && typeof document.querySelector === 'function' && document.querySelector(OPEN_MODALS) !== null;

const pageHidden = (): boolean => typeof document !== 'undefined' && document.hidden === true;

const settle = (p: Promise<void> | void): void => { void Promise.resolve(p).catch(() => { /* the browser decides when sound may start */ }); };

export function createAnamFmDj(s: Services, options: AnamFmDjOptions = {}): GameModule {
  noteGames();
  const stats: AnamFmDjStats = {
    state: 'waiting', channel: DEFAULT_CHANNEL, frequency: '', station: '', mode: 'foot', power: 'on', earphones: false,
    onAir: false, heard: false, part: 'morning', sky: 'clear', zone: null, talks: 0, lastLine: null, lastText: null, cooldownS: 0,
  };
  const rng = numbers(SEED);
  const card = new OnAirCard();
  const picker = new LinePicker(rng);
  const timer = new TalkTimer(rng);
  const hours = new HourlyChimeTracker();
  const feats = new FeatLog();

  let live = false;
  let off: (() => void)[] = [];
  let ctx: CampusAudioContextLike | null = null;
  let synth: RadioSynth | null = null;
  let awake = false;
  let noSound = false;

  let channel: ChannelId = DEFAULT_CHANNEL;
  let power: Power = 'on';
  let earphones = false;
  let mode: RadioMode = 'foot';
  let wasOnAir = false;
  /** The next station starts with a turn of the dial and its call sign. */
  let ident = false;

  let bound: Record<string, number> | null = null;
  /** The stored save, read once. The running game replaces it with its first tick. */
  let stored: Record<string, number> | null = null;
  let chosen = false;
  /** The older radio is off because of this module, not because of the player. */
  let parked = false;
  let settingBase = false;

  let sky: Sky = 'clear';
  let rainNews = false;
  let hourNews: { hour: number; leftS: number } | null = null;
  let subtitleS = 0;
  let retryS = 0;
  let resumeS = 0;
  let idleS = 0;

  // ---- the older radio

  const setBase = (next: Parameters<typeof radioState.set>[0]): void => {
    settingBase = true;
    try { radioState.set(next); } finally { settingBase = false; }
  };
  const park = (): void => {
    const now = radioState.now;
    if (now.station === 0 && !now.onPhone) return;
    parked = true;
    setBase({ station: 0, onPhone: false, song: null });
  };
  const baseHeard = (): boolean => {
    const now = radioState.now;
    return now.station !== 0 && (mode === 'car' || now.onPhone);
  };

  // ---- what the player wants

  const readMode = (): RadioMode => {
    const me = s.entities?.get(s.entities.playerId);
    const ride = me && me.vehicle !== null ? s.entities.get(me.vehicle) : null;
    const engine = ride ? kindOfEngine(ride.archetype) : null;
    return engine !== null && engine !== 'electric' ? 'car' : 'foot';
  };
  const wanted = (): boolean => (mode === 'car' ? power === 'on' : earphones);
  const onAir = (): boolean => wanted() && !baseHeard();
  /** Getting in starts this radio, unless the player listens to the older one on the phone. */
  const seat = (): void => {
    const before = mode;
    mode = readMode();
    if (mode === 'car' && before === 'foot' && power === 'on' && !radioState.now.onPhone) park();
  };

  const remember = (): void => {
    chosen = true;
    if (bound) writeChoice(bound, { channel, power });
  };
  /** The saved game is there from its first tick, and another one after a restart. */
  const bind = (): void => {
    const progress = progressOf(s);
    if (progress === bound) return;
    bound = progress;
    feats.reset();
    feats.look(bound ?? stored);
    if (!progress) return;
    const saved = readChoice(progress);
    if (saved) {
      channel = saved.channel;
      power = saved.power;
    } else if (chosen) {
      writeChoice(progress, { channel, power });
    }
  };

  const playing = (): boolean => s.hud.screen === 'playing' || s.hud.screen === 'result';
  /** The card stays away from subtitles, clocks and results. */
  const cardAllowed = (): boolean => {
    const h = s.hud;
    return playing() && h.subtitle === null && h.timer === null && h.gauge === null && h.result === null && h.warning === 0 && !modalOpen();
  };

  const announce = (text: string, keys: CardText['keys']): void => {
    if (!cardAllowed()) return;
    const c = channelOf(channel);
    card.show({ kind: 'tune', frequency: c.frequency, station: c.name, text, keys });
  };
  const announceStation = (): void => {
    announce(channelOf(channel).about, mode === 'car' ? [['[', '이전'], [']', '다음'], ['0', '끄기']] : [['[', '채널 바꾸기'], [']', '이어폰 빼기']]);
  };

  const switchOn = (): void => {
    if (mode === 'car') power = 'on';
    else earphones = true;
    park();
  };
  const switchOff = (): void => {
    if (mode === 'car') power = 'off';
    else earphones = false;
    park();
    card.hide();
    if (mode === 'car') announce('라디오를 껐습니다', [['0', '다시 켜기']]);
    else announce('이어폰을 뺐습니다', [[']', '다시 듣기']]);
  };

  const onKey = (e: KeyboardEvent): void => {
    if (!live || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code !== 'BracketLeft' && e.code !== 'BracketRight' && e.code !== 'Digit0') return;
    if (!playing() || s.input.context === 'menu') return;
    if (isTyping(e.target) || (typeof document !== 'undefined' && isTyping(document.activeElement)) || modalOpen()) return;
    seat();
    const on = onAir();
    if (e.code === 'Digit0' || (mode === 'foot' && e.code === 'BracketRight')) {
      if (on || (e.code === 'Digit0' && baseHeard())) switchOff();
      else switchOn();
    } else if (on) {
      channel = stepChannel(channel, e.code === 'BracketRight' ? 1 : -1);
    } else if (mode === 'car') {
      // The first press brings back the station that was on last.
      switchOn();
    } else {
      return;
    }
    e.preventDefault();
    cue('toggle');
    remember();
    // The frame loop tunes the synthesizer; the card answers at once.
    if (onAir()) {
      wasOnAir = true;
      ident = true;
      card.hide(true);
      timer.tuned();
      announceStation();
    }
  };

  // ---- sound

  const volumes = (): void => { synth?.setVolumes(settings.now.master, settings.now.music); };

  const start = (): void => {
    if (synth || noSound) return;
    ctx = (options.createContext ?? defaultContext)();
    if (!ctx) {
      noSound = true;
      return;
    }
    synth = new RadioSynth(ctx, rng);
    volumes();
    resumeS = 0;
    idleS = 0;
  };

  const duckTo = (): number => {
    const h = s.hud;
    if (h.screen === 'paused' || h.screen === 'map') return 0.3;
    if (h.result !== null) return 0.3;
    if (h.subtitle !== null) return 0.35;
    return card.shown && card.shown.kind !== 'tune' ? 0.55 : 1;
  };

  const sound = (heard: boolean, dt: number): void => {
    if (heard && awake) start();
    if (!synth || !ctx) return;
    synth.setPlace(mode === 'car' ? 'car' : 'earphone');
    synth.setDuck(duckTo());
    // After a pursuit the music comes back without the call sign.
    synth.tune(heard ? channel : null, ident);
    if (heard) ident = false;
    synth.update();

    idleS = heard || synth.sounding ? 0 : idleS + dt;
    resumeS -= dt;
    if (heard && ctx.state === 'suspended' && !pageHidden() && resumeS <= 0) {
      resumeS = RESUME_EVERY_S;
      settle(ctx.resume?.());
    } else if (idleS > IDLE_S && ctx.state === 'running') {
      // Nobody listens, so the audio thread may rest.
      settle(ctx.suspend?.());
      idleS = 0;
    }
  };

  // ---- the host

  const placeNow = (): { readonly x: number; readonly z: number } | undefined => s.entities?.get(s.entities.playerId)?.position ?? s.camera?.position;
  const momentAt = (): Moment => {
    const at = placeNow();
    return { channel, part: dayPartOf(s.environment.clockMinutes), sky, zone: at ? zoneAt(at.x, at.z)?.id ?? null : null };
  };
  /** Everything else a line may ask for. Only looked up when the host is about to speak. */
  const detailed = (moment: Moment): Moment => {
    const at = placeNow();
    feats.look(bound ?? stored);
    return {
      ...moment, clock: clockOf(s.environment.clockMinutes), spots: at ? spotsAt(at.x, at.z, mode === 'car') : [],
      feats: feats.done, fresh: feats.fresh,
    };
  };

  const talk = (dt: number, moment: Moment): void => {
    timer.update(dt);
    retryS = Math.max(0, retryS - dt);
    if (!timer.ready || retryS > 0 || subtitleS > 0 || card.shown || !cardAllowed()) return;
    // KUBS keeps the last minutes before the hour free for the time signal, as long as the pause does not get too long.
    if (channel === 1 && !hourNews && !timer.overdue && clockOf(s.environment.clockMinutes) % 60 >= 45) return;

    const c = channelOf(channel);
    const line = hourNews ? null : picker.pick(detailed(moment), rainNews ? (l) => l.sky?.length === 1 && l.sky[0] === 'rain' : undefined);
    const text = hourNews ? hourLine(hourNews.hour) : line?.text;
    if (!text) return;
    const kind = hourNews ? 'hour' : line!.kind;
    if (!card.show({ kind, frequency: c.frequency, station: c.name, text })) {
      retryS = RETRY_S;
      return;
    }
    if (line) {
      picker.remember(line);
      if (line.feat) feats.spoken(line.feat);
      rainNews = false;
    }
    hourNews = null;
    timer.spoke();
    synth?.cueTalk(kind === 'flash');
    stats.talks++;
    stats.lastLine = line?.id ?? 'hour';
    stats.lastText = text;
  };

  const frame = (frameDt: number): void => {
    const dt = safeClamp(frameDt, 0, 0.25, 0);
    const h = s.hud;
    bind();
    seat();

    const nextSky = skyOf(s.environment.weather, s.environment.rain);
    if (nextSky !== sky) rainNews = nextSky === 'rain';
    sky = nextSky;
    const hour = hours.update(s.environment.clockMinutes);

    const air = onAir();
    if (air) park();
    // Danger and clocks have music of their own in src/audio.
    const heard = air && h.screen !== 'title' && h.screen !== 'credits' && h.warning === 0 && h.timer === null;
    const fresh = air && !wasOnAir;
    if (fresh) {
      ident = true;
      timer.tuned();
      if (heard) announceStation();
    }
    if (!air && wasOnAir && card.shown && card.shown.kind !== 'tune') card.hide();
    wasOnAir = air;

    subtitleS = h.subtitle !== null ? AFTER_SUBTITLE_S : Math.max(0, subtitleS - dt);
    if (card.shown && !cardAllowed()) card.hide(true);
    if (playing()) card.update(dt);

    if (hourNews && (hourNews.leftS -= dt) <= 0) hourNews = null;
    if (!heard || channel !== 1) hourNews = null;

    const moment = momentAt();
    if (heard && playing()) talk(dt, moment);
    sound(heard, dt);
    if (hour !== null && heard && channel === 1 && playing()) {
      synth?.chimeHour();
      hourNews = { hour, leftS: HOUR_NEWS_S };
    }

    const c = channelOf(channel);
    stats.state = ctx?.state ?? (synth ? 'running' : noSound ? 'headless' : 'waiting');
    stats.channel = channel;
    stats.frequency = c.frequency;
    stats.station = c.name;
    stats.mode = mode;
    stats.power = power;
    stats.earphones = earphones;
    stats.onAir = air;
    stats.heard = heard;
    stats.part = moment.part;
    stats.sky = sky;
    stats.zone = moment.zone;
    stats.cooldownS = timer.cooldownS;
  };

  const clear = (): void => {
    card.hide(true);
    picker.reset();
    timer.reset();
    hours.reset();
    earphones = false;
    wasOnAir = false;
    ident = false;
    rainNews = false;
    hourNews = null;
    subtitleS = retryS = 0;
    bound = null;
    chosen = false;
    feats.reset();
    feats.look(stored);
    synth?.tune(null);
  };

  const dispose = (): void => {
    if (!live) return;
    live = false;
    for (const f of off) f();
    off = [];
    card.dispose();
    synth?.dispose();
    synth = null;
    if (ctx) settle(ctx.close?.());
    ctx = null;
    // The older radio gets its first station back if nobody has touched it since.
    if (parked && radioState.now.station === 0 && !radioState.now.onPhone) setBase({ station: 1 });
    parked = false;
    bound = null;
    stored = null;
    feats.reset();
    stats.state = 'disposed';
    stats.onAir = stats.heard = false;
    if (s.scene?.userData?.anamFmDjStats === stats) delete s.scene.userData.anamFmDjStats;
    if (typeof window !== 'undefined' && window.__anamFmDj === stats) delete window.__anamFmDj;
  };

  return {
    name: MODULE_NAME,

    async init() {
      dispose();
      live = true;
      awake = options.startImmediately ?? false;
      noSound = false;
      stats.state = 'waiting';
      if (s.scene?.userData) s.scene.userData.anamFmDjStats = stats;
      if (typeof window !== 'undefined') window.__anamFmDj = stats;
      stored = storedProgress(s);
      feats.reset();
      feats.look(stored);
      const saved = readChoice(stored);
      if (saved) ({ channel, power } = saved);
      // Done once here, so that getting into a car does not flash a message about the older radio.
      if (power !== 'base') park();
      card.mount();

      off.push(
        settings.on(volumes),
        // Before the next frame, so that the older radio does not even begin.
        s.events.on('vehicle.entered', ({ actor }) => { if (actor === s.entities.playerId) seat(); }),
        radioState.on(() => {
          if (settingBase) return;
          // The player picked a station of the older radio: it takes over where it can be heard.
          mode = readMode();
          if (!wanted() || !baseHeard()) return;
          if (mode === 'car') power = 'base';
          else earphones = false;
          remember();
        }),
      );
      if (typeof globalThis.addEventListener === 'function') {
        const wake = (): void => { awake = true; };
        for (const type of ['pointerdown', 'keydown'] as const) {
          globalThis.addEventListener(type, wake, true);
          off.push(() => { globalThis.removeEventListener(type, wake, true); });
        }
        globalThis.addEventListener('keydown', onKey, true);
        off.push(() => { globalThis.removeEventListener('keydown', onKey, true); });
      }
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        const onVisibility = (): void => {
          if (!ctx) return;
          if (document.hidden) settle(ctx.suspend?.());
          else if (stats.heard) settle(ctx.resume?.());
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

export const createModule: ModuleFactory = (s): GameModule => createAnamFmDj(s);

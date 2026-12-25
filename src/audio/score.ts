import type { HudState } from '../contracts/hud.ts';
import { radioState, STATIONS, type StationId } from './cues.ts';
import type { Stage } from './voices.ts';

export type Mood = 'chase' | 'rush' | 'radio' | 'night' | 'campus' | 'none';
export interface Situation { screen: HudState['screen']; warning: number; timer: boolean; night: number; driving: boolean; station: 0 | StationId; onPhone: boolean }
/** What should be heard. Danger first, then the clock, then what the player tuned in. */
export function moodOf(q: Situation): Mood {
  if (q.screen === 'title' || q.screen === 'credits') return 'campus';
  if (q.warning > 0) return 'chase'; if (q.timer) return 'rush'; if (q.station !== 0 && (q.driving || q.onPhone)) return 'radio'; return q.night > 0.6 ? 'night' : 'campus';
}
/** Levels of the three chase layers for warning levels 1 to 5. */
export function chaseLayers(warning: number): readonly [number, number, number] { return ([[0, 0, 0], [0.85, 0, 0], [0.9, 0.55, 0], [0.9, 0.9, 0.2], [0.85, 0.95, 0.7], [0.8, 1, 1]] as const)[Math.min(5, Math.max(0, Math.round(warning)))]; }
/** Walking music plays for a while and then leaves the street to itself. */
export const REST = { play: 118, pause: 75 } as const;

const FILES: Record<Exclude<Mood, 'radio' | 'none'>, readonly string[]> = { chase: ['music_chase_low', 'music_chase_mid', 'music_chase_high'], rush: ['music_rush'], night: ['music_night'], campus: ['music_campus'] };
interface Deck { mood: Mood; out: GainNode; layers: { gain: GainNode; node: AudioBufferSourceNode; id: string }[]; level: number; ends: number | null }

/** Chooses, starts and cross-fades music. All layers of one piece start on the same sample. */
export class Score {
  readonly #o: Stage; #deck: Deck | null = null; #old: Deck[] = []; #calm = 0; #hush = 0; #song = 0; #station = 0; #ident = true; #shown: HudState['result'] = null; #sting: AudioBufferSourceNode | null = null;
  constructor(o: Stage) { this.#o = o; }
  get playing(): string { return this.#deck ? this.#deck.layers.map((l) => l.id).join('+') : 'none'; }
  /** Bring pieces into memory before they are needed. */
  prepare(...ids: string[]): void { for (const id of ids) this.#o.lib.get(id, this.#o.fail); }
  update(q: Situation, result: HudState['result'], quiet: boolean, dt: number): void {
    const { mix, lib } = this.#o, c = mix.ctx, t = c.currentTime; let mood = moodOf(q);
    if (result !== this.#shown) { this.#shown = result; if (result) this.#stinger({ gold: 'sting_gold', clear: 'sting_clear', fail: 'sting_fail' }[result.medal]); }
    // Free walking: play, then rest.
    if ((mood === 'campus' || mood === 'night') && q.screen === 'playing') { this.#calm += dt; if (this.#calm > REST.play + REST.pause) this.#calm = 0; if (this.#calm > REST.play) mood = 'none'; }
    if (q.warning === 1 || q.timer) this.prepare(...(q.timer ? ['music_rush'] : FILES.chase));
    if (mood === 'radio') { if (this.#station !== q.station) { this.#station = q.station; this.#ident = true; this.#song = 0; if (this.#deck?.mood === 'radio') this.#fade(0.25); } this.#radio(); }
    else if ((this.#deck?.mood ?? 'none') !== mood) { if (mood === 'none') this.#fade(5); else if (FILES[mood].every((id) => lib.get(id, this.#o.fail) !== null)) { this.#fade(mood === 'chase' || mood === 'rush' ? 0.5 : 2.4); this.#start(mood, FILES[mood], mood === 'chase' || mood === 'rush' ? 0.08 : 1.6); } }
    if (this.#deck?.mood === 'chase') { const g = chaseLayers(q.warning); this.#deck.layers.forEach((l, i) => { l.gain.gain.setTargetAtTime(g[i], t, 0.7); }); }
    this.#hush = Math.max(0, this.#hush - dt); const d = this.#deck; if (d) { const level = (quiet && d.mood === 'chase' ? 0.35 : 1) * (this.#hush > 0 ? 0.12 : 1) * (d.mood === 'campus' || d.mood === 'night' ? 0.62 : d.mood === 'radio' ? (q.driving ? 0.7 : 0.45) : 0.85); if (level !== d.level) { d.level = level; d.out.gain.setTargetAtTime(level, t, this.#hush > 0 ? 0.08 : 0.5); } }
    this.#old = this.#old.filter((v) => { if (v.ends !== null && t > v.ends) { this.#drop(v); return false; } return true; });
  }
  #start(mood: Mood, ids: readonly string[], fadeS: number, loop = true): Deck {
    const { mix, lib } = this.#o, c = mix.ctx, out = c.createGain(), when = c.currentTime + 0.04; out.gain.value = 0; out.connect(mix.bus[mood === 'radio' ? 'radio' : 'music'].input); void fadeS;
    const layers = ids.map((id, i) => { const node = c.createBufferSource(), gain = c.createGain(), range = lib.table.files[id].loop; node.buffer = lib.get(id, this.#o.fail); gain.gain.value = mood === 'chase' && i > 0 ? 0 : 1; if (loop && range) { node.loop = true; [node.loopStart, node.loopEnd] = range; } node.connect(gain).connect(out); node.start(when, range ? range[0] : 0); lib.hold(id, 1); return { node, gain, id }; });
    return (this.#deck = { mood, out, layers, level: -1, ends: null });
  }
  #fade(seconds: number): void { const d = this.#deck; if (!d) return; this.#deck = null; const t = this.#o.mix.ctx.currentTime; d.out.gain.setTargetAtTime(0, t, seconds / 4); d.ends = t + seconds * 1.5; this.#old.push(d); }
  #drop(d: Deck): void { for (const l of d.layers) { l.node.onended = null; l.node.stop(); l.node.disconnect(); this.#o.lib.hold(l.id, -1); } d.out.disconnect(); }
  #radio(): void {
    if (this.#deck?.mood === 'radio' && this.#deck.layers.length) return; const station = STATIONS[this.#station - 1], id = this.#ident ? `ident_${station.id}` : station.songs[this.#song].file; this.prepare(station.songs[this.#song].file);
    if (this.#o.lib.get(id, this.#o.fail) === null) return; const song = this.#ident ? null : station.songs[this.#song].title; this.#fade(this.#deck?.mood === 'radio' ? 0.1 : 1.2); const d = this.#start('radio', [id], 0.2, false); radioState.set({ song });
    // After the call sign comes a song, after each song the next one, with the call sign between rounds.
    d.layers[0].node.onended = () => { if (this.#deck !== d) return; this.#drop(d); this.#deck = null; if (this.#ident) this.#ident = false; else { this.#song = (this.#song + 1) % station.songs.length; if (this.#song === 0) this.#ident = true; } };
  }
  #stinger(id: string): void { this.#hush = 5; const { mix, lib, fail } = this.#o; lib.load(id).then((b) => { this.#sting?.stop(); const n = mix.ctx.createBufferSource(), g = mix.ctx.createGain(); g.gain.value = 0.9; n.buffer = b; n.connect(g).connect(mix.bus.music.input); n.start(); this.#sting = n; }, fail); }
  dispose(): void { if (this.#deck) this.#drop(this.#deck); for (const d of this.#old) this.#drop(d); this.#deck = null; this.#old = []; this.#sting?.stop(); }
}

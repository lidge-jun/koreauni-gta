/** The scores of the three stations, written for this game. Notes are MIDI numbers, times are sixteenth steps. */

import type { ChannelId } from './channels.ts';

export const STEPS_PER_BAR = 16;

export type Note = readonly [step: number, midi: number, length: number];

export interface Song {
  readonly bpm: number;
  /** Bars until the piece starts again. */
  readonly bars: number;
  /** One chord for each bar; the lowest note is the bass. */
  readonly chords: readonly (readonly number[])[];
  /** Share of a step by which every second eighth comes late. */
  readonly swing: number;
}

export const SONGS: Readonly<Record<ChannelId, Song>> = {
  // G  Em7  Cadd9  D/F#  |  G  Bm7  Cmaj7  Dsus4
  1: {
    bpm: 92, bars: 8, swing: 0,
    chords: [
      [43, 59, 62, 67], [40, 59, 62, 67], [36, 60, 62, 67], [42, 57, 62, 69],
      [43, 59, 62, 67], [47, 57, 62, 66], [36, 59, 64, 67], [38, 57, 62, 67],
    ],
  },
  // Dm9  G13  Cmaj9  A7(b9)  |  Fmaj9  Em7  Dm9  G9sus4
  2: {
    bpm: 74, bars: 8, swing: 0.9,
    chords: [
      [38, 53, 57, 60, 64], [43, 53, 57, 59, 64], [36, 52, 55, 59, 62], [45, 52, 55, 58, 61],
      [41, 52, 55, 57, 60], [40, 50, 55, 59, 62], [38, 53, 57, 60, 64], [43, 53, 57, 60, 62],
    ],
  },
  // Bb  Eb  F  Bb  |  Gm  Eb  F  Bb
  3: {
    bpm: 126, bars: 8, swing: 0,
    chords: [
      [46, 58, 62, 65], [39, 58, 63, 67], [41, 57, 60, 65], [46, 58, 62, 65],
      [43, 58, 62, 67], [39, 58, 63, 67], [41, 57, 60, 65], [46, 58, 62, 65],
    ],
  },
};

/** Call sign of KUBS: a rising question and a warm answer in G. */
export const KUBS_JINGLE: readonly Note[] = [[0, 67, 3], [2, 71, 3], [4, 74, 4], [7, 79, 5], [11, 76, 3], [13, 78, 3], [16, 79, 12]];
export const KUBS_JINGLE_CHORD: readonly number[] = [55, 62, 67, 71, 74];

/** Fanfare tune of the cheering station, one list for each bar. */
export const CHEER_TUNE: readonly (readonly Note[])[] = [
  [[0, 70, 3], [4, 70, 1], [6, 72, 1], [8, 74, 4], [12, 70, 3]],
  [[0, 75, 4], [4, 74, 2], [6, 72, 2], [8, 70, 6]],
  [[0, 72, 3], [4, 72, 1], [6, 74, 1], [8, 77, 4], [12, 72, 3]],
  [[0, 74, 7]],
  [[0, 79, 4], [4, 77, 2], [6, 74, 2], [8, 74, 4], [12, 77, 3]],
  [[0, 75, 4], [4, 77, 2], [6, 79, 2], [8, 75, 6]],
  [[0, 77, 3], [4, 74, 3], [8, 72, 3], [12, 69, 3]],
  [[0, 70, 7]],
];
/** Clap, clap, clap-clap-clap in the bars where the brass takes a breath. */
export const CHEER_CLAPS: readonly number[] = [8, 10, 12, 13, 14];
export const CHEER_CLAP_BARS: readonly number[] = [3, 7];

/** Notes the piano may use for its small answers on the lo-fi station. */
export const LOFI_SCALE: readonly number[] = [69, 72, 74, 76, 79, 81, 84];

export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
export const stepSeconds = (song: Song): number => 60 / song.bpm / 4;

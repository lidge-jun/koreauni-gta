import type { EnvironmentPort } from '../contracts/environment.ts';
import type { ActivityDef } from './content.ts';
import type { Kit } from './kit.ts';
import type { Mission } from './script/format.ts';

type Weather = EnvironmentPort['weather'];
/** What the sky does in a term. The first word that occurs in the chapter title decides, so late autumn stands before autumn. */
export interface Season { word: string; /** at the start of a part of the story */ sets: Weather; /** share of clear and cloudy hours in free play; the rest is rain */ clear: number; cloudy: number }
export const SEASONS: readonly Season[] = [
  { word: '장마', sets: 'rain', clear: 0.2, cloudy: 0.3 },
  { word: '늦가을', sets: 'cloudy', clear: 0.35, cloudy: 0.5 },
  { word: '가을', sets: 'clear', clear: 0.75, cloudy: 0.17 },
  { word: '겨울', sets: 'cloudy', clear: 0.4, cloudy: 0.55 },
  { word: '2월', sets: 'clear', clear: 0.6, cloudy: 0.36 },
  { word: '봄', sets: 'clear', clear: 0.6, cloudy: 0.22 },
];
const DEFAULT: Season = { word: '', sets: 'clear', clear: 0.55, cloudy: 0.17 };
const missionOf = (d: ActivityDef): Mission | undefined => d.params.mission as Mission | undefined;
export const seasonOf = (chapter: string | undefined): Season | null => (chapter === undefined ? null : SEASONS.find((s) => chapter.includes(s.word)) ?? null);

/** The term the player is in: the chapter of the latest part of the story that was finished. */
export function seasonNow(kit: Kit): Season {
  let last: Season | null = null, at = '';
  for (const d of kit.content.missions) { const m = missionOf(d); if (m?.chapter && kit.g.missions[d.id]?.best != null && m.chapter >= at) { at = m.chapter; last = seasonOf(m.chapter); } }
  return last ?? DEFAULT;
}
/** The weather of the chapter, unless the mission talks about the weather itself. */
export function openingWeather(m: Mission): Weather | null { return JSON.stringify(m).includes('"weather":') ? null : seasonOf(m.chapter)?.sets ?? null; }

import type { QualityTier } from '../contracts/quality.ts';
import { QUALITY_TIERS } from '../contracts/quality.ts';

export interface Settings {
  /** null follows the tier chosen at start-up. */ quality: QualityTier | null;
  /** 0..1 */ master: number; music: number; effects: number; ambience: number;
  /** Factor on mouse and stick look speed. */ sensitivity: number;
  /** 0..1 factor on camera shake. */ shake: number;
  subtitles: boolean; largeText: boolean; /** Keys for the current ride in the corner. */ keys: boolean;
}
export const DEFAULTS: Readonly<Settings> = { quality: null, master: 0.8, music: 0.7, effects: 0.9, ambience: 0.8, sensitivity: 1, shake: 1, subtitles: true, largeText: false, keys: true };
export const RANGES = { master: [0, 1], music: [0, 1], effects: [0, 1], ambience: [0, 1], sensitivity: [0.2, 3], shake: [0, 1] } as const;
const KEY = 'anam.settings.v1';

/** Reads stored text. Anything unusable falls back to the default of that one setting. */
export function parseSettings(raw: string | null): Settings {
  const out: Settings = { ...DEFAULTS };
  let v: unknown = null;
  try { v = raw === null ? null : JSON.parse(raw); } catch { return out; }
  if (typeof v !== 'object' || v === null) return out;
  const o = v as Record<string, unknown>;
  for (const k of Object.keys(RANGES) as (keyof typeof RANGES)[]) { const n = o[k]; if (typeof n === 'number' && Number.isFinite(n)) out[k] = Math.min(RANGES[k][1], Math.max(RANGES[k][0], n)); }
  for (const k of ['subtitles', 'largeText', 'keys'] as const) if (typeof o[k] === 'boolean') out[k] = o[k];
  if ((QUALITY_TIERS as readonly unknown[]).includes(o.quality)) out.quality = o.quality as QualityTier;
  return out;
}
const storage = (): Storage | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };
let current = parseSettings(storage()?.getItem(KEY) ?? null);
const listeners = new Set<(s: Readonly<Settings>, changed: keyof Settings) => void>();

/** Player preferences, kept apart from the saved game. The input and camera code read sensitivity and shake here. */
export const settings = {
  get now(): Readonly<Settings> { return current; },
  set<K extends keyof Settings>(key: K, value: Settings[K]): void {
    if (current[key] === value) return;
    current = { ...current, [key]: value };
    try { storage()?.setItem(KEY, JSON.stringify(current)); } catch { /* a full or blocked store still leaves the choice active for this visit */ }
    for (const f of listeners) f(current, key);
  },
  on(f: (s: Readonly<Settings>, changed: keyof Settings) => void): () => void { listeners.add(f); return () => { listeners.delete(f); }; },
};

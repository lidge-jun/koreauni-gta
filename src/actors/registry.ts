import { ARCHETYPES } from '../contracts/archetypes.ts';
import type { ArchetypeKey } from '../contracts/archetypes.ts';
import type { AssetPort } from '../contracts/assets.ts';

/** How a model file is laid out. New files follow the default; only older ones need an entry. */
export interface ModelFormat {
  /** radians about y that turn the nose to -z */ readonly turn: number;
  /** node names: front left, front right, rear left, rear right; two-wheelers use the first and the third */ readonly wheels: readonly string[];
  /** paint colours, 0xRRGGBB; null reads extras.variants of the model */ readonly paints: readonly number[] | null;
}
const STREET = [0xe9e9e6, 0xe9e9e6, 0xc2c5c7, 0x9a9c9e, 0x5d6166, 0x2b2d31, 0x15171a, 0x15171a, 0x24344f, 0x6f1a22, 0x5a6b5c, 0x8a7f70] as const;
export const NEW_FORMAT: ModelFormat = { turn: 0, wheels: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'], paints: null };
const FORMATS: Readonly<Record<string, ModelFormat>> = { 'vehicles.sedan': { turn: -Math.PI / 2, wheels: ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR'], paints: STREET } };
/** Asset ids that may hold the model of an archetype, best first. */
export const idsFor = (key: ArchetypeKey): readonly string[] => [`vehicle.${key}`, `creature.${key}`, `vehicles.${key}`, `creatures.${key}`];

export interface ModelChoice { readonly key: ArchetypeKey; readonly asset: string; readonly format: ModelFormat; /** true when the model belongs to another archetype */ readonly borrowed: boolean }
/** Colours that belong to a job and not to a taste. */
export const LIVERY: Partial<Record<ArchetypeKey, readonly number[]>> = { taxi: [0xe58a1f, 0xd9d9d4, 0x2b2d31], bus: [0x2f6db3, 0x3f8f4f], shuttle: [0x7a1524], ambulance: [0xf0efea], patrolCart: [0xe8e8e4] };

/** Finds the model of an archetype, or the one closest in kind and size among the models that exist. */
export function chooseModel(key: ArchetypeKey, assets: Pick<AssetPort, 'has'>): ModelChoice | null {
  const own = idsFor(key).find((i) => assets.has(i)); if (own) return { key, asset: own, format: FORMATS[own] ?? NEW_FORMAT, borrowed: false };
  const a = ARCHETYPES[key]; let best: ModelChoice | null = null, least = Infinity;
  for (const k of Object.keys(ARCHETYPES) as ArchetypeKey[]) {
    const asset = idsFor(k).find((i) => assets.has(i)); if (!asset) continue;
    const b = ARCHETYPES[k], d = a.size.reduce((s, v, i) => s + Math.abs(Math.log(v / b.size[i]!)), 0) + (a.kind === b.kind ? 0 : 1.5); if (d < least) { least = d; best = { key: k, asset, format: FORMATS[asset] ?? NEW_FORMAT, borrowed: true }; }
  }
  return best;
}

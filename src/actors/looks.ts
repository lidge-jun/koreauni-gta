import type { ArchetypeKey } from '../contracts/archetypes.ts';
import { DYES, DYES_AT, Dye, UPPER } from './person_model.ts';
import { LOOK } from './look_size.ts';

/** Clothes, body and belongings of one person. Colours are 0xRRGGBB, stored as the square root of linear light. */
export interface Look { body: 'm' | 'f'; top: string; bottom: string; shoes: string; hair: string; /** 0..3, the last one is middle-aged */ face: number; bag: '' | 'bag.back' | 'bag.tote'; glasses: '' | 'glasses.horn' | 'glasses.wire'; /** the long coat is a quilted down coat */ quilt: boolean; headphones: boolean; watch: boolean; scale: number; width: number; dye: Uint32Array; /** second colour of the top */ trim: number }
type Pick = () => number;
const srgb = (hex: number): number => { let o = 0; for (const s of [16, 8, 0]) { const v = ((hex >> s) & 255) / 255, l = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; o |= Math.round(Math.sqrt(l) * 255) << s; } return o >>> 0; };
const table = (...hex: number[]): readonly number[] => hex.map(srgb);
// Late autumn of 2026 around the campus: mostly black, charcoal, melange grey, navy and cream, with a few loud colours.
const OUTER = table(0x17181b, 0x17181b, 0x17181b, 0x202329, 0x1f2937, 0x2b3040, 0x3b3f45, 0x3b3f45, 0x5b5f63, 0x8a8a86, 0xb7ab98, 0xd6cbb8, 0xe4e1da, 0x4b3f33, 0x36402f, 0x5a614c, 0x6e1f2a, 0x7a8fa6);
/** Down coats down to the knee: teams and departments order them in black, some in navy or white. */
const DOWN = table(0x141517, 0x141517, 0x141517, 0x141517, 0x1b1d22, 0x1b2434, 0x2c2f34, 0xdedbd2, 0x5e1420);
const COAT = table(0x18191b, 0x222327, 0x35373b, 0x6d6a66, 0x8c7355, 0xa98d68, 0xc3ad8b, 0x4a3b2e, 0x27324a, 0xcfc8bc);
const KNIT = table(0xe6e1d6, 0xcfc6b4, 0x2a2c30, 0x4a4d52, 0x8f9296, 0x7d2030, 0x24344f, 0x3f5a4a, 0xa66a3c, 0xc9a7a0, 0x93a7b8, 0x6b5470, 0xd9b95c);
const SHIRT = table(0xcdd6de, 0xe8e6e1, 0x5a6b80, 0x8b4a44, 0x4b5a48, 0x2d3440), DENIM = table(0x2a3a52, 0x34496a, 0x5a7594, 0x7f96ac, 0x9fb0be, 0x1d222b, 0x1a1c20, 0x4a4d52), TROUSER = table(0x1a1b1e, 0x25272b, 0x3a3c40, 0x5a5650, 0x8d7e68, 0xa89a82, 0x2b3448, 0x4a4238);
const SKIRT = table(0x1c1d20, 0x3a3c41, 0x5c3b2e, 0x7b6a55, 0x2c3550, 0x6a2a33), TIGHTS = table(0x121214, 0x18181b, 0x26262a, 0x5a4a44), SNEAKER = table(0xe9e8e3, 0xe9e8e3, 0xd8d4ca, 0x1b1c1f, 0x6f7478, 0x9a4238, 0x3a4c6b), LEATHER = table(0x15130f, 0x1f1a16, 0x3a271a, 0x543620);
const HAIR = table(0x1c1817, 0x211c1b, 0x231d1b, 0x272120, 0x2b231f, 0x35281f, 0x422e22, 0x573c2a, 0x3d3a3a, 0x201f24), GREY = table(0x5d5c5a, 0x8d8b88, 0xb9b7b3, 0x3a3836), BAG = table(0x141518, 0x141518, 0x24282f, 0x2c3a52, 0x4b4f55, 0x8a7a62, 0x3a4636, 0x6b2430), CANOPY = table(0x15171b, 0x1c2a45, 0x7a1f2b, 0xd9d6cc, 0x4d6a5c, 0xe0b93f, 0x8d9aa8, 0xb8c9d6);
const of = <T,>(list: readonly T[], r: Pick): T => list[Math.min(list.length - 1, Math.floor(r() * list.length))]!;
/** Multiplies a stored colour channel by channel; values are square roots, so the factor is too. */
const shade = (c: number, k: number, warm = 0): number => { const f = [k * (1 + warm), k, k * (1 - warm)]; let o = 0; [16, 8, 0].forEach((s, i) => { o |= Math.min(255, Math.round(((c >> s) & 255) * f[i]!)) << s; }); return o >>> 0; };
const NEUTRAL = 0xffffff, IVORY = srgb(0xe6dfce), CRIMSON = srgb(0x7d1128);
/** First and second colour of campus jackets: crimson with ivory sleeves above all. */
const VARSITY: readonly (readonly [number, number])[] = [[CRIMSON, IVORY], [CRIMSON, IVORY], [CRIMSON, IVORY], [CRIMSON, IVORY], [CRIMSON, IVORY], [srgb(0x6a1022), srgb(0xd8d0bd)], [srgb(0x6a1022), srgb(0xd8d0bd)], [IVORY, CRIMSON], [srgb(0x17181b), IVORY], [srgb(0x17181b), IVORY], [srgb(0x17181b), srgb(0x6e7074)], [srgb(0x1b2540), IVORY], [srgb(0x24352c), IVORY]];
const HOODIE = table(0x8f9296, 0x8f9296, 0xb5b6b5, 0x1b1c1f, 0x1b1c1f, 0x3a3c40, 0xe2ddd0, 0xe2ddd0, 0x24344f, 0x701826, 0x701826, 0x4c5a49, 0x8a7a66, 0x7d90a3), CANVAS = table(0xd9d0ba, 0xd9d0ba, 0xe8e4d8, 0x1d1e21, 0x3d4a3c), HORN = table(0x121113, 0x121113, 0x2e1c12, 0x4a2f1c), WIRE = table(0xb08d4c, 0xb08d4c, 0x8f9296, 0x2a2b2e), GEAR = table(0xe6e4df, 0xe6e4df, 0x1a1b1e, 0x1a1b1e, 0x4a4d52, 0xb9b2a4), STRAP = table(0x17181b, 0x2d1d14, 0x8f9296);
/** How the skin of each face differs from the picture of the hands, as square roots: see TONE in build/skin.py. */
const SKIN: Readonly<Record<'m' | 'f', readonly (readonly [number, number, number])[]>> = { m: [[1, 1, 1], [0.932, 0.92, 0.905], [1, 1, 1], [1, 1, 1]], f: [[1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]] };
const times = (c: number, f: readonly [number, number, number]): number => { let o = 0; [16, 8, 0].forEach((s, i) => { o |= Math.min(255, Math.round(((c >> s) & 255) * f[i]!)) << s; }); return o >>> 0; };

/** Mark in the top byte of the colour of the top: colours use only the lower three. */
const QUILT = 1;
const small = (seed: number): Pick => { let s = (seed * 4294967296) >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/** The same seed always gives the same person. */
export function drawLook(key: ArchetypeKey | string, seed: number): Look {
  const r = small(seed), woman = key === 'studentB' || key === 'studentD' ? true : key === 'studentA' || key === 'studentC' || key === 'assistant' || key === 'player' ? false : r() < 0.5, body = woman ? 'f' : 'm', student = key.startsWith('student'), old = key === 'resident' && r() < 0.55, mid = !old && (key === 'resident' || key === 'shopkeeper' || r() < 0.07);
  const pick = (list: readonly (readonly [string, number])[]): string => { let x = r() * list.reduce((n, e) => n + e[1], 0); for (const [name, share] of list) if ((x -= share) < 0) return name; return list[0]![0]; };
  const top = key === 'assistant' ? 'top.suit' : key === 'shopkeeper' ? (woman ? 'top.knit' : r() < 0.5 ? 'top.shirt' : 'top.knit')
    : student ? pick(woman ? [['top.varsity', 0.22], ['top.hoodie', 0.20], ['top.padded', 0.16], ['top.coat', 0.25], ['top.knit', 0.12], ['top.blouse', 0.05]] : [['top.varsity', 0.25], ['top.hoodie', 0.23], ['top.padded', 0.17], ['top.coat', 0.17], ['top.field', 0.07], ['top.knit', 0.07], ['top.shirt', 0.03], ['top.suit', 0.01]])
      : pick(woman ? [['top.padded', 0.34], ['top.coat', 0.36], ['top.knit', 0.18], ['top.blouse', 0.12]] : [['top.padded', 0.36], ['top.coat', 0.22], ['top.field', 0.20], ['top.knit', 0.10], ['top.suit', 0.12]]);
  const skirt = woman && !old && r() < (top === 'top.coat' ? 0.4 : 0.22), bottom = skirt ? 'bottom.skirt' : top === 'top.suit' ? 'bottom.wool' : r() < 0.56 ? 'bottom.jeans' : 'bottom.wool', y = r();
  const shoes = woman ? (y < (skirt ? 0.45 : 0.2) ? 'shoes.boots' : y < 0.8 || !skirt ? 'shoes.sneaker' : 'shoes.flats') : top === 'top.suit' ? 'shoes.leather' : y < 0.74 ? 'shoes.sneaker' : y < 0.87 ? 'shoes.boots' : 'shoes.leather';
  const hair = woman ? pick(old ? [['hair.bob', 0.7], ['hair.tail', 0.3]] : [['hair.long', 0.34], ['hair.bob', 0.24], ['hair.bangs', 0.22], ['hair.tail', 0.20]]) : pick(old ? [['hair.crop', 0.5], ['hair.comma', 0.5]] : [['hair.twoblock', 0.32], ['hair.dandy', 0.28], ['hair.comma', 0.26], ['hair.crop', 0.14]]), face = old || mid || (key === 'assistant' && r() < 0.5) ? 3 : Math.min(2, Math.floor(r() * 3));
  // The straps of a tote are cut for a coat: a padded jacket would swallow them, and they would float above a thin shirt.
  const carries = top === 'top.coat' || top === 'top.varsity' || top === 'top.hoodie', b = r(), bag = student ? (b < 0.50 ? 'bag.back' : b < 0.68 && carries ? 'bag.tote' : '') : b < 0.08 ? 'bag.back' : b < 0.24 && carries ? 'bag.tote' : '', e = r(), glasses = e < (old || mid ? 0.5 : 0.38) ? (r() < 0.55 && !old ? 'glasses.horn' : 'glasses.wire') : '', headphones = student && r() < 0.19, watch = r() < 0.35;
  const g = r() + r() + r() - 1.5, scale = 1 + g * 0.05 - (old ? 0.03 : 0), width = 1 + (r() - 0.45) * 0.10 + (mid ? 0.03 : 0), dye = new Uint32Array(DYES), v = (): number => 0.94 + r() * 0.12, jacket = of(VARSITY, r);
  // Skin from fair to tanned. The darker it is, the warmer.
  const tan = r() ** 1.4; dye[Dye.Skin] = shade(NEUTRAL, 1 - tan * 0.13, tan * 0.045 + (r() - 0.5) * 0.03); dye[Dye.Hands] = times(dye[Dye.Skin]!, SKIN[body][face]!); dye[Dye.Eyes] = NEUTRAL; dye[Dye.Top] = top === 'top.varsity' ? jacket[0] : shade(of(top === 'top.coat' ? COAT : top === 'top.padded' || top === 'top.field' ? OUTER : top === 'top.hoodie' ? HOODIE : top === 'top.suit' ? TROUSER.slice(0, 3) : top === 'top.knit' ? KNIT : SHIRT, r), v());
  dye[Dye.Bottom] = shade(of(skirt ? SKIRT : bottom === 'bottom.jeans' ? DENIM : TROUSER, r), v()); dye[Dye.Legs] = of(TIGHTS, r); dye[Dye.Shoes] = shade(of(shoes === 'shoes.sneaker' ? SNEAKER : LEATHER, r), v()); dye[Dye.Hair] = shade(of(old ? GREY : HAIR, r), v()); dye[Dye.Bag] = of(bag === 'bag.tote' ? CANVAS : BAG, r); dye[Dye.Umbrella] = of(CANOPY, r); dye[Dye.Phone] = NEUTRAL;
  dye[Dye.Glasses] = of(glasses === 'glasses.wire' ? WIRE : HORN, r); dye[Dye.Gear] = of(GEAR, r); dye[Dye.Watch] = of(STRAP, r);
  // Drawn last, so that everything else about a person stays the same. Totes and backpacks hang over a down coat as over any other.
  const quilt = top === 'top.coat' && r() < (student ? (woman ? 0.42 : 0.6) : 0.3); if (quilt) dye[Dye.Top] = shade(of(DOWN, r), 0.94 + r() * 0.12);
  return { body, top, bottom, shoes, hair, face, bag, quilt, glasses, headphones, watch, scale, width, dye, trim: top === 'top.varsity' ? jacket[1] : IVORY };
}
/** How many of the visible traits differ, 0..8. */
export function difference(a: Look, b: Look): number {
  const far = (d: number): number => { const p = a.dye[d]!, q = b.dye[d]!; return Math.abs((p >> 16) - (q >> 16)) + Math.abs(((p >> 8) & 255) - ((q >> 8) & 255)) + Math.abs((p & 255) - (q & 255)) > 60 ? 1 : 0; };
  return (a.top !== b.top || a.quilt !== b.quilt ? 1 : 0) + far(Dye.Top) + (a.bottom !== b.bottom ? 1 : far(Dye.Bottom)) + (a.hair !== b.hair ? 1 : 0) + (a.bag !== b.bag ? 1 : 0) + (a.body !== b.body ? 1 : a.face !== b.face ? 1 : 0) + (a.glasses !== b.glasses ? 1 : 0);
}
/** Draws again until the person differs clearly from everyone close by. near: how many entries of others count. */
export function drawUnlike(key: string, seed: number, others: readonly Look[], near: number): Look {
  let best = drawLook(key, seed), score = -1;
  for (let i = 0; i < 8; i++) { const l = i === 0 ? best : drawLook(key, (seed + i * 0.61803) % 1); let least = 8; for (let k = 0; k < near; k++) least = Math.min(least, difference(l, others[k]!)); if (least > score) { score = least; best = l; } if (score >= 4) break; }
  return best;
}
export function writeLook(l: Look, parts: readonly string[], out: Uint32Array, slot: number): void {
  const o = slot * LOOK, wear = (i: number): void => { out[o + (i >> 5)] = (out[o + (i >> 5)]! | (1 << (i & 31))) >>> 0; }; out[o] = out[o + 1] = 0;
  const want = [l.top, l.bottom, l.shoes, l.hair, 'head', 'hands', 'eyes', 'lash', ...(l.bag ? [l.bag] : []), ...(l.glasses ? [l.glasses] : []), ...(l.headphones ? ['headphones'] : []), ...(l.watch ? ['watch'] : []), ...(l.bottom === 'bottom.skirt' ? ['legs'] : []), ...(l.shoes === 'shoes.flats' ? ['feet'] : [])];
  for (const w of want) {
    const i = parts.indexOf(w), upper = parts.indexOf(w + UPPER); if (i >= 0) wear(i); else if (w !== 'legs' && upper < 0) throw new Error(`crowd body ${l.body} has no part ${w}`);
    if (upper >= 0 && l.top !== 'top.coat') wear(upper);
  }
  out[o + 2] = ((l.face << 24) | l.trim) >>> 0; out.set(l.dye, o + DYES_AT); if (l.quilt) out[o + DYES_AT + Dye.Top] = (l.dye[Dye.Top]! | QUILT << 24) >>> 0;
}

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createWorld } from '../../src/world/world.ts';
import type { WorldFile } from '../../src/world/data.ts';
import type { WorldQuery } from '../../src/contracts/world.ts';
import { cityData, CityIndex } from '../../src/city/core/data.ts';
import { withSurveyed } from '../../src/city/chunk.ts';
import type { ShopFile } from '../../src/city/shops/record.ts';
import { joinSurveys } from '../../src/city/shops/record.ts';
import { FONT_FILES, OutlineFont } from '../../src/city/signs/font.ts';
import type { FontName } from '../../src/city/signs/font.ts';

const root = new URL('../../', import.meta.url);
const buffer = (p: string): ArrayBuffer => { const b = readFileSync(new URL(p, root)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
export const loadWorld = (): WorldQuery => createWorld(JSON.parse(readFileSync(new URL('public/data/world.json', root), 'utf8')) as WorldFile, buffer('public/data/nav.bin'));
export const shopFiles = (): ShopFile[] => joinSurveys(rawShopFiles());
export const rawShopFiles = (): ShopFile[] => { const d = new URL('assets-src/city/shops/', root); return existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(new URL(f, d), 'utf8')) as ShopFile) : []; };
export const loadFonts = (): Map<FontName, OutlineFont> => new Map((Object.keys(FONT_FILES) as FontName[]).map((n) => [n, new OutlineFont(buffer(`public/assets/city/fonts/${FONT_FILES[n]}`))]));
export const loadIndex = (w = loadWorld()): CityIndex => new CityIndex(withSurveyed(cityData(w, shopFiles())));

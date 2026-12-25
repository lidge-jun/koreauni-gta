import { readFileSync } from 'node:fs';
import type { WorldFile } from '../../src/world/data.ts';
import { createWorld } from '../../src/world/world.ts';

const root = new URL('../../public/data/', import.meta.url);
export const file = JSON.parse(readFileSync(new URL('world.json', root), 'utf8')) as WorldFile;
export const navBuffer = (): ArrayBuffer => { const b = readFileSync(new URL('nav.bin', root)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
export const world = createWorld(file, navBuffer());

// Production build with src/render wired in, until src/app/main.ts imports it: node src/render/dev/build.mjs <out dir>
import { build } from 'vite';
import { wireRender } from './wire.mjs';
await build({ logLevel: 'warn', plugins: [wireRender()], build: { outDir: process.argv[2] ?? 'out/render-build', emptyOutDir: true, copyPublicDir: false } });

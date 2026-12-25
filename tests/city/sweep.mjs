/** Builds every chunk that holds a surveyed building or shop, in both layers, and lists the ones that fail. */
import { loadFonts, loadIndex, loadWorld, shopFiles } from './helpers.ts';
import { buildChunk } from '../../src/city/chunk.ts';
const ix = loadIndex(loadWorld()), fonts = loadFonts(), fails = [], warn = new Set(); console.warn = (m) => warn.add(m);
const R = Number(process.argv[2] ?? 8); let n = 0, worst = 0;
for (let cx = -R; cx <= R; cx++) for (let cz = -R; cz <= R; cz++) for (const layer of ['base', 'detail']) { const t = performance.now(); try { buildChunk(ix, cx, cz, 0, fonts, layer); n++; } catch (e) { fails.push(cx + '_' + cz + ' ' + layer + ': ' + e.message); } worst = Math.max(worst, performance.now() - t); }
console.log(JSON.stringify({ files: shopFiles().length, built: n, slowestMs: Math.round(worst), fails, warnings: [...warn] }, null, 1)); if (fails.length) process.exit(1);

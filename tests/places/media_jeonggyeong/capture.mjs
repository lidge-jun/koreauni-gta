// Pictures of the two halls in the running game: node tests/places/media_jeonggyeong/capture.mjs <out dir> [pattern of names] [--quality high]
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { hall as media } from '../../../src/places/media_jeonggyeong/generated/media_hall.ts';
import { hall as jeong } from '../../../src/places/media_jeonggyeong/generated/jeonggyeong.ts';
import { lane } from './harness.mjs';
import { VIEWS } from './views.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { quality: { type: 'string', default: 'high' }, size: { type: 'string', default: '1280x800' } } }), [out, filter = ''] = positionals, [width, height] = values.size.split('x').map(Number);
if (!out) throw new Error('usage: capture.mjs <out dir> [filter]');
mkdirSync(out, { recursive: true });
const root = new URL('../../../', import.meta.url).pathname, map = mkdtempSync(join(tmpdir(), 'sangnam-'));
// The game gets the map with the ground of Sangnam hall, without a change to public/data.
execFileSync('python3', [root + 'assets-src/landmarks/media_jeonggyeong/ground/world_patch.py', '--out', map], { stdio: 'inherit' });
const ground = { name: 'sangnam-ground', configureServer(s) { s.middlewares.use((q, r, next) => { const n = /\/data\/(world\.json|nav\.bin)/.exec(q.url ?? ''); if (!n) return next(); r.setHeader('content-type', n[1] === 'world.json' ? 'application/json' : 'application/octet-stream'); r.end(readFileSync(join(map, n[1]))); }); } };
const server = await createServer({ root, configFile: root + 'vite.config.ts', cacheDir: root + 'node_modules/.vite-halls', logLevel: 'error', plugins: [lane(), ground], server: { port: 5400 + Math.floor(Math.random() * 300), strictPort: false, hmr: false } }); await server.listen();
// Linux needs a screen: run it with xvfb-run. A window without one gives black pictures there.
const mac = process.platform === 'darwin', browser = await chromium.launch({ channel: mac ? 'chrome' : 'chromium', headless: mac, env: mac ? process.env : { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', ...(mac ? ['--enable-gpu', '--use-angle=metal'] : ['--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11'])] });
const toGame = (h, [x, y, z]) => { const s = Math.sin(h.site.yaw), c = Math.cos(h.site.yaw), [ox, oy, oz] = h.site.origin; return [ox + x * c + z * s, oy + y, oz - x * s + z * c]; }, log = [], report = []; let failed = false;
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 }); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push(m.text().slice(0, 500)); }); page.on('pageerror', (e) => log.push('page: ' + e.message));
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=7&quality=' + values.quality); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 240000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([k, b]) => window.__game[k](...b), [m, a]); await game('start', { clockMinutes: 780, weather: 'clear' }); await game('setClock', 'manual'); await game('step', 60); await game('press', 'moveForward', 16); await game('step', 600); await page.addStyleTag({ content: 'body > *:not(canvas) { display: none !important }' });
  let clock = null;
  for (const v of VIEWS.filter((q) => new RegExp(filter).test(q.name))) {
    const h = v.hall === 'media' ? media : jeong, eye = toGame(h, v.eye), look = toGame(h, v.look); if (clock !== v.clock) { clock = v.clock; await page.evaluate((c) => window.__render.environment.setClock(c), clock); }
    // The player stands a little behind the camera, so that streets and rooms around it are loaded.
    const away = Math.hypot(look[0] - eye[0], look[2] - eye[2]), back = v.back ?? 2.6; await game('teleport', { x: eye[0] - (look[0] - eye[0]) / away * back, z: eye[2] - (look[2] - eye[2]) / away * back, y: eye[1] - 1.7 }); await game('freeCamera', { x: eye[0], y: eye[1], z: eye[2], tx: look[0], ty: look[1], tz: look[2], fov: v.fov ?? 60 }); await game('ready'); await game('step', 40);
    const perf = await game('perf'), shown = await page.evaluate(() => window.__render.scene.children.filter((o) => o.name.startsWith('media_jeonggyeong') && o.visible).map((o) => o.name)); await page.screenshot({ path: out + '/' + v.name + '.jpg', type: 'jpeg', quality: 90 });
    report.push({ name: v.name, drawCalls: perf.drawCalls, triangles: perf.triangles, gpuP50: perf.gpuP50, shown }); console.log(v.name, perf.drawCalls, perf.triangles, shown.map((q) => q.split('.').slice(1).join('.')).join(' '));
  }
  const all = await game('errors'), errors = all.filter((e) => !/baked light/.test(e.message)); if (all.length > errors.length) console.log('streets with older baked light:', all.length - errors.length); if (errors.length) { failed = true; console.log('errors', JSON.stringify(errors.slice(0, 6)).slice(0, 3000)); }
} catch (e) { failed = true; console.log(String(e.stack).slice(0, 2500)); } finally { if (log.length) console.log('browser log', [...new Set(log)].slice(0, 12).join('\n').slice(0, 4000)); writeFileSync(out + '/report.json', JSON.stringify(report, null, 1)); await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);


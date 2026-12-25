/**
 * Pictures of the three buildings in the real game: node tests/places/biz_inchon/capture.mjs <out dir> [name part ...] [--quality high] [--width 1440] [--perf]
 * Fails when the game reports an error. Needs a graphics card with WebGPU.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PLACES } from '../../../assets-src/landmarks/biz_inchon/sites.mjs';
import { OUTSIDE, SHOTS, WAIT } from './shots.mjs';
import { wiring } from './wiring.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { quality: { type: 'string', default: 'high' }, width: { type: 'string', default: '1440' }, 'no-ground': { type: 'boolean', default: false }, perf: { type: 'boolean', default: false } } }), [out, ...names] = positionals;
if (!out) throw new Error('usage: capture.mjs <out dir> [name part ...]');
const list = SHOTS.filter(([n]) => !names.length || names.some((q) => n.includes(q))); mkdirSync(out, { recursive: true });
const root = new URL('../../../', import.meta.url).pathname, server = await createServer({ root, logLevel: 'error', cacheDir: root + 'node_modules/.vite-biz-inchon', plugins: [wiring({ ground: !values['no-ground'] })], server: { port: 5900 + Math.floor(Math.random() * 90), strictPort: false, hmr: false, watch: null } }); await server.listen();
const browser = await chromium.launch({ channel: process.env.CAPTURE_CHANNEL ?? (process.platform === 'darwin' ? 'chrome' : 'chromium'), headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : ['--enable-features=Vulkan', '--use-angle=vulkan'])] });
let failed = false; const log = new Set(), counts = [];
try {
  const width = Number(values.width), page = await browser.newPage({ viewport: { width, height: Math.round((width * 9) / 16) }, deviceScaleFactor: 1 }); page.setDefaultTimeout(600000); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.add('[' + m.type() + '] ' + m.text().slice(0, 900)); }); page.on('pageerror', (e) => log.add('[pageerror] ' + e.message));
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=7&quality=' + values.quality, { timeout: 600000 }); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 900000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([f, q]) => window.__game[f](...q), [m, a]); await page.evaluate(() => window.__game.ready());
  // The game opens with a flight of the camera that wins over a camera near the player; a step forward ends it.
  const begin = async (at) => { await game('start', { seed: 7, save: null, clockMinutes: at, weather: 'clear' }); await game('step', 20); await game('press', 'moveForward', 16); await game('step', 12); await page.evaluate((t) => { const e = window.__render.environment; e.timeScale = 0; e.setWeather('clear', 0); e.setClock(t); }, at); await game('step', 8); };
  let clock = -1, near = ''; await begin(list[0][5]); clock = list[0][5];
  await page.evaluate(() => { const view = document.getElementById('view'); const hide = () => { for (const e of document.body.querySelectorAll('*')) if (e !== view && !e.contains(view)) e.style.setProperty('display', 'none', 'important'); }; hide(); new MutationObserver(hide).observe(document.body, { childList: true, subtree: true }); });
  for (const [name, id, eye, look, fov, at] of list) {
    const s = PLACES.find((p) => p.id === id), cos = Math.cos(s.yaw), sin = Math.sin(s.yaw), put = ([x, y, z]) => ({ x: s.origin[0] + x * cos + z * sin, y: s.origin[1] + y, z: s.origin[2] - x * sin + z * cos }), indoors = /_(lobby|honor|corridor|stairs|upper|lounge|stage|entry|ground|theatre|trading|boards|yellow|atrium|cafe|skylight|statue|back|floor|gallery|hall|from_stage)/.test(name);
    if (clock !== at) { await begin(at); clock = at; near = ''; } const key = id + indoors; if (near !== key) { const w = (indoors ? WAIT : OUTSIDE)[id], p = put(w); await game('teleport', { x: p.x, z: p.z, y: p.y + 0.1, yaw: s.yaw }); near = key; }
    const a = put(eye), b = put(look); await game('freeCamera', { x: a.x, y: a.y, z: a.z, tx: b.x, ty: b.y, tz: b.z, fov }); await game('ready'); await game('step', 30); await game('ready'); await game('step', 10); await page.screenshot({ path: out + '/' + name + '.jpg', type: 'jpeg', quality: 90 }); const perf = await game('perf'); counts.push({ name, draws: perf.drawCalls, triangles: perf.triangles }); console.log(name, 'draws', perf.drawCalls, 'triangles', perf.triangles, values.perf ? JSON.stringify(perf) : '');
  }
  const all = await game('errors'), stale = all.filter((e) => e.message.includes('made for other geometry')), errors = all.filter((e) => !stale.includes(e)); if (stale.length) console.log('baked street light to be made again by the parent:', [...new Set(stale.map((e) => e.message.slice(0, 120)))].join(' | ')); if (errors.length) { failed = true; console.log('game errors', JSON.stringify(errors.slice(0, 6)).slice(0, 4000)); }
} catch (e) { failed = true; console.log(String(e.stack).slice(0, 2500)); } finally { writeFileSync(out + '/log.txt', [...log].join('\n')); writeFileSync(out + '/counts.json', JSON.stringify(counts, null, 1)); if (log.size) console.log([...log].slice(0, 8).join('\n').slice(0, 3000)); await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

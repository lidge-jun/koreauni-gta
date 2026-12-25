/**
 * Pictures of the house in the real game: node tests/places/piville/capture.mjs <out dir> [name part ...] [--quality high] [--width 1440] [--plain]
 * Fails when the game reports an error. Needs a graphics card with WebGPU and a screen; without one the pictures stay black:
 * tools/remote.sh landmark-piville --gpu=linux xvfb-run -a -s "-screen 0 1920x1080x24" node tests/places/piville/capture.mjs out/piville
 * --plain: the game as it is today, to tell apart what the house changes.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { ORIGIN, toGame, YAW } from '../../../assets-src/landmarks/piville/site.mjs';
import { SHOTS } from './shots.mjs';
import { wiring } from './wiring.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { quality: { type: 'string', default: 'high' }, width: { type: 'string', default: '1440' }, plain: { type: 'boolean', default: false } } }), [out, ...names] = positionals;
if (!out) throw new Error('usage: capture.mjs <out dir> [name part ...]');
const list = SHOTS.filter(({ name }) => !names.length || names.some((q) => name.includes(q))); mkdirSync(out, { recursive: true });
const root = new URL('../../../', import.meta.url).pathname, server = await createServer({ root, logLevel: 'error', cacheDir: root + 'node_modules/.vite-piville', plugins: values.plain ? [] : [wiring()], server: { port: 5400 + Math.floor(Math.random() * 400), strictPort: false, hmr: false, watch: null } }); await server.listen();
const browser = await chromium.launch({ channel: process.env.CAPTURE_CHANNEL ?? 'chromium', headless: false, env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
let failed = false; const log = new Set(), perfs = [];
try {
  const width = Number(values.width), page = await browser.newPage({ viewport: { width, height: Math.round((width * 9) / 16) }, deviceScaleFactor: 1 }); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.add('[' + m.type() + '] ' + m.text().slice(0, 700)); }); page.on('pageerror', (e) => log.add('[pageerror] ' + e.message));
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=7&quality=' + values.quality); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 420000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  console.log(await page.evaluate(async () => { const a = await navigator.gpu?.requestAdapter(), i = a?.info; return i ? [i.vendor, i.architecture, i.device, i.description].join(' ') : 'no adapter'; }));
  const game = (m, ...a) => page.evaluate(([f, q]) => window.__game[f](...q), [m, a]); await page.evaluate(() => window.__game.ready());
  // The game opens with a flight of the camera that wins over a camera near the player; a step forward ends it.
  const begin = async (at) => { await game('start', { seed: 7, save: null, clockMinutes: at, weather: 'clear' }); await game('step', 20); await game('press', 'moveForward', 16); await game('step', 12); await page.evaluate((t) => { const e = window.__render.environment; e.timeScale = 0; e.setWeather('clear', 0); e.setClock(t); }, at); await game('step', 8); };
  let clock = null, near = '';
  await page.evaluate(() => { const view = document.getElementById('view'); const hide = () => { for (const e of document.body.querySelectorAll('*')) if (e !== view && !e.contains(view)) e.style.setProperty('display', 'none', 'important'); }; hide(); new MutationObserver(hide).observe(document.body, { childList: true, subtree: true }); });
  const put = ([x, y, z]) => { const [a, b] = toGame(x, z); return { x: a, y: ORIGIN[1] + y, z: b }; };
  for (const q of list) {
    if (clock !== q.at) { await begin(q.at); clock = q.at; near = ''; } const key = String(q.me); if (near !== key) { const p = put(q.me ?? [-12, -1, 9]); await game('teleport', { x: p.x, z: p.z, ...(q.me ? { y: p.y } : {}), yaw: YAW }); }
    const a = put(q.eye), b = put(q.look); await game('freeCamera', { x: a.x, y: a.y, z: a.z, tx: b.x, ty: b.y, tz: b.z, fov: q.fov }); await game('ready'); await game('step', 40);
    // New shaders are compiled in the background; until they are ready a simpler model stays in the picture.
    for (let i = near === '' ? 24 : 1; i > 0; i--) { await page.waitForTimeout(700); await game('step', 8); } near = key; await game('ready'); await game('step', 16);
    await page.screenshot({ path: out + '/' + q.name + '.jpg', type: 'jpeg', quality: 90 }); const p = await game('perf'); perfs.push({ name: q.name, draws: p.drawCalls, triangles: p.triangles, cpu: p.cpuP50, gpu: p.gpuP50 }); console.log(q.name, 'draws', p.drawCalls, 'triangles', p.triangles, 'cpu', p.cpuP50?.toFixed(1), 'gpu', p.gpuP50?.toFixed(1));
  }
  const errors = await game('errors'); if (errors.length) { failed = true; console.log('game errors', JSON.stringify(errors.slice(0, 6)).slice(0, 4000)); }
} catch (e) { failed = true; console.log(String(e.stack).slice(0, 2500)); } finally { writeFileSync(out + '/log.json', JSON.stringify({ log: [...log], perfs }, null, 1)); if (log.size) console.log([...log].slice(0, 10).join('\n').slice(0, 4000)); await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

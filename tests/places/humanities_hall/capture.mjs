/**
 * Pictures of 인문사회관 in the real game: node tests/places/humanities_hall/capture.mjs <out dir> [name part ...] [--quality high] [--width 1600]
 * --plain: the game as it is without this place, to tell apart what the place changes. --pause: milliseconds of real time after the player has been moved.
 * Fails when the game reports an error. Needs a graphics card with WebGPU: tools/remote.sh <lane> --gpu=lidge xvfb-run -a node tests/places/humanities_hall/capture.mjs out/shots
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PLACE, toGame } from '../../../assets-src/landmarks/humanities_hall/sites.mjs';
import { SHOTS } from './shots.mjs';
import { wiring } from './wiring.mjs';

if (process.platform === 'darwin') throw new Error('run this on one of the machines with a graphics card, through tools/remote.sh');
const { values, positionals } = parseArgs({ allowPositionals: true, options: { quality: { type: 'string', default: 'high' }, width: { type: 'string', default: '1600' }, pause: { type: 'string', default: '600' }, plain: { type: 'boolean', default: false } } }), [out, ...names] = positionals; if (!out) throw new Error('usage: capture.mjs <out dir> [name part ...]');
const chosen = SHOTS.filter(([n]) => !names.length || names.some((q) => n.includes(q))).sort((a, b) => a[4] - b[4]), list = [chosen[0], ...chosen]; // the first view is taken twice: once while everything still loads
mkdirSync(out, { recursive: true });
const root = new URL('../../../', import.meta.url).pathname, server = await createServer({ root, logLevel: 'error', cacheDir: root + 'node_modules/.vite-humanities', plugins: values.plain ? [] : [wiring()], server: { port: 5900 + Math.floor(Math.random() * 90), strictPort: false, hmr: false, watch: null } }); await server.listen();
const browser = await chromium.launch({ channel: 'chromium', headless: false, env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
let failed = false; const log = new Set(), counts = [];
try {
  const width = Number(values.width), page = await browser.newPage({ viewport: { width, height: Math.round((width * 9) / 16) }, deviceScaleFactor: 1 }); page.setDefaultTimeout(600000); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.add('[' + m.type() + '] ' + m.text().slice(0, 900)); }); page.on('pageerror', (e) => log.add('[pageerror] ' + e.message));
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=7&quality=' + values.quality, { timeout: 600000 }); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 900000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([f, q]) => window.__game[f](...q), [m, a]); await game('ready');
  // The game opens with a flight of the camera that wins over a camera near the player; a step forward ends it.
  const begin = async (at) => { await game('start', { seed: 7, save: null, clockMinutes: at, weather: 'clear' }); await game('step', 20); await game('press', 'moveForward', 16); await game('step', 12); await page.evaluate((t) => { const e = window.__render.environment; e.timeScale = 0; e.setWeather('clear', 0); e.setClock(t); }, at); await game('step', 8); };
  await page.evaluate(() => { const view = document.getElementById('view'), hide = () => { for (const e of document.body.querySelectorAll('*')) if (e !== view && !e.contains(view)) e.style.setProperty('display', 'none', 'important'); }; hide(); new MutationObserver(hide).observe(document.body, { childList: true, subtree: true }); });
  const put = ([x, y, z]) => { const [gx, gz] = toGame(PLACE, x, z); return { x: gx, y: PLACE.origin[1] + y, z: gz }; }; let clock = -1, near = '';
  for (const [name, eye, look, fov, at, wait] of list) {
    if (clock !== at) { await begin(at); clock = at; near = ''; } if (near !== wait.join()) { const p = put(wait); await game('teleport', { x: p.x, z: p.z, y: p.y + 0.1, yaw: PLACE.yaw }); near = wait.join(); await game('step', 10); await game('ready'); await page.waitForTimeout(Number(values.pause)); await game('step', 20); }
    const a = put(eye), b = put(look); await game('freeCamera', { x: a.x, y: a.y, z: a.z, tx: b.x, ty: b.y, tz: b.z, fov }); await game('ready'); await game('step', 30); await game('ready'); await page.waitForTimeout(600); await game('step', 12); await page.screenshot({ path: out + '/' + name + '.jpg', type: 'jpeg', quality: 90 }); const perf = await game('perf'); counts.push({ name, draws: perf.drawCalls, triangles: perf.triangles, gpu: perf.gpuP50 }); console.log(name, 'draws', perf.drawCalls, 'triangles', perf.triangles, 'gpu ms', perf.gpuP50?.toFixed?.(1));
  }
  const all = await game('errors'), stale = all.filter((e) => e.message.includes('made for other geometry')), errors = all.filter((e) => !stale.includes(e)); if (stale.length) console.log('baked street light to be made again by the parent:', [...new Set(stale.map((e) => e.message.slice(0, 160)))].join(' | ')); if (errors.length) { failed = true; console.log('game errors', JSON.stringify(errors.slice(0, 6)).slice(0, 4000)); }
} catch (e) { failed = true; console.log(String(e.stack).slice(0, 2500)); } finally { writeFileSync(out + '/log.txt', [...log].join('\n')); writeFileSync(out + '/counts.json', JSON.stringify(counts, null, 1)); if (log.size) console.log([...log].slice(0, 8).join('\n').slice(0, 3000)); await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

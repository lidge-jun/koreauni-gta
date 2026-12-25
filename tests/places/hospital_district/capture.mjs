/**
 * Pictures of the hospital district in the real game: node tests/places/hospital_district/capture.mjs <out dir> [name part ...] [--quality high] [--width 1600] [--deployed] [--headed]
 * --deployed borrows the other lanes' files from the published build, for checkouts that hold code only. Fails when the game reports an error. Needs a card with WebGPU; where the headless browser only gets a software adapter, use xvfb-run -a and --headed.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { SITES } from '../../../src/places/hospital_district/generated/district.ts';
import { readNav } from '../../../src/world/nav.ts';
import { deployed } from './deployed.mjs';
import { SHOTS } from './shots.mjs';
import { wiring } from './wiring.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { quality: { type: 'string', default: 'high' }, width: { type: 'string', default: '1600' }, deployed: { type: 'boolean', default: false }, headed: { type: 'boolean', default: false } } }), [out, ...names] = positionals; if (!out) throw new Error('usage: capture.mjs <out dir> [name part ...]');
const list = SHOTS.filter(([n]) => !names.length || names.some((q) => n.includes(q))).sort((a, b) => a[5] - b[5]); mkdirSync(out, { recursive: true });
const root = new URL('../../../', import.meta.url).pathname, raw = readFileSync(root + 'public/data/nav.bin'), T = readNav(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)).terrain;
const height = (x, z) => { const gx = (x - T.x0) / T.step, gz = (z - T.z0) / T.step, i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, k = j * T.nx + i, [a, b, c, d] = [T.h[k], T.h[k + 1], T.h[k + T.nx], T.h[k + T.nx + 1]]; return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v); };
const place = (id, [x, y, z]) => { if (id === 'game') return { x, y: height(x, z) + y, z }; const s = SITES.find((q) => q.id === id), c = Math.cos(s.yaw), n = Math.sin(s.yaw); return { x: s.origin[0] + x * c + z * n, y: s.origin[1] + y, z: s.origin[2] - x * n + z * c }; };
const server = await createServer({ root, logLevel: 'error', cacheDir: root + 'node_modules/.vite-hospital-district', plugins: [wiring(), ...(values.deployed ? [await deployed()] : [])], server: { port: 5400 + Math.floor(Math.random() * 400), strictPort: false, hmr: false, watch: null } }); await server.listen();
const browser = await chromium.launch({ channel: 'chromium', headless: !values.headed, env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', ...(values.headed ? ['--ozone-platform=x11'] : [])] });
let failed = false; const log = new Set(), counts = [];
try {
  const width = Number(values.width), page = await browser.newPage({ viewport: { width, height: Math.round((width * 9) / 16) }, deviceScaleFactor: 1 }); page.setDefaultTimeout(600000); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.add('[' + m.type() + '] ' + m.text().slice(0, 900)); }); page.on('pageerror', (e) => log.add('[pageerror] ' + e.message));
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=7&quality=' + values.quality, { timeout: 600000 }); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 900000 }); const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([f, q]) => window.__game[f](...q), [m, a]); await game('ready');
  // The game opens with a flight of the camera that wins over a camera near the player; a step forward ends it.
  const begin = async (at) => { await game('start', { seed: 7, save: null, clockMinutes: at, weather: 'clear' }); await game('step', 20); await game('press', 'moveForward', 16); await game('step', 12); await page.evaluate((t) => { const e = window.__render?.environment; if (!e) return; e.timeScale = 0; e.setWeather('clear', 0); e.setClock(t); }, at); await game('step', 8); };
  await page.evaluate(() => { const view = document.getElementById('view'), hide = () => { for (const e of document.body.querySelectorAll('*')) if (e !== view && !e.contains(view)) e.style.setProperty('display', 'none', 'important'); }; hide(); new MutationObserver(hide).observe(document.body, { childList: true, subtree: true }); }); let clock = -1, first = false;
  for (const [name, id, eye, look, fov, at] of list) {
    if (clock !== at) { await begin(at); clock = at; first = true; } const a = place(id, eye), b = place(id, look), inside = name.includes('_in_'), back = Math.hypot(a.x - b.x, a.z - b.z) || 1;
    // The player waits close by but out of the picture, so that the rooms and the people around are there.
    const me = { x: a.x + ((a.x - b.x) / back) * (inside ? 0.5 : 2.5), z: a.z + ((a.z - b.z) / back) * (inside ? 0.5 : 2.5) }; await game('teleport', { ...me, ...(inside ? { y: a.y - 1.6 } : {}), yaw: 0 }); await game('freeCamera', { x: a.x, y: a.y, z: a.z, tx: b.x, ty: b.y, tz: b.z, fov }); await game('ready'); await game('step', 60); await game('ready'); await game('step', 40);
    // Shaders that the game has never drawn are still being compiled at the first stop.
    if (first) { for (let i = 0; i < 6; i++) { await page.waitForTimeout(1500); await game('step', 30); } first = false; } await page.screenshot({ path: out + '/' + name + '.jpg', type: 'jpeg', quality: 91 }); const perf = await game('perf'); counts.push([name, perf.drawCalls, perf.triangles]); console.log(name, 'draws', perf.drawCalls, 'triangles', perf.triangles);
  }
  const all = await game('errors'), stale = all.filter((e) => e.message.includes('was made for other geometry')), errors = all.filter((e) => !stale.includes(e)); if (stale.length) console.log('baked street light no longer fits:', [...new Set(stale.map((e) => /street (\S+)/.exec(e.message)?.[1]))].join(' ')); if (errors.length) { failed = true; console.log('game errors', JSON.stringify(errors.slice(0, 6)).slice(0, 4000)); }
} catch (e) { failed = true; console.log(String(e.stack).slice(0, 2500)); } finally { writeFileSync(out + '/log.txt', [...log].join('\n')); if (log.size) console.log([...log].slice(0, 8).join('\n').slice(0, 3000)); await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

/**
 * Pictures of both landmarks in the real game: node tests/places/sk_samsung/capture.mjs <out dir> [name part ...] [--quality high] [--width 1440]
 * Fails when the game reports an error. Needs a graphics card with WebGPU.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { PLACES } from '../../../assets-src/landmarks/sk_samsung/sites.mjs';
import { wiring } from './wiring.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { quality: { type: 'string', default: 'high' }, width: { type: 'string', default: '1440' }, 'no-ground': { type: 'boolean', default: false } } }), [out, ...names] = positionals;
if (!out) throw new Error('usage: capture.mjs <out dir> [name part ...]');
const DAY = 11 * 60, DUSK = 21 * 60, sk = 'sk_future', ss = 'samsung_centennial';
/** place, eye and target in the frame of the building, field of view, clock. stand: where the player waits, so that the rooms are loaded. */
const SHOTS = [
  ['sk_front_day', sk, [2, 3, 34], [4, 12, 0], 76, DAY], ['sk_front_night', sk, [2, 3, 34], [4, 12, 0], 76, DUSK], ['sk_detail_day', sk, [22, 6, 12], [19, 10, 0], 60, DAY], ['sk_entrance_day', sk, [0.6, 0.7, 15], [0, 4.6, 0], 62, DAY], ['sk_entrance_night', sk, [-3, 0.6, 13], [0.6, 3.6, 0], 62, DUSK], ['sk_corner_day', sk, [-56, 0, 14], [-24, 8, -14], 60, DAY], ['sk_rear_day', sk, [33, 7.4, -58], [32, 11, -38], 74, DAY], ['sk_far_day', sk, [-20, 26, 210], [10, 8, 0], 30, DAY], ['sk_middle_day', sk, [0, 6, 100], [8, 9, 0], 50, DAY],
  ['sk_lobby_day', sk, [-24, 1.7, -11.6], [6, 2.2, -5], 78, DAY], ['sk_lobby_night', sk, [-24, 1.7, -11.6], [6, 2.2, -5], 78, DUSK], ['sk_door_in_day', sk, [0, 1.65, -13], [0, 2.2, 0], 70, DAY], ['sk_atrium_day', sk, [0, 1.75, -18.6], [0, 6.4, -40], 84, DAY], ['sk_atrium_up_day', sk, [3, 1.7, -21.4], [-1, 14, -31], 88, DAY], ['sk_atrium_night', sk, [0, 1.75, -18.6], [0, 6.4, -40], 84, DUSK], ['sk_gallery_day', sk, [-3, 7.2, -43], [1.5, 6.6, -20], 80, DAY], ['sk_carrels_day', sk, [-8.4, 1.65, -19], [-9.6, 1.5, -40], 74, DAY], ['sk_lounge_day', sk, [13.6, 1.7, -19.4], [36, 1.8, -15.4], 74, DAY], ['sk_lounge_night', sk, [13.6, 1.7, -19.4], [36, 1.8, -15.4], 74, DUSK],
  ['ss_front_day', ss, [10, 1.4, 27], [1, 11, 0], 78, DAY], ['ss_front_night', ss, [10, 1.4, 27], [1, 11, 0], 78, DUSK], ['ss_entrance_day', ss, [-6.4, 0.7, 11.5], [1.2, 3.4, 0], 66, DAY], ['ss_entrance_night', ss, [-6.4, 0.7, 11.5], [1.2, 3.4, 0], 66, DUSK], ['ss_corner_day', ss, [66, 0.2, 26], [16, 8, -14], 56, DAY], ['ss_museum_side_day', ss, [58, 0.6, -27], [30, 8, -27], 66, DAY], ['ss_far_day', ss, [20, 24, 200], [-10, 8, 0], 30, DAY],
  ['ss_entry_day', ss, [0.6, 1.7, -4], [0, 2.4, -20], 74, DAY], ['ss_atrium_day', ss, [-1, 1.75, -14.6], [0.6, 3.6, -30], 84, DAY], ['ss_atrium_night', ss, [-1, 1.75, -14.6], [0.6, 3.6, -30], 84, DUSK], ['ss_skylight_day', ss, [-5, 1.6, -19], [1.5, 15, -26], 90, DAY], ['ss_floor_day', ss, [0, 6.7, -11.6], [0, 0, -24.5], 84, DAY], ['ss_cafe_front_day', ss, [-1.8, 1.7, -21], [-13, 1.9, -25], 74, DAY], ['ss_cafe_day', ss, [-11.6, 1.7, -20.4], [-20, 1.5, -28], 78, DAY], ['ss_museum_day', ss, [11.9, 1.7, -24.8], [22, 1.6, -26], 80, DAY], ['ss_museum_cases_day', ss, [20.4, 1.7, -20.4], [14.6, 1.1, -32], 78, DAY], ['ss_lounge_day', ss, [-3.2, 1.7, -35.8], [11, 1.1, -43], 80, DAY], ['ss_stairs_day', ss, [-7, 1.7, -30.4], [-13, 3.4, -37], 80, DAY], ['ss_gallery_day', ss, [9, 6.7, -32.4], [-6, 4.6, -18], 80, DAY],
];
const list = SHOTS.filter(([n]) => !names.length || names.some((q) => n.includes(q))); mkdirSync(out, { recursive: true });
const root = new URL('../../../', import.meta.url).pathname, server = await createServer({ root, logLevel: 'error', cacheDir: root + 'node_modules/.vite-sk-samsung', plugins: [wiring({ ground: !values['no-ground'] })], server: { port: 5400 + Math.floor(Math.random() * 400), strictPort: false, hmr: false } }); await server.listen();
const browser = await chromium.launch({ channel: process.env.CAPTURE_CHANNEL ?? (process.platform === 'darwin' ? 'chrome' : 'chromium'), headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : ['--enable-features=Vulkan', '--use-angle=vulkan'])] });
let failed = false; const log = new Set();
try {
  const width = Number(values.width), page = await browser.newPage({ viewport: { width, height: Math.round((width * 9) / 16) }, deviceScaleFactor: 1 }); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.add('[' + m.type() + '] ' + m.text().slice(0, 700)); }); page.on('pageerror', (e) => log.add('[pageerror] ' + e.message));
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=7&quality=' + values.quality); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 420000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([f, q]) => window.__game[f](...q), [m, a]); await page.evaluate(() => window.__game.ready()); // The game opens with a flight of the camera that wins over a camera near the player; a step forward ends it.
  const begin = async (at) => { await game('start', { seed: 7, save: null, clockMinutes: at, weather: 'clear' }); await game('step', 20); await game('press', 'moveForward', 16); await game('step', 12); await page.evaluate((t) => { const e = window.__render.environment; e.timeScale = 0; e.setWeather('clear', 0); e.setClock(t); }, at); await game('step', 8); };
  await begin(DAY); let clock = DAY, near = '';
  await page.evaluate(() => { const view = document.getElementById('view'); const hide = () => { for (const e of document.body.querySelectorAll('*')) if (e !== view && !e.contains(view)) e.style.setProperty('display', 'none', 'important'); }; hide(); new MutationObserver(hide).observe(document.body, { childList: true, subtree: true }); });
  for (const [name, id, eye, look, fov, at] of list) {
    const s = PLACES.find((p) => p.id === id), cos = Math.cos(s.yaw), sin = Math.sin(s.yaw), put = ([x, y, z]) => ({ x: s.origin[0] + x * cos + z * sin, y: s.origin[1] + y, z: s.origin[2] - x * sin + z * cos });
    if (clock !== at) { await begin(at); clock = at; near = ''; } const inside = eye[2] < -1 && !name.includes('rear') && !name.includes('side'), key = id + inside;
    if (near !== key) { const p = put(inside ? (id === sk ? [6.8, 0, -13.4] : [-3, 0, -6]) : [id === sk ? -14 : 12, 0, 9]); await game('teleport', { x: p.x, z: p.z, ...(inside ? { y: p.y } : {}), yaw: s.yaw }); near = key; }
    const a = put(eye), b = put(look); await game('freeCamera', { x: a.x, y: a.y, z: a.z, tx: b.x, ty: b.y, tz: b.z, fov }); await game('ready'); await game('step', 40); await page.screenshot({ path: out + '/' + name + '.jpg', type: 'jpeg', quality: 90 }); const perf = await game('perf'); console.log(name, 'draws', perf.drawCalls, 'triangles', perf.triangles);
  }
  const all = await game('errors'), stale = all.filter((e) => e.message.includes('was made for other geometry')), errors = all.filter((e) => !stale.includes(e)); if (stale.length) console.log('baked street light to be made again by the parent:', [...new Set(stale.map((e) => /street (\S+)/.exec(e.message)?.[1]))].join(' ')); if (errors.length) { failed = true; console.log('game errors', JSON.stringify(errors.slice(0, 6)).slice(0, 4000)); }
} catch (e) { failed = true; console.log(String(e.stack).slice(0, 2500)); } finally { writeFileSync(out + '/log.txt', [...log].join('\n')); if (log.size) console.log([...log].slice(0, 8).join('\n').slice(0, 3000)); await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

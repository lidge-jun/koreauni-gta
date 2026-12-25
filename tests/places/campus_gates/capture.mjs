/**
 * Pictures of the gates in the real game: node tests/places/campus_gates/capture.mjs <out dir> [name part ...] [--quality high] [--width 1600] [--headed]
 * Fails when the game reports an error. Needs a graphics card with WebGPU; run it with tools/remote.sh.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { height, toGame } from '../../../assets-src/landmarks/campus_gates/world.mjs';
import { site } from '../../../assets-src/landmarks/campus_gates/sites.mjs';
import { wiring } from './wiring.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { quality: { type: 'string', default: 'high' }, width: { type: 'string', default: '1600' }, headed: { type: 'boolean', default: false } } }), [out, ...names] = positionals; if (!out) throw new Error('usage: capture.mjs <out dir> [name part ...]');
const DAY = 11 * 60, DUSK = 20 * 60 + 30;
/** name, site, eye and target in its frame (heights above its origin), field of view, clock. game: positions are game coordinates with heights above the ground. */
const SHOTS = [
  ['jeonghu_street', 'jeonghu', [1.6, 1.3, 9.2], [-0.6, 1.2, -6], 66, DAY], ['jeonghu_wide', 'jeonghu', [-2.6, 1.9, 7.4], [1.4, 1.3, -1], 80, DAY], ['jeonghu_inside', 'jeonghu', [-1.6, 2.3, -7.5], [0.6, 0.6, 3], 70, DAY], ['jeonghu_climb', 'jeonghu', [-0.6, 2.2, -5], [-2.4, 5.2, -45], 66, DAY], ['jeonghu_board', 'jeonghu', [1.2, 3.6, -9], [-5.2, 3.6, -16], 66, DAY], ['jeonghu_night', 'jeonghu', [1.6, 1.3, 9.2], [-0.6, 1.2, -6], 66, DUSK], ['jeonghu_down', 'jeonghu', [-1.2, 8.8, -40], [-1.6, 2, 0], 60, DAY],
  ['beophu_street', 'beophu', [-3, 1.0, 21], [-0.5, 3.4, -4], 66, DAY], ['beophu_pier', 'beophu', [1.5, 2.6, 8.5], [5.6, 3.6, 0], 62, DAY], ['beophu_inside', 'beophu', [-1.5, 2.6, -17], [0, 2.8, 4], 66, DAY], ['beophu_barrier', 'beophu', [-2.6, 2.6, -34], [2.6, 1.6, -22], 66, DAY], ['beophu_night', 'beophu', [-3, 1.0, 21], [-0.5, 3.4, -4], 66, DUSK],
  ['haesong_road', 'haesong', [-31, -2.6, 13], [-4, 4.6, -5], 62, DAY], ['haesong_front', 'haesong', [3, 1.6, 34], [0.5, 5, 0], 62, DAY], ['haesong_corner', 'haesong', [-33, -3.6, -28], [-6, 4.5, -12], 62, DAY], ['haesong_entrance', 'haesong', [-3, 1.5, 11], [2, 1.9, 0], 66, DAY], ['haesong_night', 'haesong', [-31, -2.6, 13], [-4, 4.6, -5], 62, DUSK], ['haesong_back', 'haesong', [-12, 0.5, -36], [0, 1.6, -21], 66, DAY],
  ['haesong_in_hall', 'haesong', [1.7, 1.65, -1.6], [0.5, 1.7, -14], 78, DAY], ['haesong_in_tables', 'haesong', [6.9, 1.65, -1.8], [11, 1.1, -16], 76, DAY], ['haesong_in_stair', 'haesong', [-0.8, 1.65, -7.2], [4.4, 3.6, -13], 82, DAY], ['haesong_in_reading', 'haesong', [-3.6, 5.7, -1.6], [10, 5.6, -4], 78, DAY], ['haesong_in_night', 'haesong', [1.7, 1.65, -1.6], [0.5, 1.7, -14], 78, DUSK],
  ['law_new_front', 'game', [-84, 1.7, -286], [-122, 9, -287], 72, DAY], ['law_old_front', 'game', [-58, 1.7, -293.5], [-48, 8, -268], 74, DAY], ['law_cj', 'game', [-92, 1.7, -309], [-70, 7, -318], 72, DAY],
  ['anam_east', 'game', [70, 1.7, -25], [58, 2, -55], 66, DAY], ['anam_west', 'game', [2.3, 1.7, 44.3], [-16, 2, 40], 72, DAY], ['anam_east_walk', 'game', [52, 1.7, -26], [80, 1.8, -62], 62, DAY], ['anam_gate_side', 'game', [8, 1.7, 36], [-10, 2, 22], 66, DAY],
  ['bugaksan_gate', 'bugaksan_gate', [3, 1.8, 14], [0, 1.4, 0], 70, DAY], ['bugaksan_fence', 'bugaksan_gate', [-6, 2.2, 9], [-24, 0.5, 3], 66, DAY],
  ['science_south', 'science_south', [0.8, 1.7, 14], [0, 2, -4], 66, DAY], ['science_south_booth', 'science_south', [0.6, 2.2, -4], [-3, 1.8, -13], 66, DAY], ['science_north', 'science_north', [1.4, 1.8, 13], [-2.6, 2.2, 0], 66, DAY], ['science_north_side', 'science_north', [4.2, 1.8, -10], [-3.6, 2.2, 0], 66, DAY],
];
const list = SHOTS.filter(([n]) => !names.length || names.some((q) => n.includes(q))); mkdirSync(out, { recursive: true });
const root = new URL('../../../', import.meta.url).pathname, server = await createServer({ root, logLevel: 'error', cacheDir: root + 'node_modules/.vite-campus-gates', plugins: [wiring()], server: { port: 5400 + Math.floor(Math.random() * 400), strictPort: false, hmr: false } }); await server.listen();
const browser = await chromium.launch({ channel: 'chromium', headless: !values.headed, env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', ...(values.headed ? ['--ozone-platform=x11'] : [])] });
let failed = false; const log = new Set();
try {
  const width = Number(values.width), page = await browser.newPage({ viewport: { width, height: Math.round((width * 9) / 16) }, deviceScaleFactor: 1 }); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.add('[' + m.type() + '] ' + m.text().slice(0, 700)); }); page.on('pageerror', (e) => log.add('[pageerror] ' + e.message));
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=7&quality=' + values.quality); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 420000 }); const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([f, q]) => window.__game[f](...q), [m, a]); await game('ready');
  const begin = async (at) => { await game('start', { seed: 7, save: null, clockMinutes: at, weather: 'clear' }); await game('step', 20); await game('press', 'moveForward', 16); await game('step', 12); await page.evaluate((t) => { const e = window.__render?.environment; if (!e) return; e.timeScale = 0; e.setWeather('clear', 0); e.setClock(t); }, at); await game('step', 8); }; await begin(DAY); let clock = DAY;
  await page.evaluate(() => { const view = document.getElementById('view'), hide = () => { for (const e of document.body.querySelectorAll('*')) if (e !== view && !e.contains(view)) e.style.setProperty('display', 'none', 'important'); }; hide(); new MutationObserver(hide).observe(document.body, { childList: true, subtree: true }); });
  for (const [name, id, eye, look, fov, at] of list) {
    if (clock !== at) { await begin(at); clock = at; } const s = id === 'game' ? null : site(id), put = (p) => { if (!s) return { x: p[0], y: height(p[0], p[2]) + p[1], z: p[2] }; const [x, z] = toGame(s, p[0], p[2]); return { x, y: s.origin[1] + p[1], z }; }, a = put(eye), b = put(look), inside = name.includes('_in_') && s; if (!inside) a.y = Math.max(a.y, height(a.x, a.z) + 1.2);
    // The player waits close by but out of the picture, so that the rooms and the people around are there.
    const back = Math.hypot(a.x - b.x, a.z - b.z), me = inside ? put([1.5, 0, -3.5]) : { x: a.x + ((a.x - b.x) / back) * 2.5, z: a.z + ((a.z - b.z) / back) * 2.5 }; await game('teleport', { x: me.x, z: me.z, ...(inside ? { y: s.origin[1] } : {}), yaw: 0 }); await game('freeCamera', { x: a.x, y: a.y, z: a.z, tx: b.x, ty: b.y, tz: b.z, fov }); await game('ready'); await game('step', 60); await game('ready'); await game('step', 30); await page.screenshot({ path: out + '/' + name + '.jpg', type: 'jpeg', quality: 90 }); const perf = await game('perf'); console.log(name, 'draws', perf.drawCalls, 'triangles', perf.triangles);
  }
  const all = await game('errors'), stale = all.filter((e) => e.message.includes('was made for other geometry')), errors = all.filter((e) => !stale.includes(e)); if (stale.length) { failed = true; console.log('baked street light no longer fits:', [...new Set(stale.map((e) => /street (\S+)/.exec(e.message)?.[1]))].join(' ')); } if (errors.length) { failed = true; console.log('game errors', JSON.stringify(errors.slice(0, 6)).slice(0, 4000)); }
} catch (e) { failed = true; console.log(String(e.stack).slice(0, 2500)); } finally { writeFileSync(out + '/log.txt', [...log].join('\n')); if (log.size) console.log([...log].slice(0, 8).join('\n').slice(0, 3000)); await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

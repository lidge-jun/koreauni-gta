// Pictures of the district in the real game, with d2_wiring.patch applied while the files are served.
// node tests/places/beophu_district/shots.mjs [name] [--list shots.json] [--out dir] [--quality high] [--without]
// Needs a graphics card with WebGPU and the assets of the whole game in public/assets.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { wiring } from './wiring.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { list: { type: 'string', default: new URL('shots.json', import.meta.url).pathname }, quality: { type: 'string', default: 'high' }, out: { type: 'string', default: 'out/beophu_district' }, width: { type: 'string', default: '1600' }, /* other stands than the generated ones, to look at the models */ stands: { type: 'string', default: '' }, /* only these files of the patch */ only: { type: 'string', default: '' }, /* the game as it is, to compare the cost */ without: { type: 'boolean', default: false } } }), only = new RegExp(positionals[0] ?? '.');
mkdirSync(values.out, { recursive: true });
const root = new URL('../../../', import.meta.url).pathname, server = await createServer({ root, logLevel: 'error', cacheDir: root + 'node_modules/.vite-beophu', plugins: values.without ? [] : [wiring(values.only), ...(values.stands ? [{ name: 'other-stands', enforce: 'pre', load: (id) => (id.split('?')[0].endsWith('beophu_district/generated/stands.ts') ? readFileSync(values.stands, 'utf8') : null) }] : [])], server: { port: 5500 + Math.floor(Math.random() * 400), strictPort: false, hmr: false, watch: null } }); await server.listen();
const mac = process.platform === 'darwin', browser = await chromium.launch({ channel: mac ? 'chrome' : 'chromium', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', ...(mac ? ['--enable-features=WebGPU', '--use-angle=metal'] : ['--enable-features=Vulkan', '--use-angle=vulkan'])] });
let failed = false; const log = [], rows = [];
try {
  const width = Number(values.width), page = await browser.newPage({ viewport: { width, height: Math.round(width * 9 / 16) }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push('[' + m.type() + '] ' + m.text().slice(0, 600)); }); page.on('pageerror', (e) => log.push('[pageerror] ' + e.message));
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=1234&quality=' + values.quality); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 300000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([n, b]) => window.__game[n](...b), [m, a]); let now = null;
  for (const q of JSON.parse(readFileSync(values.list, 'utf8')).filter((v) => only.test(v.name))) {
    const minutes = q.clock ?? 800, weather = q.weather ?? 'clear';
    if (now !== minutes + weather) { now = minutes + weather; const save = { version: 1, seed: 1234, savedAt: new Date(0).toISOString(), clockMinutes: minutes, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 0, credits: 0, warningPoints: 0 }, missions: { opening: { state: 'done', step: 0, best: null } }, collectibles: [], unlockedRespawns: [], progress: {} }; await game('start', { seed: 1234, clockMinutes: minutes, weather, save }); }
    // me: where the player stands. eye and look: the camera, with heights above the player's feet.
    const back = q.eye ? Math.hypot(q.eye[0] - q.look[0], q.eye[2] - q.look[2]) : 1, me = q.me ?? [q.eye[0] + (q.eye[0] - q.look[0]) / back * 2.5, q.eye[2] + (q.eye[2] - q.look[2]) / back * 2.5];
    await game('teleport', { x: me[0], z: me[1], yaw: q.yaw ?? 0 }); const y = (await game('state')).player.position.y; if (!rows.length) { await game('step', 240); await page.waitForTimeout(4000); }
    if (q.eye) await game('freeCamera', { x: q.eye[0], y: y + q.eye[1], z: q.eye[2], tx: q.look[0], ty: y + q.look[1], tz: q.look[2], fov: q.fov ?? 60 }); else { await game('freeCamera', null); await game('look', q.yaw ?? 0, q.pitch ?? -0.1); }
    await game('ready'); await game('step', q.ticks ?? 200); await page.waitForTimeout(600); await game('step', 12);
    if (!q.hud) await page.addStyleTag({ content: 'body, body * { visibility: hidden !important } #view { visibility: visible !important }' }); await page.screenshot({ path: values.out + '/' + q.name + '.jpg', type: 'jpeg', quality: 90 });
    const p = await game('perf'); rows.push({ name: q.name, drawCalls: p.drawCalls, triangles: p.triangles, cpuP50: p.cpuP50, gpuP50: p.gpuP50 }); console.log(JSON.stringify(rows.at(-1)));
  }
  const errors = await game('errors'); if (errors.length) { failed = true; console.log('errors', JSON.stringify(errors.slice(0, 6)).slice(0, 4000)); } writeFileSync(values.out + '/report.json', JSON.stringify({ rows, errors, log }, null, 1));
} catch (e) { failed = true; console.log(String(e.stack).slice(0, 2500)); } finally { if (log.length) console.log([...new Set(log)].slice(0, 14).join('\n').slice(0, 4000)); await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

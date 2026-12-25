/**
 * The same places on two maps, as the player sees them:
 * tools/remote.sh <lane> --gpu=linux xvfb-run -a -s "-screen 0 1920x1080x24" node tools/terrain/shoot.mjs <out dir> [name part ...] [--before DIR] [--clock 900]
 * --before: folder with an older world.json and nav.bin. Every place is then taken twice, <name>_a with that map and <name>_b with the present one.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { before: { type: 'string' }, clock: { type: 'string', default: '900' }, quality: { type: 'string', default: 'high' } } }), [out, ...parts] = positionals; if (!out) throw new Error('usage: shoot.mjs <out dir> [name part ...]');
const shots = JSON.parse(readFileSync(new URL('shots.json', import.meta.url), 'utf8')).filter((s) => !parts.length || parts.some((p) => s.name.includes(p))); mkdirSync(out, { recursive: true });
const maps = [...(values.before ? [['a', values.before]] : []), ['b', 'public/data']]; for (const [, d] of maps) if (!existsSync(join(d, 'world.json'))) throw new Error('no map in ' + d);
const browser = await chromium.launch({ channel: 'chromium', headless: false, env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
let failed = false; const report = [];
for (const [tag, dir] of maps) {
  const map = { name: 'map', configureServer(s) { s.middlewares.use((q, r, next) => { const n = /\/data\/(world\.json|nav\.bin)$/.exec(q.url?.split('?')[0] ?? ''); if (!n) { next(); return; } const b = readFileSync(join(dir, n[1])); r.setHeader('content-type', n[1] === 'world.json' ? 'application/json' : 'application/octet-stream'); r.setHeader('content-length', b.length); r.end(b); }); } };
  const server = await createServer({ logLevel: 'error', plugins: [map], server: { port: 5400 + Math.floor(Math.random() * 400), hmr: false, watch: null } }); await server.listen(); const log = new Set(), page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  try {
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.add('[' + m.type() + '] ' + m.text().slice(0, 300)); }); page.on('pageerror', (e) => log.add('[pageerror] ' + e.message));
    await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=7&quality=' + values.quality); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 420000 });
    const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
    if (!report.length) console.log(await page.evaluate(async () => { const i = (await navigator.gpu?.requestAdapter())?.info; return i ? [i.vendor, i.architecture, i.description].join(' ') : 'no adapter'; }));
    const game = (m, ...a) => page.evaluate(([f, q]) => window.__game[f](...q), [m, a]); await game('ready');
    // The opening flight of the camera ends with the first step forwards.
    await game('start', { seed: 7, save: null, clockMinutes: Number(values.clock), weather: 'clear' }); await game('step', 20); await game('press', 'moveForward', 16); await game('step', 12);
    await page.evaluate((t) => { const e = window.__render.environment; e.timeScale = 0; e.setWeather('clear', 0); e.setClock(t); }, Number(values.clock)); await page.addStyleTag({ content: 'body > *:not(#view):not(:has(#view)), #ui, #start { display: none !important }' });
    // The first place waits longer: ground and shaders are still on their way.
    for (const s of shots) {
      const [x, z] = s.eye, [tx, tz] = s.look, h = await page.evaluate((q) => [window.__city.height(q[0], q[1]), window.__city.height(q[2], q[3])], [x, z, tx, tz]);
      await game('teleport', { x: x - (tx - x) * 0.4, z: z - (tz - z) * 0.4, yaw: 0 }); const pose = { x, y: h[0] + (s.up ?? 1.7), z, tx, ty: h[1] + (s.at ?? 0.7), tz, fov: s.fov ?? 62 }; await game('freeCamera', pose); await game('ready');
      for (let i = 0; i < 400; i++) { await game('step', 1); if (i > 4 && (await game('state')).counts.pendingLoads === 0) break; } for (let i = s === shots[0] ? 60 : 8; i > 0; i--) { await page.waitForTimeout(400); await game('step', 8); } await game('freeCamera', pose); await game('step', 30);
      await page.screenshot({ path: join(out, s.name + '_' + tag + '.jpg'), type: 'jpeg', quality: 90 }); console.log(tag, s.name);
    }
    const errors = await game('errors'); if (errors.length) { failed = true; console.log('game errors', JSON.stringify(errors.slice(0, 5)).slice(0, 2000)); }
  } catch (e) { failed = true; console.log(String(e.stack).slice(0, 2000)); } finally { report.push({ map: dir, log: [...log] }); console.log([...log].slice(0, 6).join('\n')); await page.close(); await server.close(); }
}
writeFileSync(join(out, 'log.json'), JSON.stringify(report, null, 1)); await browser.close(); process.exit(failed ? 1 : 0);

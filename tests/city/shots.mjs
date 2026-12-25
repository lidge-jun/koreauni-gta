// Review pictures and draw counts on this machine's own GPU: node tests/city/shots.mjs <folder> [view ...] [--clock 840] [--weather clear] [--modules city|all]
// CHROMIUM names the browser's program when Playwright's own copy is not installed. A view is a name from VIEWS below, a name from src/city/dev/views.mjs, or x,z,tx,tz[,ty[,y]] in metres.
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { VIEWS as CITY } from '../../src/city/dev/views.mjs';
const eye = (x, z, tx, tz, ty = 1.4, y = 1.7, fov = 68) => ({ x, z, tx, tz, ty, y, fov });
const VIEWS = {
  hall_lawn: eye(-150, -55, -150, -180, 1.7), hall_side: eye(-100, -90, -200, -130, 1.2), gate: eye(12, 24, -6, -40, 2.5), plaza: eye(-28, 4, -80, -60, 1.6),
  banner: eye(-161, -108, -168, -100, 2.6, 1.7, 60), bed: eye(-245, 74, -254, 60, 0.6, 1.7, 65),
  board: eye(-149.2, -90.3, -151, -86, 1.2, 1.6, 55), rack: eye(-131.5, 118.2, -136, 121.5, 0.6, 1.6, 60), park: eye(-590, 474, -604, 484, 0.9),
  aegineung: eye(-630, 487, -597, 487, 1.2), aegineung_road: eye(-582, 345, -592, 262, 1.5), squirrel: eye(-196, -147, -176, -168, 1.4), science: eye(-694, 398, -650, 352, 1.4),
  chamsari: eye(-416.5, 360, -414.2, 432, 1.8), chamsari_mid: eye(-414.8, 418, -412.4, 480, 1.6), ogeori: eye(-392, 640, -425, 596, 2.6), ogeori_north: eye(-413, 640, -404, 560, 2.4), godaeap: eye(97, -60, 52, -2, 2.4), godaeap_up: eye(-30, 98, 14, 44, 2.4), alley: eye(-370, 430.8, -393.1, 431.5, 1.8),
};
const { values, positionals } = parseArgs({ allowPositionals: true, options: { clock: { type: 'string', default: '840' }, weather: { type: 'string', default: 'clear' }, quality: { type: 'string', default: 'high' }, modules: { type: 'string', default: 'city' }, root: { type: 'string', default: '.' } } });
const [out = 'out/shots', ...names] = positionals, all = Object.fromEntries(Object.values(CITY).flat().map((v) => [v.name, v]));
const views = (names.length ? names : Object.keys(VIEWS)).map((n) => { const v = VIEWS[n] ?? all[n] ?? (/^-?[\d.]+,/.test(n) ? eye(...n.split(',').map(Number)) : null); if (!v) throw new Error('no view named ' + n); return { ...v, name: n.replace(/,/g, '_') }; });
const few = { name: 'few-modules', enforce: 'pre', transform: (code, id) => (values.modules === 'city' && id.includes('src/app/modules.ts') ? "import { createModule as world } from '../world/module.ts'; import { createModule as physics } from '../physics/module.ts'; import { createModule as city } from '../city/module.ts'; import { createModule as campus } from '../places/campus/module.ts'; export const MODULES = [world, physics, city, campus];" : null) };
mkdirSync(out, { recursive: true });
const server = await createServer({ root: values.root, logLevel: 'error', plugins: [few], server: { port: 5700 + Math.floor(Math.random() * 200), hmr: false, watch: null } }); await server.listen();
const browser = await chromium.launch({ ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chromium' }), headless: true, args: ['--enable-unsafe-webgpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }), log = new Set(), report = []; let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 }); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.add('[' + m.type() + '] ' + m.text().slice(0, 400)); }); page.on('pageerror', (e) => log.add('[pageerror] ' + e.stack));
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=1234&quality=' + values.quality); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 180000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([k, b]) => window.__game[k](...b), [m, a]); await game('ready'); await game('start', { quality: values.quality, clockMinutes: Number(values.clock), weather: values.weather }); await page.addStyleTag({ content: '#ui,#start{display:none!important}' });
  for (const v of views) {
    const h = await page.evaluate((q) => [window.__city.height(q.x, q.z), window.__city.height(q.tx, q.tz)], v); await game('freeCamera', { x: v.x, y: v.abs ? v.y : h[0] + v.y, z: v.z, tx: v.tx, ty: v.abs ? v.ty : h[1] + v.ty, tz: v.tz, fov: v.fov ?? 60 });
    await page.evaluate(async () => { const g = window.__game, end = performance.now() + 120000; for (let calm = 0; calm < 8 && performance.now() < end;) { await g.step(1); if (g.state().counts.pendingLoads === 0) calm++; else { calm = 0; await new Promise((f) => setTimeout(f, 30)); } } });
    await game('step', 60); await page.screenshot({ path: out + '/' + v.name + '.jpg', type: 'jpeg', quality: 90 }); // The sun's cameras take turns, so one frame says little about the number of draws.
    const p = await page.evaluate(async () => { const g = window.__game, n = 24, sum = { drawCalls: 0, triangles: 0 }; let last; for (let i = 0; i < n; i++) { await g.step(1); last = await g.perf(); sum.drawCalls += last.drawCalls / n; sum.triangles += last.triangles / n; } return { ...last, drawCalls: Math.round(sum.drawCalls), triangles: Math.round(sum.triangles) }; }), s = await page.evaluate(() => window.__city.stats()); report.push({ view: v.name, drawCalls: p.drawCalls, triangles: p.triangles, instances: s.instances, cpu: +p.cpuP50?.toFixed(2), gpu: +(p.gpuP50 ?? 0).toFixed(2) }); console.log(JSON.stringify(report.at(-1)));
  }
  const mean = (k) => Math.round(report.reduce((n, r) => n + r[k], 0) / report.length * 10) / 10; console.log('mean draws', mean('drawCalls'), 'triangles', Math.round(mean('triangles')));
} catch (e) { failed = true; console.error('stopped:', e.message); } finally { if (log.size) console.log([...log].slice(0, 12).join('\n')); writeFileSync(out + '/report.json', JSON.stringify(report, null, 1)); await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

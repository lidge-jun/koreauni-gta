// The actors in the real game, with the real simulation: pictures, draw calls, triangles and GPU time at fixed places.
// node tests/actors/street.mjs <folder> [view ...]    CHROMIUM names the browser's program when Playwright's own copy is not installed.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';
const NIGHT = { clock: 1290, weather: 'clear' }, RAIN = { clock: 1290, weather: 'rain' }, DAY = { clock: 840, weather: 'clear' };
const eye = (sky, x, z, tx, tz, ty = 1.2, y = 1.7, fov = 60) => ({ sky, x, z, tx, tz, ty, y, fov });
const VIEWS = {
  day_ogeori: eye(DAY, -392, 640, -425, 596, 1.6), day_chamsari: eye(DAY, -416.5, 360, -414.2, 432, 1.6), day_campus: eye(DAY, -150, -55, -150, -150, 1.4), day_plaza: eye(DAY, -40, 10, -80, -60, 1.4),
  night_ogeori: eye(NIGHT, -392, 640, -425, 596, 1.6), night_chamsari: eye(NIGHT, -416.5, 360, -414.2, 432, 1.6),
  rain_ogeori: eye(RAIN, -392, 640, -425, 596, 1.6), rain_chamsari: eye(RAIN, -416.5, 360, -414.2, 432, 1.6),
};
/** The player drives by night: key of the vehicle, weather. */
const DRIVES = { drive_night: ['sedan', NIGHT], drive_rain: ['sedan', RAIN], drive_ambulance: ['ambulance', RAIN], ride_scooter: ['scooter', DAY] };
const [out = 'out/street', ...names] = process.argv.slice(2), list = names.length ? names : [...Object.keys(VIEWS), ...Object.keys(DRIVES)]; mkdirSync(out, { recursive: true });
// ROOT names another checkout, for a comparison under the same load.
const server = await createServer({ root: process.env.ROOT ?? '.', logLevel: 'silent', server: { port: 5900 + Math.floor(Math.random() * 90), hmr: false, watch: null } }); await server.listen();
const browser = await chromium.launch({ ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chromium' }), headless: true, args: ['--enable-unsafe-webgpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }), log = new Set(), report = []; let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 }); page.setDefaultTimeout(300000); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.add('[' + m.type() + '] ' + m.text().slice(0, 500)); }); page.on('pageerror', (e) => log.add('[pageerror] ' + e.stack));
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=1234&quality=high'); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 240000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([k, b]) => window.__game[k](...b), [m, a]); await page.addStyleTag({ content: '#ui,#start{display:none!important}' });
  const save = async (name) => {
    await page.screenshot({ path: out + '/' + name + '.jpg', type: 'jpeg', quality: 90 });
    const p = await page.evaluate(async () => { const g = window.__game, n = 60, sum = { drawCalls: 0, triangles: 0, actors: 0, people: 0, vehicles: 0 }; let last; for (let i = 0; i < n; i++) { await g.step(1); last = await g.perf(); const a = window.__actors.stats(); sum.drawCalls += last.drawCalls / n; sum.triangles += last.triangles / n; sum.actors += a.triangles / n; sum.people += a.people / n; sum.vehicles += a.vehicles / n; } return { ...last, ...sum }; });
    report.push({ view: name, drawCalls: Math.round(p.drawCalls), triangles: Math.round(p.triangles), actorTriangles: Math.round(p.actors), people: Math.round(p.people), vehicles: Math.round(p.vehicles), cpu: +p.cpuP50.toFixed(2), gpu: p.gpuP50 === null ? null : +p.gpuP50.toFixed(2) }); console.log(JSON.stringify(report.at(-1)));
  };
  await game('start', { quality: 'high', seed: 1234, clockMinutes: 840, weather: 'clear', save: null }); await game('step', 600); // The first start still loads the simulation's street.
  for (const n of list) {
    const v = VIEWS[n], d = DRIVES[n]; if (!v && !d) throw new Error('no view named ' + n); const sky = v ? v.sky : d[1]; await game('freeCamera', null); await game('start', { quality: 'high', seed: 1234, clockMinutes: sky.clock, weather: sky.weather, save: null });
    if (v) {
      await game('teleport', { x: v.x + (v.x - v.tx) * 0.06, z: v.z + (v.z - v.tz) * 0.06 }); const h = await page.evaluate((q) => [window.__city.height(q.x, q.z), window.__city.height(q.tx, q.tz)], v); await game('freeCamera', { x: v.x, y: h[0] + v.y, z: v.z, tx: v.tx, ty: h[1] + v.ty, tz: v.tz, fov: v.fov }); await game('step', 900); await save(n);
    } else {
      await game('teleport', { x: -411, z: 560 }); const id = await game('spawnVehicle', d[0]); const at = await page.evaluate((k) => { const a = window.__actors.agents().find((q) => q.id === k); return a ? { x: a.x, z: a.z } : null; }, id); if (at) await game('teleport', { x: at.x + 1.9, z: at.z }); if ((await game('enterNearestVehicle')) === null) { console.log(n + ': could not get in'); }
      const r = await game('driveTo', -409, 470, { maxSpeed: 9, timeoutTicks: 700 }).catch((e) => ({ reason: e.message })); console.log(n, JSON.stringify(r.reason)); await game('press', 'throttle', 12, 0.5); await save(n); await game('press', 'brake', 14, 0.8); await page.screenshot({ path: out + '/' + n + '_brake.jpg', type: 'jpeg', quality: 90 }); if ((await game('state')).vehicle) { await game('press', 'brake', 60, 1); await game('press', 'interact', 2); await game('step', 90); }
    }
  }
  const mean = (k) => Math.round(report.reduce((s, r) => s + (r[k] ?? 0), 0) / Math.max(1, report.length) * 10) / 10; console.log('mean draws', mean('drawCalls'), 'triangles', Math.round(mean('triangles')), 'gpu ms', mean('gpu')); const errors = await game('errors'); if (errors.length) console.log('game errors', JSON.stringify(errors.slice(0, 6)).slice(0, 2500));
} catch (e) { failed = true; console.error('stopped:', e.message); } finally { if (log.size) console.log([...log].slice(0, 12).join('\n')); writeFileSync(out + '/report.json', JSON.stringify(report, null, 1)); await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

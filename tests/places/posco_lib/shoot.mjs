// Pictures of both buildings in the real game: node tests/places/posco_lib/shoot.mjs <shots.json> <out dir> [--quality high]
// The coordinator connects the module later, so src/app/modules.ts and src/contracts/place.ts are patched in memory only.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer, loadConfigFromFile } from 'vite';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { quality: { type: 'string', default: 'high' }, only: { type: 'string', default: '' }, width: { type: 'string', default: '1600' }, height: { type: 'string', default: '900' } } });
const [list, out] = positionals;
if (!list || !out) throw new Error('usage: shoot.mjs <shots.json> <out dir>');
const root = new URL('../../../', import.meta.url).pathname, IDS = ['6913139', '469055517'];
const connect = {
  name: 'posco-lib-connect', enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('/src/contracts/place.ts')) return code.includes("'" + IDS[0] + "'") ? null : code.replace('PLACE_BUILDING_IDS: readonly string[] = [', 'PLACE_BUILDING_IDS: readonly string[] = [' + IDS.map((i) => "'" + i + "',").join(''));
    if (id.endsWith('/src/app/modules.ts')) return code.includes('posco_lib') ? null : "import { createModule as poscoLib } from '../places/posco_lib/module.ts';\n" + code.replace(/city, campus,/, 'city, campus, poscoLib,');
    return null;
  },
};
const { config } = await loadConfigFromFile({ command: 'serve', mode: 'development' }, root + 'vite.config.ts');
const server = await createServer({ ...config, configFile: false, root, cacheDir: root + 'node_modules/.vite-posco', plugins: [connect, ...config.plugins], logLevel: 'error', server: { ...config.server, port: 5300 + Math.floor(Math.random() * 600), strictPort: false, hmr: false } });
await server.listen();
mkdirSync(out, { recursive: true });
const linux = process.platform === 'linux';
// CHROME names a browser that is already installed, for machines without the one this Playwright asks for.
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chromium' }), headless: !linux, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', ...(linux ? ['--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11'] : ['--use-angle=metal'])] });
const log = [], report = [];
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: Number(values.width), height: Number(values.height) }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push(m.text().slice(0, 700)); });
  page.on('pageerror', (e) => log.push('pageerror ' + e.message));
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=7&quality=' + values.quality);
  await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 240000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null);
  if (boot) throw new Error('boot failed: ' + boot);
  const game = (method, ...args) => page.evaluate(([m, a]) => window.__game[m](...a), [method, args]);
  await game('ready');
  await game('start', { clockMinutes: 11 * 60, weather: 'clear' });
  await game('setClock', 'manual');
  for (let i = 0; i < 6; i++) await game('step', 200); // the opening flight owns the camera until it lands
  const { h, step, x0, z0, nx } = JSON.parse(readFileSync(root + 'public/data/world.json', 'utf8')).terrain;
  const ground = (x, z) => { const i = Math.floor((x - x0) / step), j = Math.floor((z - z0) / step), u = (x - x0) / step - i, v = (z - z0) / step - j, k = j * nx + i; return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + nx] * (1 - u) + h[k + nx + 1] * u) * v; };
  await page.addStyleTag({ content: 'body > *:not(canvas) { display: none !important }' });
  const sites = {};
  for (const n of ['lg_posco', 'central_library']) sites[n] = JSON.parse(/= (\{.*\});/.exec(readFileSync(root + 'src/places/posco_lib/generated/' + n + '.ts', 'utf8'))[1]);
  for (const s of JSON.parse(readFileSync(list, 'utf8'))) {
    if (values.only && !values.only.split(',').some((o) => s.name.includes(o))) continue;
    const site = sites[s.site], sin = Math.sin(site.yaw), cos = Math.cos(site.yaw), [ox, oy, oz] = site.origin;
    const put = ([x, y, z]) => ({ x: ox + x * cos + z * sin, y: oy + y, z: oz - x * sin + z * cos });
    const eye = put(s.eye), look = put(s.look), stand = put(s.stand ?? s.eye);
    // Out of doors the height of the eye counts from the ground.
    if (s.eye[2] > 0 || s.outside) eye.y = ground(eye.x, eye.z) + s.eye[1];
    await page.evaluate(([c, w]) => { window.__render.environment.setClock(c); window.__render.environment.setWeather(w, 0); }, [s.clock ?? 660, s.weather ?? 'clear']);
    // Rooms lie above each other, so a height is given there. Out of doors the ground decides.
    // The player waits behind the camera.
    const away = Math.hypot(look.x - eye.x, look.z - eye.z), back = s.third || s.stand ? 0 : s.back ?? 1.3, where = { x: stand.x - (look.x - eye.x) / away * back, z: stand.z - (look.z - eye.z) / away * back, yaw: site.yaw + (s.turn ?? 0) };
    await game('teleport', s.eye[2] < 0 && !s.outside ? { ...where, y: stand.y - (s.stand ? 0 : 1.5) } : where);
    if (s.third) { await game('freeCamera', null); await game('look', site.yaw + (s.turn ?? 0), s.pitch ?? -0.1); }
    else await game('freeCamera', { x: eye.x, y: eye.y, z: eye.z, tx: look.x, ty: look.y, tz: look.z, fov: s.fov ?? 62 });
    for (let i = 0; i < 40; i++) { await game('step', 3); await page.waitForTimeout(60); }
    await page.waitForTimeout(300);
    for (let i = 0; i < 12; i++) await game('step', 1);
    await page.screenshot({ path: out + '/' + s.name + '.jpg', type: 'jpeg', quality: 90 });
    const p = await game('perf');
    report.push({ name: s.name, drawCalls: p.drawCalls, triangles: p.triangles, cpuP50: p.cpuP50, gpuP50: p.gpuP50 });
    console.log(s.name, 'draws', p.drawCalls, 'triangles', p.triangles);
  }
  const errors = await game('errors');
  if (errors.length) { failed = true; console.log('errors', JSON.stringify(errors.slice(0, 6)).slice(0, 3000)); }
} catch (e) { failed = true; console.log(String(e.stack ?? e).slice(0, 1500)); } finally { if (log.length) console.log('browser log', [...new Set(log)].slice(0, 12).join('\n').slice(0, 5000)); writeFileSync(out + '/report.json', JSON.stringify(report, null, 1)); await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

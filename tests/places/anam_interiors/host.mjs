// The game as it will be after the merge: this lane's module, building ids and map patch are applied while the files are served.
// node tests/places/anam_interiors/host.mjs [shots.json] [out dir] [--quality high] [--name part of a shot name]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { BUILDING_IDS, SITES } from '../../../src/places/anam_interiors/sites.ts';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { quality: { type: 'string', default: 'high' }, name: { type: 'string', default: '' }, width: { type: 'string', default: '1440' }, height: { type: 'string', default: '900' }, plain: { type: 'boolean', default: false } } });
const [list = 'tests/places/anam_interiors/shots.json', out = join(homedir(), '.cache/koreauni-gta/shots/anam_interiors')] = positionals;
const root = new URL('../../../', import.meta.url).pathname, data = join(homedir(), '.cache/koreauni-gta/scratch/anam_interiors/data');
execFileSync('python3', [root + 'assets-src/landmarks/anam_interiors/ground/world_patch.py', '--out', data], { stdio: 'inherit' });
mkdirSync(out, { recursive: true });
const swap = (code, from, to) => { if (!code.includes(from)) throw new Error('the merge changes are out of date: no "' + from + '"'); return code.replace(from, to); };
const merged = {
  name: 'anam-merged', enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('/src/app/modules.ts') && !code.includes('anam_interiors')) return swap(swap(code, 'import { createModule as audio }', "import { createModule as anamInteriors } from '../places/anam_interiors/module.ts';\nimport { createModule as audio }"), 'hanaSci, actors', 'hanaSci, anamInteriors, actors');
    if (id.endsWith('/src/contracts/place.ts') && !code.includes(BUILDING_IDS[0])) return swap(code, 'PLACE_BUILDING_IDS: readonly string[] = [', 'PLACE_BUILDING_IDS: readonly string[] = [' + BUILDING_IDS.map((b) => JSON.stringify(b)).join(', ') + ',');
    return null;
  },
  configureServer(s) { s.middlewares.use((q, r, next) => { const n = /\/data\/(world\.json|nav\.bin)/.exec(q.url ?? ''); if (!n) return next(); r.setHeader('content-type', n[1] === 'world.json' ? 'application/json' : 'application/octet-stream'); r.end(readFileSync(join(data, n[1]))); }); },
};
// --plain shows the game as it is today, to tell apart what the merge changes.
const server = await createServer({ root, logLevel: 'error', plugins: values.plain ? [] : [merged], cacheDir: root + 'node_modules/.vite-anam', server: { port: 5900 + Math.floor(Math.random() * 200), strictPort: false, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ channel: process.env.ANAM_BROWSER ?? 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-features=WebGPU', '--use-angle=metal', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: +values.width, height: +values.height }, deviceScaleFactor: 1 }), log = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push('[' + m.type() + '] ' + m.text().slice(0, 700)); });
  page.on('pageerror', (e) => log.push('[pageerror] ' + e.message));
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=1234&quality=' + values.quality);
  await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 300000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null);
  if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([n, b]) => window.__game[n](...b), [m, a]);
  /** Site frame to game. */
  const at = (id, [x, y, z]) => { const s = SITES.find((q) => q.id === id); if (!s) throw new Error('unknown site ' + id); const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw); return { x: s.origin[0] + x * cos + z * sin, y, z: s.origin[2] - x * sin + z * cos }; };
  let clock = null;
  const begin = async (minutes, weather) => {
    const key = minutes + weather; if (key === clock) return; clock = key;
    const save = { version: 1, seed: 1234, savedAt: new Date(0).toISOString(), clockMinutes: minutes, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 0, credits: 0, warningPoints: 0 }, missions: { opening: { state: 'done', step: 0, best: null } }, collectibles: [], unlockedRespawns: [], progress: {} };
    await game('start', { seed: 1234, clockMinutes: minutes, weather, save });
  };
  const perf = []; let last = null;
  for (const q of JSON.parse(readFileSync(list, 'utf8')).filter((s) => new RegExp(values.name).test(s.name))) {
    await begin(q.clock ?? 780, q.weather ?? 'clear');
    const eye = at(q.site, q.eye), look = at(q.site, q.look), me = q.me ? at(q.site, q.me) : { x: eye.x + 24, z: eye.z + 24 };
    await game('teleport', { x: me.x, z: me.z, ...(q.me ? { y: q.me[1] } : {}) });
    await game('freeCamera', { ...eye, tx: look.x, ty: look.y, tz: look.z, fov: q.fov ?? 65 });
    await game('ready'); await game('step', 40);
    // New shaders are compiled in the background; a model stays out of the picture until its own are ready.
    await page.waitForTimeout(q.site === last ? 500 : 3500); last = q.site; await game('step', 24);
    await page.addStyleTag({ content: 'body, body * { visibility: hidden !important } #view { visibility: visible !important }' }).catch(() => {});
    await page.screenshot({ path: join(out, q.name + '.jpg'), type: 'jpeg', quality: 90 });
    const p = await game('perf'); perf.push({ name: q.name, draws: p.drawCalls, triangles: p.triangles, cpu: p.cpuP50, gpu: p.gpuP50 });
    console.log(q.name, 'draws', p.drawCalls, 'triangles', p.triangles, 'cpu p50', p.cpuP50.toFixed(1), 'gpu p50', p.gpuP50?.toFixed(1));
  }
  const errors = await game('errors');
  if (errors.length) { failed = true; console.log('errors', JSON.stringify(errors.slice(0, 6)).slice(0, 4000)); }
  if (log.length) console.log([...new Set(log)].slice(0, 12).join('\n').slice(0, 4000));
  writeFileSync(join(out, 'log.json'), JSON.stringify({ errors, log, perf }, null, 1));
} catch (e) { failed = true; console.log(String(e.stack).slice(0, 2500)); } finally { await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

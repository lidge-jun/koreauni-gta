// The game as it will be after the merge: this lane's module, building ids and map patch are applied while the files are served.
// node tests/places/hana_sci/host.mjs <shots.json | walk> <out dir> [--quality high] [--name part of a shot name]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { quality: { type: 'string', default: 'high' }, name: { type: 'string', default: '' }, width: { type: 'string', default: '1440' }, height: { type: 'string', default: '900' } } });
const [list = 'tests/places/hana_sci/shots.json', out = 'out/hana_sci'] = positionals;
const root = new URL('../../../', import.meta.url).pathname, data = join(homedir(), '.cache/koreauni-gta/scratch/hana_sci/data');
execFileSync('python3', [root + 'assets-src/landmarks/hana_sci/ground/world_patch.py', '--out', data], { stdio: 'inherit' });
// Grass and the aprons between chunks must stay out of the openings.
const mesh = join(data, 'mesh.ts');
execFileSync('patch', ['-s', '-o', mesh, root + 'src/city/ground/mesh.ts', root + 'assets-src/landmarks/hana_sci/ground/city_mesh.patch']);
mkdirSync(out, { recursive: true });
const merged = {
  name: 'hana-sci-merged', enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('/src/app/modules.ts')) return code.replace("import { createModule as medice }", "import { createModule as hanaSci } from '../places/hana_sci/module.ts';\nimport { createModule as medice }").replace('campus, actors', 'campus, hanaSci, actors');
    if (id.endsWith('/src/contracts/place.ts')) return code.replace("  '393234307',", "  '803710534', '804525738', '26628700',\n  '393234307',");
    if (id.endsWith('/src/city/ground/mesh.ts')) return readFileSync(mesh, 'utf8');
    return null;
  },
  configureServer(s) { s.middlewares.use((q, r, next) => { const n = /\/data\/(world\.json|nav\.bin)/.exec(q.url ?? ''); if (!n) return next(); r.setHeader('content-type', n[1] === 'world.json' ? 'application/json' : 'application/octet-stream'); r.end(readFileSync(join(data, n[1]))); }); },
};
const server = await createServer({ root, logLevel: 'error', plugins: [merged], cacheDir: root + 'node_modules/.vite-hana-sci', server: { port: 5700 + Math.floor(Math.random() * 200), strictPort: false } });
await server.listen();
const browser = await chromium.launch({ channel: process.env.HANA_SCI_BROWSER ?? 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-features=WebGPU', '--use-angle=metal', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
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
  const S = { o: [-673.0, 386.835], yaw: 0.541059 }, sin = Math.sin(S.yaw), cos = Math.cos(S.yaw);
  const at = ([x, y, z]) => ({ x: S.o[0] + x * cos + z * sin, y, z: S.o[1] - x * sin + z * cos });
  let clock = null;
  const begin = async (minutes, weather) => {
    const key = minutes + weather; if (key === clock) return; clock = key;
    const save = { version: 1, seed: 1234, savedAt: new Date(0).toISOString(), clockMinutes: minutes, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 0, credits: 0, warningPoints: 0 }, missions: { opening: { state: 'done', step: 0, best: null } }, collectibles: [], unlockedRespawns: [], progress: {} };
    await game('start', { seed: 1234, clockMinutes: minutes, weather, save });
  };
  for (const q of JSON.parse(readFileSync(list, 'utf8')).filter((s) => new RegExp(values.name).test(s.name))) {
    await begin(q.clock ?? 780, q.weather ?? 'clear');
    const eye = at(q.eye), look = at(q.look), me = at(q.me ?? [-20, 0, -30]);
    await game('teleport', { x: me.x, z: me.z, ...(q.me ? { y: q.me[1] } : {}) });
    await game('freeCamera', { ...eye, tx: look.x, ty: look.y, tz: look.z, fov: q.fov ?? 65 });
    await game('ready'); await game('step', 40); await page.waitForTimeout(400); await game('step', 24);
    await page.addStyleTag({ content: 'body, body * { visibility: hidden !important } #view { visibility: visible !important }' }).catch(() => {});
    await page.screenshot({ path: join(out, q.name + '.jpg'), type: 'jpeg', quality: 90 });
    const p = await game('perf'); console.log(q.name, 'draws', p.drawCalls, 'triangles', p.triangles, 'cpu p50', p.cpuP50.toFixed(1), 'gpu p50', p.gpuP50?.toFixed(1));
  }
  const errors = await game('errors');
  if (errors.length) { failed = true; console.log('errors', JSON.stringify(errors.slice(0, 6)).slice(0, 4000)); }
  if (log.length) console.log([...new Set(log)].slice(0, 12).join('\n').slice(0, 4000));
  writeFileSync(join(out, 'log.json'), JSON.stringify({ errors, log }, null, 1));
} catch (e) { failed = true; console.log(String(e.stack).slice(0, 2500)); } finally { await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

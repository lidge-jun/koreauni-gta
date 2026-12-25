// The game as it will be after the merge: module, map patch and room names are applied while the files are served, nothing on disk changes.
// tools/remote.sh science-plaza --gpu=lidge xvfb-run -a -s "-screen 0 1920x1080x24" node tests/places/science_plaza/capture.mjs [shots.json] [out dir] [--name part of a shot name] [--quality high] [--before]
// --before leaves the map and the modules as they are, to compare.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';

if (process.platform === 'darwin') throw new Error('pictures are taken on the remote graphics cards only: use tools/remote.sh');
const { values, positionals } = parseArgs({ allowPositionals: true, options: { quality: { type: 'string', default: 'high' }, name: { type: 'string', default: '' }, width: { type: 'string', default: '1600' }, height: { type: 'string', default: '900' }, before: { type: 'boolean', default: false } } });
const [list = 'tests/places/science_plaza/shots.json', out = 'out/science_plaza'] = positionals, root = new URL('../../../', import.meta.url).pathname, data = join(root, 'out/science_plaza_map');
mkdirSync(out, { recursive: true });
// A map that already carries the plaza is served as it is.
const patch = root + 'assets-src/landmarks/science_plaza/ground/world_patch.py', patched = spawnSync('python3', [patch, '--check']).status === 0;
if (!patched) execFileSync('python3', [patch, '--out', data], { stdio: 'inherit' });
const merged = {
  name: 'science-plaza-merged', enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('/src/app/modules.ts') || code.includes('science_plaza')) return null;
    return code.replace("import { createModule as medice }", "import { createModule as sciencePlaza } from '../places/science_plaza/module.ts';\nimport { createModule as medice }").replace('hanaSci,', 'hanaSci, sciencePlaza,');
  },
  configureServer(s) { if (!patched) s.middlewares.use((q, r, next) => { const n = /\/data\/(world\.json|nav\.bin)/.exec(q.url ?? ''); if (!n) return next(); r.setHeader('content-type', n[1] === 'world.json' ? 'application/json' : 'application/octet-stream'); r.end(readFileSync(join(data, n[1]))); }); },
};
const server = await createServer({ root, logLevel: 'error', plugins: values.before ? [] : [merged], cacheDir: root + 'node_modules/.vite-science-plaza', server: { host: '127.0.0.1', port: 5900 + Math.floor(Math.random() * 90), strictPort: false } });
await server.listen();
const browser = await chromium.launch({ channel: 'chromium', headless: false, env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' },
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
let failed = false; const log = [];
try {
  const page = await browser.newPage({ viewport: { width: +values.width, height: +values.height }, deviceScaleFactor: 1 }), report = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push('[' + m.type() + '] ' + m.text().slice(0, 700)); });
  page.on('pageerror', (e) => log.push('[pageerror] ' + e.message));
  // The first adapter request fails while the GPU process starts, so ask until a real one answers.
  await page.route('**/blank.html', (q) => q.fulfill({ contentType: 'text/html', body: '<title>blank</title>' })); await page.goto(server.resolvedUrls.local[0] + 'blank.html');
  const gpu = await page.evaluate(async () => { for (let i = 0; i < 60; i++) { const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }); if (a && !a.info.isFallbackAdapter) return a.info.vendor + ' ' + a.info.architecture; await new Promise((f) => setTimeout(f, 250)); } return null; });
  if (!gpu) throw new Error('no hardware WebGPU adapter');
  console.log('gpu', gpu);
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=1234&quality=' + values.quality);
  await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 300000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null);
  if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([n, b]) => window.__game[n](...b), [m, a]);
  const S = { o: [-612.3, 526.1], yaw: 0.51557 }, sin = Math.sin(S.yaw), cos = Math.cos(S.yaw), at = ([x, y, z]) => ({ x: S.o[0] + x * cos + z * sin, y, z: S.o[1] - x * sin + z * cos });
  let clock = null;
  const begin = async (minutes, weather) => {
    const key = minutes + weather; if (key === clock) return; clock = key;
    const save = { version: 1, seed: 1234, savedAt: new Date(0).toISOString(), clockMinutes: minutes, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 0, credits: 0, warningPoints: 0 }, missions: { opening: { state: 'done', step: 0, best: null } }, collectibles: [], unlockedRespawns: [], progress: {} };
    await game('start', { seed: 1234, clockMinutes: minutes, weather, save });
  };
  for (const q of JSON.parse(readFileSync(list, 'utf8')).filter((s) => new RegExp(values.name).test(s.name))) {
    await begin(q.clock ?? 780, q.weather ?? 'clear');
    const eye = at(q.eye), look = at(q.look), me = at(q.me ?? [2, 8.5, 80]);
    await game('teleport', { x: me.x, z: me.z, y: q.me ? q.me[1] : 8.5 });
    await game('freeCamera', { ...eye, tx: look.x, ty: look.y, tz: look.z, fov: q.fov ?? 65 });
    // Streets and rooms that come into range arrive beside the game. Until the rooms are there, closed panes stand in for them.
    for (let i = 0; i < 12; i++) { await game('ready'); await game('step', 20); await page.waitForTimeout(400); }
    await page.addStyleTag({ content: 'body, body * { visibility: hidden !important } #view { visibility: visible !important }' }).catch(() => {});
    await page.screenshot({ path: join(out, q.name + '.jpg'), type: 'jpeg', quality: 90 });
    const p = await game('perf'), row = { name: q.name, draws: p.drawCalls, triangles: p.triangles, cpu: +p.cpuP50.toFixed(1), gpu: p.gpuP50 && +p.gpuP50.toFixed(1) }; report.push(row); console.log(JSON.stringify(row));
  }
  const errors = await game('errors');
  if (errors.length) { failed = true; console.log('errors', JSON.stringify(errors.slice(0, 6)).slice(0, 4000)); }
  if (log.length) console.log([...new Set(log)].slice(0, 12).join('\n').slice(0, 4000));
  writeFileSync(join(out, 'log.json'), JSON.stringify({ gpu, report, errors, log }, null, 1));
} catch (e) { failed = true; console.log(String(e.stack).slice(0, 2500)); console.log(log.slice(0, 20).join('\n').slice(0, 4000)); } finally { await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

// Review pictures of the city: tools/remote.sh w2 --gpu xvfb-run -a -s "-screen 0 1920x1080x24" node src/city/dev/shoot.mjs [set] [--quality high] [--clock 990] [--weather clear]
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { wireRender } from '../../render/dev/wire.mjs';
import { VIEWS } from './views.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { quality: { type: 'string', default: 'high' }, clock: { type: 'string', default: '840' }, weather: { type: 'string', default: 'clear' }, out: { type: 'string', default: 'out/city' }, tag: { type: 'string', default: '' }, /** the first renderer of src/app instead of src/render */ old: { type: 'boolean', default: false }, light: { type: 'string', default: 'review' }, eval: { type: 'string', default: '' }, /** 'city' starts only the map, physics and city; 'all' is the real game */ modules: { type: 'string', default: 'city' } } });
// 'review' lowers the bloom and exposure of the first renderer so that surfaces can be judged; 'game' leaves it alone.
const CALM = [[/bloom\(colour, [\d.]+, [\d.]+, [\d.]+\)/, 'bloom(colour, 0.06, 0.3, 2.5)'], [/toneMappingExposure = 1 \+ night \* [\d.]+/, 'toneMappingExposure = 1 + night * 0.6'], [/environmentIntensity = [\d.]+/, 'environmentIntensity = 0.2'], [/fill\.intensity = [\d.]+ \+ [\d.]+/, 'fill.intensity = 0.12 + 0.1']];
const calm = { name: 'review-light', enforce: 'pre', transform(code, id) { if (values.modules === 'city' && id.includes('src/app/modules.ts')) return "import { createModule as world } from '../world/module.ts'; import { createModule as physics } from '../physics/module.ts'; import { createModule as city } from '../city/module.ts'; export const MODULES = [world, physics, city];"; if (!values.old || values.light !== 'review' || !id.includes('src/app/renderer.ts')) return null; for (const [from, to] of CALM) { if (!from.test(code)) console.log('review light: nothing to change for', String(from)); code = code.replace(from, to); } return code; } };
const wanted = positionals.length ? positionals : ['chamsari'], views = wanted.flatMap((w) => VIEWS[w] ?? Object.values(VIEWS).flat().filter((v) => v.name === w));
if (!views.length) throw new Error(`no views named ${wanted}`);
mkdirSync(values.out, { recursive: true });
const server = await createServer({ logLevel: 'error', plugins: values.old ? [calm] : [calm, wireRender()], server: { port: 5700 + Math.floor(Math.random() * 200), strictPort: false, hmr: false } }); await server.listen();
const browser = await chromium.launch({ channel: 'chromium', headless: false, env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const log = [], report = []; let failed = false, last = '';
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push(`[${m.type()}] ${m.text()}`); }); page.on('pageerror', (e) => log.push(`[pageerror] ${e.stack}`));
  const t0 = Date.now(); await page.goto(`${server.resolvedUrls.local[0]}?test=1&seed=1234&quality=${values.quality}`);
  await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 90000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error(`boot failed: ${boot}`);
  const game = (m, ...a) => page.evaluate(([k, b]) => window.__game[k](...b), [m, a]);
  await game('ready'); console.log('ready after', Date.now() - t0, 'ms'); await game('start', { quality: values.quality, clockMinutes: Number(values.clock), weather: values.weather });
  await page.addStyleTag({ content: '#ui,#start{display:none!important}' });
  if (values.eval) console.log('eval', JSON.stringify(await page.evaluate(values.eval)));
  for (const v of views) {
    const sky = [v.clock ?? Number(values.clock), v.weather ?? values.weather]; if (sky.join() !== last) { last = sky.join(); await game('start', { quality: values.quality, clockMinutes: sky[0], weather: sky[1] }); }
    const pose = await page.evaluate((q) => { const w = window.__city?.height; return { ...q, h: w ? w(q.x, q.z) : null, th: w ? w(q.tx, q.tz) : null }; }, v);
    if (pose.h === null) throw new Error('the height probe is missing: open the page with ?test=1');
    await game('freeCamera', { x: v.x, y: v.abs ? v.y : pose.h + v.y, z: v.z, tx: v.tx, ty: v.abs ? v.ty : pose.th + v.ty, tz: v.tz, fov: v.fov ?? 60 });
    await page.evaluate(async () => { const g = window.__game, end = performance.now() + 90000; for (let calm = 0; calm < 8 && performance.now() < end;) { await g.step(1); if (g.state().counts.pendingLoads === 0) calm++; else { calm = 0; await new Promise((f) => setTimeout(f, 30)); } } });
    await game('step', 90); const file = `${values.out}/${v.name}${values.tag}.jpg`; await page.screenshot({ path: file, type: 'jpeg', quality: 92 });
    const perf = await game('perf'), city = await page.evaluate(() => window.__city.stats()); report.push({ view: v.name, drawCalls: perf.drawCalls, triangles: perf.triangles, gpuP50: perf.gpuP50, cpuP50: perf.cpuP50, city: { ...city, buildMs: undefined } }); console.log(v.name, JSON.stringify(report.at(-1)));
  }
  const errors = await game('errors'); if (errors.length) { failed = true; console.log('errors', JSON.stringify(errors.slice(0, 6)).slice(0, 3000)); }
} catch (e) { failed = true; console.error('stopped:', e.message); } finally {
  if (log.length) console.log(`browser log (${log.length}):\n${[...new Set(log)].slice(0, 12).join('\n').slice(0, 5000)}`);
  writeFileSync(`${values.out}/report${values.tag}.json`, JSON.stringify(report, null, 1)); await browser.close(); await server.close();
}
process.exit(failed ? 1 : 0);

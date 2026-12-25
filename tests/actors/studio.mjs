// Pictures of single people, vehicles and rides: node tests/actors/studio.mjs <sheet...>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { SHEETS } from './sheets.mjs';
const names = process.argv.slice(2), out = process.env.OUT ?? 'out/studio'; mkdirSync(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { port: 5800 + Math.floor(Math.random() * 100), strictPort: false } }); await server.listen();
// SOFT=1 draws on the processor, for checks of shaders while the graphics card is taken. Slow, and no evidence of speed.
// On a Mac the browser finds the graphics card by itself and needs no display.
const soft = process.env.SOFT === '1', mac = process.platform === 'darwin', browser = await chromium.launch(mac ? { ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chromium' }), headless: true, args: ['--enable-unsafe-webgpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] } : { channel: 'chromium', headless: false, env: soft ? process.env : { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: soft ? ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-webgpu-adapter=swiftshader', '--enable-unsafe-swiftshader', '--ozone-platform=x11'] : ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11'] });
let bad = 0;
try {
  const page = await browser.newPage({ viewport: soft ? { width: 960, height: 540 } : { width: 1600, height: 900 } }), log = []; page.setDefaultTimeout(soft ? 900000 : 300000); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push(m.text()); }); page.on('pageerror', (e) => log.push('pageerror ' + e.stack));
  const extra = ['sedan'].flatMap((k) => { const have = [0, 1, 2].map((i) => k + '.lod' + i + '.glb').filter((f) => existsSync('out/dev/' + f)); return have.length ? [{ id: 'vehicle.' + k, lane: 'vehicles', url: 'dev/' + have[0], type: 'glb', bytes: 0, sha256: '', licence: 'project-original', author: '', sourceUrl: null, attribution: null, modified: false, lods: have.slice(1).map((f) => ({ url: 'dev/' + f, triangles: 0, maxDistance: 0 })) }] : []; });
  await page.addInitScript((e) => { window.__extra = e; }, extra); await page.route('**/dev/*.glb', (r) => r.fulfill({ status: 200, contentType: 'model/gltf-binary', body: readFileSync('out/dev/' + r.request().url().split('/').pop()) }));
  await page.goto(server.resolvedUrls.local[0] + 'tests/actors/studio.html?test=1'); await page.waitForFunction(() => window.studio?.ready, null, { timeout: soft ? 600000 : 300000 }).catch((e) => { throw new Error(e.message + '\n' + log.join('\n')); });
  const st = (f, ...a) => page.evaluate(([src, args]) => (0, eval)('(' + src + ')')(window.studio, ...args), [f.toString(), a]), shot = async (n) => { await st((s) => s.draw()); await page.screenshot({ path: out + '/' + n + '.jpg', type: 'jpeg', quality: 90 }); };
  for (const n of names) await SHEETS[n]({ st, shot, page, save: (f, t) => writeFileSync(out + '/' + f, t) });
  const problems = [...new Set([...log, ...(await st((s) => s.problems))])]; bad = problems.length; console.log(bad ? 'problems\n' + problems.slice(0, 12).join('\n').slice(0, 5000) : 'no problems');
} catch (e) { bad = 1; console.error(e.message.slice(0, 4000)); } finally { await browser.close(); await server.close(); }
process.exit(bad ? 1 : 0);

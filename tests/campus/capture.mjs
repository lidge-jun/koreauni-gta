// Renders the campus viewer on the NVIDIA GPU: node tests/campus/capture.mjs <shots.json> <out dir>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const [list, out] = process.argv.slice(2);
if (!list || !out) throw new Error('usage: capture.mjs <shots.json> <out dir>');
const root = new URL('../../', import.meta.url).pathname;
const basis = { name: 'basis', configureServer(s) { s.middlewares.use('/libs/basis', (q, r, next) => { try { const f = readFileSync(root + 'node_modules/three/examples/jsm/libs/basis' + q.url.split('?')[0]); r.setHeader('content-type', q.url.includes('.wasm') ? 'application/wasm' : 'text/javascript'); r.end(f); } catch { next(); } }); } };
const server = await createServer({ configFile: false, root: root + 'tests/campus/viewer', publicDir: root + 'public', cacheDir: root + 'node_modules/.vite-campus', plugins: [basis], server: { host: '127.0.0.1', port: 0, fs: { allow: [root] } }, logLevel: 'warn' });
await server.listen();
mkdirSync(out, { recursive: true });
const icd = '/usr/share/vulkan/icd.d/nvidia_icd.json';
const browser = await chromium.launch({ channel: 'chromium', headless: true, env: { ...process.env, VK_ICD_FILENAMES: icd },
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan,WebGPU', '--use-gl=angle', '--use-angle=vulkan', '--enable-gpu', '--disable-vulkan-surface'] });
let failed = false;
try {
  const shots = JSON.parse(readFileSync(list, 'utf8'));
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text().slice(0, 600)); });
  // The first adapter request fails while Chromium's GPU process starts, so ask until a real one answers.
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/blank.html');
  const gpu = await page.evaluate(async () => {
    for (let i = 0; i < 40; i++) {
      const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
      if (a && !a.info.isFallbackAdapter) return a.info.vendor + ' ' + a.info.architecture;
      await new Promise((f) => setTimeout(f, 250));
    }
    return null;
  });
  if (!gpu) throw new Error('no hardware WebGPU adapter');
  console.log('gpu', gpu);
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/index.html');
  await page.waitForFunction(() => window.__viewer || document.title === 'failed', null, { timeout: 90000 });
  if (await page.title() === 'failed') throw new Error('viewer did not start');
  for (const s of shots) {
    // A shot that stands beside a photograph takes the photograph's proportions.
    await page.setViewportSize({ width: 1280, height: s.size ? Math.round(1280 * s.size[1] / s.size[0]) : 800 });
    const { image, ...info } = await page.evaluate((q) => window.__viewer.shot(q), s);
    writeFileSync(out + '/' + s.name + '.png', Buffer.from(image.split(',')[1], 'base64'));
    console.log(s.name, JSON.stringify(info));
  }
  const errors = await page.evaluate(() => window.__viewer.errors());
  if (errors.length) { failed = true; console.log('errors', JSON.stringify(errors).slice(0, 3000)); }
} catch (e) { failed = true; console.log(String(e).slice(0, 1500)); } finally { await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

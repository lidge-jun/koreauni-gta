// What a player sees without WebGPU: node src/render/dev/nogpu.mjs
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { wireRender } from './wire.mjs';
mkdirSync('out/render', { recursive: true }); let failed = false;
const server = await createServer({ logLevel: 'error', plugins: [wireRender()], server: { port: 5990, hmr: false } }); await server.listen();
for (const [name, args] of [['none', ['--disable-gpu', '--disable-features=WebGPU,WebGPUService']], ['software', ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--disable-gpu']]]) {
  const browser = await chromium.launch({ channel: 'chromium', args }), page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => document.documentElement.dataset.bootError, null, { timeout: 60000 }).catch(() => {}); const seen = await page.evaluate(async () => ({ api: 'gpu' in navigator, adapter: Boolean(await navigator.gpu?.requestAdapter()), shown: document.getElementById('status')?.innerText, button: !document.getElementById('go')?.hidden, error: document.documentElement.dataset.bootError?.split('\n')[0] }));
  console.log(name, JSON.stringify(seen)); if (!seen.shown?.includes('WebGPU')) failed = true; await page.screenshot({ path: 'out/render/nogpu_' + name + '.png' }); await browser.close();
}
await server.close(); process.exit(failed ? 1 : 0);

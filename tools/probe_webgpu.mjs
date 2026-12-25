import { chromium } from 'playwright';
import http from 'node:http';
const srv = http.createServer((q, s) => { s.setHeader('content-type', 'text/html'); s.end('<!doctype html><title>probe</title>'); }).listen(0, '127.0.0.1');
await new Promise(r => srv.once('listening', r));
const url = 'http://127.0.0.1:' + srv.address().port;
const sets = {
  vulkan: ['--enable-unsafe-webgpu', '--enable-features=Vulkan,VulkanFromANGLE', '--use-angle=vulkan', '--ignore-gpu-blocklist'],
  vulkanNoSurface: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan', '--disable-vulkan-surface', '--ignore-gpu-blocklist'],
};
for (const [name, args] of Object.entries(sets)) {
  let b;
  try {
    b = await chromium.launch({ channel: 'chromium', headless: true, args });
    const p = await b.newPage(); await p.goto(url);
    console.log(name, JSON.stringify(await p.evaluate(async () => {
      if (!navigator.gpu) return 'no navigator.gpu';
      const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!a) return 'no adapter';
      const d = await a.requestDevice();
      return { vendor: a.info.vendor, arch: a.info.architecture, desc: a.info.description, fallback: a.info.isFallbackAdapter, tex: a.limits.maxTextureDimension2D, ts: a.features.has('timestamp-query'), device: !!d };
    })));
  } catch (e) { console.log(name, 'ERR', String(e).slice(0, 700)); } finally { await b?.close(); }
}
srv.close();

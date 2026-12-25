// Frame times one by one, told apart by what the city is doing: arriving at a place, standing there, and moving at the speed of a walk or a car.
// node src/city/dev/pace.mjs [--quality high]
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { wireRender } from '../../render/dev/wire.mjs';
const { values } = parseArgs({ options: { quality: { type: 'string', default: 'high' } } });
const SPOTS = { gate: [0, 0, 0.6], chamsari: [-414.8, 380, Math.PI], walk: [-414.8, 436, 0], godaeap: [88, -48, 2.5] }, PATH = [[0, 20], [60, 60], [120, 130], [60, 180], [-60, 200], [-200, 230], [-330, 300], [-414, 360], [-414, 470], [-410, 570], [-395, 660]];
const server = await createServer({ logLevel: 'error', plugins: [wireRender()], server: { port: 5600 + Math.floor(Math.random() * 90), strictPort: false, hmr: false } }); await server.listen();
const browser = await chromium.launch({ channel: 'chromium', headless: false, env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-dawn-features=timestamp_quantization'] });
const q = (l, p) => (l.length ? [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * p))].toFixed(1) : '-'), line = (n, f) => console.log(n.padEnd(26), String(f.length).padStart(5), 'frames | gpu p50', q(f.map((e) => e.gpu).filter(Boolean), 0.5), 'p95', q(f.map((e) => e.gpu).filter(Boolean), 0.95), 'p99', q(f.map((e) => e.gpu).filter(Boolean), 0.99), '| cpu p50', q(f.map((e) => e.cpu), 0.5), 'p95', q(f.map((e) => e.cpu), 0.95), 'p99', q(f.map((e) => e.cpu), 0.99), 'max', q(f.map((e) => e.cpu), 1), '| over 16.7 ms gpu', f.filter((e) => e.gpu > 16.7).length, 'cpu', f.filter((e) => e.cpu > 16.7).length);
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 }); await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=1234&quality=' + values.quality); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 180000 });
  const game = (m, ...a) => page.evaluate(([k, b]) => window.__game[k](...b), [m, a]); await game('ready'); await game('start', { seed: 1234, quality: values.quality, clockMinutes: 1035, weather: 'clear' });
  await page.evaluate(() => {
    const b = window.__render.renderer.backend, end = b.endTimer.bind(b), device = b.device, queue = device.queue; const now = { bytes: 0, images: 0, built: 0 }; window.__pace = { row: null, now };
    b.endTimer = (m) => { const p = end(m), row = window.__pace.row; p.then((t) => { if (row && t && t.delta > 0) row.gpu = t.delta; }); return p; };
    const write = queue.writeBuffer.bind(queue), copy = queue.copyExternalImageToTexture.bind(queue), pipe = device.createRenderPipeline.bind(device); queue.writeBuffer = (...a) => { now.bytes += a[4] !== undefined ? a[4] * (a[2].BYTES_PER_ELEMENT ?? 1) : a[2].byteLength; return write(...a); }; queue.copyExternalImageToTexture = (...a) => { now.images++; return copy(...a); }; device.createRenderPipeline = (...a) => { now.built++; return pipe(...a); };
    window.__frame = async () => { const g = window.__game, row = window.__pace.row = { gpu: 0, cpu: 0, pending: 0, mb: 0, images: 0, built: 0 }, t = performance.now(); now.bytes = now.images = now.built = 0; await g.step(1); row.cpu = performance.now() - t; row.pending = g.state().counts.pendingLoads; row.mb = now.bytes / 1048576; row.images = now.images; row.built = now.built; await new Promise((f) => requestAnimationFrame(f)); return row; };
  });
  const worst = (n, f) => console.log('  worst ' + n + ': ' + [...f].sort((a, b) => Math.max(b.gpu, b.cpu) - Math.max(a.gpu, a.cpu)).slice(0, 6).map((e) => 'gpu ' + e.gpu.toFixed(0) + ' cpu ' + e.cpu.toFixed(0) + ' (' + e.mb.toFixed(1) + ' MB, ' + e.images + ' pictures, ' + e.built + ' pipelines, pending ' + e.pending + ')').join('; '));
  for (const [n, [x, z, yaw]] of Object.entries(SPOTS)) {
    await game('teleport', { x, z, yaw }); const [arriving, standing] = await page.evaluate(async ([x, z, yaw]) => { const g = window.__game, h = window.__city.height, dx = -Math.sin(yaw), dz = -Math.cos(yaw); g.freeCamera({ x: x - dx * 4, y: h(x - dx * 4, z - dz * 4) + 2.4, z: z - dz * 4, tx: x + dx * 20, ty: h(x, z) + 1.6, tz: z + dz * 20, fov: 60 }); const a = [], b = []; for (let calm = 0; calm < 20 && a.length < 3000;) { const r = await window.__frame(); a.push(r); calm = r.pending ? 0 : calm + 1; } for (let i = 0; i < 40; i++) await window.__frame(); for (let i = 0; i < 400; i++) b.push(await window.__frame()); await new Promise((f) => setTimeout(f, 200)); return [a, b]; }, [x, z, yaw]);
    line(n + ' arriving', arriving); worst('arriving', arriving); line(n + ' standing', standing); worst('standing', standing);
  }
  for (const [n, speed] of [['walk 3 m/s', 3], ['car 14 m/s', 14]]) {
    const f = await page.evaluate(async ([path, speed]) => { const g = window.__game, h = window.__city.height, out = []; let [x, z] = path[0], k = 1, dx = 0, dz = 0; const aim = () => g.freeCamera({ x, y: h(x, z) + 1.8, z, tx: x + dx * 20, ty: h(x, z) + 2.5, tz: z + dz * 20, fov: 65 }); aim(); for (let i = 0; i < 400; i++) await window.__frame(); while (k < path.length) { const ex = path[k][0] - x, ez = path[k][1] - z, l = Math.hypot(ex, ez), s = speed / 60; if (l < s) { k++; continue; } dx += (ex / l - dx) * 0.08; dz += (ez / l - dz) * 0.08; x += ex / l * s; z += ez / l * s; aim(); out.push(await window.__frame()); } await new Promise((q) => setTimeout(q, 200)); return out; }, [speed < 5 ? PATH.slice(6, 9) : PATH, speed]);
    line(n, f); line('  while loading', f.filter((e) => e.pending)); line('  nothing to load', f.filter((e) => !e.pending)); worst(n, f);
  }
} catch (e) { failed = true; console.error('stopped:', e.message); } finally { await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

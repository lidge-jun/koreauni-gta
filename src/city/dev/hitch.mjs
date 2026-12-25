// What makes long frames while the city streams in: a camera flies along the streets and the CPU profile of every long frame is summed up.
// node src/city/dev/hitch.mjs [--wired] [--speed 9]
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { wireRender } from '../../render/dev/wire.mjs';
const { values } = parseArgs({ options: { wired: { type: 'boolean', default: false }, speed: { type: 'string', default: '9' }, long: { type: 'string', default: '22' } } }), LONG = Number(values.long);
const server = await createServer({ logLevel: 'error', plugins: values.wired ? [wireRender()] : [], server: { port: 5600 + Math.floor(Math.random() * 90), strictPort: false, hmr: false } }); await server.listen();
const browser = await chromium.launch({ channel: 'chromium', headless: false, env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-dawn-features=timestamp_quantization'] });
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 }); await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=1234&quality=high'); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 180000 });
  const game = (m, ...a) => page.evaluate(([k, b]) => window.__game[k](...b), [m, a]); await game('ready'); await game('start', { seed: 1234, quality: 'high', clockMinutes: 840, weather: 'clear' });
  const cdp = await page.context().newCDPSession(page); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  const fly = (path, speed) => page.evaluate(async ([path, speed]) => {
    const g = window.__game, h = window.__city.height, out = [], next = () => new Promise((f) => requestAnimationFrame(f)); let [x, z] = path[0], k = 1, dx = 0, dz = 0; const aim = () => g.freeCamera({ x, y: h(x, z) + 1.8, z, tx: x + dx * 20, ty: h(x, z) + 2.5, tz: z + dz * 20, fov: 65 });
    while (k < path.length) { const ex = path[k][0] - x, ez = path[k][1] - z, l = Math.hypot(ex, ez), s = speed / 60; if (l < s) { k++; continue; } dx += (ex / l - dx) * 0.08; dz += (ez / l - dz) * 0.08; x += ex / l * s; z += ez / l * s; const t0 = performance.now(); await aim(); await g.step(1); const t1 = performance.now(); await next(); out.push([performance.timeOrigin + t0, t1 - t0, g.state().counts.pendingLoads, performance.now() - t0]); }
    return out;
  }, [path, speed]);
  const PATH = [[0, 20], [60, 60], [120, 130], [60, 180], [-60, 200], [-200, 230], [-330, 300], [-414, 360], [-414, 470], [-410, 570], [-395, 660]];
  await fly([[0, 10], [0, 20]], 2); await page.waitForTimeout(3000); await cdp.send('Profiler.start'); const begun = await page.evaluate(() => performance.timeOrigin + performance.now()); const frames = await fly(PATH, Number(values.speed)); const { profile } = await cdp.send('Profiler.stop');
  const q = (l, p) => [...l].sort((a, b) => a - b)[Math.floor(l.length * p)].toFixed(1), ms = frames.map((f) => f[1]); console.log('frames', frames.length, 'p50', q(ms, 0.5), 'p95', q(ms, 0.95), 'p99', q(ms, 0.99), 'max', q(ms, 0.99999), 'long', ms.filter((m) => m > LONG).length, 'wall p95', q(frames.map((f) => f[3]), 0.95));
  const nodes = new Map(profile.nodes.map((n) => [n.id, n])), up = new Map(); for (const n of profile.nodes) for (const c of n.children ?? []) up.set(c, n.id); const name = (n) => { const f = n.callFrame; return (f.functionName || '(anonymous)') + ' ' + f.url.split('/').slice(-2).join('/').split('?')[0] + ':' + (f.lineNumber + 1); };
  const long = frames.filter((f) => f[1] > LONG).map((f) => [(f[0] - begun) * 1000 + profile.startTime, (f[0] + f[1] - begun) * 1000 + profile.startTime]), self = new Map(), total = new Map(); let t = profile.startTime, sum = 0;
  profile.samples.forEach((id, i) => { t += profile.timeDeltas[i]; if (!long.some(([a, b]) => t >= a && t <= b)) return; const d = profile.timeDeltas[i] / 1000; sum += d; const n = nodes.get(id); self.set(name(n), (self.get(name(n)) ?? 0) + d); const seen = new Set(); for (let k = id; k !== undefined; k = up.get(k)) { const s = name(nodes.get(k)); if (!seen.has(s)) { seen.add(s); total.set(s, (total.get(s) ?? 0) + d); } } });
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => v.toFixed(0).padStart(6) + ' ms  ' + k).join('\n'); console.log('in long frames', sum.toFixed(0), 'ms\nSELF\n' + top(self, 26) + '\nTOTAL\n' + top(total, 60));
  const perf = await game('perf'); console.log(JSON.stringify(perf)); const s = await page.evaluate(() => window.__city.stats()); console.log('paint', JSON.stringify(s.buildMs.slice(-12)));
} catch (e) { console.error('stopped:', e.message); } finally { await browser.close(); await server.close(); }
process.exit(0);

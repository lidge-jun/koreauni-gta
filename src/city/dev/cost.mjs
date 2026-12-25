// Where the frame goes: draws and triangles by owner, object and pass at fixed places, with every module running.
// node src/city/dev/cost.mjs [spot ...] [--quality high] [--full]
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { wireRender } from '../../render/dev/wire.mjs';

/** x, z and yaw of the player; the camera follows as in the game. */
const SPOTS = { gate: [0, 0, 0.6], chamsari: [-414.8, 380, Math.PI], walk: [-414.8, 436, 0], ogeori: [-409.5, 566, 0], godaeap: [88, -48, 2.5], alley: [98, 118, 1.2] };
const { values, positionals } = parseArgs({ allowPositionals: true, options: { quality: { type: 'string', default: 'high' }, out: { type: 'string', default: 'out/cost' }, clock: { type: 'string', default: '1035' }, weather: { type: 'string', default: 'clear' }, frames: { type: 'string', default: '240' }, full: { type: 'boolean', default: false }, hide: { type: 'string', default: '' }, /** the first renderer, which src/app still imports; no breakdown there */ old: { type: 'boolean', default: false } } });
const names = positionals.length ? positionals : Object.keys(SPOTS); mkdirSync(values.out, { recursive: true });
const server = await createServer({ logLevel: 'error', plugins: values.old ? [] : [wireRender()], server: { port: 5600 + Math.floor(Math.random() * 90), strictPort: false, hmr: false } }); await server.listen();
const browser = await chromium.launch({ channel: 'chromium', headless: false, env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-dawn-features=timestamp_quantization', '--disable-frame-rate-limit', '--disable-gpu-vsync'] });
const log = [], report = {}; let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 }); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push(m.text()); }); page.on('pageerror', (e) => log.push(String(e.stack)));
  await page.goto(`${server.resolvedUrls.local[0]}?test=1&seed=1234&quality=${values.quality}`); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 180000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([k, b]) => window.__game[k](...b), [m, a]); await game('ready');
  if (!values.old) await page.evaluate(() => {
    const r = window.__render.renderer, draw = r.backend.draw.bind(r.backend), info = r.info, update = info.update.bind(info); window.__cost = { on: false, rows: new Map() }; let now = null;
    info.update = (o, count, n) => { if (window.__cost.on && now) { const t = o.isMesh || o.isSprite ? count / 3 * n : 0, e = window.__cost.rows.get(now) ?? [0, 0]; e[0]++; e[1] += t; window.__cost.rows.set(now, e); } update(o, count, n); };
    r.backend.draw = (q, i) => {
      if (window.__cost.on) { const o = q.object, chain = []; for (let p = o; p; p = p.parent) chain.push(p); const top = chain.at(-2) ?? o, pass = q.camera.isOrthographicCamera ? (o.isQuadMesh ? 'screen' : 'shadow') : q.context.textures?.length > 1 ? 'pre' : 'picture'; let what = top.name || top.type; if (top.name === 'city') { const g = chain.at(-3) ?? o; what = g.name.startsWith('city ') ? 'city ' + (g.name.endsWith('detail') ? 'detail' : g.userData.lightmap ? 'base' : 'middle') + '|' + o.name : 'city ' + o.name.replace(/^(\w+ \d) .*/, '$1') + (o.isInstancedMesh ? '|x' : ''); } else what += '|' + (o.name || o.parent?.name || o.type); now = pass + '|' + what; }
      draw(q, i); now = null;
    };
  });
  for (const n of names) {
    const [x, z, yaw] = SPOTS[n], stand = async () => { await game('teleport', { x, z, yaw }); await page.evaluate(([x, z, yaw]) => { const g = window.__game, h = window.__city.height, dx = -Math.sin(yaw), dz = -Math.cos(yaw), y = h(x, z); g.freeCamera({ x: x - dx * 4, y: Math.max(y, h(x - dx * 4, z - dz * 4)) + 2.4, z: z - dz * 4, tx: x + dx * 20, ty: y + 1.6, tz: z + dz * 20, fov: 60 }); }, [x, z, yaw]); };
    await game('start', { seed: 1234, quality: values.quality, clockMinutes: Number(values.clock), weather: values.weather }); await stand(); await page.evaluate(async () => { const g = window.__game, end = performance.now() + 90000; for (let calm = 0; calm < 12 && performance.now() < end;) { await g.step(1); if (g.state().counts.pendingLoads === 0) calm++; else { calm = 0; await new Promise((f) => setTimeout(f, 30)); } } });
    if (values.hide) await page.evaluate((h) => { const f = new RegExp(h); window.__render.scene.traverse((o) => { if (f.test(o.name)) { o.visible = false; Object.defineProperty(o, 'visible', { get: () => false, set() {}, configurable: true }); } }); }, values.hide);
    await game('step', 60); await stand(); await game('start', { seed: 1234 }); await stand();
    await page.evaluate(async (k) => { const next = () => new Promise((f) => requestAnimationFrame(f)); for (let i = 0; i < k; i++) { await window.__game.step(1); await next(); } }, Number(values.frames));
    const perf = await game('perf'), counts = (await game('state')).counts;
    const rows = await page.evaluate(async () => { const c = window.__cost; if (!c) return []; c.rows.clear(); c.on = true; for (let i = 0; i < 4; i++) await window.__game.step(1); c.on = false; return [...c.rows].map(([k, [d, t]]) => [k, d / 4, t / 4]); });
    await page.screenshot({ path: `${values.out}/${n}.jpg`, type: 'jpeg', quality: 90 });
    const by = (f) => { const m = new Map(); for (const [k, d, t] of rows) { const g = f(k.split('|')), e = m.get(g) ?? [0, 0]; e[0] += d; e[1] += t; m.set(g, e); } return [...m].sort((a, b) => b[1][1] - a[1][1]).map(([k, [d, t]]) => `${k}: ${Math.round(d)} draws, ${Math.round(t).toLocaleString('en')} tri`); };
    report[n] = { perf, counts, pass: by((k) => k[0]), owner: by((k) => k[1]), rows: rows.sort((a, b) => b[2] - a[2]).slice(0, values.full ? 400 : 40) };
    console.log(`== ${n} gpu p50 ${perf.gpuP50?.toFixed(2)} p95 ${perf.gpuP95?.toFixed(2)} cpu p50 ${perf.cpuP50.toFixed(2)} p95 ${perf.cpuP95.toFixed(2)} draws ${perf.drawCalls} tri ${perf.triangles.toLocaleString('en')} ${JSON.stringify(counts)}\n passes  ${report[n].pass.join('; ')}\n owners  ${report[n].owner.slice(0, 34).join('\n         ')}`); if (values.full) console.log(rows.slice(0, 60).map((q) => q.map((v) => (typeof v === 'number' ? Math.round(v) : v)).join(' ')).join('\n'));
  }
  const errors = await game('errors'); if (errors.length) console.log('errors', JSON.stringify(errors.slice(0, 5)).slice(0, 2000));
} catch (e) { failed = true; console.error('stopped:', e.message); } finally { if (log.length) console.log('log', [...new Set(log)].slice(0, 6).join('\n').slice(0, 2500)); writeFileSync(`${values.out}/report.json`, JSON.stringify(report, null, 1)); await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

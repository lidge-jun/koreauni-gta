// Review pictures and frame times of the real game.
// tools/remote.sh w5 --gpu xvfb-run -a -s "-screen 0 1920x1080x24" node src/render/dev/shoot.mjs [shot ...] [--quality high] [--walk 8] [--measure 600]
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { SHOTS } from './shots.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { quality: { type: 'string', default: 'high' }, out: { type: 'string', default: 'out/render' }, tag: { type: 'string', default: '' }, walk: { type: 'string', default: '0' }, speed: { type: 'string', default: '1.5' }, measure: { type: 'string', default: '0' }, query: { type: 'string', default: '' }, profile: { type: 'boolean', default: false }, slow: { type: 'boolean', default: false }, compare: { type: 'boolean', default: false }, probe: { type: 'string', multiple: true, default: [] } } });
const names = positionals.length ? positionals : Object.keys(SHOTS), walk = Number(values.walk), measure = Number(values.measure); for (const n of names) if (!SHOTS[n]) throw new Error('no shot named ' + n);
mkdirSync(values.out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { port: 5900 + Math.floor(Math.random() * 90), strictPort: false, hmr: false } }); await server.listen();
const browser = await chromium.launch({ channel: 'chromium', headless: false, env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-dawn-features=timestamp_quantization', ...(measure ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : [])] });
const log = [], report = []; let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push('[' + m.type() + '] ' + m.text()); }); page.on('pageerror', (e) => log.push('[pageerror] ' + e.stack));
  await page.addInitScript(() => {
    // Counts what each shader binds. More than 16 samplers makes a material disappear, see 004_render_lab.md.
    const D = window.GPUDevice?.prototype; if (!D) return; const groups = new WeakMap(), most = window.__bindings = { samplers: 0, textures: 0 }, a = D.createBindGroupLayout, b = D.createPipelineLayout;
    D.createBindGroupLayout = function (d) { const l = a.call(this, d); let s = 0, t = 0; for (const e of d.entries) if (e.visibility & 2) { if (e.sampler) s++; if (e.texture) t++; } groups.set(l, [s, t]); return l; };
    D.createPipelineLayout = function (d) { let s = 0, t = 0; for (const l of d.bindGroupLayouts) { const g = groups.get(l) ?? [0, 0]; s += g[0]; t += g[1]; } most.samplers = Math.max(most.samplers, s); most.textures = Math.max(most.textures, t); return b.call(this, d); };
  });
  // The first visit lets the server bundle addons it has not met yet; a page that sees them arrive ends up with two copies of three.js.
  await page.goto(server.resolvedUrls.local[0] + '?test=1&quality=low'); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 120000 }).catch(() => {}); log.length = 0;
  const t0 = Date.now(); await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=1234&quality=' + values.quality + values.query);
  await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 120000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([k, b]) => window.__game[k](...b), [m, a]); await game('ready'); console.log('ready after', Date.now() - t0, 'ms'); await page.addStyleTag({ content: '#ui,#start{display:none!important}' });
  for (const n of names) {
    const v = SHOTS[n]; await game('start', { quality: values.quality, clockMinutes: v.clock, weather: v.weather ?? 'clear' });
    const g = await page.evaluate((q) => [window.__city.height(q.x, q.z), window.__city.height(q.tx, q.tz)], v), pose = { x: v.x, y: g[0] + v.y, z: v.z, tx: v.tx, ty: g[1] + v.ty, tz: v.tz, fov: v.fov ?? 60 };
    await game('freeCamera', pose); for (let i = 0; i < 500; i++) { await game('step', 1); if (i > 4 && (await game('state')).counts.pendingLoads === 0) break; } await page.evaluate(([c, w]) => { const e = window.__render?.environment; if (e) { e.timeScale = 0; e.setClock(c); e.setWeather(w, 0); } }, [v.clock, v.weather ?? 'clear']); await game('step', 160);
    const clock = (await game('state')).clockMinutes; if (Math.abs(clock - v.clock) > 4) { failed = true; console.log('WRONG TIME: wanted', v.clock, 'got', clock); }
    await page.screenshot({ path: values.out + '/' + n + values.tag + '.jpg', type: 'jpeg', quality: 93 });
    if (walk) for (let i = 1; i <= walk; i++) {
      // --speed m/s forward, 1/60 s per frame, one picture every other frame.
      const l = Math.hypot(pose.tx - pose.x, pose.tz - pose.z); for (let k = 0; k < 2; k++) { for (const a of ['x', 'z']) { const d = (pose['t' + a] - pose[a]) / l * Number(values.speed) / 60; pose[a] += d; pose['t' + a] += d; } await game('freeCamera', pose); await game('step', 1); }
      await page.screenshot({ path: values.out + '/' + n + values.tag + '_w' + String(i).padStart(2, '0') + '.png' });
    }
    for (const [i, code] of values.probe.entries()) { console.log('probe', i, JSON.stringify(await page.evaluate(code))); await game('step', 90); await page.screenshot({ path: values.out + '/' + n + values.tag + '_p' + i + '.jpg', type: 'jpeg', quality: 85 }); }
    let frames = null;
    if (measure) frames = await page.evaluate(async ([p, count]) => {
      const game = window.__game, l = Math.hypot(p.tx - p.x, p.tz - p.z), gaps = []; game.setClock('realtime'); let last = 0; const wait = () => new Promise((r) => requestAnimationFrame(r));
      const step = (t) => { const k = Math.sin(t / 2600) * 9, q = { ...p, x: p.x + (p.tx - p.x) / l * k, z: p.z + (p.tz - p.z) / l * k }; q.tx += (p.tx - p.x) / l * k; q.tz += (p.tz - p.z) / l * k; game.freeCamera(q); };
      for (let i = 0; i < 120; i++) step(await wait()); window.__resetPerf?.(); for (let i = 0; i < count; i++) { const t = await wait(); if (last) gaps.push(t - last); last = t; step(t); } game.setClock('manual'); gaps.sort((a, b) => a - b); const at = (q) => +gaps[Math.floor(gaps.length * q)].toFixed(2); return { frameP50: at(0.5), frameP95: at(0.95), frameP99: at(0.99), n: gaps.length };
    }, [pose, measure]);
    if (values.compare) {
      // Same view, same process: still meshes resting (new) and always rewritten (old) take turns, so a busy machine slows both alike.
      const turns = await page.evaluate(async (p) => {
        const still = []; window.__render.scene.traverse((o) => { if (o.isMesh && o.static) still.push(o); }); const out = { rest: [], rewrite: [] }, mid = (a) => a.sort((x, y) => x - y)[a.length >> 1];
        for (let turn = 0; turn < 12; turn++) { const k = turn % 2 ? 'rewrite' : 'rest'; for (const o of still) o.static = k === 'rest'; const t = []; for (let i = 0; i < 90; i++) { window.__game.freeCamera(p); const a = performance.now(); await window.__game.step(1); if (i >= 30) t.push(performance.now() - a); } out[k].push(+mid(t).toFixed(2)); }
        for (const o of still) o.static = true; return { still: still.length, ...out };
      }, pose); console.log('ms per frame, median of each turn', JSON.stringify(turns));
    }
    if (values.profile) {
      // Draws and triangles of each pass over 40 frames, then where the CPU time of 240 frames goes.
      const passes = await page.evaluate(async (p) => {
        const E = GPUCommandEncoder.prototype, R = GPURenderPassEncoder.prototype, begin = E.beginRenderPass, saved = {}, sum = new Map(), of = new WeakMap(), game = window.__game;
        E.beginRenderPass = function (d) { const e = begin.call(this, d), v = d.colorAttachments?.[0]?.view, key = (d.label || 'pass') + (v ? '' : ' depth only'); let t = sum.get(key); if (!t) sum.set(key, t = { passes: 0, draws: 0, triangles: 0 }); t.passes++; of.set(e, t); return e; };
        for (const k of ['draw', 'drawIndexed']) { saved[k] = R[k]; R[k] = function (n, i = 1, ...r) { const t = of.get(this); if (t) { t.draws++; t.triangles += n / 3 * i; } return saved[k].call(this, n, i, ...r); }; }
        for (let i = 0; i < 40; i++) { game.freeCamera(p); await game.step(1); } E.beginRenderPass = begin; Object.assign(R, saved);
        return [...sum].map(([k, t]) => [k, +(t.passes / 40).toFixed(2), Math.round(t.draws / 40), Math.round(t.triangles / 40)]).filter((t) => t[2] > 1).sort((a, b) => b[2] - a[2]);
      }, pose); console.log('per frame: pass, count, draws, triangles\n' + passes.map((q) => q.join('  ')).join('\n'));
      const cdp = await page.context().newCDPSession(page); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 }); await cdp.send('Profiler.start');
      const spent = await page.evaluate(async (p) => { const t = performance.now(); for (let i = 0; i < 240; i++) { window.__game.freeCamera(p); await window.__game.step(1); } return performance.now() - t; }, pose);
      const { profile } = await cdp.send('Profiler.stop'), own = new Map(), by = new Map(profile.nodes.map((q) => [q.id, q])); profile.samples.forEach((id, i) => { const f = by.get(id).callFrame, k = (f.functionName || '(anonymous)') + ' ' + f.url.split('/').slice(-1)[0].split('?')[0] + ':' + f.lineNumber; own.set(k, (own.get(k) ?? 0) + profile.timeDeltas[i] / 1000); });
      console.log('CPU ms per frame, own time; wall ' + (spent / 240).toFixed(2) + '\n' + [...own].sort((a, b) => b[1] - a[1]).slice(0, 32).map(([k, v]) => (v / 240).toFixed(3) + '  ' + k).join('\n'));
    }
    if (values.slow) {
      await page.evaluate(() => { if (window.__writes) return; const Q = GPUQueue.prototype, w = Q.writeBuffer; window.__writes = []; Q.writeBuffer = function (b, o, d, from, size) { const t = performance.now(); w.apply(this, arguments); window.__writes.push([t, performance.now() - t, (b.label || '?') + ' of ' + b.size, size === undefined ? d.byteLength : size * (d.BYTES_PER_ELEMENT ?? 1)]); }; });
      // The measured walk again under the profiler: what the main thread does in frames over 16.7 ms, compared with the others.
      const cdp = await page.context().newCDPSession(page); await cdp.send('Performance.enable'); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 });
      const now = await page.evaluate(() => performance.now()), stamp = (await cdp.send('Performance.getMetrics')).metrics.find((q) => q.name === 'Timestamp').value * 1000, shift = stamp - now; await cdp.send('Profiler.start');
      const times = await page.evaluate(async (p) => { const game = window.__game, l = Math.hypot(p.tx - p.x, p.tz - p.z), out = []; game.setClock('realtime'); for (let i = 0; i < 900; i++) { const t = await new Promise((r) => requestAnimationFrame(() => r(performance.now()))); out.push(t); const k = Math.sin(t / 2600) * 9, q = { ...p, x: p.x + (p.tx - p.x) / l * k, z: p.z + (p.tz - p.z) / l * k }; q.tx += (p.tx - p.x) / l * k; q.tz += (p.tz - p.z) / l * k; game.freeCamera(q); } game.setClock('manual'); return out; }, pose);
      const { profile } = await cdp.send('Profiler.stop'), by = new Map(profile.nodes.map((q) => [q.id, q])), up = new Map(); for (const q of profile.nodes) for (const c of q.children ?? []) up.set(c, q.id);
      const label = (id) => { const f = by.get(id).callFrame; return (f.functionName || '(anonymous)') + ' ' + f.url.split('/').slice(-1)[0].split('?')[0] + ':' + f.lineNumber; }, own = [new Map(), new Map()], total = [new Map(), new Map()], n = [0, 0]; let t = profile.startTime / 1000 - shift, k = 0;
      const slow = times.map((x, i) => (times[i + 1] ?? x) - x > 16.7 ? 1 : 0); slow.forEach((q) => n[q]++);
      profile.samples.forEach((id, i) => { const d = profile.timeDeltas[i] / 1000; t += d; while (k + 1 < times.length && times[k + 1] <= t) k++; const q = slow[k], a = label(id); own[q].set(a, (own[q].get(a) ?? 0) + d); const seen = new Set(); for (let x = id; x !== undefined; x = up.get(x)) { const b = label(x); if (!seen.has(b)) { seen.add(b); total[q].set(b, (total[q].get(b) ?? 0) + d); } } });
      const writes = (await page.evaluate(() => window.__writes.splice(0))).filter((q) => q[0] >= times[0]), sum = new Map(); let at = 0; for (const [when, ms, name, bytes] of writes) { while (at + 1 < times.length && times[at + 1] <= when) at++; let q = sum.get(name); if (!q) sum.set(name, q = [0, 0, 0, 0]); q[slow[at] * 2] += ms; q[slow[at] * 2 + 1] += bytes; }
      console.log('buffer writes: ms and KB per slow frame | per other frame\n' + [...sum].map(([k, q]) => [k, q[2] / Math.max(1, n[1]), q[3] / 1024 / Math.max(1, n[1]), q[0] / Math.max(1, n[0]), q[1] / 1024 / Math.max(1, n[0])]).sort((a, b) => b[1] - a[1]).slice(0, 12).map((q) => q.slice(1, 3).map((x) => x.toFixed(2)).join(' ') + ' | ' + q.slice(3).map((x) => x.toFixed(2)).join(' ') + '  ' + q[0]).join('\n'));
      console.log('slow frames', n[1], 'of', times.length, 'at', slow.map((q, i) => q ? i + ':' + (times[i + 1] - times[i]).toFixed(0) : '').filter(Boolean).slice(0, 60).join(' '));
      for (const [name, m] of [['own', own], ['total', total]]) console.log(name + ' ms per slow frame | per other frame\n' + [...m[1]].map(([a, v]) => [a, v / Math.max(1, n[1]), (m[0].get(a) ?? 0) / Math.max(1, n[0])]).sort((a, b) => (b[1] - b[2]) - (a[1] - a[2])).slice(0, 12).map((q) => q[1].toFixed(2) + ' | ' + q[2].toFixed(2) + '  ' + q[0]).join('\n'));
    }
    const perf = await game('perf'); report.push({ shot: n, quality: values.quality, ...frames, ...perf }); console.log(JSON.stringify(report.at(-1)));
  }
  console.log('most bindings in one fragment shader', JSON.stringify(await page.evaluate(() => window.__bindings)), 'baked', JSON.stringify(await page.evaluate(() => window.__render?.baked())));
  const errors = await game('errors'); if (errors.length) { failed = true; console.log('errors', errors.length, [...new Set(errors.map((e) => e.message.slice(0, 700)))].slice(0, 5).join('\n--- ')); }
} catch (e) { failed = true; console.error('stopped:', e.message.slice(0, 2500)); } finally {
  if (log.length) console.log('browser log (' + log.length + '):\n' + [...new Set(log)].slice(0, 14).map((l) => l.slice(0, 900)).join('\n'));
  writeFileSync(values.out + '/report' + values.tag + '.json', JSON.stringify(report, null, 1)); await browser.close(); await server.close();
}
process.exit(failed ? 1 : 0);

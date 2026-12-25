// Writes the streets exactly as the game builds them, for the light baker.
// tools/remote.sh w5 --gpu xvfb-run -a -s "-screen 0 1280x720x24" node src/render/bake/export.mjs <out dir> -4_1 -4_2 -4_3
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { wireRender } from '../dev/wire.mjs';

const [dir, ...keys] = process.argv.slice(2); if (!dir || !keys.length) throw new Error('usage: export.mjs <out dir> <chunk key> ...'); mkdirSync(dir, { recursive: true });
// The page posts its geometry back to the server it came from.
const sink = { name: 'bake-sink', configureServer(v) { v.middlewares.use('/__bake', (q, r) => { const parts = []; q.on('data', (d) => parts.push(d)); q.on('end', () => { writeFileSync(dir + '/' + q.url.slice(1).replace(/[^\w.-]/g, '_'), Buffer.concat(parts)); r.end('ok'); }); }); } };
const server = await createServer({ logLevel: 'error', plugins: [wireRender(), sink], server: { port: 5880, strictPort: false, hmr: false } }); await server.listen();
const browser = await chromium.launch({ channel: 'chromium', headless: false, env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  // Meshes in the scene hold only the squares in view (src/city/core/packed.ts), so the whole streets are taken from the worker that builds them.
  await page.addInitScript((keys) => {
    const built = window.__built = { near: new Map(), fine: new Map(), sheets: new Map(), far: null }, W = window.Worker;
    window.Worker = class extends W { constructor(...a) { super(...a); this.addEventListener('message', ({ data: d }) => {
      if (d?.far?.parts) built.far = d.far.parts; const r = d?.chunk; if (!r?.geo || r.lod !== 0) return; const fine = r.layer === 'detail', { origin, parts, lightmap, lamps } = r.geo; (fine ? built.fine : built.near).set(r.key, { origin, lightmap, lamps: fine ? [] : lamps, parts: parts.map((p) => ({ ...p })) });
      if (keys.includes(r.key)) { const all = d.strips?.length ? d.strips : [d.picture], c = new OffscreenCanvas(all[0].width, all.reduce((n, p) => n + p.height, 0)), g = c.getContext('2d'); let y = 0; for (const p of all) { if (p.data) g.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, y); else g.drawImage(p, 0, y); y += p.height; } built.sheets.set(r.key + (fine ? '-detail' : ''), c); }
    }); } };
  }, keys); await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=1234&quality=high');
  await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 240000 }); const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  const list = await page.evaluate(async (keys) => {
    const g = window.__game, built = window.__built, send = (name, body) => fetch('/__bake/' + name, { method: 'POST', body }).then((r) => { if (!r.ok) throw new Error(name + ' was not stored'); }); await g.start({ quality: 'high', clockMinutes: 1035 });
    const settle = async () => { for (let i = 0, calm = 0; i < 4000; i++) { await g.step(1); calm = g.state().counts.pendingLoads === 0 ? calm + 1 : 0; if (calm > 5) return; if (!calm) await new Promise((f) => setTimeout(f, 10)); } throw new Error('the city is still loading'); };
    // Every baked street and all its neighbours are built in full: stand in each of them once.
    const around = new Set(keys.flatMap((k) => { const [x, z] = k.split('_').map(Number); return [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => (x + i) + '_' + (z + j))); })), slots = new Set(built.far.flatMap((p) => p.blocks.map((q) => q.id)));
    for (const k of around) { if (!slots.has(k)) continue; const [a, b] = k.split('_').map(Number), x = a * 128 + 64, z = b * 128 + 64, h = window.__city.height(x, z); g.freeCamera({ x, y: h + 8, z, tx: x + 1, ty: h, tz: z + 1 }); await settle(); if (!built.near.has(k)) throw new Error(k + ' was never built in full'); }
    const out = [], store = async (name, target, r, sheet, pick) => {
      const rec = { chunk: name, target, origin: r.origin, lightmap: r.lightmap, lamps: r.lamps, signature: target ? window.__render.signature(r.parts.map((p) => ({ name: p.material, geometry: { getAttribute: (n) => (n === 'uv1' && p.uv1 ? { array: p.uv1 } : undefined) } }))) : null, parts: [] }, blobs = []; let at = 0;
      const put = (v) => { const b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice(), pad = (4 - (b.length % 4)) % 4, e = [at, v.length]; blobs.push(b, new Uint8Array(pad)); at += b.length + pad; return e; };
      if (target && !rec.lightmap) throw new Error(name + ' has no light-map layout');
      for (const p of r.parts) { const index = pick ? pick(p) : Uint32Array.from(p.index); if (index.length) rec.parts.push({ material: p.material, position: put(p.position), normal: put(p.normal), uv: put(p.uv), uv1: p.uv1 ? put(p.uv1 instanceof Uint16Array ? Float32Array.from(p.uv1, (v) => v / 65535) : p.uv1) : null, tint: put(p.tint), index: put(index) }); }
      rec.file = name + '.bin'; await send(rec.file, new Blob(blobs)); if (target && sheet) { rec.sheet = name + '.png'; await send(rec.sheet, await sheet.convertToBlob({ type: 'image/png' })); } out.push(rec);
    };
    for (const [k, r] of built.near) if (around.has(k)) await store(k, keys.includes(k), r, built.sheets.get(k), null);
    for (const k of keys) { const r = built.fine.get(k); if (!r) throw new Error(k + ' has no detail layer'); await store(k + '-detail', true, r, built.sheets.get(k + '-detail'), null); }
    // The simple version stands in for the rest of the town.
    await store('far', false, { origin: [0, 0, 0], lightmap: null, lamps: [], parts: built.far }, null, (p) => { const q = p.blocks.filter((b) => !built.near.has(b.id) || !around.has(b.id)), a = new Uint32Array(q.reduce((n, b) => n + b.count, 0)); let n = 0; for (const b of q) { a.set(p.index.subarray(b.start, b.start + b.count), n); n += b.count; } return a; });
    return out;
  }, keys);
  writeFileSync(dir + '/scene.json', JSON.stringify({ keys, groups: list })); console.log(list.map((l) => l.chunk + (l.target ? '*' : '') + ' ' + l.parts.length + ' ' + JSON.stringify(l.lightmap) + ' ' + (l.sheet ?? '')).join('\n'));
} finally { await browser.close(); await server.close(); }

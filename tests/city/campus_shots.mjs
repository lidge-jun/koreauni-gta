// Pictures of university buildings for comparison with photographs, one from the air and one from the pavement each, on the RTX 5090:
// tools/remote.sh <lane> --gpu=linux xvfb-run -a -s "-screen 0 1920x1080x24" node tests/city/campus_shots.mjs <folder> <id | all> ... [--clock 840] [--from side in degrees] [--views file.json]
// --views names a file with cameras of your own: [{ name, x, y, z, tx, ty, tz, fov }], y and ty in metres above the sea.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { planBuilding } from '../../src/city/buildings/plan.ts';
import { loadIndex } from './helpers.ts';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { clock: { type: 'string', default: '840' }, weather: { type: 'string', default: 'clear' }, quality: { type: 'string', default: 'high' }, views: { type: 'string' }, kinds: { type: 'string', default: 'air,street' }, from: { type: 'string', default: '32' } } });
const [out = 'out/campus', ...ids] = positionals, ix = loadIndex(), kinds = values.kinds.split(',');

/** Free ground in front of a wall, up to the distance asked for. */
const room = (f, u, most) => { let d = 2; for (; d < most; d += 1) if (ix.buildingAt(f.x + f.rx * u + f.nx * (d + 1), f.z + f.rz * u + f.nz * (d + 1))) break; return d; };
function viewsOf(id) {
  const fp = ix.byId.get(id); if (!fp) throw new Error('no building ' + id);
  const p = planBuilding(ix, fp), i = fp.info, w = p.campus?.front ?? p.walls.reduce((m, q) => (q.f.length > m.f.length ? q : m)), f = w.f, x = (fp.minX + fp.maxX) / 2, z = (fp.minZ + fp.maxZ) / 2, half = Math.hypot(fp.maxX - fp.minX, fp.maxZ - fp.minZ) / 2, high = i.roofY - i.baseY, a = Number(values.from) * Math.PI / 180, dx = f.nx * Math.cos(a) - f.nz * Math.sin(a), dz = f.nx * Math.sin(a) + f.nz * Math.cos(a), list = [];
  const far = half * 1.45 + high * 0.9 + 8; if (kinds.includes('air')) list.push({ name: id + '_air', x: x + dx * far, y: i.roofY + far * 0.42, z: z + dz * far, tx: x, ty: i.baseY + high * 0.45, tz: z, fov: 50 });
  if (kinds.includes('street')) { const u = p.campus ? p.campus.door : f.length / 2, d = room(f, u, Math.max(24, high * 1.3 + 8)), side = Math.min(d * 0.45, 12), cx = f.x + f.rx * (u + side) + f.nx * d, cz = f.z + f.rz * (u + side) + f.nz * d; list.push({ name: id + '_street', x: cx, y: ix.height(cx, cz) + 1.8, z: cz, tx: f.x + f.rx * u, ty: p.streetY + high * 0.36, tz: f.z + f.rz * u, fov: d < 16 ? 84 : 68 }); }
  return list;
}
const wanted = ids.includes('all') ? [...ix.byId.values()].filter((f) => f.info.owner === 'city' && planBuilding(ix, f).campus && !planBuilding(ix, f).campus.annex).map((f) => f.info.id) : ids;
const views = [...(values.views ? JSON.parse(readFileSync(values.views, 'utf8')) : []), ...wanted.flatMap(viewsOf)]; if (!views.length) throw new Error('nothing to photograph');
mkdirSync(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { port: 5700 + Math.floor(Math.random() * 200), hmr: false, watch: null } }); await server.listen();
const browser = await chromium.launch({ channel: 'chromium', headless: false, env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const log = new Set(); let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 }); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.add('[' + m.type() + '] ' + m.text().slice(0, 400)); }); page.on('pageerror', (e) => log.add('[pageerror] ' + e.stack));
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=1234&quality=' + values.quality); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 180000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([k, b]) => window.__game[k](...b), [m, a]); await game('ready'); await game('start', { quality: values.quality, clockMinutes: Number(values.clock), weather: values.weather }); await page.addStyleTag({ content: '#ui,#start,#loading{display:none!important}' });
  console.log('gpu', await page.evaluate(async () => { const a = await navigator.gpu?.requestAdapter(); return a ? [a.info.vendor, a.info.architecture, a.info.description].join(' ') : 'none'; }));
  for (const [n, v] of views.entries()) {
    // The clock of the game runs on while streets load; without this a long list ends in the dark.
    if (n && n % 4 === 0) await game('start', { quality: values.quality, clockMinutes: Number(values.clock), weather: values.weather });
    await game('freeCamera', { x: v.x, y: v.y, z: v.z, tx: v.tx, ty: v.ty, tz: v.tz, fov: v.fov ?? 60 });
    await page.evaluate(async () => { const g = window.__game, end = performance.now() + 60000; for (let calm = 0; calm < 6 && performance.now() < end;) { await g.step(1); if (g.state().counts.pendingLoads === 0) calm++; else { calm = 0; await new Promise((f) => setTimeout(f, 30)); } } });
    // New meshes are first drawn a few at a time (src/render/compile.ts), so the picture is only complete after a while.
    await page.evaluate(async () => { const g = window.__game, end = performance.now() + 2500; while (performance.now() < end) { await g.step(2); await new Promise((f) => setTimeout(f, 4)); } }); await game('step', 20); await page.screenshot({ path: out + '/' + v.name + '.jpg', type: 'jpeg', quality: 88 }); console.log(v.name);
  }
} catch (e) { failed = true; console.error('stopped:', e.message); } finally { if (log.size) console.log([...log].slice(0, 12).join('\n')); writeFileSync(out + '/views.json', JSON.stringify(views, null, 1)); await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

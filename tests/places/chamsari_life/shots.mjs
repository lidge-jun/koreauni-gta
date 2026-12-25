// The game with this module switched on, although src/app/modules.ts does not list it yet: it is added while the file is served.
// tools/remote.sh chamsari-life --gpu=linux xvfb-run -a -s "-screen 0 1920x1080x24" node tests/places/chamsari_life/shots.mjs [name] [--quality high] [--list other.json] [--without]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { list: { type: 'string', default: new URL('shots.json', import.meta.url).pathname }, quality: { type: 'string', default: 'high' }, out: { type: 'string', default: 'out/chamsari_life' }, /* the same pictures of the game as it is, to compare the cost */ without: { type: 'boolean', default: false } } }), only = new RegExp(positionals[0] ?? '.');
mkdirSync(values.out, { recursive: true });
const merged = { name: 'chamsari-life-merged', enforce: 'pre', transform: (code, id) => {
  if (!id.endsWith('/src/app/modules.ts') || code.includes('places/chamsari_life/')) return null;
  const next = "import { createModule as chamsariLife } from '../places/chamsari_life/module.ts';\n" + code.replace('tripoHeroes, campusGates', 'tripoHeroes, chamsariLife, campusGates'); if (!/tripoHeroes, chamsariLife/.test(next)) throw new Error('the list of modules has changed'); return next;
} };
const server = await createServer({ logLevel: 'error', plugins: values.without ? [] : [merged], server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false } }); await server.listen();
const browser = await chromium.launch({ channel: 'chromium', headless: false, env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
let failed = false; const log = [], rows = [];
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push('[' + m.type() + '] ' + m.text().slice(0, 600)); }); page.on('pageerror', (e) => log.push('[pageerror] ' + e.message));
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=1234&quality=' + values.quality); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 180000 });
  const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([n, b]) => window.__game[n](...b), [m, a]); let now = null;
  for (const q of JSON.parse(readFileSync(values.list, 'utf8')).filter((v) => only.test(v.name))) {
    const [minutes, weather] = [q.clock ?? 800, q.weather ?? 'clear'];
    if (now !== minutes + weather) { now = minutes + weather; const save = { version: 1, seed: 1234, savedAt: new Date(0).toISOString(), clockMinutes: minutes, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 0, credits: 0, warningPoints: 0 }, missions: { opening: { state: 'done', step: 0, best: null } }, collectibles: [], unlockedRespawns: [], progress: {} }; await game('start', { seed: 1234, clockMinutes: minutes, weather, save }); await game('teleport', { x: q.me[0], z: q.me[1], yaw: 0 }); await game('step', 60); }
    // me: where the player stands. eye and look: the camera, with heights above the player's feet; without them the player's own camera is used.
    await game('teleport', { x: q.me[0], z: q.me[1], yaw: q.yaw ?? 0 }); const y = (await game('state')).player.position.y;
    if (q.eye) await game('freeCamera', { x: q.eye[0], y: y + q.eye[1], z: q.eye[2], tx: q.look[0], ty: y + q.look[1], tz: q.look[2], fov: q.fov ?? 55 }); else { await game('freeCamera', null); await game('look', q.yaw ?? 0, q.pitch ?? -0.1); }
    /* one picture for every four ticks: enough of them for shaders that were first asked for after the jump */ await game('ready'); await game('step', 600); await page.waitForTimeout(300); await game('step', 12);
    if (!q.hud) await page.addStyleTag({ content: 'body, body * { visibility: hidden !important } #view { visibility: visible !important }' }); await page.screenshot({ path: values.out + '/' + q.name + '.jpg', type: 'jpeg', quality: 92 });
    const p = await game('perf'); rows.push({ name: q.name, drawCalls: p.drawCalls, triangles: p.triangles, cpuP50: p.cpuP50, gpuP50: p.gpuP50 }); console.log(JSON.stringify(rows.at(-1)));
  }
  const errors = await game('errors'); if (errors.length) { failed = true; console.log('errors', JSON.stringify(errors.slice(0, 6)).slice(0, 4000)); } writeFileSync(values.out + '/report.json', JSON.stringify({ rows, errors, log }, null, 1));
} catch (e) { failed = true; console.log(String(e.stack).slice(0, 2500)); } finally { if (log.length) console.log([...new Set(log)].slice(0, 14).join('\n').slice(0, 4000)); await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

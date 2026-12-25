// The player in the real game: standing, moving, getting in and out, by day and night, and in the rooms with the three models.
// tools/remote.sh <lane> --gpu=linux xvfb-run -a -s "-screen 0 1920x1080x24" node tests/actors/student_shots.mjs [part ...] ; OUT=out/student_game
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const parts = process.argv.slice(2), want = (n) => !parts.length || parts.includes(n), out = process.env.OUT ?? 'out/student_game', HERE = { x: -415, z: 408 }; mkdirSync(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false } }); await server.listen();
const browser = await chromium.launch({ channel: 'chromium', headless: false, env: { ...process.env, VK_ICD_FILENAMES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=vulkan', '--ozone-platform=x11', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
let failed = false; const log = new Set(), facts = [];
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 }); page.setDefaultTimeout(300000); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.add('[' + m.type() + '] ' + m.text().slice(0, 500)); }); page.on('pageerror', (e) => log.add('[pageerror] ' + e.message));
  await page.goto(server.resolvedUrls.local[0] + '?test=1&seed=1234&quality=high'); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 300000 }); const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  const game = (m, ...a) => page.evaluate(([n, b]) => window.__game[n](...b), [m, a]), step = (n) => game('step', n), me = async () => (await game('state')).player;
  const start = async (minutes) => { const save = { version: 1, seed: 1234, savedAt: new Date(0).toISOString(), clockMinutes: minutes, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 0, credits: 0, warningPoints: 0 }, missions: { opening: { state: 'done', step: 0, best: null } }, collectibles: [], unlockedRespawns: [], progress: { 'flag.cap-whistle': 1, 'how.cap-whistle': 1 } }; await game('start', { seed: 1234, clockMinutes: minutes, weather: 'clear', save }); await game('teleport', { ...HERE, yaw: 0 }); await step(60); await game('ready'); };
  const snap = async (n, hud = false) => { const css = hud ? null : await page.addStyleTag({ content: 'body, body * { visibility: hidden !important } #view { visibility: visible !important }' }); await page.waitForTimeout(150); await page.screenshot({ path: out + '/' + n + '.jpg', type: 'jpeg', quality: 92 }); if (css) await css.evaluate((e) => { e.remove(); }); console.log(n); };
  /** A camera beside the player, turned with him: right, up, ahead; and the height it looks at. */
  const side = async (n, r, up, ahead, look = 0.95, fov = 45, frames = 8) => { for (let i = 0; i < frames; i++) { const p = await me(), s = Math.sin(p.yaw), c = Math.cos(p.yaw), q = p.position; await game('freeCamera', { x: q.x + r * c - ahead * s, y: q.y + up, z: q.z - r * s - ahead * c, tx: q.x, ty: q.y + look, tz: q.z, fov }); await step(1); } await snap(n); };
  const stand = async () => { await game('teleport', { ...HERE, yaw: 0 }); await step(50); };
  if (want('stand')) { await start(800); await stand(); await side('01_front', 0.5, 1.45, 2.6); await side('02_back', -0.3, 1.5, -2.3, 1.05); await side('03_face', 0.12, 1.66, 0.8, 1.62, 32); await game('freeCamera', null); await game('look', 0, -0.1); await step(60); await snap('04_game_view', true); }
  if (want('move')) {
    if (!want('stand')) await start(800);
    const go = async (n, sprint, ticks) => { await stand(); await game('moveTo', HERE.x, HERE.z - 60, { sprint, timeoutTicks: ticks }); const p = await me(); facts.push({ n, speed: +Math.hypot(p.velocity.x, p.velocity.z).toFixed(2) }); await side(n, 2.9, 1.0, 0.6, 0.9, 45, 3); };
    await go('10_run_a', false, 70); await go('11_run_b', false, 78); await go('12_sprint_a', true, 90); await go('13_sprint_b', true, 97); await game('freeCamera', null); await stand(); await game('moveTo', HERE.x, HERE.z - 60, { sprint: true, timeoutTicks: 80 }); await snap('14_sprint_game_view', true);
    // Real keys: they stay down while the game is stepped by hand.
    const keys = async (list, f) => { for (const k of list) await page.keyboard.down(k); await f(); for (const k of list) await page.keyboard.up(k); };
    await stand(); await game('freeCamera', null); await keys(['KeyW', 'ShiftLeft'], async () => { await step(70); await page.keyboard.down('Space'); await step(12); await side('15_jump', 2.9, 1.0, 0.6, 1.0, 45, 2); await page.keyboard.up('Space'); facts.push({ jump: +(await me()).velocity.y.toFixed(2) }); await step(60); });
    await stand(); await game('freeCamera', null); await keys(['KeyW', 'ShiftLeft'], async () => { await step(80); await page.keyboard.down('KeyC'); await step(16); await side('16_slide', 2.7, 0.9, 0.9, 0.45, 45, 2); const v = (await me()).velocity; facts.push({ slide: +Math.hypot(v.x, v.z).toFixed(2) }); await page.keyboard.up('KeyC'); await step(60); });
    await stand(); await keys(['KeyC', 'KeyW'], async () => { await step(50); await side('17_crouch', 2.7, 1.0, 0.9, 0.7, 45, 2); }); await step(40);
  }
  if (want('ride')) for (const [i, k] of ['sedan', 'scooter', 'kickboard', 'tiger'].entries()) {
    if (i === 0 && !want('stand') && !want('move')) await start(800); await stand(); if (k === 'tiger') { await game('step', 500); await game('press', 'megaphone', 60); await step(260); await game('press', 'interact', 2); await step(8); } else { await game('spawnVehicle', k); await step(20); }
    const inside = k === 'tiger' ? (await me()).vehicle : await game('enterNearestVehicle'); facts.push({ ride: k, inside: inside !== null }); if (inside === null) { failed = true; continue; }
    await side('2' + i + '_' + k + '_entering', k === 'sedan' ? -3.4 : 2.6, 1.5, 1.6, 0.8, 48, 6); await step(60); if (k === 'sedan') { await side('2' + i + '_sedan_seated', -1.9, 1.35, 1.8, 0.95, 40); await side('2' + i + '_sedan_driver', -0.9, 1.3, 1.9, 1.0, 34); } else await side('2' + i + '_' + k + '_seated', 2.4, 1.6, 1.8, 1.0, 46);
    if (k !== 'sedan') { await page.evaluate(() => { void window.__game.press('throttle', 90); void window.__game.press('moveForward', 90); }); await step(50); await side('2' + i + '_' + k + '_moving', 2.6, 1.4, 1.2, 1.0, 48, 4); }
    for (let n = 0; n < 8 && (await me()).vehicle !== null; n++) { await game('press', 'brake', 90); await game('press', 'interact', 2); await step(12); } const outside = (await me()).vehicle === null; facts.push({ ride: k, outside }); if (!outside) failed = true; await step(50); await side('2' + i + '_' + k + '_after', 2.0, 1.4, 2.6);
  }
  if (want('night')) { await start(1290); await stand(); await side('30_night_front', 0.5, 1.45, 2.6); await side('31_night_back', -0.3, 1.5, -2.6, 1.05); await game('freeCamera', null); await game('look', 0, -0.1); await step(60); await snap('32_night_game_view', true); }
  /** A place in the frame of Hana Square. */ const hana = (x, y, z) => [-673 + x * Math.cos(0.541059) + z * Math.sin(0.541059), y, 386.835 - x * Math.sin(0.541059) + z * Math.cos(0.541059)];
  if (want('rooms')) for (const [hour, tag] of [[800, 'day'], [1290, 'night']]) {
    await start(hour);
    for (const [n, x, y, z, eye, look, fov] of [
      ['40_statue', -291.5, 24.1, -158.6, [-289.6, 25.75, -158.4], [-294.7, 25.7, -164.3], 58], ['41_statue_face', -291.5, 24.1, -158.6, [-292.6, 25.9, -160.2], [-294.7, 26.1, -164.3], 40],
      ['42_elephant', 102.4, 10.3, -282.6, [101.0, 11.8, -282.6], [104.2, 11.3, -278.6], 58], ['43_elephant_side', 102.4, 10.3, -282.6, [104.4, 11.9, -283.2], [104.2, 11.3, -278.6], 60], ['44_piano', 100.2, 10.3, -285.2, [100.1, 11.7, -286.0], [97.6, 10.9, -287.35], 58], ['45_piano_keys', 100.2, 10.3, -285.2, [95.2, 11.5, -288.9], [97.6, 10.85, -287.35], 55],
      ['47_hana_piano', ...hana(-45.5, 2.25, -34.4), hana(-45.6, 4.0, -33.0), hana(-48.7, 2.95, -29.9), 55], ['48_hana_keys', ...hana(-45.5, 2.25, -34.4), hana(-51.6, 3.9, -31.6), hana(-48.9, 2.95, -29.8), 60],
    ]) { await game('freeCamera', null); await game('teleport', { x, y, z, yaw: Math.atan2(-(look[0] - x), -(look[2] - z)) }); await step(40); await game('ready'); if (n === '47_hana_piano') { await step(400); await page.waitForTimeout(4000); await game('ready'); } await game('freeCamera', { x: eye[0], y: eye[1], z: eye[2], tx: look[0], ty: look[1], tz: look[2], fov }); await step(40); await game('ready'); await page.waitForTimeout(500); await step(12); await snap(n + '_' + tag); const p = await me(); facts.push({ n, tag, y: +p.position.y.toFixed(2) }); }
    await game('teleport', { x: -291.2, y: 24.1, z: -159.2, yaw: 0.8337 }); await game('freeCamera', null); await game('look', 0.8337, 0.02); await step(90); await game('ready'); await step(20); await snap('46_statue_game_view_' + tag, true);
  }
  const perf = await game('perf'), errors = await game('errors'); if (errors.length) { failed = true; console.log('errors', JSON.stringify(errors.slice(0, 6)).slice(0, 3000)); } console.log(JSON.stringify(facts)); console.log('perf', JSON.stringify(perf).slice(0, 700)); writeFileSync(out + '/report.json', JSON.stringify({ facts, errors, perf, log: [...log] }, null, 1));
} catch (e) { failed = true; console.log(String(e.stack).slice(0, 2500)); } finally { if (log.size) console.log([...log].slice(0, 14).join('\n').slice(0, 4000)); await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

// Whether two builds draw the same picture: node src/render/dev/same.mjs --a out/dist-before --b out/dist-after [--out out/same] [--only 'hall|car'] [--quality high]
// Every place is photographed in both builds after the same number of ticks, and once more in the first one. Leaves, water, clouds and people never
// stand quite still, so the difference between the two runs of the same build tells what a difference is worth. Writes png files and same.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { open, serve } from './page.mjs';

const { values: v } = parseArgs({ options: { a: { type: 'string', default: 'out/dist-before' }, b: { type: 'string', default: 'out/dist-after' }, out: { type: 'string', default: 'out/same' }, only: { type: 'string', default: '' }, quality: { type: 'string', default: 'high' }, size: { type: 'string', default: '1920x1080' }, channel: { type: 'string', default: 'chromium' } } });
/** Frames of the buildings, from src/places. Eye and look are metres in that frame, the height is above the ground there. */
const HALL = [-153.17, -136.62, 0.8565], PLAZA = [-29.499, -28.495, 0.85115], PI = [-326.99, 171.54, 0.464], SCIENCE = [-612.3, 526.1, 0.51557], HUMAN = [-254.172, 66.687, 0.8456], GATE = [4.5, -0.77, 0.87249], TOWN = [0, 0, 0], HANA = [-673, 386.835, 0.541059], MEMORIAL = [-131.8, 144.76, 0.8835441], CU = [-417.9, 498.9, -Math.PI / 2], BUNSIK = [-403.8, 461.6, Math.PI / 2];
const SHOTS = [
  ['main_hall_wall', HALL, [-20, 1.7, 9], [-24, 5, 2], 55], ['main_hall_room', HALL, [1.5, 1.7, -5.2], [-3, 1.8, -9.5], 70], ['main_hall_dusk', HALL, [-14, 1.8, 34], [2, 8, 0], 60, 1035],
  ['central_plaza', PLAZA, [0, 14, 62], [0, 1, -30], 62], ['central_plaza_close', PLAZA, [6, 1.7, 8], [-6, 1.5, -24], 65], ['main_gate', GATE, [3, 1.7, 15], [0, 3.2, 0], 60], ['main_hall', HALL, [0, 1.8, 46], [0, 9, 0], 62], ['main_hall_close', HALL, [7, 1.7, 11], [-1, 4.2, 0], 62],
  ['piville_front_in', PI, [23.5, 19.1, 21], [24, 23.7, 0], 66], ['piville_air_in', PI, [-14, 42.5, 34], [10, 21, 0], 60], ['piville_close', PI, [6, 1.7, 17], [12, 3.4, 4], 62], ['science_plaza', SCIENCE, [0, 13, 98], [0, 2, 10], 62], ['science_plaza_close', SCIENCE, [8, 1.7, 62], [-6, 2, 24], 62],
  ['humanities', HUMAN, [0, 2.5, 44], [0, 9, -6], 62], ['humanities_close', HUMAN, [7, 1.7, 9], [-1, 3.6, -3], 62], ['chamsari', TOWN, [-416.5, 1.7, 360], [-414.2, 2.6, 432], 66], ['chamsari_dusk', TOWN, [-413.9, 1.7, 432], [-417, 2.8, 360], 66, 1035],
  // Heights of the places called _in are those of the world.
  ['hana_atrium_in', HANA, [-84, 3.9, -38.8], [-100, 6.6, -38.8], 78], ['hana_cafe_in', HANA, [-2.2, 3.8, -42.2], [-12, 3.2, -46.5], 75], ['hana_court_in', HANA, [-62.8, 8.6, -50.5], [-76, 4.5, -36], 72], ['memorial_in', MEMORIAL, [8.2, 7, 3.4], [20, 8.2, 10.4], 78], ['shop_cu_in', CU, [6.2, 6.7, 1.2], [6.6, 6.2, 8], 75], ['shop_bunsik_in', BUNSIK, [6.2, 9.2, 1.2], [5.6, 8.6, 7], 75],
  ...['sedan', 'taxi', 'bus'].map((car) => ['car_' + car, TOWN, [-415, 0, 410], null, 50, 780, car]),
].filter((s) => new RegExp(v.only).test(s[0]));
const [width, height] = v.size.split('x').map(Number); mkdirSync(v.out, { recursive: true });
async function round(dist, tag) {
  const { base, close } = await serve(dist), w = await open({ width, height, dpr: 1, channel: v.channel }), { page } = w;
  try {
    page.on('pageerror', (e) => console.log('[pageerror]', e.message)); await page.goto(base + '?test=1&seed=1234&quality=' + v.quality); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 300000 }); const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
    const game = async (m, ...a) => { for (let i = 0; ; i++) { try { return await page.evaluate(([k, b]) => window.__game[k](...b), [m, a]); } catch (e) { if (i > 9 || !String(e).includes('still loading')) throw e; } } };
    // Waiting draws pictures but lets no time pass in the world, so both builds are at the same tick.
    const quiet = async () => { for (let i = 0, n = 0; i < 60 && n < 3; i++) { await game('ready'); const s = await page.evaluate(() => window.__render.shaders()); n = s.pending || s.curtain || s.swaps ? 0 : n + 1; await page.waitForTimeout(150); } };
    await page.addStyleTag({ content: '#start,#ui{display:none!important}' }); let clock = 780; await game('start', { quality: v.quality, clockMinutes: clock, weather: 'clear' }); await game('step', 400);
    for (const [name, [ox, oz, yaw], eye, look, fov, at = 780, car] of SHOTS) {
      if (at !== clock) { clock = at; await game('start', { quality: v.quality, clockMinutes: clock, weather: 'clear' }); await game('step', 400); }
      const put = ([x, , z]) => [ox + x * Math.cos(yaw) + z * Math.sin(yaw), oz - x * Math.sin(yaw) + z * Math.cos(yaw)], [ex, ez] = put(eye), ground = (x, z) => page.evaluate(([a, b]) => window.__city.height(a, b), [x, z]);
      if (car) { await game('teleport', { x: ex, z: ez }); await game('spawnVehicle', car); const p = (await game('state')).player.position; let best = await game('enterNearestVehicle'); if (best === null) { console.log(name + ': could not get in'); continue; } await game('step', 60); const q = (await game('state')).player; void p; const f = [-Math.sin(q.yaw), -Math.cos(q.yaw)], far = car === 'bus' ? 11 : 5.6; await game('freeCamera', { x: q.position.x + f[0] * far * 0.8 + f[1] * far * 0.55, y: q.position.y + 1.7, z: q.position.z + f[1] * far * 0.8 - f[0] * far * 0.55, tx: q.position.x, ty: q.position.y + (car === 'bus' ? 1.5 : 0.7), tz: q.position.z, fov }); }
      else { const [tx, tz] = put(look), back = Math.hypot(ex - tx, ez - tz) || 1; await game('teleport', { x: ex + (ex - tx) / back * 3, z: ez + (ez - tz) / back * 3 }).catch(() => {}); const inside = name.endsWith('_in') ? 0 : name.endsWith('_room') ? 11.5 : null, y0 = inside !== null ? inside : await ground(ex, ez), y1 = inside !== null ? inside : await ground(tx, tz); await game('freeCamera', { x: ex, y: y0 + eye[1], z: ez, tx, ty: y1 + look[1], tz, fov }); }
      await quiet(); await game('step', 60); await quiet(); await game('step', 40); await w.shoot(join(v.out, name + '.' + tag + '.png')); if (car) { await game('freeCamera', null); await game('press', 'interact', 2); await game('step', 60); }
    }
    const errors = await game('errors'); if (errors.length) console.log(tag + ' errors', [...new Set(errors.map((e) => e.message.slice(0, 200)))].slice(0, 5).join('\n'));
  } finally { await w.close(); close(); }
}
await round(v.a, 'a'); await round(v.b, 'b'); await round(v.a, 'c');
const w = await open({ width: 800, height: 600, dpr: 1, channel: v.channel }), rows = [];
try {
  for (const [name] of SHOTS) {
    let l; try { l = ['a', 'b', 'c'].map((t) => 'data:image/png;base64,' + readFileSync(join(v.out, name + '.' + t + '.png')).toString('base64')); } catch { continue; }
    const r = await w.page.evaluate(async (urls) => {
      const [a, b, c] = await Promise.all(urls.map(async (u) => { const i = await createImageBitmap(await (await fetch(u)).blob()), k = new OffscreenCanvas(i.width, i.height), g = k.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; }));
      const diff = (p, q) => { let sum = 0, sq = 0, big = 0; for (let i = 0; i < p.length; i += 4) { const d = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])); sum += d; sq += d * d; if (d > 24) big++; } const n = p.length / 4; return { mean: +(sum / n).toFixed(3), psnr: +(10 * Math.log10(65025 / Math.max(1e-9, sq / n))).toFixed(1), over24: +(big / n * 100).toFixed(3) }; }; return { changed: diff(a, b), noise: diff(a, c) };
    }, l); rows.push({ name, ...r }); console.log(name.padEnd(22), 'before to after', JSON.stringify(r.changed), ' before twice', JSON.stringify(r.noise));
  }
} finally { await w.close(); }
writeFileSync(join(v.out, 'same.json'), JSON.stringify(rows, null, 1));

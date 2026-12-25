// Pictures and cost of the streets inside the whole game, with every module running:
// tools/remote.sh w2 --gpu xvfb-run -a -s "-screen 0 1920x1080x24" node tools/qa/play.mjs city-streets
import { VIEWS } from '../../../src/city/dev/views.mjs';
const PLAYER = [['chamsari', -414.8, 380, Math.PI], ['ogeori', -409.5, 566, 0], ['godaeap', 88, -48, 2.5], ['gate', 6, 14, 0.6]];
const DAY = ['ch_south_128', 'ch_wall_2m', 'og_north', 'og_east_a', 'og_corner', 'gd_down', 'gd_a', 'gate_eye', 'ogeori_eye', 'godaeap_eye'], NIGHT = ['n_ch_south', 'og_north', 'gd_down'];
const MOST = 2_500_000;
export default async function cityStreets({ game, check, shot, page }) {
  await game('ready'); await game('start', { clockMinutes: 15 * 60, weather: 'clear' }); await game('setClock', 'manual');
  await game('step', 1200); // the opening flight owns the camera until it lands
  const all = Object.values(VIEWS).flat(), costs = [];
  const settle = async () => { for (let i = 0; i < 600; i++) { await game('step', 1); if (i > 5 && (await game('state')).counts.pendingLoads === 0) return; } throw new Error('the city is still loading'); };
  const cost = async (name) => { const p = await game('perf'), c = await page.evaluate(() => window.__city.stats()); costs.push({ name, drawCalls: p.drawCalls, triangles: p.triangles, gpuP50: p.gpuP50, cpuP50: p.cpuP50, geometryMB: Math.round(c.geometryBytes / 1e6), textureMB: Math.round(c.textureBytes / 1e6), cityTriangles: c.triangles }); console.log(JSON.stringify(costs.at(-1))); };
  for (const [name, x, z, yaw] of PLAYER) { await game('teleport', { x, z, yaw }); await game('look', yaw, -0.05); await settle(); await shot(`me-${name}`); await cost(`me-${name}`); }
  const fly = async (name, tag) => {
    const v = all.find((q) => q.name === name); if (!v) throw new Error(`no view named ${name}`);
    // The player stands near the camera, so traffic and people are there too.
    await game('teleport', { x: v.x, z: v.z, yaw: 0 }); const [a, b] = await page.evaluate((q) => [window.__city.height(q.x, q.z), window.__city.height(q.tx, q.tz)], v);
    await game('freeCamera', { x: v.x, y: a + v.y, z: v.z, tx: v.tx, ty: b + v.ty, tz: v.tz, fov: v.fov ?? 60 }); await settle(); await shot(name + tag); await cost(name + tag);
  };
  for (const n of DAY) await fly(n, '');
  await game('start', { clockMinutes: 20 * 60 + 15, weather: 'rain' }); await game('setClock', 'manual'); await game('step', 1200);
  for (const n of NIGHT) await fly(n, '-night');
  await game('freeCamera', null);
  const worst = costs.reduce((m, c) => (c.triangles > m.triangles ? c : m)); check('every street view stays under 2.5 million triangles', worst.triangles <= MOST, worst);
}

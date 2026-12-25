/**
 * Crowd, traffic and rider pictures and costs with the stand-in simulation of tests/actors. CROWD=look,cost,night,rain,rides picks parts.
 * The module list is patched while it is served, so nothing in src/app changes. Vehicle models that are not merged yet are read from
 * out/dev/*.glb when CROWD_DEV=1.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
const HERE = { x: -415, z: 408 }, want = (process.env.CROWD ?? 'look,cost').split(','), dev = process.env.CROWD_DEV === '1';
const DEV = { sedan: 3 };

export default async function crowd({ page, check, shot, values }) {
  const call = (m, ...a) => page.evaluate(([n, args]) => window.__game[n](...args), [m, a]), dir = values.out + '/crowd';
  await page.route('**/src/app/modules.ts*', async (route) => { const r = await route.fetch(); let t = await r.text(); t = t.replace(/"\/src\/app\/actors\.ts[^"]*"/, '"/src/actors/module.ts"'); t = 'import { createModule as standIn } from "/tests/actors/stand_in_sim.ts";\n' + t.replace(/(MODULES[^=]*=\s*\[\s*world,)/, '$1 standIn,').replace(/\bsim,/, ''); await route.fulfill({ response: r, body: t }); });
  // CROWD_CAR_FAR="13, 48" tries other distances at which vehicles change to a coarser model.
  if (process.env.CROWD_CAR_FAR) await page.route('**/src/actors/traffic.ts*', async (route) => { const r = await route.fetch(), t = await r.text(), n = t.replace(/(VEHICLE_LEVELS = \{\s*far: \[)[^\]]*/, '$1' + process.env.CROWD_CAR_FAR); if (!n.includes('far: [' + process.env.CROWD_CAR_FAR)) throw new Error('VEHICLE_LEVELS was not found'); await route.fulfill({ response: r, body: n }); });
  if (process.env.RENDER === 'new') await page.route('**/src/app/main.ts*', async (route) => { const r = await route.fetch(); let t = await r.text(); t = t.replace(/"\/src\/app\/renderer\.ts[^"]*"/, '"/src/render/module.ts"').replace(/import \{ createBasicMaterials \} from "[^"]*";/, 'import { createMaterials as createBasicMaterials } from "/src/render/materials/port.ts";'); await route.fulfill({ response: r, body: t }); });
  // GPU times of single frames: the public numbers cover the whole run and cannot be cut into parts.
  for (const f of ['src/app/renderer.ts', 'src/render/module.ts']) await page.route('**/' + f + '*', async (route) => { const r = await route.fetch(), t = await r.text(); await route.fulfill({ response: r, body: t.replace(/gpu\.push\(t\.delta\)/, '(gpu.push(t.delta), (window.__gpuFrames ??= []).push(t.delta))') }); });
  if (dev) {
    const list = Object.entries(DEV).flatMap(([k, n]) => { const have = Array.from({ length: n }, (_, i) => k + '.lod' + i + '.glb').filter((f) => existsSync('out/dev/' + f)); return have.length ? [{ id: 'vehicle.' + k, lane: 'vehicles', url: 'dev/' + have[0], type: 'glb', bytes: 0, sha256: '', licence: 'project-original', author: 'vehicles lane', sourceUrl: null, attribution: null, modified: false, lods: have.slice(1).map((f) => ({ url: 'dev/' + f, triangles: 0, maxDistance: 0 })) }] : []; });
    await page.route('**/dev/*.glb', (route) => { const f = 'out/dev/' + route.request().url().split('/').pop(); route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: readFileSync(f) }); });
    await page.route('**/*virtual:assets*', async (route) => { const r = await route.fetch(), t = await r.text(); await route.fulfill({ response: r, body: t.replace(/export default (\[[\s\S]*\]);?/, (_a, j) => 'export default ' + JSON.stringify([...JSON.parse(j).filter((e) => !list.some((d) => d.id === e.id)), ...list]) + ';') }); });
  }
  await page.reload(); await page.waitForFunction(() => window.__game || document.documentElement.dataset.bootError, null, { timeout: 180000 }); const boot = await page.evaluate(() => document.documentElement.dataset.bootError ?? null); if (boot) throw new Error('boot failed: ' + boot);
  await call('ready');
  let flown = false;
  const /** Several drawn frames, so that cross-fades between levels are over. */ settle = async (n = 10) => { for (let i = 0; i < n; i++) await call('step', 3); }, fill = (cars, people, radius) => page.evaluate(([c, p, r]) => { window.__standIn.radius = r; window.__standIn.setDensity(c, p); }, [cars, people, radius]), step = (n) => call('step', n);
  const start = async (clock, weather) => {
    // The opening flight sets a time of its own when it lands, so the first start is made twice.
    if (!flown) { await call('start', { clockMinutes: clock, weather }); await call('setClock', 'manual'); await step(1300); flown = true; }
    await call('start', { clockMinutes: clock, weather, quality: process.env.CROWD_QUALITY ?? 'high' }); await page.addStyleTag({ content: 'body *:not(#view) { visibility: hidden !important; } #view { visibility: visible !important; }' }); await call('setClock', 'manual'); await step(60);
    await call('teleport', { x: HERE.x, z: HERE.z, yaw: 0 }); };
  /** Points the camera at an agent from a distance. side: degrees from its face. */
  const aim = async (pick, distance, side, up = 1.5, fov = 50) => page.evaluate(([p, d, a, u, f]) => {
    const list = window.__actors.agents().filter((v) => (p.key ? p.key.includes(v.key) : v.kind === 2) && (p.moving === undefined || (v.speed > 0.6) === p.moving) && (!p.flag || v.flags & p.flag) && (!p.level || v.level >= 0)), all = window.__actors.agents(), me = window.__game.state().player.position; list.sort((x, y) => Math.hypot(x.x - me.x, x.z - me.z) - Math.hypot(y.x - me.x, y.z - me.z)); const free = p.key ? list : list.filter((v) => !all.some((o) => o !== v && Math.hypot(o.x - v.x, o.z - v.z) < 1.9)), held = p.id === undefined ? undefined : all.find((o) => o.id === p.id), v = held ?? free[Math.min(p.nth ?? 0, free.length - 1)]; if (!v) return null;
    const w = v.yaw + (a * Math.PI) / 180, h = p.look ?? 1.0; const cx = v.x - Math.sin(w) * d, cz = v.z - Math.cos(w) * d; window.__game.freeCamera({ x: cx, y: Math.max(v.y + u, window.__city.height(cx, cz) + 1.3), z: cz, tx: v.x, ty: v.y + h, tz: v.z, fov: f }); return { id: v.id, key: v.key, x: v.x, z: v.z, speed: v.speed };
  }, [pick, distance, side, up, fov]);
  /** Follows somebody for a few frames: the picture is built from several frames and smears right after a cut. */
  const follow = async (pick, v, ...how) => { for (let i = 0; i < 12; i++) { if (i > 0) await step(1); await aim({ ...pick, id: v?.id }, ...how); } };
  const street = (d) => page.evaluate(([dd]) => { const s = window.__game.state().player.position; window.__game.freeCamera({ x: s.x + 1.5, y: s.y + 1.7, z: s.z + dd, tx: s.x - 1, ty: s.y + 1.2, tz: s.z - 30, fov: 60 }); }, [d]);

  if (want.includes('look')) {
    await start(13 * 60, 'clear'); await fill(40, 200, 80); await step(600);
    await street(6); await shot('day-street'); console.log('drawn', JSON.stringify(await page.evaluate(() => window.__actors.stats())));
    for (const [n, d, a, pick] of [['2m-a', 2, 25, { nth: 0, look: 1.1 }], ['2m-b', 2, -40, { nth: 4, look: 1.1 }], ['2m-c', 2.2, 150, { nth: 7, look: 1.0 }], ['2m-face', 1.1, 15, { nth: 2, look: 1.5 }], ['face-a', 0.8, 0, { nth: 1, look: 1.52, moving: false }], ['face-b', 0.8, 42, { nth: 3, look: 1.52, moving: false }], ['face-c', 0.8, -35, { nth: 5, look: 1.52, moving: false }], ['10m', 10, 20, { nth: 3 }], ['10m-b', 10, -160, { nth: 9 }]]) { const v = await aim(pick, d, a, n.includes('face') ? 1.57 : 1.5, d > 20 ? 35 : 50); await settle(n.startsWith('face') ? 60 : 20); await follow(pick, v, d, a, n.includes('face') ? 1.57 : 1.5, d > 20 ? 35 : 50); await page.evaluate(() => new Promise((r) => { requestAnimationFrame(r); })); await shot('day-' + n); check('a person to look at from ' + n, v !== null, v ?? ''); }
    // 40 m: a long lens down the street, where nothing stands in between.
    const far = await page.evaluate(() => { const s = window.__game.state().player.position; window.__game.freeCamera({ x: s.x, y: s.y + 2.2, z: s.z + 6, tx: s.x, ty: s.y + 0.6, tz: s.z - 34, fov: 14 }); return window.__actors.agents().filter((v) => v.kind === 2 && Math.abs(v.z - (s.z - 34)) < 8 && Math.abs(v.x - s.x) < 6).length; }); await settle(); await shot('day-40m'); check('people to look at from 40 m', far > 0, far);
    for (const [n, key, d, a] of [['car', ['sedan', 'taxi', 'hatchback'], 5, 35], ['car-rear', ['sedan', 'taxi', 'hatchback'], 5, 150], ['scooter', ['scooter'], 3.2, 60]]) { const v = await aim({ key, nth: 0, look: 0.7 }, d, a, 1.4); if (v) { await settle(); await follow({ key, look: 0.7 }, v, d, a, 1.4); await shot('day-' + n); } }
  }
  if (want.includes('night') || want.includes('rain')) {
    for (const [w, name] of [['clear', 'night'], ['rain', 'rain']]) { if (!want.includes(name)) continue; await start(20 * 60 + 15, w); await fill(60, 200, 90); await step(600); await street(6); await shot(name + '-street'); const v = await aim({ nth: 1, look: 1.1 }, 2.4, 25); if (v) { await settle(); await follow({ look: 1.1 }, v, 2.4, 25); await shot(name + '-2m'); } for (const c of [await aim({ key: ['sedan', 'taxi', 'hatchback', 'suv'], look: 0.7, moving: true }, 9, 12, 1.3)]) if (c) await follow({ key: ['sedan', 'taxi', 'hatchback', 'suv'], look: 0.7 }, c, 9, 12, 1.3), await shot(name + '-car-front'); for (const c of [await aim({ key: ['sedan', 'taxi', 'hatchback', 'suv'], look: 0.7, moving: true }, 7, 170, 1.4)]) if (c) await follow({ key: ['sedan', 'taxi', 'hatchback', 'suv'], look: 0.7 }, c, 7, 170, 1.4), await shot(name + '-car-rear'); }
  }
  if (want.includes('cost')) {
    await start(13 * 60, 'clear'); await fill(80, 200, Number(process.env.CROWD_RADIUS ?? 95)); await step(900); await street(4); await step(30);
    /** GPU time of the same moment with and without the actors, frame by frame in turns, so that the load of the machine hits both alike. */
    const cost = await page.evaluate(async () => {
      const g = window.__game, a = window.__actors, show = (on) => { a.show('crowd', on); a.show('traffic', on); }, times = { on: [], off: [] }, triangles = { on: 0, off: 0 }, calls = { on: 0, off: 0 }; show(true); for (let i = 0; i < 60; i++) await g.step(4);
      window.__gpuFrames = []; const rest = () => new Promise((r) => { setTimeout(r, 1); });
      const measure = async () => { while (window.__gpuFrames.length) window.__gpuFrames.length = 0; await g.step(1); for (let i = 0; i < 80 && window.__gpuFrames.length === 0; i++) await rest(); return window.__gpuFrames.at(-1) ?? null; };
      for (let i = 0; i < 400; i++) for (const on of i % 2 ? [true, false] : [false, true]) { show(on); const t = await measure(), k = on ? 'on' : 'off'; if (t !== null) times[k].push(t); triangles[k] = g.perf().triangles; calls[k] = g.perf().drawCalls; }
      show(true); a.reset(); for (let i = 0; i < 300; i++) await g.step(1); const all = a.agents();
      const at = (l, q) => { const s = l.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * q))] ?? NaN; }, sum = (l) => ({ frames: l.length, p10: at(l, 0.1), p50: at(l, 0.5), p95: at(l, 0.95) });
      const d = times.on.map((t, i) => t - times.off[i]).filter(Number.isFinite); return { on: sum(times.on), off: sum(times.off), /** of neighbouring frames with and without */ pairs: { p50: at(d, 0.5) }, triangles, calls, stats: a.stats(), picture: [document.getElementById('view').width, document.getElementById('view').height], around: { people: all.filter((v) => v.kind === 2).length, vehicles: all.filter((v) => v.kind === 3).length } };
    });
    writeFileSync(dir + '/cost.json', JSON.stringify({ load: loadavg(), ...cost }, null, 1)); const more = cost.on.p95 - cost.off.p95; console.log('load', loadavg().map((v) => v.toFixed(1)).join(' '), JSON.stringify(cost)); check('enough frames were measured', cost.on.frames > 300 && cost.off.frames > 300, cost.on.frames + ' and ' + cost.off.frames);
    check('80 vehicles and 200 people are around', cost.around.people >= 190 && (cost.around.vehicles >= 75 || Number(process.env.CROWD_RADIUS ?? 95) < 60), cost.around); check('actors add at most 3 ms of GPU time at p95', more <= 3, more.toFixed(2) + ' ms'); check('actor work on the CPU stays below 2.5 ms at p95', cost.stats.frames >= 200 && cost.stats.cpuP95 > 0 && cost.stats.cpuP95 <= 2.5, cost.stats.cpuP95.toFixed(2) + ' ms');
  }
  if (want.includes('split')) {
    // Where the time goes: the same moment with people only, vehicles only, both and neither, in turns.
    await start(13 * 60, 'clear'); await fill(80, 200, Number(process.env.CROWD_RADIUS ?? 95)); await step(900); await street(4); await step(30);
    const split = await page.evaluate(async () => {
      const g = window.__game, a = window.__actors, times = {}, triangles = {}, rest = () => new Promise((r) => { setTimeout(r, 1); }), kits = [...a.traffic.kits.values()], meshes = kits.flatMap((k) => k.meshes), hide = (list) => { for (const m of list) m.layers.mask = 0; };
      const shadows = kits.flatMap((k) => k.shadows.map((x) => x.shadow.mesh)), glass = meshes.filter((m) => m.mesh.name.endsWith('glass')).map((m) => m.mesh), level = (l) => meshes.filter((m) => m.level === l).map((m) => m.mesh);
      const kinds = { none: [false, false, []], people: [true, false, []], vehicles: [false, true, []], both: [true, true, []], noShadows: [false, true, shadows], noGlass: [false, true, glass], noNear: [false, true, level(0)], noMiddle: [false, true, level(1)], noFar: [false, true, level(2)] };
      a.show('crowd', true); a.show('traffic', true); for (let i = 0; i < 60; i++) await g.step(4); window.__gpuFrames = [];
      for (let i = 0; i < 260; i++) for (const [k, [c, t, off]] of Object.entries(kinds)) { a.show('crowd', c); a.show('traffic', t); for (const m of [...shadows, ...meshes.map((x) => x.mesh)]) m.layers.mask = 1; hide(off); window.__gpuFrames.length = 0; await g.step(1); for (let n = 0; n < 80 && window.__gpuFrames.length === 0; n++) await rest(); const v = window.__gpuFrames.at(-1); if (v !== undefined) (times[k] ??= []).push(v); triangles[k] = g.perf().triangles; }
      for (const m of [...shadows, ...meshes.map((x) => x.mesh)]) m.layers.mask = 1; a.show('crowd', true); a.show('traffic', true); const at = (l, q) => +l.slice().sort((x, y) => x - y)[Math.floor(l.length * q)].toFixed(2); return Object.fromEntries(Object.entries(times).map(([k, l]) => [k, { frames: l.length, p10: at(l, 0.1), p50: at(l, 0.5), p95: at(l, 0.95), triangles: triangles[k] }]));
    });
    writeFileSync(dir + '/split.json', JSON.stringify({ load: loadavg(), ...split }, null, 1)); console.log('split', loadavg()[0].toFixed(1), JSON.stringify(split));
  }
  if (want.includes('rides')) {
    await start(13 * 60, 'clear'); await fill(0, 0, 60); const lids = [], side = async (n, dx, dz, h = 1.3, ty = 0.9) => { for (let i = 0; i < 12; i++) { if (i > 0) await step(1); const p = (await call('state')).player.position; await call('freeCamera', { x: p.x + dx, y: p.y + h, z: p.z + dz, tx: p.x, ty: p.y + ty, tz: p.z, fov: 50 }); } lids.push([n, +(await page.evaluate(() => window.__actors.lids())).toFixed(2)]); await shot(n); };
    const eyes = await page.evaluate(async () => { let shut = 0, blinks = 0, was = false, longest = 0, run = 0; for (let i = 0; i < 1800; i++) { await window.__game.step(1); const c = window.__actors.lids() > 0.5; if (c) { shut++; run++; longest = Math.max(longest, run); } else run = 0; if (c && !was) blinks++; was = c; } return { shut: shut / 1800, blinks, longestFrames: longest }; });
    check('the player blinks now and then and keeps the eyes open otherwise', eyes.blinks >= 4 && eyes.blinks <= 15 && eyes.shut < 0.1 && eyes.longestFrames <= 20, eyes); await side('hero-idle', 1.6, -2.2); await side('hero-face', 0, -0.74, 1.62, 1.58); await side('hero-face-side', 0.52, -0.55, 1.62, 1.58); await side('hero-2m', 0.7, -2.0, 1.4, 0.95); await call('freeCamera', null); const go = async (n, sprint) => { await call('teleport', { x: HERE.x, z: HERE.z, yaw: 0 }); await call('moveTo', HERE.x, HERE.z - 60, { sprint, timeoutTicks: 70 }); const p = (await call('state')).player; console.log(n, Math.hypot(p.velocity.x, p.velocity.z).toFixed(1), 'm/s'); await side(n, 3, -1); }; await go('hero-walk', false); await go('hero-sprint', true); await step(60);
    for (const [k, n] of [['scooter', 'scooter'], ['sedan', 'car'], ['kickboard', 'board']]) { await call('teleport', { x: HERE.x, z: HERE.z, yaw: 0 }); await call('spawnVehicle', k); const inside = await call('enterNearestVehicle'); check('gets on the ' + k, inside !== null); if (inside === null) continue; await step(50); await side(n + '-seated', 2.4, -1.8); await page.evaluate(() => { void window.__game.press('throttle', 90); }); await step(70); await page.evaluate(() => { void window.__game.press('steerLeft', 40); void window.__game.press('throttle', 40); }); await step(30); await side(n + '-turn', 1.2, -3.4); await side(n + '-close', 0.9, -1.5, 1.45, 1.15); for (let i = 0; i < 8 && (await call('state')).vehicle !== null; i++) { await call('press', 'brake', 90); await call('press', 'interact', 2); await step(30); } check('gets off the ' + k, (await call('state')).vehicle === null); } console.log('lids in the pictures', JSON.stringify(lids));
  }
  await call('freeCamera', null);
}

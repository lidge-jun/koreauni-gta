/** Walks from the main gate over the central plaza to the road, and down into both sunken courts, with real key presses; then takes pictures. */
export default async function ({ game, check, shot, page }) {
  const site = await page.evaluate(async () => (await import('/src/places/campus/generated/central_plaza.ts')).site);
  const sin = Math.sin(site.yaw), cos = Math.cos(site.yaw);
  const at = (x, d, h = 0) => ({ x: site.origin[0] + x * cos - d * sin, y: site.origin[1] + h, z: site.origin[2] - x * sin - d * cos });
  const pos = async () => (await game('state')).player.position;
  const where = async () => { const p = await pos(), dx = p.x - site.origin[0], dz = p.z - site.origin[2]; return { x: +(dx * cos - dz * sin).toFixed(2), d: +(-(dx * sin + dz * cos)).toFixed(2), h: +(p.y - site.origin[1]).toFixed(2) }; };
  const cam = async (name, a, b, fov = 60) => { const p = at(...a), t = at(...b); await game('freeCamera', { x: p.x, y: p.y, z: p.z, tx: t.x, ty: t.y, tz: t.z, fov }); await game('step', 30); await page.waitForTimeout(1500); await shot(name); };
  const go = async (x, d, seconds = 12) => {
    const t = at(x, d);
    for (let i = 0; i < seconds * 6; i++) { const p = await pos(), r = Math.hypot(t.x - p.x, t.z - p.z); if (r < 0.6) return true; await game('look', Math.atan2(-(t.x - p.x), -(t.z - p.z)), -0.1); await game('press', 'moveForward', 10); }
    return false;
  };
  const settle = async () => { await game('step', 40); return where(); };
  const begin = async (clockMinutes) => {
    const save = { version: 1, seed: 1234, savedAt: new Date(0).toISOString(), clockMinutes, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 10000, credits: 20, warningPoints: 0 }, missions: { opening: { state: 'done', step: 0, best: null } }, collectibles: [], unlockedRespawns: [], progress: {} };
    await game('start', { seed: 1234, clockMinutes, weather: 'clear', save }); await game('step', 8);
  };
  await begin(660);
  const put = async (x, d) => { const p = at(x, d); await game('teleport', { x: p.x, z: p.z }); await game('step', 40); await page.waitForTimeout(800); };
  const near = (w, h) => Math.abs(w.h - h) < 0.2;
  let w;
  await put(0, -48); check('from the street through the gate', await go(0, -30, 20), w = await where()); check('stands on the forecourt', near(w, 0.83), w);
  check('over the lower lawn and the fountain', await go(0, 18, 40), w = await where()); check('stands between the lawns', near(w, 2.16), w);
  check('up the lawn to the steps', await go(0, 71.5, 40), w = await where()); check('up the steps to the road', await go(0, 81, 14), w = await where()); check('stands at the road', near(w, 6.05), w);
  for (const [name, q] of [['left', -1], ['right', 1]]) {
    await put(q * 30, 0); check('down the fan into the ' + name + ' court', await go(q * 49, 0, 16), w = await where()); check('stands in the ' + name + ' court', near(w, -0.7), w);
    check('down to the glass front on the ' + name, await go(q * 51, 15.75, 14), w = await settle()); check('stands before the glass on the ' + name, near(w, -3.3), w);
    const up = await go(q * 50, 3, 14), turn = await where(), out = up && await go(q * 31, 0, 24); check('climbs back out on the ' + name, out, { turn, end: w = await where() });
  }
  // through the first basement from one court to the other
  await put(-49, 0); check('through the open doors into the left lobby', await go(-51, 11, 14) && await go(-49.4, 14.6, 8) && await go(-49.4, 20.6, 8), w = await settle()); check('stands on the basement floor', near(w, -3.3), w);
  check('into the lit passage and back', await go(-66, 26, 10) && await go(-76, 26, 10) && await go(-66, 26, 10), w = await where());
  check('along the corridor to the lounge', await go(-48, 23.6, 14) && await go(-16.5, 23.6, 20) && await go(-16.5, 28.6, 8), w = await settle()); check('stands in the lounge', near(w, -3.3), w);
  check('on to the right lobby', await go(-16.5, 23.6, 8) && await go(48, 23.6, 34) && await go(57.5, 19.4, 10), w = await where());
  check('out into the right court and up to the plaza', await go(49.4, 20.6, 10) && await go(49.4, 14.8, 8) && await go(50, 3, 10) && await go(31, 0, 24), w = await where()); check('stands on the plaza again', near(w, 1.4), w);
  await put(0, -28); check('a wall of the court stops the walker', !(await go(-39, 12, 16)), await where());
  // the crowd of the square stands on what is drawn, and nobody walks through the air over a court
  const profile = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../../../assets-src/campus/dims/central_plaza.json', import.meta.url), 'utf8')).values['ground.profile'].v;
  const crowd = async () => (await page.evaluate(() => window.__actors.agents().map((v) => ({ kind: v.kind, x: v.x ?? v.position?.x, y: v.y ?? v.position?.y, z: v.z ?? v.position?.z })))).map((v) => { const dx = v.x - site.origin[0], dz = v.z - site.origin[2]; return { kind: v.kind, x: +(dx * cos - dz * sin).toFixed(2), d: +(-(dx * sin + dz * cos)).toFixed(2), h: +(v.y - site.origin[1]).toFixed(2) }; });
  const ground = (d) => { for (let k = 1; k < profile.length; k++) if (d <= profile[k][0]) { const [a, p] = profile[k - 1], [b, q] = profile[k]; return p + (q - p) * (d - a) / (b - a); } return NaN; };
  let seen = 0; const wrong = [], over = [];
  for (const d of [-20, 20, 50]) {
    await put(0, d);
    for (let k = 0; k < 6; k++) {
      await game('step', 60);
      for (const v of await crowd()) { if (Math.abs(v.x) > 72 || v.d < -10 || v.d > 70) continue; seen++; if (Math.abs(v.h - ground(v.d)) > 0.25) wrong.push(v); if (Math.abs(v.x) > 47 && Math.abs(v.x) < 68 && v.d > -4 && v.d < 16) over.push(v); }
    }
  }
  check('people of the crowd were seen on the square', seen > 20, { seen }); check('they stand on the ground', wrong.length === 0, { wrong: wrong.length, of: seen, first: wrong.slice(0, 5) }); check('nobody walks over a sunken court', over.length === 0, { over: over.length, first: over.slice(0, 5) });
  const y = (h) => h;
  await cam('10-aerial', [0.4, -68, y(31.2)], [-0.6, 0, 29.3], 31); await cam('11-axis', [0, -36, 2.6], [0, 20, 3.4], 62); await cam('12-fountain', [-9, -9, 3], [14, 20, 3.4], 62); await cam('13-court-left', [-60, -3, 1], [-55, 15, -0.2], 66);
  await cam('14-court-right', [38, -1.5, 0.95], [54, 9, 2.2], 75); await cam('15-benches', [19.5, 32, 5.2], [27, 44, 3.3], 60); await cam('16-road', [0, 82, 8], [0, 40, 3], 62); await cam('17-street', [-45, -22, 3.6], [-60, 10, 1.2], 70);
  const E = -1.65;
  await cam('30-lobby', [-46.4, 20.2, E], [-60, 29, -2], 72); await cam('31-passage', [-64.5, 26, E], [-75, 26, -1.95], 66); await cam('32-corridor', [-43, 23.4, E], [-20, 23.2, -2.1], 64); await cam('33-lounge', [-8, 28.5, E], [-22, 38, -2.3], 72);
  await cam('34-cafe', [-61.4, 18.3, E], [-68, 16.4, -2.3], 68); await cam('35-door', [-49.5, 10.5, -1.2], [-56.5, 18, -1.9], 72);
  await begin(1290); await put(0, -30); await cam('20-night', [0, -36, 2.6], [0, 20, 3.4], 62); await game('freeCamera', null);
}

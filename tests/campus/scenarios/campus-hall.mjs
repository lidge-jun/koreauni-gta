/** Walks into the main hall with real key presses, through the corridor and up the first stairs, then takes pictures. */
export default async function ({ game, check, shot, page }) {
  const site = await page.evaluate(async () => (await import('/src/places/campus/generated/main_hall.ts')).site);
  const sin = Math.sin(site.yaw), cos = Math.cos(site.yaw);
  // x along the front, d metres behind the front line, h above the ground line of the building
  const at = (x, d, h = 0) => ({ x: site.origin[0] + x * cos - d * sin, y: site.origin[1] + h, z: site.origin[2] - x * sin - d * cos });
  const pos = async () => (await game('state')).player.position;
  const own = (p) => { const dx = p.x - site.origin[0], dz = p.z - site.origin[2]; return { x: +(dx * cos - dz * sin).toFixed(2), d: +(-(dx * sin + dz * cos)).toFixed(2), h: +(p.y - site.origin[1]).toFixed(2) }; };
  const where = async () => own(await pos());
  const cam = async (name, a, b, fov = 60) => { const p = at(...a), t = at(...b); await game('freeCamera', { x: p.x, y: p.y, z: p.z, tx: t.x, ty: t.y, tz: t.z, fov }); await game('step', 30); await page.waitForTimeout(1500); await shot(name); };
  const go = async (x, d, seconds = 14) => {
    const t = at(x, d);
    for (let i = 0; i < seconds * 6; i++) { const p = await pos(), r = Math.hypot(t.x - p.x, t.z - p.z); if (r < 0.5) return true; await game('look', Math.atan2(-(t.x - p.x), -(t.z - p.z)), -0.1); await game('press', 'moveForward', 10); }
    return false;
  };
  const begin = async (clockMinutes) => {
    const save = { version: 1, seed: 1234, savedAt: new Date(0).toISOString(), clockMinutes, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 10000, credits: 20, warningPoints: 0 }, missions: { opening: { state: 'done', step: 0, best: null } }, collectibles: [], unlockedRespawns: [], progress: {} };
    await game('start', { seed: 1234, clockMinutes, weather: 'clear', save }); await game('step', 8);
  };
  await begin(660);
  const s0 = at(0, -14); await game('teleport', { x: s0.x, z: s0.z }); await game('step', 60); await page.waitForTimeout(4000); await game('step', 30);
  check('stands in front', true, await where()); await shot('01-start');
  check('reaches the steps', await go(0, -5), await where());
  check('walks up into the porch', await go(0, 5), await where());
  check('walks into the hall', await go(0, 9), await where()); await shot('02-hall');
  const inside = await where(); check('stands on the first floor', Math.abs(inside.h - 1.66) < 0.25, inside);
  check('knows the place', (await game('state')).placeId === 'main_hall', (await game('state')).placeId);
  await cam('10-front', [-14, -30, 1.7], [0, 0, 9], 70);
  await cam('11-corner', [-52, -28, 1.7], [-10, 4, 8], 62);
  await cam('12-door', [0.8, -8, 1.7], [0, 0, 3], 60);
  await cam('13-rear', [30, 50, 6], [0, 18, 8], 66);
  await cam('14-far', [-60, -120, 14], [0, 0, 10], 50);
  await cam('15-inside', [0, 5, 3.3], [0, 14, 3], 70);
  await cam('16-air', [-50, -60, 45], [0, 8, 6], 55);
  await begin(1290); await game('teleport', { x: s0.x, z: s0.z }); await game('step', 60); await page.waitForTimeout(4000);
  await cam('20-night', [-52, -28, 1.7], [-10, 4, 8], 62);
  await game('freeCamera', null);
}

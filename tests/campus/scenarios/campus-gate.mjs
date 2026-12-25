/** Walks through the main gate with real key presses, both ways through the middle and through both small arches, then takes pictures. */
export default async function ({ game, check, shot, page }) {
  const site = await page.evaluate(async () => (await import('/src/places/campus/generated/main_gate.ts')).site);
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
  const begin = async (clockMinutes) => {
    const save = { version: 1, seed: 1234, savedAt: new Date(0).toISOString(), clockMinutes, player: { position: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100, money: 10000, credits: 20, warningPoints: 0 }, missions: { opening: { state: 'done', step: 0, best: null } }, collectibles: [], unlockedRespawns: [], progress: {} };
    await game('start', { seed: 1234, clockMinutes, weather: 'clear', save }); await game('step', 8);
  };
  await begin(660);
  const put = async (x, d) => { const p = at(x, d); await game('teleport', { x: p.x, z: p.z }); await game('step', 40); await page.waitForTimeout(800); };
  const arch = 8.1;
  await put(0, -7); check('inwards through the middle', await go(0, 9), await where()); check('outwards through the middle', await go(0, -7), await where());
  await put(-arch, -6); check('inwards through the left arch', await go(-arch, 8), await where());
  await put(arch, 8); check('outwards through the right arch', await go(arch, -6), await where());
  await put(5.7, -5); check('a tower stops the walker', !(await go(5.7, 7, 4)), await where());
  await cam('10-front', [0, -24, 1.7], [0, 0, 3.6], 55); await cam('11-corner', [-15, -13, 1.7], [-3, 1, 3.4], 58); await cam('12-inside', [4, 20, 1.7], [0, 1, 3.4], 58); await cam('13-arch', [-6, -5, 1.7], [-8.1, 1, 3], 66); await cam('14-air', [-22, -30, 18], [0, 1, 3], 50);
  await begin(1290); await put(0, -7); await cam('20-night', [-12, -17, 1.7], [-1, 1, 3.6], 55); await game('freeCamera', null);
}

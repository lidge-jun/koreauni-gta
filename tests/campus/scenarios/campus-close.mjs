/** Looks at the main hall from two metres: rear and side walls in the shade, and the clipped trees. */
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
  await begin(750); { const p = at(0, 24); await game('teleport', { x: p.x, z: p.z }); await game('step', 40); await page.waitForTimeout(1500); }
  await cam('30-rear-2m', [4.6, 19.0, 2.7], [5.6, 16.6, 2.6], 60); await cam('31-rear-door', [-2.5, 24.5, 2.8], [0.6, 16.6, 3.0], 60); await cam('32-side-2m', [39.5, 11.5, 2.7], [34.8, 13.6, 2.6], 60);
  await cam('33-tree-2m', [-14.0, -4.6, 2.4], [-14.7, 0.4, 2.6], 60); await cam('34-pine', [-20.5, -9.5, 2.2], [-20.3, 0.2, 4.4], 60);
  await game('freeCamera', null);
}

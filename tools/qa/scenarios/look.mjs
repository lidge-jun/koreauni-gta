// Compares lighting variants at the same places without editing the game: the served renderer source is patched per variant.
const VIEWS = [['gate', 0, 12, 0.6], ['ogeori', -395, 728, 0.6], ['chamsari', -415, 408, 0], ['mainhall', -97, -86, 0.9]];
const VARIANTS = {
  now: {},
  a: { sky: 0.3, clouds: 0.28, bloom: 0.07, bloomFrom: 1.2, bloomMost: 6 },
  b: { sky: 0.2, sun: 6, exposure: 0.8, clouds: 0.28, bloom: 0.07, bloomFrom: 1.2, bloomMost: 6 },
  c: { sky: 0.14, sun: 6, exposure: 0.62, clouds: 0.2, bloom: 0.05, bloomFrom: 1.5, bloomMost: 6 },
};
export default async function look({ page, shot }) {
  const call = (method, ...args) => page.evaluate(([m, a]) => window.__game[m](...a), [method, args]);
  for (const [variant, look] of Object.entries(VARIANTS)) {
    await page.unroute('**/src/app/renderer.ts*');
    await page.route('**/src/app/renderer.ts*', async (route) => {
      const r = await route.fetch(), body = await r.text(), at = /const LOOK = (\{[^}]*\})/;
      if (!at.test(body)) throw new Error('the renderer has no LOOK table');
      await route.fulfill({ response: r, body: body.replace(at, (_all, table) => `const LOOK = Object.assign(${table}, ${JSON.stringify(look)})`) });
    });
    await page.reload();
    await page.waitForFunction(() => window.__game, null, { timeout: 180000 });
    await call('ready');
    await call('start', { clockMinutes: 11 * 60, weather: 'clear' });
    await call('setClock', 'manual');
    await call('step', 1200); // the opening flight owns the camera until it lands
    for (const [name, x, z, yaw] of VIEWS) {
      await call('teleport', { x, z, yaw });
      await call('look', yaw, -0.08);
      await shot(`${name}-${variant}`);
    }
    await call('teleport', { x: -415, z: 408, yaw: 0 });
    await call('spawnVehicle', 'sedan');
    const inside = await call('enterNearestVehicle');
    if (inside === null) throw new Error('could not enter the spawned car');
    await call('press', 'throttle', 90);
    const p = (await call('state')).player.position;
    for (const [side, dx, dz] of [['a', 5, 1.5], ['b', -5, 1.5]]) {
      await call('freeCamera', { x: p.x + dx, y: p.y + 1.3, z: p.z + dz, tx: p.x, ty: p.y + 0.5, tz: p.z, fov: 50 });
      await shot(`car-${side}-${variant}`);
    }
    await call('freeCamera', null);
    await shot(`drive-${variant}`);
  }
}

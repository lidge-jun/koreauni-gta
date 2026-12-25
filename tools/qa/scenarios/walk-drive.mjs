/** Main gate to Chamsari-gil on foot, then by car to Anam ogeori. */
export default async function ({ game, check, shot, page }) {
  const marks = await page.evaluate(async () => (await import('/src/world/landmarks.ts')).LANDMARKS);
  await game('start', { seed: 1234, clockMinutes: 1035, weather: 'clear' });
  await shot('01-main-gate');
  const spawn = (await game('state')).player.position;
  for (const [i, yaw] of [0, Math.PI / 2, Math.PI, -Math.PI / 2].entries()) {
    await game('teleport', { x: spawn.x, z: spawn.z, yaw });
    await game('press', 'moveForward', 180);
    const p = (await game('state')).player.position, d = Math.hypot(p.x - spawn.x, p.z - spawn.z);
    check(`leaves the start in direction ${i + 1}`, d >= 10, `${d.toFixed(1)} m`);
  }
  await game('teleport', { x: spawn.x, z: spawn.z, yaw: marks.mainGate.yaw });
  const walk = await game('moveTo', marks.chamsari.x, marks.chamsari.z, { sprint: true });
  check('walks from the main gate to Chamsari-gil', walk.ok, walk);
  await shot('02-chamsari');
  await game('spawnVehicle', 'sedan');
  const car = (await game('state')).player.position;
  const entered = await game('enterNearestVehicle');
  if (entered === null) {
    const near = await page.evaluate(() => { const s = window.__game.state(); return s.counts; });
    check('a spawned car can be reached and entered', false, { car, near });
    return;
  }
  check('enters the car', true);
  const drive = await game('driveTo', marks.ogeoriDrive.x, marks.ogeoriDrive.z, { maxSpeed: 11, radius: 8 });
  check('drives to Anam ogeori', drive.ok, drive);
  await shot('03-ogeori');
  const wall = await game('moveTo', 0, 0, { timeoutTicks: 60 }).catch((e) => ({ ok: false, reason: String(e) }));
  check('an impossible move reports failure', !wall.ok, wall.reason);
}

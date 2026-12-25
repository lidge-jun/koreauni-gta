import { tools } from './medice-tools.mjs';

/** Walks from the ambulance bay into the emergency lobby and out again, then photographs the hospital by day and night. */
export default async function ({ game, check, shot, page }) {
  const { pos, cam, go, begin, night } = tools({ game, shot, page }, 'medice-hospital');
  // Frame of the emergency entrance: x along the street front, z towards the road.
  const e = (x, z) => [(22.2 + x * Math.cos(0.818) + z * Math.sin(0.818)), (48.2 - x * Math.sin(0.818) + z * Math.cos(0.818))], q = (x, y, z) => { const [a, b] = e(x, z); return [a, y, b]; };
  await begin(990);
  await game('teleport', { place: 'medice-hospital', anchor: 'respawn' }); const at = await pos(); await shot('01-respawn');
  check('respawn point is on a floor of the place', (await game('state')).placeId === 'medice-hospital', { at, state: (await game('state')).placeId });
  check('walks out to the ambulance bay', await go(...e(-7.8, 6), 12)); check('comes back to the door', await go(...e(0, 1), 12));
  check('walks through the emergency doors', await go(...e(0, -4), 10)); await shot('02-lobby'); const s = await game('state'); check('stands on the lobby floor', s.surface === 'indoor' && s.placeId === 'medice-hospital', { surface: s.surface, place: s.placeId });
  check('reaches the desk', await go(...e(0, -8.0), 8)); await shot('03-desk'); check('walks out again', await go(...e(0, 3), 14)); await shot('04-outside');
  const views = async (n) => {
    await cam(n + '-emergency', q(9, 1.7, 21), q(-2, 3.6, 0), 66); await cam(n + '-corner', [78, 1.7, 62], [20, 16, 0], 74); await cam(n + '-north', [92, 2, -50], [20, 24, -40], 72); await cam(n + '-street', [-20, 1.7, 136], [-28, 12, 96], 78); await cam(n + '-above', [150, 95, 150], [0, 10, 10], 55);
    await cam(n + '-door-2m', q(-4.6, 1.65, 3.2), q(-1.5, 1.7, -1), 62); await cam(n + '-lobby', q(7.5, 1.7, -1.8), q(-4, 1.2, -11), 72); await cam(n + '-desk', q(-2.6, 1.6, -6.2), q(1.2, 1.2, -13), 64);
  };
  await views('10-day'); await night(); await views('20-night');
}

/** Walks into the rink with real key presses, checks the ice and compares braking on asphalt and ice. */
import { tools } from './medice-tools.mjs';

export default async function ({ game, check, shot, page }) {
  const { at, pos, cam, go, begin, night } = tools({ game, shot, page }, 'medice-rink');
  await begin(930);
  await game('teleport', { place: 'medice-rink', anchor: 'stairs' }); const start = await pos(); await shot('01-stairs');
  check('climbs the stairs', await go(-32.1, 13.2, 14), await pos()); check('stands one storey up', (await pos()).y - start.y > 4.2, (await pos()).y - start.y);
  check('walks through the entrance doors', await go(-32.1, 9, 8)); await shot('02-lobby'); check('is inside the place', (await game('state')).placeId === 'medice-rink', (await game('state')).placeId);
  check('crosses the lobby', await go(-30.2, 8.7, 8) && await go(-27.7, 8.7, 8)); check('reaches the gate', await go(-27.7, 2.5, 8)); check('steps on the ice', await go(-22, 2.5, 8));
  await game('step', 30); const s = await game('state'); check('surface is ice', s.surface === 'ice', s.surface); await shot('03-on-ice');
  // Same start speed, keys released, distance until standing still.
  const brake = async () => { await game('press', 'moveForward', 150); const a = await pos(), v = (await game('state')).player.velocity; await game('step', 300); const b = await pos(); return { speed: Math.hypot(v.x, v.z), metres: Math.hypot(b.x - a.x, b.z - a.z) }; };
  const c = await at(-20, 0, 2.5), e = await at(20, 0, 2.5); await game('look', Math.atan2(-(e.x - c.x), -(e.z - c.z)), -0.1); const ice = await brake();
  const back = await go(-20, 2.5, 20); const out = back && await go(-25.6, 2.5, 8) && await go(-27.7, 2.5, 8) && await go(-27.7, 8.7, 8) && await go(-30.2, 8.7, 8) && await go(-32.1, 9, 8) && await go(-32.1, 13.4, 8) && await go(-32.1, 23.4, 14); check('walks back out to the street', out, await pos()); await shot('04-outside');
  await game('teleport', { place: 'medice-rink', anchor: 'stairs' }); const road = await at(-20, 0, 29), road2 = await at(20, 0, 29); await game('teleport', { x: road.x, z: road.z }); await game('look', Math.atan2(-(road2.x - road.x), -(road2.z - road.z)), -0.1); const surface = (await game('state')).surface, dry = await brake();
  check('stopping on ice takes at least twice as far', ice.metres >= dry.metres * 2, { ice, dry, surface });
  await cam('10-front', [8, 1.7, 36], [-14, 6, 20], 74); await cam('11-stands', [4, 9.2, 20.8], [4, 6.6, -10], 78); await cam('12-ice-level', [-24, 6.3, 9], [20, 6.4, -8], 62); await cam('13-boards-2m', [-4, 5.9, 11.6], [-1.5, 5.3, 13.4], 60); await cam('14-lobby', [-30, 6.2, 11.6], [-33, 5.6, -10], 72); await cam('15-end', [58, 4, -34], [30, 5, -6], 66);
  await night(); await cam('20-front-night', [8, 1.7, 36], [-14, 6, 20], 74); await cam('21-stands-night', [4, 9.2, 20.8], [4, 6.6, -10], 78);
}

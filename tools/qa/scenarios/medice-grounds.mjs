import { tools } from './medice-tools.mjs';

/** Sports ground, gymnasium and medical school: walks on the pitch and the terraces, then photographs all of them by day and night. */
export default async function ({ game, check, shot, page }) {
  const io = { game, shot, page }, field = tools(io, 'medice-field'), gym = tools(io, 'medice-gym'), school = tools(io, 'medice-school'), munsuk = tools(io, 'medice-munsuk'), funeral = tools(io, 'medice-funeral');
  await field.begin(990);
  await game('teleport', { place: 'medice-field', anchor: 'centre' }); check('the pitch is grass', (await game('state')).surface === 'grass', (await game('state')).surface); await shot('01-pitch');
  check('walks to the track', await field.go(0, -34, 14)); check('the track is cinder', (await game('state')).surface === 'dirt', (await game('state')).surface); const low = (await field.pos()).y;
  check('climbs the terraces', await field.go(-2.6, -37.4, 8) && await field.go(-2.6, -50, 14)); check('is several metres up', (await field.pos()).y - low > 3, (await field.pos()).y - low); await shot('02-terrace');
  const views = async (n) => {
    await field.cam(n + '-field', [-30, 1.7, 26], [20, 6, -40], 72); await field.cam(n + '-field-high', [-70, 34, 60], [0, 0, -10], 60); await field.cam(n + '-terrace', [-8, 11.5, -60], [30, 0, 0], 74);
    await gym.cam(n + '-gym', [72, 1.7, 26], [20, 8, 0], 70); await gym.cam(n + '-gym-above', [95, 55, 75], [0, 6, 0], 55); await school.cam(n + '-school', [92, 14, -52], [10, 12, 0], 60); await school.cam(n + '-school-2m', [30, 1.7, -46], [0, 9, -20], 70); await munsuk.cam(n + '-munsuk', [38, 4, -95], [0, 10, -60], 66); await funeral.cam(n + '-funeral', [48, 6, -190], [0, 6, -190], 60);
  };
  await views('10-day'); await field.night(); await views('20-night');
}

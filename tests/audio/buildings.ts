/** The eight buildings of the campus with rooms, as the game registers them: anchors, floors and the shipped collision, without their pictures. */
import { readFileSync } from 'node:fs';
import type { Services } from '../../src/contracts/loop.ts';
import type { PlaceDefinition } from '../../src/contracts/place.ts';
import { createLandmark as hanaSci } from '../../src/places/hana_sci/place.ts';
import { SITES } from '../../src/places/hana_sci/sites.ts';
import { createHall } from '../../src/places/media_jeonggyeong/landmark.ts';
import { HALLS } from '../../src/places/media_jeonggyeong/module.ts';
import { site as library } from '../../src/places/posco_lib/generated/central_library.ts';
import { site as posco } from '../../src/places/posco_lib/generated/lg_posco.ts';
import { createLandmark as poscoLib } from '../../src/places/posco_lib/landmark.ts';
import { site as samsung } from '../../src/places/sk_samsung/generated/samsung_centennial.ts';
import { site as future } from '../../src/places/sk_samsung/generated/sk_future.ts';
import { createLandmark as skSamsung } from '../../src/places/sk_samsung/landmark.ts';

const collision = (name: string): Promise<ArrayBuffer> => {
  const [lane, id, what] = name.split('.'); if (what !== 'collision') throw new Error('this test shows no pictures: ' + name);
  const b = readFileSync(new URL('../../public/assets/landmarks/' + lane + '/' + id.replace('-', '_') + '/collision.bin', import.meta.url)); return Promise.resolve(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
};
/** Registers the places and starts to build their walls. The promise ends when all of them stand. */
export function buildings(s: Services): { places: PlaceDefinition[]; ready: Promise<unknown> } {
  const view = Object.assign(Object.create(s) as Services, { assets: { load: collision, release: () => {} } }), none = {} as never;
  const list: { place: PlaceDefinition; addCollision(): Promise<void> }[] = [...[posco, library].map((q) => poscoLib(view, none, q)), ...[future, samsung].map((q) => skSamsung(view, none, q)), ...HALLS.map((q) => createHall(view, none, q)), ...SITES.map((q) => hanaSci(view, none, q))];
  const places = list.map(({ place }): PlaceDefinition => ({ ...place, load: () => Promise.resolve(), unload: () => {} })); for (const p of places) s.places.register(p);
  return { places, ready: Promise.all(list.map((l) => l.addCollision())) };
}


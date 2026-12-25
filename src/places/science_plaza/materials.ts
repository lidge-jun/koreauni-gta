import type { AssetPort } from '../../contracts/assets.ts';
import type { MaterialPort } from '../../contracts/materials.ts';
import { createHanaSciMaterials } from '../hana_sci/materials.ts';

const OURS = 'hana_sci.science_plaza.', SIGNS = 'hana_sci.signs_c';
/** Which file a request of the shared surfaces means here: light maps and lettering are ours, stone, timber and leaves are those of Hana Square. */
export const assetFor = (id: string): string => (id.startsWith(OURS) ? id.slice('hana_sci.'.length) : id === SIGNS ? 'science_plaza.signs_c' : id);

/** The surfaces of Hana Square next door with the lettering and the light maps of the plaza. The pictures are loaded once for both. */
export function createPlazaMaterials(assets: AssetPort, port: MaterialPort): ReturnType<typeof createHanaSciMaterials> {
  const view: AssetPort = {
    entry: (id) => assets.entry(assetFor(id)), has: (id) => assets.has(assetFor(id)), all: () => assets.all(),
    load: <T>(id: string, lod?: number) => assets.load<T>(assetFor(id), lod), release: (id) => { assets.release(assetFor(id)); },
  };
  return createHanaSciMaterials(view, port);
}
export type PlazaMaterials = Awaited<ReturnType<typeof createPlazaMaterials>>;

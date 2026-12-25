import { cityData } from '../../city/core/data.ts';
import { joinSurveys } from '../../city/shops/record.ts';
import type { ShopFile } from '../../city/shops/record.ts';
import type { ModuleFactory } from '../../contracts/loop.ts';
import { STANDS } from '../chamsari_life/sites.ts';
import { STANDS as STATUES } from '../tripo_heroes/sites.ts';
import { createWorldImpacts } from './index.ts';
import type { Layout } from './kinds.ts';
import type { LayoutReply } from './worker.ts';

/** The same survey files the city reads: they move trees and lamps of the shopping street. */
const SURVEYS = import.meta.glob<ShopFile>('../../../assets-src/city/shops/*.json', { eager: true, import: 'default' });

/** Impacts with trees and street furniture. Register this module after 'city' and 'actors' in src/app/modules.ts. */
export const createModule: ModuleFactory = (s) => createWorldImpacts(s, () => new Promise<Layout>((done, no) => {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), end = (f: () => void): void => { w.terminate(); f(); };
  w.onerror = (e) => { end(() => { no(new Error('world impacts worker: ' + e.message)); }); };
  w.onmessage = ({ data }: MessageEvent<LayoutReply>) => { end(() => { if ('error' in data) no(new Error(data.error)); else done(data.layout); }); };
  w.postMessage({ city: cityData(s.world, joinSurveys(Object.values(SURVEYS))), keepOff: [...STANDS, ...STATUES].map((q) => [q.x, q.z] as const) });
}));

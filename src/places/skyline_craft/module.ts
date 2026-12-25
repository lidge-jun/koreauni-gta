/** Registered behind beophuDistrict in src/app/modules.ts by patches/w9_skyline_craft_wiring.patch. */
import { cityData } from '../../city/core/data.ts';
import { joinSurveys } from '../../city/shops/record.ts';
import type { ShopFile } from '../../city/shops/record.ts';
import type { ModuleFactory } from '../../contracts/loop.ts';
import { campusKeepOut, createSkylineCraft } from './index.ts';
import type { SkylineLayout } from './index.ts';
import type { LayoutReply, LayoutRequest } from './worker.ts';

/** The same survey files the city reads: they correct heights and outlines of the shopping streets. */
const SURVEYS = import.meta.glob<ShopFile>('../../../assets-src/city/shops/*.json', { eager: true, import: 'default' });

export const createModule: ModuleFactory = (s) => createSkylineCraft(s, () => new Promise<SkylineLayout>((done, no) => {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), end = (f: () => void): void => { w.terminate(); f(); };
  w.onerror = (e) => { end(() => { no(new Error('skyline_craft worker: ' + e.message)); }); };
  w.onmessage = ({ data }: MessageEvent<LayoutReply>) => { end(() => { if ('error' in data) no(new Error('skyline_craft worker: ' + data.error)); else done(data.layout); }); };
  w.postMessage({ city: cityData(s.world, joinSurveys(Object.values(SURVEYS))), keep: campusKeepOut(s.world) } satisfies LayoutRequest);
}));

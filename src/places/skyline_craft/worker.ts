/// <reference lib="webworker" />
/** Plans the roofs beside the game, because looking at every large house takes about a second. */
import { withSurveyed } from '../../city/chunk.ts';
import { CityIndex } from '../../city/core/data.ts';
import type { CityData } from '../../city/core/data.ts';
import type { KeepOut } from './keepout.ts';
import { planSkyline } from './layout.ts';
import type { SkylineLayout } from './layout.ts';

export interface LayoutRequest { readonly city: CityData; readonly keep: KeepOut }
export type LayoutReply = { layout: SkylineLayout } | { error: string };
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = ({ data }: MessageEvent<LayoutRequest>) => {
  try { scope.postMessage({ layout: planSkyline(new CityIndex(withSurveyed(data.city)), data.keep) } satisfies LayoutReply); }
  catch (e) { scope.postMessage({ error: e instanceof Error ? e.message + '\n' + e.stack : String(e) } satisfies LayoutReply); }
};

/// <reference lib="webworker" />
/** Works out the layout beside the game, because looking at every wall and kerb takes some seconds. */
import { withSurveyed } from '../../city/chunk.ts';
import { CityIndex } from '../../city/core/data.ts';
import type { CityData } from '../../city/core/data.ts';
import { planLayout } from './layout.ts';
import type { KeepOff } from './layout.ts';
import type { Layout } from './kinds.ts';

export type LayoutReply = { layout: Layout } | { error: string };
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = ({ data }: MessageEvent<{ city: CityData; keepOff: KeepOff }>) => {
  try { scope.postMessage({ layout: planLayout(new CityIndex(withSurveyed(data.city)), data.keepOff) } satisfies LayoutReply); }
  catch (e) { scope.postMessage({ error: e instanceof Error ? e.message + '\n' + e.stack : String(e) } satisfies LayoutReply); }
};

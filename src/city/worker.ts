/// <reference lib="webworker" />
import { CityIndex } from './core/data.ts';
import type { CityData } from './core/data.ts';
import { buildChunk, buildFar, withSurveyed } from './chunk.ts';
import type { ChunkResult, FarResult, Layer } from './chunk.ts';
import { OutlineFont } from './signs/font.ts';
import type { FontName } from './signs/font.ts';
import { cssFont, paintSheet } from './signs/draw.ts';
import { stripRows } from './signs/sheet.ts';

export type Request = { type: 'init'; data: CityData; fonts: [FontName, ArrayBuffer][]; photos: [string, ArrayBuffer][] } | { type: 'chunk'; id: number; cx: number; cz: number; lod: 0 | 1; layer: Layer; /** cut the sheet of signs into strips */ strips?: true } | { type: 'far'; id: number };
/** Rows of a sheet as plain numbers. Handing a picture over instead made the page wait for the graphics process, up to 94 ms for one strip. */
export interface Strip { width: number; height: number; /** four bytes for every pixel */ data: Uint8Array<ArrayBuffer> }
export type Reply = { id: number; chunk: ChunkResult; /** the sheet, unless strips were asked for */ picture: ImageBitmap | null; /** the sheet from top to bottom */ strips: Strip[]; paintMs: number } | { id: number; far: FarResult } | { id: number; error: string } | { ready: true };

const scope = self as unknown as DedicatedWorkerGlobalScope & { fonts: FontFaceSet };
let index: CityIndex | null = null; const fonts = new Map<FontName, OutlineFont>(), photos = new Map<string, ImageBitmap>();
const buffers = (r: ChunkResult | FarResult): Transferable[] => { const out: ArrayBufferLike[] = [], parts = 'geo' in r ? r.geo.parts : r.parts; if ('geo' in r && r.geo.shadow) out.push(r.geo.shadow.position.buffer, r.geo.shadow.index.buffer); for (const p of parts) for (const a of [p.position, p.normal, p.uv, p.uv1, p.tint, p.wear, p.light, p.facade, p.index]) if (a) out.push(a.buffer); if ('walkway' in r) for (const s of [r.walkway, ...r.extra]) if (s) out.push(s.vertices.buffer, s.indices.buffer); if ('cover' in r) for (const c of r.cover) out.push(c.places.buffer); return out as ArrayBuffer[]; };
scope.onmessage = async ({ data: q }: MessageEvent<Request>) => {
  try {
    if (q.type === 'init') {
      for (const [name, file] of q.fonts) { const face = new FontFace(cssFont(name), file.slice(0)); await face.load(); scope.fonts.add(face); fonts.set(name, new OutlineFont(file)); }
      for (const [name, file] of q.photos) photos.set(name, await createImageBitmap(new Blob([file])));
      index = new CityIndex(withSurveyed(q.data)); scope.postMessage({ ready: true } satisfies Reply); return;
    }
    if (!index) throw new Error('city worker was asked for geometry before it received the map');
    if (q.type === 'far') { const far = buildFar(index); scope.postMessage({ id: q.id, far } satisfies Reply, buffers(far)); return; }
    const chunk = buildChunk(index, q.cx, q.cz, q.lod, fonts, q.layer), t0 = performance.now(), canvas = new OffscreenCanvas(chunk.sheet.size, chunk.sheet.height), g = canvas.getContext('2d'); if (!g) throw new Error('no 2D canvas in the city worker');
    paintSheet(g, chunk.sheet.items, chunk.sheet.size, photos); let y = 0; const strips: Strip[] = !q.strips ? [] : stripRows(canvas.width, canvas.height).map((rows) => { const from = y; y += rows; return { width: canvas.width, height: rows, data: new Uint8Array(g.getImageData(0, from, canvas.width, rows).data.buffer) }; }), picture = q.strips ? null : canvas.transferToImageBitmap();
    scope.postMessage({ id: q.id, chunk, picture, strips, paintMs: performance.now() - t0 } satisfies Reply, [...buffers(chunk), ...strips.map((p) => p.data.buffer), ...(picture ? [picture] : [])]);
  } catch (e) { scope.postMessage({ id: 'id' in q ? q.id : -1, error: e instanceof Error ? `${e.message}\n${e.stack}` : String(e) } satisfies Reply); }
};

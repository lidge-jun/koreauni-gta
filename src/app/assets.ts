import { NoColorSpace, SRGBColorSpace, Texture, TextureSource } from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { AssetEntry, AssetPort } from '../contracts/assets.ts';

/**
 * A picture that is unpacked beside the game. An <img> would be unpacked only on its way to the graphics card, with the game standing still.
 * Once it is there the unpacked copy goes, four bytes for every pixel, and an <img> takes its place in case the texture is ever sent again.
 * It is made only then, so nobody waits for it, and it unpacks nothing unless it is needed.
 */
async function picture(file: Blob): Promise<Texture> {
  const open = await createImageBitmap(file, { premultiplyAlpha: 'none' }), t: Texture = new Texture<ImageBitmap | HTMLImageElement>(open);
  t.onUpdate = (sent: Texture) => {
    sent.onUpdate = null; const again = new Image(), url = URL.createObjectURL(file), done = (): void => { URL.revokeObjectURL(url); };
    again.onload = () => { done(); if (sent.image === open) { sent.image = again; open.close(); } }; again.onerror = done; again.src = url;
  };
  t.needsUpdate = true; return t;
}
/** Bytes that were loaded for something the player is driving towards and that nobody has asked for yet. */
const AHEAD_BYTES = 48e6;
/** The finished build stores models and other binary files gzipped, see vite.config.ts. The browser unpacks them beside the game. */
async function unzipped(file: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(file, 0, Math.min(2, file.byteLength)); if (head[0] !== 0x1f || head[1] !== 0x8b) return file;
  return new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
/** Workers that unpack the corners of models. */
const UNPACKERS = 2;
/** Every manifest under public/assets/<lane>/manifest.json is merged at build time by vite.config.ts. */
export function createAssets(entries: readonly AssetEntry[], base: string) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const cache = new Map<string, Promise<unknown>>();
  const ktx2 = new KTX2Loader().setTranscoderPath(`${base}libs/basis/`);
  // Models are unpacked beside the game: the near model of a landmark alone keeps a processor busy for a tenth of a second.
  MeshoptDecoder.useWorkers(UNPACKERS);
  // The loader keeps the first answer for its own program, also when that was an error: one lost connection would cost every packed picture of the game.
  const begin = ktx2.init.bind(ktx2);
  ktx2.init = () => { const p = begin(); p.catch(() => { if (ktx2.transcoderPending === p) ktx2.transcoderPending = null; }); return p; };
  const gltf = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  let pending = 0, waiting = 0;
  const early = new Map<string, Promise<ArrayBuffer>>(), sizes = new Map<string, number>();
  const fetchOk = async (url: string): Promise<Response> => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url} returned ${r.status}`);
    return r;
  };
  const bytes = async (url: string): Promise<ArrayBuffer> => {
    const had = early.get(url); if (had) { early.delete(url); waiting -= sizes.get(url) ?? 0; sizes.delete(url); try { return await had; } catch { /* asked for again below, and reported if it fails again */ } }
    return unzipped(await (await fetchOk(url)).arrayBuffer());
  };
  const address = (e: AssetEntry, lod: number): string => base + (lod > 0 ? e.lods?.[lod - 1]?.url ?? e.url : e.url);
  /**
   * A place that is left lets go of its pictures, and gets them again when the player returns. They come back into the same objects, so the
   * materials that read them can stay, and with them their shaders.
   */
  const bodies = new Map<string, { t: Texture; disposed: boolean; released: boolean }>();
  /** wanted: nobody has let go of it while it was on its way. Otherwise it is only for those who still wait for it, and a newer one may be in its place. */
  const body = (key: string, fresh: Texture, wanted: boolean): Texture => {
    const b = bodies.get(key); if (wanted && b?.disposed && b.released) { const { t } = b; t.source = fresh.source; t.mipmaps = fresh.mipmaps; t.onUpdate = fresh.onUpdate; t.needsUpdate = true; b.disposed = b.released = false; return t; }
    const mine = { t: fresh, disposed: false, released: !wanted }; if (wanted) bodies.set(key, mine); fresh.addEventListener('dispose', () => { mine.disposed = true; empty(mine); }); return fresh;
  };
  /** Nobody shows it any more, so the picture itself goes. */
  const empty = (b: { t: Texture; disposed: boolean; released: boolean }): void => { if (b.disposed && b.released) { b.t.source = new TextureSource(null); b.t.mipmaps = []; b.t.onUpdate = null; } };
  const read = async (e: AssetEntry, url: string): Promise<unknown> => {
    switch (e.type) {
      case 'glb': return gltf.parseAsync(await bytes(url), url.slice(0, url.lastIndexOf('/') + 1));
      case 'ktx2': return ktx2.loadAsync(url);
      case 'hdr': return new HDRLoader().loadAsync(url);
      case 'texture': { const t = await picture(await (await fetchOk(url)).blob()); t.colorSpace = /_(n|normal|rough|orm|ao|height|mask)\./i.test(url) ? NoColorSpace : SRGBColorSpace; return t; }
      case 'json': return (await fetchOk(url)).json();
      default: return bytes(url);
    }
  };
  const port: AssetPort = {
    entry(id) { const e = byId.get(id); if (!e) throw new Error(`asset ${id} is not in any manifest`); return e; },
    has: (id) => byId.has(id),
    all: () => entries,
    load<T>(id: string, lod = 0): Promise<T> {
      const e = port.entry(id), key = `${id}#${lod}`;
      const had = cache.get(key);
      if (had) return had as Promise<T>;
      pending++;
      const p: Promise<unknown> = read(e, address(e, lod)).then((r) => ((r as Texture | null)?.isTexture ? body(key, r as Texture, cache.get(key) === p) : r)).finally(() => { pending--; });
      cache.set(key, p);
      // An old request that fails late must not take the newer one with it.
      p.catch(() => { if (cache.get(key) === p) cache.delete(key); });
      return p as Promise<T>;
    },
    /** Whoever a file belongs to lets go of it here, once, however often it was loaded: several modules load ahead or anew without counting. */
    release(id) { for (const k of cache.keys()) if (k.startsWith(`${id}#`)) { cache.delete(k); const b = bodies.get(k); if (b) { b.released = true; empty(b); } } },
  };
  /** Loads and unpacks the file of a model without building anything of it, so that it is there when the model is asked for. */
  const ahead = (id: string): void => {
    const e = byId.get(id); if (!e || e.type !== 'glb' || cache.has(`${id}#0`)) return; const url = address(e, 0); if (early.has(url) || waiting + e.bytes > AHEAD_BYTES) return;
    waiting += e.bytes; sizes.set(url, e.bytes); const p = fetch(url, { priority: 'low' }).then(async (r) => { if (!r.ok) throw new Error(`${url} returned ${r.status}`); return unzipped(await r.arrayBuffer()); }); early.set(url, p); p.catch(() => { if (early.get(url) === p) { early.delete(url); waiting -= sizes.get(url) ?? 0; sizes.delete(url); } });
  };
  /** Lets go of files that were loaded for a place the player has driven past. */
  const forget = (id: string): void => { const e = byId.get(id); if (!e) return; const url = address(e, 0); if (early.delete(url)) { waiting -= sizes.get(url) ?? 0; sizes.delete(url); } };
  return { port, ahead, forget, get pending() { return pending; }, detect: (r: WebGPURenderer) => { ktx2.detectSupport(r); } };
}

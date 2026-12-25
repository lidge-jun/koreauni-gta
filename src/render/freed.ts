import type { PassNode, Texture, WebGPURenderer } from 'three/webgpu';

export interface Textures { _textures: { _destroyTexture(t: Texture): void } }
/**
 * three.js frees a picture that something is drawn into together with its render target, and a copy of such a picture belongs to none:
 * dispose() on the copy does nothing. Several effects keep such copies of the frame before, so they are freed here.
 */
export const free = (renderer: WebGPURenderer | Textures, t: Texture): void => { (renderer as unknown as Textures)._textures._destroyTexture(t); };
/** Everything a pass draws into, with what it keeps of the frame before. The two change places in every frame. */
export const picturesOf = (renderer: WebGPURenderer | Textures, pass: PassNode): { dispose(): void } => ({
  dispose() { const p = pass as unknown as { _textures: Record<string, Texture>; _previousTextures: Record<string, Texture> }; for (const t of [...Object.values(p._textures), ...Object.values(p._previousTextures)]) free(renderer, t); },
});
/** Makes dispose() work for the copy of the surface directions that a temporal pass takes anew at each restart. */
export function freesNormals<N extends object>(renderer: WebGPURenderer | Textures, node: N): N {
  const n = node as unknown as { _previousNormalTexture: Texture; updateBefore(frame: unknown): unknown }, own = n.updateBefore.bind(n), known = new WeakSet<Texture>();
  const watch = (): void => { const t = n._previousNormalTexture; if (known.has(t)) return; known.add(t); t.addEventListener('dispose', () => { free(renderer, t); }); };
  watch(); n.updateBefore = (frame) => { const out = own(frame); watch(); return out; }; return node;
}

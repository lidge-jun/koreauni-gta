/** Brings the picture with all signs of a chunk to the GPU a strip at a time. A whole one can have 16 million pixels and holds a frame up for 50 ms. */
import { ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, Texture, Vector2 } from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';
import type { Strip } from '../worker.ts';

const picture = <T extends Texture>(t: T): T => { t.colorSpace = SRGBColorSpace; t.flipY = false; t.magFilter = LinearFilter; return t; };

export class SheetUpload {
  readonly texture: Texture; private readonly strips: (Strip | null)[]; private next = 0; private readonly at = new Vector2();
  constructor(strips: Strip[], width: number, height: number) {
    this.strips = strips; const t = this.texture = picture(new Texture({ width, height } as unknown as ImageBitmap)); t.wrapS = t.wrapT = ClampToEdgeWrapping; t.minFilter = LinearMipmapLinearFilter; t.anisotropy = 8;
    // three.js then makes room for the picture and its smaller copies and leaves both empty.
    t.generateMipmaps = true; t.mipmapsAutoUpdate = false; t.needsUpdate = true; t.source.dataReady = false;
  }
  get done(): boolean { return this.next === this.strips.length; }
  /** Sends the next strip. The smaller copies are made after the last one. */
  step(renderer: WebGPURenderer): void {
    const image = this.strips[this.next]; if (!image) return; const strip = picture(new DataTexture(image.data, image.width, image.height)); strip.generateMipmaps = false; strip.minFilter = LinearFilter; strip.needsUpdate = true;
    this.strips[this.next++] = null; this.texture.mipmapsAutoUpdate = this.done; renderer.copyTextureToTexture(strip, this.texture, null, this.at); this.at.y += image.height; strip.dispose();
  }
  dispose(): void { this.strips.fill(null); this.next = this.strips.length; this.texture.dispose(); }
}

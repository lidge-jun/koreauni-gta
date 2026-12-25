import type { AssetPort } from '../contracts/assets.ts';
import { BEDS, renderBed } from './beds.ts';
import { play, SONGS } from './busking.ts';
import { PIECES, playPiece } from './piano.ts';

interface Table { files: Record<string, { loop: [number, number] | null }>; shots: Record<string, [number, number][]> }
/** Decoded sound takes about 0.4 MB a second in stereo, so long pieces are dropped when nobody has used them for a while. */
const BUDGET = 150e6;
const size = (b: AudioBuffer): number => b.length * b.numberOfChannels * 4;

export class Library {
  readonly #assets: AssetPort; readonly #ctx: BaseAudioContext; readonly #ready = new Map<string, { buffer: AudioBuffer; used: number; uses: number }>(); readonly #loading = new Map<string, Promise<AudioBuffer>>();
  table: Table = { files: {}, shots: {} };
  constructor(assets: AssetPort, ctx: BaseAudioContext) { this.#assets = assets; this.#ctx = ctx; }
  async start(first: readonly string[]): Promise<void> { const t = await this.#assets.load<Table>('audio.sounds'); this.table = { files: { ...t.files, ...Object.fromEntries([...Object.keys(SONGS), ...Object.keys(PIECES)].map((id) => [id, { loop: null }])), ...Object.fromEntries(Object.entries(BEDS).map(([id, q]) => [id, { loop: [0, q.seconds] as [number, number] }])) }, shots: t.shots }; await Promise.all(first.map((id) => this.load(id))); }
  load(id: string): Promise<AudioBuffer> {
    const have = this.#ready.get(id); if (have) { have.used = this.#ctx.currentTime; return Promise.resolve(have.buffer); }
    let p = this.#loading.get(id);
    if (!p) {
      p = (id in SONGS ? play(id, this.#ctx.sampleRate) : id in PIECES ? playPiece(id, this.#ctx.sampleRate) : id in BEDS ? this.#bed(id) : this.#assets.load<ArrayBuffer>(`audio.${id}`).then((data) => { this.#assets.release(`audio.${id}`); return this.#ctx.decodeAudioData(data); })).then((buffer) => { this.#ready.set(id, { buffer, used: this.#ctx.currentTime, uses: 0 }); this.#trim(); return buffer; }).finally(() => { this.#loading.delete(id); });
      this.#loading.set(id, p);
    }
    return p;
  }
  async #bed(id: string): Promise<AudioBuffer> { const d = await renderBed(id, this.#ctx.sampleRate, () => new Promise((r) => { setTimeout(r, 6); })), b = this.#ctx.createBuffer(1, d.length, this.#ctx.sampleRate); b.copyToChannel(d, 0); return b; }
  /** The buffer when it is ready; otherwise starts loading it. */
  get(id: string, fail: (e: unknown) => void): AudioBuffer | null { const b = this.#ready.get(id); if (b) { b.used = this.#ctx.currentTime; return b.buffer; } if (!this.#loading.has(id)) this.load(id).catch(fail); return null; }
  hold(id: string, by: 1 | -1): void { const b = this.#ready.get(id); if (b) { b.uses += by; b.used = this.#ctx.currentTime; } }
  #trim(): void { let sum = 0; for (const b of this.#ready.values()) sum += size(b.buffer); if (sum < BUDGET) return; for (const [id, b] of [...this.#ready].filter(([, v]) => v.uses === 0 && size(v.buffer) > 4e6).sort((x, y) => x[1].used - y[1].used)) { if (sum < BUDGET) return; sum -= size(b.buffer); this.#ready.delete(id); } }
  get bytes(): number { let n = 0; for (const b of this.#ready.values()) n += size(b.buffer); return n; }
}

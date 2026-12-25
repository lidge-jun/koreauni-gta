import type { Services } from '../contracts/loop.ts';
import { cue } from '../audio/cues.ts';
import { h } from './dom.ts';
import { clock } from './format.ts';

export interface Shot { url: string; place: string; at: string }
const KEEP = 12, WIDTH = 1280;

/** Camera of the phone: look around, zoom with the wheel, click to take a picture of the real view. */
export class Photo {
  readonly root: HTMLElement; readonly shots: Shot[] = []; active = false; #zoom = 1; #want = false; readonly #s: Services; readonly #view: HTMLCanvasElement; readonly #place: () => string; readonly #change: (on: boolean) => void; readonly #lens = h('span', null, '1.0배'); readonly #flash = h('div.flash', null); readonly #count = h('span', null, '0장');
  constructor(s: Services, view: HTMLCanvasElement, place: () => string, change: (on: boolean) => void) {
    this.#s = s; this.#view = view; this.#place = place; this.#change = change;
    this.root = h('div.finder', { 'aria-hidden': 'true' }, h('i.c1', null), h('i.c2', null), h('i.c3', null), h('i.c4', null), h('div.finder-bar', null, this.#lens, h('span', null, '클릭 또는 Enter로 촬영, 휠로 확대, Esc로 끝내기'), this.#count), this.#flash);
    addEventListener('mousedown', this.#press); addEventListener('wheel', this.#wheel, { passive: true });
  }
  readonly #press = (e: MouseEvent): void => { if (this.active && e.button === 0) this.take(); };
  readonly #wheel = (e: WheelEvent): void => { if (this.active) this.zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12); };
  open(): void { this.active = true; this.#zoom = 1; this.zoom(1); this.root.classList.add('on'); this.#change(true); }
  close(): void { if (!this.active) return; this.active = false; this.root.classList.remove('on'); this.#change(false); }
  zoom(f: number): void { this.#zoom = Math.min(6, Math.max(1, this.#zoom * f)); this.#lens.textContent = `${this.#zoom.toFixed(1)}배`; }
  take(): void { this.#want = true; }
  /** After the camera has been placed and before the picture is drawn. */
  lens(): void { if (!this.active || this.#zoom === 1) return; const c = this.#s.camera; c.fov = 2 * Math.atan(Math.tan(c.fov * Math.PI / 360) / this.#zoom) * 180 / Math.PI; c.updateProjectionMatrix(); }
  /** The picture can only be copied right after it was drawn, so the copy waits for the end of this frame. */
  frame(): void {
    if (!this.#want) return; this.#want = false;
    queueMicrotask(() => {
      const v = this.#view, c = document.createElement('canvas'); c.width = Math.min(WIDTH, v.width); c.height = Math.round(c.width * v.height / v.width); const g = c.getContext('2d')!; g.drawImage(v, 0, 0, c.width, c.height);
      const at = clock(this.#s.environment.clockMinutes), place = this.#place(); g.font = '600 26px "Nanum Coding", monospace'; g.textAlign = 'right'; g.lineWidth = 5; g.lineJoin = 'round'; g.strokeStyle = 'rgba(15,17,20,.8)'; const t = `${place} ${at}`; g.strokeText(t, c.width - 26, c.height - 26); g.fillStyle = '#ffffff'; g.fillText(t, c.width - 26, c.height - 26);
      c.toBlob((b) => { if (!b) return; this.shots.push({ url: URL.createObjectURL(b), place, at }); if (this.shots.length > KEEP) URL.revokeObjectURL(this.shots.shift()!.url); this.#count.textContent = `${this.shots.length}장`; }, 'image/jpeg', 0.9);
      cue('shutter'); this.#flash.classList.remove('on'); void this.#flash.offsetWidth; this.#flash.classList.add('on');
    });
  }
  dispose(): void { removeEventListener('mousedown', this.#press); removeEventListener('wheel', this.#wheel); for (const p of this.shots) URL.revokeObjectURL(p.url); this.shots.length = 0; }
}

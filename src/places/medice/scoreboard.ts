import { CanvasTexture, NodeMaterial, SRGBColorSpace } from 'three/webgpu';
import type { Material } from 'three/webgpu';
import { fract, fwidth, length, mix, smoothstep, texture, toneMappingExposure, uv, vec2 } from 'three/tsl';
import type { N } from './materials.ts';

export interface Score { home: number; away: number; /** seconds left, null shows the time of day */ remainingS: number | null; line: string }
/** LED board over the garage door. The game writes score, the board shows the clock when nothing is played. */
export class Scoreboard {
  score: Score = { home: 0, away: 0, remainingS: null, line: '정빙 매시 50분  뛰지 말고 미끄러지세요' };
  readonly #canvas = document.createElement('canvas'); readonly #map: CanvasTexture; #shown = '';
  constructor() { this.#canvas.width = 928; this.#canvas.height = 304; this.#map = new CanvasTexture(this.#canvas); this.#map.colorSpace = SRGBColorSpace; }
  material(): Material {
    const m = new NodeMaterial(), q = (uv() as N).mul(vec2(232, 76)) as N, d = length(fract(q).sub(0.5)) as N, near = smoothstep(0.9, 0.35, fwidth(q.x)), c = (texture(this.#map, uv()) as N).rgb; m.name = 'medice scoreboard'; m.fog = false;
    m.colorNode = c.mul(mix(c.r.mul(0).add(0.62), smoothstep(0.5, 0.3, d), near)).mul(2.6).add(0.006).div(toneMappingExposure); return m;
  }
  update(clockMinutes: number): void {
    const { home, away, remainingS: r, line } = this.score, t = r === null ? `${String(Math.floor(clockMinutes / 60) % 24).padStart(2, '0')}:${String(Math.floor(clockMinutes) % 60).padStart(2, '0')}` : `${Math.floor(r / 60)}:${String(Math.floor(r % 60)).padStart(2, '0')}`, key = `${t}|${home}|${away}|${line}`;
    if (key === this.#shown) return; this.#shown = key;
    const g = this.#canvas.getContext('2d'); if (!g) throw new Error('no 2D canvas for the scoreboard'); const put = (s: string, x: number, y: number, size: number, c: string): void => { g.font = `900 ${size}px 'Anam LED', 'NanumGothic', sans-serif`; g.fillStyle = c; g.fillText(s, x, y); };
    g.fillStyle = '#050608'; g.fillRect(0, 0, 928, 304); g.textAlign = 'center'; g.textBaseline = 'middle';
    put('스틱스', 140, 52, 50, '#58e0b8'); put('블레이즈', 788, 52, 50, '#ff8a4a'); put(String(home), 140, 150, 130, '#ffd84a'); put(String(away), 788, 150, 130, '#ffd84a'); put(t, 464, 128, 150, '#ff4a3c'); g.fillStyle = '#27303a'; g.fillRect(20, 228, 888, 4); put(line, 464, 268, 40, '#e8eef2');
    this.#map.needsUpdate = true;
  }
  dispose(): void { this.#map.dispose(); }
}

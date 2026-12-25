import { Vector3 } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import type { Vec3 } from '../../contracts/math.ts';
import type { DogSpeechBubble } from './types.ts';

const MAX_BUBBLES = 4;
const SEEN_M = 32;

const CSS = `.ca-bub{position:absolute;inset:0;pointer-events:none;overflow:hidden;font:500 clamp(12px,calc(8px + .36vw),19px)/1.32 "Plex KR","Noto Sans KR",sans-serif;color:#1b1814;word-break:keep-all;letter-spacing:-.01em}
.ca-bub[hidden]{display:none}.ca-bub>div{position:absolute;left:0;top:0;will-change:transform;max-width:14.5em;padding:.38em .68em .42em;background:rgba(255,251,242,.96);border:1px solid rgba(173,115,48,.38);border-radius:.72em;box-shadow:0 .12em .45em rgba(0,0,0,.26)}
.ca-bub>div::after{content:"";position:absolute;left:50%;bottom:-.36em;width:.72em;height:.72em;margin-left:-.36em;background:inherit;transform:rotate(45deg)}
.ca-bub>div b{display:block;font-weight:700;font-size:.78em;color:#8c4a12}`;

interface DomNode {
  el: HTMLElement;
  sig: string;
  used: boolean;
}

/**
 * Lightweight floating Korean speech bubbles for neighborhood dogs.
 * Pure data runs headlessly; DOM projection only runs when `document` exists and screen is 'playing'.
 */
export class CampusAnimalBubbles {
  private readonly s: Services;
  private readonly headless: boolean;
  private readonly items = new Map<string, DogSpeechBubble>();
  private readonly nodes = new Map<string, DomNode>();
  private readonly v = new Vector3();
  private root: HTMLElement | null = null;
  private style: HTMLElement | null = null;

  constructor(s: Services, headless = false) {
    this.s = s;
    this.headless = headless;
  }

  get count(): number {
    return this.items.size;
  }

  list(): readonly Readonly<DogSpeechBubble>[] {
    return [...this.items.values()];
  }

  get(dogId: string): Readonly<DogSpeechBubble> | null {
    return this.items.get(dogId) ?? null;
  }

  show(
    dogId: string,
    speaker: string,
    text: string,
    position: Readonly<Vec3>,
    durationS = 2.8,
    yOffset = 0.95,
  ): void {
    if (this.items.size >= MAX_BUBBLES && !this.items.has(dogId)) {
      let oldestKey: string | null = null;
      let lowest = Infinity;
      for (const [k, b] of this.items) {
        if (b.remainingS < lowest) {
          lowest = b.remainingS;
          oldestKey = k;
        }
      }
      if (oldestKey !== null) this.items.delete(oldestKey);
    }
    this.items.set(dogId, {
      key: `dog:${dogId}`,
      dogId,
      speaker,
      text,
      position: { x: position.x, y: position.y, z: position.z },
      yOffset,
      remainingS: durationS,
    });
  }

  updatePosition(dogId: string, position: Readonly<Vec3>): void {
    const b = this.items.get(dogId);
    if (!b) return;
    b.position.x = position.x;
    b.position.y = position.y;
    b.position.z = position.z;
  }

  tick(dt: number): void {
    for (const [k, b] of this.items) {
      b.remainingS -= dt;
      if (b.remainingS <= 0) this.items.delete(k);
    }
  }

  clear(): void {
    this.items.clear();
    for (const n of this.nodes.values()) n.el.remove();
    this.nodes.clear();
    if (this.root) this.root.hidden = true;
  }

  private open(): HTMLElement {
    if (this.root) return this.root;
    const host = document.getElementById('ui') ?? document.body;
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    this.root = document.createElement('div');
    this.root.className = 'ca-bub';
    this.root.setAttribute('aria-hidden', 'true');
    document.head.append(this.style);
    host.prepend(this.root);
    return this.root;
  }

  private project(x: number, y: number, z: number): { x: number; y: number; behind: boolean } {
    const { camera } = this.s;
    this.v.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    const behind = this.v.z > -0.1;
    this.v.applyMatrix4(camera.projectionMatrix);
    return { x: this.v.x, y: this.v.y, behind };
  }

  frame(): void {
    if (this.headless || typeof document === 'undefined') return;
    if (this.items.size === 0 || this.s.hud.screen !== 'playing') {
      if (this.root) this.root.hidden = true;
      return;
    }
    const me = this.s.entities.get(this.s.entities.playerId)?.position;
    if (!me) {
      if (this.root) this.root.hidden = true;
      return;
    }
    const root = this.open();
    const W = root.clientWidth || globalThis.innerWidth || 1280;
    const H = root.clientHeight || globalThis.innerHeight || 720;
    root.hidden = false;

    for (const n of this.nodes.values()) n.used = false;
    for (const b of this.items.values()) {
      const dx = b.position.x - me.x;
      const dz = b.position.z - me.z;
      if (dx * dx + dz * dz > SEEN_M * SEEN_M) continue;
      const q = this.project(b.position.x, b.position.y + b.yOffset, b.position.z);
      if (q.behind || Math.abs(q.x) > 1.05 || Math.abs(q.y) > 1.05) continue;

      let node = this.nodes.get(b.key);
      if (!node) {
        const el = document.createElement('div');
        root.append(el);
        node = { el, sig: '', used: true };
        this.nodes.set(b.key, node);
      }
      node.used = true;
      const sig = `${b.speaker}|${b.text}`;
      if (node.sig !== sig) {
        node.sig = sig;
        const head = document.createElement('b');
        head.textContent = b.speaker;
        const span = document.createElement('span');
        span.textContent = b.text;
        node.el.replaceChildren(head, span);
      }
      node.el.style.transform = `translate(${Math.round((q.x * 0.5 + 0.5) * W)}px,${Math.round((0.5 - q.y * 0.5) * H)}px) translate(-50%,calc(-100% - .45em))`;
    }

    for (const [k, n] of this.nodes) {
      if (!n.used) {
        n.el.remove();
        this.nodes.delete(k);
      }
    }
  }

  dispose(): void {
    this.clear();
    this.root?.remove();
    this.style?.remove();
    this.root = null;
    this.style = null;
  }
}

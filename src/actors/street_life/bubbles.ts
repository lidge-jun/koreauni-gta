import { Vector3 } from 'three/webgpu';
import type { EntityId, Pose } from '../../contracts/entity.ts';
import type { FrameCtx, Services } from '../../contracts/loop.ts';
import type { SpeechBubble } from './types.ts';

const MAX_BUBBLES = 6;
const SEEN_M = 30;

const CSS = `.sl-bub{position:absolute;inset:0;pointer-events:none;overflow:hidden;font:500 clamp(12px,calc(8px + .38vw),20px)/1.32 "Plex KR","Noto Sans KR",sans-serif;color:#15171a;word-break:keep-all;letter-spacing:-.01em}
.sl-bub[hidden]{display:none}.sl-bub>div{position:absolute;left:0;top:0;will-change:transform;max-width:14.5em;padding:.36em .66em .42em;background:rgba(248,249,246,.95);border-radius:.68em;box-shadow:0 .12em .45em rgba(0,0,0,.28)}
.sl-bub>div::after{content:"";position:absolute;left:50%;bottom:-.36em;width:.72em;height:.72em;margin-left:-.36em;background:inherit;transform:rotate(45deg)}
.sl-bub>div b{display:block;font-weight:700;font-size:.78em;color:#8b1029}
.sl-bub>div[data-tag="beojji"]{background:rgba(255,250,240,.96);border:1px solid rgba(192,122,56,.35)}
.sl-bub>div[data-tag="beojji"] b{color:#a8551a}
.sl-bub>div[data-tag="reaction"]{background:rgba(255,244,244,.96);border:1px solid rgba(139,16,41,.28)}`;

interface DomNode {
  el: HTMLElement;
  sig: string;
  used: boolean;
}

/**
 * Bounded pool of floating speech bubbles above entities (Beojji, schedule peds, startled bystanders).
 * Logic runs headlessly; DOM projection only runs when `document` exists and the game is playing.
 */
export class BubblePool {
  private readonly s: Services;
  private readonly headless: boolean;
  private readonly items = new Map<string, SpeechBubble>();
  private readonly nodes = new Map<string, DomNode>();
  private root: HTMLElement | null = null;
  private style: HTMLElement | null = null;
  private readonly v = new Vector3();
  private readonly pose: Pose = { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0 };

  constructor(s: Services, headless = false) {
    this.s = s;
    this.headless = headless;
  }

  get count(): number {
    return this.items.size;
  }

  list(): readonly Readonly<SpeechBubble>[] {
    return [...this.items.values()];
  }

  get(key: string): Readonly<SpeechBubble> | null {
    return this.items.get(key) ?? null;
  }

  /** Show or replace a speech bubble keyed by `key`. Evicts the oldest non-Beojji bubble when full. */
  show(
    key: string,
    entityId: EntityId,
    speaker: string | null,
    text: string,
    durationS: number,
    tag: SpeechBubble['tag'],
    yOffset = 1.95,
  ): void {
    if (this.items.size >= MAX_BUBBLES && !this.items.has(key)) {
      let evictKey: string | null = null;
      let lowest = Infinity;
      for (const [k, b] of this.items) {
        if (b.tag === 'beojji' && tag !== 'beojji') continue;
        if (b.remainingS < lowest) {
          lowest = b.remainingS;
          evictKey = k;
        }
      }
      if (evictKey === null) evictKey = this.items.keys().next().value ?? null;
      if (evictKey !== null) this.items.delete(evictKey);
    }
    this.items.set(key, { key, entityId, speaker, text, tag, yOffset, remainingS: durationS });
  }

  remove(key: string): void {
    this.items.delete(key);
  }

  tick(dt: number): void {
    const { entities } = this.s;
    for (const [key, b] of this.items) {
      b.remainingS -= dt;
      if (b.remainingS <= 0 || !entities.get(b.entityId)) {
        this.items.delete(key);
      }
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
    this.root.className = 'sl-bub';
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

  frame({ alpha }: FrameCtx): void {
    if (this.headless || typeof document === 'undefined') return;
    const on = this.items.size > 0 && this.s.hud.screen === 'playing';
    if (!on) {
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
      if (!this.s.entities.renderPose(b.entityId, alpha, this.pose)) continue;
      const p = this.pose.position;
      const dx = p.x - me.x;
      const dz = p.z - me.z;
      if (dx * dx + dz * dz > SEEN_M * SEEN_M) continue;
      const q = this.project(p.x, p.y + b.yOffset, p.z);
      if (q.behind || Math.abs(q.x) > 1.05 || Math.abs(q.y) > 1.05) continue;

      let node = this.nodes.get(b.key);
      if (!node) {
        const el = document.createElement('div');
        root.append(el);
        node = { el, sig: '', used: true };
        this.nodes.set(b.key, node);
      }
      node.used = true;
      const sig = `${b.tag}|${b.speaker ?? ''}|${b.text}`;
      if (node.sig !== sig) {
        node.sig = sig;
        node.el.dataset.tag = b.tag;
        const children: HTMLElement[] = [];
        if (b.speaker) {
          const head = document.createElement('b');
          head.textContent = b.speaker;
          children.push(head);
        }
        const span = document.createElement('span');
        span.textContent = b.text;
        children.push(span);
        node.el.replaceChildren(...children);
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

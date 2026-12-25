import { Vector3 } from 'three/webgpu';
import type { EntityId, Pose } from '../../contracts/entity.ts';
import type { FrameCtx, Services } from '../../contracts/loop.ts';
import type {
  FloatingBubble,
  KaraokeState,
  KnowledgeCard,
  TalkChoiceId,
  TalkSession,
} from './types.ts';
import { MAX_NPC_AFFINITY } from './types.ts';

const MAX_BUBBLES = 8;
const BUBBLE_RANGE_M = 28;

/**
 * All styles are strictly isolated under `:where(.ni-root)` / `.ni-root` so they never collide with
 * base HUD or phone_apps CSS.
 */
export const PANEL_CSS = `
:where(.ni-root){
  position:absolute;inset:0;z-index:5;pointer-events:none;overflow:hidden;
  font:400 clamp(13px,calc(10px + .32vw),15px)/1.45 "Plex KR","Pretendard Variable","Noto Sans KR",sans-serif;
  color:#f5f4f2;word-break:keep-all;
}
:where(.ni-root) *,:where(.ni-root) *::before,:where(.ni-root) *::after{box-sizing:border-box;margin:0}
:where(.ni-root)[hidden]{display:none}
:where(.ni-root) .ni-card{
  position:absolute;left:50%;bottom:clamp(22px,3.6vh,42px);transform:translateX(-50%);
  width:min(540px,92vw);padding:14px 16px 13px;border-radius:14px;pointer-events:auto;
  background:rgba(16,18,22,.9);border:1px solid rgba(255,255,255,.16);
  box-shadow:0 14px 36px rgba(0,0,0,.46);backdrop-filter:blur(8px);
}
:where(.ni-root) .ni-card[hidden]{display:none}
:where(.ni-root) .ni-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}
:where(.ni-root) .ni-who{display:flex;align-items:center;gap:8px;min-width:0}
:where(.ni-root) .ni-badge{
  padding:2px 8px;border-radius:999px;background:#8b1029;color:#fff;
  font-weight:700;font-size:11px;letter-spacing:.02em;flex:none;
}
:where(.ni-root) .ni-speaker{font-weight:700;font-size:15px;color:#fff}
:where(.ni-root) .ni-stars{font-size:12px;color:#ffd166;letter-spacing:1px}
:where(.ni-root) .ni-close{
  padding:3px 8px;border-radius:6px;border:1px solid rgba(255,255,255,.18);
  background:rgba(255,255,255,.06);color:rgba(245,244,242,.82);font:600 11px/1.2 inherit;cursor:pointer;
}
:where(.ni-root) .ni-close:hover{background:rgba(255,255,255,.16);color:#fff}
:where(.ni-root) .ni-line{font-size:14px;color:#f7f5f0;margin-bottom:8px}
:where(.ni-root) .ni-reply{
  padding:8px 10px;border-radius:9px;margin-bottom:10px;font-size:13px;
  background:rgba(255,255,255,.08);border-left:3px solid #e0a853;color:#fff8e8;
}
:where(.ni-root) .ni-reply[data-tone="good"]{border-left-color:#52d193;background:rgba(82,209,147,.12)}
:where(.ni-root) .ni-reply[data-tone="warn"]{border-left-color:#ff6b6b;background:rgba(255,107,107,.14)}
:where(.ni-root) .ni-choices{display:grid;gap:6px}
:where(.ni-root) .ni-btn{
  display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;
  padding:8px 11px;border-radius:9px;border:1px solid rgba(255,255,255,.14);
  background:rgba(255,255,255,.06);color:#f7f5f0;font:500 13px/1.3 inherit;
  text-align:left;cursor:pointer;transition:background-color 140ms ease,border-color 140ms ease;
}
:where(.ni-root) .ni-btn:hover:not(:disabled){background:rgba(139,16,41,.42);border-color:rgba(255,190,200,.45)}
:where(.ni-root) .ni-btn:disabled{opacity:.48;cursor:not-allowed}
:where(.ni-root) .ni-btn-main{display:flex;align-items:center;gap:8px}
:where(.ni-root) .ni-key{
  display:inline-grid;place-items:center;min-width:20px;height:20px;padding:0 5px;
  border-radius:5px;background:rgba(255,255,255,.16);color:#fff;font:700 11px/1 monospace;
}
:where(.ni-root) .ni-sub{font-size:11px;color:rgba(245,244,242,.72);text-align:right}
:where(.ni-root) .ni-karaoke-track{
  position:relative;height:14px;border-radius:999px;margin:10px 0 8px;
  background:rgba(255,255,255,.12);overflow:hidden;
}
:where(.ni-root) .ni-karaoke-zone{
  position:absolute;top:0;bottom:0;left:36%;width:28%;
  background:rgba(255,209,102,.32);border-left:2px solid #ffd166;border-right:2px solid #ffd166;
}
:where(.ni-root) .ni-karaoke-needle{
  position:absolute;top:0;bottom:0;width:6px;margin-left:-3px;border-radius:999px;background:#ff4d6d;
}
:where(.ni-root) .ni-beats{display:flex;gap:6px;justify-content:center;margin-bottom:8px}
:where(.ni-root) .ni-dot{
  width:24px;height:24px;border-radius:999px;display:grid;place-items:center;
  font:700 11px/1 monospace;background:rgba(255,255,255,.12);color:rgba(255,255,255,.7);
}
:where(.ni-root) .ni-dot[data-grade="perfect"]{background:#ffd166;color:#1b1510}
:where(.ni-root) .ni-dot[data-grade="good"]{background:#52d193;color:#0e1b14}
:where(.ni-root) .ni-dot[data-grade="miss"]{background:#d94a5a;color:#fff}
:where(.ni-root) .ni-flash{text-align:center;font-weight:700;font-size:13px;color:#ffd166;margin-bottom:8px}
:where(.ni-root) .ni-buff{margin-top:6px;font-size:12px;font-weight:600;color:#7ee8b7}
:where(.ni-root) .ni-bubs{position:absolute;inset:0;pointer-events:none;overflow:hidden}
:where(.ni-root) .ni-bub{
  position:absolute;left:0;top:0;will-change:transform;max-width:15.5em;
  padding:.34em .66em .4em;border-radius:.68em;background:rgba(249,250,247,.95);
  color:#15171a;font-size:12px;line-height:1.34;box-shadow:0 3px 12px rgba(0,0,0,.28);
}
:where(.ni-root) .ni-bub b{display:block;font-weight:700;font-size:11px;color:#8b1029}
:where(.ni-root) .ni-bub[data-tag="gift"]{background:rgba(255,249,235,.97);border:1px solid rgba(212,140,40,.4)}
:where(.ni-root) .ni-bub[data-tag="piano"]{background:rgba(244,247,255,.97);border:1px solid rgba(72,112,210,.35)}
`;

interface BubbleDom {
  el: HTMLElement;
  sig: string;
  used: boolean;
}

export interface PanelCallbacks {
  onChoice(id: TalkChoiceId): void;
  onCloseTalk(): void;
  onKaraokeHit(): void;
  onCancelKaraoke(): void;
  onDismissCard(): void;
}

function affinityStars(level: number): string {
  const n = Math.max(0, Math.min(MAX_NPC_AFFINITY, Math.floor(level)));
  return '★'.repeat(n) + '☆'.repeat(MAX_NPC_AFFINITY - n);
}

/**
 * Isolated non-pausing bottom interaction panel (3-choice NPC talk, 6-beat karaoke bar,
 * knowledge/book quote card) + floating NPC speech bubbles. Safe in headless Node tests.
 */
export class InteractionPanel {
  private readonly s: Services;
  private readonly headless: boolean;
  private readonly cb: PanelCallbacks;

  private readonly bubbles = new Map<string, FloatingBubble>();
  private readonly bubbleDom = new Map<string, BubbleDom>();
  private readonly projVec = new Vector3();
  private readonly pose: Pose = { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0 };

  private root: HTMLElement | null = null;
  private styleEl: HTMLElement | null = null;
  private bubLayer: HTMLElement | null = null;
  private talkCard: HTMLElement | null = null;
  private karaokeCard: HTMLElement | null = null;
  private infoCard: HTMLElement | null = null;

  private lastTalkSig = '';
  private lastKaraokeSig = '';
  private lastCardSig = '';
  private keyListener: ((e: KeyboardEvent) => void) | null = null;

  private hasActiveTalk = false;
  private hasActiveKaraoke = false;
  private hasActiveCard = false;

  constructor(s: Services, cb: PanelCallbacks, headless = false) {
    this.s = s;
    this.cb = cb;
    this.headless = headless;
  }

  get bubbleCount(): number {
    return this.bubbles.size;
  }

  listBubbles(): readonly Readonly<FloatingBubble>[] {
    return [...this.bubbles.values()];
  }

  show(
    key: string,
    entityId: EntityId,
    speaker: string | null,
    text: string,
    durationS: number,
    tag: FloatingBubble['tag'],
    yOffset = 1.96,
  ): void {
    if (this.bubbles.size >= MAX_BUBBLES && !this.bubbles.has(key)) {
      const oldest = this.bubbles.keys().next().value;
      if (oldest !== undefined) this.bubbles.delete(oldest);
    }
    this.bubbles.set(key, { key, entityId, speaker, text, tag, yOffset, remainingS: durationS });
  }

  tick(dt: number): void {
    for (const [k, b] of this.bubbles) {
      b.remainingS -= dt;
      if (b.remainingS <= 0 || !this.s.entities.get(b.entityId)) {
        this.bubbles.delete(k);
      }
    }
  }

  private ensureDom(): HTMLElement | null {
    if (this.headless || typeof document === 'undefined') return null;
    if (this.root) return this.root;

    const host = document.getElementById('ui') ?? document.body;
    const style = document.createElement('style');
    style.textContent = PANEL_CSS;
    document.head.append(style);
    this.styleEl = style;

    const root = document.createElement('div');
    root.className = 'ni-root';

    const bubLayer = document.createElement('div');
    bubLayer.className = 'ni-bubs';
    bubLayer.setAttribute('aria-hidden', 'true');

    const talkCard = document.createElement('div');
    talkCard.className = 'ni-card';
    talkCard.hidden = true;

    const karaokeCard = document.createElement('div');
    karaokeCard.className = 'ni-card';
    karaokeCard.hidden = true;

    const infoCard = document.createElement('div');
    infoCard.className = 'ni-card';
    infoCard.hidden = true;

    root.append(bubLayer, talkCard, karaokeCard, infoCard);
    host.append(root);

    this.root = root;
    this.bubLayer = bubLayer;
    this.talkCard = talkCard;
    this.karaokeCard = karaokeCard;
    this.infoCard = infoCard;

    if (typeof window !== 'undefined' && !this.keyListener) {
      this.keyListener = (e: KeyboardEvent): void => {
        if (this.s.hud.screen !== 'playing') return;
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

        if (this.hasActiveKaraoke) {
          if (e.code === 'Escape') {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (!e.repeat) this.cb.onCancelKaraoke();
            return;
          }
          if (e.code === 'Space' && !e.repeat) {
            e.preventDefault();
            e.stopImmediatePropagation();
            this.cb.onKaraokeHit();
            return;
          }
        }

        if (this.hasActiveTalk) {
          if (e.code === 'Escape') {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (!e.repeat) this.cb.onCloseTalk();
            return;
          }
          const choiceMap: Record<string, TalkChoiceId> = {
            Digit1: 1,
            Numpad1: 1,
            Digit2: 2,
            Numpad2: 2,
            Digit3: 3,
            Numpad3: 3,
          };
          const cid = choiceMap[e.code];
          if (cid !== undefined) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (!e.repeat) this.cb.onChoice(cid);
            return;
          }
        }

        if (this.hasActiveCard && e.code === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!e.repeat) this.cb.onDismissCard();
        }
      };
      window.addEventListener('keydown', this.keyListener, true);
    }

    return root;
  }

  frame(ctx: FrameCtx, session: TalkSession | null, karaoke: KaraokeState, card: KnowledgeCard | null): void {
    this.hasActiveTalk = session !== null;
    this.hasActiveKaraoke = karaoke.active;
    this.hasActiveCard = card !== null && !session && !karaoke.active;

    if (this.headless || typeof document === 'undefined') return;
    const playing = this.s.hud.screen === 'playing';
    const anyVisible = playing && (session !== null || karaoke.active || card !== null || this.bubbles.size > 0);
    if (!anyVisible) {
      if (this.root) this.root.hidden = true;
      return;
    }

    const root = this.ensureDom();
    if (!root) return;
    root.hidden = false;

    this.renderTalk(session);
    this.renderKaraoke(karaoke);
    this.renderCard(session === null && !karaoke.active ? card : null);
    this.renderBubbles(ctx.alpha);
  }

  private renderTalk(session: TalkSession | null): void {
    const el = this.talkCard;
    if (!el) return;
    if (!session) {
      el.hidden = true;
      this.lastTalkSig = '';
      return;
    }
    el.hidden = false;
    const sig = `${session.npcId}|${session.affinity}|${session.greeting}|${session.reply ?? ''}|${session.replyTone}|${session.choices.map((c) => `${c.id}:${c.enabled}:${c.sublabel}`).join(',')}`;
    if (sig === this.lastTalkSig) return;
    this.lastTalkSig = sig;

    const head = document.createElement('div');
    head.className = 'ni-head';
    const who = document.createElement('div');
    who.className = 'ni-who';
    const badge = document.createElement('span');
    badge.className = 'ni-badge';
    badge.textContent = session.roleBadge;
    const speaker = document.createElement('span');
    speaker.className = 'ni-speaker';
    speaker.textContent = session.speaker;
    const stars = document.createElement('span');
    stars.className = 'ni-stars';
    stars.textContent = affinityStars(session.affinity);
    who.append(badge, speaker, stars);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ni-close';
    closeBtn.textContent = 'Esc 닫기';
    closeBtn.addEventListener('click', () => { this.cb.onCloseTalk(); });
    head.append(who, closeBtn);

    const line = document.createElement('p');
    line.className = 'ni-line';
    line.textContent = session.greeting;

    const nodes: HTMLElement[] = [head, line];
    if (session.reply) {
      const rep = document.createElement('div');
      rep.className = 'ni-reply';
      rep.dataset.tone = session.replyTone;
      rep.textContent = session.reply;
      nodes.push(rep);
    }

    const choicesEl = document.createElement('div');
    choicesEl.className = 'ni-choices';
    for (const c of session.choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ni-btn';
      btn.disabled = !c.enabled;
      const main = document.createElement('span');
      main.className = 'ni-btn-main';
      const k = document.createElement('span');
      k.className = 'ni-key';
      k.textContent = String(c.id);
      const lbl = document.createElement('span');
      lbl.textContent = c.label;
      main.append(k, lbl);

      const sub = document.createElement('span');
      sub.className = 'ni-sub';
      sub.textContent = c.sublabel;
      btn.append(main, sub);
      btn.addEventListener('click', () => { this.cb.onChoice(c.id); });
      choicesEl.append(btn);
    }
    nodes.push(choicesEl);
    el.replaceChildren(...nodes);
  }

  private renderKaraoke(k: KaraokeState): void {
    const el = this.karaokeCard;
    if (!el) return;
    if (!k.active) {
      el.hidden = true;
      this.lastKaraokeSig = '';
      return;
    }
    el.hidden = false;
    const pct = Math.round(k.beatPhase * 100);
    const sig = `${k.songTitle}|${k.beatIndex}|${pct}|${k.score}|${k.hits.join(',')}|${k.lastFlash ?? ''}`;
    if (sig === this.lastKaraokeSig) return;
    this.lastKaraokeSig = sig;

    const head = document.createElement('div');
    head.className = 'ni-head';
    const who = document.createElement('div');
    who.className = 'ni-who';
    const badge = document.createElement('span');
    badge.className = 'ni-badge';
    badge.textContent = '코인노래방';
    const title = document.createElement('span');
    title.className = 'ni-speaker';
    title.textContent = `${k.songTitle} · ${k.score}점`;
    who.append(badge, title);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ni-close';
    closeBtn.textContent = 'Esc 중단';
    closeBtn.addEventListener('click', () => { this.cb.onCancelKaraoke(); });
    head.append(who, closeBtn);

    const beats = document.createElement('div');
    beats.className = 'ni-beats';
    for (let i = 0; i < k.totalBeats; i++) {
      const dot = document.createElement('div');
      dot.className = 'ni-dot';
      const g = k.hits[i];
      if (g) dot.dataset.grade = g;
      dot.textContent = String(i + 1);
      beats.append(dot);
    }

    const track = document.createElement('div');
    track.className = 'ni-karaoke-track';
    const zone = document.createElement('div');
    zone.className = 'ni-karaoke-zone';
    const needle = document.createElement('div');
    needle.className = 'ni-karaoke-needle';
    needle.style.left = `${pct}%`;
    track.append(zone, needle);

    const flash = document.createElement('div');
    flash.className = 'ni-flash';
    flash.textContent = k.lastFlash ?? `박자 ${k.beatIndex + 1}/${k.totalBeats}`;

    const hitBtn = document.createElement('button');
    hitBtn.type = 'button';
    hitBtn.className = 'ni-btn';
    hitBtn.textContent = '[Space / E] 지금 박자 맞추기!';
    hitBtn.addEventListener('click', () => { this.cb.onKaraokeHit(); });

    el.replaceChildren(head, beats, track, flash, hitBtn);
  }

  private renderCard(card: KnowledgeCard | null): void {
    const el = this.infoCard;
    if (!el) return;
    if (!card) {
      el.hidden = true;
      this.lastCardSig = '';
      return;
    }
    el.hidden = false;
    const sig = `${card.title}|${card.subtitle}|${card.body}|${card.buffLine}`;
    if (sig === this.lastCardSig) return;
    this.lastCardSig = sig;

    const head = document.createElement('div');
    head.className = 'ni-head';
    const who = document.createElement('div');
    who.className = 'ni-who';
    const badge = document.createElement('span');
    badge.className = 'ni-badge';
    badge.textContent = '안암 노트';
    const title = document.createElement('span');
    title.className = 'ni-speaker';
    title.textContent = card.title;
    who.append(badge, title);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ni-close';
    closeBtn.textContent = 'Esc 닫기';
    closeBtn.addEventListener('click', () => { this.cb.onDismissCard(); });
    head.append(who, closeBtn);

    const sub = document.createElement('div');
    sub.className = 'ni-sub';
    sub.style.textAlign = 'left';
    sub.style.marginBottom = '6px';
    sub.textContent = card.subtitle;

    const body = document.createElement('p');
    body.className = 'ni-line';
    body.textContent = card.body;

    const buff = document.createElement('div');
    buff.className = 'ni-buff';
    buff.textContent = `✦ ${card.buffLine}`;

    el.replaceChildren(head, sub, body, buff);
  }

  private renderBubbles(alpha: number): void {
    const layer = this.bubLayer;
    if (!layer) return;
    const me = this.s.entities.get(this.s.entities.playerId)?.position;
    if (!me) return;

    const W = layer.clientWidth || globalThis.innerWidth || 1280;
    const H = layer.clientHeight || globalThis.innerHeight || 720;

    for (const n of this.bubbleDom.values()) n.used = false;
    for (const b of this.bubbles.values()) {
      if (!this.s.entities.renderPose(b.entityId, alpha, this.pose)) continue;
      const p = this.pose.position;
      const dx = p.x - me.x;
      const dz = p.z - me.z;
      if (dx * dx + dz * dz > BUBBLE_RANGE_M * BUBBLE_RANGE_M) continue;

      this.projVec.set(p.x, p.y + b.yOffset, p.z).applyMatrix4(this.s.camera.matrixWorldInverse);
      if (this.projVec.z > -0.1) continue;
      this.projVec.applyMatrix4(this.s.camera.projectionMatrix);
      if (Math.abs(this.projVec.x) > 1.05 || Math.abs(this.projVec.y) > 1.05) continue;

      let dom = this.bubbleDom.get(b.key);
      if (!dom) {
        const el = document.createElement('div');
        el.className = 'ni-bub';
        layer.append(el);
        dom = { el, sig: '', used: true };
        this.bubbleDom.set(b.key, dom);
      }
      dom.used = true;
      const sig = `${b.tag}|${b.speaker ?? ''}|${b.text}`;
      if (dom.sig !== sig) {
        dom.sig = sig;
        dom.el.dataset.tag = b.tag;
        const kids: HTMLElement[] = [];
        if (b.speaker) {
          const head = document.createElement('b');
          head.textContent = b.speaker;
          kids.push(head);
        }
        const span = document.createElement('span');
        span.textContent = b.text;
        kids.push(span);
        dom.el.replaceChildren(...kids);
      }
      dom.el.style.transform = `translate(${Math.round((this.projVec.x * 0.5 + 0.5) * W)}px,${Math.round((0.5 - this.projVec.y * 0.5) * H)}px) translate(-50%,calc(-100% - .45em))`;
    }

    for (const [k, n] of this.bubbleDom) {
      if (!n.used) {
        n.el.remove();
        this.bubbleDom.delete(k);
      }
    }
  }

  clear(): void {
    this.bubbles.clear();
    for (const n of this.bubbleDom.values()) n.el.remove();
    this.bubbleDom.clear();
    this.hasActiveTalk = false;
    this.hasActiveKaraoke = false;
    this.hasActiveCard = false;
    this.lastTalkSig = '';
    this.lastKaraokeSig = '';
    this.lastCardSig = '';
    if (this.root) this.root.hidden = true;
  }

  dispose(): void {
    this.clear();
    if (this.keyListener && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.keyListener, true);
      this.keyListener = null;
    }
    this.root?.remove();
    this.styleEl?.remove();
    this.root = null;
    this.styleEl = null;
    this.bubLayer = null;
    this.talkCard = null;
    this.karaokeCard = null;
    this.infoCard = null;
  }
}

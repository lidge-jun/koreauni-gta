import type { HudState } from '../../contracts/hud.ts';
import type { FrameCtx, Services } from '../../contracts/loop.ts';
import type { Vec3 } from '../../contracts/math.ts';
import { openWay } from '../kit.ts';
import type { KuActivityManager } from './manager.ts';

const ROUTE_TICKS = 45;

/** Writes active KU minigame state into the shared HUD fields after Game and EventHud. */
export class KuHud {
  private readonly s: Services;
  private route: { key: string; tick: number; path: readonly Vec3[] | null } = { key: '', tick: -1e9, path: null };

  constructor(s: Services) {
    this.s = s;
  }

  write(hud: HudState, manager: KuActivityManager, tick: number, driving: boolean): void {
    const r = manager.active;
    if (!r) return;
    const { stage } = r;
    hud.objective = stage.objective;
    hud.hint = stage.hint;
    hud.timer = stage.timer;
    hud.gauge = stage.gauge;

    const me = this.s.entities.get(this.s.entities.playerId);
    const t = stage.target;
    if (!me || !t || Math.hypot(t.at.x - me.position.x, t.at.z - me.position.z) < 8) {
      hud.route = null;
      return;
    }
    const mode = t.mode ?? (driving ? 'drive' : 'walk');
    const key = `${r.owner}:${t.label}:${mode}:${Math.round(t.at.x / 6)}:${Math.round(t.at.z / 6)}`;
    if (key !== this.route.key || tick - this.route.tick > ROUTE_TICKS) {
      const to = { x: t.at.x, y: this.s.world.ground(t.at.x, t.at.z)?.y ?? me.position.y, z: t.at.z };
      this.route = {
        key,
        tick,
        path: mode === 'walk' && openWay(this.s.world, me.position, to)
          ? [{ ...me.position }, to]
          : this.s.world.route(me.position, to, mode),
      };
    }
    hud.route = this.route.path;
  }
}

const CSS = `.ku-act{position:absolute;left:50%;bottom:clamp(84px,11vh,140px);transform:translateX(-50%);pointer-events:none;min-width:min(420px,86vw);padding:12px 16px;border-radius:14px;background:rgba(20,16,22,.84);border:1px solid rgba(255,210,160,.28);color:#f7f4ef;font:500 14px/1.35 "Plex KR","Noto Sans KR",sans-serif;box-shadow:0 10px 28px rgba(0,0,0,.42);backdrop-filter:blur(6px)}
.ku-act[hidden]{display:none}
.ku-act .top{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:6px}
.ku-act .ttl{font-weight:700;color:#ffd8a8;font-size:13px}
.ku-act .bdg{padding:2px 8px;border-radius:99px;background:#8b1029;color:#fff;font-weight:700;font-size:12px}
.ku-act .det{font-size:18px;font-weight:700;letter-spacing:.04em;text-align:center;margin:6px 0 10px;color:#fff}
.ku-act .bar{position:relative;height:12px;border-radius:99px;background:rgba(255,255,255,.14);overflow:hidden}
.ku-act .gold{position:absolute;top:0;bottom:0;background:rgba(255,204,77,.42);border-left:2px solid #ffd24d;border-right:2px solid #ffd24d}
.ku-act .fill{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,#c81d43,#ff9e3d);border-radius:99px}
.ku-act .sub{margin-top:6px;display:flex;justify-content:space-between;font-size:12px;color:rgba(247,244,239,.78)}
.ku-act .fl{margin-top:6px;text-align:center;font-weight:700;color:#ffe082;font-size:13px}`;

/** Lightweight browser-only overlay panel for KU minigame meters, golden zones, and rhythm notes. */
export class KuOverlay {
  private readonly s: Services;
  private root: HTMLElement | null = null;
  private style: HTMLElement | null = null;
  private lastKey = '';

  constructor(s: Services) {
    this.s = s;
  }

  private open(): HTMLElement {
    if (this.root) return this.root;
    const host = document.getElementById('ui') ?? document.body;
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    this.root = document.createElement('div');
    this.root.className = 'ku-act';
    this.root.setAttribute('aria-hidden', 'true');
    document.head.append(this.style);
    host.append(this.root);
    return this.root;
  }

  frame(_c: FrameCtx, manager: KuActivityManager | null): void {
    if (typeof document === 'undefined') return;
    const ov = manager?.active?.stage.overlay ?? null;
    if (!ov || this.s.hud.screen !== 'playing') {
      if (this.root) this.root.hidden = true;
      return;
    }
    const root = this.open();
    root.hidden = false;
    const pct = Math.round(Math.max(0, Math.min(1, ov.meterValue)) * 100);
    const secPct = ov.secondaryValue === undefined ? -1 : Math.round(Math.max(0, Math.min(1, ov.secondaryValue)) * 100);
    const key = `${ov.title}|${ov.badge}|${ov.detail}|${pct}|${secPct}|${ov.flash ?? ''}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const top = document.createElement('div');
    top.className = 'top';
    const ttl = document.createElement('span');
    ttl.className = 'ttl';
    ttl.textContent = ov.title;
    const bdg = document.createElement('span');
    bdg.className = 'bdg';
    bdg.textContent = ov.badge;
    top.append(ttl, bdg);

    const det = document.createElement('div');
    det.className = 'det';
    det.textContent = ov.detail;

    const bar = document.createElement('div');
    bar.className = 'bar';
    if (ov.goldWindow) {
      const gold = document.createElement('div');
      gold.className = 'gold';
      gold.style.left = `${Math.round(ov.goldWindow[0] * 100)}%`;
      gold.style.width = `${Math.round((ov.goldWindow[1] - ov.goldWindow[0]) * 100)}%`;
      bar.append(gold);
    }
    const fill = document.createElement('div');
    fill.className = 'fill';
    fill.style.width = `${pct}%`;
    bar.append(fill);

    const sub = document.createElement('div');
    sub.className = 'sub';
    const l = document.createElement('span');
    l.textContent = ov.meterLabel;
    const r = document.createElement('span');
    r.textContent = ov.secondaryLabel ? `${ov.secondaryLabel} ${secPct}%` : `${pct}%`;
    sub.append(l, r);

    const children: HTMLElement[] = [top, det, bar, sub];
    if (ov.flash) {
      const fl = document.createElement('div');
      fl.className = 'fl';
      fl.textContent = ov.flash;
      children.push(fl);
    }
    root.replaceChildren(...children);
  }

  dispose(): void {
    this.root?.remove();
    this.style?.remove();
    this.root = null;
    this.style = null;
    this.lastKey = '';
  }
}

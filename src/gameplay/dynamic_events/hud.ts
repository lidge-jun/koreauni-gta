import { Vector3 } from 'three/webgpu';
import type { EntityId, Pose } from '../../contracts/entity.ts';
import type { HudState } from '../../contracts/hud.ts';
import type { FrameCtx, Services } from '../../contracts/loop.ts';
import type { Vec3 } from '../../contracts/math.ts';
import { ARCHETYPES } from '../../contracts/archetypes.ts';
import { openWay } from '../kit.ts';
import type { Director } from './director.ts';
import type { EventRun } from './runner.ts';

const ROUTE_TICKS = 45, SEEN_M = 32, HAIL_S = 9;
/** Task, clock, gauge and route of the running event, in the same HUD fields a mission uses. Call it after the game has written them. */
export class EventHud {
  private readonly s: Services; private route: { key: string; tick: number; path: readonly Vec3[] | null } = { key: '', tick: -1e9, path: null };
  constructor(s: Services) { this.s = s; }
  write(hud: HudState, d: Director, tick: number, driving: boolean): void {
    const r = d.current; if (!r || hud.objective !== null) return; const { stage } = r; hud.objective = stage.goal; hud.hint ??= stage.hint; hud.timer ??= stage.timer; if (stage.gauge) hud.gauge = stage.gauge;
    const me = this.s.entities.get(this.s.entities.playerId), t = stage.target; if (hud.route !== null || !me || !t || Math.hypot(t.at.x - me.position.x, t.at.z - me.position.z) < 9) return;
    const mode = t.mode ?? (driving ? 'drive' : 'walk'), key = `${r.owner}:${r.index}:${mode}:${Math.round(t.at.x / 6)}:${Math.round(t.at.z / 6)}`;
    if (key !== this.route.key || tick - this.route.tick > ROUTE_TICKS) { const to = { x: t.at.x, y: this.s.world.ground(t.at.x, t.at.z)?.y ?? me.position.y, z: t.at.z }; this.route = { key, tick, path: mode === 'walk' && openWay(this.s.world, me.position, to) ? [{ ...me.position }, to] : this.s.world.route(me.position, to, mode) }; } hud.route = this.route.path;
  }
}
/** Angle on the screen of something outside the picture, radians, 0 to the right and clockwise; null when it can be seen. */
export function edgeOf(ndc: { x: number; y: number; behind: boolean }): number | null { if (!ndc.behind && Math.abs(ndc.x) < 0.92 && Math.abs(ndc.y) < 0.86) return null; const f = ndc.behind ? -1 : 1; return Math.atan2(ndc.behind ? Math.abs(ndc.y) + 0.35 : -ndc.y, ndc.x * f); }

const CSS = `.dyn{position:absolute;inset:0;pointer-events:none;overflow:hidden;font:500 clamp(13px,calc(8px + .42vw),22px)/1.35 "Plex KR","Noto Sans KR",sans-serif;color:#15171a;word-break:keep-all;letter-spacing:-.01em}
.dyn[hidden]{display:none}.dyn>div{position:absolute;left:0;top:0;will-change:transform}
.dyn .say{max-width:15em;padding:.42em .72em .48em;background:#f4f5f3;border-radius:.7em;box-shadow:0 .12em .5em rgba(0,0,0,.35)}.dyn .say::after{content:"";position:absolute;left:50%;bottom:-.42em;width:.8em;height:.8em;margin-left:-.4em;background:inherit;transform:rotate(45deg)}
.dyn .say b{display:block;font-weight:600;font-size:.8em;color:#8b1029}
.dyn .edge{display:grid;grid-template-columns:auto auto;align-items:center;gap:.5em;padding:.32em .8em .36em .42em;background:#8b1029;color:#fff;border-radius:2em;white-space:nowrap}.dyn .edge i{width:1.5em;height:1.5em;display:grid;place-items:center}.dyn .edge i::before{content:"";border:.42em solid transparent;border-left:.72em solid #ffd9a0;margin-left:.42em}
.dyn .edge::before{content:"";position:absolute;inset:-.3em;border:.16em solid #ffbe2e;border-radius:3em;animation:dynpulse 1.1s ease-out infinite}
@keyframes dynpulse{from{transform:scale(.94);opacity:1}to{transform:scale(1.22,1.6);opacity:0}}@media (prefers-reduced-motion:reduce){.dyn .edge::before{animation:none}}`;
interface Tag { el: HTMLElement; text: string; used: boolean }
/** Speech over the heads of people, and a pulsing arrow at the rim of the screen towards an event that is out of sight. */
export class EventOverlay {
  private readonly s: Services; private root: HTMLElement | null = null; private style: HTMLElement | null = null; private readonly tags = new Map<string, Tag>(); private readonly v = new Vector3(); private readonly pose: Pose = { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0 };
  constructor(s: Services) { this.s = s; }
  private open(): HTMLElement { if (this.root) return this.root; const host = document.getElementById('ui') ?? document.body; this.style = document.createElement('style'); this.style.textContent = CSS; this.root = document.createElement('div'); this.root.className = 'dyn'; this.root.setAttribute('aria-hidden', 'true'); document.head.append(this.style); host.prepend(this.root); return this.root; }
  private tag(key: string, kind: 'say' | 'edge', head: string | null, words: string): HTMLElement {
    let t = this.tags.get(key); if (!t) { const el = document.createElement('div'); el.className = kind; this.open().append(el); t = { el, text: '', used: true }; this.tags.set(key, t); } t.used = true; const all = `${head ?? ''}|${words}`;
    if (t.text !== all) { t.text = all; const label = document.createElement(kind === 'edge' ? 'i' : 'b'); if (kind === 'say') label.textContent = head; const body = document.createElement('span'); body.textContent = words; t.el.replaceChildren(label, body); } return t.el;
  }
  private project(x: number, y: number, z: number): { x: number; y: number; behind: boolean } { const { camera } = this.s; this.v.set(x, y, z).applyMatrix4(camera.matrixWorldInverse); const behind = this.v.z > -0.1; this.v.applyMatrix4(camera.projectionMatrix); return { x: this.v.x, y: this.v.y, behind }; }
  frame({ alpha }: FrameCtx, d: Director | null): void {
    if (typeof document === 'undefined') return; const on = d !== null && d.runs.length > 0 && this.s.hud.screen === 'playing'; if (!on) { if (this.root) this.root.hidden = true; return; } const root = this.open(), W = root.clientWidth || innerWidth, H = root.clientHeight || innerHeight; root.hidden = false;
    for (const t of this.tags.values()) t.used = false; const me = this.s.entities.get(this.s.entities.playerId)?.position; if (me) for (const r of d.runs) { this.speech(r, alpha, me, W, H); this.arrow(r, d, me, W, H); }
    for (const [k, t] of this.tags) if (!t.used) { t.el.remove(); this.tags.delete(k); }
  }
  private speech(r: EventRun, alpha: number, me: Readonly<Vec3>, W: number, H: number): void {
    for (const b of r.bubbles) {
      const id: EntityId | undefined = r.actors.get(b.who)?.id ?? r.critters.get(b.who)?.id, e = id === undefined ? null : this.s.entities.get(id); if (!e || !this.s.entities.renderPose(e.id, alpha, this.pose)) continue; const p = this.pose.position; if (Math.hypot(p.x - me.x, p.z - me.z) > SEEN_M) continue;
      const tall = e.archetype === 'event.cat' ? 0.45 : e.archetype === 'event.wheelchair' ? 1.4 : ARCHETYPES[e.archetype as keyof typeof ARCHETYPES]?.size[2] ?? 1.7, q = this.project(p.x, p.y + tall + 0.25, p.z); if (q.behind || Math.abs(q.x) > 1.05 || Math.abs(q.y) > 1.05) continue;
      this.tag(`${r.owner}:${b.who}`, 'say', r.name(b.who), b.text).style.transform = `translate(${Math.round((q.x * 0.5 + 0.5) * W)}px,${Math.round((0.5 - q.y * 0.5) * H)}px) translate(-50%,calc(-100% - .5em))`;
    }
  }
  private arrow(r: EventRun, d: Director, me: Readonly<Vec3>, W: number, H: number): void {
    const now = d.current; if (r.phase === 'over' || (now ? r !== now : r.t > HAIL_S)) return; const at = r.stage.target?.at ?? r.start, y = this.s.world.ground(at.x, at.z)?.y ?? me.y, a = edgeOf(this.project(at.x, y + 1.4, at.z)); if (a === null) return;
    const el = this.tag(`${r.owner}:edge`, 'edge', null, `${r.phase === 'engaged' ? r.stage.target?.label ?? r.def.title : r.def.title} ${Math.round(Math.hypot(at.x - me.x, at.z - me.z))}m`), x = W / 2 + Math.cos(a) * W * 0.36, v = H / 2 + Math.sin(a) * H * 0.3; (el.firstElementChild as HTMLElement).style.transform = `rotate(${a.toFixed(2)}rad)`; el.style.transform = `translate(${Math.round(x)}px,${Math.round(v)}px) translate(-50%,-50%)`;
  }
  dispose(): void { this.root?.remove(); this.style?.remove(); this.root = this.style = null; this.tags.clear(); }
}

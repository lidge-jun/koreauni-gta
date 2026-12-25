import type { EntityId } from '../contracts/entity.ts';
import { EntityKind } from '../contracts/entity.ts';
import type { ArchetypeKey } from '../contracts/archetypes.ts';
import type { Services } from '../contracts/loop.ts';
import { yawOf } from '../contracts/math.ts';
import type { OpeningStep } from './content.ts';
import { emptyStage, gapTo } from './kit.ts';
import type { Kit, Stage } from './kit.ts';
import type { Missions } from './mission.ts';
import { flightPath, glide } from './flight.ts';
import type { Point } from './flight.ts';

const FAILED_AGAIN_S = 2.2;
/** Metres from the flyover landing point within which places prewarm near exterior & interior GLBs (e.g. LG-POSCO). */
export const FLYOVER_NEAR_PLACE_RADIUS = 95;
/** Metres from the flyover landing point within which places prewarm mid/far exterior GLBs. */
export const FLYOVER_MID_PLACE_RADIUS = 190;
const NEAR_PARTS = new Set(['lod0', 'lod1', 'lod2', 'interior']);
const MID_PARTS = new Set(['lod1', 'lod2']);

export interface FlyoverPrewarmSummary {
  cityNext: { x: number; z: number };
  places: string[];
  assets: string[];
}

/** Prewarms city chunks (via scene.userData.cityNext) and nearby landmark GLBs around the flyover landing point so skipping the intro shows LG-POSCO without pop-in. */
export function prewarmFlyoverDestination(s: Services, spawn: readonly [number, number]): FlyoverPrewarmSummary {
  const hint = { x: spawn[0], z: spawn[1] };
  if (s.scene?.userData) s.scene.userData.cityNext = hint;
  const warmedPlaces: string[] = [], warmedAssets: string[] = [];
  const places = s.places?.all?.() ?? [];
  let entries: readonly { id: string; type: string }[] = [];
  try { entries = s.assets.all(); } catch { entries = []; }
  for (const p of places) {
    const d = Math.hypot(p.center.x - hint.x, p.center.z - hint.z);
    if (d > Math.max(FLYOVER_MID_PLACE_RADIUS, p.preloadRadius)) continue;
    warmedPlaces.push(p.id);
    void Promise.resolve(p.load('exterior')).catch(() => {});
    if (d > FLYOVER_MID_PLACE_RADIUS || entries.length === 0) continue;
    const wanted = d <= FLYOVER_NEAR_PLACE_RADIUS ? NEAR_PARTS : MID_PARTS;
    for (const e of entries) {
      if (e.type !== 'glb') continue;
      const parts = e.id.split(/[./]/);
      if (!parts.includes(p.id) || !parts.some((part) => wanted.has(part))) continue;
      warmedAssets.push(e.id);
      try { void Promise.resolve(s.assets.load(e.id)).catch(() => {}); } catch { /* headless harness has no asset loader */ }
    }
  }
  return { cityNext: hint, places: warmedPlaces, assets: warmedAssets };
}
/** The first five minutes as one sequence. Each step hands over to the next without a screen in between, also after a failure. */
export class Opening {
  stage: Stage | null = null;
  /** Position and target of the camera during the first flight, or null. */ view: { x: number; y: number; z: number; tx: number; ty: number; tz: number } | null = null;
  private readonly kit: Kit;
  private readonly missions: Missions;
  private flight: Point[] | null = null;
  private flyoverHint: { x: number; z: number } | null = null;
  private t = 0;
  private entered = false;
  private ride: EntityId | null = null;
  private bird: EntityId | null = null;
  private waiting = 0;
  constructor(kit: Kit, missions: Missions) { this.kit = kit; this.missions = missions; }

  private get progress() { return this.missions.state('opening'); }
  get running(): boolean { return this.progress.state === 'active'; }
  start(): void { const m = this.progress; if (m.state === 'done') return; m.state = 'active'; this.enter(); }
  private clearFlyoverHint(): void {
    const data = this.kit.s.scene?.userData;
    if (this.flyoverHint && data?.cityNext === this.flyoverHint) delete data.cityNext;
    this.flyoverHint = null;
  }
  reset(): void { this.clearFlyoverHint(); this.stage = null; this.view = null; this.t = 0; this.entered = false; this.ride = null; this.bird = null; this.waiting = 0; this.flight = null; this.from = null; }
  private get step(): OpeningStep | null { return this.kit.content.opening.steps[this.progress.step] ?? null; }
  private enter(): void { this.t = 0; this.entered = false; this.stage = null; this.view = null; this.waiting = 0; }
  private next(): void {
    const { kit } = this, m = this.progress;
    this.clearFlyoverHint();
    // The slip of the last scene must not cover the next one.
    if (this.missions.result) this.missions.dismiss();
    m.step++; this.enter();
    kit.s.events.emit('mission.changed', { id: 'opening', state: this.step ? 'active' : 'completed', step: m.step });
    if (!this.step) {
      m.state = 'done'; m.best = kit.timeS;
      kit.voice.say(kit.content.opening.end);
      kit.voice.toast?.('안암 자유 캠퍼스 개방!', '이제 100학점 졸업 여정이 시작됩니다', 'good', 5);
      if (this.bird !== null) kit.s.entities.despawn(this.bird);
      this.bird = null;
    }
    kit.save();
  }

  tick(dt: number): void {
    const { kit } = this, step = this.step;
    if (!this.running || !step) return;
    this.t += dt;
    const first = !this.entered; this.entered = true;
    const { body, s, voice } = kit, me = body.me();
    switch (step.type) {
      case 'flyover': {
        this.stage ??= emptyStage();
        if (first) {
          s.environment.setClock(step.clock); s.environment.timeScale = 0; s.environment.setWeather('clear', 0);
          body.place(step.spawn[0], step.spawn[1], step.yaw); voice.say(step.lines, true);
          this.flyoverHint = prewarmFlyoverDestination(s, step.spawn).cityNext;
        } else if (this.flyoverHint && s.scene?.userData && s.scene.userData.cityNext !== this.flyoverHint) {
          // Keep destination chunk prewarming alive for the full flyover even if main.ts expires cityNext after NEXT_TICKS.
          s.scene.userData.cityNext = this.flyoverHint;
        }
        this.stage.hint = this.t > 1.2 ? '이동 키를 누르면 바로 9시 출석 레이스로 들어갑니다' : null;
        const u = Math.min(1, this.t / step.seconds);
        this.flight ??= flightPath(step.path, s);
        const f = u * (this.flight.length - 1), i = Math.min(this.flight.length - 2, Math.floor(f)), a = this.flight[i], b = this.flight[i + 1], k = f - i;
        this.view = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, ...aim(glide(step.look, u, s)) };
        // Any step forward ends the flight; nobody has to watch it twice.
        const moved = (['moveForward', 'moveBack', 'moveLeft', 'moveRight', 'jump', 'interact'] as const).some((a) => s.input.value(a) > 0.5);
        if (u >= 1 || (moved && this.t > 0.2)) this.next();
        return;
      }
      case 'say':
        if (first) voice.say(step.lines, true);
        if (this.t >= step.seconds) this.next();
        return;
      case 'goto': {
        this.stage ??= emptyStage();
        const { stage } = this;
        if (first) {
          voice.say(step.lines);
          voice.toast?.(step.vehicle ? '알바 긴급 출동' : '다음 목적지', step.objective, 'info', 3.4);
          if (step.vehicle && step.vehicleAt) { const road = s.world.nearestRoad(step.vehicleAt[0], step.vehicleAt[1], { drivable: true, maxDistance: 20 }); this.ride = body.spawnVehicle(step.vehicle as ArchetypeKey, step.vehicleAt[0], step.vehicleAt[1], road ? yawOf(road.tangent.x, road.tangent.z) : 0); }
        }
        const seated = me.vehicle !== null, need = step.vehicle !== null && !seated, v = need && this.ride !== null ? s.entities.get(this.ride) : null, at = v ? [v.position.x, v.position.z] as const : step.to;
        if (need && !v) { this.ride = null; this.entered = false; return; }
        stage.objective = need ? '세워 둔 스쿠터 타기' : step.objective; stage.hint = need && gapTo(me.position, at) < 6 ? 'E 타기' : need ? '노란 마커의 스쿠터로 다가가 E로 탑승하세요' : step.hint;
        stage.goal = { id: 'opening:goal', kind: 'objective', at, label: need ? '스쿠터' : step.objective, route: true };
        if (!need && gapTo(me.position, step.to) < step.radius && (!seated || body.speed() < 6)) this.next();
        return;
      }
      case 'activity':
        if (first) { this.begin(step, false); return; }
        if (this.waiting > 0 && (this.waiting -= dt) <= 0) { if (step.retry && this.lastFailed) this.begin(step, true); else this.next(); }
        return;
      case 'shadow': {
        if (first) {
          voice.say(step.lines, true);
          voice.toast?.('수상한 그림자', '하늘 위로 거대한 날개가 스쳐 지나갑니다', 'info', 3.6);
          const p = me.position;
          this.bird = s.entities.spawn(EntityKind.Boss, { authority: 'script', archetype: 'eagle', position: { x: p.x + 40, y: p.y + 34, z: p.z + 60 }, yaw: 0, tags: new Set(['mission', 'cutscene']) });
          s.events.emit('crowd.startled', { at: { ...p }, radius: 45 });
          s.sim.startle({ ...p }, 45, 1);
        }
        if (this.bird !== null) s.entities.mutate(this.bird, 'script', (e) => { const dx = step.to[0] - e.position.x, dz = step.to[1] - e.position.z, d = Math.hypot(dx, dz) || 1, v = 26; e.velocity = { x: (dx / d) * v, y: 0, z: (dz / d) * v }; e.position.x += e.velocity.x * dt; e.position.z += e.velocity.z * dt; e.yaw = yawOf(dx, dz); });
        if (this.t >= step.seconds) this.next();
        return;
      }
    }
  }
  private lastFailed = false;
  /** Where a scene without a place of its own began: a new try starts there and not where the activity is on the map. */ private from: { at: readonly [number, number]; yaw: number } | null = null;
  private begin(step: Extract<OpeningStep, { type: 'activity' }>, retry: boolean): void {
    const { missions } = this, base = missions.def(step.id), o = step.override;
    const me = this.kit.body.me(); if (!retry || !this.from) this.from = { at: [me.position.x, me.position.z], yaw: me.yaw };
    if (retry) this.kit.voice.toast?.('바로 재도전!', '방금 감각 그대로 다시 출발합니다', 'info', 2.8);
    missions.begin({ ...base, ...(o.at ? {} : this.from), ...o, params: { ...base.params, ...o.params }, lines: { ...base.lines, ...o.lines } }, {
      story: true, retry, onEnd: (e) => { missions.forgetRetry(); this.lastFailed = e.medal === 'fail'; this.waiting = FAILED_AGAIN_S; },
    });
  }
}
const aim = (p: Point): { tx: number; ty: number; tz: number } => ({ tx: p.x, ty: p.y, tz: p.z });

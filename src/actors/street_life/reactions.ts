import { ARCHETYPES } from '../../contracts/archetypes.ts';
import type { ArchetypeKey } from '../../contracts/archetypes.ts';
import { EntityKind, SIM_INDEX_LIMIT, indexOf } from '../../contracts/entity.ts';
import type { EntityId, EntityState } from '../../contracts/entity.ts';
import type { GameEvents } from '../../contracts/events.ts';
import type { Services } from '../../contracts/loop.ts';
import { yawOf } from '../../contracts/math.ts';
import type { Vec3 } from '../../contracts/math.ts';
import type { BubblePool } from './bubbles.ts';
import { clamp, copyVec3, dist2D, pick, wrapAngle } from './types.ts';
import type { ReactionKind } from './types.ts';

/** Incident reaction radius in metres. */
export const REACTION_RADIUS_M = 22;
/** Minimum collision impulse (kg·m/s) for a major collision reaction. */
export const MAJOR_COLLISION_IMPULSE = 2800;
/** Minimum normalized delta-v (m/s) for lighter vehicles (e.g. scooters) to count as major. */
const MAJOR_COLLISION_DV = 2.5;
/** Minimum honking vehicle speed (m/s) to trigger pedestrian lateral dodge. */
export const HIGH_SPEED_HORN_MPS = 5.5;

const MAX_REACTORS_PER_EVENT = 4;
const MAX_BORROWED_SIM = 6;
const PED_COOLDOWN_S = 7.5;
const AREA_COOLDOWN_S = 3.0;
const AREA_COOLDOWN_RADIUS_M = 10;
const LOOK_DURATION_S = 2.6;
const DODGE_DURATION_S = 0.9;
const DODGE_SPEED_MPS = 3.2;
const HYDRANT_SCAN_TICKS = 6;

const INCIDENT_LINES = [
  '어 괜찮으세요?!',
  '헐 대박',
  '119 불러야 되는 거 아냐?',
  '경비 아저씨!',
] as const;

const HYDRANT_LINES = [
  '헐 대박! 소화전 터졌어!',
  '어 괜찮으세요?! 물벼락이야!',
  '경비 아저씨! 여기 소화전 깨졌어요!',
  '119 불러야 되는 거 아냐?',
] as const;

const HORN_DODGE_LINES = [
  '으악! 비켜요 비켜!',
  '깜짝이야! 너무 빠르잖아요!',
  '어머, 차 조심!',
  '경적 소리 깜짝이야!',
] as const;

interface PendingIncident {
  readonly kind: 'collision' | 'downed' | 'hydrant';
  readonly at: Vec3;
  readonly exclude: EntityId | null;
}

interface PendingHorn {
  readonly vehicle: EntityId;
  readonly at: Vec3;
  readonly pos: Vec3;
  readonly dirX: number;
  readonly dirZ: number;
  readonly speed: number;
}

interface ActiveReaction {
  readonly pedId: EntityId;
  readonly kind: ReactionKind;
  readonly borrowedFromSim: boolean;
  readonly lookAt: Vec3;
  readonly dodgeX: number;
  readonly dodgeZ: number;
  remainingS: number;
}

interface AreaStamp {
  readonly kind: ReactionKind;
  readonly x: number;
  readonly z: number;
  remainingS: number;
}

export interface ReactionSnapshot {
  readonly activeCount: number;
  readonly borrowedCount: number;
  readonly totalTriggered: number;
  readonly active: readonly {
    readonly pedId: EntityId;
    readonly kind: ReactionKind;
    readonly remainingS: number;
    readonly borrowedFromSim: boolean;
  }[];
}

/**
 * Event-driven pedestrian situational reactions:
 * - Major vehicle collisions (`vehicle.collided`)
 * - Entity downed (`entity.downed`)
 * - Broken fire hydrants (`impact.hydrant` pickup entity / `crowd.startled`)
 * - High-speed vehicle horn dodge (`vehicle.honked` when speed >= 5.5 m/s)
 *
 * Uses event subscriptions + bounded spatial queries; takes over sim peds only during `resolve`
 * and always releases them cleanly back to `sim`.
 */
export class PedestrianReactions {
  private readonly s: Services;
  private readonly bubbles: BubblePool;
  private readonly rng: () => number;
  private readonly off: (() => void)[] = [];

  private readonly pendingIncidents: PendingIncident[] = [];
  private readonly pendingHorns: PendingHorn[] = [];
  private readonly active = new Map<EntityId, ActiveReaction>();
  private readonly pedCooldowns = new Map<EntityId, number>();
  private readonly areaStamps: AreaStamp[] = [];
  private readonly seenHydrants = new Set<EntityId>();
  private readonly nearPeds: EntityId[] = [];

  private hydrantScanTick = 0;
  private totalTriggered = 0;

  constructor(s: Services, bubbles: BubblePool, rng: () => number) {
    this.s = s;
    this.bubbles = bubbles;
    this.rng = rng;
  }

  init(): void {
    if (this.off.length > 0) return;
    const { events } = this.s;
    this.off.push(
      events.on('vehicle.collided', (e) => { this.onCollision(e); }),
      events.on('entity.downed', (e) => { this.onDowned(e); }),
      events.on('vehicle.honked', (e) => { this.onHonked(e); }),
      events.on('crowd.startled', (e) => { this.onStartled(e); }),
    );
  }

  get activeCount(): number {
    return this.active.size;
  }

  snapshot(): ReactionSnapshot {
    let borrowedCount = 0;
    const list: ReactionSnapshot['active'][number][] = [];
    for (const r of this.active.values()) {
      if (r.borrowedFromSim) borrowedCount++;
      list.push({ pedId: r.pedId, kind: r.kind, remainingS: r.remainingS, borrowedFromSim: r.borrowedFromSim });
    }
    return {
      activeCount: this.active.size,
      borrowedCount,
      totalTriggered: this.totalTriggered,
      active: list,
    };
  }

  private onCollision(e: Readonly<GameEvents['vehicle.collided']>): void {
    if (this.s.hud.screen !== 'playing') return;
    const v = this.s.entities.get(e.vehicle);
    const mass = v && Object.hasOwn(ARCHETYPES, v.archetype)
      ? ARCHETYPES[v.archetype as ArchetypeKey].massKg
      : 1500;
    const major = e.impulse >= MAJOR_COLLISION_IMPULSE || (mass > 0 && e.impulse / mass >= MAJOR_COLLISION_DV);
    if (!major) return;
    this.pendingIncidents.push({ kind: 'collision', at: copyVec3(e.at), exclude: e.vehicle });
  }

  private onDowned(e: Readonly<GameEvents['entity.downed']>): void {
    if (this.s.hud.screen !== 'playing') return;
    const ent = this.s.entities.get(e.id);
    if (!ent) return;
    this.pendingIncidents.push({ kind: 'downed', at: copyVec3(ent.position), exclude: e.id });
  }

  private onHonked(e: Readonly<GameEvents['vehicle.honked']>): void {
    if (this.s.hud.screen !== 'playing') return;
    const v = this.s.entities.get(e.vehicle);
    if (!v) return;
    const speed = Math.hypot(v.velocity.x, v.velocity.z);
    if (speed < HIGH_SPEED_HORN_MPS) return;
    this.pendingHorns.push({
      vehicle: e.vehicle,
      at: copyVec3(e.at),
      pos: copyVec3(v.position),
      dirX: v.velocity.x / speed,
      dirZ: v.velocity.z / speed,
      speed,
    });
  }

  private onStartled(e: Readonly<GameEvents['crowd.startled']>): void {
    if (this.s.hud.screen !== 'playing') return;
    for (const p of this.s.entities.all(EntityKind.Pickup)) {
      if (this.seenHydrants.has(p.id)) continue;
      if (p.archetype !== 'impact.hydrant' && !p.tags.has('hydrant_broken')) continue;
      if (dist2D(p.position.x, p.position.z, e.at.x, e.at.z) <= 4.5) {
        this.seenHydrants.add(p.id);
        this.pendingIncidents.push({ kind: 'hydrant', at: copyVec3(p.position), exclude: p.id });
      }
    }
  }

  private scanHydrants(): void {
    for (const id of [...this.seenHydrants]) {
      if (!this.s.entities.get(id)) this.seenHydrants.delete(id);
    }
    for (const p of this.s.entities.all(EntityKind.Pickup)) {
      if (this.seenHydrants.has(p.id)) continue;
      if (p.archetype !== 'impact.hydrant' && !p.tags.has('hydrant_broken')) continue;
      this.seenHydrants.add(p.id);
      this.pendingIncidents.push({ kind: 'hydrant', at: copyVec3(p.position), exclude: p.id });
    }
  }

  private isAreaOnCooldown(kind: ReactionKind, x: number, z: number): boolean {
    for (const a of this.areaStamps) {
      if (a.kind === kind && dist2D(a.x, a.z, x, z) <= AREA_COOLDOWN_RADIUS_M) return true;
    }
    return false;
  }

  private borrowedCount(): number {
    let n = 0;
    for (const r of this.active.values()) if (r.borrowedFromSim) n++;
    return n;
  }

  private borrowIfNeeded(e: Readonly<EntityState>): { ok: boolean; borrowedFromSim: boolean } {
    if (e.authority === 'script') {
      return { ok: true, borrowedFromSim: false };
    }
    if (e.authority === 'sim' && indexOf(e.id) < SIM_INDEX_LIMIT && this.borrowedCount() < MAX_BORROWED_SIM) {
      try {
        this.s.sim.takeover(e.id);
        this.s.entities.setAuthority(e.id, 'script');
        return { ok: true, borrowedFromSim: true };
      } catch {
        return { ok: false, borrowedFromSim: false };
      }
    }
    return { ok: false, borrowedFromSim: false };
  }

  private releaseReaction(r: ActiveReaction): void {
    this.active.delete(r.pedId);
    if (r.borrowedFromSim) {
      const e = this.s.entities.get(r.pedId);
      if (e) {
        this.s.entities.setAuthority(r.pedId, 'sim');
        try {
          this.s.sim.release(r.pedId);
        } catch {
          // Sim may have already despawned or reset the agent.
        }
      }
    }
  }

  private processIncident(inc: PendingIncident): void {
    if (inc.kind === 'collision' && this.isAreaOnCooldown('collision', inc.at.x, inc.at.z)) return;
    this.areaStamps.push({ kind: inc.kind, x: inc.at.x, z: inc.at.z, remainingS: AREA_COOLDOWN_S });

    this.s.entities.query(inc.at.x, inc.at.z, REACTION_RADIUS_M, [EntityKind.Ped], this.nearPeds);
    const lines = inc.kind === 'hydrant' ? HYDRANT_LINES : INCIDENT_LINES;
    let reacted = 0;

    for (let i = 0; i < this.nearPeds.length && reacted < MAX_REACTORS_PER_EVENT; i++) {
      const id = this.nearPeds[i]!;
      if (id === inc.exclude || this.active.has(id) || this.pedCooldowns.has(id)) continue;
      const e = this.s.entities.get(id);
      if (!e || e.downedS > 0 || e.tags.has('mission') || e.tags.has('event')) continue;

      const claim = this.borrowIfNeeded(e);
      if (claim.ok) {
        this.active.set(id, {
          pedId: id,
          kind: inc.kind,
          borrowedFromSim: claim.borrowedFromSim,
          lookAt: copyVec3(inc.at),
          dodgeX: 0,
          dodgeZ: 0,
          remainingS: LOOK_DURATION_S,
        });
      }
      this.pedCooldowns.set(id, PED_COOLDOWN_S);
      this.totalTriggered++;
      const text = lines[(this.totalTriggered + i) % lines.length]!;
      this.bubbles.show(`react:${id}`, id, '행인', text, 2.7, 'reaction', 1.95);
      reacted++;
    }
  }

  private processHorn(horn: PendingHorn): void {
    this.s.entities.query(horn.at.x, horn.at.z, REACTION_RADIUS_M, [EntityKind.Ped], this.nearPeds);
    let dodged = 0;

    for (let i = 0; i < this.nearPeds.length && dodged < MAX_REACTORS_PER_EVENT; i++) {
      const id = this.nearPeds[i]!;
      const e = this.s.entities.get(id);
      if (!e || e.downedS > 0 || e.tags.has('mission') || e.tags.has('event')) continue;

      const existing = this.active.get(id);
      if (existing && existing.kind === 'horn_dodge') continue;

      const rx = e.position.x - horn.pos.x;
      const rz = e.position.z - horn.pos.z;
      const ahead = rx * horn.dirX + rz * horn.dirZ;
      const lateral = rx * -horn.dirZ + rz * horn.dirX;
      if (ahead < -2 || ahead > 22 || Math.abs(lateral) > 6.5) continue;

      const sideSign = lateral >= 0 ? 1 : -1;
      const dodgeX = -horn.dirZ * sideSign;
      const dodgeZ = horn.dirX * sideSign;

      let borrowedFromSim = false;
      if (existing) {
        borrowedFromSim = existing.borrowedFromSim;
      } else {
        const claim = this.borrowIfNeeded(e);
        if (!claim.ok) continue;
        borrowedFromSim = claim.borrowedFromSim;
      }

      this.active.set(id, {
        pedId: id,
        kind: 'horn_dodge',
        borrowedFromSim,
        lookAt: copyVec3(horn.pos),
        dodgeX,
        dodgeZ,
        remainingS: DODGE_DURATION_S,
      });
      this.pedCooldowns.set(id, Math.max(this.pedCooldowns.get(id) ?? 0, 3.0));
      this.totalTriggered++;
      this.bubbles.show(`react:${id}`, id, '행인', pick(HORN_DODGE_LINES, this.rng), 2.2, 'reaction', 1.95);
      dodged++;
    }
  }

  /** Phase 'script': update turning & sidestepping of currently reacting peds, and scan hydrants at 10 Hz. */
  tick(dt: number): void {
    if (this.s.hud.screen !== 'playing') return;

    for (const [id, left] of this.pedCooldowns) {
      if (left <= dt) this.pedCooldowns.delete(id);
      else this.pedCooldowns.set(id, left - dt);
    }
    for (let i = this.areaStamps.length - 1; i >= 0; i--) {
      this.areaStamps[i]!.remainingS -= dt;
      if (this.areaStamps[i]!.remainingS <= 0) this.areaStamps.splice(i, 1);
    }

    if (this.hydrantScanTick-- <= 0) {
      this.hydrantScanTick = HYDRANT_SCAN_TICKS - 1;
      this.scanHydrants();
    }

    for (const r of this.active.values()) {
      r.remainingS -= dt;
      const e = this.s.entities.get(r.pedId);
      if (!e || e.authority !== 'script' || e.downedS > 0) {
        r.remainingS = 0;
        continue;
      }

      if (r.kind === 'horn_dodge') {
        const step = DODGE_SPEED_MPS * dt;
        const cx = e.position.x + r.dodgeX * step;
        const cz = e.position.z + r.dodgeZ * step;
        let nx = e.position.x;
        let ny = e.position.y;
        let nz = e.position.z;
        let vx = 0;
        let vz = 0;
        if (!this.s.world.buildingAt(cx, cz)) {
          const g = this.s.world.ground(cx, cz, e.position.y + 0.5);
          if (g && Math.abs(g.y - e.position.y) < 0.85) {
            nx = cx;
            ny = g.y;
            nz = cz;
            vx = r.dodgeX * DODGE_SPEED_MPS;
            vz = r.dodgeZ * DODGE_SPEED_MPS;
          }
        }
        const wantYaw = yawOf(r.dodgeX, r.dodgeZ);
        const turn = wrapAngle(wantYaw - e.yaw);
        this.s.entities.mutate(r.pedId, 'script', (q) => {
          q.position.x = nx;
          q.position.y = ny;
          q.position.z = nz;
          q.velocity.x = vx;
          q.velocity.y = 0;
          q.velocity.z = vz;
          q.yaw += clamp(turn, -10 * dt, 10 * dt);
        });
      } else {
        // Turn toward incident site and hold position.
        const wantYaw = yawOf(r.lookAt.x - e.position.x, r.lookAt.z - e.position.z);
        const turn = wrapAngle(wantYaw - e.yaw);
        this.s.entities.mutate(r.pedId, 'script', (q) => {
          q.velocity.x = 0;
          q.velocity.y = 0;
          q.velocity.z = 0;
          q.yaw += clamp(turn, -9 * dt, 9 * dt);
        });
      }
    }
  }

  /** Phase 'resolve': hand over sim peds safely for queued incidents/horns and release expired reactions. */
  resolve(): void {
    if (this.s.hud.screen !== 'playing') return;

    for (const r of [...this.active.values()]) {
      if (r.remainingS <= 0) {
        this.releaseReaction(r);
      }
    }

    for (const inc of this.pendingIncidents.splice(0)) {
      this.processIncident(inc);
    }
    for (const horn of this.pendingHorns.splice(0)) {
      this.processHorn(horn);
    }
  }

  reset(): void {
    for (const r of [...this.active.values()]) {
      this.releaseReaction(r);
    }
    this.active.clear();
    this.pendingIncidents.length = 0;
    this.pendingHorns.length = 0;
    this.pedCooldowns.clear();
    this.areaStamps.length = 0;
    this.seenHydrants.clear();
    this.hydrantScanTick = 0;
    this.totalTriggered = 0;
  }

  dispose(): void {
    this.reset();
    for (const unsub of this.off) unsub();
    this.off.length = 0;
  }
}

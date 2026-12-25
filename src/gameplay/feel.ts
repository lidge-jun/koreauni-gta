import { ARCHETYPES } from '../contracts/archetypes.ts';
import type { ArchetypeKey } from '../contracts/archetypes.ts';
import { EntityKind } from '../contracts/entity.ts';
import type { EntityId, EntityState } from '../contracts/entity.ts';
import type { Services } from '../contracts/loop.ts';

const KINDS = [EntityKind.Ped, EntityKind.Pursuer, EntityKind.Vehicle] as const;
const GAP = { foot: 0.75, vehicle: 1.5 } as const, REPEAT = 180;
/** Watches what the body goes through: acceleration, near misses and bumps into people. */
export class Feel {
  /** m/s^2, smoothed over 0.12 s; side is positive to the right. */ ahead = 0; side = 0;
  /** This tick only. */ readonly misses: { id: EntityId; gap: number; kind: EntityKind }[] = [];
  readonly bumps: { id: EntityId; speed: number }[] = [];
  private readonly s: Services;
  private last: { x: number; z: number } | null = null;
  private body: EntityId | null = null;
  private readonly near = new Map<EntityId, { gap: number; along: number; seen: number }>();
  private readonly done = new Map<EntityId, number>();
  private readonly found: EntityId[] = [];
  constructor(s: Services) { this.s = s; }
  reset(): void { this.last = null; this.ahead = 0; this.side = 0; this.near.clear(); this.done.clear(); }

  /** Phase 'resolve', after every body has moved. */
  tick(me: Readonly<EntityState>, tick: number, dt: number): void {
    this.misses.length = 0; this.bumps.length = 0;
    const own = me.vehicle ?? me.id, v = me.velocity;
    if (this.body !== own) { this.body = own; this.last = null; this.near.clear(); }
    const k = 1 - Math.exp(-dt / 0.12), ax = this.last ? (v.x - this.last.x) / dt : 0, az = this.last ? (v.z - this.last.z) / dt : 0;
    const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
    this.ahead += (ax * fx + az * fz - this.ahead) * k; this.side += (-ax * fz + az * fx - this.side) * k;
    this.last = { x: v.x, z: v.z };

    const speed = Math.hypot(v.x, v.z), riding = me.vehicle !== null && this.s.physics.vehicle(me.vehicle) !== null, limit = riding ? GAP.vehicle : GAP.foot;
    if (speed < 1) { this.near.clear(); return; }
    const [length, width] = riding ? ARCHETYPES[this.s.entities.get(own)!.archetype as ArchetypeKey].size : [0.56, 0.56];
    this.s.entities.query(me.position.x, me.position.z, 9, KINDS, this.found);
    const dx = v.x / speed, dz = v.z / speed;
    for (const id of this.found) {
      if (id === own) continue;
      const o = this.s.entities.get(id)!, size = ARCHETYPES[o.archetype as ArchetypeKey]?.size;
      if (!size || o.downedS > 0 || Math.abs(o.position.y - me.position.y) > 2) continue;
      const rx = o.position.x - me.position.x, rz = o.position.z - me.position.z, along = rx * dx + rz * dz, across = Math.abs(-rx * dz + rz * dx);
      const radius = o.kind === EntityKind.Vehicle ? size[1] / 2 : 0.25, gap = Math.hypot(Math.max(0, Math.abs(along) - length / 2 - (o.kind === EntityKind.Vehicle ? size[0] / 2 : 0.25)), Math.max(0, across - width / 2 - radius));
      if (gap < 0.13 && !riding && o.kind !== EntityKind.Vehicle && along > 0 && (this.done.get(id) ?? -REPEAT) + 40 < tick) { this.done.set(id, tick); this.near.delete(id); this.bumps.push({ id, speed }); continue; }
      const before = this.near.get(id);
      // Passed: it was ahead and is now behind, and the closest gap was small but never zero.
      if (before && before.along > 0 && along <= 0) {
        const least = Math.min(before.gap, gap);
        if (least < limit && least > 0.02 && (this.done.get(id) ?? -REPEAT) + REPEAT < tick) { this.done.set(id, tick); this.misses.push({ id, gap: least, kind: o.kind }); }
        this.near.delete(id);
      } else if (along > 0) this.near.set(id, { gap: Math.min(before?.gap ?? Infinity, gap), along, seen: tick });
    }
    for (const [id, n] of this.near) if (n.seen < tick - 30) this.near.delete(id);
    if (tick % 600 === 0) for (const [id, t] of this.done) if (tick - t > REPEAT) this.done.delete(id);
  }
}

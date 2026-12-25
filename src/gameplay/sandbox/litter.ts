import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId } from '../../contracts/entity.ts';
import type { ColliderSpec } from '../../contracts/physics.ts';
import type { LitterType } from '../content.ts';
import { gapTo } from '../kit.ts';
import type { Kit } from '../kit.ts';

const COMES = 85, GOES = 130, MOVED = 1.2;
export const LITTER: Readonly<Record<LitterType, { half: { x: number; y: number; z: number }; massKg: number }>> = {
  cone: { half: { x: 0.19, y: 0.35, z: 0.19 }, massKg: 3 }, sign: { half: { x: 0.3, y: 0.48, z: 0.24 }, massKg: 8 }, box: { half: { x: 0.23, y: 0.19, z: 0.2 }, massKg: 4 },
};
/** Cones, menu boards and delivery boxes that fly when something hits them. They stand again once the player has been away. */
export class Litter {
  readonly items: { type: LitterType; at: readonly [number, number]; id: EntityId | null; hit: boolean }[];
  private readonly kit: Kit;
  constructor(kit: Kit) { this.kit = kit; this.items = kit.content.map.litter.map((q) => ({ ...q, id: null, hit: false })); }
  reset(): void { for (const q of this.items) this.take(q); }
  tick(tick: number): void {
    if (tick % 15 !== 0) return;
    const { s, body } = this.kit, me = body.me().position;
    for (const q of this.items) {
      const e = q.id === null ? null : s.entities.get(q.id), away = gapTo(me, q.at);
      if (!e) { q.id = null; if (away < COMES && away > (q.hit ? 45 : 3)) this.put(q); continue; }
      if (away > GOES || (q.hit && away > 45 && Math.hypot(e.position.x - me.x, e.position.z - me.z) > 45)) this.take(q);
    }
  }
  private put(q: Litter['items'][number]): void {
    const { s } = this.kit, g = s.world.ground(q.at[0], q.at[1]), { half, massKg } = LITTER[q.type]; if (!g) return;
    const spec: ColliderSpec = { shape: 'box', half: { ...half } }, position = { x: q.at[0], y: g.y + half.y + 0.02, z: q.at[1] }, yaw = (q.at[0] * 7.3 + q.at[1] * 3.1) % 6.28;
    // A pickup, because the simulation refuses to run next to a prop that ARCHETYPES does not know.
    q.id = s.entities.spawn(EntityKind.Pickup, { authority: 'physics', archetype: `litter.${q.type}`, position, yaw, tags: new Set(['litter']) }); q.hit = false;
    s.physics.addDynamic(q.id, spec, position, massKg, 'dirt');
  }
  private take(q: Litter['items'][number]): void { if (q.id !== null && this.kit.s.entities.get(q.id)) { this.kit.s.physics.remove(q.id); this.kit.s.entities.despawn(q.id); } q.id = null; }
  /** True the first time a vehicle sends this thing flying. */
  struck(id: EntityId): boolean {
    const q = this.items.find((x) => x.id === id); if (!q || q.hit) return false;
    const e = this.kit.s.entities.get(id); if (!e) return false;
    q.hit = Math.hypot(e.velocity.x, e.velocity.z) > 2 || gapTo(e.position, q.at) > MOVED; return q.hit;
  }
}

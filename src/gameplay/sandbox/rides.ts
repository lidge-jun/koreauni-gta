import type { EntityId } from '../../contracts/entity.ts';
import { gapTo } from '../kit.ts';
import type { Kit } from '../kit.ts';

const COMES = 110, GOES = 170;
/** Vehicles that stand around the campus. Kickboards are shared; scooters and carts belong to somebody. */
export class Rides {
  private readonly kit: Kit; private readonly parked = new Map<string, EntityId>();
  constructor(kit: Kit) { this.kit = kit; }
  reset(): void { for (const id of this.parked.values()) this.kit.body.removeVehicle(id); this.parked.clear(); }
  tick(tick: number, free: boolean): void {
    if (tick % 20 !== 0) return;
    const { body, s, content } = this.kit, me = body.me();
    for (const r of content.map.rides) {
      const id = this.parked.get(r.id), e = id === undefined ? null : s.entities.get(id);
      if (!e) {
        this.parked.delete(r.id); const d = gapTo(me.position, r.at); if (!free || d > COMES || d < 4) continue;
        const road = s.world.nearestRoad(r.at[0], r.at[1], { maxDistance: 40 }), yaw = road ? Math.atan2(-road.tangent.x, -road.tangent.z) : 0;
        this.parked.set(r.id, body.spawnVehicle(r.type, r.at[0], r.at[1], yaw, r.type === 'kickboard' ? ['own', 'shared'] : ['parked']));
      } else if (me.vehicle !== e.id && gapTo(me.position, [e.position.x, e.position.z]) > GOES) { body.removeVehicle(e.id); this.parked.delete(r.id); }
    }
  }
}

import type { EntityId } from '../contracts/entity.ts';
import type { PhysicsPort } from '../contracts/physics.ts';
import type { Visual } from './agents.ts';
import type { PersonState } from './person.ts';

/** People farther away than this stand where the simulation puts them, metres. */
const RANGE = 45;
/** Higher or lower than this is a bench or a hole and not the pavement somebody walks on. */
const MOST = 0.32;
/**
 * The simulation walks on the bare terrain; the city lays pavements with kerbs on top of it. Somebody close to the camera therefore
 * asks the physics now and then where the ground really is, and steps up or down to it.
 */
export class Footing {
  private readonly s: { readonly physics: Pick<PhysicsPort, 'raycast'> }; private readonly from = { x: 0, y: 0, z: 0 }; private readonly down = { x: 0, y: -1, z: 0 };
  /** s: the services themselves, because the physics port is exchanged while the modules start. */
  constructor(s: { readonly physics: Pick<PhysicsPort, 'raycast'> }) { this.s = s; }
  /** Metres to add to the height of a walking person. */
  lift(p: PersonState, v: Visual, dt: number): number {
    if (!v.fromSim) {
      // Returning to the simulation must sample the new pavement immediately.
      p.groundTo = p.groundIn = 0;
    }
    else if (v.distance < RANGE && (p.groundIn -= dt) <= 0) {
      const o = this.from, ahead = Math.min(0.12, v.speed * 0.08); o.x = v.x - Math.sin(v.yaw) * ahead; o.y = v.y + 0.55; o.z = v.z - Math.cos(v.yaw) * ahead; p.groundIn = v.distance < 15 ? 0.12 : 0.3;
      const hit = this.s.physics.raycast(o, this.down, 0.55 + MOST, v.id as EntityId);
      // Another person, a car or a wall in the way says nothing about the ground.
      if (hit && hit.entity === null && hit.normal.y > 0.6 && Math.abs(hit.point.y - v.y) <= MOST) { p.groundTo = hit.point.y - v.y; if (!p.grounded) { p.ground = p.groundTo; p.grounded = true; } }
    }
    // Limit a transition between opposite kerbs even after a long sampling interval.
    const delta = (p.groundTo - p.ground) * (1 - Math.exp(-dt / 0.07));
    p.ground += Math.max(-2.2 * dt, Math.min(2.2 * dt, delta));
    return p.ground;
  }
}

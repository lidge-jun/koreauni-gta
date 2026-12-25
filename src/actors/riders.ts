import { Vector3 } from 'three/webgpu';
import type { Crowd, Placed } from './crowd.ts';
import type { Visual } from './agents.ts';
import type { Frustum } from './lod.ts';
import { SEATS } from './moves.ts';
import type { PersonState } from './person.ts';
import type { CarState, Traffic } from './traffic.ts';

/** How somebody sits in or on an archetype, and up to which distance that can be made out, metres. */
const HOW: Readonly<Record<string, { move: keyof typeof SEATS; far: number; key: string }>> = {
  scooter: { move: 'ride', far: 160, key: 'studentA' }, kickboard: { move: 'stand', far: 160, key: 'studentC' }, resurfacer: { move: 'drive', far: 60, key: 'shopkeeper' }, patrolCart: { move: 'drive', far: 90, key: 'assistant' },
  bus: { move: 'drive', far: 40, key: 'shopkeeper' }, shuttle: { move: 'drive', far: 40, key: 'shopkeeper' },
};
const CAR = { move: 'drive', far: 34, key: 'resident' } as const;
export const seatOf = (key: string): { move: keyof typeof SEATS; far: number; key: string } => HOW[key] ?? CAR;
/** Drivers of vehicles that nobody important drives. They are ordinary people of the crowd, held at a seat. */
export class Riders {
  private readonly crowd: Crowd; private readonly traffic: Traffic;
  private readonly people = new Map<Visual, PersonState>();
  private readonly at = new Vector3(); private readonly p = new Vector3();
  private readonly placed: Placed = { state: null as unknown as PersonState, key: '', seed: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, distance: 0, show: true };
  constructor(crowd: Crowd, traffic: Traffic) { this.crowd = crowd; this.traffic = traffic; }
  place(v: Visual, c: CarState, occupied: boolean, rain: number, dt: number, frustum: Frustum, scale: number, eye: { x: number; y: number; z: number; speed: number }): void {
    if (v.key === 'tiger' || v.key === 'eagle' || v.key === 'drone' || v.key === 'officeChair') return;
    const how = seatOf(v.key), old = this.people.get(v); if (!occupied || v.distance > how.far * scale) { if (old) { this.crowd.release(old); this.people.delete(v); } return; }
    let st = old; if (!st) { st = this.crowd.create(v.seed2, v.seed); st.seat = how.move; st.move = st.from = how.move; this.people.set(v, st); }
    seatPoint(c, how.move, this.p); this.traffic.toWorld(v, c, this.p, this.at); const a = this.placed; a.state = st; a.key = how.key; a.seed = v.seed2; a.x = this.at.x; a.y = this.at.y; a.z = this.at.z; a.yaw = v.yaw; a.pitch = v.pitch + c.dive; a.roll = v.roll + c.sway; a.distance = v.distance;
    this.crowd.place(a, v, rain, dt, frustum, scale, eye);
  }
  leave(v: Visual): void { const p = this.people.get(v); if (p) { this.crowd.release(p); this.people.delete(v); } }
}
/** Where the origin of a seated body goes in the frame of the vehicle, so that its hips meet the seat. */
export function seatPoint(c: CarState, move: keyof typeof SEATS, out: Vector3): Vector3 {
  const s = SEATS[move], seat = c.kit!.model.seat; if (seat) return out.set(seat.x, seat.y + 0.085 - s.hip[0], seat.z + s.hip[1]); return move === 'drive' ? out.set(-0.38, 0.49 + 0.085 - s.hip[0], 0.2 + s.hip[1]) : out.set(0, 0, 0);
}

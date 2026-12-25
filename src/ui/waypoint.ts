import type { Services } from '../contracts/loop.ts';
import type { Vec3 } from '../contracts/math.ts';

export interface Waypoint { x: number; z: number; label: string }
/** Index of the route point the player should head for next. Points already passed are skipped. */
export function ahead(route: readonly Vec3[], x: number, z: number, from = 0): number {
  let best = from, near = Infinity;
  for (let i = Math.max(0, from - 1); i + 1 < route.length && i < from + 12; i++) {
    const a = route[i], b = route[i + 1], dx = b.x - a.x, dz = b.z - a.z, t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
    if (d < near - 0.01) { near = d; best = i + 1; }
  }
  return best;
}
export const offRoute = (route: readonly Vec3[], x: number, z: number, next: number): number => {
  const a = route[Math.max(0, next - 1)], b = route[Math.min(route.length - 1, next)]; if (!a || !b) return Infinity;
  const dx = b.x - a.x, dz = b.z - a.z, t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
};

/** The player's own destination. Missions keep their route in HudState; this one is drawn when they have none. */
export class Guide {
  target: Waypoint | null = null; route: readonly Vec3[] | null = null; next = 0; version = 0;
  readonly #s: Services; #mode: 'walk' | 'drive' = 'walk'; #wait = 0;
  constructor(s: Services) { this.#s = s; }
  set(w: Waypoint | null): void { this.target = w; this.route = null; this.next = 0; this.version++; this.#wait = 0; if (w) this.#find(); }
  #find(): void {
    const p = this.#s.entities.get(this.#s.entities.playerId); if (!p || !this.target) return;
    const v = p.vehicle === null ? null : this.#s.entities.get(p.vehicle); this.#mode = v && v.archetype !== 'tiger' ? 'drive' : 'walk';
    this.route = this.#s.world.route(p.position, { x: this.target.x, y: 0, z: this.target.z }, this.#mode); this.next = 0; this.version++; this.#wait = 3;
  }
  /** Called a few times a second. Returns true on arrival. */
  update(x: number, z: number, driving: boolean, dt: number): boolean {
    if (!this.target) return false; this.#wait -= dt;
    if (Math.hypot(this.target.x - x, this.target.z - z) < (driving ? 14 : 6)) { this.set(null); return true; }
    if (this.route) this.next = ahead(this.route, x, z, this.next);
    if (this.#wait <= 0 && (driving !== (this.#mode === 'drive') || !this.route || offRoute(this.route, x, z, this.next) > 28)) this.#find();
    return false;
  }
}

import type { EntityState } from '../../contracts/entity.ts';
import type { InputPort } from '../../contracts/input.ts';

export type Recovery = 'void' | 'stuck' | 'inverted';

export function attempting(input: InputPort, driving: boolean): boolean {
  if (driving) return input.value('throttle') > 0.35 && input.value('brake') < 0.1 && input.value('handbrake') < 0.1;
  const f = input.value('moveForward') - input.value('moveBack');
  const r = input.value('moveRight') - input.value('moveLeft');
  return f * f + r * r > 0.16;
}

/** Fixed-tick time, independent of rendering. Measure progress from an anchor,
 * so even a slow crawl or a car rolling sideways breaks the stall. */
export class Detector {
  private x = 0;
  private z = 0;
  private elapsed = 0;
  private inverted = false;
  private cooldown = 0;

  reset(delay = 0): void {
    this.elapsed = 0;
    this.cooldown = delay;
  }

  step(e: Readonly<EntityState>, dt: number, intent: boolean, inverted: boolean, lost: boolean): Recovery | null {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (lost) return 'void'; // Never leave a second fall to the stall timer.
    const p = e.position;
    if (this.cooldown > 0 || (!intent && !inverted) || Math.abs(e.velocity.y) > 0.6) {
      this.elapsed = 0;
      return null;
    }
    if (!this.elapsed || inverted !== this.inverted || (p.x - this.x) ** 2 + (p.z - this.z) ** 2 > 0.35 ** 2) {
      this.elapsed = 0;
      this.x = p.x;
      this.z = p.z;
      this.inverted = inverted;
    }
    this.elapsed += dt;
    if (this.elapsed < (inverted ? 2.5 : 4)) return null;
    this.elapsed = 0;
    return inverted ? 'inverted' : 'stuck';
  }
}

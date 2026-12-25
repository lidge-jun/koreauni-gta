import type { EntityId } from '../../contracts/entity.ts';
import type { GameEvents } from '../../contracts/events.ts';
import type { FrameCtx } from '../../contracts/loop.ts';
import { joltOf } from '../combat.ts';
import type { Interactable, Kit, Marker } from '../kit.ts';
import { Cats } from './cats.ts';
import { COFFEE_S, Eats } from './eats.ts';
import { Fx } from './fx.ts';
import { Interiors } from './interiors.ts';
import { Litter } from './litter.ts';
import { Reactions } from './reactions.ts';
import { Rides } from './rides.ts';
import { Stunts } from './stunts.ts';
import { Traps } from './traps.ts';
import { StreetView } from './view.ts';

const won = (n: number): string => `${n.toLocaleString('ko-KR')}원`;
/** Small things to do anywhere, at any time, without a start marker. */
export class Sandbox {
  readonly eats: Eats; readonly stunts: Stunts; readonly traps: Traps; readonly litter: Litter; readonly cats: Cats; readonly rides: Rides; readonly reactions: Reactions; readonly fx: Fx; readonly inside: Interiors;
  private readonly kit: Kit; private readonly view: StreetView; private readonly hits: EntityId[] = [];
  constructor(kit: Kit) { this.kit = kit; this.eats = new Eats(kit, won); this.stunts = new Stunts(kit, won); this.traps = new Traps(kit, won); this.litter = new Litter(kit); this.cats = new Cats(kit, won); this.rides = new Rides(kit); this.reactions = new Reactions(kit); this.fx = new Fx(kit, () => this.reactions.wrecks.keys()); this.view = new StreetView(kit, this.litter, this.cats); this.inside = new Interiors(kit, this.eats, won); }
  reset(): void { this.eats.reset(); this.stunts.reset(); this.traps.reset(); this.litter.reset(); this.cats.reset(); this.rides.reset(); this.reactions.reset(); this.fx.reset(); this.inside.reset(); this.hits.length = 0; }
  dispose(): void { this.reactions.dispose(); this.fx.dispose(); this.view.dispose(); this.inside.dispose(); }
  tick(tick: number, dt: number, free: boolean): void { this.eats.tick(dt, free); this.traps.tick(free); this.litter.tick(tick); this.cats.tick(dt); this.rides.tick(tick, free); this.reactions.tick(dt); this.inside.tick(tick, dt, free); }
  /** on: tricks are noticed; free: they are also paid. */
  resolve(dt: number, on: boolean, free: boolean): void { for (const id of this.hits.splice(0)) if (this.litter.struck(id) && on) this.stunts.smash(); this.stunts.resolve(dt, on, free); this.reactions.resolve(); }
  frame(c: FrameCtx): void { this.view.frame(c); this.fx.frame(c); this.inside.frame(c); }
  offers(): { markers: Marker[]; actions: Interactable[] } { const a = this.eats.offers(), b = this.cats.offers(), c = this.inside.offers(); return { markers: [...a.markers, ...b.markers, ...c.markers], actions: [...a.actions, ...b.actions, ...c.actions] }; }
  collided(e: Readonly<GameEvents['vehicle.collided']>): void {
    this.reactions.collided(e);
    const v = this.kit.s.entities.get(e.vehicle); if (!v || this.kit.body.me().vehicle !== e.vehicle) return;
    if (e.other !== null && this.kit.s.entities.get(e.other)?.tags.has('litter')) { this.hits.push(e.other); return; }
    if (joltOf(e.impulse, v.archetype) > 2.5) this.stunts.crash();
  }
  /** Shown while nothing else needs the bar. */
  get gauge(): { label: string; value: number; goodWhenHigh: boolean } | null {
    const g = this.stunts.gauge; if (g !== null) return { label: `콤보 ×${this.stunts.chain}`, value: g, goodWhenHigh: true };
    const i = this.inside.gauge; if (i !== null) return i;
    if (this.eats.coffeeS > 0) return { label: `카페인 ${Math.ceil(this.eats.coffeeS)}초`, value: this.eats.coffeeS / COFFEE_S, goodWhenHigh: true };
    return null;
  }
}

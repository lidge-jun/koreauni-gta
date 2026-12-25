import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId } from '../../contracts/entity.ts';
import { yawOf } from '../../contracts/math.ts';
import type { StreetCat } from '../content.ts';
import { gapTo, pick } from '../kit.ts';
import type { Interactable, Kit, Marker } from '../kit.ts';

const COMES = 80, GOES = 110, SHY = 4.5, LOUD = 5, RUN = 4.6, SNACK = 500, FRIEND = 3, BEST = 6;
interface Cat { readonly def: StreetCat; id: EntityId | null; fleeS: number; calmS: number; /** seconds of being stroked left, for the picture */ happyS: number }
/** Street cats. They run from people who run, and remember who was gentle. */
export class Cats {
  readonly list: Cat[]; private readonly kit: Kit; private readonly money: (n: number) => string;
  constructor(kit: Kit, money: (n: number) => string) { this.kit = kit; this.money = money; this.list = kit.content.map.cats.map((def) => ({ def, id: null, fleeS: 0, calmS: 0, happyS: 0 })); }
  reset(): void { for (const c of this.list) { this.drop(c); c.fleeS = c.calmS = c.happyS = 0; } }
  private drop(c: Cat): void { if (c.id !== null && this.kit.s.entities.get(c.id)) this.kit.s.entities.despawn(c.id); c.id = null; }
  private today(): number { return (this.kit.g.progress.day ?? 0) + 1; }
  love(c: Cat): number { return this.kit.g.progress[`cat.${c.def.id}`] ?? 0; }

  tick(dt: number): void {
    const { s, body } = this.kit, me = body.me(), loud = body.speed() > LOUD;
    for (const c of this.list) {
      const away = gapTo(me.position, c.def.at);
      if (c.id === null || !s.entities.get(c.id)) {
        c.id = null; const g = away < COMES ? s.world.ground(c.def.at[0], c.def.at[1]) : null;
        // Like every thing without an entry in ARCHETYPES a cat is a pickup: the simulation refuses to run next to a body it cannot measure.
        if (g) c.id = s.entities.spawn(EntityKind.Pickup, { authority: 'script', archetype: 'street-cat', position: { x: c.def.at[0], y: g.y, z: c.def.at[1] }, yaw: (c.def.at[0] * 1.7) % 6.28, tags: new Set(['cat', `name:${c.def.name}`]) });
        continue;
      }
      if (away > GOES) { this.drop(c); continue; }
      const e = s.entities.get(c.id)!, dx = e.position.x - me.position.x, dz = e.position.z - me.position.z, d = Math.hypot(dx, dz) || 1;
      c.happyS = Math.max(0, c.happyS - dt); c.fleeS = Math.max(0, c.fleeS - dt);
      if (loud && d < SHY && c.happyS === 0) { c.fleeS = 1.3; c.calmS = 5; }
      let vx = 0, vz = 0, yaw = e.yaw;
      if (c.fleeS > 0) { vx = (dx / d) * RUN; vz = (dz / d) * RUN; }
      else if ((c.calmS -= dt) <= 0 && gapTo(e.position, c.def.at) > 0.3 && c.happyS === 0) { const hx = c.def.at[0] - e.position.x, hz = c.def.at[1] - e.position.z, h = Math.hypot(hx, hz); vx = (hx / h) * 1.1; vz = (hz / h) * 1.1; }
      const x = e.position.x + vx * dt, z = e.position.z + vz * dt, g = s.world.buildingAt(x, z) ? null : s.world.ground(x, z, e.position.y + 0.5);
      if (!g) { vx = 0; vz = 0; }
      if (vx || vz) yaw = yawOf(vx, vz); else if (d < 4) yaw = yawOf(-dx, -dz);
      const turn = Math.atan2(Math.sin(yaw - e.yaw), Math.cos(yaw - e.yaw));
      s.entities.mutate(c.id, 'script', (q) => { q.velocity = { x: vx, y: 0, z: vz }; if (g && (vx || vz)) q.position = { x, y: g.y, z }; q.yaw += Math.max(-7 * dt, Math.min(7 * dt, turn)); });
    }
  }
  offers(): { markers: Marker[]; actions: Interactable[] } {
    const { kit } = this, p = kit.g.progress, markers: Marker[] = [], actions: Interactable[] = [];
    for (const c of this.list) {
      const e = c.id === null ? null : kit.s.entities.get(c.id); if (!e || c.fleeS > 0) continue;
      const at = [e.position.x, e.position.z] as const, { id, name } = c.def, petted = p[`catPet.${id}`] === this.today(), fed = p[`catFed.${id}`] === this.today();
      if (this.love(c) > 0) markers.push({ id: `cat:${id}`, kind: 'activity', at, label: name });
      actions.push({ id: `cat:${id}`, at, radius: 1.9, text: () => (c.happyS > 0 ? null : petted && !fed ? `${name}에게 간식 주기 ${this.money(SNACK)}` : `${name} 쓰다듬기`), act: () => { this.touch(c, petted && !fed); } });
    }
    return { markers, actions };
  }
  private touch(c: Cat, snack: boolean): void {
    const { kit } = this, { voice, g } = kit, p = g.progress, { id, name, hint } = c.def, line = (k: string): string => pick(kit.content.map.lines[k], kit.rng);
    if (snack && g.money < SNACK) { voice.quip(null, line('poor'), 2); return; }
    const key = `${snack ? 'catFed' : 'catPet'}.${id}`, first = p[key] !== this.today(); p[key] = this.today(); c.happyS = snack ? 4 : 2.6; if (snack) kit.pay(-SNACK, 'cat');
    voice.quip(name, line(snack ? 'cat.snack' : 'cat.pet'), 1);
    if (!first || this.love(c) >= BEST) return;
    const love = p[`cat.${id}`] = this.love(c) + 1; voice.toast(name, `호감도 ${love}/${BEST}`, 'good', 3);
    // A friend knows a secret; the best friend brings something home.
    if (love === FRIEND) { kit.pay(2000, 'cat'); voice.say([[name, hint]]); } else if (love === BEST) { kit.pay(5000, 'cat'); voice.toast(name, line('cat.best'), 'good', 6); }
    kit.save();
  }
}

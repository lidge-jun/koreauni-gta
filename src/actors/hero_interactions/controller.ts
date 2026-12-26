import type { Group } from 'three/webgpu';
import type { EntityId } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import type { Vec3 } from '../../contracts/math.ts';
import type { PoseData } from '../pose.ts';
import { InteractionPoses } from './poses.ts';
import type { Gesture } from './poses.ts';
import { attach } from './types.ts';
import type { Detail, Interaction, InteractionSet, InteractionSink, SeatTarget } from './types.ts';

const length: Record<Interaction, number> = {
  benchSit: 3.4, talk: 2.1, kioskUse: 1.35, photoPose: 0.86, phoneHold: 1.45,
  inspectPickup: 1.14, doorPush: 0.46, waveGreet: 1.04,
};
const approach: Record<Interaction, number> = {
  benchSit: 0.54, talk: 0.28, kioskUse: 0.26, photoPose: 0.265, phoneHold: 0.28,
  inspectPickup: 0.36, doorPush: 0.143, waveGreet: 0.23,
};
const finite = (n: number): number => Number.isFinite(n) ? n : 0;
const clamp = (x: number, limit: number): number => Math.max(-limit, Math.min(limit, x));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (a: number): number => a * a * (3 - 2 * a);

/** One per hero. Gameplay owns all state changes, including the 'seated' tag.
 * Only the displayed root and the already sampled pose are modified here. */
export class HeroInteractions implements InteractionSink {
  private readonly s: Services;
  private readonly poses: InteractionPoses;
  private readonly detach: () => void;
  private readonly g: Gesture = { kind: 'talk', detail: 'pickup', time: 0, look: 0, pitch: 0, shutter: 0, leftGround: 0, rightGround: 0, leftFootZ: 0, rightFootZ: 0 };
  private npc: EntityId | null = null;
  private aiming = false;
  private pulse: Interaction | null = null;
  private detail: Detail = 'pickup';
  private remaining = 0;
  private shutterAt = Infinity;
  private x = 0;
  private z = 0;
  private targeted = false;
  private alpha = 0;
  private turn = 0;
  private seatX = 0;
  private seatY = 0;
  private seatZ = 0;
  private seatYaw = 0;
  private anchored = false;
  private wasCar = false;
  private exitCar = false;
  private doorLock = 0;

  constructor(s: Services, set: InteractionSet, root: Group) {
    this.s = s;
    this.poses = new InteractionPoses(set, root);
    this.detach = attach(s, this);
  }

  get active(): Interaction | null { return this.alpha > 0 ? this.g.kind : null; }
  get weight(): number { return smooth(this.alpha); }

  talkTo(id: EntityId | null): void {
    this.npc = id;
    if (id !== null || this.pulse === 'waveGreet') this.pulse = null;
  }
  camera(open: boolean): void { this.aiming = open; }

  play(kind: Interaction, x?: number, z?: number, detail: Detail = 'pickup'): void {
    this.pulse = kind;
    this.remaining = detail === 'pet' ? 1.65 : length[kind];
    this.detail = detail;
    this.targeted = Number.isFinite(x) && Number.isFinite(z);
    this.x = x ?? 0;
    this.z = z ?? 0;
    if (kind === 'photoPose') this.shutterAt = this.active === kind && this.alpha > 0.8 ? 0 : -approach.photoPose;
    if (kind === 'benchSit') this.anchored = false;
    if (this.active === kind && kind !== 'photoPose') {
      this.g.time = 0;
      this.g.detail = detail;
    }
  }

  /** Additional E offers in Game. Match stable action IDs, never translated prompts.
   * World props, sessions and pickups with their own acceptance checks signal directly. */
  action(id: string, at: readonly [number, number]): void {
    const x = at[0], z = at[1];
    if (id === 'shuttle:busy' || id === 'campus_sports:quit') return;
    if (id.startsWith('home:')) this.play('doorPush', x, z);
    else if (id.startsWith('inside:') && (id.endsWith('.cafe') || id.endsWith('.piano'))) this.play('kioskUse', x, z, 'counter');
    else if (id.startsWith('cat:') || id.endsWith(':hug')) this.play('inspectPickup', x, z, 'pet');
    else if (id.startsWith('talk:') || id.endsWith(':talk') || id.startsWith('shop:') || id.startsWith('quiz:') || id.startsWith('jobs:')) this.play('talk', x, z);
    else if (id.endsWith(':wave') || id.startsWith('runclub:') || id.startsWith('campus_sports:')) this.play('waveGreet', x, z);
    else if (id.endsWith(':shutter')) this.play('photoPose');
    else if (id.startsWith('hidden_tiger:') || id.endsWith(':take') || id.endsWith(':put')) this.play('inspectPickup', x, z);
    else if (id === 'statue' || id.startsWith('tiger:') || id.startsWith('inside:')) this.play('inspectPickup', x, z, 'plaque');
    else if (id.startsWith('board:') || id.startsWith('kiosk:') || id.startsWith('shuttle:') || id.startsWith('travel:') || id.startsWith('call:')) this.play('kioskUse', x, z);
    else if (id === 'jeon' || id.startsWith('eat:') || id.startsWith('goods:') || id.startsWith('wardrobe:') || id.startsWith('delivery:') || id.startsWith('ku_act:') || id.startsWith('event:')) this.play('kioskUse', x, z, 'counter');
  }

  seat(spot: SeatTarget): void {
    // The catalog is the approach point. The prop faces local +Z, Hero.show adds pi.
    const depth = !spot.hasProp ? 0.55 : spot.kind === 'terrace' ? 0.49 : 0.84;
    const yaw = finite(spot.yaw), s = Math.sin(yaw), c = Math.cos(yaw);
    const x = this.seatX = finite(spot.at[0]) - s * depth, z = this.seatZ = finite(spot.at[1]) - c * depth;
    this.seatYaw = yaw - Math.PI;
    const me = this.s.entities.get(this.s.entities.playerId);
    const floor = finite(me?.position.y ?? 0) - 0.08;
    const y = this.seatY = floor + clamp(finite((this.s.world.ground(x, z, floor + 0.35)?.y ?? floor) - floor), 0.24);
    // Probe only on the sit event. Ground queries may allocate in the world port.
    // One correction for a slope or stair, then resample at the actual ankle positions.
    for (let i = 0; i < 2; i++) {
      const l = this.g.leftFootZ = this.poses.seatDepth(true, i ? this.g.leftGround : 0);
      const r = this.g.rightFootZ = this.poses.seatDepth(false, i ? this.g.rightGround : 0);
      this.g.leftGround = clamp(finite((this.s.world.ground(x + 0.14 * c + l * s, z - 0.14 * s + l * c, y + 0.32)?.y ?? y) - y), 0.21);
      this.g.rightGround = clamp(finite((this.s.world.ground(x - 0.14 * c + r * s, z + 0.14 * s + r * c, y + 0.32)?.y ?? y) - y), 0.21);
    }
    this.anchored = true;
    this.pulse = null;
  }

  /** Place events also fire at open plazas, spawn and floor changes. Require a nearby door. */
  passage(placeId: string): void {
    const me = this.s.entities.get(this.s.entities.playerId), place = this.s.places.get(placeId);
    if (!place || !me || me.vehicle !== null || this.doorLock > 0 || this.pulse || this.npc !== null) return;
    const p = me.position;
    if (Math.hypot(me.velocity.x, me.velocity.z) < 0.15) return;
    for (let i = 0; i < place.anchors.length; i++) {
      const a = place.anchors[i], q = a.position;
      if (a.kind === 'door' && Math.abs(p.y - q.y) < 1.5 && Math.hypot(p.x - q.x, p.z - q.z) <= 3.6) {
        this.play('doorPush');
        this.doorLock = 0.85;
        return;
      }
    }
  }

  /** Called after Hero.show's state crossfade. A non-foot state already blends from
   * the previous displayed frame, so a second outgoing layer would fight that blend. */
  apply(p: PoseData, at: Vec3, yaw: number, dt: number, speed: number, state: string, stateProgress: number, blocked: boolean): number {
    const s = this.s, me = s.entities.get(s.entities.playerId), g = this.g;
    dt = Math.min(0.1, Math.max(0, finite(dt)));
    speed = Math.abs(finite(speed));
    yaw = finite(yaw);
    this.doorLock = Math.max(0, this.doorLock - dt);
    if (state !== 'foot') this.exitCar = false;
    else if (this.wasCar) this.exitCar = true;
    this.wasCar = state === 'car';
    this.poses.hide();
    if (!me || state !== 'foot' || me.vehicle !== null || me.downedS > 0 || s.hud?.screen === 'title') {
      this.pulse = null;
      this.alpha = 0;
      this.turn = 0;
      this.anchored = false;
      if (!blocked && (this.wasCar || this.exitCar)) this.poses.carDoor(p, stateProgress, this.wasCar);
      return yaw;
    }
    if (this.exitCar && stateProgress < 1 && !blocked) {
      this.poses.carDoor(p, stateProgress, false);
      return yaw;
    }

    const seated = Boolean(me.tags?.has('seated'));
    const npc = this.npc !== null ? s.entities.get(this.npc) : null;
    const moving = speed > 0.48 && !seated;
    let want: Interaction | null = seated ? 'benchSit' : this.aiming || this.pulse === 'photoPose' ? 'photoPose' : s.hud?.screen === 'phone' ? 'phoneHold' : this.pulse ?? (npc ? 'talk' : null);
    const stop = blocked || moving && want !== 'phoneHold' && want !== 'doorPush';
    if (stop) { this.pulse = null; want = null; }

    const starting = this.alpha === 0;
    if (!starting && want !== g.kind) {
      const fade = blocked ? 0.105 : g.kind === 'benchSit' ? (moving ? 0.245 : 0.44) : moving ? 0.13 : 0.2;
      this.alpha = Math.max(0, this.alpha - dt / fade);
    } else if (want) {
      if (this.alpha === 0) {
        g.kind = want;
        g.time = this.turn = g.look = g.pitch = 0;
        g.detail = this.pulse === want ? this.detail : 'pickup';
        if (want === 'benchSit' && !this.anchored) {
          this.seatX = this.targeted && !seated ? this.x : at.x;
          this.seatY = at.y - (seated ? 0.08 : 0);
          this.seatZ = this.targeted && !seated ? this.z : at.z;
          this.seatYaw = yaw;
          g.leftGround = g.rightGround = 0;
          g.leftFootZ = this.poses.seatDepth(true, 0);
          g.rightFootZ = this.poses.seatDepth(false, 0);
        }
      }
      this.alpha = Math.min(1, this.alpha + dt / approach[want]);
    }
    if (this.alpha <= 0) {
      if (!seated) this.anchored = false;
      return yaw;
    }
    const w = this.weight;
    g.time += dt;
    if (want === g.kind) {
      const follow = npc && (want === 'talk' || want === 'waveGreet');
      const dx = (follow ? npc.position.x : this.x) - at.x, dz = (follow ? npc.position.z : this.z) - at.z;
      const aimed = follow || this.pulse === want && this.targeted;
      const angle = aimed && want !== 'benchSit' && Math.hypot(dx, dz) > 0.04 ? finite(wrap(Math.atan2(-dx, -dz) - yaw)) : 0;
      const look = clamp(angle, follow || want === 'talk' ? 1.05 : 0.24);
      const pitch = follow ? Math.atan2(at.y - npc.position.y, Math.hypot(dx, dz)) : want === 'photoPose' ? -s.camera.rotation.x : 0;
      const step = starting ? 1 : 1 - Math.exp(-dt * 14);
      this.turn += wrap(angle - look - this.turn) * step;
      g.look += (look - g.look) * step;
      g.pitch += (clamp(finite(pitch), 0.45) - g.pitch) * step;
      if (this.pulse === want) {
        this.remaining -= dt;
        if (this.remaining <= 0) this.pulse = null;
      } else this.pulse = null;
    }
    if (g.kind === 'benchSit') {
      at.x += (this.seatX - at.x) * w;
      at.y += (this.seatY - at.y) * w;
      at.z += (this.seatZ - at.z) * w;
      yaw += wrap(this.seatYaw - yaw) * w;
    } else yaw += this.turn * w;
    if (g.kind === 'photoPose') this.shutterAt += dt;
    g.shutter = this.shutterAt > 0 && this.shutterAt < 0.18 ? Math.sin(Math.PI * this.shutterAt / 0.18) : 0;
    this.poses.apply(p, g, w);
    return yaw;
  }

  reset(): void {
    this.alpha = this.turn = this.doorLock = 0;
    this.pulse = this.npc = null;
    this.aiming = this.anchored = this.wasCar = this.exitCar = false;
    this.shutterAt = Infinity;
    this.poses.hide();
  }
  dispose(): void { this.detach(); this.poses.dispose(); }
}

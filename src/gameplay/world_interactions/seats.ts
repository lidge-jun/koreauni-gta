import { interactionsOf } from '../../actors/hero_interactions/types.ts';
import type { HudState } from '../../contracts/hud.ts';
import type { Vec3 } from '../../contracts/math.ts';
import { gapTo, pick } from '../kit.ts';
import type { Interactable, Kit, Marker } from '../kit.ts';
import { SEATS } from './catalog.ts';
import type { SeatSpot } from './catalog.ts';
import type { WorldInteractionSynth } from './synth.ts';

const SHOWN_DIST = 34;
/** Health recovered per second while sitting on a bench / plaza steps. */
export const SEAT_HEAL_PER_S = 8;
/** Stamina fraction (0..1) recovered per second while sitting. */
export const SEAT_STAMINA_PER_S = 0.35;
const STAND_COOLDOWN_S = 0.45;
const EXIT_LOCK_S = 0.2;
const QUIP_INTERVAL_S = 5.0;

/** Safely adds stamina to a CharacterController if supported by the runtime implementation. */
export function recoverCharacterStamina(kit: Kit, delta: number): void {
  const c = kit.body.character() as { stamina?: number } | null;
  if (!c || typeof c.stamina !== 'number' || !Number.isFinite(c.stamina)) return;
  c.stamina = Math.min(1, Math.max(0, c.stamina + delta));
}

export interface SeatSnapshot {
  readonly sitting: boolean;
  readonly seatId: string | null;
  readonly seatedS: number;
  readonly totalSits: number;
}

/**
 * Bench & plaza-step sitting + resting controller.
 * - E sits down (freezes player onto seat pose, adds 'seated' tag)
 * - WASD / Space / E stands up immediately
 * - Gradually restores health & stamina + emits calm campus toasts/quips
 * - Auto-disabled / auto-stands during vehicles, missions, downed state, or warning pursuit.
 */
export class SeatController {
  private readonly kit: Kit;
  private readonly synth: WorldInteractionSynth;
  private readonly spots: readonly SeatSpot[];
  private active: SeatSpot | null = null;
  private seatPos: Vec3 | null = null;
  private standPos: Vec3 | null = null;
  private seatedS = 0;
  private nextQuipS = 1.6;
  private cooldownS = 0;
  private totalSits = 0;

  constructor(kit: Kit, synth: WorldInteractionSynth, spots: readonly SeatSpot[] = SEATS) {
    this.kit = kit;
    this.synth = synth;
    this.spots = spots;
  }

  get sitting(): boolean {
    return this.active !== null;
  }

  get currentSeat(): SeatSpot | null {
    return this.active;
  }

  snapshot(): SeatSnapshot {
    return {
      sitting: this.active !== null,
      seatId: this.active?.id ?? null,
      seatedS: this.seatedS,
      totalSits: this.totalSits,
    };
  }

  offers(free: boolean): { markers: Marker[]; actions: Interactable[] } {
    if (!free || this.active !== null) return { markers: [], actions: [] };
    const me = this.kit.body.me();
    if (me.vehicle !== null || me.downedS > 0 || this.kit.warning.level > 0) return { markers: [], actions: [] };
    const markers: Marker[] = [];
    const actions: Interactable[] = [];
    for (const seat of this.spots) {
      const d = gapTo(me.position, seat.at);
      if (d > SHOWN_DIST) continue;
      const id = `seat:${seat.id}`;
      markers.push({ id, kind: 'activity', at: seat.at, label: seat.label });
      actions.push({
        id,
        at: seat.at,
        radius: seat.radius,
        text: () => (this.cooldownS > 0 || this.active !== null ? null : `${seat.label}에 앉기`),
        act: () => { this.sit(seat); },
      });
    }
    return { markers, actions };
  }

  sit(seat: SeatSpot): boolean {
    const { kit } = this;
    const me = kit.body.me();
    if (this.active !== null || me.vehicle !== null || me.downedS > 0 || kit.warning.level > 0) return false;
    const g = kit.s.world.ground(seat.at[0], seat.at[1], me.position.y + 1.5) ?? kit.s.world.ground(seat.at[0], seat.at[1]);
    if (!g) return false;

    this.standPos = { ...me.position };
    this.seatPos = { x: seat.at[0], y: g.y + 0.08, z: seat.at[1] };
    this.active = seat;
    this.seatedS = 0;
    this.nextQuipS = 1.6;
    this.totalSits += 1;

    kit.body.freeze();
    kit.s.entities.mutate(me.id, 'script', (e) => {
      e.position = { ...this.seatPos! };
      e.yaw = seat.yaw;
      e.velocity = { x: 0, y: 0, z: 0 };
      e.tags.add('seated');
    });
    interactionsOf(kit.s)?.seat(seat);
    this.synth.sitChime();
    kit.voice.toast(seat.label, '잠시 앉아 체력과 스태미나를 회복합니다. (WASD · Space · E로 일어서기)', 'info', 4);
    return true;
  }

  stand(silent = false): boolean {
    if (!this.active) return false;
    const { kit } = this;
    const me = kit.s.entities.get(kit.s.entities.playerId);
    const back = this.standPos ?? this.seatPos;
    const yaw = this.active.yaw;

    this.active = null;
    this.seatPos = null;
    this.standPos = null;
    this.seatedS = 0;
    this.cooldownS = STAND_COOLDOWN_S;

    if (me) {
      kit.s.entities.mutate(me.id, 'script', (e) => {
        e.tags.delete('seated');
      });
      if (me.vehicle === null) {
        kit.body.unfreeze();
        if (back) {
          const g = kit.s.world.ground(back.x, back.z, back.y + 1.2) ?? kit.s.world.ground(back.x, back.z);
          const p: Vec3 = { x: back.x, y: (g?.y ?? back.y) + 0.02, z: back.z };
          kit.body.character()?.teleport(p, yaw);
          kit.s.entities.mutate(me.id, 'physics', (e) => {
            e.position = p;
            e.yaw = yaw;
            e.velocity = { x: 0, y: 0, z: 0 };
          });
        }
      } else {
        kit.body.unfreeze();
      }
      if (!silent) {
        kit.voice.quip(null, '자리에서 일어났습니다.', 3);
      }
    }
    return true;
  }

  tick(dt: number, free: boolean): void {
    this.cooldownS = Math.max(0, this.cooldownS - dt);
    if (!this.active) return;

    const { kit } = this;
    const me = kit.body.me();
    if (!free || me.vehicle !== null || me.downedS > 0 || kit.warning.level > 0) {
      this.stand(true);
      return;
    }

    const input = kit.s.input;
    const wantsMove =
      input.value('moveForward') > 0.1 ||
      input.value('moveBack') > 0.1 ||
      input.value('moveLeft') > 0.1 ||
      input.value('moveRight') > 0.1 ||
      input.pressed('jump');
    const wantsExitKey = this.seatedS >= EXIT_LOCK_S && input.pressed('interact');
    if (wantsMove || wantsExitKey) {
      this.stand();
      return;
    }

    this.seatedS += dt;

    // Keep player neatly seated at bench coordinates & restore health + stamina.
    const pos = this.seatPos!;
    const yaw = this.active.yaw;
    kit.s.entities.mutate(me.id, 'script', (e) => {
      e.position = { ...pos };
      e.yaw = yaw;
      e.velocity = { x: 0, y: 0, z: 0 };
      e.health = Math.min(e.maxHealth, e.health + SEAT_HEAL_PER_S * dt);
      e.tags.add('seated');
    });
    recoverCharacterStamina(kit, SEAT_STAMINA_PER_S * dt);

    if (this.seatedS >= this.nextQuipS) {
      this.nextQuipS = this.seatedS + QUIP_INTERVAL_S;
      const line = pick(this.active.lines, kit.rng);
      kit.voice.quip(this.active.district, line, 4);
    }
  }

  prompt(): HudState['prompt'] {
    if (!this.active) return null;
    return { key: 'WASD / E', text: `${this.active.label}에서 일어서기` };
  }

  gauge(): HudState['gauge'] {
    if (!this.active) return null;
    const me = this.kit.body.me();
    const hpRatio = me.maxHealth > 0 ? me.health / me.maxHealth : 1;
    const stRatio = this.kit.body.character()?.stamina ?? 1;
    return {
      label: `휴식 중 · 체력 ${Math.round(hpRatio * 100)}%`,
      value: Math.min(1, Math.max(0, (hpRatio + stRatio) * 0.5)),
      goodWhenHigh: true,
    };
  }

  reset(): void {
    this.stand(true);
    this.cooldownS = 0;
    this.totalSits = 0;
  }

  dispose(): void {
    this.stand(true);
  }
}

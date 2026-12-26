import { interactionsOf } from '../../actors/hero_interactions/types.ts';
import { gapTo } from '../kit.ts';
import type { Interactable, Kit, Marker } from '../kit.ts';
import { MONUMENTS } from './catalog.ts';
import type { MonumentSpot } from './catalog.ts';
import type { WorldInteractionSynth } from './synth.ts';

const SHOWN_DIST = 40;
const COOLDOWN_S = 1.0;

export const MONUMENTS_FOUND_KEY = 'monuments.found';
export const MONUMENTS_COMPLETE_KEY = 'monuments.complete';
export const MONUMENT_DISCOVERY_BONUS = 1000;
export const MONUMENT_COMPLETE_BONUS = 10000;
export const MONUMENT_MASTER_TITLE = '고대 캠퍼스 도감 마스터';

export const monumentKey = (id: string): string => `monument.${id}`;

const won = (n: number): string => `${n.toLocaleString('ko-KR')}원`;

export interface MonumentSnapshot {
  readonly found: number;
  readonly total: number;
  readonly complete: boolean;
  readonly foundIds: readonly string[];
}

/**
 * KU monuments, statues & architectural landmarks inspection compendium:
 * - E "살펴보기" displays real KU history + witty commentary
 * - First inspection records SaveV1.progress['monuments.found'] & per-monument flag + ₩1,000 bonus
 * - Discovering all monuments grants completion title & ₩10,000 bonus
 * - Re-inspecting shows lore without duplicate rewards or double-counting.
 */
export class MonumentController {
  private readonly kit: Kit;
  private readonly synth: WorldInteractionSynth;
  private readonly spots: readonly MonumentSpot[];
  private cooldownS = 0;

  constructor(kit: Kit, synth: WorldInteractionSynth, spots: readonly MonumentSpot[] = MONUMENTS) {
    this.kit = kit;
    this.synth = synth;
    this.spots = spots;
  }

  private foundIds(): string[] {
    const p = this.kit.g.progress;
    return this.spots.filter((m) => (p[monumentKey(m.id)] ?? 0) > 0).map((m) => m.id);
  }

  snapshot(): MonumentSnapshot {
    const ids = this.foundIds();
    return {
      found: ids.length,
      total: this.spots.length,
      complete: (this.kit.g.progress[MONUMENTS_COMPLETE_KEY] ?? 0) > 0 || ids.length === this.spots.length,
      foundIds: ids,
    };
  }

  offers(free: boolean): { markers: Marker[]; actions: Interactable[] } {
    if (!free) return { markers: [], actions: [] };
    const me = this.kit.body.me();
    if (me.vehicle !== null || me.downedS > 0 || this.kit.warning.level > 0) return { markers: [], actions: [] };

    const markers: Marker[] = [];
    const actions: Interactable[] = [];
    for (const spot of this.spots) {
      const d = gapTo(me.position, spot.at);
      if (d > SHOWN_DIST) continue;
      const id = `monument:${spot.id}`;
      const seen = (this.kit.g.progress[monumentKey(spot.id)] ?? 0) > 0;
      markers.push({ id, kind: 'tiger', at: spot.at, label: spot.name });
      actions.push({
        id,
        at: spot.at,
        radius: spot.radius,
        text: () => (this.cooldownS > 0 ? null : `${spot.name} ${seen ? '다시 살펴보기' : '살펴보기'}`),
        act: () => { this.inspect(spot); },
      });
    }
    return { markers, actions };
  }

  inspect(spot: MonumentSpot): { firstTime: boolean; found: number; completedAll: boolean } {
    const { kit } = this;
    this.cooldownS = COOLDOWN_S;
    interactionsOf(kit.s)?.play('inspectPickup', spot.at[0] - Math.sin(spot.yaw) * 0.65, spot.at[1] - Math.cos(spot.yaw) * 0.65, 'plaque');

    const key = monumentKey(spot.id);
    const firstTime = (kit.g.progress[key] ?? 0) === 0;
    if (firstTime) {
      kit.g.progress[key] = 1;
    }

    const found = this.foundIds().length;
    kit.g.progress[MONUMENTS_FOUND_KEY] = found;

    let completedAll = false;
    if (firstTime) {
      kit.pay(MONUMENT_DISCOVERY_BONUS, 'monument_discovery');
      if (found === this.spots.length && (kit.g.progress[MONUMENTS_COMPLETE_KEY] ?? 0) === 0) {
        kit.g.progress[MONUMENTS_COMPLETE_KEY] = 1;
        kit.pay(MONUMENT_COMPLETE_BONUS, 'monument_complete');
        completedAll = true;
      }
      this.synth.monumentChime(completedAll);
      kit.voice.toast(
        `${spot.name} 발견! (${found}/${this.spots.length}) +${won(MONUMENT_DISCOVERY_BONUS)}`,
        `${spot.lore} ${spot.wit}`,
        'good',
        6,
      );
      if (completedAll) {
        kit.voice.toast(
          `칭호 "${MONUMENT_MASTER_TITLE}" 획득!`,
          `고려대 명소 ${this.spots.length}곳 도감 완성 보너스 +${won(MONUMENT_COMPLETE_BONUS)}`,
          'good',
          7,
        );
      }
      kit.voice.quip(spot.subtitle, spot.wit, 4);
      kit.save();
    } else {
      this.synth.monumentChime(false);
      kit.voice.toast(
        `${spot.name} (${found}/${this.spots.length} 발견)`,
        `${spot.lore} ${spot.wit}`,
        'info',
        5.5,
      );
      kit.voice.quip(spot.subtitle, spot.wit, 4);
    }

    return { firstTime, found, completedAll };
  }

  tick(dt: number): void {
    this.cooldownS = Math.max(0, this.cooldownS - dt);
  }

  reset(): void {
    this.cooldownS = 0;
  }
}

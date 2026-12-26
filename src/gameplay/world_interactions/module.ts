import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { directorOf } from '../dynamic_events/module.ts';
import { Game } from '../game.ts';
import { kuManagerOf } from '../ku_activities/module.ts';
import { KioskController } from './kiosks.ts';
import type { KioskSnapshot } from './kiosks.ts';
import { MonumentController } from './monuments.ts';
import type { MonumentSnapshot } from './monuments.ts';
import { SeatController } from './seats.ts';
import type { SeatSnapshot } from './seats.ts';
import { WorldInteractionSynth } from './synth.ts';
import type { SynthAudioContext } from './synth.ts';
import { TransitController } from './transit.ts';
import type { TransitSnapshot } from './transit.ts';
import { WorldInteractionVisuals } from './visuals.ts';

/**
 * Notes the running Game instance per Services on its first tick, matching
 * dynamic_events/module.ts and ku_activities/module.ts so src/gameplay core stays untouched.
 */
const games = new WeakMap<Services, Game>();
let noting = false;
function noteGames(): void {
  if (noting) return;
  noting = true;
  const prev = Game.prototype.script;
  Game.prototype.script = function (this: Game, c): void {
    if (games.get(this.s) !== this) games.set(this.s, this);
    prev.call(this, c);
  };
}

export interface WorldInteractionsOptions {
  /** Skip 3D instanced marker creation in headless tests. */
  readonly headless?: boolean;
  /** Optional injected Web Audio context for deterministic SFX tests. */
  readonly audioContext?: SynthAudioContext | null;
}

export interface WorldInteractionsController {
  readonly seats: SeatController;
  readonly kiosks: KioskController;
  readonly monuments: MonumentController;
  readonly transit: TransitController;
  readonly synth: WorldInteractionSynth;
  readonly visuals: WorldInteractionVisuals | null;
  readonly drawCalls: number;
  isFree(): boolean;
  snapshot(): {
    readonly seats: SeatSnapshot;
    readonly kiosks: KioskSnapshot;
    readonly monuments: MonumentSnapshot;
    readonly transit: TransitSnapshot;
  };
}

const controllers = new WeakMap<Services, WorldInteractionsController>();

/** Accessor for tests and tooling to inspect the running world_interactions module. */
export const worldInteractionsOf = (s: Services): WorldInteractionsController | null =>
  controllers.get(s) ?? null;

/**
 * Independent GameModule `world_interactions` (registered right after `kuActivities` in src/app/modules.ts):
 * 1) Benches & plaza steps sitting/resting with health & stamina recovery (20 spots)
 * 2) Campus & commercial kiosks: vending machines, print/copy kiosks, ATMs, library seat kiosks
 * 3) KU monuments & landmarks inspection compendium with SaveV1.progress tracking (13 spots)
 * 4) Transit & streetlife: real-time clock BIT bus displays, Ddareungi bike racks, photo booths & snack stalls
 */
export function createWorldInteractions(s: Services, options: WorldInteractionsOptions = {}): GameModule {
  noteGames();
  const synth = new WorldInteractionSynth(options.audioContext);
  let visuals: WorldInteractionVisuals | null = null;
  let game: Game | null = null;
  let ctrl: WorldInteractionsController | null = null;
  let off: (() => void)[] = [];
  let disposed = false;

  const isFreeOf = (g: Game): boolean => {
    const dynBusy = (directorOf(s)?.current ?? null) !== null;
    const kuBusy = (kuManagerOf(s)?.active ?? null) !== null;
    const me = s.entities.get(s.entities.playerId);
    return (
      !g.stopped &&
      g.missions.running === null &&
      !g.opening.running &&
      !g.perks.busy &&
      g.missions.result === null &&
      !dynBusy &&
      !kuBusy &&
      me !== null &&
      me.vehicle === null &&
      me.downedS === 0 &&
      !g.body.driving
    );
  };

  const leave = (): void => {
    if (ctrl) {
      ctrl.seats.dispose();
      ctrl.kiosks.reset();
      ctrl.monuments.reset();
      ctrl.transit.reset();
    }
    ctrl = null;
    controllers.delete(s);
    for (const f of off) f();
    off = [];
    game = null;
  };

  const join = (g: Game): WorldInteractionsController => {
    leave();
    game = g;
    const seats = new SeatController(g, synth);
    const kiosks = new KioskController(g, synth);
    const monuments = new MonumentController(g, synth);
    const transit = new TransitController(g, synth);

    const instance: WorldInteractionsController = {
      seats,
      kiosks,
      monuments,
      transit,
      synth,
      get visuals() {
        return visuals;
      },
      get drawCalls() {
        return visuals?.drawCalls ?? 0;
      },
      isFree: () => isFreeOf(g),
      snapshot() {
        return {
          seats: seats.snapshot(),
          kiosks: kiosks.snapshot(),
          monuments: monuments.snapshot(),
          transit: transit.snapshot(),
        };
      },
    };
    ctrl = instance;
    controllers.set(s, instance);

    // Compose offers after dynamic_events & ku_activities without overriding active KU minigames.
    const { sandbox } = g;
    const prevOffers = sandbox.offers;
    sandbox.offers = () => {
      const base = prevOffers.call(sandbox);
      if (!isFreeOf(g) || seats.sitting) return base;
      const a = seats.offers(true);
      const b = kiosks.offers(true);
      const c = monuments.offers(true);
      const d = transit.offers(true);
      return {
        markers: [...base.markers, ...a.markers, ...b.markers, ...c.markers, ...d.markers],
        actions: [...base.actions, ...a.actions, ...b.actions, ...c.actions, ...d.actions],
      };
    };
    off.push(() => {
      sandbox.offers = prevOffers;
    });

    // Force immediate stand-up if the player enters a vehicle or gets downed.
    off.push(
      s.events.on('vehicle.entered', (e) => {
        if (e.actor === s.entities.playerId) seats.stand(true);
      }),
    );
    off.push(
      s.events.on('entity.damaged', (e) => { if (e.target === s.entities.playerId && e.amount > 0) seats.stand(true); }),
      s.events.on('entity.downed', (e) => {
        if (e.id === s.entities.playerId) seats.stand(true);
      }),
    );

    return instance;
  };

  return {
    name: 'world_interactions',
    async init() {
      disposed = false;
      visuals = new WorldInteractionVisuals(s, options.headless ?? false);
      visuals.update();
    },
    tick: {
      script({ dt }) {
        if (disposed) return;
        const g = games.get(s);
        if (!g || s.hud.screen === 'title' || !s.entities.get(s.entities.playerId)) return;
        const c = g === game && ctrl ? ctrl : join(g);
        const free = isFreeOf(g);
        c.seats.tick(dt, free);
        c.kiosks.tick(dt, free);
        c.monuments.tick(dt);
        c.transit.tick(dt, free, c.seats.sitting);
      },
      resolve() {
        if (disposed) return;
        visuals?.update();
        if (!ctrl || !game || game.stopped || !s.entities.get(s.entities.playerId)) return;
        if (ctrl.seats.sitting) {
          s.hud.prompt = ctrl.seats.prompt();
          if (s.hud.gauge === null) s.hud.gauge = ctrl.seats.gauge();
          return;
        }
        if (s.hud.gauge === null) {
          s.hud.gauge = ctrl.kiosks.gauge() ?? ctrl.transit.gauge();
        }
      },
    },
    frame: {
      stream() {
        if (disposed) return;
        visuals?.updateCulling();
      },
      animate() {
        if (disposed) return;
        visuals?.updateNight();
      },
    },
    reset() {
      leave();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      leave();
      visuals?.dispose();
      visuals = null;
      synth.dispose();
    },
  };
}

export const createModule: ModuleFactory = (s) => createWorldInteractions(s);

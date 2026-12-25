import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { BeojjiCompanion } from './beojji.ts';
import type { BeojjiSnapshot } from './beojji.ts';
import { BubblePool } from './bubbles.ts';
import { BeojjiView } from './cat_view.ts';
import { PedestrianReactions } from './reactions.ts';
import type { ReactionSnapshot } from './reactions.ts';
import { CampusSchedule } from './schedule.ts';
import type { ScheduleSnapshot } from './schedule.ts';
import { BEOJJI_HOME } from './types.ts';
import type { SpeechBubble, StreetLifeOptions, StreetLifeStats } from './types.ts';

export interface StreetLifeController {
  readonly beojji: BeojjiCompanion;
  readonly schedule: CampusSchedule;
  readonly reactions: PedestrianReactions;
  readonly bubbles: BubblePool;
  stats(): StreetLifeStats;
  snapshot(): {
    readonly beojji: BeojjiSnapshot;
    readonly schedule: ScheduleSnapshot;
    readonly reactions: ReactionSnapshot;
    readonly bubbles: readonly Readonly<SpeechBubble>[];
  };
}

const controllers = new WeakMap<Services, StreetLifeController>();

/** Accessor for tests and tooling to inspect the running street_life module on a Services instance. */
export const streetLifeOf = (s: Services): StreetLifeController | null => controllers.get(s) ?? null;

/**
 * Independent GameModule 'street_life' (registered right after 'actors' in src/app/modules.ts):
 * 1) Campus cat Beojji (버찌) affinity (0..5, SaveV1) & companion AI (follow, sit/purr, fast-vehicle sidewalk evade)
 * 2) Time-of-day campus & Anam daily rhythm (08:40-09:05 rush, 12:00-13:15 lunch parade, 19:00-22:30 evening/hospital)
 * 3) Situational pedestrian reactions (major vehicle collisions, entity downed, broken hydrants, high-speed horn dodge)
 */
export function createStreetLife(s: Services, options: StreetLifeOptions = {}): GameModule {
  const headless = options.headless ?? false;
  const rng = s.random('street_life');
  const bubbles = new BubblePool(s, headless);
  const beojji = new BeojjiCompanion(
    s,
    bubbles,
    rng,
    options.beojjiHome ?? BEOJJI_HOME,
    options.beojjiCooldownS,
  );
  const schedule = new CampusSchedule(s, bubbles, rng);
  const reactions = new PedestrianReactions(s, bubbles, rng);
  const view = new BeojjiView(s, headless);

  let lastTickMs = 0;
  let lastFrameMs = 0;
  let disposed = false;

  const controller: StreetLifeController = {
    beojji,
    schedule,
    reactions,
    bubbles,
    stats(): StreetLifeStats {
      return {
        lastTickMs,
        lastFrameMs,
        activeBubbles: bubbles.count,
        activeReactions: reactions.activeCount,
        schedulePeds: schedule.count,
      };
    },
    snapshot() {
      return {
        beojji: beojji.snapshot(),
        schedule: schedule.snapshot(),
        reactions: reactions.snapshot(),
        bubbles: bubbles.list(),
      };
    },
  };

  return {
    name: 'street_life',
    async init() {
      disposed = false;
      beojji.init();
      reactions.init();
      controllers.set(s, controller);
    },
    tick: {
      script({ dt }) {
        if (disposed) return;
        const t0 = performance.now();
        bubbles.tick(dt);
        beojji.tick(dt);
        schedule.tick(dt);
        reactions.tick(dt);
        lastTickMs = performance.now() - t0;
      },
      resolve() {
        if (disposed) return;
        const t0 = performance.now();
        beojji.resolve();
        reactions.resolve();
        lastTickMs += performance.now() - t0;
      },
    },
    frame: {
      animate(ctx) {
        if (disposed) return;
        const t0 = performance.now();
        view.frame(ctx, beojji.entityId, beojji.currentMode, beojji.isPurring, beojji.happyRemainingS);
        lastFrameMs = performance.now() - t0;
      },
      ui(ctx) {
        if (disposed) return;
        const t0 = performance.now();
        bubbles.frame(ctx);
        lastFrameMs += performance.now() - t0;
      },
    },
    reset(seed) {
      if (disposed) return;
      reactions.reset();
      schedule.reset();
      beojji.reset(seed);
      bubbles.clear();
      lastTickMs = 0;
      lastFrameMs = 0;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      reactions.dispose();
      schedule.dispose();
      beojji.dispose();
      view.dispose();
      bubbles.dispose();
      controllers.delete(s);
    },
  };
}

export const createModule: ModuleFactory = (s) => createStreetLife(s);

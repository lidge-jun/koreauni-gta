import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { DogBarkSynth } from './audio.ts';
import { CampusAnimalsSim } from './behaviors.ts';
import type { PetDogResult } from './behaviors.ts';
import { CampusAnimalBubbles } from './bubbles.ts';
import { CULL_DISTANCE_M } from './types.ts';
import type {
  CampusAnimalsOptions,
  CampusAnimalsStats,
  DogRuntime,
  DogSpeechBubble,
  PigeonRuntime,
  SquirrelRuntime,
} from './types.ts';
import { CampusAnimalsView } from './view.ts';

export interface CampusAnimalsController {
  readonly sim: CampusAnimalsSim;
  readonly view: CampusAnimalsView;
  readonly bubbles: CampusAnimalBubbles;
  readonly barkSynth: DogBarkSynth;
  squirrels(): readonly SquirrelRuntime[];
  dogs(): readonly DogRuntime[];
  pigeons(): readonly PigeonRuntime[];
  petDog(dogId: string): PetDogResult;
  stats(): CampusAnimalsStats;
  snapshot(): {
    readonly squirrels: readonly SquirrelRuntime[];
    readonly dogs: readonly DogRuntime[];
    readonly pigeons: readonly PigeonRuntime[];
    readonly bubbles: readonly Readonly<DogSpeechBubble>[];
    readonly stats: CampusAnimalsStats;
  };
}

const controllers = new WeakMap<Services, CampusAnimalsController>();

/** Accessor for tests and tooling to inspect the running campus_animals module on a Services instance. */
export const campusAnimalsOf = (s: Services): CampusAnimalsController | null => controllers.get(s) ?? null;

/**
 * Independent GameModule 'campus_animals' (W5-CREATURES):
 * - 3 Squirrels: 다람쥐길(-216, -124 인근) & 애기능 숲길 (hop, 5m run-flee to tree/bush, quiet stare)
 * - 3 Neighborhood Dogs: 법후 · 참살이 외곽 · 제기동 평상 인근 (walk, E-key pet with Korean bubble + Web Audio bark)
 * - 12 Pigeons: 중앙광장 · 시계탑 · 본관 잔디 (peck, 4.5m player/vehicle spook -> 6..10m takeoff circle & distant land)
 * - 3D GLB automatic upgrade slots (`creatures.live_squirrel` | `creatures.alley_dog` | `creatures.campus_pigeon`)
 *   with <= 8 draw-call multi-part InstancedMesh fallback, 0 PointLights, 60m culling, and 0 dispose leaks.
 */
export function createCampusAnimals(s: Services, options: CampusAnimalsOptions = {}): GameModule {
  const headless = options.headless ?? false;
  const rng = s.random('campus_animals');
  const bubbles = new CampusAnimalBubbles(s, headless);
  const barkSynth = new DogBarkSynth(options.audioContext);
  const sim = new CampusAnimalsSim(s, rng, bubbles, barkSynth, options.dogCooldownS);
  const view = new CampusAnimalsView(s, headless, options.cullDistanceM ?? CULL_DISTANCE_M);

  let lastTickMs = 0;
  let lastFrameMs = 0;
  let disposed = false;

  const controller: CampusAnimalsController = {
    sim,
    view,
    bubbles,
    barkSynth,
    squirrels: () => sim.squirrelList(),
    dogs: () => sim.dogList(),
    pigeons: () => sim.pigeonList(),
    petDog: (dogId) => sim.petDog(dogId),
    stats(): CampusAnimalsStats {
      return {
        squirrelCount: sim.squirrelCount,
        dogCount: sim.dogCount,
        pigeonCount: sim.pigeonCount,
        totalAnimals: sim.squirrelCount + sim.dogCount + sim.pigeonCount,
        activeBubbles: bubbles.count,
        barkCount: barkSynth.totalBarks,
        lastTickMs,
        lastFrameMs,
        view: view.stats(),
      };
    },
    snapshot() {
      return {
        squirrels: sim.squirrelList(),
        dogs: sim.dogList(),
        pigeons: sim.pigeonList(),
        bubbles: bubbles.list(),
        stats: controller.stats(),
      };
    },
  };

  return {
    name: 'campus_animals',
    async init() {
      disposed = false;
      sim.init();
      await view.init(sim.squirrelCount, sim.dogCount, sim.pigeonCount);
      if (disposed) {
        view.dispose();
        return;
      }
      controllers.set(s, controller);
    },
    tick: {
      script({ dt }) {
        if (disposed) return;
        const t0 = performance.now();
        bubbles.tick(dt);
        sim.tick(dt);
        lastTickMs = performance.now() - t0;
      },
      resolve() {
        if (disposed) return;
        const t0 = performance.now();
        sim.resolve();
        lastTickMs += performance.now() - t0;
      },
    },
    frame: {
      animate({ frameDt }) {
        if (disposed) return;
        const t0 = performance.now();
        view.frame(frameDt, sim.squirrelList(), sim.dogList(), sim.pigeonList());
        lastFrameMs = performance.now() - t0;
      },
      ui() {
        if (disposed) return;
        const t0 = performance.now();
        bubbles.frame();
        lastFrameMs += performance.now() - t0;
      },
    },
    reset() {
      if (disposed) return;
      bubbles.clear();
      sim.reset();
      lastTickMs = 0;
      lastFrameMs = 0;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      sim.dispose();
      view.dispose();
      bubbles.dispose();
      barkSynth.dispose();
      controllers.delete(s);
    },
  };
}

export const createModule: ModuleFactory = (s) => createCampusAnimals(s);

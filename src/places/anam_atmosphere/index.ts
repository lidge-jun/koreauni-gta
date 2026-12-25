import { Group, InstancedMesh } from 'three/webgpu';
import type { GameModule, Services } from '../../contracts/loop.ts';
import {
  CAMERA_RADIUS,
  MAX_DRAW_CALLS,
  MAX_LEAVES,
  MAX_RIPPLES,
  MAX_SNOWFLAKES,
  MAX_UMBRELLAS,
  RAIN_EFFECT_THRESHOLD,
  RIPPLE_RADIUS,
  computeSnowIntensity,
  dawnFogFactor,
} from './config.ts';
import type { AtmosphereSeason } from './config.ts';
import { DawnGroundFog } from './dawn_fog.ts';
import { AutumnLeaves } from './leaves.ts';
import { RainRipples } from './rain_ripples.ts';
import { WinterSnow } from './snow.ts';
import { PedestrianUmbrellas } from './umbrellas.ts';

export interface AtmosphereStats {
  readonly totalMeshes: number;
  readonly activeDrawCalls: number;
  readonly leaves: number;
  readonly ginkgoLeaves: number;
  readonly mapleLeaves: number;
  readonly vortexEvents: number;
  readonly ripples: number;
  readonly umbrellas: number;
  readonly fogCards: number;
  readonly snowflakes: number;
  readonly dawnFogFactor: number;
  readonly snowIntensity: number;
}

/**
 * Coordinates Anam seasonal & weather atmospheric effects within a strict 6-draw-call budget
 * and 50m camera simulation radius.
 */
export class AnamAtmosphere {
  readonly root = new Group();
  readonly leaves: AutumnLeaves;
  readonly ripples: RainRipples;
  readonly umbrellas: PedestrianUmbrellas;
  readonly dawnFog: DawnGroundFog;
  readonly snow: WinterSnow;

  private readonly s: Services;
  private rng: () => number;
  private season: AtmosphereSeason = 'autumn';
  private snowOverride: number | null = null;
  private temperatureC: number | null = null;
  private lastSnowTarget = 0;
  private disposed = false;

  constructor(s: Services) {
    this.s = s;
    this.rng = s.random('anam_atmosphere');
    this.root.name = 'anam_atmosphere';
    s.scene.add(this.root);

    this.leaves = new AutumnLeaves(this.root);
    this.ripples = new RainRipples(this.root);
    this.umbrellas = new PedestrianUmbrellas(this.root);
    this.dawnFog = new DawnGroundFog(this.root);
    this.snow = new WinterSnow(this.root);
  }

  initFromWorld(): void {
    this.leaves.initFromWorld(this.s);
    this.dawnFog.initFromWorld(this.s);
  }

  setSeason(season: AtmosphereSeason): void {
    this.season = season;
  }

  /** Set explicit snow intensity (0..1), or null to return to automatic clock/weather logic. */
  setSnow(intensity: number | null): void {
    this.snowOverride = intensity;
  }

  /** Set optional ambient temperature in Celsius, or null for automatic inference. */
  setTemperatureC(tempC: number | null): void {
    this.temperatureC = tempC;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  /** Total InstancedMesh / Mesh objects registered under root (must stay <= MAX_DRAW_CALLS). */
  totalDrawCalls(): number {
    let n = 0;
    this.root.traverse((o) => {
      if (o instanceof InstancedMesh) n++;
    });
    return n;
  }

  /** Active draw calls visible this frame (always <= totalDrawCalls() <= MAX_DRAW_CALLS). */
  activeDrawCalls(): number {
    return this.leaves.visibleDrawCalls
      + this.ripples.visibleDrawCalls
      + this.umbrellas.visibleDrawCalls
      + this.dawnFog.visibleDrawCalls
      + this.snow.visibleDrawCalls;
  }

  stats(): AtmosphereStats {
    return {
      totalMeshes: this.totalDrawCalls(),
      activeDrawCalls: this.activeDrawCalls(),
      leaves: this.leaves.activeCount,
      ginkgoLeaves: this.leaves.activeGinkgo,
      mapleLeaves: this.leaves.activeMaple,
      vortexEvents: this.leaves.vortexEvents,
      ripples: this.ripples.activeCount,
      umbrellas: this.umbrellas.activeCount,
      fogCards: this.dawnFog.activeCount,
      snowflakes: this.snow.activeCount,
      dawnFogFactor: this.dawnFog.currentFactor,
      snowIntensity: this.snow.intensity,
    };
  }

  private resolveSnowTarget(): number {
    const ud = this.s.scene.userData as {
      anamSnow?: number | boolean;
      anamSeason?: AtmosphereSeason;
      anamTemperatureC?: number;
    };
    const season = ud.anamSeason ?? this.season;
    const temperatureC = typeof ud.anamTemperatureC === 'number' ? ud.anamTemperatureC : this.temperatureC;
    let snowOverride = this.snowOverride;
    if (snowOverride === null && ud.anamSnow !== undefined) {
      snowOverride = typeof ud.anamSnow === 'boolean' ? (ud.anamSnow ? 1 : 0) : ud.anamSnow;
    }
    return computeSnowIntensity(this.s.environment, { season, snowOverride, temperatureC });
  }

  update(frameDt: number): void {
    if (this.disposed) return;
    const dt = Math.min(0.1, Math.max(0, frameDt));
    if (dt <= 0) return;

    this.lastSnowTarget = this.resolveSnowTarget();
    this.leaves.update(this.s, dt, this.lastSnowTarget, this.rng);
    this.ripples.update(this.s, dt, this.rng);
    this.umbrellas.update(this.s, dt);
    this.dawnFog.update(this.s, dt);
    this.snow.update(this.s, dt, this.lastSnowTarget, this.rng);
  }

  reset(): void {
    if (this.disposed) return;
    this.rng = this.s.random('anam_atmosphere');
    this.leaves.reset();
    this.ripples.reset();
    this.umbrellas.reset();
    this.dawnFog.reset();
    this.snow.reset();
    this.lastSnowTarget = 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.leaves.dispose();
    this.ripples.dispose();
    this.umbrellas.dispose();
    this.dawnFog.dispose();
    this.snow.dispose();
    this.root.clear();
    this.root.removeFromParent();
  }
}

export function createAnamAtmosphere(s: Services): GameModule & { readonly system: AnamAtmosphere | null } {
  let system: AnamAtmosphere | null = null;
  return {
    name: 'anam_atmosphere',
    get system(): AnamAtmosphere | null {
      return system;
    },
    async init(): Promise<void> {
      system = new AnamAtmosphere(s);
      system.initFromWorld();
    },
    frame: {
      animate({ frameDt }): void {
        system?.update(frameDt);
      },
    },
    reset(): void {
      system?.reset();
    },
    dispose(): void {
      system?.dispose();
      system = null;
    },
  };
}

export {
  AutumnLeaves,
  DawnGroundFog,
  PedestrianUmbrellas,
  RainRipples,
  WinterSnow,
  CAMERA_RADIUS,
  MAX_DRAW_CALLS,
  MAX_LEAVES,
  MAX_RIPPLES,
  MAX_SNOWFLAKES,
  MAX_UMBRELLAS,
  RAIN_EFFECT_THRESHOLD,
  RIPPLE_RADIUS,
  computeSnowIntensity,
  dawnFogFactor,
};
export type { AtmosphereSeason };

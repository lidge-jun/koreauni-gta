import { interactionsOf } from '../hero_interactions/types.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import { yawOf } from '../../contracts/math.ts';
import type { GroundHit } from '../../contracts/world.ts';
import type { DogBarkSynth } from './audio.ts';
import type { CampusAnimalBubbles } from './bubbles.ts';
import { DOG_SPECS, PIGEON_FLOCK_LANDINGS, PIGEON_SPECS, SQUIRREL_SPECS } from './catalog.ts';
import {
  DOG_GREET_RADIUS_M,
  PIGEON_MAX_CRUISE_ALT_M,
  PIGEON_MIN_CRUISE_ALT_M,
  PIGEON_SPOOK_RADIUS_M,
  SQUIRREL_REACT_RADIUS_M,
  SQUIRREL_RUN_SPEED_MPS,
  clamp,
  dist2D,
  pick,
  wrapAngle,
} from './types.ts';
import type {
  CreatureAnimClip,
  DogRuntime,
  DogSpec,
  PigeonRuntime,
  PigeonSpec,
  Spot,
  SquirrelRuntime,
  SquirrelSpec,
} from './types.ts';

const DEFAULT_DOG_COOLDOWN_S = 1.2;
const ROAD_CLEARANCE_M = 0.65;
const MAX_STEP_SLOPE_M = 0.9;
const TURN_OFFSETS = [0, 0.4, -0.4, 0.85, -0.85, 1.35, -1.35] as const;

interface MutableSquirrel {
  readonly spec: SquirrelSpec;
  x: number;
  y: number;
  z: number;
  groundY: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  state: SquirrelRuntime['state'];
  hopPhase: number;
  hopHeight: number;
  alertness: number;
  waypointIdx: number;
  stateTimerS: number;
  fleeTarget: Spot | null;
  visible: boolean;
}

interface MutableDog {
  readonly spec: DogSpec;
  x: number;
  y: number;
  z: number;
  groundY: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  state: DogRuntime['state'];
  gaitPhase: number;
  wagPhase: number;
  wagRate: number;
  waypointIdx: number;
  pauseTimerS: number;
  pettedS: number;
  petCount: number;
  interactCooldownS: number;
  greetBubbleCooldownS: number;
  visible: boolean;
}

interface MutablePigeon {
  readonly spec: PigeonSpec;
  x: number;
  y: number;
  z: number;
  groundY: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  state: PigeonRuntime['state'];
  altitude: number;
  targetAltitude: number;
  flapPhase: number;
  peckPhase: number;
  walkPhase: number;
  stateTimerS: number;
  staggerSpookS: number;
  landedAt: Spot;
  localTarget: Spot;
  orbitCenter: Spot;
  orbitRadius: number;
  orbitAngle: number;
  orbitDir: number;
  orbitRemainingS: number;
  landingTarget: Spot;
  threatX: number;
  threatZ: number;
  visible: boolean;
}

export interface PetDogResult {
  readonly performed: boolean;
  readonly dogId: string;
  readonly petCount: number;
  readonly line: string | null;
  readonly barked: boolean;
}

/**
 * Deterministic behavioral simulation for all 18 living campus animals:
 * - 3 Squirrels: hopping patrol, 5m run-flee to tree/bush, 5m quiet approach stop-and-stare
 * - 3 Neighborhood Dogs: gentle walk, greet & E-key pet (Korean speech bubble + Web Audio bark)
 * - 12 Pigeons: ground pecking, 4.5m player/vehicle spook -> 6..10m takeoff, soaring circle, distant landing
 */
export class CampusAnimalsSim {
  private readonly s: Services;
  private readonly rng: () => number;
  private readonly bubbles: CampusAnimalBubbles;
  private readonly barkSynth: DogBarkSynth;
  private readonly dogCooldownS: number;
  private readonly nearVehicles: EntityId[] = [];

  private readonly squirrels: MutableSquirrel[] = [];
  private readonly dogs: MutableDog[] = [];
  private readonly pigeons: MutablePigeon[] = [];

  private prevPlayer: { x: number; z: number } | null = null;
  private pendingPrompt: { key: string; text: string } | null = null;
  private initialized = false;

  constructor(
    s: Services,
    rng: () => number,
    bubbles: CampusAnimalBubbles,
    barkSynth: DogBarkSynth,
    dogCooldownS = DEFAULT_DOG_COOLDOWN_S,
  ) {
    this.s = s;
    this.rng = rng;
    this.bubbles = bubbles;
    this.barkSynth = barkSynth;
    this.dogCooldownS = dogCooldownS;
  }

  init(): void {
    this.squirrels.length = 0;
    this.dogs.length = 0;
    this.pigeons.length = 0;
    this.prevPlayer = null;
    this.pendingPrompt = null;

    for (const spec of SQUIRREL_SPECS) {
      const gy = this.resolveInitialGroundY(spec.home[0], spec.home[1]);
      this.squirrels.push({
        spec,
        x: spec.home[0],
        y: gy,
        z: spec.home[1],
        groundY: gy,
        yaw: this.rng() * Math.PI * 2,
        pitch: 0,
        roll: 0,
        speed: 0,
        state: 'hop',
        hopPhase: this.rng(),
        hopHeight: 0,
        alertness: 0,
        waypointIdx: 1 % spec.patrol.length,
        stateTimerS: 0.6 + this.rng() * 1.4,
        fleeTarget: null,
        visible: true,
      });
    }

    for (const spec of DOG_SPECS) {
      const gy = this.resolveInitialGroundY(spec.home[0], spec.home[1]);
      this.dogs.push({
        spec,
        x: spec.home[0],
        y: gy,
        z: spec.home[1],
        groundY: gy,
        yaw: this.rng() * Math.PI * 2,
        pitch: 0,
        roll: 0,
        speed: 0,
        state: 'walk',
        gaitPhase: this.rng(),
        wagPhase: this.rng() * Math.PI * 2,
        wagRate: 3.2,
        waypointIdx: 1 % spec.patrol.length,
        pauseTimerS: 0,
        pettedS: 0,
        petCount: 0,
        interactCooldownS: 0,
        greetBubbleCooldownS: 0,
        visible: true,
      });
    }

    for (const spec of PIGEON_SPECS) {
      const gy = this.resolveInitialGroundY(spec.home[0], spec.home[1]);
      this.pigeons.push({
        spec,
        x: spec.home[0],
        y: gy,
        z: spec.home[1],
        groundY: gy,
        yaw: this.rng() * Math.PI * 2,
        pitch: 0,
        roll: 0,
        speed: 0,
        state: 'peck',
        altitude: 0,
        targetAltitude: PIGEON_MIN_CRUISE_ALT_M + this.rng() * (PIGEON_MAX_CRUISE_ALT_M - PIGEON_MIN_CRUISE_ALT_M),
        flapPhase: this.rng(),
        peckPhase: this.rng() * Math.PI * 2,
        walkPhase: this.rng(),
        stateTimerS: 1.5 + this.rng() * 2.5,
        staggerSpookS: 0,
        landedAt: spec.home,
        localTarget: spec.home,
        orbitCenter: spec.home,
        orbitRadius: 7.5,
        orbitAngle: 0,
        orbitDir: 1,
        orbitRemainingS: 0,
        landingTarget: spec.home,
        threatX: spec.home[0],
        threatZ: spec.home[1],
        visible: true,
      });
    }

    this.initialized = true;
  }

  private resolveInitialGroundY(x: number, z: number): number {
    const g = this.s.world.ground(x, z);
    if (g && Number.isFinite(g.y)) return g.y;
    const h = this.s.world.terrainHeight(x, z);
    return Number.isFinite(h) ? h : 0;
  }

  /**
   * Validates that (x, z) is on valid world.json ground, outside every building,
   * and clear of every drivable road carriageway.
   */
  private safeGround(x: number, z: number, refY?: number): GroundHit | null {
    if (this.s.world.buildingAt(x, z) !== null) return null;
    const g = this.s.world.ground(x, z, refY !== undefined ? refY + 0.5 : undefined);
    if (!g || !Number.isFinite(g.y)) return null;
    if (refY !== undefined && Math.abs(g.y - refY) > MAX_STEP_SLOPE_M) return null;
    const road = this.s.world.nearestRoad(x, z, { drivable: true, maxDistance: 16 });
    if (road && road.distance - road.width * 0.5 < ROAD_CLEARANCE_M) return null;
    return g;
  }

  /** Moves an animal horizontally toward (tx, tz) while strictly respecting building/road/terrain clearance. */
  private stepGround(
    a: { x: number; z: number; groundY: number; yaw: number; speed: number },
    tx: number,
    tz: number,
    wantSpeed: number,
    dt: number,
    turnRate = 8.0,
  ): boolean {
    const dx = tx - a.x;
    const dz = tz - a.z;
    const dist = Math.hypot(dx, dz);
    if (wantSpeed <= 0.02 || dist <= 0.06) {
      a.speed = 0;
      return dist <= 0.15;
    }

    const stepDist = Math.min(wantSpeed * dt, dist);
    const baseAngle = Math.atan2(dx, dz);
    for (const offset of TURN_OFFSETS) {
      const ang = baseAngle + offset;
      const nx = a.x + Math.sin(ang) * stepDist;
      const nz = a.z + Math.cos(ang) * stepDist;
      const g = this.safeGround(nx, nz, a.groundY);
      if (!g) continue;
      a.x = nx;
      a.z = nz;
      a.groundY = g.y;
      a.speed = wantSpeed;
      const wantYaw = yawOf(Math.sin(ang), Math.cos(ang));
      a.yaw += clamp(wrapAngle(wantYaw - a.yaw), -turnRate * dt, turnRate * dt);
      return dist - stepDist <= 0.2;
    }

    a.speed = 0;
    return false;
  }

  private facePoint(a: { x: number; z: number; yaw: number }, tx: number, tz: number, dt: number, turnRate = 9.0): void {
    const dx = tx - a.x;
    const dz = tz - a.z;
    if (dx * dx + dz * dz < 1e-6) return;
    const wantYaw = yawOf(dx, dz);
    a.yaw += clamp(wrapAngle(wantYaw - a.yaw), -turnRate * dt, turnRate * dt);
  }

  /** Programmatic or E-key dog petting: Korean speech bubble + Web Audio bark + happy wag. */
  petDog(dogId: string): PetDogResult {
    const dog = this.dogs.find((d) => d.spec.id === dogId);
    if (!dog || dog.interactCooldownS > 0) {
      return { performed: false, dogId, petCount: dog?.petCount ?? 0, line: null, barked: false };
    }
    dog.state = 'petted';
    dog.pettedS = 2.6;
    dog.petCount += 1;
    interactionsOf(this.s)?.play('inspectPickup', dog.x, dog.z, 'pet');
    dog.interactCooldownS = this.dogCooldownS;
    dog.speed = 0;
    dog.wagRate = 12.5;

    const line = pick(dog.spec.petLines, this.rng);
    this.bubbles.show(dog.spec.id, dog.spec.name, line, { x: dog.x, y: dog.y, z: dog.z }, 2.8, 0.95);
    const barked = this.barkSynth.playBark(dog.spec.barkPitch, 1.0);
    return { performed: true, dogId: dog.spec.id, petCount: dog.petCount, line, barked };
  }

  private tickSquirrels(
    dt: number,
    playerX: number,
    playerZ: number,
    playerSpeed: number,
    playerRunning: boolean,
  ): void {
    for (const sq of this.squirrels) {
      const dPlayer = dist2D(sq.x, sq.z, playerX, playerZ);
      const nearPlayer = dPlayer <= SQUIRREL_REACT_RADIUS_M;

      if (nearPlayer && playerRunning) {
        // Startled by running player within 5m -> flee toward tree/bush shelter!
        if (sq.state !== 'flee') {
          sq.state = 'flee';
          sq.fleeTarget = this.chooseSquirrelRefuge(sq, playerX, playerZ);
        }
        sq.stateTimerS = 2.4;
      } else if (nearPlayer && sq.state !== 'flee') {
        // Quiet approach within 5m -> stop and stare curiously!
        sq.state = 'stare';
        sq.stateTimerS = 0.6;
      } else if (sq.state === 'stare' && dPlayer > SQUIRREL_REACT_RADIUS_M + 0.6) {
        sq.state = 'hop';
        sq.stateTimerS = 1.0;
      }

      if (sq.state === 'flee') {
        sq.alertness = clamp(sq.alertness + dt * 6, 0, 1);
        const target = sq.fleeTarget ?? sq.spec.shelter;
        const arrived = this.stepGround(sq, target[0], target[1], 5.4, dt, 12.0);
        if (!arrived && sq.speed > 0.1) {
          sq.hopPhase = (sq.hopPhase + dt * 5.2) % 1;
          sq.hopHeight = Math.sin(sq.hopPhase * Math.PI) * 0.28;
        } else {
          sq.hopHeight = 0;
          sq.speed = 0;
          this.facePoint(sq, playerX, playerZ, dt, 8.0);
          sq.stateTimerS -= dt;
          if (sq.stateTimerS <= 0 && dPlayer > SQUIRREL_REACT_RADIUS_M + 1.5) {
            sq.state = 'hop';
            sq.fleeTarget = null;
          }
        }
        sq.y = sq.groundY + sq.hopHeight;
        continue;
      }

      if (sq.state === 'stare') {
        sq.speed = 0;
        sq.hopHeight = Math.max(0, sq.hopHeight - dt * 2.4);
        sq.alertness = clamp(sq.alertness + dt * 5, 0, 1);
        this.facePoint(sq, playerX, playerZ, dt, 10.0);
        sq.y = sq.groundY + sq.hopHeight;
        continue;
      }

      // Normal hopping / nibbling patrol
      sq.alertness = clamp(sq.alertness - dt * 3, 0, 1);
      if (sq.state === 'pause') {
        sq.speed = 0;
        sq.hopHeight = 0;
        sq.stateTimerS -= dt;
        if (sq.stateTimerS <= 0) {
          sq.state = 'hop';
          sq.waypointIdx = (sq.waypointIdx + 1) % sq.spec.patrol.length;
        }
      } else {
        const wp = sq.spec.patrol[sq.waypointIdx]!;
        const arrived = this.stepGround(sq, wp[0], wp[1], 2.1, dt, 9.0);
        if (sq.speed > 0.1) {
          sq.hopPhase = (sq.hopPhase + dt * 3.4) % 1;
          sq.hopHeight = Math.sin(sq.hopPhase * Math.PI) * 0.22;
        } else {
          sq.hopHeight = 0;
        }
        if (arrived || sq.speed < 0.05) {
          sq.state = 'pause';
          sq.stateTimerS = 1.0 + this.rng() * 1.8;
          sq.hopHeight = 0;
          sq.speed = 0;
        }
      }
      sq.y = sq.groundY + sq.hopHeight;
    }
  }

  private chooseSquirrelRefuge(sq: MutableSquirrel, threatX: number, threatZ: number): Spot {
    const sh = sq.spec.shelter;
    const dShelterThreat = dist2D(sh[0], sh[1], threatX, threatZ);
    const dCurrThreat = dist2D(sq.x, sq.z, threatX, threatZ);
    // Prefer shelter if it moves away from player or is well clear
    if (dShelterThreat >= dCurrThreat * 0.85 && this.safeGround(sh[0], sh[1], sq.groundY)) {
      return sh;
    }
    // Otherwise pick the farthest safe patrol/away candidate from the player
    let best: Spot = sh;
    let bestScore = dShelterThreat;
    const dx = sq.x - threatX;
    const dz = sq.z - threatZ;
    const len = Math.hypot(dx, dz) || 1;
    for (const dist of [5.5, 4.0, 2.8]) {
      const cx = sq.x + (dx / len) * dist;
      const cz = sq.z + (dz / len) * dist;
      if (this.safeGround(cx, cz, sq.groundY)) {
        const sc = dist2D(cx, cz, threatX, threatZ);
        if (sc > bestScore) {
          bestScore = sc;
          best = [cx, cz];
        }
      }
    }
    for (const pt of sq.spec.patrol) {
      const sc = dist2D(pt[0], pt[1], threatX, threatZ);
      if (sc > bestScore && this.safeGround(pt[0], pt[1], sq.groundY)) {
        bestScore = sc;
        best = pt;
      }
    }
    return best;
  }

  private tickDogs(
    dt: number,
    playerX: number,
    playerZ: number,
    playerOnFoot: boolean,
  ): void {
    let closestInteractDog: MutableDog | null = null;
    let closestDist = Infinity;

    for (const dog of this.dogs) {
      dog.interactCooldownS = Math.max(0, dog.interactCooldownS - dt);
      dog.greetBubbleCooldownS = Math.max(0, dog.greetBubbleCooldownS - dt);
      dog.pettedS = Math.max(0, dog.pettedS - dt);

      const dPlayer = dist2D(dog.x, dog.z, playerX, playerZ);
      const canInteract = playerOnFoot && dPlayer <= dog.spec.interactRadius && dog.interactCooldownS <= 0;
      if (canInteract && dPlayer < closestDist) {
        closestDist = dPlayer;
        closestInteractDog = dog;
      }

      if (dog.pettedS > 0) {
        dog.state = 'petted';
        dog.speed = 0;
        dog.wagRate = 12.5;
        this.facePoint(dog, playerX, playerZ, dt, 8.5);
      } else if (playerOnFoot && dPlayer <= DOG_GREET_RADIUS_M) {
        const entered = dog.state !== 'greet';
        dog.state = 'greet';
        dog.speed = 0;
        dog.wagRate = 7.0;
        this.facePoint(dog, playerX, playerZ, dt, 7.0);
        if (entered && dog.greetBubbleCooldownS <= 0 && !this.bubbles.get(dog.spec.id)) {
          dog.greetBubbleCooldownS = 14.0;
          this.bubbles.show(
            dog.spec.id,
            dog.spec.name,
            pick(dog.spec.greetLines, this.rng),
            { x: dog.x, y: dog.y, z: dog.z },
            2.1,
            0.95,
          );
        }
      } else {
        dog.wagRate = 3.2;
        if (dog.state === 'greet' || dog.state === 'petted') {
          dog.state = 'walk';
        }
        if (dog.state === 'idle') {
          dog.speed = 0;
          dog.pauseTimerS -= dt;
          if (dog.pauseTimerS <= 0) {
            dog.state = 'walk';
            dog.waypointIdx = (dog.waypointIdx + 1) % dog.spec.patrol.length;
          }
        } else {
          const wp = dog.spec.patrol[dog.waypointIdx]!;
          const arrived = this.stepGround(dog, wp[0], wp[1], 1.15, dt, 5.5);
          if (dog.speed > 0.05) {
            dog.gaitPhase = (dog.gaitPhase + dt * dog.speed * 1.45) % 1;
          }
          if (arrived || dog.speed < 0.05) {
            dog.state = 'idle';
            dog.speed = 0;
            dog.pauseTimerS = 1.6 + this.rng() * 2.2;
          }
        }
      }

      dog.y = dog.groundY;
      dog.wagPhase = (dog.wagPhase + dt * dog.wagRate) % (Math.PI * 2);
      this.bubbles.updatePosition(dog.spec.id, { x: dog.x, y: dog.y, z: dog.z });
    }

    if (closestInteractDog) {
      this.pendingPrompt = { key: 'E', text: `${closestInteractDog.spec.name} 쓰다듬기` };
      if (this.s.input.pressed('interact')) {
        this.petDog(closestInteractDog.spec.id);
      }
    }
  }

  private detectPigeonThreat(
    pg: MutablePigeon,
    playerX: number,
    playerY: number,
    playerZ: number,
  ): { x: number; z: number } | null {
    const dPlayer = dist2D(pg.x, pg.z, playerX, playerZ);
    if (dPlayer <= PIGEON_SPOOK_RADIUS_M && Math.abs(pg.y - playerY) < 3.5) {
      return { x: playerX, z: playerZ };
    }
    this.nearVehicles.length = 0;
    this.s.entities.query(pg.x, pg.z, PIGEON_SPOOK_RADIUS_M + 1.0, [EntityKind.Vehicle], this.nearVehicles);
    for (let i = 0; i < this.nearVehicles.length; i++) {
      const v = this.s.entities.get(this.nearVehicles[i]!);
      if (!v) continue;
      if (dist2D(pg.x, pg.z, v.position.x, v.position.z) <= PIGEON_SPOOK_RADIUS_M) {
        return { x: v.position.x, z: v.position.z };
      }
    }
    return null;
  }

  private launchPigeon(pg: MutablePigeon, threatX: number, threatZ: number): void {
    pg.state = 'takeoff';
    pg.threatX = threatX;
    pg.threatZ = threatZ;
    pg.staggerSpookS = 0;
    // Target cruise altitude strictly in [6.0, 10.0] m above ground
    pg.targetAltitude =
      PIGEON_MIN_CRUISE_ALT_M + this.rng() * (PIGEON_MAX_CRUISE_ALT_M - PIGEON_MIN_CRUISE_ALT_M);
    pg.landingTarget = this.choosePigeonLanding(pg, threatX, threatZ);
    const awayX = pg.x - threatX;
    const awayZ = pg.z - threatZ;
    const len = Math.hypot(awayX, awayZ);
    if (len > 0.05) {
      pg.yaw = yawOf(awayX / len, awayZ / len);
    }
    pg.orbitDir = this.rng() < 0.5 ? 1 : -1;
    pg.orbitRadius = 6.5 + this.rng() * 4.5;
    pg.orbitRemainingS = 2.2 + this.rng() * 1.6;
    pg.speed = 6.8;

    // Ripple gentle flock startle to nearby grounded flockmates
    for (const mate of this.pigeons) {
      if (mate === pg || mate.spec.flock !== pg.spec.flock) continue;
      if ((mate.state === 'peck' || mate.state === 'walk') && mate.staggerSpookS <= 0) {
        if (dist2D(mate.x, mate.z, pg.x, pg.z) <= 3.8) {
          mate.staggerSpookS = 0.06 + this.rng() * 0.14;
          mate.threatX = threatX;
          mate.threatZ = threatZ;
        }
      }
    }
  }

  private choosePigeonLanding(pg: MutablePigeon, threatX: number, threatZ: number): Spot {
    const pool = PIGEON_FLOCK_LANDINGS[pg.spec.flock];
    let best: Spot = pg.spec.home;
    let bestScore = -Infinity;
    for (const cand of pool) {
      if (!this.safeGround(cand[0], cand[1])) continue;
      const dThreat = dist2D(cand[0], cand[1], threatX, threatZ);
      const dSelf = dist2D(cand[0], cand[1], pg.x, pg.z);
      // Sweet spot: 12..34m away from threat (far enough to feel clearly displaced, close enough to watch land)
      const distScore = dThreat <= 34 ? dThreat * 1.4 : 34 * 1.4 - (dThreat - 34) * 0.6;
      const score = distScore + Math.min(dSelf, 24) * 0.4 + this.rng() * 2.5;
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    // Add slight safe random offset so pigeons don't stack identically on one point
    for (let tries = 0; tries < 4; tries++) {
      const ang = this.rng() * Math.PI * 2;
      const r = 0.6 + this.rng() * 1.1;
      const ox = best[0] + Math.cos(ang) * r;
      const oz = best[1] + Math.sin(ang) * r;
      if (this.safeGround(ox, oz)) return [ox, oz];
    }
    return best;
  }

  private tickPigeons(dt: number, playerX: number, playerY: number, playerZ: number): void {
    for (const pg of this.pigeons) {
      if (pg.state === 'peck' || pg.state === 'walk') {
        // Check direct threat (player or vehicle within 4.5m) or staggered flock startle
        const threat = this.detectPigeonThreat(pg, playerX, playerY, playerZ);
        if (threat) {
          this.launchPigeon(pg, threat.x, threat.z);
        } else if (pg.staggerSpookS > 0) {
          pg.staggerSpookS -= dt;
          if (pg.staggerSpookS <= 0) {
            this.launchPigeon(pg, pg.threatX, pg.threatZ);
          }
        }
      }

      if (pg.state === 'takeoff') {
        pg.flapPhase = (pg.flapPhase + dt * 15.0) % 1;
        const climbSpeed = 4.6;
        pg.altitude = Math.min(pg.targetAltitude, pg.altitude + climbSpeed * dt);
        const fwdSpeed = 7.4;
        pg.speed = fwdSpeed;
        const fx = -Math.sin(pg.yaw);
        const fz = -Math.cos(pg.yaw);
        pg.x += fx * fwdSpeed * dt;
        pg.z += fz * fwdSpeed * dt;
        pg.groundY = this.resolveInitialGroundY(pg.x, pg.z);
        pg.y = pg.groundY + pg.altitude;
        pg.pitch = 0.28;
        pg.roll = 0;

        if (pg.altitude >= pg.targetAltitude * 0.94) {
          pg.state = 'circle';
          // Establish smooth tangent orbit center perpendicular to current heading
          const perpX = -fz * pg.orbitDir;
          const perpZ = fx * pg.orbitDir;
          pg.orbitCenter = [pg.x + perpX * pg.orbitRadius, pg.z + perpZ * pg.orbitRadius];
          pg.orbitAngle = Math.atan2(pg.z - pg.orbitCenter[1], pg.x - pg.orbitCenter[0]);
        }
        continue;
      }

      if (pg.state === 'circle') {
        pg.flapPhase = (pg.flapPhase + dt * 9.5) % 1;
        const cruiseSpeed = 8.4;
        pg.speed = cruiseSpeed;
        const angularVel = (cruiseSpeed / Math.max(4, pg.orbitRadius)) * pg.orbitDir;
        pg.orbitAngle += angularVel * dt;
        const nextX = pg.orbitCenter[0] + Math.cos(pg.orbitAngle) * pg.orbitRadius;
        const nextZ = pg.orbitCenter[1] + Math.sin(pg.orbitAngle) * pg.orbitRadius;
        const dx = nextX - pg.x;
        const dz = nextZ - pg.z;
        pg.x = nextX;
        pg.z = nextZ;
        if (dx * dx + dz * dz > 1e-6) {
          pg.yaw = yawOf(dx, dz);
        }
        pg.groundY = this.resolveInitialGroundY(pg.x, pg.z);
        // Gentle thermal bob within [6, 10]m AGL
        const bob = Math.sin(pg.orbitAngle * 2) * 0.25;
        pg.altitude = clamp(pg.targetAltitude + bob, PIGEON_MIN_CRUISE_ALT_M, PIGEON_MAX_CRUISE_ALT_M);
        pg.y = pg.groundY + pg.altitude;
        pg.pitch = 0.04;
        pg.roll = -pg.orbitDir * 0.28;

        pg.orbitRemainingS -= dt;
        if (pg.orbitRemainingS <= 0) {
          pg.state = 'land';
        }
        continue;
      }

      if (pg.state === 'land') {
        pg.flapPhase = (pg.flapPhase + dt * 11.5) % 1;
        const tx = pg.landingTarget[0];
        const tz = pg.landingTarget[1];
        const dx = tx - pg.x;
        const dz = tz - pg.z;
        const dist = Math.hypot(dx, dz);
        const glideSpeed = clamp(dist * 1.5, 3.6, 10.5);
        pg.speed = glideSpeed;

        if (dist > 0.25) {
          const step = Math.min(glideSpeed * dt, dist);
          pg.x += (dx / dist) * step;
          pg.z += (dz / dist) * step;
          const wantYaw = yawOf(dx, dz);
          pg.yaw += clamp(wrapAngle(wantYaw - pg.yaw), -7.5 * dt, 7.5 * dt);
        } else {
          pg.x = tx;
          pg.z = tz;
        }

        pg.groundY = this.resolveInitialGroundY(pg.x, pg.z);
        // Smooth glide slope proportional to remaining distance, descending rapidly once overhead
        const desiredAlt = dist <= 1.2 ? 0 : clamp(dist * 0.4, 0, pg.targetAltitude);
        const descentRate = Math.max(3.2, (pg.altitude - desiredAlt) * 2.8);
        pg.altitude = Math.max(0, pg.altitude - descentRate * dt);
        pg.y = pg.groundY + pg.altitude;
        pg.pitch = -0.18;
        pg.roll *= Math.max(0, 1 - dt * 6);

        if (dist <= 0.4 && pg.altitude <= 0.08) {
          pg.x = tx;
          pg.z = tz;
          pg.groundY = this.resolveInitialGroundY(tx, tz);
          pg.altitude = 0;
          pg.y = pg.groundY;
          pg.pitch = 0;
          pg.roll = 0;
          pg.speed = 0;
          pg.landedAt = [tx, tz];
          pg.localTarget = [tx, tz];
          pg.state = 'peck';
          pg.stateTimerS = 1.6 + this.rng() * 2.2;
        }
        continue;
      }

      // Grounded states: 'peck' and 'walk'
      pg.altitude = 0;
      pg.roll = 0;
      if (pg.state === 'peck') {
        pg.speed = 0;
        pg.peckPhase = (pg.peckPhase + dt * 5.8) % (Math.PI * 2);
        const peckDip = Math.max(0, Math.sin(pg.peckPhase));
        pg.pitch = -peckDip * 0.42;
        pg.stateTimerS -= dt;
        if (pg.stateTimerS <= 0) {
          const ang = this.rng() * Math.PI * 2;
          const rad = 0.6 + this.rng() * 1.4;
          const cx = pg.landedAt[0] + Math.cos(ang) * rad;
          const cz = pg.landedAt[1] + Math.sin(ang) * rad;
          if (this.safeGround(cx, cz, pg.groundY)) {
            pg.localTarget = [cx, cz];
            pg.state = 'walk';
            pg.stateTimerS = 1.5 + this.rng() * 1.5;
          } else {
            pg.stateTimerS = 1.2 + this.rng() * 1.4;
          }
        }
      } else {
        // 'walk'
        const arrived = this.stepGround(pg, pg.localTarget[0], pg.localTarget[1], 0.72, dt, 6.0);
        pg.walkPhase = (pg.walkPhase + dt * 4.5) % 1;
        pg.pitch = Math.sin(pg.walkPhase * Math.PI * 2) * 0.1;
        pg.stateTimerS -= dt;
        if (arrived || pg.speed < 0.05 || pg.stateTimerS <= 0) {
          pg.state = 'peck';
          pg.speed = 0;
          pg.stateTimerS = 1.4 + this.rng() * 2.4;
        }
      }
      pg.y = pg.groundY;
    }
  }

  tick(dt: number): void {
    this.pendingPrompt = null;
    if (!this.initialized) this.init();
    if (this.s.hud.screen !== 'playing') return;

    const me = this.s.entities.get(this.s.entities.playerId);
    const playerX = me?.position.x ?? 99999;
    const playerY = me?.position.y ?? 0;
    const playerZ = me?.position.z ?? 99999;

    const rawMovedSpeed =
      me && this.prevPlayer && dt > 0
        ? dist2D(playerX, playerZ, this.prevPlayer.x, this.prevPlayer.z) / dt
        : 0;
    // Ignore single-tick teleport/respawn jumps (> 20 m/s) so fast-travel doesn't falsely startle squirrels
    const movedSpeed = rawMovedSpeed > 20 ? 0 : rawMovedSpeed;
    if (me) this.prevPlayer = { x: playerX, z: playerZ };

    const velSpeed = me ? Math.hypot(me.velocity.x, me.velocity.z) : 0;
    const playerSpeed = Math.max(velSpeed, movedSpeed);
    const sprinting = this.s.input.value('sprint') > 0.5;
    const crouching = this.s.input.value('crouch') > 0.5;
    const playerRunning =
      me !== null &&
      !crouching &&
      (sprinting || playerSpeed >= SQUIRREL_RUN_SPEED_MPS);
    const playerOnFoot = me !== null && me.vehicle === null && me.downedS <= 0;

    this.tickSquirrels(dt, playerX, playerZ, playerSpeed, playerRunning);
    this.tickDogs(dt, playerX, playerZ, playerOnFoot);
    this.tickPigeons(dt, playerX, playerY, playerZ);
  }

  /** Offer the dog petting prompt in resolve ONLY if no other system claimed s.hud.prompt. */
  resolve(): void {
    if (this.pendingPrompt && this.s.hud.screen === 'playing' && this.s.hud.prompt === null) {
      this.s.hud.prompt = this.pendingPrompt;
    }
  }

  squirrelList(): readonly SquirrelRuntime[] {
    return this.squirrels.map((sq) => {
      const animClip: CreatureAnimClip =
        sq.state === 'flee' ? 'Run' : sq.state === 'hop' && sq.speed > 0.1 ? 'Walk' : 'Idle';
      return {
        id: sq.spec.id,
        species: 'squirrel',
        spec: sq.spec,
        position: { x: sq.x, y: sq.y, z: sq.z },
        groundY: sq.groundY,
        yaw: sq.yaw,
        pitch: sq.pitch,
        roll: sq.roll,
        speed: sq.speed,
        animClip,
        phase: sq.hopPhase,
        visible: sq.visible,
        tintHex: sq.spec.tintHex,
        scale: 1,
        state: sq.state,
        hopHeight: sq.hopHeight,
        alertness: sq.alertness,
      };
    });
  }

  dogList(): readonly DogRuntime[] {
    return this.dogs.map((dog) => {
      const animClip: CreatureAnimClip =
        dog.state === 'petted' ? 'Run' : dog.state === 'walk' && dog.speed > 0.1 ? 'Walk' : 'Idle';
      return {
        id: dog.spec.id,
        species: 'dog',
        spec: dog.spec,
        position: { x: dog.x, y: dog.y, z: dog.z },
        groundY: dog.groundY,
        yaw: dog.yaw,
        pitch: dog.pitch,
        roll: dog.roll,
        speed: dog.speed,
        animClip,
        phase: dog.gaitPhase,
        visible: dog.visible,
        tintHex: dog.spec.coatHex,
        scale: 1,
        state: dog.state,
        wagPhase: dog.wagPhase,
        wagRate: dog.wagRate,
        pettedS: dog.pettedS,
        petCount: dog.petCount,
        interactCooldownS: dog.interactCooldownS,
      };
    });
  }

  pigeonList(): readonly PigeonRuntime[] {
    return this.pigeons.map((pg) => {
      const animClip: CreatureAnimClip =
        pg.state === 'takeoff' || pg.state === 'circle' || pg.state === 'land'
          ? 'Run'
          : pg.state === 'walk' && pg.speed > 0.05
            ? 'Walk'
            : 'Idle';
      return {
        id: pg.spec.id,
        species: 'pigeon',
        spec: pg.spec,
        position: { x: pg.x, y: pg.y, z: pg.z },
        groundY: pg.groundY,
        yaw: pg.yaw,
        pitch: pg.pitch,
        roll: pg.roll,
        speed: pg.speed,
        animClip,
        phase: pg.state === 'peck' ? pg.peckPhase : pg.walkPhase,
        visible: pg.visible,
        tintHex: pg.spec.tintHex,
        scale: pg.spec.scale,
        state: pg.state,
        altitude: pg.altitude,
        targetAltitude: pg.targetAltitude,
        flapPhase: pg.flapPhase,
        peckPhase: pg.peckPhase,
        landedAt: pg.landedAt,
      };
    });
  }

  get squirrelCount(): number {
    return this.squirrels.length;
  }

  get dogCount(): number {
    return this.dogs.length;
  }

  get pigeonCount(): number {
    return this.pigeons.length;
  }

  reset(): void {
    this.init();
  }

  dispose(): void {
    this.squirrels.length = 0;
    this.dogs.length = 0;
    this.pigeons.length = 0;
    this.pendingPrompt = null;
    this.prevPlayer = null;
    this.initialized = false;
  }
}

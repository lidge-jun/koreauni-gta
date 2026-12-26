import { interactionsOf } from '../hero_interactions/types.ts';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId, EntityState } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import { yawOf } from '../../contracts/math.ts';
import type { SavePort, SaveV1 } from '../../contracts/save.ts';
import type { BubblePool } from './bubbles.ts';
import {
  BEOJJI_FOLLOW_AFFINITY,
  BEOJJI_HOME,
  BEOJJI_MAX_AFFINITY,
  BEOJJI_SAVE_KEY,
  BEOJJI_SNACK_SAVE_KEY,
  clamp,
  dist2D,
  pick,
  wrapAngle,
} from './types.ts';
import type { BeojjiAction, BeojjiMode } from './types.ts';

const SPAWN_RANGE_M = 95;
const INTERACT_RADIUS_M = 2.4;
const FOLLOW_START_M = 2.2;
const FOLLOW_STOP_M = 1.25;
const SIT_RADIUS_M = 2.35;
const CATCHUP_TELEPORT_M = 36;
const VEHICLE_SCAN_M = 18;
const VEHICLE_FAST_MPS = 4.5;
const VEHICLE_CLOSING_MPS = 3.2;
const VEHICLE_TTC_MAX_S = 2.8;
const VEHICLE_LATERAL_M = 4.2;
const EVADE_SPEED_MPS = 5.6;
const EVADE_HOLD_S = 1.2;
const SIDEWALK_MARGIN_M = 2.4;
const PLAYER_STILL_MPS = 0.35;
const SIT_SETTLE_S = 0.35;
const PURR_EVERY_S = 5.5;
const EVADE_BUBBLE_COOLDOWN_S = 4.0;
const DEFAULT_COOLDOWN_S = 1.2;

const PET_LINES = [
  '냐옹~ 기분 좋아!',
  '골골골... 더 쓰다듬어 줘',
  '냐앙~ 손이 따뜻하다옹',
] as const;

const SNACK_LINES = [
  '냠냠! 츄르 최고다옹!',
  '우물우물... 집사 합격!',
  '냐옹! 간식 또 줘라옹!',
] as const;

const PURR_LINES = [
  '그르렁...',
  '골골골...',
  '그르렁~ 발치 따뜻해',
  '냐앙~ 여기 있을게',
] as const;

const EVADE_LINES = [
  '야옹!! 차 조심!',
  '깜짝이야옹! 인도로 피해!',
] as const;

const TURN_OFFSETS = [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4] as const;

export interface BeojjiSnapshot {
  readonly entityId: EntityId | null;
  readonly affinity: number;
  readonly snacksGiven: number;
  readonly mode: BeojjiMode;
  readonly purring: boolean;
  readonly happyS: number;
  readonly yielding: boolean;
  readonly nextAction: BeojjiAction;
}

/**
 * Campus cat Beojji (버찌):
 * - Affinity 0..5 persisted in SaveV1.progress['cat.beojji']
 * - E interaction (pet / snack) increases affinity
 * - Affinity >= 2: follows the player smoothly, sits and purrs at the player's feet when stopped
 * - Safely evades fast-approaching vehicles toward the inner sidewalk
 */
export class BeojjiCompanion {
  private readonly s: Services;
  private readonly bubbles: BubblePool;
  private readonly rng: () => number;
  private readonly home: { x: number; z: number };
  private readonly cooldownS: number;
  private readonly nearVehicles: EntityId[] = [];

  private id: EntityId | null = null;
  private affinity = 0;
  private snacksGiven = 0;
  private mode: BeojjiMode = 'idle';
  private purring = false;
  private happyS = 0;
  private evadeHoldS = 0;
  private evadeTarget: { x: number; z: number } | null = null;
  private interactCooldownS = 0;
  private nextAction: BeojjiAction = 'pet';
  private stillS = 0;
  private purrTimerS = 1.2;
  private evadeBubbleCooldownS = 0;
  private yielding = false;
  private saveLoaded = false;
  private prevPlayer: { x: number; z: number } | null = null;
  private pendingPrompt: { key: string; text: string } | null = null;
  private seed = 0;

  private origWrite: SavePort['write'] | null = null;
  private origClear: SavePort['clear'] | null = null;
  private writingOwn = false;

  constructor(
    s: Services,
    bubbles: BubblePool,
    rng: () => number,
    home: Readonly<{ x: number; z: number }> = BEOJJI_HOME,
    cooldownS = DEFAULT_COOLDOWN_S,
  ) {
    this.s = s;
    this.bubbles = bubbles;
    this.rng = rng;
    this.home = { x: home.x, z: home.z };
    this.cooldownS = cooldownS;
  }

  init(): void {
    this.installSaveGuard();
    this.loadFromSave();
  }

  get entityId(): EntityId | null {
    return this.id;
  }

  get level(): number {
    return this.affinity;
  }

  get currentMode(): BeojjiMode {
    return this.mode;
  }

  get isPurring(): boolean {
    return this.purring;
  }

  get happyRemainingS(): number {
    return this.happyS;
  }

  snapshot(): BeojjiSnapshot {
    return {
      entityId: this.id,
      affinity: this.affinity,
      snacksGiven: this.snacksGiven,
      mode: this.mode,
      purring: this.purring,
      happyS: this.happyS,
      yielding: this.yielding,
      nextAction: this.nextAction,
    };
  }

  /**
   * Ensure external SaveV1 writes (e.g., Game autosave) never erase Beojji's affinity progress,
   * and SavePort.clear() cleanly resets in-memory affinity. Restored in dispose().
   */
  private installSaveGuard(): void {
    if (this.origWrite !== null) return;
    const savePort = this.s.save as { write: SavePort['write']; clear: SavePort['clear'] };
    const origWrite = savePort.write.bind(savePort);
    const origClear = savePort.clear.bind(savePort);
    try {
      savePort.write = (save: SaveV1): void => {
        if (!this.writingOwn && (this.affinity > 0 || this.snacksGiven > 0)) {
          const merged: SaveV1 = {
            ...save,
            progress: {
              ...save.progress,
              [BEOJJI_SAVE_KEY]: Math.max(save.progress[BEOJJI_SAVE_KEY] ?? 0, this.affinity),
              [BEOJJI_SNACK_SAVE_KEY]: Math.max(save.progress[BEOJJI_SNACK_SAVE_KEY] ?? 0, this.snacksGiven),
            },
          };
          origWrite(merged);
          return;
        }
        origWrite(save);
      };
      savePort.clear = (): void => {
        this.affinity = 0;
        this.snacksGiven = 0;
        this.nextAction = 'pet';
        origClear();
      };
      this.origWrite = origWrite;
      this.origClear = origClear;
    } catch {
      // Frozen or read-only mock SavePort in tests: skip guard safely.
      this.origWrite = null;
      this.origClear = null;
    }
  }

  private removeSaveGuard(): void {
    if (this.origWrite === null && this.origClear === null) return;
    const savePort = this.s.save as { write: SavePort['write']; clear: SavePort['clear'] };
    try {
      if (this.origWrite) savePort.write = this.origWrite;
      if (this.origClear) savePort.clear = this.origClear;
    } catch {
      // Ignore if mock became frozen.
    }
    this.origWrite = null;
    this.origClear = null;
  }

  loadFromSave(): void {
    this.saveLoaded = true;
    const res = this.s.save.read();
    if (res.status !== 'ok') {
      this.affinity = 0;
      this.snacksGiven = 0;
      return;
    }
    const raw = res.save.progress[BEOJJI_SAVE_KEY];
    this.affinity = typeof raw === 'number' && Number.isFinite(raw) ? clamp(Math.floor(raw), 0, BEOJJI_MAX_AFFINITY) : 0;
    const snacks = res.save.progress[BEOJJI_SNACK_SAVE_KEY];
    this.snacksGiven = typeof snacks === 'number' && Number.isFinite(snacks) ? Math.max(0, Math.floor(snacks)) : 0;
    this.seed = res.save.seed;
  }

  private persistSave(): void {
    const existing = this.s.save.read();
    const me = this.s.entities.get(this.s.entities.playerId);
    const savedAt = new Date().toISOString();
    let payload: SaveV1;
    if (existing.status === 'ok') {
      payload = {
        ...existing.save,
        savedAt,
        progress: {
          ...existing.save.progress,
          [BEOJJI_SAVE_KEY]: this.affinity,
          [BEOJJI_SNACK_SAVE_KEY]: this.snacksGiven,
        },
      };
    } else {
      const pos = me?.position ?? { x: this.home.x, y: 0, z: this.home.z };
      const clock = clamp(this.s.environment.clockMinutes, 0, 1439.99);
      payload = {
        version: 1,
        seed: this.seed,
        savedAt,
        clockMinutes: clock,
        player: {
          position: { x: pos.x, y: pos.y, z: pos.z },
          yaw: me?.yaw ?? 0,
          health: clamp(Math.round(me?.health ?? 100), 1, 100),
          money: Math.max(0, Math.round(this.s.hud.money)),
          credits: Math.max(0, Math.round(this.s.hud.credits)),
          warningPoints: Math.max(0, this.s.hud.warning),
        },
        missions: {},
        collectibles: [],
        unlockedRespawns: [],
        progress: {
          [BEOJJI_SAVE_KEY]: this.affinity,
          [BEOJJI_SNACK_SAVE_KEY]: this.snacksGiven,
        },
      };
    }
    this.writingOwn = true;
    try {
      this.s.save.write(payload);
    } finally {
      this.writingOwn = false;
    }
  }

  /** Programmatic or E-key interaction: pet or give a snack to Beojji. */
  interact(action?: BeojjiAction): { performed: boolean; action: BeojjiAction; affinity: number; leveledUp: boolean } {
    const chosen = action ?? this.nextAction;
    if (this.id === null || !this.s.entities.get(this.id) || this.interactCooldownS > 0 || this.mode === 'evade') {
      return { performed: false, action: chosen, affinity: this.affinity, leveledUp: false };
    }
    const at = this.s.entities.get(this.id)!.position;
    interactionsOf(this.s)?.play('inspectPickup', at.x, at.z, 'pet');
    const prev = this.affinity;
    if (this.affinity < BEOJJI_MAX_AFFINITY) {
      this.affinity += 1;
    }
    if (chosen === 'snack') {
      this.snacksGiven += 1;
    }
    this.nextAction = chosen === 'pet' ? 'snack' : 'pet';
    this.interactCooldownS = this.cooldownS;
    this.happyS = chosen === 'snack' ? 2.6 : 2.0;
    this.mode = 'happy';
    this.purring = true;
    this.persistSave();

    const leveledUp = this.affinity > prev;
    let line: string;
    if (leveledUp && this.affinity === BEOJJI_FOLLOW_AFFINITY) {
      line = `골골~ 이제부터 따라다닐게! (${this.affinity}/${BEOJJI_MAX_AFFINITY})`;
    } else if (leveledUp && this.affinity === BEOJJI_MAX_AFFINITY) {
      line = `그르렁♡ 평생 집사다옹! (${this.affinity}/${BEOJJI_MAX_AFFINITY})`;
    } else {
      const base = pick(chosen === 'snack' ? SNACK_LINES : PET_LINES, this.rng);
      line = `${base} (${this.affinity}/${BEOJJI_MAX_AFFINITY})`;
    }
    this.bubbles.show('beojji', this.id, '버찌', line, 3.0, 'beojji', 0.65);
    return { performed: true, action: chosen, affinity: this.affinity, leveledUp };
  }

  private hasDynamicEventBeojji(): boolean {
    for (const e of this.s.entities.all(EntityKind.Pickup)) {
      if (e.id === this.id) continue;
      if (e.archetype === 'event.cat' && e.tags.has('name:버찌')) return true;
    }
    return false;
  }

  private findSafeGround(x: number, z: number, refY?: number): { x: number; y: number; z: number } | null {
    if (!this.s.world.buildingAt(x, z)) {
      const g = this.s.world.ground(x, z, refY !== undefined ? refY + 0.5 : undefined);
      if (g) return { x, y: g.y, z };
    }
    for (const r of [1.5, 3.0, 5.0]) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const tx = x + Math.cos(a) * r;
        const tz = z + Math.sin(a) * r;
        if (this.s.world.buildingAt(tx, tz)) continue;
        const g = this.s.world.ground(tx, tz, refY !== undefined ? refY + 0.5 : undefined);
        if (g) return { x: tx, y: g.y, z: tz };
      }
    }
    return null;
  }

  private ensureSpawned(me: Readonly<EntityState>): Readonly<EntityState> | null {
    if (this.hasDynamicEventBeojji()) {
      this.yielding = true;
      if (this.id !== null) this.despawnEntity();
      return null;
    }
    this.yielding = false;

    if (this.id !== null) {
      const existing = this.s.entities.get(this.id);
      if (existing) return existing;
      this.id = null;
    }

    const following = this.affinity >= BEOJJI_FOLLOW_AFFINITY;
    const distHome = dist2D(me.position.x, me.position.z, this.home.x, this.home.z);
    if (!following && distHome > SPAWN_RANGE_M) return null;

    const wantX = following && distHome > 20 ? me.position.x + Math.sin(me.yaw) * 2.2 : this.home.x;
    const wantZ = following && distHome > 20 ? me.position.z + Math.cos(me.yaw) * 2.2 : this.home.z;
    const spot = this.findSafeGround(wantX, wantZ, me.position.y) ?? this.findSafeGround(me.position.x, me.position.z, me.position.y);
    if (!spot) return null;

    this.id = this.s.entities.spawn(EntityKind.Pickup, {
      authority: 'script',
      archetype: 'street-cat',
      position: spot,
      yaw: yawOf(me.position.x - spot.x, me.position.z - spot.z),
      tags: new Set(['cat', 'beojji', 'name:버찌', 'street_life']),
    });
    return this.s.entities.get(this.id);
  }

  /** Detect any fast-approaching vehicle and compute an inner-sidewalk escape target. */
  private detectVehicleThreat(cat: Readonly<EntityState>): { x: number; z: number } | null {
    const bx = cat.position.x;
    const bz = cat.position.z;
    this.s.entities.query(bx, bz, VEHICLE_SCAN_M, [EntityKind.Vehicle], this.nearVehicles);

    let worstThreat: { vx: number; vz: number; speed: number; dx: number; dz: number; ttc: number } | null = null;
    for (let i = 0; i < this.nearVehicles.length; i++) {
      const v = this.s.entities.get(this.nearVehicles[i]!);
      if (!v) continue;
      const vx = v.velocity.x;
      const vz = v.velocity.z;
      const speed = Math.hypot(vx, vz);
      if (speed < VEHICLE_FAST_MPS) continue;

      const dx = bx - v.position.x;
      const dz = bz - v.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.05) continue;

      const dirX = vx / speed;
      const dirZ = vz / speed;
      const ahead = dx * dirX + dz * dirZ;
      if (ahead < -1.5) continue; // Already passed Beojji

      const closing = (vx * dx + vz * dz) / dist;
      if (closing < VEHICLE_CLOSING_MPS) continue;

      const lateral = Math.abs(dx * -dirZ + dz * dirX);
      const ttc = ahead / speed;
      if (ttc > VEHICLE_TTC_MAX_S) continue;
      if (lateral > VEHICLE_LATERAL_M && dist > 7.5) continue;

      if (!worstThreat || ttc < worstThreat.ttc) {
        worstThreat = { vx, vz, speed, dx, dz, ttc };
      }
    }

    if (!worstThreat) return null;
    return this.computeInnerSidewalkTarget(cat, worstThreat.vx, worstThreat.vz, worstThreat.speed, worstThreat.dx, worstThreat.dz);
  }

  private computeInnerSidewalkTarget(
    cat: Readonly<EntityState>,
    vx: number,
    vz: number,
    vSpeed: number,
    dxFromCar: number,
    dzFromCar: number,
  ): { x: number; z: number } {
    const bx = cat.position.x;
    const bz = cat.position.z;
    const road = this.s.world.nearestRoad(bx, bz, { drivable: true, maxDistance: 20 });

    if (road) {
      const tLen = Math.hypot(road.tangent.x, road.tangent.z) || 1;
      const tx = road.tangent.x / tLen;
      const tz = road.tangent.z / tLen;
      // Road perpendiculars (left and right of centreline)
      const nx = -tz;
      const nz = tx;
      const offX = bx - road.point.x;
      const offZ = bz - road.point.z;
      const signed = offX * nx + offZ * nz;
      const safeDist = road.width * 0.5 + SIDEWALK_MARGIN_M;

      // Prefer the side Beojji is already on; if centered, prefer away from vehicle or building-free sidewalk.
      const preferredSign = Math.abs(signed) > 0.35
        ? Math.sign(signed)
        : (dxFromCar * nx + dzFromCar * nz >= 0 ? 1 : -1);

      for (const sign of [preferredSign, -preferredSign]) {
        const candX = road.point.x + nx * sign * safeDist;
        const candZ = road.point.z + nz * sign * safeDist;
        if (!this.s.world.buildingAt(candX, candZ) && this.s.world.ground(candX, candZ, cat.position.y + 0.6)) {
          return { x: candX, z: candZ };
        }
      }
    }

    // Fallback without road metadata: step perpendicular to vehicle velocity, preferring non-asphalt sidewalk surface.
    const px = -vz / vSpeed;
    const pz = vx / vSpeed;
    const lateral = dxFromCar * px + dzFromCar * pz;
    const pref = lateral >= 0 ? 1 : -1;
    let best: { x: number; z: number; score: number } | null = null;
    for (const sign of [pref, -pref]) {
      const candX = bx + px * sign * 4.0;
      const candZ = bz + pz * sign * 4.0;
      if (this.s.world.buildingAt(candX, candZ)) continue;
      const g = this.s.world.ground(candX, candZ, cat.position.y + 0.6);
      if (!g) continue;
      const surfaceBonus = g.surface === 'sidewalk' ? 3 : g.surface === 'asphalt' ? -1 : 1;
      const sideBonus = sign === pref ? 1.5 : 0;
      const score = surfaceBonus + sideBonus;
      if (!best || score > best.score) {
        best = { x: candX, z: candZ, score };
      }
    }
    return best ? { x: best.x, z: best.z } : { x: bx + px * pref * 3.5, z: bz + pz * pref * 3.5 };
  }

  private stepToward(
    cat: Readonly<EntityState>,
    tx: number,
    tz: number,
    speed: number,
    dt: number,
    lookAtX: number,
    lookAtZ: number,
  ): void {
    const bx = cat.position.x;
    const bz = cat.position.z;
    const dx = tx - bx;
    const dz = tz - bz;
    const dist = Math.hypot(dx, dz);

    let vx = 0;
    let vz = 0;
    let nextX = bx;
    let nextZ = bz;
    let nextY = cat.position.y;

    if (speed > 0.05 && dist > 0.08) {
      const stepDist = Math.min(speed * dt, dist);
      const baseAngle = Math.atan2(dx, dz);
      for (const offset of TURN_OFFSETS) {
        const ax = Math.sin(baseAngle + offset);
        const az = Math.cos(baseAngle + offset);
        const cx = bx + ax * stepDist;
        const cz = bz + az * stepDist;
        if (this.s.world.buildingAt(cx, cz)) continue;
        const g = this.s.world.ground(cx, cz, cat.position.y + 0.5);
        if (!g || Math.abs(g.y - cat.position.y) > 0.8) continue;
        nextX = cx;
        nextY = g.y;
        nextZ = cz;
        vx = ax * speed;
        vz = az * speed;
        break;
      }
    }

    const wantYaw = Math.hypot(vx, vz) > 0.1
      ? yawOf(vx, vz)
      : yawOf(lookAtX - bx, lookAtZ - bz);
    const turn = wrapAngle(wantYaw - cat.yaw);
    const maxTurn = 8.5 * dt;

    this.s.entities.mutate(cat.id, 'script', (e) => {
      e.velocity.x = vx;
      e.velocity.y = 0;
      e.velocity.z = vz;
      e.position.x = nextX;
      e.position.y = nextY;
      e.position.z = nextZ;
      e.yaw += clamp(turn, -maxTurn, maxTurn);
    });
  }

  tick(dt: number): void {
    this.pendingPrompt = null;
    if (!this.saveLoaded) this.loadFromSave();
    if (this.s.hud.screen !== 'playing') return;

    const me = this.s.entities.get(this.s.entities.playerId);
    if (!me) return;

    this.interactCooldownS = Math.max(0, this.interactCooldownS - dt);
    this.happyS = Math.max(0, this.happyS - dt);
    this.evadeHoldS = Math.max(0, this.evadeHoldS - dt);
    this.evadeBubbleCooldownS = Math.max(0, this.evadeBubbleCooldownS - dt);

    const movedSpeed = this.prevPlayer && dt > 0
      ? dist2D(me.position.x, me.position.z, this.prevPlayer.x, this.prevPlayer.z) / dt
      : 0;
    this.prevPlayer = { x: me.position.x, z: me.position.z };
    const playerSpeed = Math.max(Math.hypot(me.velocity.x, me.velocity.z), movedSpeed);

    const cat = this.ensureSpawned(me);
    if (!cat) return;

    const dPlayer = dist2D(cat.position.x, cat.position.z, me.position.x, me.position.z);

    // 1. Check fast-approaching vehicle danger first (safety always wins).
    const threatTarget = this.detectVehicleThreat(cat);
    if (threatTarget) {
      this.evadeTarget = threatTarget;
      this.evadeHoldS = EVADE_HOLD_S;
      this.mode = 'evade';
      this.purring = false;
      this.happyS = 0;
      if (this.evadeBubbleCooldownS <= 0) {
        this.evadeBubbleCooldownS = EVADE_BUBBLE_COOLDOWN_S;
        this.bubbles.show('beojji', cat.id, '버찌', pick(EVADE_LINES, this.rng), 2.1, 'beojji', 0.65);
      }
    }

    // 2. Check E interaction when safe and close on foot.
    const canInteract =
      me.vehicle === null &&
      me.downedS <= 0 &&
      dPlayer <= INTERACT_RADIUS_M &&
      this.mode !== 'evade' &&
      this.interactCooldownS <= 0;

    if (canInteract) {
      const label = this.nextAction === 'pet'
        ? `버찌 쓰다듬기 (친밀도 ${this.affinity}/${BEOJJI_MAX_AFFINITY})`
        : `버찌에게 간식 주기 (친밀도 ${this.affinity}/${BEOJJI_MAX_AFFINITY})`;
      this.pendingPrompt = { key: 'E', text: label };
      if (this.s.input.pressed('interact')) {
        this.interact(this.nextAction);
      }
    }

    // 3. Execute movement state machine.
    if (this.mode === 'evade' && this.evadeTarget) {
      const dSafe = dist2D(cat.position.x, cat.position.z, this.evadeTarget.x, this.evadeTarget.z);
      if (dSafe > 0.35) {
        this.stepToward(cat, this.evadeTarget.x, this.evadeTarget.z, EVADE_SPEED_MPS, dt, this.evadeTarget.x, this.evadeTarget.z);
        return;
      }
      if (this.evadeHoldS > 0) {
        this.stepToward(cat, cat.position.x, cat.position.z, 0, dt, me.position.x, me.position.z);
        return;
      }
      this.evadeTarget = null;
      this.mode = this.affinity >= BEOJJI_FOLLOW_AFFINITY ? 'follow' : 'idle';
    }

    if (this.happyS > 0) {
      this.mode = 'happy';
      this.purring = true;
      this.stepToward(cat, cat.position.x, cat.position.z, 0, dt, me.position.x, me.position.z);
      return;
    }

    if (this.affinity >= BEOJJI_FOLLOW_AFFINITY) {
      // Companion mode!
      if (me.vehicle !== null) {
        // Player is in a vehicle: wait safely off the roadway rather than darting into traffic.
        this.mode = 'sit_purr';
        this.purring = false;
        const road = this.s.world.nearestRoad(cat.position.x, cat.position.z, { drivable: true, maxDistance: 12 });
        if (road && road.distance < road.width * 0.5 + 1.2) {
          const safe = this.computeInnerSidewalkTarget(cat, 0, 0, 1, cat.position.x - road.point.x, cat.position.z - road.point.z);
          this.stepToward(cat, safe.x, safe.z, 3.4, dt, me.position.x, me.position.z);
        } else {
          this.stepToward(cat, cat.position.x, cat.position.z, 0, dt, me.position.x, me.position.z);
        }
        return;
      }

      if (dPlayer > CATCHUP_TELEPORT_M) {
        const behindX = me.position.x + Math.sin(me.yaw) * 4.5;
        const behindZ = me.position.z + Math.cos(me.yaw) * 4.5;
        const spot = this.findSafeGround(behindX, behindZ, me.position.y);
        if (spot) {
          this.s.entities.mutate(cat.id, 'script', (e) => {
            e.position = spot;
            e.velocity = { x: 0, y: 0, z: 0 };
          });
          this.mode = 'follow';
          this.purring = false;
          return;
        }
      }

      // Natural heel offset: ~1.1m to the side and slightly behind the player.
      const heelAngle = me.yaw + 2.35;
      const heelX = me.position.x - Math.sin(heelAngle) * 1.1;
      const heelZ = me.position.z - Math.cos(heelAngle) * 1.1;
      const dHeel = dist2D(cat.position.x, cat.position.z, heelX, heelZ);

      if (playerSpeed <= PLAYER_STILL_MPS) {
        this.stillS += dt;
      } else {
        this.stillS = 0;
      }

      const needFollow =
        dPlayer > FOLLOW_START_M ||
        (this.mode === 'follow' && dHeel > FOLLOW_STOP_M && dPlayer > 1.35) ||
        (playerSpeed > PLAYER_STILL_MPS && dPlayer > 1.65);

      if (needFollow) {
        this.mode = 'follow';
        this.purring = false;
        const followSpeed = clamp(1.3 + (dPlayer - 1.2) * 0.65, 1.5, 5.4);
        this.stepToward(cat, heelX, heelZ, followSpeed, dt, me.position.x, me.position.z);
        return;
      }

      if (dPlayer <= SIT_RADIUS_M && this.stillS >= SIT_SETTLE_S) {
        const enteredSit = this.mode !== 'sit_purr';
        this.mode = 'sit_purr';
        this.purring = true;
        this.stepToward(cat, cat.position.x, cat.position.z, 0, dt, me.position.x, me.position.z);
        if (enteredSit) {
          this.purrTimerS = 0.25;
        }
        this.purrTimerS -= dt;
        if (this.purrTimerS <= 0) {
          this.purrTimerS = PURR_EVERY_S;
          this.bubbles.show('beojji', cat.id, '버찌', pick(PURR_LINES, this.rng), 2.5, 'beojji', 0.6);
        }
        return;
      }

      // Settling smoothly at player's feet before sitting.
      this.stepToward(cat, cat.position.x, cat.position.z, 0, dt, me.position.x, me.position.z);
      return;
    }

    // Affinity < 2: stay relaxed near campus home spot.
    this.mode = 'idle';
    this.purring = false;
    const dHome = dist2D(cat.position.x, cat.position.z, this.home.x, this.home.z);
    if (dHome > 1.2) {
      this.stepToward(cat, this.home.x, this.home.z, 1.2, dt, this.home.x, this.home.z);
    } else {
      this.stepToward(cat, cat.position.x, cat.position.z, 0, dt, me.position.x, me.position.z);
    }
  }

  /** Offer the E prompt in resolve only if gameplay/dynamic_events did not already claim HUD prompt. */
  resolve(): void {
    if (this.pendingPrompt && this.s.hud.screen === 'playing' && this.s.hud.prompt === null) {
      this.s.hud.prompt = this.pendingPrompt;
    }
  }

  private despawnEntity(): void {
    if (this.id !== null) {
      this.bubbles.remove('beojji');
      if (this.s.entities.get(this.id)) {
        this.s.entities.despawn(this.id);
      }
      this.id = null;
    }
  }

  reset(seed = 0): void {
    this.seed = seed;
    this.despawnEntity();
    this.mode = 'idle';
    this.purring = false;
    this.happyS = 0;
    this.evadeHoldS = 0;
    this.evadeTarget = null;
    this.interactCooldownS = 0;
    this.stillS = 0;
    this.purrTimerS = 1.2;
    this.evadeBubbleCooldownS = 0;
    this.prevPlayer = null;
    this.pendingPrompt = null;
    this.yielding = false;
    this.loadFromSave();
  }

  dispose(): void {
    this.despawnEntity();
    this.removeSaveGuard();
  }
}

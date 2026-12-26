import { ARCHETYPES, type ArchetypeKey } from '../../contracts/archetypes.ts';
import { EntityKind, type EntityId, type EntityState } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import type { Vec3 } from '../../contracts/math.ts';
import { cue } from '../../audio/cues.ts';
import { streetName } from '../format.ts';

export type DispatchArchetype = 'kickboard' | 'scooter' | 'taxi' | 'sedan';

export interface FleetOption {
  archetype: DispatchArchetype;
  name: string;
  summary: string;
  cost: number;
  topSpeedKmh: number;
}

export const ANAMCAR_FLEET: readonly FleetOption[] = [
  { archetype: 'kickboard', name: '전동 킥보드', summary: '좁은 골목·캠퍼스 단거리 이동', cost: 500, topSpeedKmh: Math.round(ARCHETYPES.kickboard.maxSpeed * 3.6) },
  { archetype: 'scooter', name: '배달 스쿠터', summary: '참살이길·언덕 기동성 최적화', cost: 1000, topSpeedKmh: Math.round(ARCHETYPES.scooter.maxSpeed * 3.6) },
  { archetype: 'taxi', name: '안암 콜택시', summary: '안정적인 4륜 · 캠퍼스 외곽 순환', cost: 1800, topSpeedKmh: Math.round(ARCHETYPES.taxi.maxSpeed * 3.6) },
  { archetype: 'sedan', name: '안암카 세단', summary: '프리미엄 4인승 · 고속 주행', cost: 2500, topSpeedKmh: Math.round(ARCHETYPES.sedan.maxSpeed * 3.6) },
];

export const REPAIR_COST = 1000;
export const DISPATCH_COOLDOWN_S = 5;

export interface DispatchSpot {
  position: Vec3;
  yaw: number;
  roadName: string;
  distanceM: number;
}

export interface CallResult {
  ok: boolean;
  vehicleId: EntityId | null;
  archetype: DispatchArchetype;
  roadName: string | null;
  distanceM: number;
  cost: number;
  message: string;
}

export interface RepairStatus {
  vehicleId: EntityId | null;
  vehicleLabel: string | null;
  damagePct: number;
  flipped: boolean;
  needsRepair: boolean;
  cost: number;
  inVehicle: boolean;
}

export interface RepairResult {
  ok: boolean;
  vehicleId: EntityId | null;
  cost: number;
  message: string;
}

const FLIP_RAD = 0.65;
/** Seconds between two looks for vehicles that have left the game. */
const FORGET_S = 10;

/** Finds a clear roadside spawn point on the nearest road to origin. */
export function findDispatchSpot(s: Services, origin: Vec3): DispatchSpot | null {
  const { world, entities } = s;
  if (!world?.nearestRoad) return null;

  const hit =
    world.nearestRoad(origin.x, origin.z, { drivable: true, mainComponentOnly: true, maxDistance: 120 }) ??
    world.nearestRoad(origin.x, origin.z, { drivable: true, maxDistance: 200 }) ??
    world.nearestRoad(origin.x, origin.z, { maxDistance: 260 });
  if (!hit) return null;

  const tLen = Math.hypot(hit.tangent.x, hit.tangent.z) || 1;
  const tx = hit.tangent.x / tLen;
  const tz = hit.tangent.z / tLen;
  // Kerbside right normal relative to road tangent.
  const rx = -tz;
  const rz = tx;
  const kerbOffset = Math.min(Math.max(0, hit.width * 0.24), 2.0);
  // Forward in this engine is (-sin(yaw), -cos(yaw)).
  const yaw = Math.atan2(-tx, -tz);

  const nearVehicles: EntityId[] = [];
  const alongOffsets = [0, 6, -6, 12, -12, 18];
  const sideMultipliers = [1, 0, -1];

  let chosenX = hit.point.x;
  let chosenZ = hit.point.z;
  let chosenY = hit.point.y;
  let foundClear = false;

  outer: for (const along of alongOffsets) {
    for (const side of sideMultipliers) {
      const cx = hit.point.x + tx * along + rx * kerbOffset * side;
      const cz = hit.point.z + tz * along + rz * kerbOffset * side;
      if (Math.hypot(cx - origin.x, cz - origin.z) < 3.2 && along === 0) continue;
      if (world.buildingAt && world.buildingAt(cx, cz) !== null) continue;
      nearVehicles.length = 0;
      if (entities.query(cx, cz, 3.4, [EntityKind.Vehicle], nearVehicles) > 0) continue;
      const ground = world.ground ? world.ground(cx, cz) : null;
      chosenX = cx;
      chosenZ = cz;
      chosenY = ground ? ground.y : hit.point.y;
      foundClear = true;
      break outer;
    }
  }

  if (!foundClear && world.ground) {
    const g = world.ground(chosenX, chosenZ);
    if (g) chosenY = g.y;
  }

  return {
    position: { x: chosenX, y: chosenY + 0.25, z: chosenZ },
    yaw,
    roadName: hit.name ? streetName(hit.name) : '인근 차도',
    distanceM: Math.round(Math.hypot(chosenX - origin.x, chosenZ - origin.z)),
  };
}

export class AnamCarService {
  readonly #s: Services;
  readonly #off: (() => void)[] = [];
  readonly #damage = new Map<EntityId, number>();
  #activeVehicleId: EntityId | null = null;
  /** Every called car that is still in the game. More than one only while the player sits in an older one. */
  readonly #called = new Set<EntityId>();
  #forgetInS = FORGET_S;
  #cooldownS = 0;
  /** Reconciles spent amounts if gameplay overwrites s.hud.money without listening to money.changed. */
  #unreconciledSpent = 0;
  #pendingCheck: { expected: number; cost: number } | null = null;

  onChange: () => void = () => {};
  onDispatched: (label: string, roadName: string) => void = () => {};

  constructor(s: Services) {
    this.#s = s;
  }

  get cooldownS(): number {
    return Math.max(0, this.#cooldownS);
  }

  get activeVehicleId(): EntityId | null {
    if (this.#activeVehicleId !== null && this.#s.entities.get(this.#activeVehicleId) === null) {
      this.#activeVehicleId = null;
    }
    return this.#activeVehicleId;
  }

  start(): void {
    if (this.#off.length > 0) return;
    this.#off.push(
      this.#s.events.on('vehicle.collided', (e) => {
        const v = this.#s.entities.get(e.vehicle);
        if (!v) return;
        const mass = v.archetype in ARCHETYPES ? ARCHETYPES[v.archetype as ArchetypeKey].massKg : 1200;
        const jolt = e.impulse / Math.max(1, mass);
        if (jolt < 2.2) return;
        const added = Math.min(45, Math.round((jolt - 1.8) * 5.5));
        const prev = this.#damage.get(e.vehicle) ?? 0;
        const next = Math.min(100, prev + added);
        this.#damage.set(e.vehicle, next);
        const targetHealth = Math.max(10, Math.round(v.maxHealth * (1 - next / 100)));
        if (targetHealth < v.health) {
          this.#s.entities.mutate(e.vehicle, v.authority, (st) => {
            st.health = targetHealth;
          });
        }
        this.onChange();
      }),
    );
  }

  tick(dt: number): void {
    // Reconcile money ledger if gameplay overwrote s.hud.money back up after our spend.
    if (this.#pendingCheck) {
      const { expected, cost } = this.#pendingCheck;
      this.#pendingCheck = null;
      if (this.#s.hud.money >= expected + cost) {
        this.#unreconciledSpent += cost;
      }
    }
    this.#forgetInS -= dt;
    if (this.#forgetInS <= 0) {
      this.#forgetInS = FORGET_S;
      for (const id of this.#damage.keys()) if (this.#s.entities.get(id) === null) this.#damage.delete(id);
    }
    if (this.#cooldownS > 0) {
      this.#cooldownS = Math.max(0, this.#cooldownS - dt);
      if (this.#cooldownS === 0) this.onChange();
    }
  }

  balance(): number {
    return Math.max(0, this.#s.hud.money - this.#unreconciledSpent);
  }

  #charge(cost: number, reason: string): boolean {
    if (cost <= 0) return true;
    const avail = this.balance();
    if (avail < cost) return false;
    // hud.money still contains what gameplay has put back, so only this cost comes off it. balance() takes off the rest.
    const next = this.#s.hud.money - cost;
    this.#s.hud.money = next;
    this.#pendingCheck = { expected: next, cost };
    this.#s.events.emit('money.changed', { delta: -cost, balance: avail - cost, reason });
    return true;
  }

  previewNearestRoad(): DispatchSpot | null {
    const me = this.#s.entities.get(this.#s.entities.playerId);
    if (!me) return null;
    return findDispatchSpot(this.#s, me.position);
  }

  callVehicle(archetype: DispatchArchetype): CallResult {
    const option = ANAMCAR_FLEET.find((f) => f.archetype === archetype);
    if (!option) {
      return { ok: false, vehicleId: null, archetype, roadName: null, distanceM: 0, cost: 0, message: '지원하지 않는 차종입니다.' };
    }
    if (this.#cooldownS > 0) {
      return { ok: false, vehicleId: null, archetype, roadName: null, distanceM: 0, cost: option.cost, message: `${Math.ceil(this.#cooldownS)}초 뒤에 다시 호출할 수 있습니다.` };
    }
    const me = this.#s.entities.get(this.#s.entities.playerId);
    if (!me) {
      return { ok: false, vehicleId: null, archetype, roadName: null, distanceM: 0, cost: option.cost, message: '현재 위치를 확인할 수 없습니다.' };
    }
    if (this.balance() < option.cost) {
      cue('error');
      return { ok: false, vehicleId: null, archetype, roadName: null, distanceM: 0, cost: option.cost, message: `잔액이 부족합니다. (${option.cost.toLocaleString('ko-KR')}원 필요)` };
    }

    const spot = findDispatchSpot(this.#s, me.position);
    if (!spot) {
      cue('error');
      return { ok: false, vehicleId: null, archetype, roadName: null, distanceM: 0, cost: option.cost, message: '근처에 배차할 수 있는 차도를 찾지 못했습니다.' };
    }

    // Despawn previous unoccupied AnamCar vehicles so called cars never accumulate.
    this.#sendAway(me.vehicle);

    const id = this.#s.entities.spawn(EntityKind.Vehicle, {
      authority: 'physics',
      archetype,
      position: { ...spot.position },
      yaw: spot.yaw,
      health: 100,
      maxHealth: 100,
      tags: new Set(['own', 'anamcar', 'parked']),
    });
    this.#s.physics.createVehicle(id, archetype, spot.position, spot.yaw);
    this.#activeVehicleId = id;
    this.#called.add(id);
    this.#damage.set(id, 0);
    this.#cooldownS = DISPATCH_COOLDOWN_S;

    this.#charge(option.cost, 'anamcar');
    cue('receipt');
    this.onDispatched(option.name, spot.roadName);
    this.onChange();

    return {
      ok: true,
      vehicleId: id,
      archetype,
      roadName: spot.roadName,
      distanceM: spot.distanceM,
      cost: option.cost,
      message: `${spot.roadName} ${spot.distanceM}m 앞 도로에 ${option.name} 도착`,
    };
  }

  /** Takes every called car out of the game except the one the player sits in. */
  #sendAway(seat: EntityId | null): void {
    for (const id of this.#called) {
      if (id === seat) continue;
      if (this.#s.entities.get(id)) {
        this.#s.physics.remove(id);
        this.#s.entities.despawn(id);
      }
      this.#damage.delete(id);
      this.#called.delete(id);
      if (id === this.#activeVehicleId) this.#activeVehicleId = null;
    }
  }

  #findRepairTarget(): { vehicle: Readonly<EntityState>; inVehicle: boolean } | null {
    const me = this.#s.entities.get(this.#s.entities.playerId);
    if (!me) return null;
    if (me.vehicle !== null) {
      const v = this.#s.entities.get(me.vehicle);
      if (v && v.kind === EntityKind.Vehicle) return { vehicle: v, inVehicle: true };
    }
    const near: EntityId[] = [];
    this.#s.entities.query(me.position.x, me.position.z, 6.5, [EntityKind.Vehicle], near);
    let best: Readonly<EntityState> | null = null;
    let bestD = Infinity;
    for (const id of near) {
      const v = this.#s.entities.get(id);
      if (!v) continue;
      const d = Math.hypot(v.position.x - me.position.x, v.position.z - me.position.z);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best ? { vehicle: best, inVehicle: false } : null;
  }

  getRepairStatus(): RepairStatus {
    const target = this.#findRepairTarget();
    if (!target) {
      return { vehicleId: null, vehicleLabel: null, damagePct: 0, flipped: false, needsRepair: false, cost: REPAIR_COST, inVehicle: false };
    }
    const { vehicle: v, inVehicle } = target;
    const healthDamage = v.maxHealth > 0 ? Math.round(((v.maxHealth - v.health) / v.maxHealth) * 100) : 0;
    const trackedDamage = this.#damage.get(v.id) ?? 0;
    const damagePct = Math.min(100, Math.max(0, healthDamage, trackedDamage));
    const flipped = Math.abs(v.roll) > FLIP_RAD || Math.abs(v.pitch) > FLIP_RAD;
    const label = v.archetype in ARCHETYPES ? ARCHETYPES[v.archetype as ArchetypeKey].label : v.archetype;
    return {
      vehicleId: v.id,
      vehicleLabel: label,
      damagePct,
      flipped,
      needsRepair: damagePct > 0 || flipped,
      cost: REPAIR_COST,
      inVehicle,
    };
  }

  repairCurrentVehicle(): RepairResult {
    const status = this.getRepairStatus();
    if (status.vehicleId === null) {
      cue('error');
      return { ok: false, vehicleId: null, cost: 0, message: '수리할 차량에 탑승하거나 가까이 다가가 주세요.' };
    }
    if (!status.needsRepair) {
      return { ok: false, vehicleId: status.vehicleId, cost: 0, message: `${status.vehicleLabel ?? '차량'} 상태가 양호합니다.` };
    }
    if (this.balance() < status.cost) {
      cue('error');
      return { ok: false, vehicleId: status.vehicleId, cost: status.cost, message: `수리비 ${status.cost.toLocaleString('ko-KR')}원이 부족합니다.` };
    }

    const v = this.#s.entities.get(status.vehicleId);
    if (!v) return { ok: false, vehicleId: null, cost: 0, message: '차량을 찾을 수 없습니다.' };

    const g = this.#s.world?.ground?.(v.position.x, v.position.z, v.position.y + 1.5);
    const uprightY = (g ? g.y : v.position.y) + 0.3;
    const ctrl = this.#s.physics.vehicle(v.id);
    if (ctrl && (status.flipped || status.damagePct >= 30)) {
      ctrl.teleport({ x: v.position.x, y: uprightY, z: v.position.z }, v.yaw);
    }

    this.#s.entities.mutate(v.id, v.authority, (st) => {
      st.health = st.maxHealth;
      if (status.flipped) {
        st.pitch = 0;
        st.roll = 0;
        st.position.y = uprightY;
        st.velocity.x = 0;
        st.velocity.y = 0;
        st.velocity.z = 0;
      }
      st.tags.delete('damaged');
    });
    this.#damage.set(v.id, 0);

    this.#charge(status.cost, 'anamcar-repair');
    cue('receipt');
    this.onChange();

    return {
      ok: true,
      vehicleId: v.id,
      cost: status.cost,
      message: `${status.vehicleLabel ?? '차량'} 긴급 수리 완료`,
    };
  }

  reset(): void {
    this.#cooldownS = 0;
    this.#unreconciledSpent = 0;
    this.#pendingCheck = null;
    this.#damage.clear();
    this.#called.clear();
    this.#activeVehicleId = null;
    this.onChange();
  }

  dispose(): void {
    for (const off of this.#off.splice(0)) off();
    this.#sendAway(this.#s.entities.get(this.#s.entities.playerId)?.vehicle ?? null);
    this.#called.clear();
    this.#activeVehicleId = null;
    this.#damage.clear();
  }
}

import type { Vec3 } from './math.ts';

export type EntityId = number & { readonly __b: 'entity' };
export const NO_ENTITY = 0 as EntityId;
export const EntityKind = { Player: 1, Ped: 2, Vehicle: 3, Pursuer: 4, Animal: 5, Boss: 6, Pickup: 7, Prop: 8 } as const;
export type EntityKind = (typeof EntityKind)[keyof typeof EntityKind];

/** Indices below this belong to Rust simulation slots; EntityStore issues the rest. */
export const SIM_INDEX_LIMIT = 4096;
/** kind 4 bits << 28 | generation 8 bits << 20 | index 20 bits */
export const makeEntityId = (kind: EntityKind, generation: number, index: number): EntityId =>
  (((kind << 28) | ((generation & 0xff) << 20) | (index & 0xfffff)) >>> 0) as EntityId;
export const kindOf = (id: EntityId): EntityKind => (id >>> 28) as EntityKind;
export const indexOf = (id: EntityId): number => id & 0xfffff;

/** Who may write position, rotation and velocity. */
export type Authority = 'physics' | 'sim' | 'script';

export interface EntityState {
  readonly id: EntityId; readonly kind: EntityKind;
  authority: Authority;
  position: Vec3;
  /** radians */ yaw: number; pitch: number; roll: number;
  /** m/s */ velocity: Vec3;
  health: number; maxHealth: number;
  /** Key of ARCHETYPES. */ archetype: string;
  /** Seconds left lying down after being knocked out; 0 when up. */ downedS: number;
  vehicle: EntityId | null;
  tags: Set<string>;
}
export interface Pose { position: Vec3; yaw: number; pitch: number; roll: number }

export interface EntityStore {
  readonly playerId: EntityId;
  spawn(kind: EntityKind, init: Partial<Omit<EntityState, 'id' | 'kind'>>): EntityId;
  /** Used only by src/sim to mirror agents that Rust created. */
  adopt(id: EntityId, init: Partial<Omit<EntityState, 'id' | 'kind'>>): void;
  despawn(id: EntityId): void;
  get(id: EntityId): Readonly<EntityState> | null;
  /** Throws when writer does not match the entity's authority and fn changes the pose or velocity. */
  mutate(id: EntityId, writer: Authority, fn: (s: EntityState) => void): boolean;
  setAuthority(id: EntityId, next: Authority): void;
  query(x: number, z: number, r: number, kinds: readonly EntityKind[], out: EntityId[]): number;
  all(kind: EntityKind): Iterable<Readonly<EntityState>>;
  /** Interpolated pose for drawing. */
  renderPose(id: EntityId, alpha: number, out: Pose): boolean;
}

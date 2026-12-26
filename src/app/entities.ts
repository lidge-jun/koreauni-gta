import { EntityKind, SIM_INDEX_LIMIT, indexOf, kindOf, makeEntityId, NO_ENTITY } from '../contracts/entity.ts';
import type { Authority, EntityId, EntityState, EntityStore, Pose } from '../contracts/entity.ts';

type Mutable = { -readonly [K in keyof EntityState]: EntityState[K] };
const CELL = 32;
const TAU = Math.PI * 2;
const lerpAngle = (a: number, b: number, t: number): number => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
  return a + d * t;
};

export interface ManagedEntityStore extends EntityStore {
  /** Call once at the start of every tick: the current pose becomes the previous one. */
  beginTick(): void;
  clear(): void;
  digest(): number;
}

export function createEntityStore(): ManagedEntityStore {
  const live = new Map<EntityId, Mutable>();
  const before = new Map<EntityId, Pose>();
  const generations = new Map<number, number>();
  const free: number[] = [];
  let next = SIM_INDEX_LIMIT;
  let player = NO_ENTITY;
  let grid: Map<number, EntityId[]> | null = null;
  const cellKey = (x: number, z: number): number => (Math.floor(x / CELL) + 32768) * 65536 + Math.floor(z / CELL) + 32768;

  const create = (id: EntityId, kind: EntityKind, init: Partial<Omit<EntityState, 'id' | 'kind'>>): void => {
    const s: Mutable = {
      id, kind, authority: init.authority ?? 'script', position: { x: 0, y: 0, z: 0, ...init.position },
      yaw: init.yaw ?? 0, pitch: init.pitch ?? 0, roll: init.roll ?? 0, velocity: { x: 0, y: 0, z: 0, ...init.velocity },
      health: init.health ?? 100, maxHealth: init.maxHealth ?? 100, archetype: init.archetype ?? '', downedS: init.downedS ?? 0,
      vehicle: init.vehicle ?? null, tags: new Set(init.tags),
    };
    live.set(id, s);
    before.set(id, { position: { ...s.position }, yaw: s.yaw, pitch: s.pitch, roll: s.roll });
    grid = null;
  };
  const index = (): Map<number, EntityId[]> => {
    if (grid) return grid;
    grid = new Map();
    for (const s of live.values()) {
      const k = cellKey(s.position.x, s.position.z), list = grid.get(k);
      if (list) list.push(s.id); else grid.set(k, [s.id]);
    }
    return grid;
  };

  const store: ManagedEntityStore = {
    get playerId() { return player; },
    spawn(kind, init) {
      const i = free.pop() ?? next++;
      const g = ((generations.get(i) ?? 0) + 1) & 0xff;
      generations.set(i, g);
      const id = makeEntityId(kind, g, i);
      create(id, kind, init);
      if (kind === EntityKind.Player) player = id;
      return id;
    },
    adopt(id, init) {
      if (indexOf(id) >= SIM_INDEX_LIMIT) throw new Error(`entity ${id} is outside the simulation index range`);
      create(id, kindOf(id), { authority: 'sim', ...init });
    },
    despawn(id) {
      if (!live.delete(id)) return;
      before.delete(id);
      grid = null;
      // A slot that has used up its generations rests for good: the next id would be one that somebody may still remember.
      const i = indexOf(id);
      if (i >= SIM_INDEX_LIMIT && generations.get(i) !== 0xff) free.push(i);
      if (id === player) player = NO_ENTITY;
    },
    get(id) { return live.get(id) ?? null; },
    mutate(id, writer, fn) {
      const s = live.get(id);
      if (!s) return false;
      if (writer === s.authority) { try { fn(s); } finally { grid = null; } return true; }
      const { x, y, z } = s.position, { yaw, pitch, roll } = s, vx = s.velocity.x, vy = s.velocity.y, vz = s.velocity.z;
      let moved = false;
      try { fn(s); } finally {
        moved = s.position.x !== x || s.position.y !== y || s.position.z !== z || s.yaw !== yaw || s.pitch !== pitch || s.roll !== roll
          || s.velocity.x !== vx || s.velocity.y !== vy || s.velocity.z !== vz;
        if (moved) { s.position = { x, y, z }; s.velocity = { x: vx, y: vy, z: vz }; s.yaw = yaw; s.pitch = pitch; s.roll = roll; }
      }
      if (moved) throw new Error(`${writer} moved entity ${id} (${s.archetype}), which belongs to ${s.authority}`);
      return true;
    },
    setAuthority(id: EntityId, to: Authority) { const s = live.get(id); if (s) s.authority = to; },
    query(x, z, r, kinds, out) {
      out.length = 0;
      const r2 = r * r, i0 = Math.floor((x - r) / CELL), i1 = Math.floor((x + r) / CELL), j0 = Math.floor((z - r) / CELL), j1 = Math.floor((z + r) / CELL);
      const look = (s: Mutable): void => { if (kinds.includes(s.kind) && (s.position.x - x) ** 2 + (s.position.z - z) ** 2 <= r2) out.push(s.id); };
      if (i1 >= i0 && j1 >= j0) {
        // More squares than there is anybody to find: a search of the whole map would stand still among empty ones.
        if ((i1 - i0 + 1) * (j1 - j0 + 1) > live.size) for (const s of live.values()) look(s);
        else { const g = index(); for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const id of g.get((i + 32768) * 65536 + j + 32768) ?? []) look(live.get(id)!); }
      }
      out.sort((a, b) => a - b);
      return out.length;
    },
    *all(kind) { for (const s of live.values()) if (s.kind === kind) yield s; },
    renderPose(id, alpha, out) {
      const s = live.get(id), p = before.get(id);
      if (!s || !p) return false;
      // A jump of more than 4 m in one tick is a teleport: do not smear it across the frame.
      const far = Math.abs(s.position.x - p.position.x) + Math.abs(s.position.y - p.position.y) + Math.abs(s.position.z - p.position.z) > 4;
      const t = far ? 1 : alpha;
      out.position.x = p.position.x + (s.position.x - p.position.x) * t;
      out.position.y = p.position.y + (s.position.y - p.position.y) * t;
      out.position.z = p.position.z + (s.position.z - p.position.z) * t;
      out.yaw = lerpAngle(p.yaw, s.yaw, t); out.pitch = lerpAngle(p.pitch, s.pitch, t); out.roll = lerpAngle(p.roll, s.roll, t);
      return true;
    },
    beginTick() {
      for (const s of live.values()) {
        const p = before.get(s.id)!;
        p.position.x = s.position.x; p.position.y = s.position.y; p.position.z = s.position.z;
        p.yaw = s.yaw; p.pitch = s.pitch; p.roll = s.roll;
      }
    },
    /** Takes everyone away one by one, so ids from before stay used: whoever still holds one finds nobody, and not someone new. */
    clear() { for (const id of [...live.keys()]) store.despawn(id); },
    digest() {
      const f = new Float64Array(5), b = new Uint32Array(f.buffer);
      let h = 0;
      for (const s of live.values()) {
        f[0] = s.id; f[1] = s.position.x; f[2] = s.position.y; f[3] = s.position.z; f[4] = s.yaw + s.health;
        let e = 2166136261;
        for (const w of b) e = Math.imul(e ^ w, 16777619);
        h = (h + (e >>> 0)) >>> 0;
      }
      return h;
    },
  };
  return store;
}

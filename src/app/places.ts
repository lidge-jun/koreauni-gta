import type { Services } from '../contracts/loop.ts';
import type { PlaceDefinition, PlaceRegistry } from '../contracts/place.ts';

/** Seconds ahead for which the models of places are loaded, and the farthest this looks, metres. */
const AHEAD_S = 6, AHEAD_MOST = 160;
/** Metres from the middle of a place, now or soon, at which the files of its near models are fetched, and at which they are let go of. */
const FETCH = 230, LEAVE = 420;
export interface EarlyFiles { ahead(id: string): void; forget(id: string): void }
/** Models of a place by the names in the manifests, such as 'campus.main_hall.lod0' or 'medice/hospital.near'. */
export const modelsOf = (place: string, entries: readonly { id: string; type: string }[]): string[] => entries.filter((e) => e.type === 'glb' && e.id.split(/[./]/).includes(place)).map((e) => e.id);

/** Registers places, their floors, and loads or enters them as the player moves. */
export function createPlaces(services: () => Services, onError: (where: string, e: unknown) => void, files?: EarlyFiles) {
  const places = new Map<string, PlaceDefinition>();
  const status = new Map<string, { exterior: boolean; interior: boolean; inside: boolean }>();
  let pending = 0;
  const models = new Map<string, readonly string[]>(), fetched = new Set<string>(); let was: { x: number; z: number; tick: number } | null = null;
  const load = (p: PlaceDefinition, level: 'exterior' | 'interior'): void => {
    pending++;
    p.load(level).catch((e: unknown) => onError(`place ${p.id} ${level}`, e)).finally(() => { pending--; });
  };
  const registry: PlaceRegistry = {
    register(p) {
      if (places.has(p.id)) throw new Error(`place ${p.id} registered twice`);
      places.set(p.id, p);
      status.set(p.id, { exterior: false, interior: false, inside: false });
      for (const f of p.floors) services().world.registerFloor(p.id, f);
    },
    get: (id) => places.get(id) ?? null,
    all: () => [...places.values()],
    nearestAnchor(kind, at) {
      let best: ReturnType<PlaceRegistry['nearestAnchor']> = null, d = Infinity;
      for (const p of places.values()) for (const anchor of p.anchors) {
        const e = Math.hypot(anchor.position.x - at.x, anchor.position.z - at.z);
        if (anchor.kind === kind && e < d) { d = e; best = { placeId: p.id, anchor }; }
      }
      return best;
    },
  };
  return {
    registry,
    get pending() { return pending; },
    /** tick: when this is, for looking ahead. Without it the player was put here and does not move. */
    update(x: number, y: number, z: number, tick?: number): void {
      const s = services(), dt = was && tick !== undefined ? (tick - was.tick) / 60 : 0; let ax = x, az = z;
      if (was && dt > 0) { const vx = (x - was.x) / dt, vz = (z - was.z) / dt, v = Math.hypot(vx, vz); /* nobody drives 60 m/s */ if (v > 0.5 && v < 60) { const k = Math.min(AHEAD_S, AHEAD_MOST / v); ax += vx * k; az += vz * k; } } was = tick === undefined ? null : { x, z, tick };
      const here = s.world.ground(x, z, y)?.placeId ?? null;
      for (const p of places.values()) {
        const st = status.get(p.id)!, d = Math.hypot(p.center.x - x, p.center.z - z);
        if (files) {
          const near = Math.min(d, Math.hypot(p.center.x - ax, p.center.z - az));
          if (near < FETCH && !fetched.has(p.id)) { fetched.add(p.id); let l = models.get(p.id); if (!l) models.set(p.id, l = modelsOf(p.id, s.assets.all())); for (const id of l) files.ahead(id); }
          else if (near > LEAVE && fetched.delete(p.id)) for (const id of models.get(p.id) ?? []) files.forget(id);
        }
        if (!st.exterior && d < p.preloadRadius * 2) { st.exterior = true; load(p, 'exterior'); }
        else if (st.exterior && d > p.preloadRadius * 2.5) { st.exterior = false; p.unload('exterior'); }
        if (p.floors.length > 0) {
          if (!st.interior && d < p.preloadRadius) { st.interior = true; load(p, 'interior'); }
          else if (st.interior && d > p.preloadRadius * 1.3) { st.interior = false; p.unload('interior'); }
        }
        const inside = here === p.id || (p.floors.length === 0 && d < p.activeRadius);
        if (inside !== st.inside) { st.inside = inside; s.events.emit(inside ? 'place.entered' : 'place.left', { placeId: p.id }); }
      }
    },
    currentId(): string | null { for (const [id, st] of status) if (st.inside) return id; return null; },
  };
}

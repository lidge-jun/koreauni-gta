import type { Services } from '../contracts/loop.ts';
import type { PlaceDefinition, PlaceRegistry } from '../contracts/place.ts';

/** Seconds ahead for which the models of places are loaded, and the farthest this looks, metres. */
const AHEAD_S = 6, AHEAD_MOST = 160;
/** Metres from the middle of a place, now or soon, at which the files of its near models are fetched, and at which they are let go of. */
const FETCH = 230, LEAVE = 420;
/** Updates until a place that did not load is asked for again, and the most of them. It doubles with every failure. An update comes every quarter second. */
const RETRY = 20, RETRY_MOST = 240;
export interface EarlyFiles { ahead(id: string): void; forget(id: string): void }
type Level = 'exterior' | 'interior';
/** wanted: the player is near enough. loaded and busy: what load has done so far. rest: updates until the next try. */
interface Stage { wanted: boolean; loaded: boolean; busy: boolean; rest: number; failures: number }
const stage = (): Stage => ({ wanted: false, loaded: false, busy: false, rest: 0, failures: 0 });
/** Models of a place by the names in the manifests, such as 'campus.main_hall.lod0' or 'medice/hospital.near'. */
export const modelsOf = (place: string, entries: readonly { id: string; type: string }[]): string[] => entries.filter((e) => e.type === 'glb' && e.id.split(/[./]/).includes(place)).map((e) => e.id);

/** Registers places, their floors, and loads or enters them as the player moves. */
export function createPlaces(services: () => Services, onError: (where: string, e: unknown) => void, files?: EarlyFiles) {
  const places = new Map<string, PlaceDefinition>();
  const status = new Map<string, { exterior: Stage; interior: Stage; inside: boolean }>();
  let pending = 0;
  const models = new Map<string, readonly string[]>(), fetched = new Set<string>(); let was: { x: number; z: number; tick: number } | null = null;
  const unload = (p: PlaceDefinition, level: Level): void => { try { p.unload(level); } catch (e) { onError(`place ${p.id} ${level}`, e); } };
  const load = async (p: PlaceDefinition, level: Level, q: Stage): Promise<void> => {
    q.busy = true; pending++;
    try { await p.load(level); q.loaded = true; q.failures = 0; } catch (e) {
      q.rest = Math.min(RETRY_MOST, RETRY * 2 ** q.failures++);
      // Half of it may stand already.
      unload(p, level); onError(`place ${p.id} ${level}`, e);
    } finally { q.busy = false; pending--; }
  };
  /** Brings a place to where it should be. While it loads it is left alone: what arrives after an unload would stay, and stand there twice after a return. */
  const settle = (p: PlaceDefinition, level: Level, q: Stage): void => {
    if (q.busy) return;
    if (!q.wanted) { q.rest = q.failures = 0; if (q.loaded) { q.loaded = false; unload(p, level); } } else if (!q.loaded) { if (q.rest > 0) q.rest--; else void load(p, level, q); }
  };
  const registry: PlaceRegistry = {
    register(p) {
      if (places.has(p.id)) throw new Error(`place ${p.id} registered twice`);
      const floors: (() => void)[] = [];
      try { for (const f of p.floors) floors.push(services().world.registerFloor(p.id, f)); } catch (e) { for (const remove of floors) remove(); throw e; }
      places.set(p.id, p);
      status.set(p.id, { exterior: stage(), interior: stage(), inside: false });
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
      if (![x, y, z].every(Number.isFinite)) return;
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
        st.exterior.wanted = d < p.preloadRadius * (st.exterior.wanted ? 2.5 : 2); settle(p, 'exterior', st.exterior);
        if (p.floors.length > 0) { st.interior.wanted = d < p.preloadRadius * (st.interior.wanted ? 1.3 : 1); settle(p, 'interior', st.interior); }
        const inside = here === p.id || (p.floors.length === 0 && d < p.activeRadius);
        if (inside !== st.inside) { st.inside = inside; s.events.emit(inside ? 'place.entered' : 'place.left', { placeId: p.id }); }
      }
    },
    currentId(): string | null { for (const [id, st] of status) if (st.inside) return id; return null; },
  };
}

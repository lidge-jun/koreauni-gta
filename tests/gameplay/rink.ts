/** The ice of the real hall and the ground of places that sit over terrain openings, for tests that run without a screen. */
import { readFileSync } from 'node:fs';
import type { Services } from '../../src/contracts/loop.ts';
import type { AnchorKind } from '../../src/contracts/place.ts';
import type { Surface } from '../../src/contracts/world.ts';
import { readCollision, toGame } from '../../src/places/campus/landmark.ts';
import type { LandmarkSite } from '../../src/places/campus/landmark.ts';
import { site as centralPlaza } from '../../src/places/campus/generated/central_plaza.ts';
import { site as sciencePlaza } from '../../src/places/science_plaza/generated/site.ts';
import { SITES as anamSites } from '../../src/places/anam_interiors/sites.ts';
import { site as piville } from '../../src/places/piville/generated/piville.ts';
import { SITES as hanaSites } from '../../src/places/hana_sci/sites.ts';
import { toWorld } from '../../src/places/medice/ground.ts';
import { placeSite } from '../../src/places/medice/layout.ts';
import type { SiteMeta } from '../../src/places/medice/layout.ts';

const meta = JSON.parse(readFileSync(new URL('../../public/assets/medice/rink.site.json', import.meta.url), 'utf8')) as SiteMeta;
const HOLE_SITES: readonly { site: LandmarkSite; label: string; collision: string }[] = [
  { site: centralPlaza, label: '고려대학교 중앙광장', collision: '../../public/assets/campus/central_plaza/collision.bin' },
  { site: anamSites.find((q) => q.id === 'anam_station')! as unknown as LandmarkSite, label: '안암역', collision: '../../public/assets/landmarks/anam_interiors/anam_station/collision.bin' },
  { site: hanaSites.find((q) => q.id === 'hana_square')! as unknown as LandmarkSite, label: '하나스퀘어', collision: '../../public/assets/landmarks/hana_sci/hana_square/collision.bin' },
  { site: piville, label: '고려대학교 파이빌99', collision: '../../public/assets/landmarks/piville/collision.bin' },
  { site: sciencePlaza as unknown as LandmarkSite, label: sciencePlaza.label, collision: '../../public/assets/landmarks/science_plaza/collision.bin' },
];
const COLLISIONS = new Map<string, { vertices: Float32Array; indices: Uint32Array }>();
function collisionOf(rel: string): { vertices: Float32Array; indices: Uint32Array } {
  let c = COLLISIONS.get(rel);
  if (!c) { const b = readFileSync(new URL(rel, import.meta.url)); c = readCollision(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); COLLISIONS.set(rel, c); }
  return c;
}
/** Registers floors and collision meshes for places that replace terrain openings, matching what the live game loads at init. */
export function holePlaces(s: Services): void {
  const known = new Set(s.places.all().map((p) => p.id));
  for (const { site, label, collision } of HOLE_SITES) {
    if (known.has(site.id)) continue;
    const floors = site.floors.map((f) => ({ id: site.id + '.' + f.id, y: f.y + site.origin[1]!, surface: f.surface as Surface, ceilingY: f.ceilingY + site.origin[1]!, ring: f.ring.map((p) => toGame(site, p[0]!, p[1]!)) }));
    const anchors = site.anchors.map((a) => { const [x, z] = toGame(site, a.position[0]!, a.position[2]!); return { id: a.id, kind: a.kind as AnchorKind, position: { x, y: a.position[1]! + site.origin[1]!, z }, yaw: a.yaw + site.yaw }; });
    s.places.register({ id: site.id, label, buildingIds: [], center: { x: site.origin[0]!, y: site.origin[1]!, z: site.origin[2]! }, preloadRadius: 320, activeRadius: 60, anchors, floors, load: () => Promise.resolve(), unload() {} });
    s.physics.addStatic('hole.' + site.id, { shape: 'trimesh', ...collisionOf(collision) }, { x: site.origin[0]!, y: site.origin[1]!, z: site.origin[2]! }, site.yaw, 'stone');
  }
}
export function rink(s: Services): void {
  const { frame, floors, centre } = placeSite(s.world, meta), { cx, cz, hx, hz, y } = meta.ice!, top = frame.y + y;
  const box = (x: number, z: number, h: [number, number, number], at: number, surface: 'ice' | 'indoor'): void => { const [wx, wz] = toWorld(frame, x, z); s.physics.addStatic(meta.id, { shape: 'box', half: { x: h[0], y: h[1], z: h[2] } }, { x: wx, y: at, z: wz }, meta.yaw, surface); };
  box(cx, cz, [hx + 1, 0.2, hz + 1], top - 0.2, 'ice');
  for (const k of [1, -1]) { box(cx, cz + k * (hz + 0.2), [hx, 0.6, 0.2], top + 0.6, 'indoor'); box(cx + k * (hx + 0.2), cz, [0.2, 0.6, hz], top + 0.6, 'indoor'); }
  // The goals: four metres from the boards, solid to bodies and machines.
  for (const k of [1, -1]) box(cx + k * (hx - 4 + 0.55), cz, [0.55, 0.6, 0.95], top + 0.6, 'indoor');
  s.places.register({ id: meta.id, label: meta.label, buildingIds: [], center: { x: centre[0], y: frame.y, z: centre[1] }, preloadRadius: meta.radius, activeRadius: meta.radius / 2, anchors: [], floors: floors.filter((f) => f.surface === 'ice'), load: () => Promise.resolve(), unload() {} });
}
/** From the coordinates of the hall to the map. */
export const hallToWorld = (s: Services, x: number, z: number): { x: number; z: number } => { const [a, b] = toWorld(placeSite(s.world, meta).frame, x, z); return { x: a, z: b }; };

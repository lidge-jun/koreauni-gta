import { BoxGeometry, BufferAttribute, Group, Mesh } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId } from '../../contracts/entity.ts';
import type { Services } from '../../contracts/loop.ts';
import { toGame } from '../campus/landmark.ts';
import type { Materials } from './materials.ts';
import type { DistrictSite, PropSpot } from './types.ts';

const WALKERS = [EntityKind.Player, EntityKind.Ped, EntityKind.Pursuer, EntityKind.Animal], DRIVERS = [EntityKind.Vehicle];
/** A box in the attribute layout of the district: colour is the square root of the linear colour. */
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, hex: number, glow = 0): BufferGeometry => {
  const g = new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), n = g.getAttribute('position').count, c = new Uint8Array(n * 4), v = [16, 8, 0].map((s) => Math.round(Math.sqrt((((hex >> s) & 255) / 255) ** 2.2) * 255));
  for (let i = 0; i < n; i++) c.set([v[0]!, v[1]!, v[2]!, glow * 255], i * 4); g.setAttribute('color', new BufferAttribute(c, 4, true)); return g;
};
const joined = (l: BufferGeometry[]): BufferGeometry => { const g = mergeGeometries(l); for (const p of l) p.dispose(); return g; };
const ease = (t: number): number => t * t * (3 - 2 * t);

/** Sliding doors that open for anybody who comes near. They carry no collision: an open way must never trap a walker. */
export function createDoors(s: Services, mats: Materials, sites: readonly DistrictSite[]) {
  const found: EntityId[] = [], doors = sites.flatMap((site) => site.doors.map((d) => {
    const { half: w, height: h } = d, f = 0.05, [x, z] = toGame(site, d.at[0]!, d.at[2]!), root = new Group(); root.name = 'hospital_district.door ' + site.id; root.position.set(x, site.origin[1]! + d.at[1]!, z); root.rotation.y = site.yaw;
    const frame = joined([box(0, w, 0, 0.09, -0.022, 0.022, 0xc9cecf), box(0, w, h - 0.06, h, -0.022, 0.022, 0xc9cecf), box(0, f, 0.09, h - 0.06, -0.022, 0.022, 0xc9cecf), box(w - f, w, 0.09, h - 0.06, -0.022, 0.022, 0xc9cecf), box(f, w - f, 1.02, 1.1, -0.012, 0.012, 0x7d1128)]), pane = box(f, w - f, 0.09, h - 0.06, -0.006, 0.006, 0xffffff);
    const leaves = [-1, 1].map((side) => { const g = new Group(); for (const [geo, slot] of [[frame, 'metal'], [pane, 'clear']] as const) { const m = new Mesh(geo, mats.outside(slot)); m.position.x = side < 0 ? -w : 0; m.castShadow = slot === 'metal'; m.receiveShadow = slot === 'metal'; if (slot === 'clear') m.renderOrder = 2; g.add(m); } root.add(g); return { g, side }; });
    root.visible = false; s.scene.add(root); return { root, leaves, x, y: root.position.y, z, reach: d.reach, w, open: 0, geometry: [frame, pane] };
  }));
  return {
    doors,
    update(dt: number): void {
      const c = s.camera.position;
      for (const d of doors) {
        d.root.visible = Math.hypot(c.x - d.x, c.z - d.z) < 90; if (!d.root.visible && d.open === 0) continue;
        s.entities.query(d.x, d.z, d.reach, WALKERS, found); let to = 0; for (const id of found) { const e = s.entities.get(id); if (e && Math.abs(e.position.y - d.y) < 2) { to = 1; break; } }
        if (d.open === to) continue; d.open += Math.sign(to - d.open) * Math.min(Math.abs(to - d.open), dt / 0.6); const o = ease(d.open) * (d.w - 0.06); for (const l of d.leaves) l.g.position.x = l.side * o;
      }
    },
    dispose(): void { for (const d of doors) { s.scene.remove(d.root); for (const g of d.geometry) g.dispose(); } doors.length = 0; },
  };
}

/** Arm of the ambulance barrier. It rises for vehicles; people walk past it. The post is a loose thing of props.ts. */
export function createBarriers(s: Services, mats: Materials, spots: readonly (PropSpot & { y: number })[]) {
  const found: EntityId[] = [], LONG = 5.2, geometry = joined([...Array.from({ length: 8 }, (_, i) => box(0.1 + (i * LONG) / 8, 0.1 + ((i + 1) * LONG) / 8, -0.045, 0.045, -0.025, 0.025, i % 2 ? 0xf4f4f1 : 0xd3202a, 0.5)), box(-0.42, -0.1, -0.09, 0.09, -0.05, 0.05, 0x2b2f33)]);
  const arms = spots.map((q) => { const m = new Mesh(geometry, mats.outside('plain')); m.name = 'hospital_district.barrier arm'; m.position.set(q.x + Math.sin(q.yaw) * 0.22, q.y + 0.95, q.z + Math.cos(q.yaw) * 0.22); m.rotation.set(0, q.yaw, 0, 'YXZ'); m.castShadow = true; m.visible = false; s.scene.add(m); return { m, q, open: 0, hold: 0 }; });
  return {
    arms,
    update(dt: number): void {
      const c = s.camera.position;
      for (const a of arms) {
        a.m.visible = Math.hypot(c.x - a.q.x, c.z - a.q.z) < 160; if (!a.m.visible) continue;
        const cos = Math.cos(a.q.yaw), sin = Math.sin(a.q.yaw), n = s.entities.query(a.q.x + cos * 2.8, a.q.z - sin * 2.8, 8.5, DRIVERS, found); a.hold = n > 0 ? 2 : Math.max(0, a.hold - dt);
        const to = a.hold > 0 ? 1 : 0; if (a.open === to) continue; a.open += Math.sign(to - a.open) * Math.min(Math.abs(to - a.open), dt / 1.1); a.m.rotation.z = ease(a.open) * 1.42;
      }
    },
    dispose(): void { for (const a of arms) s.scene.remove(a.m); geometry.dispose(); arms.length = 0; },
  };
}

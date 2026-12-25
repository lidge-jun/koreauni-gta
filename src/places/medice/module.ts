/** Hospital, medical school, ice rink, gymnasium and sports ground. Register this module after 'physics' and 'city' in src/app/modules.ts. */
import { PointLight } from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { cameraPosition, exp, float, max, mix, mx_noise_float, positionWorld, select, uniform, vec3 } from 'three/tsl';
import { EntityKind } from '../../contracts/entity.ts';
import type { EntityId } from '../../contracts/entity.ts';
import type { GameModule, ModuleFactory, Services } from '../../contracts/loop.ts';
import { toLocal } from './ground.ts';
import type { Frame } from './ground.ts';
import { Breath } from './breath.ts';
import { IceSheet, iceMaterial } from './ice.ts';
import { clock, frame, Library, SCANS } from './materials.ts';
import type { N, ScanInfo } from './materials.ts';
import { Scoreboard } from './scoreboard.ts';
import { Site } from './site.ts';
import type { SiteMeta } from './layout.ts';

/** For missions: the paintable ice, the scoreboard and conversion between world and rink coordinates. Null until the module has started. */
export interface RinkControl { ice: IceSheet; board: Scoreboard; toLocal(x: number, z: number): [number, number]; /** add to a world yaw */ yaw: number }
let rink: RinkControl | null = null;
export const getRink = (): RinkControl | null => rink;
const frames = new Map<string, Frame>();
/** Where a building of this lane stands, for converting its own coordinates to the world. */
export function getSiteFrame(id: string): Frame { const f = frames.get(id); if (!f) throw new Error('no site ' + id); return f; }

export const createModule: ModuleFactory = (s: Services): GameModule => {
  const sites: Site[] = [], bodies: EntityId[] = [], marks: EntityId[] = [], board = new Scoreboard(), breath = new Breath(), lamp = new PointLight(0xfff0dc, 0, 16, 1), hazeY = uniform(-1000), kinds = [EntityKind.Player, EntityKind.Ped, EntityKind.Pursuer, EntityKind.Animal, EntityKind.Vehicle];
  let sheet: IceSheet | null = null, indoors: Site | null = null, nextBreath = 0, rnd: () => number = () => 0.5;
  /** Cold air pools over the ice: thin mist that thickens towards the surface. */
  const haze = (c: N): N => {
    const p = positionWorld as N, e = cameraPosition as N, H = 0.75, a = max(float(0), p.y.sub(hazeY)), b = max(float(0), e.y.sub(hazeY)), dy = b.sub(a), d = p.sub(e).length(), mean = select(dy.abs().greaterThan(0.02), exp(a.div(-H)).sub(exp(b.div(-H))).mul(H).div(dy), exp(a.div(-H))) as N;
    const drift = (mx_noise_float(vec3(p.x.mul(0.16).add(clock.mul(0.05)), a.mul(0.8).sub(clock.mul(0.03)), p.z.mul(0.16))) as N).mul(0.55).add(1), k = exp(d.mul(mean).mul(drift).mul(-0.016)).oneMinus();
    return mix(c, vec3(0.62, 0.7, 0.75), k.clamp(0, 0.5));
  };
  return {
    name: 'medice',
    async init() {
      const { assets } = s, names = [...SCANS.flatMap((n) => [`${n}_c`, `${n}_n`]), 'signs_c', 'icepaint_c', 'icecuts_n', 'boardwear_c'];
      const [info, metas, ...maps] = await Promise.all([assets.load<Record<string, ScanInfo>>('medice/scans'), Promise.all(assets.all().filter((a) => a.lane === 'medice' && a.id.endsWith('.site')).map((a) => assets.load<SiteMeta>(a.id))), ...names.map((n) => assets.load<Texture>(`medice/${n}`))]);
      const lib = new Library(new Map(names.map((n, i) => [n, maps[i] as Texture])), info); rnd = s.random('medice');
      for (const meta of metas) {
        const own = meta.ice ? new IceSheet(meta.ice) : null; if (own) sheet = own;
        const site = new Site(s, lib, meta, (part, name, tex) => (own && name === 'ice' ? iceMaterial(lib, tex, own, haze) : name === 'board_led' && part === 'int' ? board.material() : null), own ? haze : null);
        if (own) { hazeY.value = site.frame.y + own.shape.y; rink = { ice: own, board, toLocal: (x, z) => toLocal(site.frame, x, z), yaw: -meta.yaw }; }
        frames.set(meta.id, site.frame); await site.init(); s.places.register(site.place); sites.push(site);
      }
      s.scene.add(lamp, breath.mesh);
    },
    tick: {
      resolve({ tick }) {
        if (!sheet || !rink) return;
        if (tick % 60 === 0) sheet.dry();
        if (tick % 6 !== 0) return;
        // Everything that moves over the ice leaves its mark; a resurfacer lays water, unless it is the rival of the mission.
        const c = sites.find((q) => q.meta.ice)!.frame; s.entities.query(c.ox, c.oz, 45, kinds, marks);
        for (const id of marks) {
          const e = s.entities.get(id)!, v = Math.hypot(e.velocity.x, e.velocity.z); if (v < 0.3 || e.vehicle !== null || Math.abs(e.position.y - c.y - sheet.shape.y) > 1.2) continue;
          const [x, z] = rink.toLocal(e.position.x, e.position.z), yaw = Math.atan2(-e.velocity.x, -e.velocity.z) + rink.yaw; if (!sheet.contains(x, z)) continue;
          if (e.archetype === 'resurfacer' && !e.tags.has('rival')) sheet.resurface(x, z, yaw, 4, v * 0.1 + 0.6);
          else { const big = e.kind === EntityKind.Vehicle || e.archetype === 'resurfacer'; sheet.scratch(x, z, yaw, big ? 2 : 0.5, v * 0.1 + 0.3, big ? 0.3 : 0.05); }
        }
      },
    },
    frame: {
      stream() { for (const site of sites) site.stream(); },
      animate({ frameDt }) {
        frame.night.value = s.environment.night; frame.wet.value = s.environment.wetness;
        for (const site of sites) site.animate(frameDt);
        const me = s.entities.get(s.entities.playerId); if (!me) return;
        indoors = sites.find((q) => q.inside(me.position)) ?? null;
        // Indoor faces carry their own light. This lamp only reaches people and vehicles, and is off outside.
        const open = !indoors && s.environment.night > 0.02 && sites.some((q) => q.floodlit(me.position));
        lamp.intensity = indoors ? 9 / (1 + 1.4 * s.environment.night) : open ? 7 * s.environment.night : 0; if (indoors || open) lamp.position.set(me.position.x + 1.2, me.position.y + 4.2, me.position.z + 0.8);
        bodies.length = 0; if (indoors) s.entities.query(s.camera.position.x, s.camera.position.z, 45, kinds, bodies);
        frame.bodies.forEach((v, i) => { const e = i < bodies.length ? s.entities.get(bodies[i]) : null; if (e && !(e.id === me.id && me.vehicle !== null)) v.set(e.position.x, e.position.y, e.position.z, e.kind === EntityKind.Vehicle ? 1.5 : 0.36); else v.set(0, -999, 0, 0.3); });
        const cold = indoors !== null && indoors.meta.ice !== undefined; nextBreath -= frameDt * (1 + Math.hypot(me.velocity.x, me.velocity.z) * 0.12);
        if (cold && nextBreath <= 0) { nextBreath = 2.6; for (const id of bodies) { const e = s.entities.get(id)!; if ((e.kind === EntityKind.Player || e.kind === EntityKind.Ped) && e.vehicle === null) breath.exhale({ x: e.position.x - Math.sin(e.yaw) * 0.16, y: e.position.y + 1.55, z: e.position.z - Math.cos(e.yaw) * 0.16 }, e.yaw, e.velocity, rnd); } }
        breath.update(frameDt, cold);
        sheet?.upload(); if (sites.some((q) => q.meta.ice && q.shown === 'near')) board.update(s.environment.clockMinutes);
      },
    },
    reset() { sheet?.reset(); board.score = { home: 0, away: 0, remainingS: null, line: '정빙 매시 50분  뛰지 말고 미끄러지세요' }; rnd = s.random('medice'); },
    dispose() { for (const q of sites) q.dispose(); board.dispose(); breath.dispose(); s.scene.remove(lamp, breath.mesh); rink = null; },
  };
};

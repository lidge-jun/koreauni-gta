/**
 * Surfaces of Hana Square and the Science Library.
 * Outside: sun, sky and lamps of the renderer; the light map adds how much sky a face sees and the lamps of the building at night.
 * Inside: daylight and lamps come from the light map. The real sun is added only where the map says that sky is visible, so that it falls
 * through the glass roofs and never into the rooms below ground.
 */
import { DoubleSide, LinearFilter, MeshStandardNodeMaterial, RepeatWrapping } from 'three/webgpu';
import type { Material, Object3D, Texture } from 'three/webgpu';
import {
  cameraViewMatrix, abs, attribute, cameraPosition, dot, float, floor, Fn, fract, max, mix, mx_noise_float, normalMap, normalWorld, normalWorldGeometry, positionWorld, smoothstep, sqrt, step, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import type { AssetPort } from '../../contracts/assets.ts';
import type { MaterialName, MaterialPort } from '../../contracts/materials.ts';
import type { EnvironmentPort } from '../../contracts/environment.ts';
import { LAMP_RANGE, METRES } from './generated/surfaces.ts';

/** three's node types reject most mixed operators, so node expressions in this file are untyped, as in the medice lane. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type Scan = keyof typeof METRES;
const SCANS = Object.keys(METRES) as Scan[];
/** Mirror strength and metalness of the scanned looking surfaces; roughness comes from their maps. */
const METAL: Partial<Record<Scan, number>> = { steel: 0.55 };
/** Polished floors and walls that show the lamps of the ceiling. */
const POLISHED: Partial<Record<Scan, number>> = { marble: 1, slate: 0.35, stone: 0.18, pattern: 0.2, oak: 0.22 };
type Part = 'lod0' | 'lod1' | 'lod2' | 'interior';

export async function createHanaSciMaterials(assets: AssetPort, port: MaterialPort) {
  const night = uniform(0), rain = uniform(0), wet = uniform(0), day = uniform(1), evening = uniform(0);
  const maps = new Map<string, Texture>(), names = [...SCANS.flatMap((n) => [n + '_c', n + '_n']), 'signs_c', 'leaf_c'];
  await Promise.all(names.map(async (n) => { const t = await assets.load<Texture>('hana_sci.' + n); t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; maps.set(n, t); }));
  const tex = (n: string): Texture => maps.get(n)!;
  const eye = (): N => (cameraPosition as N).sub(positionWorld).normalize();
  const tintOf = (): N => { const c = attribute('color', 'vec4') as N; return c.mul(c); };
  const fresnel = (n: N): N => float(1).sub(dot(n, eye()).abs().clamp(0, 1)).pow(5);
  const toView = (n: N): N => (cameraViewMatrix as N).mul(vec4(n, 0)).xyz.normalize();
  const DAY = vec3(0.93, 0.98, 1.0), LAMP = vec3(1.0, 0.89, 0.74);

  /** x daylight, y lamps, z open sky. */
  // Buildings differ in nothing but this picture, so they wear the same materials and each mesh brings its own.
  const lit: { value: Texture }[] = [];
  const lightOf = (map: Texture): N => { const t = texture(map, uv(1)); t.onObjectUpdate((({ object }: { object: Object3D }) => object.userData.light as Texture | undefined) as never); lit.push(t); const q = (t as N).rgb; return q.mul(q).mul(vec3(1, LAMP_RANGE, 1)); };
  const roomLight = (l: N): N => DAY.mul(l.x).mul(day).mul(0.62).add(LAMP.mul(l.y).mul(mix(float(2.0), float(2.1), night))).add(vec3(0.010, 0.010, 0.012));

  /** Colour, bumps and roughness shared by the inside and the outside version. */
  const surface = (m: MeshStandardNodeMaterial, slot: string): { albedo: N; rough: N } => {
    const c = tintOf();
    if (slot in METRES) {
      const s = slot as Scan, at = (uv() as N).div(METRES[s]), d = texture(tex(s + '_n'), at) as N;
      const far = (texture(tex(s + '_c'), at.mul(0.137).add(0.31)) as N).rgb.dot(vec3(0.33)).sub(0.5).mul(s === 'tile' || s === 'granite' ? 0.10 : 0);
      const xy = d.xy.mul(2).sub(1), z = sqrt(max(float(1).sub(dot(xy, xy)), 0.05));
      m.normalNode = normalMap(vec3(xy, z).mul(0.5).add(0.5) as never);
      m.metalnessNode = float(METAL[s] ?? 0) as never;
      return { albedo: c.rgb.mul((texture(tex(s + '_c'), at) as N).rgb.mul(2).add(far)), rough: d.z };
    }
    if (slot === 'books') {
      // Spines: thin upright lines, a label band, small changes from volume to volume.
      const q = uv() as N, n = floor(q.x), h = fract(n.mul(0.61803).add(c.r.mul(7)));
      const gap = smoothstep(0.0, 0.10, fract(q.x)).mul(smoothstep(1.0, 0.90, fract(q.x))), label = step(0.22, q.y).mul(step(q.y, 0.34)).mul(step(0.35, h));
      const top = smoothstep(h.mul(0.16).oneMinus().add(0.01), h.mul(0.16).oneMinus(), q.y);
      return { albedo: mix(c.rgb.mul(h.mul(0.9).add(0.55)), vec3(0.72, 0.69, 0.60), label).mul(gap.mul(0.8).add(0.2)).mul(top.mul(0.88).add(0.12)), rough: float(0.6) };
    }
    if (slot === 'leaf') { const t = texture(tex('leaf_c'), uv()) as N; m.alphaTest = 0.45; m.side = DoubleSide; m.opacityNode = t.a; return { albedo: c.rgb.mul(t.rgb.mul(2.4)), rough: float(0.85) }; }
    if (slot === 'sign' || slot === 'signLit') return { albedo: (texture(tex('signs_c'), uv()) as N).rgb, rough: float(0.45) };
    // Plain paint, metal and cloth: roughness and metalness travel in the first texture coordinates.
    const q = uv() as N;
    m.metalnessNode = q.y.mul(0.7) as never;
    return { albedo: c.rgb, rough: q.x };
  };

  /** Bright shapes a mirror sees in a building: rows of recessed lamps 3 m apart, or the sky where the roof is glass. */
  const mirrored = (n0: N, l: N, rough: N): N => {
    // Small bumps would tear the lamps apart, so the mirror follows the face with a hint of them.
    const v = eye().negate(), n = mix(normalWorldGeometry, n0, 0.12).normalize(), r = v.sub(n.mul(dot(v, n).mul(2))).normalize(), up = max(r.y, 0.02), hit = (positionWorld as N).add(r.mul(float(3.2).div(up)));
    const cell = fract(hit.xz.div(2.6)).sub(0.5).mul(2.6), soft = rough.mul(2.2).add(0.10), spot = smoothstep(soft.add(0.12), 0.02, cell.length()).mul(float(0.02).div(soft.mul(soft)).min(1.6));
    const reach = smoothstep(0.03, 0.12, r.y), room = LAMP.mul(l.y).mul(0.9).add(DAY.mul(l.x).mul(day).mul(1.1));
    return room.add(LAMP.mul(spot).mul(reach).mul(l.z.oneMinus().max(0)).mul(l.y.mul(3).min(1)).mul(2.4)).add(DAY.mul(smoothstep(0.05, 0.5, l.z)).mul(day).mul(1.4));
  };

  const indoor = (slot: string, map: Texture): Material => {
    const l = lightOf(map).toVar(), light = roomLight(l);
    if (slot === 'clear' || slot === 'milk') return glazing(slot, true);
    const m = new MeshStandardNodeMaterial();
    if (slot === 'lamp') {
      m.colorNode = vec4(0, 0, 0, 1) as never; m.roughness = 1; m.envNode = vec3(0) as never;
      m.emissiveNode = tintOf().rgb.mul((uv() as N).x).mul(3.4) as never;
      return m;
    }
    if (slot === 'frost') {
      // Window with a pale blind: the brightest thing in a room by day, a dark mirror at night.
      m.colorNode = vec4(0.02, 0.02, 0.02, 1) as never; m.roughness = 0.3; m.envNode = vec3(0) as never;
      const q = uv() as N, slat = smoothstep(0.0, 0.25, fract(q.y.mul(16))).mul(0.12).add(0.88);
      m.emissiveNode = mix(vec3(0.030, 0.034, 0.045), vec3(0.95, 1.02, 1.0).mul(day).mul(1.35), day.min(1)).mul(slat) as never;
      return m;
    }
    const { albedo, rough } = surface(m, slot), n = normalWorld as N;
    const wall = vec4(albedo, 1), shine = float(slot in METRES ? POLISHED[slot as Scan] ?? 0 : 0), f = fresnel(n);
    m.colorNode = wall as never; m.roughnessNode = max(rough, 0.05) as never;
    // The room replaces the open sky of the scene in reflections and in the shade.
    m.envNode = vec3(0) as never;
    const metal = slot === 'solid' ? (uv() as N).y : float(slot === 'steel' ? 0.85 : 0), gloss = slot === 'solid' ? smoothstep(0.5, 0.05, rough) : shine;
    // Baked light has no direction left. Slopes of the surface are shaded as if it came from above and a little from the side.
    const relief = float(1).add(dot(n.sub(normalWorldGeometry), vec3(0.45, 0.85, 0.30)).mul(slot === 'rough' ? 1.5 : 0.9)).clamp(0.35, 1.7);
    const lit = albedo.mul(light).mul(relief).mul(tintOf().a).mul(mix(float(1), float(0.8), metal)).mul(smoothstep(0.2, -0.9, n.y).mul(0.35).add(1));
    const spec = mirrored(n, l, rough).mul(slot === 'solid' ? 0.35 : 1).mul(gloss.mul(f.mul(0.60).add(0.028)));
    const steel = mix(vec3(0), albedo.mul(mirrored(n, l, float(0.35))).mul(0.8), metal);
    m.emissiveNode = (slot === 'signLit' ? albedo.mul(1.15) : lit.add(spec).add(steel)) as never;
    // Sun only where the bake saw sky.
    m.receivedShadowNode = Fn(([shadow]: [N]) => shadow.mul(smoothstep(0.03, 0.16, l.z)).mul(0.5)) as never;
    return m;
  };

  /** Rooms behind closed glass: a floor, a ceiling with lamps and a few blinds, drawn on the pane. */
  const behind = (q: N, lit: N): N => {
    const cell = vec2(q.x.div(3.4875), q.y.sub(9.8).div(3.72)), id = floor(cell), f = fract(cell), h = fract(id.x.mul(12.9898).add(id.y.mul(78.233)).sin().mul(43758.5));
    const blind = step(0.45, h).mul(smoothstep(h.mul(0.8).oneMinus(), h.mul(0.8).oneMinus().add(0.02), f.y)), on = step(h, lit);
    const ceiling = smoothstep(0.66, 0.9, f.y), tubes = smoothstep(0.03, 0.01, abs(fract(f.x.mul(2)).sub(0.5)).sub(0.1).max(0)).mul(smoothstep(0.78, 0.80, f.y)).mul(smoothstep(0.88, 0.86, f.y));
    const room = mix(vec3(0.05, 0.048, 0.044), vec3(0.30, 0.29, 0.27), ceiling).add(tubes.mul(2.2));
    return mix(room, vec3(0.42, 0.40, 0.36), blind).mul(on.mul(mix(float(0.35), float(1.5), night)).add(day.mul(0.05))).mul(vec3(1.0, 0.90, 0.72));
  };

  const outdoor = (slot: string, map: Texture | null): Material => {
    if (slot === 'clear' || slot === 'milk') return glazing(slot, false);
    const m = new MeshStandardNodeMaterial(), l = map ? lightOf(map).toVar() : null, c = tintOf();
    if (slot === 'glass') {
      m.colorNode = vec4(c.rgb.mul(0.035), 1) as never; m.roughness = 0.06; m.metalness = 0.0;
      const wave = vec3(mx_noise_float((positionWorld as N).mul(0.55)), mx_noise_float((positionWorld as N).mul(0.55).add(9)), mx_noise_float((positionWorld as N).mul(0.55).add(21))).mul(0.006);
      m.normalNode = toView((normalWorldGeometry as N).add(wave)) as never;
      m.emissiveNode = behind(uv() as N, evening) as never;
      return m;
    }
    if (slot === 'frost') {
      // Milky green glass. By day it takes the light of the sky, after dark the hall behind it glows through.
      const q = uv() as N, up = smoothstep(6, 15, (positionWorld as N).y), cloud = (mx_noise_float(vec3(q.x.mul(0.22), q.y.mul(0.35), 4)) as N).mul(0.18).add(0.92);
      m.colorNode = vec4(c.rgb.mul(0.62).mul(cloud), 1) as never; m.roughness = 0.16;
      m.emissiveNode = vec3(1.0, 0.93, 0.80).mul(night).mul(mix(float(1.15), float(0.55), up)).mul(cloud).add(c.rgb.mul(day).mul(0.03)) as never;
      return m;
    }
    if (slot === 'lamp') { m.colorNode = vec4(0, 0, 0, 1) as never; m.emissiveNode = c.rgb.mul(max(night, 0.25)).mul(4) as never; return m; }
    const { albedo, rough } = surface(m, slot), p = positionWorld as N, up = max((normalWorldGeometry as N).y, 0);
    // Rain darkens stone and leaves a film on level faces that are open to the sky.
    const open = l ? l.z.mul(1.6).min(1) : float(1), soak = wet.mul(open).mul(slot === 'steel' || slot === 'leaf' ? 0.15 : 0.45), film = wet.mul(open).mul(smoothstep(0.7, 0.95, up)).mul(smoothstep(0.35, 0.65, (mx_noise_float(p.mul(0.8)) as N).mul(0.5).add(0.5)));
    const grime = slot === 'tile' || slot === 'granite' || slot === 'steel' ? (mx_noise_float(vec3(p.x.mul(1.7), p.y.mul(0.16), p.z.mul(1.7))) as N).mul(0.05).add(1) : float(1);
    const body = albedo.mul(grime).mul(soak.oneMinus()).mul(c.a);
    m.colorNode = vec4(body, 1) as never; m.roughnessNode = mix(max(rough, 0.05), float(0.07), film) as never;
    if (l) {
      m.aoNode = l.x.mul(1.25).add(0.04).clamp(0, 1).pow(0.8) as never;
      // Ceilings outdoors live on what the ground throws back, and so do metal walls that mirror it. The sky of the scene is black from
      // below, so the baked daylight stands in.
      const bounce = vec3(1.0, 0.95, 0.88).mul(l.x).mul(day).mul(max((normalWorldGeometry as N).y.negate(), 0).add(slot === 'steel' ? up.oneMinus().mul(0.32) : 0).min(1)).mul(1.1);
      m.emissiveNode = body.mul(LAMP.mul(l.y).mul(mix(float(0.10), float(2.4), night)).add(bounce)) as never;
    } else m.aoNode = float(0.85) as never;
    if (slot === 'leaf') { m.normalNode = toView(vec3(0, 1, 0)) as never; }
    return m;
  };

  /** Real glass: a faint veil that thickens at a slant. Milk glass scatters the sky by day and the lamps by night. */
  const glazing = (slot: string, inside: boolean): Material => {
    const m = new MeshStandardNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    const n = normalWorldGeometry as N, f = fresnel(n), c = tintOf().rgb;
    m.roughness = 1; m.envNode = vec3(0) as never; m.colorNode = vec4(0, 0, 0, 1) as never;
    m.receivedShadowNode = Fn(() => float(0)) as never;
    if (slot === 'milk') {
      const q = uv() as N, cloud = (mx_noise_float(vec3(q.x.mul(0.3), q.y.mul(0.4), 2)) as N).mul(0.10).add(0.95);
      // The faces look inwards. After dark the pane glows for those outside and is a dark, faint mirror for those in the hall.
      const outsider = smoothstep(0.05, -0.05, dot(n, eye()));
      m.emissiveNode = mix(mix(vec3(0.055, 0.058, 0.070), vec3(0.62, 0.57, 0.47), outsider), vec3(0.80, 0.93, 0.90).mul(1.25), day.min(1)).mul(cloud) as never;
      m.opacityNode = mix(mix(float(0.45), float(0.66), outsider), float(0.50), day.min(1)).add(f.mul(0.3)) as never;
      return m;
    }
    m.emissiveNode = c.mul(mix(vec3(0.05, 0.045, 0.035), inside ? vec3(0.55, 0.66, 0.66) : vec3(0.6, 0.72, 0.74), day.min(1))) as never;
    m.opacityNode = float(0.10).add(f.mul(0.55)) as never;
    return m;
  };

  const cache = new Map<string, Map<string, Material>>(), lights = new Map<string, Texture>();
  const keyOf = (site: string, part: Part): string => (part === 'lod1' || part === 'lod2' ? 'plain' : site + '.' + part);
  return {
    /** Loads the light map of a model. Call it before resolve. */
    async prepare(site: string, part: Part): Promise<void> {
      const key = keyOf(site, part);
      if (key === 'plain' || lights.has(key)) return;
      const t = await assets.load<Texture>('hana_sci.' + site + '.' + part + '_light');
      t.generateMipmaps = false; t.minFilter = LinearFilter; t.magFilter = LinearFilter; t.needsUpdate = true; lights.set(key, t);
    },
    /** The material of a slot. The mesh that will wear it is told which light map is its own. */
    resolve(slot: string, site: string, part: Part, mesh: Object3D): Material {
      // Ground around the openings: the same material as the terrain it continues.
      if (slot.startsWith('port/')) return port.get(slot.slice(5) as MaterialName);
      const light = lights.get(keyOf(site, part)) ?? null, key = part === 'interior' ? 'interior' : light ? 'lit' : 'plain'; mesh.userData.light = light ?? undefined;
      let set = cache.get(key); if (!set) cache.set(key, set = new Map());
      let m = set.get(slot);
      if (!m) { m = part === 'interior' ? indoor(slot, light!) : outdoor(slot, light); m.name = 'hana_sci/' + key + '/' + slot; set.set(slot, m); }
      return m;
    },
    /** Frees the light map of one model. */
    drop(site: string, part: Part): void {
      const key = keyOf(site, part); if (key === 'plain') return;
      // The materials stay, and the pictures come back into the same objects: making them anew cost ten milliseconds each whenever a player came back.
      const gone = lights.get(key); lights.delete(key); const other = lights.values().next().value; if (gone && other) for (const t of lit) if (t.value === gone) t.value = other;
      gone?.dispose(); assets.release('hana_sci.' + site + '.' + part + '_light');
    },
    update(e: EnvironmentPort): void {
      night.value = e.night; rain.value = e.rain; wet.value = e.wetness;
      const h = e.sunDirection.y;
      day.value = Math.min(1, Math.max(0, (h + 0.10) / 0.45)) * (1 - 0.45 * e.rain);
      // Share of rooms in use behind the closed windows.
      const t = e.clockMinutes / 60; evening.value = t < 6 ? 0.10 : t < 8 ? 0.25 : t < 22 ? 0.55 : 0.32;
    },
    dispose(): void { for (const set of cache.values()) for (const m of set.values()) m.dispose(); for (const t of [...lights.values(), ...maps.values()]) t.dispose(); cache.clear(); lights.clear(); },
  };
}
export type HanaSciMaterials = Awaited<ReturnType<typeof createHanaSciMaterials>>;

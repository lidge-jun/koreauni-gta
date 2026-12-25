/**
 * Surfaces of the student union, the memorial hall, Anam station and the shops.
 * Outside: sun, sky and lamps of the renderer; the light map adds how much sky a face sees and the lamps of the building at night.
 * Inside: daylight and lamps come from the light map, so the rooms need no light of their own. The real sun is added only where the map saw sky.
 */
import { DoubleSide, LinearFilter, MeshStandardNodeMaterial, RepeatWrapping } from 'three/webgpu';
import type { Material, Object3D, Texture } from 'three/webgpu';
import { attribute, cameraPosition, cameraViewMatrix, dot, float, floor, Fn, fract, max, mix, mx_noise_float, normalMap, normalWorld, normalWorldGeometry, positionWorld, smoothstep, sqrt, step, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { AssetPort } from '../../contracts/assets.ts';
import type { EnvironmentPort } from '../../contracts/environment.ts';
import { LAMP_RANGE, METRES } from './generated/surfaces.ts';

/** three's node types reject most mixed operators, so node expressions in this file are untyped, as in the hana_sci lane. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type Scan = keyof typeof METRES;
export type Part = 'lod0' | 'lod1' | 'lod2' | 'interior';
const SCANS = Object.keys(METRES) as Scan[];
/** How clearly polished surfaces mirror the lamps of a room. */
const POLISHED: Partial<Record<Scan, number>> = { terrazzo: 0.75, wtile: 0.55, ptile: 0.5, ftile: 0.25, herring: 0.22, wood: 0.14, steel: 0.3 };
/** Prints with cut out corners. */
const PRINTS: Readonly<Record<string, string>> = { sign: 'signs_c', signLit: 'signs_c', goods: 'goods_c', goodsLit: 'goods_c' };

export async function createAnamMaterials(assets: AssetPort) {
  const night = uniform(0), wet = uniform(0), day = uniform(1), evening = uniform(0);
  const maps = new Map<string, Texture>(), names = [...SCANS.flatMap((n) => [n + '_c', n + '_n']), 'signs_c', 'goods_c', 'leaf_c'];
  await Promise.all(names.map(async (n) => { const t = await assets.load<Texture>('anam_interiors.' + n); t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; maps.set(n, t); }));
  const tex = (n: string): Texture => maps.get(n)!;
  const eye = (): N => (cameraPosition as N).sub(positionWorld).normalize();
  const tintOf = (): N => { const c = attribute('color', 'vec4') as N; return c.mul(c); };
  const fresnel = (n: N): N => float(1).sub(dot(n, eye()).abs().clamp(0, 1)).pow(5);
  const toView = (n: N): N => (cameraViewMatrix as N).mul(vec4(n, 0)).xyz.normalize();
  const noise = (p: N): N => mx_noise_float(p) as N, part = (p: N): N => fract(p) as N;
  const DAY = vec3(0.93, 0.98, 1.0), LAMP = vec3(1.0, 0.91, 0.79);

  /** x daylight, y lamps, z open sky. */
  // Buildings differ in nothing but this picture, so they wear the same materials and each mesh brings its own.
  const lit: { value: Texture }[] = [];
  const lightOf = (map: Texture): N => { const t = texture(map, uv(1)); t.onObjectUpdate((({ object }: { object: Object3D }) => object.userData.light as Texture | undefined) as never); lit.push(t); const q = (t as N).rgb; return q.mul(q).mul(vec3(1, LAMP_RANGE, 1)); };
  const roomLight = (l: N): N => DAY.mul(l.x).mul(day).mul(0.62).add(LAMP.mul(l.y).mul(2.05)).add(vec3(0.010, 0.010, 0.012));

  /** Colour, bumps and roughness shared by the inside and the outside version. */
  const surface = (m: MeshStandardNodeMaterial, slot: string): { albedo: N; rough: N } => {
    const c = tintOf();
    if (slot in METRES) {
      const s = slot as Scan, at = (uv() as N).div(METRES[s]), d = texture(tex(s + '_n'), at) as N;
      const xy = d.xy.mul(2).sub(1), z = sqrt(max(float(1).sub(dot(xy, xy)), 0.05));
      m.normalNode = normalMap(vec3(xy, z).mul(0.5).add(0.5) as never);
      m.metalnessNode = float(s === 'steel' ? 0.55 : 0) as never;
      // Broad patches keep the repeat of the small sheets from showing on long walls and floors.
      const broad = s === 'wtile' || s === 'cgrid' || s === 'cpanel' ? float(1) : noise((uv() as N).mul(0.31)).mul(0.05).add(1);
      return { albedo: c.rgb.mul((texture(tex(s + '_c'), at) as N).rgb.mul(2)).mul(broad), rough: d.z };
    }
    if (slot in PRINTS) { const t = texture(tex(PRINTS[slot]!), uv()) as N; m.alphaTest = 0.5; m.opacityNode = t.a; return { albedo: t.rgb, rough: float(slot.startsWith('goods') ? 0.35 : 0.45) }; }
    if (slot === 'leaf') { const t = texture(tex('leaf_c'), uv()) as N; m.alphaTest = 0.45; m.side = DoubleSide; m.opacityNode = t.a; return { albedo: c.rgb.mul(t.rgb.mul(2.4)), rough: float(0.85) }; }
    // Plain paint, metal and cloth: roughness and metalness travel in the first texture coordinates.
    const q = uv() as N;
    m.metalnessNode = q.y.mul(0.7) as never;
    return { albedo: c.rgb, rough: q.x };
  };

  /** What a mirror sees in a room: a row of ceiling lamps every 2.4 m. */
  const mirrored = (n0: N, l: N, rough: N): N => {
    const v = eye().negate(), n = mix(normalWorldGeometry, n0, 0.12).normalize(), r = v.sub(n.mul(dot(v, n).mul(2))).normalize(), up = max(r.y, 0.02), hit = (positionWorld as N).add(r.mul(float(2.9).div(up)));
    const cell = part(hit.xz.div(2.4)).sub(0.5).mul(2.4), soft = rough.mul(2.2).add(0.12), spot = smoothstep(soft.add(0.14), 0.02, cell.length()).mul(float(0.02).div(soft.mul(soft)).min(1.4));
    const room = LAMP.mul(l.y).mul(0.9).add(DAY.mul(l.x).mul(day).mul(1.1));
    return room.add(LAMP.mul(spot).mul(smoothstep(0.03, 0.12, r.y)).mul(l.z.oneMinus().max(0)).mul(l.y.mul(3).min(1)).mul(2.2)).add(DAY.mul(smoothstep(0.05, 0.5, l.z)).mul(day).mul(1.4));
  };

  const indoor = (slot: string, map: Texture): Material => {
    if (slot === 'clear' || slot === 'frosted') return glazing(slot, true);
    const m = new MeshStandardNodeMaterial();
    // The room replaces the open sky of the scene in reflections and in the shade.
    m.envNode = vec3(0) as never;
    if (slot === 'lamp') { m.colorNode = vec4(0, 0, 0, 1) as never; m.roughness = 1; m.emissiveNode = tintOf().rgb.mul((uv() as N).x).mul(3.2) as never; return m; }
    if (slot === 'day') {
      // Window without a view: a bright pane by day, a dark mirror at night.
      m.colorNode = vec4(0.02, 0.02, 0.02, 1) as never; m.roughness = 0.3;
      m.emissiveNode = mix(vec3(0.030, 0.034, 0.045), vec3(0.95, 1.02, 1.05).mul(day).mul(1.25), day.min(1)).mul(smoothstep(0.0, 1.0, part((uv() as N).y)).mul(0.25).add(0.8)) as never;
      return m;
    }
    const l = lightOf(map).toVar(), light = roomLight(l), { albedo, rough } = surface(m, slot), n = normalWorld as N;
    const shine = float(slot in METRES ? POLISHED[slot as Scan] ?? 0 : 0), f = fresnel(n), plain = slot === 'solid';
    m.colorNode = vec4(albedo, 1) as never; m.roughnessNode = max(rough, 0.05) as never;
    const metal = plain ? (uv() as N).y : float(slot === 'steel' ? 0.85 : 0), gloss = plain ? smoothstep(0.5, 0.05, rough) : slot === 'goods' ? float(0.4) : shine;
    // Baked light has no direction left. Slopes of the surface are shaded as if it came from above and a little from the side.
    const relief = float(1).add(dot(n.sub(normalWorldGeometry), vec3(0.45, 0.85, 0.30)).mul(0.9)).clamp(0.35, 1.7);
    const lit = albedo.mul(light).mul(relief).mul(tintOf().a).mul(mix(float(1), float(0.8), metal)).mul(smoothstep(0.2, -0.9, n.y).mul(0.35).add(1));
    const spec = mirrored(n, l, rough).mul(plain ? 0.35 : 1).mul(gloss.mul(f.mul(0.60).add(0.028))), steel = albedo.mul(mirrored(n, l, float(0.35))).mul(0.8).mul(metal);
    m.emissiveNode = (slot === 'signLit' ? albedo.mul(1.05) : slot === 'goodsLit' ? albedo.mul(0.95).add(spec.mul(0.5)) : lit.add(spec).add(steel)) as never;
    // Sun only where the bake saw sky.
    m.receivedShadowNode = Fn(([shadow]: [N]) => shadow.mul(smoothstep(0.03, 0.16, l.z)).mul(0.5)) as never;
    return m;
  };

  /** Rooms behind closed windows, drawn on the pane. One unit of the coordinates is one window. */
  const behind = (q: N, lit: N): N => {
    const id = floor(q) as N, f = part(q), h = part(id.x.mul(12.9898).add(id.y.mul(78.233)).sin().mul(43758.5));
    const blind = step(0.5, h).mul(smoothstep(h.mul(0.8).oneMinus(), h.mul(0.8).oneMinus().add(0.02), f.y)), on = step(h, lit);
    const ceiling = smoothstep(0.66, 0.9, f.y), tubes = smoothstep(0.03, 0.01, part(f.x.mul(2)).sub(0.5).abs().sub(0.1).max(0)).mul(smoothstep(0.78, 0.80, f.y)).mul(smoothstep(0.88, 0.86, f.y));
    const room = mix(vec3(0.05, 0.048, 0.044), vec3(0.30, 0.29, 0.27), ceiling).add(tubes.mul(2.0));
    return mix(room, vec3(0.42, 0.40, 0.36), blind).mul(on.mul(mix(float(0.30), float(1.4), night)).add(day.mul(0.05))).mul(vec3(1.0, 0.92, 0.78));
  };

  const outdoor = (slot: string, map: Texture | null): Material => {
    if (slot === 'clear' || slot === 'frosted') return glazing(slot, false);
    const m = new MeshStandardNodeMaterial(), c = tintOf();
    if (slot === 'glass' || slot === 'blue') {
      const p = positionWorld as N, wave = vec3(noise(p.mul(0.55)), noise(p.mul(0.55).add(9)), noise(p.mul(0.55).add(21))).mul(0.006);
      m.normalNode = toView((normalWorldGeometry as N).add(wave)) as never;
      if (slot === 'glass') { m.colorNode = vec4(c.rgb.mul(0.035), 1) as never; m.roughness = 0.06; m.emissiveNode = behind(uv() as N, evening) as never; return m; }
      // Coated panels with dark joints, one unit each.
      const q = part(uv() as N), id = floor(uv() as N) as N, h = part(id.x.mul(17.13).add(id.y.mul(41.7)).sin().mul(3758.5)), e = q.min(q.oneMinus()), joint = smoothstep(0.015, 0.035, e.x).mul(smoothstep(0.03, 0.06, e.y));
      m.colorNode = vec4(c.rgb.mul(h.mul(0.16).add(0.86)).mul(joint.mul(0.75).add(0.25)), 1) as never; m.roughness = 0.12; m.metalness = 0.25;
      m.emissiveNode = c.rgb.mul(night).mul(0.02) as never;
      return m;
    }
    if (slot === 'lamp') { m.colorNode = vec4(0, 0, 0, 1) as never; m.emissiveNode = c.rgb.mul((uv() as N).x).mul(max(night, 0.2)).mul(4) as never; return m; }
    const l = map ? lightOf(map).toVar() : null, { albedo, rough } = surface(m, slot), p = positionWorld as N, up = max((normalWorldGeometry as N).y, 0);
    // Rain darkens stone and leaves a film on level faces that are open to the sky.
    const open = l ? l.z.mul(1.6).min(1) : float(1), soak = wet.mul(open).mul(slot === 'solid' || slot === 'steel' || slot === 'leaf' || slot in PRINTS ? 0.12 : 0.42);
    const film = wet.mul(open).mul(smoothstep(0.7, 0.95, up)).mul(smoothstep(0.35, 0.65, noise(p.mul(0.8)).mul(0.5).add(0.5)));
    const grime = slot === 'render' || slot === 'ashlar' ? noise(vec3(p.x.mul(1.7), p.y.mul(0.16), p.z.mul(1.7))).mul(0.035).add(1) : float(1), printed = slot in PRINTS;
    const body = albedo.mul(grime).mul(soak.oneMinus()).mul(printed ? 0.82 : c.a);
    m.colorNode = vec4(body, 1) as never; m.roughnessNode = mix(max(rough, 0.05), float(0.07), film) as never;
    if (l) {
      m.aoNode = l.x.mul(1.25).add(0.04).clamp(0, 1).pow(0.8) as never;
      // Ceilings outdoors live on what the ground throws back. The sky of the scene is black from below, so the baked daylight stands in.
      const bounce = vec3(1.0, 0.95, 0.88).mul(l.x).mul(day).mul(max((normalWorldGeometry as N).y.negate(), 0)).mul(1.1);
      m.emissiveNode = body.mul(LAMP.mul(l.y).mul(mix(float(0.10), float(2.4), night)).add(bounce).add(slot === 'signLit' ? mix(float(0.12), float(1.5), night) : 0)) as never;
    } else {
      m.aoNode = float(0.85) as never;
      if (slot === 'signLit') m.emissiveNode = body.mul(mix(float(0.12), float(1.5), night)) as never;
    }
    if (slot === 'leaf') m.normalNode = toView(vec3(0, 1, 0)) as never;
    return m;
  };

  /** Real glass: a faint veil that thickens at a slant. The frosted kind hides what is behind it. */
  const glazing = (slot: string, inside: boolean): Material => {
    const m = new MeshStandardNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }), f = fresnel(normalWorldGeometry as N), c = tintOf().rgb, light = mix(vec3(0.05, 0.045, 0.035), inside ? vec3(0.50, 0.60, 0.61) : vec3(0.6, 0.72, 0.74), day.min(1));
    m.roughness = 1; m.envNode = vec3(0) as never; m.colorNode = vec4(0, 0, 0, 1) as never;
    m.receivedShadowNode = Fn(() => float(0)) as never;
    m.emissiveNode = (slot === 'frosted' ? c.mul(mix(vec3(0.42, 0.40, 0.36), vec3(0.78, 0.82, 0.80), day.min(1))) : c.mul(light)) as never;
    m.opacityNode = (slot === 'frosted' ? float(0.72) : float(0.10).add(f.mul(0.5))) as never;
    return m;
  };

  const cache = new Map<string, Map<string, Material>>(), lights = new Map<string, Texture>();
  const keyOf = (site: string, part: Part): string => (part === 'lod1' || part === 'lod2' ? 'plain' : site + '.' + part);
  return {
    /** Loads the light map of a model. Call it before resolve. */
    async prepare(site: string, part: Part): Promise<void> {
      const key = keyOf(site, part);
      if (key === 'plain' || lights.has(key)) return;
      const t = await assets.load<Texture>('anam_interiors.' + site + '.' + part + '_light');
      t.generateMipmaps = false; t.minFilter = LinearFilter; t.magFilter = LinearFilter; t.needsUpdate = true; lights.set(key, t);
    },
    /** The material of a slot. The mesh that will wear it is told which light map is its own. */
    resolve(slot: string, site: string, part: Part, mesh: Object3D): Material {
      const light = lights.get(keyOf(site, part)) ?? null, key = part === 'interior' ? 'interior' : light ? 'lit' : 'plain'; mesh.userData.light = light ?? undefined;
      let set = cache.get(key); if (!set) cache.set(key, set = new Map());
      let m = set.get(slot);
      if (!m) { m = part === 'interior' ? indoor(slot, light!) : outdoor(slot, light); m.name = 'anam_interiors/' + key + '/' + slot; set.set(slot, m); }
      return m;
    },
    /** Frees the light map of one model. */
    drop(site: string, part: Part): void {
      const key = keyOf(site, part); if (key === 'plain') return;
      // The materials stay, and the pictures come back into the same objects: making them anew cost ten milliseconds each whenever a player came back.
      const gone = lights.get(key); lights.delete(key); const other = lights.values().next().value; if (gone && other) for (const t of lit) if (t.value === gone) t.value = other;
      gone?.dispose(); assets.release('anam_interiors.' + site + '.' + part + '_light');
    },
    update(e: EnvironmentPort): void {
      night.value = e.night; wet.value = e.wetness;
      day.value = Math.min(1, Math.max(0, (e.sunDirection.y + 0.10) / 0.45)) * (1 - 0.45 * e.rain);
      // Share of rooms in use behind the closed windows.
      const t = e.clockMinutes / 60; evening.value = t < 6 ? 0.10 : t < 8 ? 0.25 : t < 22 ? 0.55 : 0.32;
    },
    dispose(): void { for (const set of cache.values()) for (const m of set.values()) m.dispose(); for (const t of [...lights.values(), ...maps.values()]) t.dispose(); cache.clear(); lights.clear(); },
  };
}
export type AnamMaterials = Awaited<ReturnType<typeof createAnamMaterials>>;

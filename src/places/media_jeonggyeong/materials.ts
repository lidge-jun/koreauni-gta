import { DoubleSide, MeshBasicNodeMaterial, MeshStandardNodeMaterial, NoColorSpace, RepeatWrapping, LinearFilter } from 'three/webgpu';
import type { Material, Texture } from 'three/webgpu';
import {
  abs, attribute, atan, asin, cameraPosition, cameraViewMatrix, clamp, dFdx, dFdy, exp, float, floor, fract, fwidth, hash, max, min, mix, modelWorldMatrixInverse, mx_noise_float, normalMap, normalView,
  normalWorldGeometry, positionLocal, positionWorld, smoothstep, step, texture, transformDirection, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import type { AssetPort } from '../../contracts/assets.ts';
import type { EnvironmentPort } from '../../contracts/environment.ts';
import { assetId } from './landmark.ts';
import type { Hall } from './landmark.ts';

/** three's node types reject most mixed operators, so node expressions in this file are untyped, as in the medice lane. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
/** Same numbers as textures.py: tiles in a row, share of a tile that repeats, margin, texels of the sheet. */
const TILES = 4, INNER = 448 / 512, PAD = 32 / 512, SHEET = 2048;
/** Light is stored as a square root of these ranges, see build.py. */
const RANGE = { light: 1.2, mirror: 4 } as const;
export const SHARED = ['surfaces_c', 'surfaces_n', 'signs_c'] as const, LIGHT = ['light_day_mask', 'light_lamp_mask', 'mirror_day_mask', 'mirror_lamp_mask'] as const;
const sharedId = (n: string): string => 'media_jeonggyeong.shared.' + n;

export interface Rooms { resolve(slot: string): Material | null; dispose(): void }

/** Every surface of the two halls. The sheets are shared; the light of the rooms belongs to one building and is freed with it. */
export async function createHallMaterials(assets: AssetPort) {
  const night = uniform(0), wet = uniform(0), dull = uniform(0), [colours, details, signs] = await Promise.all(SHARED.map((n) => assets.load<Texture>(sharedId(n)))) as [Texture, Texture, Texture];
  details.colorSpace = NoColorSpace; for (const t of [colours, details, signs]) { t.anisotropy = 8; t.needsUpdate = true; }
  const tint = (): N => { const c = attribute('color', 'vec4') as N; return c.rgb.mul(c.rgb); }, code = (): N => floor((attribute('color', 'vec4') as N).a.mul(255).add(0.5));

  /** Looks a surface up in its tile. The slopes are taken before the repeat, and capped so that no neighbour bleeds in from afar. */
  const surface = (): { albedo: N; rough: N; slope: N; finish: N } => {
    const t = uv() as N, c = code(), layer = c.mod(16), finish = floor(c.div(16)), col = (layer as N).mod(TILES), row = floor(layer.div(TILES)), f = fract(t).mul(INNER).add(PAD) as N;
    const at = vec2(col.add(f.x).div(TILES), float(1).sub(row.add(1).sub(f.y).div(TILES))), k = INNER / TILES, gx = (dFdx(t) as N).mul(k), gy = (dFdy(t) as N).mul(k), most = max(gx.length(), gy.length()), cap = min(float(1), float(14 / SHEET).div(max(most, 1e-7)));
    const read = (m: Texture): N => (texture(m, at) as N).grad(gx.mul(cap), gy.mul(cap)), d = read(details), far = smoothstep(14 / SHEET, 60 / SHEET, most);
    return { albedo: read(colours).rgb.mul(tint()), rough: d.z, slope: d.xy.mul(2).sub(1).mul(far.oneMinus()), finish };
  };
  const is = (finish: N, n: number): N => step(abs(finish.sub(n)), 0.5) as N;
  const toView = (n: N): N => (cameraViewMatrix as N).mul(vec4(n, 0)).xyz.normalize();

  // ---- outside
  const solid = new MeshStandardNodeMaterial(); solid.name = 'halls/solid';
  {
    const s = surface(), up = smoothstep(0.6, 0.95, normalWorldGeometry.y) as N, p = positionWorld as N, metal = is(s.finish, 1), gloss = is(s.finish, 2), soft = is(s.finish, 3), stone = float(1).sub(metal).sub(gloss).sub(soft);
    // Rain leaves dark runs below ledges, and dust settles in broad clouds.
    const run = (mx_noise_float(p.mul(vec3(1.7, 0.10, 1.7))) as N).mul(0.5).add(0.5), cloud = (mx_noise_float(p.mul(0.23)) as N).mul(0.5).add(0.5), age = mix(float(1), run.mul(0.16).add(cloud.mul(0.14)).add(0.80), stone);
    const soaked = wet.mul(mix(float(0.5), float(1), up)), base = s.albedo.mul(age).mul(mix(float(1), float(0.62), soaked.mul(stone)));
    solid.colorNode = base; solid.metalnessNode = metal.mul(0.85); solid.roughnessNode = mix(s.rough.mul(stone).add(metal.mul(0.34)).add(gloss.mul(0.16)).add(soft.mul(0.52)), float(0.16), soaked.mul(0.8));
    solid.normalNode = normalMap(vec3(s.slope, 1).normalize().mul(0.5).add(0.5) as N);
  }
  /** Windows with rooms behind them. uv counts bays and floors, uv1 holds the size of one in metres; the code picks the pattern of the bars. */
  const glass = new MeshStandardNodeMaterial(); glass.name = 'halls/glass';
  {
    const size = uv(1) as N, t = uv() as N, style = code().mod(16), n = normalWorldGeometry as N, right = vec3(n.z, 0, n.x.negate()).normalize() as N, eye = (positionWorld as N).sub(cameraPosition).normalize();
    const cell = floor(t) as N, f = fract(t) as N, q = f.mul(size), d = vec3(eye.dot(right), eye.y, max(float(0.04), eye.dot(n).negate())) as N, seed = cell.x.mul(37.7).add(cell.y.mul(113.3)).add(5000), r1 = hash(seed) as N, r2 = hash(seed.add(1.7)) as N, r3 = hash(seed.add(9.1)) as N;
    // The line of sight is followed to the wall, floor or ceiling of a plain room.
    const deep = 5.5, tx = mix(q.x, size.x.sub(q.x), step(0, d.x)).div(max(abs(d.x), 1e-4)), ty = mix(q.y, size.y.sub(q.y), step(0, d.y)).div(max(abs(d.y), 1e-4)), tz = float(deep).div(d.z), hit = min(min(tx, ty), tz), h = vec3(q, 0).add(d.mul(hit)) as N;
    const back = step(tz, min(tx, ty)), side = step(tx, min(ty, tz)).mul(back.oneMinus()), top = back.oneMinus().mul(side.oneMinus()).mul(step(0, d.y)), wall = mix(vec3(0.60, 0.58, 0.53), vec3(0.50, 0.55, 0.58), r2);
    const things = back.mul(step(h.y, r3.mul(0.8).add(0.7))).mul(step(0.35, fract(h.x.div(1.1).add(r1)))), tube = top.mul(step(abs(fract(h.x.div(1.5)).sub(0.5)), 0.13)).mul(step(abs(h.z.sub(2.4)), 1.3));
    const on = step(r1, 0.46), warm = mix(vec3(1, 0.88, 0.70), vec3(0.90, 0.96, 1), step(0.4, r2)), shade = exp(h.z.mul(-0.2)), room = mix(wall, vec3(0.74), top).mul(mix(float(1), float(0.4), things)).mul(mix(float(1), float(0.75), side));
    let seen: N = room.mul(shade.mul(0.10).mul(night.oneMinus()).add(warm.mul(on).mul(mix(float(0.05), float(0.62), night)))).add(warm.mul(tube).mul(on).mul(mix(float(0.5), float(2.2), night)));
    const drop = step(0.5, r3).mul(r2).mul(0.75), blind = step(drop.oneMinus(), f.y); seen = mix(seen, vec3(0.70, 0.68, 0.62).mul(night.oneMinus().mul(0.16).add(on.mul(night).mul(0.30)).add(0.01)), blind.mul(step(style, 2.5)));
    // Bars, drawn with the share of the pixel they cover.
    const line = (x: N, count: number, half: N, metres: N): N => { const g = x.mul(count), w = half.div(metres).mul(count), px = max(fwidth(g), 1e-4), near = abs(fract(g.add(0.5)).sub(0.5)), wide = max(w, px.mul(0.5)); return clamp(wide.sub(near).div(px).add(0.5), 0, 1).mul(w.div(wide)); };
    const grid = is(style, 0), fins = is(style, 1), louvre = is(style, 2), pane = is(style, 3);
    const upright = line(t.x, 3, float(0.03), size.x).mul(grid).add(line(t.x, 1, float(0.035), size.x).mul(fins)).add(line(t.x, 1, float(0.03), size.x).mul(louvre)).add(line(t.x, 1, float(0.035), size.x).mul(pane));
    const across = line(t.y, 4, float(0.028), size.y).mul(grid.add(fins)).add(line(t.y, 3, float(0.05), size.y).mul(louvre)).add(line(t.y, 1, float(0.035), size.y).mul(pane)), bar = clamp(max(upright, across), 0, 1);
    // A quarter of every floor hides the slab behind coloured glass.
    const slab = step(f.y, 0.25).mul(pane.oneMinus()), t3 = tint(), body = mix(t3.mul(0.26), t3.mul(0.15), slab), alu = mix(vec3(0.34, 0.37, 0.41), vec3(0.10, 0.11, 0.12), pane);
    glass.colorNode = mix(body, alu, bar); glass.metalnessNode = mix(mix(float(0.62), float(0.10), pane), float(0.4), bar); glass.roughnessNode = mix(float(0.06), float(0.42), bar);
    const facing = clamp(d.z, 0, 1), f0 = mix(float(0.42), float(0.12), pane), veil = f0.add(f0.oneMinus().mul(facing.oneMinus().pow(5)));
    glass.emissiveNode = seen.mul(veil.oneMinus()).mul(slab.oneMinus()).mul(bar.oneMinus()).mul(mix(vec3(0.72, 0.86, 1), vec3(1), pane));
    // Panes never sit perfectly flat.
    const own = floor(t.mul(vec2(2, 4))) as N, lean = vec2(hash(own.x.mul(13.1).add(own.y.mul(71.3)).add(300)), hash(own.x.mul(5.3).add(own.y.mul(37.9)).add(900))).sub(0.5).mul(0.012) as N;
    glass.normalNode = toView(n.add(right.mul(lean.x)).add(vec3(0, 1, 0).mul(lean.y)).normalize());
  }
  const clear = new MeshStandardNodeMaterial({ transparent: true, side: DoubleSide, depthWrite: false, metalness: 0, roughness: 0.05 }); clear.name = 'halls/clear';
  { const f = float(1).sub(abs((normalView as N).z)).pow(4); clear.colorNode = vec3(0.16, 0.20, 0.21); clear.opacityNode = mix(float(0.10), float(0.72), f); }
  const picture = texture(signs, uv()) as N, glow = (): N => (attribute('color', 'vec4') as N).a.mul(255 / 64);
  const board = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.45, transparent: true, alphaTest: 0.02 }); board.name = 'halls/sign';
  board.colorNode = vec4(picture.rgb.mul(tint()), picture.a); board.emissiveNode = picture.rgb.mul(tint()).mul(glow()).mul(mix(float(0.12), float(0.9), night));
  const fixed: Record<string, Material> = { solid, glass, clear, sign: board };

  /** Rooms carry baked daylight and lamp light. Polished surfaces mirror a picture that was rendered from the middle of the room. */
  const kept = new Map<Hall, Record<string, Material>>();
  const rooms = async (hall: Hall): Promise<Rooms> => {
    const maps = await Promise.all(LIGHT.map((n) => assets.load<Texture>(assetId(hall, n)))) as [Texture, Texture, Texture, Texture], [day, lamp, mirrorDay, mirrorLamp] = maps;
    maps.forEach((t, i) => { t.colorSpace = NoColorSpace; if (i < 2) { t.generateMipmaps = false; t.minFilter = t.magFilter = LinearFilter; } else t.wrapS = RepeatWrapping; t.needsUpdate = true; });
    // Lamps burn all day at part strength, as they do in the photographs.
    const sun = night.oneMinus().mul(dull.mul(-0.5).add(1)).mul(2.3), burn = max(night, dull.mul(0.75)).mul(0.7).add(0.95), blend = (a: N, b: N, range: number): N => a.mul(a).mul(range).mul(sun).add(b.mul(b).mul(range).mul(burn));
    const arrived = blend((texture(day, uv(1)) as N).rgb, (texture(lamp, uv(1)) as N).rgb, RANGE.light).toVar(), grey = arrived.dot(vec3(0.25, 0.6, 0.15)) as N, light = mix(arrived, vec3(grey), 0.3).mul(max(grey, 0.004).pow(-0.22)).toVar(), n = normalWorldGeometry as N, eye = (positionWorld as N).sub(cameraPosition).normalize();
    const mirror = (normal: N, rough: N): N => {
      const { eye: c, min: lo, max: hi } = hall.probe, r = (modelWorldMatrixInverse as N).mul(vec4(eye.reflect(normal), 0)).xyz.normalize().add(1e-5).toVar(), o = positionLocal as N, a = vec3(...(lo as [number, number, number])).sub(o).div(r), b = vec3(...(hi as [number, number, number])).sub(o).div(r), far = max(a, b) as N;
      const beyond = max(vec3(...(lo as [number, number, number])).sub(o), o.sub(vec3(...(hi as [number, number, number])))) as N, off = clamp(max(beyond.x, max(beyond.y, beyond.z)), 0, 1);
      const to = o.add(r.mul(max(min(far.x, min(far.y, far.z)), 0.01))).sub(vec3(...(c as [number, number, number]))).normalize() as N, at = vec2(atan(to.x, to.z).div(Math.PI * 2).add(0.5), asin(clamp(to.y, -1, 1)).div(Math.PI).add(0.5)), l = mix(rough.mul(6), float(6), off); // outside the box only a soft glow is left
      return blend((texture(mirrorDay, at) as N).level(l).rgb, (texture(mirrorLamp, at) as N).level(l).rgb, RANGE.mirror);
    };
    const before = kept.get(hall), made: Record<string, Material> = before ?? {}, free = (): void => { LIGHT.forEach((name, i) => { maps[i]!.dispose(); assets.release(assetId(hall, name)); }); };
    // The materials stay when the rooms go, and the pictures come back into the same objects.
    if (before) return { resolve: (slot) => made[slot] ?? null, dispose: free }; kept.set(hall, made);
    {
      const s = surface(), metal = is(s.finish, 1), gloss = is(s.finish, 2), soft = is(s.finish, 3), plain = float(1).sub(metal).sub(gloss).sub(soft), rough = s.rough.mul(plain).add(metal.mul(0.30)).add(gloss.mul(0.10)).add(soft.mul(s.rough.mul(0.5).add(0.18)));
      const bent = transformDirection(normalMap(vec3(s.slope, 1).normalize().mul(0.5).add(0.5) as N) as N, (cameraViewMatrix as N).transpose()) as N, relief = bent.sub(n).dot(vec3(0.3, 0.85, 0.25)).mul(0.9).add(1).clamp(0.4, 1.6);
      const facing = clamp(eye.dot(bent).negate(), 0, 1), f0 = mix(vec3(0.045), s.albedo, metal), fresnel = f0.add(max(vec3(rough.oneMinus()), f0).sub(f0).mul(facing.oneMinus().pow(5)));
      const m = new MeshBasicNodeMaterial(); m.name = 'halls/in_solid'; m.colorNode = s.albedo.mul(light).mul(relief).mul(metal.mul(0.8).oneMinus()).add(mirror(bent, rough).mul(fresnel).mul(smoothstep(0.75, 0.25, rough))); made.in_solid = m;
    }
    {
      const m = new MeshBasicNodeMaterial({ alphaTest: 0.5 }); m.name = 'halls/in_sign'; m.colorNode = vec4(picture.rgb.mul(tint()).mul(light.mul(0.85).add(glow().mul(burn).mul(0.62))), picture.a); made.in_sign = m;
    }
    {
      const m = new MeshBasicNodeMaterial({ transparent: true, side: DoubleSide, depthWrite: false }), slant = float(1).sub(abs(eye.dot(n))).pow(4); m.name = 'halls/in_clear';
      m.colorNode = mirror(n.mul(eye.dot(n).sign().negate()), float(0.04)).add(vec3(0.03, 0.04, 0.04)); m.opacityNode = slant.mul(0.6).add(0.09); made.in_clear = m;
    }
    return { resolve: (slot) => made[slot] ?? null, dispose: free };
  };
  return {
    rooms,
    update(e: EnvironmentPort): void { night.value = e.night; wet.value = e.wetness; dull.value = e.rain; },
    resolve(slot: string): Material { const m = fixed[slot]; if (!m) throw new Error('hall model uses an unknown material slot: ' + slot); return m; },
    dispose(): void { for (const set of [fixed, ...kept.values()]) for (const m of Object.values(set)) m.dispose(); kept.clear(); SHARED.forEach((n, i) => { [colours, details, signs][i]!.dispose(); assets.release(sharedId(n)); }); },
  };
}
export type HallMaterials = Awaited<ReturnType<typeof createHallMaterials>>;


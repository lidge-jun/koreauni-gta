import { DoubleSide, LinearFilter, MeshBasicNodeMaterial, MeshStandardNodeMaterial, NoColorSpace, RepeatWrapping, SRGBColorSpace, Vector3 } from 'three/webgpu';
import type { Material, Texture } from 'three/webgpu';
import { abs, asin, atan, attribute, cameraPosition, dot, exp, float, floor, fract, fwidth, max, min, mix, mx_noise_float, normalMap, normalWorld, normalWorldGeometry, positionLocal, positionWorld, reflect, select, smoothstep, sqrt, step, texture, toneMappingExposure, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { AssetPort } from '../../contracts/assets.ts';
import type { EnvironmentPort } from '../../contracts/environment.ts';
import type { Vec3 } from '../../contracts/math.ts';
import type { LandmarkSite } from './landmark.ts';

/** three's node types reject most mixed operators, so node expressions in this file are untyped, as in places/medice. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
/** Size of one repeat of each picture, metres. Same numbers as TILES in textures.mjs. */
const TILE = { ashlar: 3.6, dressed: 2.4, marble: 3.6, speckle: 1.2, skfloor: 6, tile: 2.4, wood: 2.4 } as const;
type Picture = keyof typeof TILE;
const STONE: readonly string[] = ['ashlar_c', 'ashlar_n', 'dressed_c', 'dressed_n', 'signs_c'], ROOMS: readonly string[] = ['marble_c', 'speckle_c', 'skfloor_c', 'tile_c', 'wood_c', 'signs_c'];
/** Brightness of a shining face with full colour. Same numbers as LAMP and DAY in parts.mjs. */
const SHINE = 3;

/**
 * Surfaces of both buildings.
 * Outside: lit by the renderer, with flood lights on the stone after dark. Inside: every face carries its light in a baked map, lamps and
 * daylight apart, and polished faces mirror a baked panorama of their room.
 */
export function createMaterials(assets: AssetPort) {
  const night = uniform(0), wet = uniform(0), day = uniform(1), feet = uniform(new Vector3(0, -999, 0)), cache = new Map<string, Material>(), maps = new Map<string, Texture>(), rooms = new Map<string, { site: LandmarkSite; lamp: Texture; day: Texture }>();
  const load = async (name: string): Promise<void> => {
    if (maps.has(name)) return;
    const t = await assets.load<Texture>('sk_samsung.shared.' + name);
    t.flipY = false; t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; t.colorSpace = name.endsWith('_n') ? NoColorSpace : SRGBColorSpace; t.needsUpdate = true; maps.set(name, t);
  };
  const map = (name: string): Texture => { const t = maps.get(name); if (!t) throw new Error('sk_samsung picture ' + name + ' is not loaded'); return t; };
  const tint = (): N => { const c = attribute('color', 'vec4') as N; return { rgb: c.rgb.mul(c.rgb), a: c.a }; };
  /** Pictures are stored with their upper edge first, surfaces count upwards. */
  const tiled = (name: Picture, part: 'c' | 'n', scale = 1): N => { const p = (uv() as N).div(TILE[name] * scale); return texture(map(name + '_' + part), vec2(p.x, p.y.negate()) as N); };
  const kept = (key: string, make: () => Material): Material => { let m = cache.get(key); if (!m) { m = make(); m.name = 'sk_samsung/' + key; cache.set(key, m); } return m; };

  // ---- outside

  /** Flood lights at the foot of the walls: warm, strongest low down, reaching the battlements. */
  const flood = (): N => { const y = max((positionLocal as N).y, 0), g = normalWorldGeometry as N, upright = float(1).sub(abs(g.y)).clamp(0, 1), patch = (mx_noise_float((positionWorld as N).mul(vec3(0.22, 0.05, 0.22))) as N).mul(0.18).add(1); return exp(y.mul(-0.16)).mul(0.62).add(0.27).mul(upright.mul(0.85).add(0.15)).mul(patch).mul(night); };
  const FLOOD = vec3(1.0, 0.74, 0.44);
  const stone = (name: 'ashlar' | 'dressed'): Material => {
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), c = (tiled(name, 'c') as N).rgb, n = tiled(name, 'n') as N, p = positionWorld as N, t = tint(), g = normalWorldGeometry as N;
    const big = (mx_noise_float(p.mul(0.16)) as N).mul(0.5).add(0.5), run = (mx_noise_float(vec3(p.x.mul(1.7), p.y.mul(0.14), p.z.mul(1.7))) as N).mul(0.5).add(0.5), top = smoothstep(0.55, 0.95, g.y);
    const dirt = run.mul(run).mul(0.2).add(big.mul(0.1)).add(top.mul(0.25)).clamp(0, 0.5), body = c.mul(t.rgb).mul(mix(vec3(1), vec3(0.52, 0.5, 0.46), dirt)).mul(name === 'ashlar' ? 1.42 : 1.36).toVar(), damp = wet.mul(top.mul(0.6).add(run.mul(0.4)));
    m.colorNode = body.mul(mix(float(1), float(0.62), damp)).mul(mix(float(1), float(0.55), night)); m.roughnessNode = mix(float(0.88), float(0.42), damp);
    const s = n.xy.mul(2).sub(1).mul(name === 'ashlar' ? 0.95 : 0.8); m.normalNode = normalMap(vec3(s.x, s.y, sqrt(max(float(1).sub(dot(s, s)), 0.05))).mul(0.5).add(0.5) as N);
    m.aoNode = name === 'ashlar' ? smoothstep(0, 0.35, n.z).mul(0.45).add(0.55) : smoothstep(0, 0.7, n.z).mul(0.3).add(0.7);
    // Light from below picks out the upper edge of every split stone.
    m.emissiveNode = body.mul(FLOOD).mul(flood()).mul(s.y.mul(-0.7).add(1).clamp(0.45, 1.7)); return m;
  };
  /** Windows of rooms nobody can enter. Red holds a number that tells them apart; above 0.94 the hall behind is always lit. */
  const glass = (curtain: boolean): Material => {
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), seed = attribute('color', 'vec4') as N, r = seed.r.mul(seed.r), hall = step(0.94, r), q = uv() as N, cell = floor(vec2(q.x.div(curtain ? 1.2 : 0.9), q.y.div(1.32))), wob = vec2(fract(cell.x.mul(0.37).add(cell.y.mul(0.71)).add(r)), fract(cell.x.mul(0.83).add(cell.y.mul(0.29)).add(r))).sub(0.5).mul(0.022);
    const pick = fract(r.mul(41.7).add(curtain ? floor(q.y.div(4.2)).mul(0.37) : float(0))), on = max(step(pick, 0.42), hall), cool = mix(vec3(1, 0.8, 0.54), vec3(0.86, 0.95, 1), step(0.5, fract(r.mul(97.3)))), strip = smoothstep(0.4, 1, fract(q.y.div(curtain ? 4.2 : 3)));
    m.colorNode = curtain ? vec3(0.018, 0.04, 0.075) : vec3(0.016, 0.024, 0.034); m.roughnessNode = float(0.05); m.normalNode = normalMap(vec3(wob, 1).normalize().mul(0.5).add(0.5) as N);
    m.emissiveNode = cool.mul(on).mul(strip.mul(0.5).add(0.28)).mul(night).mul(mix(float(0.75), float(1.35), hall)).add(vec3(0.05, 0.052, 0.05).mul(night.oneMinus()).mul(on.mul(0.6).add(0.4)).mul(curtain ? 0.6 : 1)); return m;
  };
  const clearPane = (): Material => { const m = new MeshStandardNodeMaterial({ metalness: 0, transparent: true, depthWrite: false, side: DoubleSide }), v = (cameraPosition as N).sub(positionWorld).normalize(), f = float(1).sub(abs(dot(normalWorld, v)) as N).pow(4); m.colorNode = vec3(0.05, 0.065, 0.07); m.roughnessNode = float(0.04); m.opacityNode = mix(float(0.16), float(0.8), f); return m; };
  const plain = (rough: number, metal = 0): Material => { const m = new MeshStandardNodeMaterial({ metalness: metal }), t = tint(); m.colorNode = t.rgb; m.roughnessNode = float(rough); m.emissiveNode = t.rgb.mul(FLOOD).mul(flood()).mul(0.25); return m; };
  const letters = (lit: boolean): Material => { const m = new MeshStandardNodeMaterial({ metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), t = texture(map('signs_c'), uv()) as N; m.colorNode = t.rgb; m.opacityNode = t.a; m.roughnessNode = float(0.5); m.emissiveNode = t.rgb.mul(night).mul(lit ? 0.9 : 0.25); return m; };
  const outside = (slot: string): Material => kept('out/' + slot, () => {
    switch (slot) {
      case 'ashlar': case 'dressed': return stone(slot);
      case 'flags': { const m = new MeshStandardNodeMaterial({ metalness: 0 }), c = (tiled('dressed', 'c') as N).rgb; m.colorNode = c.mul(0.82).mul(mix(float(1), float(0.6), wet)); m.roughnessNode = mix(float(0.82), float(0.25), wet); m.emissiveNode = c.mul(FLOOD).mul(night).mul(0.16); return m; }
      case 'glass': return glass(false);
      case 'curtain': return glass(true);
      case 'clear': return clearPane();
      case 'metal': return plain(0.42, 0.1);
      case 'panel': return plain(0.55);
      case 'stoneDark': return plain(0.3);
      case 'roof': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.92 }), n = (mx_noise_float((positionWorld as N).mul(0.7)) as N).mul(0.06).add(0.3); m.colorNode = vec3(n, n, n.mul(0.97)); return m; }
      case 'hedge': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.95 }), p = positionWorld as N, n = (mx_noise_float(p.mul(9)) as N).mul(0.5).add(0.5), k = (mx_noise_float(p.mul(31)) as N).mul(0.5).add(0.5); m.colorNode = tint().rgb.mul(n.mul(0.9).add(k.mul(0.9)).add(0.25)); return m; }
      case 'lamp': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.5 }), t = tint(); m.colorNode = t.rgb.mul(0.7); m.emissiveNode = t.rgb.mul(mix(float(0.12), float(3.2), night)); return m; }
      case 'decal': return letters(false);
      default: throw new Error('sk_samsung model asks for unknown surface "' + slot + '"');
    }
  });
  /** Beyond 170 m: four plain surfaces without pictures. */
  const far = (slot: string): Material => kept('far/' + slot, () => {
    const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.88 });
    if (slot === 'glass') { const r = (attribute('color', 'vec4') as N).r, s = r.mul(r), on = max(step(fract(s.mul(41.7)), 0.42), step(0.94, s)); m.colorNode = vec3(0.022, 0.034, 0.05); m.roughnessNode = float(0.12); m.emissiveNode = vec3(1, 0.86, 0.62).mul(on).mul(night).mul(0.55).add(vec3(0.03).mul(night.oneMinus())); return m; }
    if (slot === 'roof') { m.colorNode = vec3(0.29, 0.29, 0.28); return m; }
    if (slot !== 'ashlar') throw new Error('sk_samsung far model asks for unknown surface "' + slot + '"');
    const c = vec3(0.62, 0.615, 0.59).mul(tint().rgb).mul((mx_noise_float((positionWorld as N).mul(0.16)) as N).mul(0.06).add(1)); m.colorNode = c.mul(mix(float(1), float(0.55), night)); m.emissiveNode = c.mul(FLOOD).mul(flood()); return m;
  });

  // ---- inside

  const room = (id: string, slot: string): Material => kept('in/' + id + '/' + slot, () => {
    const r = rooms.get(id); if (!r) throw new Error('the light of ' + id + ' is not loaded');
    const { site } = r, { light } = site, m = new MeshBasicNodeMaterial(); m.fog = false;
    const finish = (c: N): N => c.div(toneMappingExposure), t = tint(), v = (positionWorld as N).sub(cameraPosition).normalize(), nw = normalWorld as N, daylight = vec3(0.93, 0.98, 1.06).mul(day);
    const read = (at: N): N => { const a = (texture(r.lamp, at) as N).rgb, b = (texture(r.day, at) as N).r; return a.mul(a).add(daylight.mul(b.mul(b))).mul(light.range); };
    const lit = read(uv(1)).toVar();
    // Soft dark patch under the feet of the player.
    const off = (positionWorld as N).sub(feet), shade = exp(dot(off.xz, off.xz).mul(-7)).mul(exp(abs(off.y).mul(-5))).mul(0.5).mul(smoothstep(0.5, 0.9, (normalWorldGeometry as N).y)).oneMinus(), e = lit.mul(shade);
    /** Light a mirror at this point would show: the panorama of the room, moved to where the ray meets its walls. */
    const mirror = (blur: N): N => {
      const cos = Math.cos(site.yaw), sin = Math.sin(site.yaw), w = reflect(v, nw) as N, d = vec3(w.x.mul(cos).sub(w.z.mul(sin)), w.y, w.x.mul(sin).add(w.z.mul(cos))).toVar(), p = positionLocal as N;
      const inBox = (b: number[]): N => step(b[0]! - 0.4, p.x).mul(step(p.x, b[1]! + 0.4)).mul(step(b[2]! - 0.4, p.y)).mul(step(p.y, b[3]! + 0.4)).mul(step(b[4]! - 0.4, p.z)).mul(step(p.z, b[5]! + 0.4)).greaterThan(0.5), last = site.probes.length - 1;
      const choose = (f: (q: LandmarkSite['probes'][number], i: number) => N): N => { let out = f(site.probes[last]!, last); for (let i = last - 1; i >= 0; i--) out = select(inBox(site.probes[i]!.box), f(site.probes[i]!, i), out); return out; };
      const lo = choose((q) => vec3(q.box[0]!, q.box[2]!, q.box[4]!)), hi = choose((q) => vec3(q.box[1]!, q.box[3]!, q.box[5]!)), at = choose((q) => vec3(q.at[0]!, q.at[1]!, q.at[2]!)), row = choose((_, i) => float(i));
      const safe = d.add(vec3(1e-5)), far3 = max(lo.sub(p).div(safe), hi.sub(p).div(safe)) as N, way = max(min(min(far3.x, far3.y), far3.z), 0), q = p.add(d.mul(way)).sub(at).normalize().toVar();
      const [pw, ph] = [light.probe[0]!, light.probe[1]!], a = fract((atan(q.x, q.z) as N).div(2 * Math.PI)), b = float(0.5).sub((asin(q.y.clamp(-0.999, 0.999)) as N).div(Math.PI)); let sum: N = vec3(0);
      for (const [x, y] of [[-1, -0.4], [0.4, -1], [1, 0.4], [-0.4, 1]] as const) { const X = fract(a.add(blur.mul(x * 0.5))).mul(pw - 1).add(0.5).div(light.width), Y = b.add(blur.mul(y)).clamp(0.004, 0.996).mul(ph).add(row.mul(ph)).add(light.lightHeight).div(light.height); sum = sum.add(read(vec2(X, Y))); }
      return sum.mul(0.25);
    };
    const facing = max(dot(nw, v).negate(), 0.02) as N, fresnel = float(0.045).add(float(0.955).mul(float(1).sub(facing).pow(5)));
    /** Dull ground plus a polished layer. gloss 0 to 1. */
    const polished = (albedo: N, gloss: N): N => albedo.mul(e).add(mirror(gloss.oneMinus().mul(0.05).add(0.003)).mul(fresnel).mul(gloss).mul(shade));
    switch (slot) {
      case 'matte': {
        // Light grain keeps large plain faces from looking like plastic. Above 0.55 the polish means bare metal.
        const grain = (mx_noise_float((positionWorld as N).mul(26)) as N).mul(0.025).add(1), metal = smoothstep(0.54, 0.6, t.a), body = t.rgb.mul(grain);
        m.colorNode = finish(mix(polished(body, t.a), mirror(t.a.oneMinus().mul(0.09).add(0.006)).mul(t.rgb).mul(1.35).add(t.rgb.mul(e).mul(0.28)), metal)); return m;
      }
      case 'marble': case 'speckle': case 'skfloor': case 'tile': case 'wood': m.colorNode = finish(polished((tiled(slot, 'c') as N).rgb.mul(t.rgb), t.a)); return m;
      case 'slats': { const q = uv() as N, f = fract(q.y.div(0.14)), near = smoothstep(0.09, 0.02, fwidth(q.y)), gap = smoothstep(0.62, 0.68, f).mul(smoothstep(1, 0.94, f)), w = (tiled('wood', 'c') as N).rgb; m.colorNode = finish(w.mul(1.15).mul(mix(float(0.72), mix(float(1), float(0.1), gap), near)).mul(e)); return m; }
      case 'grille': { const q = fract((uv() as N).div(0.17)) as N, k = smoothstep(0.12, 0.03, fwidth((uv() as N).x)), line = max(smoothstep(0.17, 0.12, q.x), smoothstep(0.17, 0.12, q.y)); m.colorNode = finish(mix(t.rgb.mul(1.6), mix(t.rgb.mul(0.35), vec3(0.3, 0.31, 0.32), line), k).mul(e)); return m; }
      case 'glow': { const c = attribute('color', 'vec4') as N; m.colorNode = finish(c.rgb.mul(c.rgb).mul(SHINE).mul(mix(max(day, 0.012), float(1), c.a))); return m; }
      case 'sign': m.side = DoubleSide; m.colorNode = finish((texture(map('signs_c'), uv()) as N).rgb.mul(e)); return m;
      case 'lit': m.colorNode = finish((texture(map('signs_c'), uv()) as N).rgb.mul(1.25)); return m;
      case 'decal': { const c = texture(map('signs_c'), uv()) as N; m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; m.colorNode = finish(c.rgb.mul(max(lit, vec3(0.12)))); m.opacityNode = c.a; return m; }
      case 'glassIn': m.transparent = true; m.depthWrite = false; m.side = DoubleSide; { const f = float(0.05).add(float(0.95).mul(float(1).sub(abs(dot(nw, v)) as N).pow(5))), a = f.mul(0.8).add(0.1).clamp(0, 0.9); m.colorNode = finish(t.rgb.mul(e).mul(0.1).add(mirror(float(0.006)).mul(f)).div(a)); m.opacityNode = a; } return m;
      case 'rail': {
        // Upright white bars, or five level steel bars with posts. Far away both fade into an even veil.
        const q = uv() as N, line = (x: N, period: number, width: number): N => { const f = abs(fract(x.div(period)).sub(0.5)).mul(period), px = fwidth(x); return mix(smoothstep(width * 0.5, width * 0.5 - 0.006, float(period / 2).sub(f)).clamp(0, 1), float(width / period), smoothstep(period * 0.25, period * 0.6, px)); };
        const bars = line(q.x, 0.115, 0.024), steel = max(line(q.y, 0.165, 0.026), line(q.x, 1.38, 0.05)); m.transparent = true; m.depthWrite = false; m.side = DoubleSide; m.colorNode = finish(t.rgb.mul(max(e, vec3(0.05)))); m.opacityNode = mix(bars, steel, step(0.5, t.a)); return m;
      }
      default: throw new Error('sk_samsung rooms ask for unknown surface "' + slot + '"');
    }
  });

  return {
    outside, far, room,
    async prepareStone(): Promise<void> { await Promise.all(STONE.map(load)); },
    async prepareRooms(site: LandmarkSite): Promise<void> {
      const id = 'sk_samsung.' + site.id + '.light_', [lamp, sun] = await Promise.all([assets.load<Texture>(id + 'lamp_mask'), assets.load<Texture>(id + 'day_mask'), ...ROOMS.map(load)]) as [Texture, Texture];
      // Read without smaller copies, otherwise neighbouring islands of the map bleed into each other.
      for (const t of [lamp, sun]) { t.flipY = false; t.colorSpace = NoColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true; }
      rooms.set(site.id, { site, lamp, day: sun });
    },
    dropRooms(id: string): void {
      const r = rooms.get(id); if (!r) return;
      // The materials stay, and the pictures come back into the same objects: making them anew cost ten milliseconds each whenever a player came back.
      for (const [t, n] of [[r.lamp, 'lamp'], [r.day, 'day']] as const) { t.dispose(); assets.release('sk_samsung.' + id + '.light_' + n + '_mask'); } rooms.delete(id);
    },
    update(env: EnvironmentPort, player: Readonly<Vec3> | null): void { night.value = env.night; wet.value = env.wetness; day.value = Math.max(0, 1 - env.night) * (1 - 0.35 * env.rain); if (player) feet.value.set(player.x, player.y, player.z); else feet.value.y = -999; },
    dispose(): void { for (const id of [...rooms.keys()]) this.dropRooms(id); for (const m of cache.values()) m.dispose(); for (const [n, t] of maps) { t.dispose(); assets.release('sk_samsung.shared.' + n); } cache.clear(); maps.clear(); },
  };
}
export type Materials = ReturnType<typeof createMaterials>;

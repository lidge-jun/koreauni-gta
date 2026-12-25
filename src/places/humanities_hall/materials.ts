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
const TILE = { ashlar: 3.6, dressed: 2.4, oak: 2.4, slate: 2.4, tile: 2.4, concrete: 3.6, brick: 1.2 } as const;
type Picture = keyof typeof TILE;
const STONE: readonly string[] = ['ashlar_c', 'ashlar_n', 'dressed_c', 'dressed_n', 'signs_c'], ROOMS: readonly string[] = ['oak_c', 'slate_c', 'tile_c', 'concrete_c', 'brick_c', 'signs_c'];
/** Brightness of a shining face with full colour. Same number as LAMP and DAY of the light baker. */
const SHINE = 3, ID = 'humanities_hall.';

/**
 * Surfaces of 인문사회관.
 * Outside: lit by the renderer; the fourth number of a vertex colour is the share of flood or porch light after dark. Inside: every face carries its light in a baked map,
 * lamps and daylight apart, and polished faces mirror a baked panorama of their room.
 */
export function createMaterials(assets: AssetPort) {
  const night = uniform(0), wet = uniform(0), day = uniform(1), feet = uniform(new Vector3(0, -999, 0)), cache = new Map<string, Material>(), maps = new Map<string, Texture>(); let light: { site: LandmarkSite; lamp: Texture; day: Texture } | null = null;
  const load = async (name: string): Promise<void> => {
    if (maps.has(name)) return; const t = await assets.load<Texture>(ID + name); if (maps.has(name)) return;
    t.flipY = false; t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; t.colorSpace = name.endsWith('_n') ? NoColorSpace : SRGBColorSpace; t.needsUpdate = true; maps.set(name, t);
  };
  const map = (name: string): Texture => { const t = maps.get(name); if (!t) throw new Error('humanities_hall picture ' + name + ' is not loaded'); return t; };
  const tint = (): N => { const c = attribute('color', 'vec4') as N; return { rgb: c.rgb.mul(c.rgb), a: c.a }; };
  /** Pictures are stored with their upper edge first, surfaces count upwards. */
  const tiled = (name: Picture, part: 'c' | 'n', scale = 1, at: N = uv()): N => { const p = at.div(TILE[name] * scale); return texture(map(name + '_' + part), vec2(p.x, p.y.negate()) as N); };
  const kept = (key: string, make: () => Material): Material => { let m = cache.get(key); if (!m) { m = make(); m.name = 'humanities_hall/' + key; cache.set(key, m); } return m; };

  // ---- outside

  const FLOOD = vec3(1.0, 0.67, 0.36), PORCH = vec3(1.0, 0.86, 0.66);
  /** Warm lamps at the foot of the walls, one in every bay. */
  const flood = (): N => { const p = positionWorld as N, y = max((positionLocal as N).y, 0), g = normalWorldGeometry as N, upright = float(1).sub(abs(g.y)).clamp(0, 1), patch = (mx_noise_float(p.mul(vec3(0.16, 0.04, 0.16))) as N).mul(0.35).add(1).clamp(0.4, 1.4), pool = (positionLocal as N).x.sub(4.7).mul(2 * Math.PI / 3.13).cos().mul(0.22).add(0.9); return exp(y.mul(-0.19)).mul(1.5).mul(pool).add(0.09).mul(upright.mul(0.85).add(0.15)).mul(patch).mul(night); };
  const stone = (name: 'ashlar' | 'dressed', gain: number, bump: number): Material => {
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), c = (tiled(name, 'c') as N).rgb, n = tiled(name, 'n') as N, p = positionWorld as N, t = tint(), g = normalWorldGeometry as N;
    const big = (mx_noise_float(p.mul(0.16)) as N).mul(0.5).add(0.5), run = (mx_noise_float(vec3(p.x.mul(1.7), p.y.mul(0.14), p.z.mul(1.7))) as N).mul(0.5).add(0.5), top = smoothstep(0.55, 0.95, g.y);
    const dirt = run.mul(run).mul(0.1).add(big.mul(0.07)).add(top.mul(0.16)).clamp(0, 0.4), body = c.mul(t.rgb).mul(mix(vec3(1), vec3(0.56, 0.54, 0.5), dirt)).mul(gain).toVar(), damp = wet.mul(top.mul(0.6).add(run.mul(0.4)));
    m.colorNode = body.mul(mix(float(1), float(0.62), damp)).mul(mix(float(1), float(0.6), night)); m.roughnessNode = mix(float(0.88), float(0.42), damp);
    const s = n.xy.mul(2).sub(1).mul(bump); m.normalNode = normalMap(vec3(s.x, s.y, sqrt(max(float(1).sub(dot(s, s)), 0.05))).mul(0.5).add(0.5) as N); m.aoNode = name === 'ashlar' ? smoothstep(0, 0.35, n.z).mul(0.45).add(0.55) : smoothstep(0, 0.7, n.z).mul(0.3).add(0.7);
    // Light from below picks out the upper edge of every split stone.
    m.emissiveNode = body.mul(FLOOD).mul(flood()).mul(t.a).mul(s.y.mul(-0.7).add(1).clamp(0.45, 1.7)); return m;
  };
  /** Plain or patterned faces: albedo from the vertex colour times shade, plus their share of porch light. */
  const plain = (rough: number, metal: number, shade?: (t: N) => N): Material => { const m = new MeshStandardNodeMaterial({ metalness: metal }), t = tint(), c = (shade ? shade(t) : t.rgb).toVar(), damp = wet.mul(smoothstep(0.5, 0.95, (normalWorldGeometry as N).y)); m.colorNode = c.mul(mix(float(1), float(0.66), damp)); m.roughnessNode = mix(float(rough), float(0.24), damp); m.emissiveNode = c.mul(PORCH).mul(t.a).mul(night).mul(0.62); return m; };
  /** Windows of rooms nobody can enter. Red holds a number that tells them apart; above 0.94 the hall behind is always lit. */
  const glass = (): Material => {
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), c = attribute('color', 'vec4') as N, r = c.r.mul(c.r), hall = step(0.94, r), q = uv() as N, cell = floor(vec2(q.x.div(0.95), q.y.div(1.35))), wob = vec2(fract(cell.x.mul(0.37).add(cell.y.mul(0.71)).add(r)), fract(cell.x.mul(0.83).add(cell.y.mul(0.29)).add(r))).sub(0.5).mul(0.02);
    const on = max(step(fract(r.mul(41.7)), 0.45), hall), tone = mix(vec3(1, 0.82, 0.58), vec3(0.9, 0.96, 1), step(0.6, fract(r.mul(97.3)))), blind = step(0.62, fract(r.mul(23.1))).mul(smoothstep(0.35, 0.36, fract(q.y.div(4.35))));
    m.colorNode = mix(vec3(0.02, 0.032, 0.05), vec3(0.3, 0.3, 0.28), blind.mul(0.45)); m.roughnessNode = float(0.05); m.normalNode = normalMap(vec3(wob, 1).normalize().mul(0.5).add(0.5) as N);
    m.emissiveNode = tone.mul(on).mul(night).mul(mix(fract(r.mul(57.3)).mul(0.4).add(0.35), float(0.95), hall)).add(vec3(0.04, 0.046, 0.055).mul(night.oneMinus()).mul(on.mul(0.6).add(0.4))); return m;
  };
  const clearPane = (): Material => { const m = new MeshStandardNodeMaterial({ metalness: 0, transparent: true, depthWrite: false, side: DoubleSide }), t = tint(), v = (cameraPosition as N).sub(positionWorld).normalize(), f = float(1).sub(abs(dot(normalWorld, v)) as N).pow(4); m.colorNode = t.rgb.mul(0.1); m.roughnessNode = float(0.04); m.opacityNode = mix(float(0.15), float(0.8), f); return m; };
  const outside = (slot: string): Material => kept('out/' + slot, () => {
    const w = positionWorld as N;
    switch (slot) {
      case 'ashlar': return stone('ashlar', 1.0, 0.95);
      case 'dressed': return stone('dressed', 0.84, 0.7);
      case 'paving': return plain(0.86, 0, (t) => (tiled('dressed', 'c', 0.5) as N).rgb.mul(t.rgb).mul(0.92).mul((mx_noise_float(w.mul(0.5)) as N).mul(0.08).add(1)));
      case 'glass': return glass();
      case 'clear': return clearPane();
      case 'metal': return plain(0.42, 0.1);
      case 'panel': return plain(0.6, 0);
      case 'roof': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.92 }), n = (mx_noise_float(w.mul(0.7)) as N).mul(0.06).add(0.3); m.colorNode = vec3(n, n, n.mul(0.97)); return m; }
      case 'hedge': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.95 }), n = (mx_noise_float(w.mul(9)) as N).mul(0.5).add(0.5), k = (mx_noise_float(w.mul(31)) as N).mul(0.5).add(0.5), t = tint(), leaf = mix(vec3(0.045, 0.085, 0.028), t.rgb, smoothstep(0.35, 0.6, k)); m.colorNode = leaf.mul(n.mul(0.9).add(k.mul(0.9)).add(0.25)); return m; }
      case 'lamp': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.5 }), t = tint(); m.colorNode = t.rgb.mul(0.7); m.emissiveNode = t.rgb.mul(mix(float(0.12), float(3.2), night)); return m; }
      case 'decal': { const m = new MeshStandardNodeMaterial({ metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), t = texture(map('signs_c'), uv()) as N; m.colorNode = t.rgb; m.opacityNode = t.a; m.roughnessNode = float(0.5); m.emissiveNode = t.rgb.mul(night).mul(0.3); return m; }
      default: throw new Error('humanities_hall model asks for unknown surface "' + slot + '"');
    }
  });
  /** Beyond 170 m: three plain surfaces without pictures. */
  const far = (slot: string): Material => kept('far/' + slot, () => {
    const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.88 });
    if (slot === 'glass') { const r = (attribute('color', 'vec4') as N).r, s = r.mul(r), on = max(step(fract(s.mul(41.7)), 0.45), step(0.94, s)); m.colorNode = vec3(0.024, 0.036, 0.054); m.roughnessNode = float(0.12); m.emissiveNode = vec3(1, 0.88, 0.66).mul(on).mul(night).mul(0.55).add(vec3(0.03, 0.034, 0.04).mul(night.oneMinus())); return m; }
    if (slot === 'roof') { m.colorNode = vec3(0.29, 0.29, 0.28); return m; }
    if (slot !== 'stone') throw new Error('humanities_hall far model asks for unknown surface "' + slot + '"');
    const t = tint(), c = vec3(0.48, 0.475, 0.46).mul(t.rgb).mul((mx_noise_float((positionWorld as N).mul(0.16)) as N).mul(0.06).add(1)); m.colorNode = c.mul(mix(float(1), float(0.6), night)); m.emissiveNode = c.mul(FLOOD).mul(flood()).mul(t.a); return m;
  });

  // ---- inside

  const room = (_id: string, slot: string): Material => kept('in/' + slot, () => {
    if (!light) throw new Error('the light of humanities_hall is not loaded');
    const { site } = light, size = site.light, maps2 = light, m = new MeshBasicNodeMaterial(); m.fog = false;
    const finish = (c: N): N => c.div(toneMappingExposure), t = tint(), v = (positionWorld as N).sub(cameraPosition).normalize(), nw = normalWorld as N, daylight = vec3(0.93, 0.98, 1.06).mul(day);
    const read = (at: N): N => { const a = (texture(maps2.lamp, at) as N).rgb, b = (texture(maps2.day, at) as N).r; return a.mul(a).add(daylight.mul(b.mul(b))).mul(size.range); };
    const lit = read(uv(1)).toVar();
    // Soft dark patch under the feet of the player.
    const off = (positionWorld as N).sub(feet), shade = exp(dot(off.xz, off.xz).mul(-7)).mul(exp(abs(off.y).mul(-5))).mul(0.5).mul(smoothstep(0.5, 0.9, (normalWorldGeometry as N).y)).oneMinus(), e = lit.mul(shade);
    /** Light a mirror at this point would show: the panorama of the room, moved to where the ray meets its walls. */
    const mirror = (blur: N): N => {
      const cos = Math.cos(site.yaw), sin = Math.sin(site.yaw), w = reflect(v, nw) as N, d = vec3(w.x.mul(cos).sub(w.z.mul(sin)), w.y, w.x.mul(sin).add(w.z.mul(cos))).toVar(), p = positionLocal as N;
      const inBox = (b: number[]): N => step(b[0]! - 0.2, p.x).mul(step(p.x, b[1]! + 0.2)).mul(step(b[2]! - 0.3, p.y)).mul(step(p.y, b[3]! + 0.3)).mul(step(b[4]! - 0.2, p.z)).mul(step(p.z, b[5]! + 0.2)).greaterThan(0.5), last = site.probes.length - 1;
      const choose = (f: (q: LandmarkSite['probes'][number], i: number) => N): N => { let out = f(site.probes[last]!, last); for (let i = last - 1; i >= 0; i--) out = select(inBox(site.probes[i]!.box), f(site.probes[i]!, i), out); return out; };
      const lo = choose((q) => vec3(q.box[0]!, q.box[2]!, q.box[4]!)), hi = choose((q) => vec3(q.box[1]!, q.box[3]!, q.box[5]!)), at = choose((q) => vec3(q.at[0]!, q.at[1]!, q.at[2]!)), row = choose((_, i) => float(i));
      const safe = d.add(vec3(1e-5)), far3 = max(lo.sub(p).div(safe), hi.sub(p).div(safe)) as N, way = max(min(min(far3.x, far3.y), far3.z), 0), q = p.add(d.mul(way)).sub(at).normalize().toVar();
      const [pw, ph] = [size.probe[0]!, size.probe[1]!], a = fract((atan(q.x, q.z) as N).div(2 * Math.PI)), b = float(0.5).sub((asin(q.y.clamp(-0.999, 0.999)) as N).div(Math.PI)); let sum: N = vec3(0);
      for (const [x, y] of [[-1, -0.4], [0.4, -1], [1, 0.4], [-0.4, 1]] as const) { const X = fract(a.add(blur.mul(x * 0.5))).mul(pw - 1).add(0.5).div(size.width), Y = b.add(blur.mul(y)).clamp(0.004, 0.996).mul(ph).add(row.mul(ph)).add(size.lightHeight).div(size.height); sum = sum.add(read(vec2(X, Y))); }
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
      case 'tile': case 'slate': case 'concrete': case 'brick': case 'oak': m.colorNode = finish(polished((tiled(slot, 'c') as N).rgb.mul(t.rgb), t.a)); return m;
      case 'stripe': {
        // Upright oak boards in three depths of colour, as on the drawings of the lounge.
        const q = uv() as N, x = fract(q.x.div(1.44)).mul(1.44) as N, soft = max(fwidth(q.x), 0.002) as N, strip = (a: number, b: number): N => smoothstep(float(a).sub(soft), float(a).add(soft), x).mul(smoothstep(float(b).add(soft), float(b).sub(soft), x)), gap = smoothstep(float(0.004).add(soft), 0.001, abs(fract(q.x.div(0.24).add(0.5)).sub(0.5)).mul(0.24)).mul(smoothstep(0.05, 0.01, soft));
        const tone = float(1).sub(strip(0.24, 0.72).mul(0.46)).sub(strip(0.96, 1.2).mul(0.26)); m.colorNode = finish(polished((tiled('oak', 'c', 1, vec2(q.y, q.x)) as N).rgb.mul(t.rgb).mul(tone).mul(gap.mul(0.5).oneMinus()), t.a)); return m;
      }
      case 'glow': { const c = attribute('color', 'vec4') as N; m.colorNode = finish(c.rgb.mul(c.rgb).mul(SHINE).mul(mix(max(day, 0.012), float(1), c.a))); return m; }
      case 'sign': m.side = DoubleSide; m.colorNode = finish((texture(map('signs_c'), uv()) as N).rgb.mul(e)); return m;
      case 'lit': m.colorNode = finish((texture(map('signs_c'), uv()) as N).rgb.mul(1.25)); return m;
      case 'decal': { const c = texture(map('signs_c'), uv()) as N; m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; m.colorNode = finish(c.rgb.mul(max(lit, vec3(0.12)))); m.opacityNode = c.a; return m; }
      case 'glassIn': { m.transparent = true; m.depthWrite = false; m.side = DoubleSide; const f = float(0.05).add(float(0.95).mul(float(1).sub(abs(dot(nw, v)) as N).pow(5))), a = f.mul(0.8).add(0.1).clamp(0, 0.9); m.colorNode = finish(t.rgb.mul(e).mul(0.1).add(mirror(float(0.006)).mul(f)).div(a)); m.opacityNode = a; return m; }
      default: throw new Error('humanities_hall rooms ask for unknown surface "' + slot + '"');
    }
  });

  return {
    outside, far, room,
    async prepareStone(): Promise<void> { await Promise.all(STONE.map(load)); },
    async prepareRooms(site: LandmarkSite): Promise<void> {
      const [lamp, sun] = await Promise.all([assets.load<Texture>(ID + 'light_lamp_mask'), assets.load<Texture>(ID + 'light_day_mask'), ...ROOMS.map(load)]) as [Texture, Texture];
      // Read without smaller copies, otherwise neighbouring islands of the map bleed into each other.
      for (const t of [lamp, sun]) { t.flipY = false; t.colorSpace = NoColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true; }
      light = { site, lamp, day: sun };
    },
    dropRooms(_id?: string): void {
      if (!light) return;
      // The materials stay, and the pictures come back into the same objects: making them anew cost ten milliseconds each whenever a player came back.
      light.lamp.dispose(); light.day.dispose(); assets.release(ID + 'light_lamp_mask'); assets.release(ID + 'light_day_mask'); light = null;
    },
    update(env: EnvironmentPort, player: Readonly<Vec3> | null): void { night.value = env.night; wet.value = env.wetness; day.value = Math.max(0, 1 - env.night) * (1 - 0.35 * env.rain); if (player) feet.value.set(player.x, player.y, player.z); else feet.value.y = -999; },
    dispose(): void { this.dropRooms(); for (const m of cache.values()) m.dispose(); for (const [n, t] of maps) { t.dispose(); assets.release(ID + n); } cache.clear(); maps.clear(); },
  };
}
export type Materials = ReturnType<typeof createMaterials>;

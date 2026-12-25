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
const TILE = { ashlar: 3.4, strata: 3, dressed: 2.4, emperador: 2.4, speckle: 1.2, tile: 2.4, plank: 2.4, brick: 1.2, beige: 2.4 } as const;
type Picture = keyof typeof TILE;
const STONE: readonly string[] = ['ashlar_c', 'ashlar_n', 'strata_c', 'strata_n', 'dressed_c', 'dressed_n', 'plank_c', 'signs_c'], ROOMS: readonly string[] = ['emperador_c', 'speckle_c', 'tile_c', 'plank_c', 'brick_c', 'beige_c', 'signs_c'];
/** Brightness of a shining face with full colour. Same number as LAMP and DAY of the light baker. */
const SHINE = 3;

/**
 * Surfaces of the three buildings.
 * Outside: lit by the renderer; the fourth number of a vertex colour is the share of flood or porch light after dark. Inside: every face carries its light in a
 * baked map, lamps and daylight apart, and polished faces mirror a baked panorama of their room.
 */
export function createMaterials(assets: AssetPort) {
  const night = uniform(0), wet = uniform(0), day = uniform(1), feet = uniform(new Vector3(0, -999, 0)), cache = new Map<string, Material>(), maps = new Map<string, Texture>(), rooms = new Map<string, { site: LandmarkSite; lamp: Texture; day: Texture }>();
  const load = async (name: string): Promise<void> => {
    if (maps.has(name)) return;
    const t = await assets.load<Texture>('biz_inchon.shared.' + name); if (maps.has(name)) return;
    t.flipY = false; t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; t.colorSpace = name.endsWith('_n') ? NoColorSpace : SRGBColorSpace; t.needsUpdate = true; maps.set(name, t);
  };
  const map = (name: string): Texture => { const t = maps.get(name); if (!t) throw new Error('biz_inchon picture ' + name + ' is not loaded'); return t; };
  const tint = (): N => { const c = attribute('color', 'vec4') as N; return { rgb: c.rgb.mul(c.rgb), a: c.a }; };
  /** Pictures are stored with their upper edge first, surfaces count upwards. */
  const tiled = (name: Picture, part: 'c' | 'n', scale = 1): N => { const p = (uv() as N).div(TILE[name] * scale); return texture(map(name + '_' + part), vec2(p.x, p.y.negate()) as N); };
  const kept = (key: string, make: () => Material): Material => { let m = cache.get(key); if (!m) { m = make(); m.name = 'biz_inchon/' + key; cache.set(key, m); } return m; };
  /** Thin line at every multiple of a period, fading to its mean before it can flicker. 1 on the line. */
  const line = (x: N, period: number, width: number): N => { const f = abs(fract(x.div(period)).sub(0.5)).mul(period), px = fwidth(x).max(0.0001) as N; return mix(smoothstep(px.mul(-0.7), px.mul(0.7), f.sub(period / 2 - width / 2)), float(width / period), smoothstep(period * 0.3, period * 0.8, px)); };

  // ---- outside

  const FLOOD = vec3(1.0, 0.7, 0.36), PORCH = vec3(1.0, 0.86, 0.66);
  /** Yellow lamps at the foot of the walls, in patches as in the photographs. */
  const flood = (): N => { const p = positionWorld as N, y = max((positionLocal as N).y, 0), g = normalWorldGeometry as N, upright = float(1).sub(abs(g.y)).clamp(0, 1), patch = (mx_noise_float(p.mul(vec3(0.13, 0.03, 0.13))) as N).mul(0.55).add(0.95).clamp(0.3, 1.5); const pool = (positionLocal as N).x.mul(2 * Math.PI / 3.88).cos().mul(0.28).add(0.86); return exp(y.mul(-0.2)).mul(1.5).mul(pool).add(0.05).mul(upright.mul(0.85).add(0.15)).mul(patch).mul(night); };
  const stone = (name: 'ashlar' | 'strata' | 'dressed', gain: number, bump: number, scale = 1, relief: Picture = name): Material => {
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), c = (tiled(name, 'c', scale) as N).rgb, n = tiled(relief, 'n', scale) as N, p = positionWorld as N, t = tint(), g = normalWorldGeometry as N, rough = name !== 'dressed';
    const big = (mx_noise_float(p.mul(0.16)) as N).mul(0.5).add(0.5), run = (mx_noise_float(vec3(p.x.mul(1.7), p.y.mul(0.14), p.z.mul(1.7))) as N).mul(0.5).add(0.5), top = smoothstep(0.55, 0.95, g.y);
    const dirt = run.mul(run).mul(0.18).add(big.mul(0.1)).add(top.mul(0.22)).clamp(0, 0.5), body = c.mul(t.rgb).mul(mix(vec3(1), vec3(0.54, 0.52, 0.48), dirt)).mul(gain).toVar(), damp = wet.mul(top.mul(0.6).add(run.mul(0.4)));
    m.colorNode = body.mul(mix(float(1), float(0.62), damp)).mul(mix(float(1), float(0.6), night)); m.roughnessNode = mix(float(0.88), float(0.42), damp);
    const s = n.xy.mul(2).sub(1).mul(bump); m.normalNode = normalMap(vec3(s.x, s.y, sqrt(max(float(1).sub(dot(s, s)), 0.05))).mul(0.5).add(0.5) as N); m.aoNode = rough ? smoothstep(0, 0.35, n.z).mul(0.45).add(0.55) : smoothstep(0, 0.7, n.z).mul(0.3).add(0.7);
    // Light from below picks out the upper edge of every split stone.
    m.emissiveNode = body.mul(FLOOD).mul(flood()).mul(t.a).mul(s.y.mul(-0.8).add(1).clamp(0.4, 1.8)); return m;
  };
  /** Plain or patterned faces: albedo from the vertex colour times shade, plus their share of porch light. */
  const plain = (rough: number, metal: number, shade?: (t: N) => N, damp = true): Material => { const m = new MeshStandardNodeMaterial({ metalness: metal }), t = tint(), c = (shade ? shade(t) : t.rgb).toVar(); m.colorNode = damp ? c.mul(mix(float(1), float(0.66), wet.mul(smoothstep(0.5, 0.95, (normalWorldGeometry as N).y)))) : c; m.roughnessNode = damp ? mix(float(rough), float(0.24), wet.mul(smoothstep(0.5, 0.95, (normalWorldGeometry as N).y))) : float(rough); m.emissiveNode = c.mul(PORCH).mul(t.a).mul(night).mul(0.62); return m; };
  const wobble = (cell: N, r: N): N => vec2(fract(cell.x.mul(0.37).add(cell.y.mul(0.71)).add(r)), fract(cell.x.mul(0.83).add(cell.y.mul(0.29)).add(r))).sub(0.5);
  const lift = (w: N): N => normalMap(vec3(w, 1).normalize().mul(0.5).add(0.5) as N);
  /** Dark windows of rooms nobody can enter. Red holds a number that tells them apart; above 0.94 the hall behind is always lit. */
  const glass = (): Material => {
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), c = attribute('color', 'vec4') as N, r = c.r.mul(c.r), hall = step(0.94, r), q = uv() as N, cell = floor(vec2(q.x.div(0.9), q.y.div(1.32))), on = max(step(fract(r.mul(41.7)), 0.2), hall), warm = mix(vec3(1, 0.8, 0.54), vec3(0.86, 0.95, 1), step(0.5, fract(r.mul(97.3))));
    m.colorNode = vec3(0.016, 0.024, 0.034); m.roughnessNode = float(0.05); m.normalNode = lift(wobble(cell, r).mul(0.022)); m.emissiveNode = warm.mul(on).mul(night).mul(mix(float(0.34), float(0.9), hall)).add(vec3(0.05, 0.052, 0.05).mul(night.oneMinus()).mul(on.mul(0.6).add(0.4))); return m;
  };
  /** Bays of 경영본관: in every storey a row of small sashes, a tall clear pane and two strips of pale green glass between metal lines. */
  const band = (): Material => {
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), c = attribute('color', 'vec4') as N, r = c.r.mul(c.r), q = uv() as N, storey = q.y.div(3.55), k = floor(storey), v = fract(storey).mul(3.55), px = (fwidth(q.y) as N).max(0.0001), side = floor(q.x.div(1.8665)), between = (a: number, b: number): N => smoothstep(px.mul(-0.7), px.mul(0.7), v.sub(a)).mul(smoothstep(px.mul(-0.7), px.mul(0.7), float(b).sub(v)));
    const strip = max(between(1.95, 2.74), between(2.82, 3.55)), sash = between(0.12, 0.62), post = line(q.x.add(0.0), 1.8665, 0.07), small = line(q.x, 0.93325, 0.09).mul(sash), rail = max(max(between(0, 0.1), between(0.6, 0.68)), max(between(1.86, 1.95), between(2.74, 2.82))), frame = max(max(post, small), rail).clamp(0, 1);
    const cell = vec2(side.add(r.mul(53)), k), pick = fract((cell.x.mul(0.618).add(cell.y.mul(0.387)) as N).mul(3.7).add(r)), on = step(pick, 0.32), blind = step(0.55, fract(pick.mul(7.3))).mul(smoothstep(1.0, 1.05, v)).mul(strip.oneMinus());
    const pale = mix(vec3(0.17, 0.33, 0.3), vec3(0.24, 0.42, 0.39), fract(pick.mul(13.1))), clear = mix(vec3(0.02, 0.045, 0.05), vec3(0.2, 0.3, 0.28), blind.mul(0.7)); m.colorNode = mix(mix(clear, pale, strip), vec3(0.36, 0.38, 0.38), frame); m.roughnessNode = mix(mix(float(0.05), float(0.2), strip), float(0.4), frame);
    m.normalNode = lift(wobble(cell, r).mul(0.02).mul(frame.oneMinus())); m.emissiveNode = mix(vec3(1, 0.93, 0.74), vec3(0.88, 0.96, 0.92), step(0.5, fract(pick.mul(31.7)))).mul(on).mul(night).mul(mix(smoothstep(0.4, 1.9, v).mul(0.42).add(0.14), float(0.13), strip)).mul(fract(pick.mul(57.3)).mul(0.5).add(0.6)).mul(frame.oneMinus()).add(vec3(0.028, 0.036, 0.034).mul(night.oneMinus()).mul(frame.oneMinus())); return m;
  };
  /** Glass wall of 현대자동차경영관: panes 1.3 m wide, two transoms in a storey of 4.2 m. */
  const curtain = (): Material => {
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), c = attribute('color', 'vec4') as N, r = c.r.mul(c.r), hall = step(0.93, r), q = uv() as N, storey = q.y.div(4.2).add(8), k = floor(storey), v = fract(storey).mul(4.2), col = floor(q.x.div(1.3)), px = (fwidth(q.y) as N).max(0.0001), at = (y: number, w: number): N => smoothstep(px.mul(-0.7), px.mul(0.7), float(w / 2).sub(abs(v.sub(y))));
    const frame = max(line(q.x, 1.3, 0.055), max(max(at(0, 0.09), at(4.2, 0.09)), max(at(1.05, 0.055), at(3.2, 0.055)))).clamp(0, 1), cell = vec2(col.add(r.mul(37)), k.mul(3).add(step(1.05, v)).add(step(3.2, v))), room = fract(floor(col.div(2)).mul(0.618).add(k.mul(0.271)).add(r.mul(17.3))), on = max(step(room, 0.36), hall), spandrel = step(3.2, v);
    m.colorNode = mix(mix(vec3(0.016, 0.034, 0.046), vec3(0.03, 0.06, 0.066), spandrel), vec3(0.06, 0.066, 0.072), frame); m.roughnessNode = mix(float(0.045), float(0.45), frame); m.normalNode = lift(wobble(cell, r).mul(0.028).mul(frame.oneMinus()));
    const tube = smoothstep(0.02, 0.1, abs(fract(v.mul(0.5)).sub(0.86))).oneMinus().mul(0.8); m.emissiveNode = mix(vec3(0.86, 0.95, 1), vec3(1, 0.95, 0.78), step(0.6, fract(room.mul(7.7)))).mul(on).mul(night).mul(mix(float(0.2), float(0.05), spandrel).add(tube.mul(spandrel.oneMinus()))).mul(fract(room.mul(43.1)).mul(0.6).add(0.4)).mul(mix(float(1), float(1.5), hall)).mul(frame.oneMinus()).add(vec3(0.02, 0.028, 0.03).mul(night.oneMinus()).mul(frame.oneMinus())); return m;
  };
  const clearPane = (): Material => { const m = new MeshStandardNodeMaterial({ metalness: 0, transparent: true, depthWrite: false, side: DoubleSide }), t = tint(), v = (cameraPosition as N).sub(positionWorld).normalize(), f = float(1).sub(abs(dot(normalWorld, v)) as N).pow(4); m.colorNode = t.rgb.mul(0.1); m.roughnessNode = float(0.04); m.opacityNode = mix(float(0.17), float(0.8), f); return m; };
  const outside = (slot: string): Material => kept('out/' + slot, () => {
    const q = uv() as N, w = positionWorld as N;
    switch (slot) {
      case 'ashlar': return stone('ashlar', 1.0, 0.95);
      case 'strata': return stone('strata', 1.3, 0.9);
      case 'dressed': return stone('dressed', 0.98, 0.75);
      case 'blocks': return stone('dressed', 1.02, 1, 1.7, 'ashlar');
      case 'fascia': { const m = stone('dressed', 1.04, 0.5) as MeshStandardNodeMaterial; m.colorNode = (m.colorNode as N).mul(max(line(q.x, 1.25, 0.03), line(q.y.add(0.35), 1.0, 0.025)).mul(0.5).oneMinus()); return m; }
      case 'paving': return plain(0.85, 0, (t) => (tiled('dressed', 'c', 0.5) as N).rgb.mul(t.rgb).mul(1.3));
      case 'panelStone': return plain(0.82, 0, (t) => (tiled('dressed', 'c') as N).rgb.mul(t.rgb).mul(1.6));
      case 'deck': return plain(0.8, 0, (t) => (tiled('plank', 'c') as N).rgb.mul(t.rgb).mul(1.7).mul((mx_noise_float(w.mul(0.4)) as N).mul(0.16).add(1)));
      case 'rust': return plain(0.5, 0, (t) => t.rgb.mul((mx_noise_float(w.mul(vec3(1.1, 9, 1.1))) as N).mul(0.13).add(1)).mul(max(line(q.y, 1.52, 0.02), line(q.x.add(0.65), 1.3, 0.02)).mul(0.6).oneMinus()));
      case 'soffitPanel': return plain(0.6, 0, (t) => t.rgb.mul(max(line(q.x, 1.2, 0.025), line(q.y, 1.2, 0.025)).mul(0.55).oneMinus()), false);
      case 'soffit': return plain(0.7, 0, (t) => t.rgb.mul(mix(float(1), float(0.22), line(q.x, 0.42, 0.17))), false);
      case 'slats': return plain(0.45, 0.2, (t) => t.rgb.mul(mix(float(1.2), float(0.25), line(q.x, 0.11, 0.035))), false);
      case 'coffer': return plain(0.7, 0, (t) => t.rgb.mul(max(line(q.x, 0.62, 0.12), line(q.y, 0.62, 0.12)).mul(0.24).oneMinus()), false);
      case 'glass': return glass();
      case 'band': return band();
      case 'curtain': return curtain();
      case 'clear': return clearPane();
      case 'metal': return plain(0.4, 0.15);
      case 'panel': return plain(0.6, 0);
      case 'stoneDark': return plain(0.28, 0);
      case 'roof': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.92 }), n = (mx_noise_float(w.mul(0.7)) as N).mul(0.06).add(0.3); m.colorNode = vec3(n, n, n.mul(0.97)); return m; }
      case 'roofMetal': { const m = new MeshStandardNodeMaterial({ metalness: 0.25, roughness: 0.5 }), n = (mx_noise_float(w.mul(0.5)) as N).mul(0.08).add(1); m.colorNode = vec3(0.105, 0.108, 0.115).mul(n).mul(line(q.x, 0.46, 0.05).mul(0.75).add(1)); return m; }
      case 'hedge': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.95 }), n = (mx_noise_float(w.mul(9)) as N).mul(0.5).add(0.5), k = (mx_noise_float(w.mul(31)) as N).mul(0.5).add(0.5); m.colorNode = tint().rgb.mul(n.mul(0.9).add(k.mul(0.9)).add(0.25)); return m; }
      case 'needles': {
        // Tuft seen from its tip: spokes of uneven length.
        const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.9, side: DoubleSide }), p = q.sub(0.5).mul(2) as N, r = p.length() as N, a = (atan(p.y, p.x) as N).div(2 * Math.PI).add(0.5).mul(34), k = floor(a), long = fract(k.mul(0.618).add(tint().rgb.x.mul(91))).mul(0.5).add(0.5);
        m.opacityNode = smoothstep(0.5, 0.36, abs(fract(a).sub(0.5)).add(r.mul(0.22))).mul(step(r, long)).max(step(r, 0.16)); m.alphaTest = 0.4; m.colorNode = tint().rgb.mul(r.mul(0.9).add(0.55)); return m;
      }
      case 'grass': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.96 }), n = (mx_noise_float(w.mul(1.3)) as N).mul(0.5).add(0.5), k = (mx_noise_float(w.mul(17)) as N).mul(0.5).add(0.5); m.colorNode = mix(vec3(0.075, 0.1, 0.035), vec3(0.16, 0.14, 0.065), n).mul(k.mul(0.7).add(0.6)); return m; }
      case 'water': return plain(0.12, 0, (t) => t.rgb.mul((mx_noise_float(w.mul(6)) as N).mul(0.2).add(1)), false);
      case 'lamp': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.5 }), t = tint(); m.colorNode = t.rgb.mul(0.7); m.emissiveNode = t.rgb.mul(mix(float(0.12), float(3.2), night)); return m; }
      case 'decal': { const m = new MeshStandardNodeMaterial({ metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), t = texture(map('signs_c'), uv()) as N; m.colorNode = t.rgb; m.opacityNode = t.a; m.roughnessNode = float(0.5); m.emissiveNode = t.rgb.mul(night).mul(0.5); return m; }
      default: throw new Error('biz_inchon model asks for unknown surface "' + slot + '"');
    }
  });
  /** Beyond 170 m: three plain surfaces without pictures. */
  const far = (slot: string): Material => kept('far/' + slot, () => {
    const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.88 });
    if (slot === 'glass') { const r = (attribute('color', 'vec4') as N).r, s = r.mul(r), k = floor((positionLocal as N).y.div(3.8)), on = max(step(fract(s.mul(41.7).add(k.mul(0.37))), 0.42), step(0.93, s)); m.colorNode = vec3(0.03, 0.055, 0.066); m.roughnessNode = float(0.12); m.emissiveNode = vec3(1, 0.93, 0.76).mul(on).mul(night).mul(0.5).add(vec3(0.03, 0.036, 0.036).mul(night.oneMinus())); return m; }
    if (slot === 'roof') { m.colorNode = vec3(0.17, 0.172, 0.175); return m; }
    if (slot !== 'stone') throw new Error('biz_inchon far model asks for unknown surface "' + slot + '"');
    const t = tint(), c = vec3(0.45, 0.445, 0.425).mul(t.rgb).mul((mx_noise_float((positionWorld as N).mul(0.16)) as N).mul(0.06).add(1)); m.colorNode = c.mul(mix(float(1), float(0.6), night)); m.emissiveNode = c.mul(FLOOD).mul(flood()).mul(t.a); return m;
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
      const inBox = (b: number[]): N => step(b[0]! - 0.3, p.x).mul(step(p.x, b[1]! + 0.3)).mul(step(b[2]! - 0.3, p.y)).mul(step(p.y, b[3]! + 0.3)).mul(step(b[4]! - 0.3, p.z)).mul(step(p.z, b[5]! + 0.3)).greaterThan(0.5), last = site.probes.length - 1;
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
    const letters = (): N => { m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; const c = texture(map('signs_c'), uv()) as N; m.opacityNode = c.a; return c.rgb; };
    switch (slot) {
      case 'matte': {
        // Light grain keeps large plain faces from looking like plastic. From 0.6 to 0.8 the polish means bare metal.
        const grain = (mx_noise_float((positionWorld as N).mul(26)) as N).mul(0.025).add(1), metal = smoothstep(0.64, 0.68, t.a).mul(smoothstep(0.84, 0.81, t.a)), body = t.rgb.mul(grain);
        m.colorNode = finish(mix(polished(body, t.a), mirror(t.a.oneMinus().mul(0.09).add(0.006)).mul(t.rgb).mul(1.35).add(t.rgb.mul(e).mul(0.28)), metal)); return m;
      }
      case 'emperador': case 'speckle': case 'tile': case 'plank': case 'brick': case 'beige': m.colorNode = finish(polished((tiled(slot, 'c') as N).rgb.mul(t.rgb), t.a)); return m;
      case 'glow': { const c = attribute('color', 'vec4') as N; m.colorNode = finish(c.rgb.mul(c.rgb).mul(SHINE).mul(mix(max(day, 0.012), float(1), c.a))); return m; }
      case 'sign': m.side = DoubleSide; m.colorNode = finish((texture(map('signs_c'), uv()) as N).rgb.mul(e)); return m;
      case 'polished': m.colorNode = finish(polished((texture(map('signs_c'), uv()) as N).rgb, float(0.8))); return m;
      case 'lit': m.colorNode = finish((texture(map('signs_c'), uv()) as N).rgb.mul(1.25)); return m;
      case 'decal': m.colorNode = finish(letters().mul(max(lit, vec3(0.12)))); return m;
      case 'gold': { const c = letters(); m.colorNode = finish(c.mul(max(lit, vec3(0.1))).mul(0.75).add(mirror(float(0.08)).mul(c).mul(0.8))); return m; }
      case 'glassIn': { m.transparent = true; m.depthWrite = false; m.side = DoubleSide; const f = float(0.05).add(float(0.95).mul(float(1).sub(abs(dot(nw, v)) as N).pow(5))), a = f.mul(0.8).add(0.1).clamp(0, 0.9); m.colorNode = finish(t.rgb.mul(e).mul(0.1).add(mirror(float(0.006)).mul(f)).div(a)); m.opacityNode = a; return m; }
      default: throw new Error('biz_inchon rooms ask for unknown surface "' + slot + '"');
    }
  });

  return {
    outside, far, room,
    async prepareStone(): Promise<void> { await Promise.all(STONE.map(load)); },
    async prepareRooms(site: LandmarkSite): Promise<void> {
      const id = 'biz_inchon.' + site.id + '.light_', [lamp, sun] = await Promise.all([assets.load<Texture>(id + 'lamp_mask'), assets.load<Texture>(id + 'day_mask'), ...ROOMS.map(load)]) as [Texture, Texture];
      // Read without smaller copies, otherwise neighbouring islands of the map bleed into each other.
      for (const t of [lamp, sun]) { t.flipY = false; t.colorSpace = NoColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true; }
      rooms.set(site.id, { site, lamp, day: sun });
    },
    dropRooms(id: string): void {
      const r = rooms.get(id); if (!r) return;
      // The materials stay, and the pictures come back into the same objects: making them anew cost ten milliseconds each whenever a player came back.
      for (const [t, n] of [[r.lamp, 'lamp'], [r.day, 'day']] as const) { t.dispose(); assets.release('biz_inchon.' + id + '.light_' + n + '_mask'); } rooms.delete(id);
    },
    update(env: EnvironmentPort, player: Readonly<Vec3> | null): void { night.value = env.night; wet.value = env.wetness; day.value = Math.max(0, 1 - env.night) * (1 - 0.35 * env.rain); if (player) feet.value.set(player.x, player.y, player.z); else feet.value.y = -999; },
    dispose(): void { for (const id of [...rooms.keys()]) this.dropRooms(id); for (const m of cache.values()) m.dispose(); for (const [n, t] of maps) { t.dispose(); assets.release('biz_inchon.shared.' + n); } cache.clear(); maps.clear(); },
  };
}
export type Materials = ReturnType<typeof createMaterials>;

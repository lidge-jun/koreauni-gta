import { DoubleSide, FrontSide, LinearFilter, MeshBasicNodeMaterial, MeshStandardNodeMaterial, NoColorSpace, RepeatWrapping, SRGBColorSpace, Vector3 } from 'three/webgpu';
import type { Material, MeshStandardMaterial, Texture } from 'three/webgpu';
import { abs, asin, atan, attribute, cameraPosition, dot, exp, float, floor, fract, materialColor, materialRoughness, max, min, mix, mx_noise_float, normalMap, normalWorld, normalWorldGeometry, positionLocal, positionWorld, reflect, select, sin, smoothstep, sqrt, step, texture, toneMappingExposure, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { AssetPort } from '../../contracts/assets.ts';
import type { EnvironmentPort } from '../../contracts/environment.ts';
import type { Vec3 } from '../../contracts/math.ts';
import type { DistrictSite, LightInfo, Probe } from './types.ts';

/** three's node types reject most mixed operators, so node expressions in this file are untyped, as in places/medice. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
/** Size of one repeat of each picture, metres. Same numbers as TILE in textures.py. */
const TILE = { panel: 2.4, rock: 2.4, terra: 1.2, paver: 2.4, terrazzo: 2.4, oak: 2.4 } as const;
type Picture = keyof typeof TILE;
const PICTURES: readonly string[] = ['panel_c', 'panel_n', 'rock_c', 'rock_n', 'terra_c', 'terra_n', 'paver_c', 'paver_n', 'terrazzo_c', 'oak_c', 'signs_c', 'leaves_c'];
/** Brightness of a shining face with full colour. */
const SHINE = 3, ID = 'hospital_district.shared.';

/**
 * Surfaces of the district. Outside: lit by the renderer; the fourth number of a vertex colour is the share of lamp light after dark.
 * Inside: every face carries its light in a baked map, lamps and daylight apart, and polished faces mirror a baked panorama of their room.
 */
export function createMaterials(assets: AssetPort) {
  const night = uniform(0), wet = uniform(0), day = uniform(1), clock = uniform(0), feet = uniform(new Vector3(0, -999, 0)), cache = new Map<string, Material>(), maps = new Map<string, Texture>(), rooms = new Map<string, { lamp: Texture; day: Texture }>();
  const load = async (name: string): Promise<void> => {
    if (maps.has(name)) return; const t = await assets.load<Texture>(ID + name); if (maps.has(name)) return;
    t.flipY = false; t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; t.colorSpace = name.endsWith('_n') ? NoColorSpace : SRGBColorSpace; t.needsUpdate = true; maps.set(name, t);
  };
  const map = (name: string): Texture => { const t = maps.get(name); if (!t) throw new Error('hospital_district picture ' + name + ' is not loaded'); return t; };
  const tint = (): N => { const c = attribute('color', 'vec4') as N; return { rgb: c.rgb.mul(c.rgb), a: c.a }; };
  /** Pictures are stored with their upper edge first, surfaces count upwards. */
  const tiled = (name: Picture, part: 'c' | 'n', scale = 1, at: N = uv()): N => { const p = at.div(TILE[name] * scale); return texture(map(name + '_' + part), vec2(p.x, p.y.negate()) as N); };
  const kept = (key: string, make: () => Material): Material => { let m = cache.get(key); if (!m) { m = make(); m.name = 'hospital_district/' + key; cache.set(key, m); } return m; };

  // ---- outside

  const PORCH = vec3(1.0, 0.86, 0.66), dim = (): N => mix(float(1), float(0.72), night);
  /** Stone, tiles and paving: picture times tint, rain marks, a darker top. */
  const masonry = (name: 'panel' | 'rock' | 'terra' | 'paver', bump: number, rough: number, gain = 1): MeshStandardNodeMaterial => {
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), c = (tiled(name, 'c') as N).rgb, n = tiled(name, 'n') as N, p = positionWorld as N, t = tint(), g = normalWorldGeometry as N, top = smoothstep(0.55, 0.95, g.y);
    const big = (mx_noise_float(p.mul(0.17)) as N).mul(0.5).add(0.5), run = (mx_noise_float(vec3(p.x.mul(1.6), p.y.mul(0.13), p.z.mul(1.6))) as N).mul(0.5).add(0.5), dirt = run.mul(run).mul(name === 'paver' ? 0 : 0.1).add(big.mul(0.09)).clamp(0, 0.35);
    const body = c.mul(t.rgb).mul(mix(vec3(1), vec3(0.58, 0.56, 0.52), dirt)).mul(gain).toVar(), damp = wet.mul(top.mul(0.65).add(run.mul(0.35)));
    m.colorNode = body.mul(mix(float(1), float(0.6), damp)); m.roughnessNode = mix(float(rough), float(0.3), damp);
    const s = n.xy.mul(2).sub(1).mul(bump); m.normalNode = normalMap(vec3(s.x, s.y, sqrt(max(float(1).sub(dot(s, s)), 0.05))).mul(0.5).add(0.5) as N);
    m.emissiveNode = body.mul(PORCH).mul(t.a).mul(night).mul(0.55); return m;
  };
  /** Plain faces: albedo from the vertex colour, plus their share of lamp light. */
  const plain = (rough: number, metal: number): MeshStandardNodeMaterial => { const m = new MeshStandardNodeMaterial({ metalness: metal }), t = tint(), c = t.rgb.toVar(), damp = wet.mul(smoothstep(0.5, 0.95, (normalWorldGeometry as N).y)); m.colorNode = c.mul(mix(float(1), float(0.66), damp)); m.roughnessNode = mix(float(rough), float(0.24), damp); m.emissiveNode = c.mul(PORCH).mul(t.a).mul(night).mul(0.62); return m; };
  /** Windows of rooms nobody can enter. Red holds a number that tells them apart; above 0.94 the room behind is always lit. */
  const glass = (): Material => {
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), c = attribute('color', 'vec4') as N, r = c.r.mul(c.r), hall = step(0.94, r), on = max(step(fract(r.mul(41.7)), 0.42), hall), tone = mix(vec3(1, 0.84, 0.6), vec3(0.9, 0.96, 1), step(0.45, fract(r.mul(97.3)))), blind = step(0.6, fract(r.mul(23.1))).mul(smoothstep(0.42, 0.43, fract((uv() as N).y.div(4.1))));
    const wob = (mx_noise_float((positionWorld as N).mul(0.9)) as N).mul(0.012);
    m.colorNode = mix(vec3(0.02, 0.032, 0.045), vec3(0.32, 0.32, 0.3), blind.mul(0.5)); m.roughnessNode = float(0.06); m.normalNode = normalMap(vec3(wob, wob.negate(), 1).normalize().mul(0.5).add(0.5) as N);
    m.emissiveNode = tone.mul(on).mul(night).mul(mix(fract(r.mul(57.3)).mul(0.4).add(0.3), float(0.9), hall)).add(vec3(0.035, 0.042, 0.05).mul(night.oneMinus()).mul(on.mul(0.6).add(0.4))); return m;
  };
  /** Curtain walls: green-blue panes, each tilted by a hair. Alpha tells the panes apart. */
  const curtain = (lit: boolean): Material => {
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), t = tint(), r = t.a, a = fract(r.mul(13.7)), b = fract(r.mul(37.9)), on = step(b, 0.46);
    m.colorNode = vec3(0.045, 0.085, 0.1).mul(t.rgb).mul(a.mul(0.5).add(0.75)); m.roughnessNode = float(0.045); m.normalNode = normalMap(vec3(a.sub(0.5).mul(0.02), b.sub(0.5).mul(0.02), 1).normalize().mul(0.5).add(0.5) as N);
    m.emissiveNode = mix(vec3(1, 0.88, 0.68), vec3(0.86, 0.95, 1), a).mul(lit ? on : a.mul(0.5).add(0.5)).mul(night).mul(lit ? 0.42 : 0.07).add(vec3(0.03, 0.045, 0.05).mul(night.oneMinus())); return m;
  };
  const clearPane = (): Material => { const m = new MeshStandardNodeMaterial({ metalness: 0, transparent: true, depthWrite: false, side: DoubleSide }), t = tint(), v = (cameraPosition as N).sub(positionWorld).normalize(), f = float(1).sub(abs(dot(normalWorld, v)) as N).pow(4); m.colorNode = t.rgb.mul(0.08); m.roughnessNode = float(0.04); m.opacityNode = mix(float(0.1), float(0.7), f); return m; };
  /** Lettering from the sheet of signs. */
  const board = (glow: number, by: number, cut: boolean): MeshStandardNodeMaterial => { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.45, side: DoubleSide }), c = texture(map('signs_c'), uv()) as N; m.colorNode = c.rgb.mul(0.9); m.emissiveNode = c.rgb.mul(mix(float(by), float(glow), night)); if (cut) { m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; m.opacityNode = c.a; } return m; };
  const outside = (slot: string): Material => kept('out/' + slot, () => {
    switch (slot) {
      case 'panel': return masonry('panel', 0.9, 0.78);
      case 'dressed': return masonry('panel', 0.9, 0.86, 0.62);
      case 'rock': return masonry('rock', 1, 0.92);
      case 'terra': return masonry('terra', 1, 0.75);
      case 'paver': return masonry('paver', 0.8, 0.85);
      case 'glass': return glass();
      case 'curtain': return curtain(true);
      // The curved front of the hall is one tall room behind, so no single pane is lit.
      case 'skin': return curtain(false);
      case 'clear': return clearPane();
      // Inner side of the curved skin: seen only from the hall, so that the sky shows through.
      case 'pane': { const m = clearPane(); m.side = FrontSide; return m; }
      case 'metal': return plain(0.38, 0.12);
      case 'plain': return plain(0.7, 0);
      case 'stone': return plain(0.85, 0);
      case 'roof': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.93 }), n = (mx_noise_float((positionWorld as N).mul(0.7)) as N).mul(0.06).add(0.3); m.colorNode = vec3(n, n, n.mul(0.97)); return m; }
      case 'lamp': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.5 }), t = tint(); m.colorNode = t.rgb.mul(0.7); m.emissiveNode = t.rgb.mul(mix(float(0.1), float(3.4), night)); return m; }
      case 'leaf': {
        const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.8, side: DoubleSide, alphaTest: 0.45 }), c = texture(map('leaves_c'), uv()) as N, t = tint(), p = positionWorld as N;
        m.colorNode = c.rgb.mul(t.rgb).mul((mx_noise_float(p.mul(0.8)) as N).mul(0.16).add(1.06)); m.opacityNode = c.a; m.emissiveNode = c.rgb.mul(t.rgb).mul(vec3(0.05, 0.055, 0.03)).mul(night.oneMinus());
        m.positionNode = (positionLocal as N).add(vec3(sin(clock.mul(1.3).add(p.x.mul(0.7)).add(p.y)), 0, sin(clock.mul(1.1).add(p.z.mul(0.8)))).mul(0.018)); return m;
      }
      case 'sign': return board(0.08, 0, false);
      case 'lit': return board(1.9, 0.32, false);
      case 'letters': return board(1.5, 0.02, true);
      case 'decal': return board(0.04, 0, true);
      // Green cross of a pharmacy: light runs outwards in rings.
      case 'pulse': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.4, side: DoubleSide }), t = tint(), q = uv() as N, ring = sin(q.length().mul(11).sub(clock.mul(3.4))).mul(0.5).add(0.5); m.colorNode = t.rgb.mul(0.4); m.emissiveNode = t.rgb.mul(ring.mul(0.75).add(0.35)).mul(mix(float(0.9), float(2.6), night)); return m; }
      default: throw new Error('hospital_district model asks for unknown surface "' + slot + '"');
    }
  });
  /** The same surface laid on the terrain, drawn over what the city put there. */
  const laid = (slot: string): Material => kept('laid/' + slot, () => { const m = slot === 'decal' ? board(0.05, 0, true) : masonry(slot as 'paver', 0.8, 0.85); m.polygonOffset = true; m.polygonOffsetFactor = slot === 'decal' ? -3 : -1; m.polygonOffsetUnits = slot === 'decal' ? -3 : -1; m.emissiveNode = null; return m; });

  // ---- inside

  const room = (site: DistrictSite, slot: string): Material => kept('in/' + site.id + '/' + slot, () => {
    const own = rooms.get(site.id); if (!own) throw new Error('the light of ' + site.id + ' is not loaded');
    const size = site.light as LightInfo, m = new MeshBasicNodeMaterial(); m.fog = false;
    const finish = (c: N): N => c.div(toneMappingExposure), t = tint(), v = (positionWorld as N).sub(cameraPosition).normalize(), nw = normalWorld as N, daylight = vec3(0.97, 0.99, 1.02).mul(day).mul(0.68), lamps = vec3(1).mul(mix(float(0.8), float(1.15), night));
    const read = (at: N): N => { const a = (texture(own.lamp, at) as N).rgb, b = (texture(own.day, at) as N).rgb; return a.mul(a).mul(lamps).add(daylight.mul(b.mul(b))).mul(size.range); };
    const lit = read(uv(1)).toVar();
    // Soft dark patch under the feet of the player.
    const off = (positionWorld as N).sub(feet), shade = exp(dot(off.xz, off.xz).mul(-7)).mul(exp(abs(off.y).mul(-5))).mul(0.5).mul(smoothstep(0.5, 0.9, (normalWorldGeometry as N).y)).oneMinus(), e = lit.mul(shade);
    /** Light a mirror at this point would show: the panorama of the room, moved to where the ray meets its walls. */
    const mirror = (blur: N): N => {
      const cos = Math.cos(site.yaw), sn = Math.sin(site.yaw), w = reflect(v, nw) as N, d = vec3(w.x.mul(cos).sub(w.z.mul(sn)), w.y, w.x.mul(sn).add(w.z.mul(cos))).toVar(), p = positionLocal as N, last = site.probes.length - 1;
      const inBox = (b: readonly number[]): N => step(b[0]! - 0.2, p.x).mul(step(p.x, b[1]! + 0.2)).mul(step(b[2]! - 0.3, p.y)).mul(step(p.y, b[3]! + 0.3)).mul(step(b[4]! - 0.2, p.z)).mul(step(p.z, b[5]! + 0.2)).greaterThan(0.5);
      // The first probe is the whole room; a later one wins where its box holds the point.
      const choose = (f: (q: Probe, i: number) => N): N => { let out = f(site.probes[0]!, 0); for (let i = 1; i <= last; i++) out = select(inBox(site.probes[i]!.box), f(site.probes[i]!, i), out); return out; };
      const lo = choose((q) => vec3(q.box[0]!, q.box[2]!, q.box[4]!)), hi = choose((q) => vec3(q.box[1]!, q.box[3]!, q.box[5]!)), at = choose((q) => vec3(q.at[0]!, q.at[1]!, q.at[2]!)), row = choose((_, i) => float(i));
      const safe = d.add(vec3(1e-5)), far3 = max(lo.sub(p).div(safe), hi.sub(p).div(safe)) as N, way = max(min(min(far3.x, far3.y), far3.z), 0), q = p.add(d.mul(way)).sub(at).normalize().toVar();
      const [pw, ph] = [size.probe[0]!, size.probe[1]!], a = fract((atan(q.x, q.z) as N).div(2 * Math.PI)), b = float(0.5).sub((asin(q.y.clamp(-0.999, 0.999)) as N).div(Math.PI)); let sum: N = vec3(0);
      for (const [x, y] of [[-1, -0.4], [0.4, -1], [1, 0.4], [-0.4, 1]] as const) { const X = fract(a.add(blur.mul(x * 0.5))).mul(pw - 1).add(0.5).div(size.width), Y = b.add(blur.mul(y)).clamp(0.004, 0.996).mul(ph).add(row.mul(ph)).add(size.lightHeight).div(size.height); sum = sum.add(read(vec2(X, Y))); }
      return sum.mul(0.25);
    };
    const facing = max(dot(nw, v).negate(), 0.02) as N, fresnel = float(0.045).add(float(0.955).mul(float(1).sub(facing).pow(5)));
    /** Dull ground plus a polished layer. gloss 0 to 1. */
    const polished = (albedo: N, gloss: N): N => albedo.mul(e).add(mirror(gloss.oneMinus().mul(0.05).add(0.004)).mul(fresnel).mul(gloss).mul(shade));
    const sheet = (): N => texture(map('signs_c'), uv()) as N;
    switch (slot) {
      case 'matte': {
        // Light grain keeps large plain faces from looking like plastic. Above 0.55 the polish means bare metal.
        const grain = (mx_noise_float((positionWorld as N).mul(26)) as N).mul(0.025).add(1), metal = smoothstep(0.54, 0.6, t.a), body = t.rgb.mul(grain);
        m.colorNode = finish(mix(polished(body, t.a), mirror(t.a.oneMinus().mul(0.09).add(0.006)).mul(t.rgb).mul(1.3).add(t.rgb.mul(e).mul(0.3)), metal)); return m;
      }
      case 'terrazzo': case 'oak': case 'panel': m.colorNode = finish(polished((tiled(slot, 'c') as N).rgb.mul(t.rgb), t.a)); return m;
      case 'glow': m.colorNode = finish(t.rgb.mul(SHINE).mul(t.a)); return m;
      case 'sign': m.colorNode = finish(sheet().rgb.mul(e)); return m;
      case 'lit': { const c = sheet(); m.colorNode = finish(c.rgb.mul(1.15)); m.alphaTest = 0.4; m.opacityNode = c.a; return m; }
      case 'decal': { const c = sheet(); m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; m.colorNode = finish(c.rgb.mul(max(lit, vec3(0.12)))); m.opacityNode = c.a; return m; }
      case 'leaf': { const c = texture(map('leaves_c'), uv()) as N; m.side = DoubleSide; m.alphaTest = 0.45; m.opacityNode = c.a; m.colorNode = finish(c.rgb.mul(t.rgb).mul(lit.mul(1.7).add(0.06))); return m; }
      case 'glassIn': { m.transparent = true; m.depthWrite = false; m.side = DoubleSide; const f = float(0.05).add(float(0.95).mul(float(1).sub(abs(dot(nw, v)) as N).pow(5))), a = f.mul(0.8).add(0.07).clamp(0, 0.9); m.colorNode = finish(t.rgb.mul(e).mul(0.08).add(mirror(float(0.006)).mul(f)).div(a)); m.opacityNode = a; return m; }
      default: throw new Error('hospital_district rooms ask for unknown surface "' + slot + '"');
    }
  });
  const light = (id: string, kind: string): string => 'hospital_district.' + id + '.light_' + kind;
  const scans = new Set<MeshStandardNodeMaterial>();
  /** A Tripo model with its own KTX2 textures, fitted into the district's weather and night lighting. */
  const scan = (from: MeshStandardMaterial): MeshStandardNodeMaterial => {
    const m = new MeshStandardNodeMaterial({ color: from.color, roughness: from.roughness, metalness: from.metalness });
    m.name = 'hospital_district/scan/' + from.name;
    m.map = from.map; m.normalMap = from.normalMap; m.normalScale.copy(from.normalScale); m.roughnessMap = from.roughnessMap; m.metalnessMap = from.metalnessMap; m.aoMap = from.aoMap;
    for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 8;
    const share = wet.mul(smoothstep(-0.2, 0.8, (normalWorldGeometry as N).y).mul(0.7).add(0.3)) as N, c = materialColor as N, peak = max(max(c.r, c.g), c.b) as N;
    m.colorNode = c.mul(mix(float(1), float(0.8), share)); m.roughnessNode = mix(materialRoughness as N, float(0.22), share.mul(0.75));
    m.emissiveNode = c.mul(smoothstep(0.55, 0.95, peak)).mul(night).mul(0.55);
    scans.add(m); return m;
  };
  const dropScan = (m: MeshStandardNodeMaterial): void => { scans.delete(m); m.dispose(); };

  return {
    outside, laid, room, scan, dropScan,
    async prepare(): Promise<void> { await Promise.all(PICTURES.map(load)); },
    async prepareRoom(site: DistrictSite): Promise<void> {
      const [lamp, sun] = await Promise.all([assets.load<Texture>(light(site.id, 'lamp')), assets.load<Texture>(light(site.id, 'day'))]);
      // Read without smaller copies, otherwise neighbouring islands of the map bleed into each other.
      for (const t of [lamp, sun]) { t.flipY = false; t.colorSpace = NoColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true; }
      rooms.set(site.id, { lamp, day: sun });
    },
    /** The materials stay, and the pictures come back into the same objects. */
    dropRoom(id: string): void { const r = rooms.get(id); if (!r) return; r.lamp.dispose(); r.day.dispose(); assets.release(light(id, 'lamp')); assets.release(light(id, 'day')); rooms.delete(id); },
    update(env: EnvironmentPort, player: Readonly<Vec3> | null, dt: number): void { night.value = env.night; wet.value = env.wetness; clock.value = (clock.value + dt) % 3600; day.value = Math.max(0, 1 - env.night) * (1 - 0.35 * env.rain); if (player) feet.value.set(player.x, player.y, player.z); else feet.value.y = -999; },
    dispose(): void { for (const id of [...rooms.keys()]) this.dropRoom(id); for (const m of scans) m.dispose(); scans.clear(); for (const m of cache.values()) m.dispose(); for (const [n, t] of maps) { t.dispose(); assets.release(ID + n); } cache.clear(); maps.clear(); },
  };
}
export type Materials = ReturnType<typeof createMaterials>;

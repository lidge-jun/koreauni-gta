import { DoubleSide, LinearFilter, MeshBasicNodeMaterial, MeshStandardNodeMaterial, NoColorSpace, RepeatWrapping, SRGBColorSpace, Vector3 } from 'three/webgpu';
import type { Material, Texture } from 'three/webgpu';
import { abs, attribute, cameraPosition, dot, exp, float, floor, fract, fwidth, max, mix, mx_noise_float, normalMap, normalWorld, normalWorldGeometry, positionLocal, positionWorld, smoothstep, sqrt, step, texture, toneMappingExposure, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { AssetPort } from '../../contracts/assets.ts';
import type { EnvironmentPort } from '../../contracts/environment.ts';
import type { Vec3 } from '../../contracts/math.ts';

/** three's node types reject most mixed operators, so node expressions in this file are untyped, as in places/medice. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
/** Metres one repeat of each picture covers. Same numbers as TILES in textures.mjs. */
const TILE = { ashlar: 3.6, dressed: 2.4, tile: 2.4, wood: 2.4, rubble: 3.2, block: 3.6, zinc: 4.8, paving: 2.4 } as const;
type Picture = keyof typeof TILE;
/** Surfaces with a slope map: strength of the slopes, roughness, brightness of the picture, share of the dirt that rain leaves. */
const STONE: Partial<Record<Picture, readonly [number, number, number, number]>> = { ashlar: [0.95, 0.88, 1.3, 1], dressed: [0.8, 0.8, 1.22, 0.8], rubble: [0.95, 0.9, 1.3, 1], block: [0.8, 0.84, 1.2, 0.9], paving: [0.6, 0.86, 1.1, 0.4], zinc: [0.7, 0.42, 1.25, 0.2] };
const PICTURES = [...Object.keys(STONE).flatMap((n) => [n + '_c', n + '_n']), 'tile_c', 'wood_c', 'signs_c'];
/** Brightness of a shining face with full colour. Same number as LAMP and DAY in parts.mjs. */
const SHINE = 3;

/** Surfaces of the gates, the walls and the law library. Outside the renderer lights them; the rooms carry a baked map with lamps and daylight apart. */
export async function createGateMaterials(assets: AssetPort) {
  const night = uniform(0), wet = uniform(0), day = uniform(1), feet = uniform(new Vector3(0, -999, 0)), cache = new Map<string, Material>(), maps = new Map<string, Texture>(); let rooms: { name: string; range: number; lamp: Texture; day: Texture } | null = null;
  await Promise.all(PICTURES.map(async (n) => { const t = await assets.load<Texture>('campus_gates.shared.' + n); t.flipY = false; t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; t.colorSpace = n.endsWith('_n') ? NoColorSpace : SRGBColorSpace; t.needsUpdate = true; maps.set(n, t); }));
  const map = (n: string): Texture => maps.get(n)!, tint = (): N => { const c = attribute('color', 'vec4') as N; return { rgb: c.rgb.mul(c.rgb), a: c.a }; };
  /** Pictures are stored with their upper edge first, surfaces count upwards. */
  const tiled = (n: Picture, part: 'c' | 'n'): N => { const p = (uv() as N).div(TILE[n]); return texture(map(n + '_' + part), vec2(p.x, p.y.negate()) as N); };
  const kept = (key: string, make: () => Material): Material => { let m = cache.get(key); if (!m) { m = make(); m.name = 'campus_gates/' + key; cache.set(key, m); } return m; };
  const LAMPS = vec3(1.0, 0.76, 0.48);
  /** Street lamps reach the lower part of what stands beside the road. */
  const glowing = (): N => { const y = max((positionLocal as N).y, 0), patch = (mx_noise_float((positionWorld as N).mul(vec3(0.16, 0.05, 0.16))) as N).mul(0.35).add(0.75); return exp(y.mul(-0.3)).mul(0.075).add(0.02).mul(patch).mul(night); };

  const stone = (n: Picture): Material => {
    const [bump, rough, bright, dirty] = STONE[n]!, m = new MeshStandardNodeMaterial({ metalness: n === 'zinc' ? 0.35 : 0 }), c = (tiled(n, 'c') as N).rgb, s = tiled(n, 'n') as N, p = positionWorld as N, g = normalWorldGeometry as N;
    const big = (mx_noise_float(p.mul(0.16)) as N).mul(0.5).add(0.5), run = (mx_noise_float(vec3(p.x.mul(1.7), p.y.mul(0.14), p.z.mul(1.7))) as N).mul(0.5).add(0.5), top = smoothstep(0.55, 0.95, g.y), dirt = run.mul(run).mul(0.2).add(big.mul(0.12)).add(top.mul(n === 'paving' ? 0 : 0.2)).mul(dirty).clamp(0, 0.5);
    const body = c.mul(tint().rgb).mul(mix(vec3(1), vec3(0.52, 0.5, 0.46), dirt)).mul(bright).toVar(), damp = wet.mul(top.mul(0.6).add(run.mul(0.4))); m.colorNode = body.mul(mix(float(1), float(0.62), damp)); m.roughnessNode = mix(float(rough), float(rough * 0.5), damp);
    const k = s.xy.mul(2).sub(1).mul(bump); m.normalNode = normalMap(vec3(k.x, k.y, sqrt(max(float(1).sub(dot(k, k)), 0.05))).mul(0.5).add(0.5) as N); m.aoNode = smoothstep(0, 0.4, s.z).mul(0.4).add(0.6); m.emissiveNode = body.mul(LAMPS).mul(glowing()); return m;
  };
  const plain = (rough: number, metal = 0): MeshStandardNodeMaterial => { const m = new MeshStandardNodeMaterial({ metalness: metal, roughness: rough }), t = tint(); m.colorNode = t.rgb; m.emissiveNode = t.rgb.mul(LAMPS).mul(glowing()); return m; };
  /** Windows of rooms nobody can enter. Red holds a number that tells them apart; above 0.94 the light is always on after dark. */
  const glass = (curtain: boolean): Material => {
    const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.06 }), r = tint().rgb.r, q = uv() as N, bay = floor(q.x.div(curtain ? 2.9 : 1.25)), storey = floor(q.y.div(3.3)), pick = fract(r.mul(41.7).add(bay.mul(0.379)).add(storey.mul(0.713))), on = max(step(pick, 0.5), step(0.94, r)), wob = vec2(fract(bay.mul(0.37).add(r)), fract(bay.mul(0.83).add(storey.mul(0.29)))).sub(0.5).mul(0.02), up = fract(q.y.div(3.3)), band = curtain ? smoothstep(0.9, 0.92, up) : float(0);
    m.colorNode = mix(curtain ? vec3(0.03, 0.052, 0.056) : vec3(0.02, 0.03, 0.036), vec3(0.18, 0.25, 0.24), band); m.normalNode = normalMap(vec3(wob, 1).normalize().mul(0.5).add(0.5) as N);
    m.emissiveNode = mix(vec3(1, 0.84, 0.6), vec3(0.88, 0.95, 1), step(0.6, fract(r.mul(97.3).add(bay.mul(0.21))))).mul(on).mul(smoothstep(0.35, 1, up).mul(0.45).add(0.3)).mul(night).mul(0.8).mul(band.oneMinus()).add(vec3(0.045, 0.05, 0.048).mul(night.oneMinus()).mul(on.mul(0.6).add(0.4))); return m;
  };
  const letters = (): Material => { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.5, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), t = texture(map('signs_c'), uv()) as N; m.colorNode = t.rgb; m.opacityNode = t.a; m.emissiveNode = t.rgb.mul(night).mul(0.12); return m; };
  /** Bars, rails and mesh as a drawing on one face. Where single bars get finer than a pixel they turn into an even veil. alpha 0: upright bars, 0.5: three rails, 1: wire mesh. */
  const bars = (): Material => {
    const m = new MeshStandardNodeMaterial({ metalness: 0.1, roughness: 0.55, transparent: true, depthWrite: false, side: DoubleSide }), t = tint(), q = uv() as N;
    const line = (x: N, period: number, width: number): N => { const f = abs(fract(x.div(period)).sub(0.5)).mul(period), px = fwidth(x); return mix(smoothstep(float(width * 0.5).add(px.mul(0.5)), float(width * 0.5).sub(px.mul(0.5)), float(period / 2).sub(f)).clamp(0, 1), float(width / period), smoothstep(period * 0.3, period * 0.8, px)); };
    const flat = (y: number, w: number): N => { const px = fwidth(q.y); return smoothstep(float(w * 0.5).add(px), float(w * 0.5), abs(q.y.sub(y))); }, upright = max(line(q.x, 0.13, 0.03), max(flat(0.1, 0.035), flat(0.88, 0.035))), rails = max(flat(0.34, 0.035), max(flat(0.62, 0.035), flat(0.965, 0.06))), mesh = max(max(line(q.x, 0.075, 0.007), line(q.y.mul(2.3), 0.075, 0.007)), max(flat(0.985, 0.02), flat(0.5, 0.012)));
    m.colorNode = t.rgb; m.emissiveNode = t.rgb.mul(LAMPS).mul(glowing()); m.opacityNode = mix(mix(upright, rails, step(0.25, t.a)), mesh, step(0.75, t.a)); return m;
  };
  const outside = (slot: string): Material => kept('out/' + slot, () => {
    if (slot in STONE) return stone(slot as Picture);
    switch (slot) {
      case 'glass': return glass(false);
      case 'curtain': return glass(true);
      case 'clear': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.04, transparent: true, depthWrite: false, side: DoubleSide }), v = (cameraPosition as N).sub(positionWorld).normalize(), f = float(1).sub(abs(dot(normalWorld, v)) as N).pow(4); m.colorNode = vec3(0.05, 0.075, 0.075); m.opacityNode = mix(float(0.2), float(0.82), f); return m; }
      case 'bars': return bars();
      case 'metal': return plain(0.45, 0.1);
      case 'soffit': return plain(0.6, 0.1);
      case 'roof': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.92 }), n = (mx_noise_float((positionWorld as N).mul(0.7)) as N).mul(0.05).add(0.27); m.colorNode = vec3(n, n, n.mul(0.98)); return m; }
      case 'canopy': { const m = plain(0.25); m.side = DoubleSide; const t = tint().rgb, up = (normalWorld as N).y; m.colorNode = t; m.emissiveNode = t.mul(smoothstep(0.1, -0.6, up)).mul(night.oneMinus()).mul(0.55).add(t.mul(night).mul(0.05)); return m; }
      case 'timber': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.8 }), q = uv() as N, f = fract(q.y.div(0.115)), near = smoothstep(0.08, 0.02, fwidth(q.y)), gap = smoothstep(0.08, 0.02, f).add(smoothstep(0.95, 1, f)), n = (mx_noise_float(vec3(q.x.mul(1.3), floor(q.y.div(0.115)).mul(7.1), 0)) as N).mul(0.3).add(1), c = vec3(0.052, 0.036, 0.028).mul(n).mul(mix(float(0.85), mix(float(1), float(0.15), gap), near)); m.colorNode = c; m.emissiveNode = c.mul(LAMPS).mul(glowing()); return m; }
      case 'hedge': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.95 }), p = positionWorld as N, n = (mx_noise_float(p.mul(9)) as N).mul(0.5).add(0.5), k = (mx_noise_float(p.mul(31)) as N).mul(0.5).add(0.5), c = tint().rgb.mul(n.mul(0.9).add(k.mul(1.1)).add(0.2)); m.colorNode = c; m.aoNode = k.mul(0.6).add(0.4); m.emissiveNode = c.mul(LAMPS).mul(glowing()); return m; }
      case 'asphalt': { const m = new MeshStandardNodeMaterial({ metalness: 0 }), p = positionWorld as N, fine = (mx_noise_float(p.mul(42)) as N).mul(0.13).add(1), wide = (mx_noise_float(p.mul(0.45)) as N).mul(0.12).add(1), c = vec3(0.1, 0.1, 0.103).mul(fine).mul(wide); m.colorNode = c.mul(mix(float(1), float(0.55), wet)); m.roughnessNode = mix(float(0.92), float(0.35), wet); m.emissiveNode = c.mul(LAMPS).mul(night).mul(0.09); return m; }
      case 'paint': case 'tactile': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), worn = (mx_noise_float((positionWorld as N).mul(6)) as N).mul(0.5).add(0.5), c = tint().rgb.mul(worn.mul(0.22).add(0.7)); m.colorNode = c; m.emissiveNode = c.mul(LAMPS).mul(night).mul(0.08); return m; }
      case 'sign': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.4 }), c = (texture(map('signs_c'), uv()) as N).rgb; m.colorNode = c; m.emissiveNode = c.mul(night).mul(0.14); return m; }
      case 'decal': return letters();
      default: throw new Error('campus_gates model asks for unknown surface "' + slot + '"');
    }
  });
  /** Beyond 170 m: plain colours without pictures. */
  const far = (slot: string): Material => kept('far/' + slot, () => {
    if (slot === 'bars') return bars(); if (slot === 'glass') return glass(false); const base = { ashlar: vec3(0.5, 0.49, 0.46), rubble: vec3(0.36, 0.345, 0.3), zinc: vec3(0.12, 0.137, 0.155), metal: vec3(1) }[slot]; if (!base) throw new Error('campus_gates far model asks for unknown surface "' + slot + '"');
    const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: slot === 'zinc' ? 0.5 : 0.88 }), c = base.mul(tint().rgb).mul((mx_noise_float((positionWorld as N).mul(0.16)) as N).mul(0.06).add(1)); m.colorNode = c; m.emissiveNode = (c as N).mul(LAMPS).mul(glowing()); return m;
  });

  // ---- inside
  const room = (slot: string): Material => kept('in/' + slot, () => {
    if (!rooms) throw new Error('the light of the law library is not loaded'); const r = rooms, m = new MeshBasicNodeMaterial(); m.fog = false; const finish = (c: N): N => c.div(toneMappingExposure), t = tint(), nw = normalWorld as N, v = (positionWorld as N).sub(cameraPosition).normalize();
    const at = uv(1) as N, a = (texture(r.lamp, at) as N).rgb, b = (texture(r.day, at) as N).r, light = a.mul(a).add(vec3(0.93, 0.98, 1.06).mul(day).mul(b.mul(b))).mul(r.range).toVar();
    // Soft dark patch under the feet of the player.
    const off = (positionWorld as N).sub(feet), e = light.mul(exp(dot(off.xz, off.xz).mul(-7)).mul(exp(abs(off.y).mul(-5))).mul(0.5).mul(smoothstep(0.5, 0.9, (normalWorldGeometry as N).y)).oneMinus());
    /** Dull ground plus a sheen that grows towards the horizon. */
    const polished = (c: N, gloss: N): N => c.mul(e).add(e.mul(float(0.04).add(float(0.6).mul(float(1).sub(max(dot(nw, v).negate(), 0.02)).pow(5)))).mul(gloss).mul(0.8));
    switch (slot) {
      case 'matte': m.colorNode = finish(polished(t.rgb.mul((mx_noise_float((positionWorld as N).mul(26)) as N).mul(0.025).add(1)), t.a)); return m;
      case 'tile': case 'wood': m.colorNode = finish(polished((tiled(slot, 'c') as N).rgb.mul(t.rgb), t.a)); return m;
      case 'books': { const q = uv() as N, n = floor(q.x), h = fract(n.mul(0.61803).add(t.rgb.r.mul(7))), k = fract(n.mul(0.3819).add(h)), near = smoothstep(0.9, 0.35, fwidth(q.x)), gap = smoothstep(0, 0.12, fract(q.x)).mul(smoothstep(1, 0.88, fract(q.x))), tall = float(0.94).sub(h.mul(0.22)), body = mix(t.rgb.mul(k.mul(1.3).add(0.5)), vec3(0.62, 0.58, 0.5), step(0.24, q.y).mul(step(q.y, 0.36)).mul(step(0.4, k))); m.colorNode = finish(mix(t.rgb.mul(0.8), body.mul(gap.mul(0.8).add(0.2)).mul(smoothstep(tall.add(0.02), tall, q.y).mul(0.85).add(0.15)), near).mul(e)); return m; }
      case 'glow': { const c = attribute('color', 'vec4') as N; m.colorNode = finish(c.rgb.mul(c.rgb).mul(SHINE).mul(mix(max(day, 0.012), float(1), c.a))); return m; }
      case 'sign': m.colorNode = finish((texture(map('signs_c'), uv()) as N).rgb.mul(max(e, vec3(0.3)))); return m;
      case 'decal': { const c = texture(map('signs_c'), uv()) as N; m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; m.colorNode = finish(c.rgb.mul(max(light, vec3(0.12)))); m.opacityNode = c.a; return m; }
      case 'rail': { const q = uv() as N, line = (x: N, period: number, width: number): N => { const f = abs(fract(x.div(period)).sub(0.5)).mul(period), px = fwidth(x); return mix(smoothstep(width * 0.5, width * 0.5 - 0.006, float(period / 2).sub(f)).clamp(0, 1), float(width / period), smoothstep(period * 0.25, period * 0.6, px)); }; m.transparent = true; m.depthWrite = false; m.side = DoubleSide; m.colorNode = finish(t.rgb.mul(max(e, vec3(0.05)))); m.opacityNode = max(line(q.y, 0.165, 0.026), line(q.x, 1.38, 0.05)); return m; }
      default: throw new Error('the law library asks for unknown surface "' + slot + '"');
    }
  });
  return {
    outside, far, room,
    async prepareRooms(name: string, range: number): Promise<void> {
      if (rooms) return; const [lamp, sun] = await Promise.all([assets.load<Texture>(name + '.light_lamp_mask'), assets.load<Texture>(name + '.light_day_mask')]);
      // Read without smaller copies, otherwise neighbouring islands of the map bleed into each other.
      for (const t of [lamp, sun]) { t.flipY = false; t.colorSpace = NoColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true; } rooms = { name, range, lamp, day: sun };
    },
    dropRooms(): void { if (!rooms) return; /* the materials stay, see hana_sci */ for (const [t, n] of [[rooms.lamp, 'lamp'], [rooms.day, 'day']] as const) { t.dispose(); assets.release(rooms.name + '.light_' + n + '_mask'); } rooms = null; },
    update(env: EnvironmentPort, player: Readonly<Vec3> | null): void { night.value = env.night; wet.value = env.wetness; day.value = Math.max(0, 1 - env.night) * (1 - 0.35 * env.rain); if (player) feet.value.set(player.x, player.y, player.z); else feet.value.y = -999; },
    dispose(): void { this.dropRooms(); for (const m of cache.values()) m.dispose(); for (const [n, t] of maps) { t.dispose(); assets.release('campus_gates.shared.' + n); } cache.clear(); maps.clear(); },
  };
}
export type GateMaterials = Awaited<ReturnType<typeof createGateMaterials>>;

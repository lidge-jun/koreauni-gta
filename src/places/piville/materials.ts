import { DoubleSide, LinearFilter, MeshBasicNodeMaterial, MeshStandardNodeMaterial, NoColorSpace, SRGBColorSpace, Vector3 } from 'three/webgpu';
import type { Material, Texture } from 'three/webgpu';
import { abs, asin, atan, attribute, cameraPosition, clamp, dot, exp, float, floor, fract, fwidth, hash, max, min, mix, mx_noise_float, normalMap, normalWorld, normalWorldGeometry, positionLocal, positionWorld, reflect, select, smoothstep, step, texture, toneMappingExposure, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { AssetPort } from '../../contracts/assets.ts';
import type { EnvironmentPort } from '../../contracts/environment.ts';
import type { Vec3 } from '../../contracts/math.ts';
import type { PivilleSite } from './landmark.ts';

/** three's node types reject most mixed operators, so node expressions in this file are untyped, as in places/medice. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
/** Brightness of a shining face with full colour. Same number as LAMP and DAY of the generator. */
const SHINE = 3;
const WARM = vec3(1, 0.70, 0.38);

/**
 * Surfaces of the house. Ribs, boards, stones and dirt are computed from metres stored in uv; the only picture is the sheet with the lettering.
 * Outside: lit by the renderer. Inside: every face carries its light in a baked map, lamps and daylight apart, and polished faces mirror a baked
 * panorama of their room.
 */
export function createMaterials(assets: AssetPort) {
  const night = uniform(0), wet = uniform(0), day = uniform(1), feet = uniform(new Vector3(0, -999, 0)), cache = new Map<string, Material>();
  let signs: Texture | null = null, signsAsked: Promise<void> | null = null, rooms: { site: PivilleSite; lamp: Texture; day: Texture } | null = null;
  const sheet = (): Texture => { if (!signs) throw new Error('the lettering of piville is not loaded'); return signs; };
  const prepareSigns = (): Promise<void> => (signsAsked ??= assets.load<Texture>('piville.signs_c').then((t) => { t.flipY = false; t.anisotropy = 8; t.colorSpace = SRGBColorSpace; t.needsUpdate = true; signs = t; }, (e: unknown) => { signsAsked = null; throw e; }));
  const raw = (): N => attribute('color', 'vec4') as N, tint = (): { rgb: N; a: N } => { const c = raw(); return { rgb: c.rgb.mul(c.rgb), a: c.a }; };
  const noise = (p: N): N => (mx_noise_float(p) as N).mul(0.5).add(0.5);
  const kept = (key: string, make: () => Material): Material => { let m = cache.get(key); if (!m) { m = make(); m.name = 'piville/' + key; cache.set(key, m); } return m; };
  const bent = (x: N, y: N): N => normalMap(vec3(x, y, 1).normalize().mul(0.5).add(0.5) as N);
  /** Share of a pixel that a line covers. period and width in the unit of x; far away the line keeps its share of the light. */
  const line = (x: N, period: number, width: number, at = 0): N => { const g = x.div(period).sub(at), w = width / period, px = max(fwidth(g), 1e-4), near = abs(fract(g.add(0.5)).sub(0.5)), wide = max(float(w / 2), px.mul(0.5)); return clamp(wide.sub(near).div(px).add(0.5), 0, 1).mul(float(w / 2).div(wide)); };
  /** Trapezoid ribs: slope across them and how deep a point lies, 0 to 1. Fades where ribs are thinner than a pixel. */
  const ribs = (x: N, period: number): { slope: N; deep: N; near: N } => { const f = fract(x.div(period)), e = 0.035, near = smoothstep(0.55, 0.18, fwidth(x).div(period)), up = (a: number): N => smoothstep(a - e, a + e, f); const down = up(0.28).sub(up(0.48)), rise = up(0.76).sub(up(0.96)); return { slope: down.sub(rise).mul(near), deep: up(0.38).sub(up(0.86)).mul(near), near }; };

  // ---- outside

  /** Lamp light that the generator noted in the fourth number of a colour: strips along the upper edge of a container, lamps under overhangs. */
  const washed = (m: MeshStandardNodeMaterial, body: N, by: N): void => { m.emissiveNode = body.mul(WARM).mul(by).mul(night); };
  const damp = (m: MeshStandardNodeMaterial, body: N, rough: N): void => { const top = smoothstep(0.55, 0.95, normalWorldGeometry.y) as N; m.colorNode = body.mul(mix(float(1), float(0.62), wet.mul(top.mul(0.75).add(0.25)))); m.roughnessNode = mix(rough, rough.mul(0.4), wet.mul(top.mul(0.7).add(0.3))); };
  /** Paint after nine years outdoors: faded in clouds, with rust that runs down from the edges. */
  const aged = (c: N): N => { const p = positionWorld as N, cloud = noise(p.mul(0.55)), run = noise(vec3(p.x.mul(3.1), p.y.mul(0.32), p.z.mul(3.1))), fleck = noise(p.mul(vec3(7, 2.4, 7))), rust = smoothstep(0.73, 0.86, run.mul(0.62).add(fleck.mul(0.38))); return mix(c.mul(cloud.mul(0.20).add(0.88)), vec3(0.17, 0.075, 0.035), rust.mul(0.42)).mul(run.mul(0.12).add(0.93)); };
  const strip = (): N => { const v = (uv() as N).y; return exp(max(float(2.62).sub(v), 0).mul(-1.25)).mul(0.62).add(0.07); };
  const corr = (): Material => { const m = new MeshStandardNodeMaterial({ metalness: 0 }), t = tint(), q = uv() as N, r = ribs(q.x, 0.278), body = aged(t.rgb).mul(r.deep.mul(-0.2).add(1)).mul(smoothstep(0, 0.1, q.y).mul(0.25).add(0.75)).toVar(); damp(m, body, float(0.56)); m.normalNode = bent(r.slope.mul(0.62), 0); washed(m, body, strip().mul(t.a).mul(r.slope.mul(0.25).add(1))); return m; };
  const door = (): Material => { const m = new MeshStandardNodeMaterial({ metalness: 0 }), t = tint(), q = uv() as N, f = fract(q.y.div(0.52)), near = smoothstep(0.3, 0.06, fwidth(q.y)), e = 0.03, up = (a: number): N => smoothstep(a - e, a + e, f), slope = up(0.1).sub(up(0.17)).sub(up(0.83)).add(up(0.9)).mul(near), deep = up(0.13).sub(up(0.87)).mul(near), body = aged(t.rgb).mul(deep.mul(-0.12).add(1)).mul(line(q.y, 0.52, 0.018, 0.13).mul(-0.4).mul(near).add(1)).toVar(); damp(m, body, float(0.55)); m.normalNode = bent(0, slope.mul(0.7)); washed(m, body, strip().mul(t.a)); return m; };
  const plain = (rough: number, metal: number, lit: number): Material => { const m = new MeshStandardNodeMaterial({ metalness: metal }), t = tint(), body = t.rgb.mul(noise((positionWorld as N).mul(1.7)).mul(0.1).add(0.95)).toVar(); damp(m, body, float(rough)); washed(m, body, t.a.mul(lit)); return m; };
  /** Long steel panels, 15 cm wide, seen from below. */
  const soffit = (): Material => { const m = new MeshStandardNodeMaterial({ metalness: 0 }), t = tint(), q = uv() as N, body = t.rgb.mul(line(q.y, 0.15, 0.014).mul(-0.62).add(1)).mul(noise((positionWorld as N).mul(0.8)).mul(0.12).add(0.92)).toVar(); damp(m, body, float(0.5)); washed(m, body, t.a.mul(0.42)); return m; };
  const boards = (c: N, q: N): N => { const row = floor(q.y.div(0.145)), k = hash(row.add(500)) as N, off = k.mul(7.3), near = smoothstep(0.12, 0.03, fwidth(q.y)), grain = noise(vec3(q.x.mul(1.6).add(off), q.y.mul(46), row)).mul(0.34).add(0.83), end = line(q.x.add(off), 2.4, 0.012), gap = max(line(q.y, 0.145, 0.012), end); return c.mul(mix(float(1), k.mul(0.4).add(0.8).mul(grain), near)).mul(gap.mul(-0.75).add(1)); };
  const wood = (): Material => { const m = new MeshStandardNodeMaterial({ metalness: 0 }), t = tint(), q = uv() as N, worn = noise((positionWorld as N).mul(0.7)), body = boards(mix(t.rgb, vec3(0.17, 0.135, 0.11), worn.mul(0.35)), q).toVar(); damp(m, body, float(0.72)); washed(m, body, t.a); return m; };
  const joists = (): Material => { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.7 }), t = tint(), q = uv() as N, body = mix(boards(t.rgb.mul(0.55), q), vec3(0.36, 0.36, 0.35), max(line(q.x, 0.62, 0.06), line(q.y, 1.9, 0.12))).toVar(); m.colorNode = body; washed(m, body, t.a); return m; };
  /** Stones of w by h metres in running bond: joint, and a number of each stone. */
  const stones = (w: number, h: number, joint: number): { joint: N; id: N } => { const q = uv() as N, row = floor(q.y.div(h)), x = q.x.div(w).add(row.mul(0.5)); return { joint: max(line(q.y, h, joint), line(x.mul(w), w, joint)), id: hash(floor(x).mul(17.3).add(row.mul(131.7)).add(9000)) as N }; };
  const paved = (brick: boolean): Material => {
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), t = tint(), p = positionWorld as N, q = uv() as N, s = brick ? stones(0.2, 0.1, 0.007) : stones(0.3, 0.15, 0.006), near = smoothstep(0.12, 0.03, max(fwidth(q.x), fwidth(q.y))), dirt = noise(p.mul(0.45)).mul(0.22).add(0.88), spots = noise(p.mul(2.3)).mul(0.1).add(0.95);
    // Grey stones with darker bands every few metres; brown and clay-red blocks towards the alley.
    const grey = mix(vec3(0.33, 0.325, 0.31), mix(vec3(0.27, 0.268, 0.26), vec3(0.38, 0.375, 0.355), s.id), near), band = line(q.x, 3.3, 0.3), plainGrey = mix(grey, vec3(0.135, 0.135, 0.14), band.mul(0.8)), clay = mix(vec3(0.225, 0.155, 0.125), mix(vec3(0.17, 0.125, 0.105), vec3(0.30, 0.19, 0.145), s.id), near);
    const body = (brick ? clay : plainGrey).mul(s.joint.mul(-0.55).add(1)).mul(dirt).mul(spots).toVar(); damp(m, body, float(0.86)); washed(m, body, t.a.mul(0.05)); return m;
  };
  const concrete = (): Material => { const m = new MeshStandardNodeMaterial({ metalness: 0 }), t = tint(), p = positionWorld as N, q = uv() as N, upright = smoothstep(0.5, 0.2, abs(normalWorldGeometry.y) as N), forms = max(line(q.x, 1.8, 0.012), line(q.y, 0.9, 0.012)).mul(upright), run = noise(vec3(p.x.mul(1.9), p.y.mul(0.2), p.z.mul(1.9))), body = t.rgb.mul(noise(p.mul(1.1)).mul(0.2).add(0.88)).mul(run.mul(run).mul(upright).mul(-0.42).add(1.08)).mul(forms.mul(-0.4).add(1)).toVar(); damp(m, body, float(0.9)); washed(m, body, t.a.mul(0.1)); return m; };
  /** Windows of studios nobody can enter. uv: metres in the opening, uv1: its size, red: a number that tells rooms apart; from 0.9 on they are lit every night. */
  const glass = (): Material => {
    const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.06 }), seed = raw().r.mul(raw().r) as N, q = uv() as N, size = uv(1) as N, n = normalWorldGeometry as N, right = vec3(n.z, 0, n.x.negate()).normalize() as N, eye = (positionWorld as N).sub(cameraPosition).normalize(), d = vec3(eye.dot(right), eye.y, max(float(0.05), eye.dot(n).negate())) as N;
    // The line of sight is followed to the walls of a plain white room with a long table and a line of light.
    const deep = 5.4, tx = mix(q.x, size.x.sub(q.x), step(0, d.x)).div(max(abs(d.x), 1e-4)), ty = mix(q.y, size.y.sub(q.y), step(0, d.y)).div(max(abs(d.y), 1e-4)), tz = float(deep).div(d.z), hit = max(min(min(tx, ty), tz), 0), h = vec3(q.x, q.y, 0).add(d.mul(hit)) as N, side = step(tx, min(ty, tz)), level = step(ty, min(tx, tz)), top = level.mul(step(0, d.y)), low = level.mul(step(d.y, 0));
    const desk = float(0.74).sub(q.y).div(min(d.y, -1e-4)), dh = vec3(q.x, q.y, 0).add(d.mul(desk)) as N, onDesk = step(0, desk).mul(step(desk, hit)).mul(step(abs(dh.x.sub(size.x.mul(0.5))), 0.42)).mul(step(1, dh.z)).mul(step(dh.z, 4.4)), tube = top.mul(step(abs(h.x.sub(size.x.mul(0.5))), 0.05)).mul(step(0.4, h.z)).mul(step(h.z, 4.8));
    const wall = mix(vec3(0.62, 0.61, 0.58), vec3(0.46, 0.43, 0.38), low).mul(side.mul(-0.2).add(1)), things = mix(wall, vec3(0.20, 0.10, 0.06), onDesk), on = max(step(0.9, seed), step(fract(seed.mul(41.7)), 0.55)), shade = exp(h.z.mul(-0.24));
    const veil = float(0.07).add(float(0.93).mul(float(1).sub(clamp(d.z, 0, 1)).pow(5))), lit = things.mul(shade.mul(0.085).mul(night.oneMinus()).add(vec3(1, 0.86, 0.64).mul(on).mul(mix(float(0.05), float(0.72), night)))).add(vec3(1, 0.88, 0.68).mul(tube).mul(on).mul(mix(float(0.25), float(2.4), night)));
    m.colorNode = vec3(0.012, 0.018, 0.022); m.emissiveNode = lit.mul(veil.oneMinus()); const cell = floor(q.div(1.1)) as N, lean = vec2(hash(cell.x.mul(13.1).add(seed.mul(700)).add(30)), hash(cell.x.mul(5.3).add(cell.y.mul(37.9)).add(90))).sub(0.5).mul(0.014) as N; m.normalNode = bent(lean.x, lean.y); return m;
  };
  const clear = (): Material => { const m = new MeshStandardNodeMaterial({ metalness: 0, transparent: true, depthWrite: false, side: DoubleSide }), v = (cameraPosition as N).sub(positionWorld).normalize(), f = float(1).sub(abs(dot(normalWorld, v)) as N).pow(4); m.colorNode = vec3(0.05, 0.065, 0.07); m.roughnessNode = float(0.04); m.opacityNode = mix(float(0.13), float(0.75), f); return m; };
  const outside = (slot: string): Material => kept('out/' + slot, () => {
    switch (slot) {
      case 'corr': return corr();
      case 'door': return door();
      case 'steel': return plain(0.46, 0, 0.22);
      case 'metal': return plain(0.28, 0.85, 0);
      case 'soffit': return soffit();
      case 'wood': return wood();
      case 'joists': return joists();
      case 'pave': return paved(false);
      case 'brick': return paved(true);
      case 'conc': return concrete();
      case 'soil': return plain(0.95, 0, 0);
      case 'leaf': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.8 }), p = positionWorld as N, k = noise(p.mul(38)); m.colorNode = tint().rgb.mul(k.mul(0.9).add(0.55)); return m; }
      case 'glass': return glass();
      case 'clear': return clear();
      case 'lamp': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.5 }), t = tint(); m.colorNode = t.rgb.mul(0.7); m.emissiveNode = t.rgb.mul(mix(float(0.15), float(3.4), night)); return m; }
      case 'sign': { const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.5, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), t = texture(sheet(), uv()) as N; m.colorNode = t.rgb; m.opacityNode = t.a; m.emissiveNode = t.rgb.mul(night).mul(0.3); return m; }
      case 'paint': {
        // Letters rolled over the ribs, with the fine cracks of the pictures of 2026.
        const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.6, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), t = texture(sheet(), uv(1)) as N, q = uv() as N, r = ribs(q.x, 0.278), near = smoothstep(0.02, 0.004, fwidth(q.x)), crack = smoothstep(0.035, 0.0, abs(mx_noise_float(vec3(q.x.mul(9), q.y.mul(9), 3))) as N).mul(near), body = t.rgb.mul(r.deep.mul(-0.2).add(1)).toVar();
        m.colorNode = body; m.opacityNode = t.a.mul(crack.mul(-0.6).add(1)); m.normalNode = bent(r.slope.mul(0.62), 0); m.emissiveNode = body.mul(WARM).mul(strip()).mul(night); return m;
      }
      default: throw new Error('piville asks for unknown surface "' + slot + '"');
    }
  });

  // ---- inside

  const room = (slot: string): Material => kept('in/' + slot, () => {
    if (!rooms) throw new Error('the light of piville is not loaded');
    const { site, lamp, day: sun } = rooms, { light } = site, m = new MeshBasicNodeMaterial(); m.fog = false;
    const finish = (c: N): N => c.div(toneMappingExposure), t = tint(), v = (positionWorld as N).sub(cameraPosition).normalize(), nw = normalWorld as N, daylight = vec3(0.93, 0.98, 1.06).mul(day);
    const read = (at: N): N => { const a = (texture(lamp, at) as N).rgb, b = (texture(sun, at) as N).r; return a.mul(a).mul(mix(float(1), float(1.45), night)).add(daylight.mul(b.mul(b))).mul(light.range); };
    const lit = read(uv(1)).toVar();
    // Soft dark patch under the feet of the player.
    const off = (positionWorld as N).sub(feet), shade = exp(dot(off.xz, off.xz).mul(-7)).mul(exp(abs(off.y).mul(-5))).mul(0.5).mul(smoothstep(0.5, 0.9, (normalWorldGeometry as N).y)).oneMinus(), e = lit.mul(shade);
    /** Light a mirror at this point would show: the panorama of the room, moved to where the ray meets its walls. */
    const mirror = (blur: N): N => {
      const cos = Math.cos(site.yaw), sin = Math.sin(site.yaw), w = reflect(v, nw) as N, d = vec3(w.x.mul(cos).sub(w.z.mul(sin)), w.y, w.x.mul(sin).add(w.z.mul(cos))).toVar(), p = positionLocal as N;
      const inBox = (b: number[]): N => step(b[0]! - 0.3, p.x).mul(step(p.x, b[1]! + 0.3)).mul(step(b[2]! - 0.15, p.y)).mul(step(p.y, b[3]! + 0.15)).mul(step(b[4]! - 0.05, p.z)).mul(step(p.z, b[5]! + 0.05)).greaterThan(0.5), last = site.probes.length - 1;
      const choose = (f: (q: PivilleSite['probes'][number], i: number) => N): N => { let out = f(site.probes[last]!, last); for (let i = last - 1; i >= 0; i--) out = select(inBox(site.probes[i]!.box), f(site.probes[i]!, i), out); return out; };
      const lo = choose((q) => vec3(q.box[0]!, q.box[2]!, q.box[4]!)), hi = choose((q) => vec3(q.box[1]!, q.box[3]!, q.box[5]!)), at = choose((q) => vec3(q.at[0]!, q.at[1]!, q.at[2]!)), row = choose((_, i) => float(i));
      const safe = d.add(vec3(1e-5)), far3 = max(lo.sub(p).div(safe), hi.sub(p).div(safe)) as N, way = max(min(min(far3.x, far3.y), far3.z), 0), q = p.add(d.mul(way)).sub(at).normalize().toVar();
      const [pw, ph] = [light.probe[0]!, light.probe[1]!], a = fract((atan(q.x, q.z) as N).div(2 * Math.PI)), b = float(0.5).sub((asin(q.y.clamp(-0.999, 0.999)) as N).div(Math.PI)); let sum: N = vec3(0);
      for (const [x, y] of [[-1, -0.4], [0.4, -1], [1, 0.4], [-0.4, 1]] as const) { const X = fract(a.add(blur.mul(x * 0.5))).mul(pw - 1).add(0.5).div(light.width), Y = b.add(blur.mul(y)).clamp(0.004, 0.996).mul(ph).add(row.mul(ph)).add(light.lightHeight).div(light.height); sum = sum.add(read(vec2(X, Y))); }
      return sum.mul(0.25);
    };
    const facing = max(dot(nw, v).negate(), 0.02) as N, fresnel = float(0.045).add(float(0.955).mul(float(1).sub(facing).pow(5)));
    /** Dull ground plus a polished layer. gloss 0 to 1. */
    const polished = (albedo: N, gloss: N): N => albedo.mul(e).add(mirror(gloss.oneMinus().mul(0.05).add(0.003)).mul(fresnel).mul(gloss).mul(shade));
    const word = (): N => texture(sheet(), uv()) as N;
    switch (slot) {
      case 'matte': {
        // Light grain keeps large plain faces from looking like plastic. Above 0.55 the polish means bare metal.
        const grain = (mx_noise_float((positionWorld as N).mul(26)) as N).mul(0.025).add(1), metal = smoothstep(0.54, 0.6, t.a), body = t.rgb.mul(grain);
        m.colorNode = finish(mix(polished(body, t.a), mirror(t.a.oneMinus().mul(0.09).add(0.006)).mul(t.rgb).mul(1.35).add(t.rgb.mul(e).mul(0.28)), metal)); return m;
      }
      case 'floor': { const p = positionWorld as N, speck = noise(p.mul(70)).mul(smoothstep(0.02, 0.005, fwidth(p.x).add(fwidth(p.z)))), cloud = noise(p.mul(0.9)).mul(0.14).add(noise(p.mul(4.1)).mul(0.06)).add(0.72); m.colorNode = finish(polished(t.rgb.mul(cloud.add(speck.sub(0.4).mul(0.14))), t.a)); return m; }
      case 'wood': m.colorNode = finish(polished(boards(t.rgb.mul(vec3(0.62, 0.52, 0.42)), uv() as N).mul(1.05), t.a)); return m;
      case 'corrIn': { const r = ribs((uv() as N).x, 0.278); m.colorNode = finish(t.rgb.mul(e).mul(r.slope.mul(0.16).add(1)).mul(r.deep.mul(-0.1).add(1))); return m; }
      case 'glow': { const c = raw(); m.colorNode = finish(c.rgb.mul(c.rgb).mul(SHINE).mul(mix(max(day, 0.012), float(1), c.a))); return m; }
      case 'sign': m.colorNode = finish(word().rgb.mul(e)); return m;
      case 'lit': m.colorNode = finish(word().rgb.mul(1.25)); return m;
      case 'decal': { const c = word(); m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; m.colorNode = finish(c.rgb.mul(max(lit, vec3(0.12)))); m.opacityNode = c.a; return m; }
      case 'glassIn': m.transparent = true; m.depthWrite = false; m.side = DoubleSide; { const f = float(0.05).add(float(0.95).mul(float(1).sub(abs(dot(nw, v)) as N).pow(5))), a = f.mul(0.8).add(0.08).clamp(0, 0.9); m.colorNode = finish(t.rgb.mul(e).mul(0.1).add(mirror(float(0.006)).mul(f)).div(a)); m.opacityNode = a; } return m;
      case 'rail': { const q = uv() as N, bars = max(line(q.y, 0.165, 0.026), line(q.x, 1.38, 0.05)); m.transparent = true; m.depthWrite = false; m.side = DoubleSide; m.colorNode = finish(t.rgb.mul(max(e, vec3(0.05)))); m.opacityNode = bars; return m; }
      default: throw new Error('the rooms of piville ask for unknown surface "' + slot + '"');
    }
  });

  return {
    outside, room, prepareSigns,
    async prepareRooms(site: PivilleSite): Promise<void> {
      const [lamp, sun] = await Promise.all([assets.load<Texture>('piville.light_lamp_mask'), assets.load<Texture>('piville.light_day_mask'), prepareSigns()]) as [Texture, Texture, void];
      // Read without smaller copies, otherwise neighbouring islands of the map bleed into each other.
      for (const t of [lamp, sun]) { t.flipY = false; t.colorSpace = NoColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true; }
      rooms = { site, lamp, day: sun };
    },
    dropRooms(): void {
      if (!rooms) return;
      // The materials stay, and the pictures come back into the same objects: making them anew cost ten milliseconds each whenever a player came back.
      rooms.lamp.dispose(); rooms.day.dispose(); for (const n of ['lamp', 'day']) assets.release('piville.light_' + n + '_mask'); rooms = null;
    },
    update(env: EnvironmentPort, player: Readonly<Vec3> | null): void { night.value = env.night; wet.value = env.wetness; day.value = Math.max(0, 1 - env.night) * (1 - 0.35 * env.rain); if (player) feet.value.set(player.x, player.y, player.z); else feet.value.y = -999; },
    dispose(): void { this.dropRooms(); for (const m of cache.values()) m.dispose(); cache.clear(); if (signs) { signs.dispose(); assets.release('piville.signs_c'); signs = null; signsAsked = null; } },
  };
}
export type Materials = ReturnType<typeof createMaterials>;

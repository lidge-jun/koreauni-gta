/**
 * Surfaces of the LG-POSCO hall and the central library.
 * - Outer faces are lit by the sun, the sky and the shadows of the renderer. After dark lamps in the ground wash the lower walls.
 * - Faces of rooms carry their light in two baked pictures (daylight, lamps) and mirror a picture of the room, so they read no scene light.
 * Geometry: uv in metres, uv1 light map or place in a window, colour = square root of the tint, its fourth channel is gloss, seed or kind.
 */
import { DoubleSide, LinearFilter, MeshBasicNodeMaterial, MeshStandardNodeMaterial, NoColorSpace, RepeatWrapping, Vector3 } from 'three/webgpu';
import type { Material, Texture } from 'three/webgpu';
import {
  abs as magnitude, attribute, cameraPosition, cameraViewMatrix, float, floor, fract, fwidth, max, min, mix, modelWorldMatrixInverse, mx_noise_float, normalMap, normalWorldGeometry,
  positionLocal, positionWorld, reflect, select, sign, smoothstep, sqrt, step, texture, toneMappingExposure as exposure, uv, vec2, vec3, vec4,
} from 'three/tsl';
import type { AssetPort } from '../../contracts/assets.ts';
import type { Surroundings } from './environment.ts';
import type { Room, Site } from './site.ts';

/** three's node types reject most mixed operators, so node expressions in this file are untyped. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
export const LANE = 'posco_lib';
/** metres of one repeat */
const SIZE = { rock: 4, granite: 2.4, marbler: 2.4, marblec: 2.4, wood: 2.4, carpet: 2, ceil: 1.2 } as const;
type Tiled = keyof typeof SIZE;
/** Largest light stored in the baked pictures; the same number as RANGE in light.py. */
const RANGE = 4;
const toneMappingExposure = exposure as unknown as N;
const LAMP = vec3(1.0, 0.80, 0.56), GLOW = vec3(1.0, 0.72, 0.40);
const abs = magnitude as unknown as (v: N) => N;
const hash2 = (p: N): N => fract(p.dot(vec2(127.1, 311.7)).sin().mul(43758.5453));
const tint = (): N => { const c = attribute('color', 'vec4') as N; return c.rgb.mul(c.rgb); };
const extra = (): N => (attribute('color', 'vec4') as N).a;
const toView = (n: N): N => (cameraViewMatrix as N).mul(vec4(n, 0)).xyz.normalize();

export interface Library { /** outer walls, glass, metal, garden */ outer(slot: string): Material; /** rooms of one building */ rooms(site: Site): Promise<{ get(slot: string): Material; dispose(): void }>; dispose(): void }

export async function createLibrary(assets: AssetPort, env: Surroundings): Promise<Library> {
  const id = (n: string): string => LANE + '.' + n;
  /** Pictures that both buildings use. They are set up once and stay until dispose(). */
  const shared = new Map<string, Promise<Texture>>();
  const load = (n: string, tiled = true): Promise<Texture> => {
    let p = shared.get(n);
    if (!p) {
      p = assets.load<Texture>(id(n)).then((t) => { if (tiled) t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; return t; });
      shared.set(n, p);
      p.catch(() => shared.delete(n));
    }
    return p;
  };
  const [rockC, rockN, granC, granN, reliefC, reliefN, prints] = await Promise.all([load('rock_c'), load('rock_n'), load('granite_c'), load('granite_n'), load('relief_c', false), load('relief_n', false), load('prints_c', false)]);
  const made = new Map<string, Material>(), /** rooms by building; they stay when the rooms go, and the pictures come back into the same objects */ inner = new Map<string, Map<string, Material>>();
  const night = env.night as N, wet = env.wetness as N;

  /** Light of the lamps in the ground, strongest near the foot of the wall and in front of the entrance. */
  const wash = (): N => {
    const p = positionLocal as N, rise = max(p.y.add(1), 0), entry = p.x.div(7.5).pow(2).negate().exp().mul(smoothstep(-6, 0.5, p.z));
    const row = fract(p.x.add(p.z).div(5.2)).sub(0.5).mul(5.2), spread = rise.mul(0.45).add(0.7), pool = row.div(spread).pow(2).negate().exp().div(spread).mul(0.9);
    return rise.mul(-0.16).exp().mul(pool.mul(0.75).add(0.12)).add(entry.mul(rise.mul(-0.10).exp()).mul(0.55)).mul(night).mul(abs(normalWorldGeometry.y).oneMinus().mul(0.7).add(0.3));
  };
  /** colour, slopes and roughness of a stone, with rain, soot below ledges and slow changes of tone over the wall */
  const stone = (c: Texture, n: Texture, at: N, bump: number, relief = false): MeshStandardNodeMaterial => {
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), s = texture(c, at) as N, d = texture(n, at) as N, p = positionWorld as N, g = normalWorldGeometry as N;
    const along = p.x.mul(g.z).sub(p.z.mul(g.x)), broad = (mx_noise_float(p.mul(0.23)) as N).mul(0.07).add((mx_noise_float(p.mul(1.3)) as N).mul(0.045)).add(1);
    const run = smoothstep(0.12, 0.75, (mx_noise_float(vec3(along.mul(1.7), p.y.mul(0.16), 3)) as N).mul(0.5).add(0.5)).mul(abs(g.y).oneMinus());
    const top = smoothstep(0.4, 0.9, g.y), dirt = run.mul(0.16).add(top.mul(0.24)).add(smoothstep(-0.4, -0.9, g.y).mul(0.30));
    const body = s.rgb.mul(tint()).mul(broad).mul(mix(vec3(1), vec3(0.60, 0.565, 0.51), dirt)).toVar(), soaked = wet.mul(max(top, run.mul(0.7).add(0.3))) as N;
    m.colorNode = vec4(body.mul(mix(float(1), float(0.62), soaked)), 1);
    m.roughnessNode = mix(d.b, float(0.34), soaked.mul(0.8));
    const xy = d.xy.mul(2).sub(1).mul(bump) as N;
    m.normalNode = normalMap(vec3(xy, sqrt(max(float(1).sub(xy.dot(xy)), 0.05))).mul(0.5).add(0.5) as N);
    const lit = relief ? d.g.sub(0.5).mul(-1.6).add(1).clamp(0.3, 1.8) : d.g.sub(0.5).mul(-0.9).add(1).clamp(0.4, 1.5);
    m.emissiveNode = body.mul(GLOW).mul(wash()).mul(lit).mul(0.62);
    // The roof has to stop the sun as well, and its only faces look upwards.
    m.shadowSide = DoubleSide;
    return m;
  };
  const glass = (): MeshStandardNodeMaterial => {
    // colour: seed of the window, panes across and up in sixteenths, kind (1 glass, half louvre). uv1 runs over the window.
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), c = attribute('color', 'vec4') as N, q = uv(1) as N, n = normalWorldGeometry as N, p = positionWorld as N;
    const seed = c.r, panes = vec2(c.g, c.b).mul(vec2(c.g, c.b)).mul(16).add(0.5).floor().max(1) as N, louvre = step(c.a, 0.75);
    const eye = p.sub(cameraPosition).normalize() as N, along = eye.x.mul(n.z).sub(eye.z.mul(n.x)), into = max(eye.dot(n).negate(), 0.08);
    const at = q.mul(panes) as N, w = fwidth(at).max(0.0001) as N, near = fract(at.add(0.5)).sub(0.5).abs() as N, half = vec2(0.030, 0.026), wide = max(half, w.mul(0.5)) as N, cover = wide.sub(near).div(w).add(0.5).clamp(0, 1).mul(half.div(wide)) as N, bar = max(cover.x, cover.y);
    // A shallow room behind the pane: ceiling lamps, a back wall and a blind drawn to its own height.
    const depth = 3.2, x = uv().x.add(along.div(into).mul(depth)) as N, y = uv().y.add(eye.y.div(into).mul(depth)) as N, some = hash2(vec2(floor(seed.mul(613)), 9)), blind = hash2(vec2(floor(seed.mul(419)), 4)).mul(0.75).sub(0.12), drawn = step(q.y.oneMinus(), blind).mul(step(seed, 0.945));
    const tubes = smoothstep(0.36, 0.44, fract(y.mul(0.8)).sub(0.5).abs()).mul(smoothstep(0.42, 0.34, fract(x.div(2.6)).sub(0.5).abs())).mul(step(0.1, eye.y));
    const lit = step(hash2(vec2(floor(seed.mul(997)), 3)), env.evening as N).mul(step(seed, 0.945)) as N, warm = mix(vec3(1.0, 0.80, 0.55), vec3(0.93, 0.97, 1.0), step(0.55, some));
    const slats = fract(uv().y.mul(9)).mul(0.6).add(0.5), body = mix(mix(vec3(0.018, 0.022, 0.026), vec3(0.34, 0.33, 0.30), drawn.mul(0.8)), vec3(0.020, 0.019, 0.018), bar);
    m.colorNode = vec4(mix(body, vec3(0.115, 0.108, 0.098).mul(slats), louvre), 1);
    m.roughnessNode = mix(mix(float(0.05), float(0.5), bar), float(0.7), louvre);
    const bend = vec2(mx_noise_float(vec3(p.x.add(p.z).mul(1.3), p.y.mul(1.3), 1)) as N, mx_noise_float(vec3(p.x.add(p.z).mul(1.3), p.y.mul(1.3), 7)) as N).mul(0.010) as N, pane = floor(at).add(floor(seed.mul(211)).mul(7)) as N, askew = vec2(hash2(pane), hash2(pane.add(41))).sub(0.5).mul(0.02).add(bend) as N;
    const tilted = n.add(vec3(n.z, 0, n.x.negate()).mul(askew.x)).add(vec3(0, 1, 0).mul(askew.y)).normalize() as N, back = reflect(eye, tilted) as N;
    m.normalNode = toView(tilted);
    // What the panes mirror by day: a line of trees and roofs under a pale sky.
    const turn = back.x.div(back.z.abs().add(0.15)), crowns = (mx_noise_float(vec3(turn.mul(2.3), 3, 1)) as N).mul(0.10).add((mx_noise_float(vec3(turn.mul(11), back.y.mul(9), 5)) as N).mul(0.035)).add(0.12);
    const sky = mix(vec3(0.60, 0.70, 0.80), vec3(0.22, 0.38, 0.66), smoothstep(0.05, 0.7, back.y)), trees = vec3(0.045, 0.055, 0.032), seen = mix(trees, sky, smoothstep(-0.01, 0.015, back.y.sub(crowns)));
    const fresnel = float(1).sub(eye.dot(tilted).abs()).pow(5).mul(0.85).add(0.13), clear = bar.oneMinus().mul(louvre.oneMinus());
    const room = mix(vec3(0.30, 0.28, 0.25).mul(smoothstep(-1.0, 3.0, y).mul(0.5).add(0.45)).add(tubes.mul(2.2)), vec3(0.62, 0.58, 0.50).mul(q.y.mul(0.4).add(0.55)), drawn);
    m.emissiveNode = seen.mul(fresnel).mul(night.oneMinus()).mul(clear).add(room.mul(warm).mul(lit).mul(night.mul(0.85).add(0.03)).mul(clear)).add(vec3(0.004, 0.0045, 0.006).mul(night).mul(clear));
    m.shadowSide = DoubleSide;
    return m;
  };
  /** Thin glass that one looks through: a veil that thickens at grazing views. */
  const clear = (): Material => {
    const m = new MeshBasicNodeMaterial({ transparent: true, side: DoubleSide, depthWrite: false }), v = (positionWorld as N).sub(cameraPosition).normalize(), slant = float(1).sub(abs(v.dot(normalWorldGeometry))).pow(4);
    m.colorNode = vec4(mix(vec3(0.50, 0.58, 0.60), vec3(0.060, 0.050, 0.042), night).div(toneMappingExposure), slant.mul(0.42).add(0.055)); m.fog = false;
    return m;
  };
  const plain = (slot: string): Material => {
    const m = new MeshStandardNodeMaterial(), p = positionWorld as N, c = tint(), g = normalWorldGeometry as N;
    if (slot === 'metal') {
      m.metalnessNode = float(0.55); m.roughnessNode = float(0.42); m.colorNode = vec4(c, 1); m.emissiveNode = c.mul(GLOW).mul(wash()).mul(0.6);
    } else if (slot === 'hedge') {
      // Clipped needles: clumps, dark gaps between them, paler tips on top.
      const near = smoothstep(45, 12, p.distance(cameraPosition)), clump = (mx_noise_float(p.mul(7)) as N).mul(0.5).add(0.5), tips = (mx_noise_float(p.mul(38)) as N).mul(0.5).add(0.5), body = c.mul(mix(float(0.75), clump.mul(0.9).add(tips.mul(0.8)).add(0.05), near.mul(0.75).add(0.25))).mul(smoothstep(-0.9, 0.8, g.y).mul(0.75).add(0.45));
      m.metalness = 0; m.roughnessNode = float(1); m.colorNode = vec4(body, 1); m.emissiveNode = body.mul(GLOW).mul(night).mul(0.05);
      const slope = vec3(mx_noise_float(p.mul(21)) as N, mx_noise_float(p.mul(21).add(9)) as N, mx_noise_float(p.mul(21).add(19)) as N).mul(near).mul(0.75) as N;
      m.normalNode = toView(g.add(slope).normalize());
    } else if (slot === 'print') {
      const t = texture(prints, uv()) as N; m.metalness = 0; m.roughnessNode = float(0.8); m.colorNode = vec4(t.rgb.mul(0.8), 1); m.emissiveNode = t.rgb.mul(GLOW).mul(wash()).mul(0.62);
    } else if (slot === 'lamp') {
      m.colorNode = vec4(c.mul(0.7), 1); m.emissiveNode = c.mul(LAMP).mul(night.mul(5).add(0.4));
    } else {
      const grime = (mx_noise_float(p.mul(0.7)) as N).mul(0.10).add((mx_noise_float(p.mul(5)) as N).mul(0.05)).add(1);
      m.metalness = 0; m.colorNode = vec4(c.mul(grime).mul(mix(float(1), float(0.6), wet.mul(smoothstep(0.5, 0.9, g.y)))), 1); m.roughnessNode = float(0.92).sub(extra().mul(0.6)); m.emissiveNode = c.mul(GLOW).mul(wash()).mul(0.5);
    }
    m.shadowSide = DoubleSide;
    return m;
  };
  const build = (slot: string): Material => {
    if (slot === 'rock') return stone(rockC, rockN, uv().div(SIZE.rock), 0.95);
    if (slot === 'ashlar') return stone(granC, granN, uv().div(SIZE.granite), 1);
    if (slot === 'relief') return stone(reliefC, reliefN, uv(), 1.25, true);
    if (slot === 'glass') return glass();
    if (slot === 'clear') return clear();
    if (['metal', 'hedge', 'print', 'lamp', 'paint'].includes(slot)) return plain(slot);
    throw new Error('posco_lib has no outer material for "' + slot + '"');
  };
  const outer = (slot: string): Material => { let m = made.get(slot); if (!m) { m = build(slot); m.name = 'posco_lib/' + slot; made.set(slot, m); } return m; };

  const rooms: Library['rooms'] = async (site) => {
    const own = [site.id + '.light_day', site.id + '.light_lamp', site.id + '.mirror_day', site.id + '.mirror_lamp'];
    const [lightDay, lightLamp, mirrorDay, mirrorLamp, red, cream, wood, carpet, ceil, books] = await Promise.all([...own.map((n) => assets.load<Texture>(id(n))), load('marbler_c'), load('marblec_c'), load('wood_c'), load('carpet_c'), load('ceil_c'), load('books_c')]) as [Texture, Texture, Texture, Texture, Texture, Texture, Texture, Texture, Texture, Texture];
    for (const t of [lightDay, lightLamp]) { t.colorSpace = NoColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true; }
    for (const t of [mirrorDay, mirrorLamp]) { t.colorSpace = NoColorSpace; t.wrapS = RepeatWrapping; t.anisotropy = 1; t.needsUpdate = true; }
    const tiles: Partial<Record<string, Texture>> = { marbler: red, marblec: cream, wood, carpet, ceil }, set = inner.get(site.id) ?? new Map<string, Material>(); inner.set(site.id, set);
    const day = env.day as N, lamps = env.lamps as N;
    const read = (t: Texture, at: N): N => { const s = (texture(t, at) as N).rgb; return s.mul(s).mul(RANGE); };
    const light = (): N => read(lightDay, uv(1)).mul(day).mul(0.62).add(read(lightLamp, uv(1)).mul(LAMP.mul(0.32).add(0.68)).mul(lamps)).add(0.012);
    /** Looks a direction up in the pictures of the rooms. The line of sight is followed to the walls of the box around the room. */
    const mirrored = (from: N, dir: N, rough: N): N => {
      const o = (modelWorldMatrixInverse as N).mul(vec4(from, 1)).xyz.toVar(), d = (modelWorldMatrixInverse as N).mul(vec4(dir, 0)).xyz.normalize().toVar(), count = site.rooms.length;
      const v3 = (a: number[]): N => vec3(...(new Vector3(...(a as [number, number, number])).toArray()));
      const inside = (r: Room): N => { const a = step(v3(r.min), o) as N, b = step(o, v3(r.max)) as N; return a.x.mul(a.y).mul(a.z).mul(b.x).mul(b.y).mul(b.z); };
      let lo = v3(site.rooms[0]!.min), hi = v3(site.rooms[0]!.max), eye = v3(site.rooms[0]!.eye), row: N = float(0);
      site.rooms.forEach((r, i) => { if (!i) return; const k = inside(r).greaterThan(0.5); lo = select(k, v3(r.min), lo); hi = select(k, v3(r.max), hi); eye = select(k, v3(r.eye), eye); row = select(k, float(i), row); });
      const s = sign(d).add(step(abs(d), vec3(0)).mul(0.001)) as N, safe = max(abs(d), vec3(0.0004)).mul(s) as N, t = max(lo.sub(o).div(safe), hi.sub(o).div(safe)) as N, far = max(min(t.x, min(t.y, t.z)), 0), q = o.add(d.mul(far)).sub(eye).normalize().toVar();
      const lon = q.x.atan(q.z.negate()).div(Math.PI * 2).add(0.5), lat = q.y.clamp(-0.999, 0.999).asin().div(Math.PI).add(0.5).clamp(0.012, 0.988);
      // Rows are stored from the bottom: the first room is the lowest.
      const at = vec2(lon, row.add(lat).div(count)), level = rough.mul(6.5) as N, get = (m: Texture): N => { const c = (texture(m, at) as N).level(level).rgb; return c.mul(c).mul(RANGE); };
      return get(mirrorDay).mul(day).mul(0.62).add(get(mirrorLamp).mul(LAMP.mul(0.32).add(0.68)).mul(lamps));
    };
    const finish = (c: N): N => vec4(c.div(toneMappingExposure), 1);
    const get = (slot: string): Material => {
      let m = set.get(slot);
      if (m) return m;
      if (slot === 'clear') m = clear();
      else if (slot === 'metal') return outer('metal');
      else {
        const b = new MeshBasicNodeMaterial(), c = tint(), a = extra(), n = normalWorldGeometry as N, p = positionWorld as N, v = p.sub(cameraPosition).normalize() as N, facing = abs(n.dot(v));
        b.fog = false; m = b;
        if (slot === 'lamp') b.colorNode = finish(c.mul(LAMP.mul(0.3).add(0.7)).mul(lamps).mul(2.6));
        else if (slot === 'lampw') b.colorNode = finish(c.mul(vec3(1.0, 0.80, 0.55)).mul(lamps).mul(facing.mul(0.7).add(0.75)));
        else if (slot === 'glow') { const t = texture(prints, uv()) as N; b.colorNode = finish(t.rgb.mul(1.05).add(0.01)); }
        else if (slot === 'pane') {
          // Windows seen from a room: pale sky over trees by day, by night a dark mirror of the room.
          const x = c.x, low = (mx_noise_float(vec3(v.x.div(v.z.abs().add(0.2)).mul(3), v.y.mul(5), x)) as N).mul(0.06).add((mx_noise_float(vec3(v.x.mul(17), v.y.mul(17), 4)) as N).mul(0.05)), sky = mix(vec3(0.92, 0.97, 1.0), vec3(0.62, 0.78, 1.0), smoothstep(0, 0.6, abs(v.y))), out = mix(vec3(0.16, 0.20, 0.11), sky.mul(1.55), smoothstep(-0.06, 0.05, v.y.add(low).add(0.03)));
          const up = smoothstep(0.7, 0.9, abs(n.y)), seen = mix(out, sky.mul(1.7), up), dark = mirrored(p, reflect(v, n), float(0.12)).mul(float(1).sub(facing).pow(3).mul(0.3).add(0.05)).mul(vec3(0.7, 0.85, 1.1));
          b.colorNode = finish(seen.mul(day).add(dark.mul(day.mul(-0.6).add(1))).add(vec3(0.004, 0.006, 0.012)));
        } else {
          let albedo: N = c, rough: N = float(0.75), gloss: N = float(0.04), bump: N = vec3(0);
          const tile = tiles[slot];
          if (tile) {
            const s = (texture(tile, uv().div(SIZE[slot as Tiled])) as N).rgb;
            albedo = s.mul(c);
            if (slot === 'marbler' || slot === 'marblec') { const dull = (mx_noise_float(p.mul(1.1)) as N).mul(0.5).add(0.5); rough = dull.mul(0.10).add(0.05); gloss = float(slot === 'marbler' ? 0.075 : 0.06); bump = vec3(mx_noise_float(p.mul(2.3)) as N, 0, mx_noise_float(p.mul(2.3).add(11)) as N).mul(0.0035); }
            else if (slot === 'wood') {
              // A tint without gloss marks the panels of upright slats.
              const slat = step(a, 0.5), f = fract(uv().x.div(0.11)), w = fwidth(uv().x).div(0.11), gap = smoothstep(0.62, w.add(0.66), f).mul(smoothstep(1.0, w.negate().add(0.96), f)).mul(smoothstep(0.7, 0.2, w)).add(smoothstep(0.2, 0.7, w).mul(0.33));
              albedo = albedo.mul(mix(float(1), float(1).sub(gap.mul(0.82)), slat)); rough = mix(float(0.30), float(0.7), slat); gloss = float(0.045);
            } else gloss = float(0);
          } else if (slot === 'books') { const t = texture(books, uv()) as N; albedo = t.rgb.mul(c); gloss = float(0); }
          else if (slot === 'print') { albedo = (texture(prints, uv()) as N).rgb; rough = float(0.25); }
          else if (slot === 'leaf') { b.side = DoubleSide; albedo = c.mul(abs(uv().x.sub(0.5)).mul(0.9).add(0.75)); gloss = float(0); }
          else if (slot === 'cloth') { const weave = (mx_noise_float(p.mul(vec3(160, 160, 160))) as N).mul(smoothstep(6, 1.5, p.distance(cameraPosition))).mul(0.22).add(1); albedo = c.mul(weave).add(float(1).sub(facing).pow(3).mul(0.02)); gloss = float(0); }
          else if (slot === 'paint') {
            // The fourth channel is gloss: 0 plaster, about half lacquer, 1 back painted glass or polished steel.
            const cloudy = (mx_noise_float(p.mul(0.9)) as N).mul(0.025).add((mx_noise_float(p.mul(27)) as N).mul(0.010)).add(1); albedo = c.mul(mix(cloudy, float(1), step(0.3, a))); rough = mix(float(0.7), float(0.03), a); gloss = a.mul(a).mul(0.085).add(a.mul(0.01));
          } else throw new Error('posco_lib has no room material for "' + slot + '"');
          const lit = light(), nn = n.add(bump).normalize() as N, fres = gloss.add(max(float(1).sub(rough), gloss).sub(gloss).mul(float(1).sub(abs(nn.dot(v))).pow(5)).mul(step(0.001, gloss))) as N;
          const matt = albedo.mul(lit);
          b.colorNode = slot === 'carpet' || slot === 'cloth' || slot === 'books' || slot === 'leaf' || slot === 'ceil' ? finish(matt) : finish(matt.mul(fres.oneMinus()).add(mirrored(p, reflect(v, nn), rough).mul(fres)));
        }
      }
      m.name = 'posco_lib/in_' + slot; set.set(slot, m);
      return m;
    };
    return { get, dispose() { for (const [i, t] of [lightDay, lightLamp, mirrorDay, mirrorLamp].entries()) { t.dispose(); assets.release(id(own[i]!)); } } };
  };
  return {
    outer, rooms,
    dispose() {
      for (const set of [made, ...inner.values()]) for (const m of set.values()) m.dispose();
      made.clear(); inner.clear();
      // A picture still on its way is freed on arrival. One that failed was reported to whoever asked for it.
      for (const [n, p] of shared) p.then((t) => { t.dispose(); assets.release(id(n)); }, () => {});
      shared.clear();
    },
  };
}

import { DoubleSide, MeshStandardNodeMaterial } from 'three/webgpu';
import type { Material, Node } from 'three/webgpu';
import { cameraPosition, cross, dFdx, dFdy, float, floor, fract, fwidth, max, min, mix, mx_noise_float, normalView, normalWorldGeometry, positionLocal, positionView, positionWorld, smoothstep, step, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { Surroundings } from './environment.ts';

type Num = Node<'float'>;
type Colour = Node<'vec3'>;
const hash = (p: Node<'vec2'>): Num => fract(p.dot(vec2(127.1, 311.7)).sin().mul(43758.5453));

/** Lamps of the plaza in its own frame, on both sides of the axis: posts as (across, in depth) and the row of small lights at the foot of the woods. The same numbers as lamps.* in dims/central_plaza.json; a test compares them. */
export const PLAZA_LAMPS = { posts: [[26.9, -19.4], [35.0, 2.0], [35.0, 24.6], [35.0, 48.0], [35.0, 71.0]], height: 3.75, beds: [37.1, 28.4, 71.0, 3.9] } as const;
/** Light that these lamps throw on the ground and on what grows beside them after dark. */
export function plazaPools(env: Surroundings): Colour {
  const o = positionLocal, x = o.x.abs(), d = o.z.negate(), h = PLAZA_LAMPS.height, [line, first, last, every] = PLAZA_LAMPS.beds;
  let post: Num = float(0);
  for (const [px, pd] of PLAZA_LAMPS.posts) post = post.add(x.sub(px).pow(2).add(d.sub(pd).pow(2)).add(h * h).pow(-1.5));
  const near = fract(d.sub(first).div(every).add(0.5)).sub(0.5).mul(every), bed = x.sub(line).pow(2).add(near.pow(2)).add(0.16).reciprocal().mul(0.20).mul(smoothstep(first - 2.2, first - 0.6, d)).mul(smoothstep(last + 2.2, last + 0.6, d));
  return vec3(1.0, 0.82, 0.56).mul(post.mul(h * 21)).add(vec3(1.0, 0.76, 0.42).mul(bed)).mul(smoothstep(-0.4, 0.4, o.y)).mul(env.night);
}

/** Ground, furniture and glass of the central plaza. Everything is drawn from noise and the metres stored in uv, so no picture is needed. */
export function createPlazaMaterials(env: Surroundings): Record<string, Material> {
  const made: Record<string, Material> = {}, p = positionWorld, at = uv(), far = p.distance(cameraPosition);
  const broad = mx_noise_float(p.mul(0.23)).mul(0.5).add(0.5), middle = mx_noise_float(p.mul(1.7)), grain = mx_noise_float(p.mul(61)).mul(smoothstep(16, 4, far)), speck = mx_noise_float(p.mul(170)).mul(smoothstep(7, 2, far));
  const o = positionLocal, across = o.x.abs(), deep = o.z.negate(), under = smoothstep(1.1, 0.45, o.y);
  const front = float(18.8).sub(deep).max(0), inCourt = smoothstep(44.2, 46.2, across).mul(smoothstep(70, 68, across)).mul(smoothstep(6.5, 11, deep)).mul(smoothstep(19.6, 18.9, deep));
  const lamp = (x: number): Num => vec3(across.sub(x), o.y.add(0.87), deep.sub(15.1)).length().pow(2).mul(1.3).add(0.35).reciprocal();
  const spill: Colour = vec3(1.0, 0.90, 0.66).mul(front.mul(-0.34).exp()).mul(0.42).mul(inCourt).mul(under).add(vec3(1.0, 0.80, 0.52).mul(lamp(53.5).add(lamp(61.6))).mul(0.10).mul(smoothstep(16.5, 15.4, deep))).mul(env.night).add(plazaPools(env));
  /** Turns the normal of a face by a height in metres that is drawn, not modelled. */
  const bumped = (h: Num): Colour => {
    const sx = dFdx(positionView), sy = dFdy(positionView), n = normalView, r1 = cross(sy, n), r2 = cross(n, sx), det = sx.dot(r1), g = det.sign().mul(dFdx(h).mul(r1).add(dFdy(h).mul(r2)));
    return det.abs().mul(n).sub(g).normalize() as Colour;
  };
  const add = (name: string, colour: Colour, rough: Num | number, extra: Partial<MeshStandardNodeMaterial> = {}): MeshStandardNodeMaterial => {
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), flat = max(normalWorldGeometry.y, 0), r = typeof rough === 'number' ? float(rough) : rough;
    // Rain darkens the ground and stands in shallow places.
    const pool = smoothstep(0.52, 0.66, mx_noise_float(p.mul(vec3(0.55, 1, 0.55))).mul(0.5).add(0.5)).mul(flat).mul(env.wetness);
    // undersides of openings and lintels lie in their own shade
    const shade = name === 'canvas' || name === 'soffit' || name === 'lantern' ? float(1) : smoothstep(-0.95, -0.35, normalWorldGeometry.y).mul(0.68).add(0.32);
    m.colorNode = vec4(colour.mul(shade).mul(mix(float(1), float(0.60), env.wetness)).mul(env.night.mul(-0.45).add(1)), 1); m.roughnessNode = mix(mix(r, r.mul(0.42), env.wetness), float(0.05), pool);
    // After dark the lobbies light the walk before them, the piers and the last steps; small lanterns on the piers light the stone round them.
    m.emissiveNode = colour.mul(spill);
    m.name = 'plaza/' + name; Object.assign(m, extra); made[m.name] = m; return m;
  };
  /** Joints between slabs of w by h metres in running bond. x: share of joint, y: number of the slab. */
  const slabs = (w: number, h: number, joint: number, shift = 0.5): { joint: Num; id: Num } => {
    const row = floor(at.y.div(h)), x = at.x.div(w).add(row.mul(shift)), col = floor(x), fx = fract(x).sub(0.5).abs().oneMinus().sub(0.5).mul(w), fy = fract(at.y.div(h)).sub(0.5).abs().oneMinus().sub(0.5).mul(h);
    const pixel = max(fwidth(at.x), fwidth(at.y)).max(0.0004), edge = min(fx, fy);
    return { joint: smoothstep(pixel.add(joint), float(joint * 0.4), edge).mul(float(joint).div(pixel.add(joint)).mul(1.6).min(1)), id: hash(vec2(col, row)) };
  };
  {
    // Clay-coloured concrete blocks of 20 by 10 cm in herringbone, as in the photograph of June 2025.
    const q = at.div(0.1), c = floor(q), f = fract(q), k = fract(c.x.sub(c.y).div(4)).mul(4).add(0.5).floor(), lying = step(k, 1.5), second = lying.mul(step(0.5, k)), upper = lying.oneMinus().mul(step(k, 2.5));
    const long = mix(f.y.add(upper), f.x.add(second), lying), across = mix(f.x, f.y, lying), one = c.sub(vec2(second, upper)), id = hash(one), other = hash(one.add(37));
    const pixel = max(fwidth(q.x), fwidth(q.y)).max(0.01), edge = min(min(long, float(2).sub(long)), min(across, across.oneMinus())), gap = smoothstep(pixel.mul(0.7).add(0.075), 0.02, edge).mul(smoothstep(1.1, 0.25, pixel));
    const warm = mix(vec3(0.232, 0.166, 0.128), vec3(0.310, 0.244, 0.194), id), grey = mix(vec3(0.190, 0.175, 0.165), vec3(0.420, 0.390, 0.350), other), face = mix(warm, grey, step(0.72, id).mul(0.85));
    const seen = mix(face, vec3(0.272, 0.214, 0.174), smoothstep(0.5, 1.4, pixel).mul(0.96));
    add('brick', mix(seen, vec3(0.085, 0.072, 0.060), gap.mul(0.75)).mul(broad.mul(0.22).add(0.90)).mul(middle.mul(0.07).add(grain.mul(0.16)).add(1)), 0.86);
  }
  {
    // Sawn and flamed granite: pale grey with dark mica, wide slabs.
    const s = slabs(0.9, 0.6, 0.011), stone = vec3(0.290, 0.278, 0.258).mul(s.id.mul(0.16).add(0.90)).mul(speck.mul(0.34).add(grain.mul(0.10)).add(1)).mul(middle.mul(0.05).add(broad.mul(0.14)).add(0.92));
    add('granite', mix(stone, vec3(0.120, 0.110, 0.098), s.joint.mul(0.8)), 0.78);
    // Square slabs of pinkish granite in the right-hand court.
    const r = slabs(0.9, 0.9, 0.011, 0);
    add('rose', mix(vec3(0.375, 0.300, 0.252).mul(r.id.mul(0.22).add(0.87)).mul(speck.mul(0.30).add(grain.mul(0.12)).add(1)).mul(middle.mul(0.06).add(broad.mul(0.16)).add(0.92)), vec3(0.150, 0.118, 0.098), r.joint.mul(0.8)), 0.80);
    // Ochre setts, 10 cm square, under the tables of the courts.
    const o2 = slabs(0.105, 0.105, 0.007, 0.5);
    add('ochre', mix(vec3(0.470, 0.375, 0.225).mul(o2.id.mul(0.24).add(0.86)).mul(speck.mul(0.26).add(grain.mul(0.12)).add(1)).mul(middle.mul(0.07).add(broad.mul(0.16)).add(0.92)), vec3(0.215, 0.170, 0.110), o2.joint.mul(0.75)), 0.86);
    // Treads: long stones, worn paler along the front edge.
    const t = slabs(1.5, 4, 0.006, 0);
    add('edge', mix(vec3(0.315, 0.302, 0.282).mul(t.id.mul(0.12).add(0.92)).mul(speck.mul(0.34).add(grain.mul(0.10)).add(1)).mul(middle.mul(0.06).add(broad.mul(0.12)).add(0.92)), vec3(0.13, 0.12, 0.105), t.joint.mul(0.8)), 0.80);
    add('white', vec3(0.640, 0.630, 0.605).mul(speck.mul(0.16).add(grain.mul(0.07)).add(middle.mul(0.05)).add(broad.mul(0.10)).add(0.93)), 0.72);
  }
  // Lip of a step: rubbed pale in front, then the dark joint to the stone behind it.
  add('nosing', mix(vec3(0.440, 0.425, 0.398).mul(speck.mul(0.30).add(grain.mul(0.10)).add(1)), vec3(0.070, 0.064, 0.056), smoothstep(0.036, 0.042, at.y)), 0.7);
  {
    // Rock-faced granite in even courses of 38 cm, each parted from the next by a thin smooth band; long blocks in running bond.
    const high = 0.385, long = 0.92, row = floor(at.y.div(high)), fy = fract(at.y.div(high)).mul(high), x = at.x.div(long).add(row.mul(0.5)), id = hash(vec2(floor(x), row)), fx = fract(x).sub(0.5).abs().oneMinus().sub(0.5).mul(long);
    const pixel = max(fwidth(at.x), fwidth(at.y)).max(0.0004), near = smoothstep(38, 9, far), band = smoothstep(pixel.add(0.058), float(0.050).sub(pixel.mul(0.5)), fy);
    const edge = min(fx, min(fy.sub(0.055), float(high).sub(fy))).max(0), q = vec3(at.x.mul(1), at.y, id.mul(23));
    // A broken face: blunt lumps with sharp ridges between them, swelling from its margin.
    const lump = mx_noise_float(q.mul(4.2)), chip = mx_noise_float(q.mul(vec3(9, 15, 9))).abs().oneMinus(), relief = smoothstep(0, 0.075, edge).mul(lump.mul(0.026).add(chip.mul(0.020)).add(0.026)).add(mx_noise_float(q.mul(37)).mul(0.0022)).mul(band.oneMinus());
    const joint = smoothstep(pixel.add(0.007), 0.002, fx).mul(band.oneMinus()).mul(float(0.009).div(pixel.add(0.009))), under2 = smoothstep(0.045, 0.0, float(high).sub(fy)).mul(0.25).add(smoothstep(0.03, 0, fy.sub(0.055).abs()).mul(0.30)).mul(band.oneMinus());
    const face = vec3(0.232, 0.218, 0.196).mul(id.mul(0.20).add(0.88)).mul(lump.mul(0.16).add(chip.mul(0.22)).add(0.86)), smooth = vec3(0.350, 0.333, 0.306);
    // Rain has drawn dark runs down from the coping.
    const run = smoothstep(0.35, 0.75, mx_noise_float(vec3(at.x.mul(3.6), at.y.mul(0.35), 5)).mul(0.5).add(0.5)).mul(smoothstep(0.2, 3.1, o.y)).mul(0.17);
    const m = add('block', mix(face, smooth, band).mul(joint.mul(-0.6).add(1)).mul(under2.oneMinus()).mul(run.oneMinus()).mul(speck.mul(0.30).add(grain.mul(0.12)).add(1)).mul(broad.mul(0.12).add(0.94)), 0.88);
    m.normalNode = mix(normalView, bumped(relief), near).normalize();
  }
  {
    // Ceiling of the walk: narrow pale metal slats.
    const v = at.y.div(0.11), px = fwidth(v).max(0.02), gap = smoothstep(float(0.10).add(px), float(0.10).sub(px), fract(v).sub(0.5).abs().oneMinus().sub(0.5));
    add('soffit', mix(vec3(0.300, 0.305, 0.285), vec3(0.045, 0.045, 0.042), gap.mul(0.8)), 0.6);
    const hem = smoothstep(0.035, 0.012, at.x.sub(0.5).abs().oneMinus().sub(0.5)).mul(0.16).add(smoothstep(0.055, 0.045, at.y.sub(0.10).abs()).mul(smoothstep(0.030, 0.040, at.y.sub(0.10).abs())).mul(0.14)), weave = mx_noise_float(p.mul(vec3(90, 14, 90))).mul(smoothstep(7, 2, far)).mul(0.06), stain = smoothstep(0.35, 0.8, broad).mul(at.y.oneMinus()).mul(0.10);
    const cloth = vec3(0.690, 0.675, 0.635).mul(hem.oneMinus()).mul(weave.add(1)).mul(stain.oneMinus()).mul(middle.mul(0.04).add(1)), sheet = add('canvas', cloth, 0.9, { side: DoubleSide });
    // the sun shines through the cloth, so that its underside is not grey
    sheet.emissiveNode = cloth.mul(vec3(1.0, 0.93, 0.80)).mul(smoothstep(0.1, -0.5, normalWorldGeometry.y)).mul(max(env.sun.y, 0)).mul(env.night.oneMinus()).mul(0.42);
    const l = add('lantern', vec3(0.42, 0.40, 0.34), 0.4); l.emissiveNode = vec3(1.0, 0.78, 0.46).mul(env.night).mul(3.2);
  }
  {
    // Mown lawn: patches of older grass and, close by, single blades as fine streaks.
    const blades = mx_noise_float(p.mul(vec3(48, 1, 48))).mul(smoothstep(22, 5, far)), tuft = mx_noise_float(p.mul(vec3(7.5, 1, 7.5))).mul(smoothstep(60, 15, far));
    const green = mix(vec3(0.052, 0.096, 0.024), vec3(0.112, 0.158, 0.040), broad.mul(0.55).add(middle.mul(0.22)).add(0.18).clamp(0, 1));
    add('lawn', green.mul(blades.mul(0.55).add(tuft.mul(0.28)).add(1).max(0.3)), 0.95).aoNode = float(0.8);
    const straw = mx_noise_float(p.mul(vec3(75, 1, 21)));
    add('soil', mix(vec3(0.048, 0.070, 0.022), mix(vec3(0.060, 0.041, 0.027), vec3(0.150, 0.086, 0.040), smoothstep(0.30, 0.45, straw).mul(0.7)), smoothstep(0.30, 0.62, broad.add(middle.mul(0.35)))).mul(grain.mul(0.4).add(1)), 1).aoNode = float(0.8);
  }
  {
    // Red-brown hardwood boards, 9 cm wide with open gaps.
    const v = at.y.div(0.095), board = floor(v), id = hash(vec2(board, 3)), pixel = fwidth(v).max(0.01), gap = smoothstep(pixel.add(0.05), 0.02, fract(v).sub(0.5).abs().oneMinus().sub(0.5)).mul(smoothstep(1.2, 0.3, pixel));
    const fibre = mx_noise_float(vec3(at.x.mul(3.5), v.mul(9), id.mul(40))), wood = mix(vec3(0.140, 0.056, 0.030), vec3(0.250, 0.112, 0.060), id.mul(0.7).add(fibre.mul(0.25)).add(0.15).clamp(0, 1));
    add('deck', mix(wood, vec3(0.018, 0.010, 0.008), gap.mul(0.9)).mul(broad.mul(0.14).add(0.92)), 0.62);
  }
  add('steel', vec3(0.018, 0.019, 0.021), 0.42);
  add('nozzle', vec3(0.115, 0.112, 0.105).mul(grain.mul(0.2).add(1)), 0.45, { metalness: 0.6 });
  {
    // Shop and hall behind dark glass: seen from outside a dim room with rows of ceiling lights, brighter after dark.
    const eye = p.sub(cameraPosition).normalize(), up = eye.y.max(0), n = normalWorldGeometry, slant = float(1).sub(eye.dot(n).abs()).pow(4), upright = smoothstep(0.7, 0.3, n.y.abs());
    const reach = float(2.2).div(up.max(0.04)), spot = p.xz.add(eye.xz.mul(reach)), cell = fract(spot.div(vec2(2.4, 1.8))).sub(0.5).abs(), lights = smoothstep(0.17, 0.11, max(cell.x, cell.y)).mul(smoothstep(0.03, 0.10, up)).mul(smoothstep(24, 6, reach));
    const on = max(env.night, 0.45), room = mix(vec3(0.030, 0.034, 0.032), vec3(0.105, 0.092, 0.060), mx_noise_float(vec3(spot.mul(0.35), 2)).mul(0.5).add(0.5)).mul(on).add(vec3(1.0, 0.90, 0.68).mul(lights).mul(on).mul(0.75)).mul(upright);
    const back = eye.reflect(n), sky = mix(vec3(0.10, 0.12, 0.08), vec3(0.58, 0.70, 0.84), smoothstep(0.12, 0.30, back.y.add(mx_noise_float(back.mul(5)).mul(0.08)))).mul(env.night.oneMinus()).mul(env.rain.mul(-0.4).add(1));
    const m = add('pane', vec3(0.012, 0.015, 0.016), 0.06, { side: DoubleSide }); m.emissiveNode = room.add(sky.mul(slant.mul(0.85).add(0.09)));
  }
  return made;
}

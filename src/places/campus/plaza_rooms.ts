import { DoubleSide, MeshBasicNodeMaterial } from 'three/webgpu';
import type { Material, Node, Texture } from 'three/webgpu';
import { cameraPosition, float, floor, fract, fwidth, max, min, mix, modelWorldMatrixInverse, mx_noise_float, normalWorldGeometry, positionLocal, positionWorld, smoothstep, step, texture, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { Surroundings } from './environment.ts';
import type { Mirror } from './materials.ts';

type Num = Node<'float'>;
type Colour = Node<'vec3'>;
const hash = (p: Node<'vec2'>): Num => fract(p.dot(vec2(127.1, 311.7)).sin().mul(43758.5453));

/**
 * Basement under the central plaza. All light is baked: r daylight from courts and skylights, g ceiling lamps, which burn
 * day and night down here, b the lit green wall of the passage. Patterns are drawn from the metres stored in uv.
 */
export function createPlazaRooms(env: Surroundings, light: Texture, prints: Texture, mirror: Mirror): Record<string, Material> {
  if (!mirror.grid || !mirror.passage || !mirror.halls || !mirror.lounge || !mirror.strips || mirror.floor === undefined) throw new Error('the basement of the plaza needs the lamps, the passage and the floor that its polished floor mirrors');
  prints.anisotropy = 8; prints.needsUpdate = true;
  const made: Record<string, Material> = {}, n = normalWorldGeometry, p = positionWorld, o = positionLocal, at = uv(), far = p.distance(cameraPosition), eye = cameraPosition.sub(p).normalize();
  const add = (name: string, colour: Colour): void => { const m = new MeshBasicNodeMaterial(); m.colorNode = vec4(colour, 1); m.name = 'campus/in_' + name; made[m.name] = m; };
  const baked = texture(light, uv(1)), sky = env.night.oneMinus().mul(env.rain.mul(-0.55).add(1));
  const day = baked.x.mul(baked.x).mul(1.6), lamps = baked.y.mul(baked.y).mul(1.6), glow = baked.z.mul(baked.z).mul(1.6);
  const LIME = vec3(0.47, 0.70, 0.010), PANEL = vec3(0.760, 1.140, -0.200), WHITE = vec3(1.0, 0.965, 0.90);
  const within = (x: Num, z: Num, r: readonly number[]): Num => step(r[0]!, x).mul(step(x, r[1]!)).mul(step(r[2]!, z)).mul(step(z, r[3]!)), lounge = mirror.lounge, inLounge = within(o.x, o.z, [lounge[0]! - 0.05, lounge[1]! + 0.05, lounge[2]! - 0.05, lounge[3]! + 0.05]);
  const lit = vec3(0.90, 0.96, 1.0).mul(day.div(day.mul(1.1).add(1)).mul(1.35).pow(0.8)).mul(sky).mul(0.52).add(WHITE.mul(lamps.pow(0.82)).mul(1.06)).add(LIME.mul(glow.pow(0.8)).mul(0.95)).add(0.010).mul(mix(vec3(1, 1, 1), vec3(2.90, 2.60, 2.10), inLounge));
  const facing = n.dot(eye).abs(), grazing = facing.oneMinus().pow(5);
  const height = o.y.sub(mirror.floor), grain = mx_noise_float(p.mul(58)).mul(smoothstep(12, 3, far));

  // What the polished floor shows: the ray to the ceiling meets the grid of lamps, or before that the glass of the courts or a lit wall.
  const [gx, dx, gz, dz, half, top] = mirror.grid as [number, number, number, number, number, number], [ax, bx, za, zb, low, roof] = mirror.passage as [number, number, number, number, number, number];
  const uneven = vec3(mx_noise_float(p.mul(vec3(2.6, 1, 2.6))), 0, mx_noise_float(p.mul(vec3(2.6, 1, 2.6)).add(17))).mul(0.0018);
  const ray = modelWorldMatrixInverse.mul(vec4(vec3(eye.x.negate(), eye.y, eye.z.negate()).add(uneven).normalize(), 0)).xyz.normalize().toVar();
  const off = (v: Num, start: number, every: number): Num => fract(v.sub(start).div(every).add(0.5)).sub(0.5).abs().mul(every);
  /** Picture of a rectangle in the ceiling. A nearly smooth floor draws it out towards the eye. */
  const patch = (dx: Num, dz: Num, hx: number, hz: number, reach: Num): Num => {
    const s = reach.mul(0.012).add(0.02), draw = float(1).div(ray.y.max(0.12)), sx = s.mul(ray.x.abs().mul(draw).add(1)), sz = s.mul(ray.z.abs().mul(draw).add(1));
    return smoothstep(float(hx).add(sx), float(hx).sub(sx), dx).mul(smoothstep(float(hz).add(sz), float(hz).sub(sz), dz)).mul(float(hx).div(sx.add(hx))).mul(float(hz).div(sz.add(hz)));
  };
  const reach = float(top).sub(o.y).div(ray.y.max(0.02)), hit = o.add(ray.mul(reach));
  // Behind a wall there is no lamp to mirror.
  let open: Num = float(0);
  for (const r of mirror.halls) open = open.add(within(hit.x, hit.z, r));
  const inLamp = patch(off(hit.x, gx, dx), off(hit.z, gz, dz), half, half, reach).mul(open.min(1));
  const [sx0, sdx, sz0, sdz, shx, shz, high] = mirror.strips as [number, number, number, number, number, number, number];
  const reach2 = float(high).sub(o.y).div(ray.y.max(0.02)), hit2 = o.add(ray.mul(reach2)), inStrip = patch(off(hit2.x, sx0, sdx), off(hit2.z, sz0, sdz), shx, shz, reach2).mul(within(hit2.x, hit2.z, mirror.lounge));
  /** Share of the ray that meets a lit rectangle in a wall of constant z, and how soft its picture is. */
  const wall = (z: number, x0: number, x1: number, y0: number, y1: number): { hit: Num; x: Num; y: Num; t: Num } => {
    const t = float(z).sub(o.z).div(ray.z.abs().max(0.002).mul(ray.z.sign())), q = o.add(ray.mul(t)), s = t.mul(0.09).add(0.04).max(0.04);
    return { x: q.x, y: q.y, t, hit: step(0.02, t).mul(smoothstep(float(x0).sub(s), float(x0).add(s), q.x)).mul(smoothstep(float(x1).add(s), float(x1).sub(s), q.x)).mul(smoothstep(float(y0).sub(s), float(y0).add(s), q.y)).mul(smoothstep(float(y1).add(s), float(y1).sub(s), q.y)) };
  };
  const dull = vec3(0.50, 0.49, 0.46).mul(0.36);
  let seen: Colour = WHITE.mul(4.6).mul(inLamp).mul(smoothstep(40, 14, reach)).add(dull);
  const green = wall(za, ax, bx, low, roof), mosaic = wall(zb, ax, bx, low, roof);
  // The two lit walls, drawn from metres along the wall and height over the floor, so that the floor shows every panel where it stands.
  const limeAt = (u: Num, v: Num): Colour => { const tube = fract(u.div(0.55)).sub(0.5).abs(), rib = smoothstep(0.485, 0.496, fract(u.div(1.1)).sub(0.5).abs()); return PANEL.mul(smoothstep(0, 0.5, tube).mul(-0.24).add(1.10)).mul(smoothstep(0.0, 0.5, v).mul(0.15).add(0.92)).mul(rib.mul(-0.8).add(1)); };
  const squaresAt = (u: Num, v: Num): Colour => {
    const c = vec2(u, v).div(0.30), big = floor(c.div(2)), joined = step(0.62, hash(big)), one = mix(floor(c), big.mul(2).add(0.25), joined), f = mix(fract(c), fract(c.div(2)), joined).sub(0.5).abs(), kind = hash(one.add(3)), panel = smoothstep(0.46, 0.43, max(f.x, f.y));
    return mix(vec3(0.014, 0.013, 0.015), mix(mix(PANEL.mul(0.95), vec3(0.620, -0.060, 0.700), step(0.42, kind)), vec3(0.020, 0.018, 0.022), step(0.74, kind)), panel);
  };
  // Where the uv of these walls begins, see side() in kit/concourse.py: the lime wall is walked towards -x, the other towards +x.
  const limeU = (x: Num): Num => float(bx).sub(x).add(bx - za), squaresU = (x: Num): Num => x.sub(ax).add(ax - zb);
  seen = mix(seen, limeAt(limeU(green.x), green.y.sub(mirror.floor)), green.hit); seen = mix(seen, squaresAt(squaresU(mosaic.x), mosaic.y.sub(mirror.floor)), mosaic.hit);
  for (const [z, x0, x1, y0, y1] of (mirror.panes ?? []) as [number, number, number, number, number][]) {
    const a = wall(z, x0, x1, y0, y1);
    seen = seen.add(vec3(0.74, 0.86, 1.0).mul(1.1).mul(sky).mul(a.hit).mul(smoothstep(22, 8, a.t)));
  }
  const level = smoothstep(0.9, 0.99, n.y), sheen = (base: number): Colour => seen.mul(facing.oneMinus().pow(4).mul(0.60).add(base)).mul(level);
  /** Joint between square tiles and a number for each of them. */
  const tiles = (q: Node<'vec2'>, w: number, h: number, wide: number): { joint: Num; id: Num } => {
    const c = q.div(vec2(w, h)), f = fract(c).sub(0.5).abs().oneMinus().sub(0.5), e = min(f.x.mul(w), f.y.mul(h)), pixel = max(fwidth(q.x), fwidth(q.y)).max(0.0004);
    return { joint: smoothstep(pixel.add(wide), float(wide * 0.4), e).mul(float(wide).div(pixel.add(wide)).mul(1.7).min(1)), id: hash(floor(c)) };
  };

  {
    // Polished beige limestone, 60 cm slabs with soft clouds and thin veins; red-brown granite bands.
    const t = tiles(at, 0.6, 0.6, 0.0022), turn = t.id.mul(37), cloud = mx_noise_float(vec3(at.x.mul(1.9), at.y.mul(1.9), turn)), vein = smoothstep(0.055, 0.0, mx_noise_float(vec3(at.x.mul(1.3), at.y.mul(2.7), turn.add(9))).abs());
    const slab = vec3(0.520, 0.468, 0.388).mul(t.id.mul(0.10).add(0.95)).mul(cloud.mul(0.10).add(1)).mul(vein.mul(-0.09).add(1)).mul(grain.mul(0.03).add(1));
    add('floor', mix(slab, vec3(0.20, 0.18, 0.15), t.joint.mul(0.75)).mul(lit).add(sheen(0.072)));
    add('band', vec3(0.088, 0.036, 0.031).mul(mx_noise_float(p.mul(130)).mul(smoothstep(8, 2, far)).mul(0.6).add(grain.mul(0.3)).add(1)).mul(lit).add(sheen(0.050)));
    // Poured resin floor of the lounge.
add('amber', vec3(0.440, 0.232, 0.044).mul(mx_noise_float(p.mul(vec3(0.8, 1, 0.8))).mul(0.10).add(mx_noise_float(p.mul(vec3(3.1, 1, 3.1))).mul(0.06)).add(1)).mul(lit).add(vec3(0.62, 0.52, 0.38).mul(0.75).add(WHITE.mul(9).mul(inStrip)).mul(facing.oneMinus().pow(3).mul(0.62).add(0.055)).mul(level)));
  }
  add('gloss', vec3(0.030, 0.030, 0.031).mul(grain.mul(0.2).add(1)).mul(lit).add(seen.mul(facing.oneMinus().pow(3).mul(0.62).add(0.110)).mul(level)));
  add('black', vec3(0.075, 0.070, 0.074).mul(lit.dot(vec3(0.333, 0.333, 0.333)).mul(0.9).add(0.12)));
  {
    // Square boards of brown wood with narrow dark joints.
    const c = at.div(0.92), f = fract(c).sub(0.5).abs(), id = hash(floor(c)), along = mix(at.x, at.y, step(0.5, id)), fibre = mx_noise_float(vec3(mix(at.y, at.x, step(0.5, id)).mul(26), along.mul(1.5), id.mul(20)));
    add('panel', mix(mix(vec3(0.215, 0.105, 0.046), vec3(0.330, 0.180, 0.085), id.mul(0.5).add(fibre.mul(0.35)).add(0.25).clamp(0, 1)), vec3(0.022, 0.014, 0.010), smoothstep(0.486, 0.492, max(f.x, f.y))).mul(lit).add(lit.mul(grazing.mul(0.10).add(0.006))));
  }
  add('plaster', vec3(0.700, 0.690, 0.650).mul(mx_noise_float(p.mul(0.5)).mul(0.035).add(mx_noise_float(p.mul(3.3)).mul(0.012)).add(1)).mul(lit));
  {
    // Mineral fibre boards with worm holes; fields of punched metal in between, a pattern that repeats with the lamps.
    const t = tiles(at, 0.6, 0.6, 0.003), worm = smoothstep(0.34, 0.52, mx_noise_float(vec3(at.x.mul(46), at.y.mul(24), 3))).mul(smoothstep(8, 3, far));
    const field = step(fract(at.x.sub(gx).div(dx)).sub(0.5).abs(), 0.24).mul(step(fract(at.y.add(gz).div(dz)).sub(0.5).abs(), 0.30)), d = fract(at.div(0.05)).sub(0.5).abs(), hole = smoothstep(0.34, 0.26, max(d.x, d.y)).mul(smoothstep(9, 4, far)).add(smoothstep(4, 9, far).mul(0.36));
    const board = vec3(0.900, 0.890, 0.850).mul(worm.mul(-0.20).add(1)), metal = vec3(0.780, 0.780, 0.750).mul(hole.mul(-0.42).add(1));
    add('ceiling', mix(mix(board, metal, field), vec3(0.42, 0.42, 0.40), t.joint.mul(0.55)).mul(lit));
    // White slats of the lounge ceiling with dark gaps.
    const v = at.y.div(0.10), pixel = fwidth(v).max(0.02), gap = smoothstep(float(0.17).add(pixel), float(0.17).sub(pixel), fract(v).sub(0.5).abs());
    add('slat', mix(vec3(0.72, 0.70, 0.65), vec3(0.26, 0.22, 0.17), gap.mul(0.8)).mul(lit).mul(1.7));
  }
  add('lamp', WHITE.mul(1.9));
  add('metal', vec3(0.115, 0.118, 0.120).mul(lit).mul(n.y.mul(0.35).add(1)).add(lit.mul(grazing.mul(0.18).add(0.012))));
  add('grey', vec3(0.140, 0.142, 0.146).mul(grain.mul(0.10).add(1)).mul(lit).mul(n.y.mul(0.20).add(0.92)).add(lit.mul(grazing.mul(0.05))));
  add('felt', vec3(0.075, 0.088, 0.084).mul(mx_noise_float(p.mul(9)).mul(0.12).add(grain.mul(0.25)).add(1)).mul(lit));
  /**
   * A shop behind glass. The line of sight is followed to its back wall, side walls, floor and ceiling and to a low shelf in its middle.
   * at.x holds metres along the front plus 256 times the number of the drawn wall, see shown() in kit/concourse.py and textures/shop_art.py.
   */
  const shop = floor(at.x.div(256)), along = at.x.sub(shop.mul(256)), ROOM = 4.5, DEEP = 3.0, TALL = 2.6;
  const roomBehind = (() => {
    const g = eye.negate(), dx = g.x.mul(n.z).sub(g.z.mul(n.x)), dy = g.y, dn = g.dot(n).negate().max(0.03), x0 = fract(along.div(ROOM)).mul(ROOM), y0 = height;
    const tz = float(DEEP).div(dn), tx = mix(x0.negate(), float(ROOM).sub(x0), step(0, dx)).div(dx.abs().max(0.0005).mul(dx.sign())).abs(), ty = mix(y0.negate(), float(TALL).sub(y0), step(0, dy)).div(dy.abs().max(0.0005).mul(dy.sign())).abs();
    const t = min(tz, min(tx, ty)), x = x0.add(dx.mul(t)), y = y0.add(dy.mul(t)), z = dn.mul(t), isBack = step(tz, min(tx, ty)), isSide = step(tx, min(tz, ty)).mul(isBack.oneMinus()), up = step(0, dy);
    const art = (u: Num, v: Num, t2: Num, slant: Num): Colour => {
      const column = fract(shop.div(2)).mul(2), row = floor(shop.div(2)), level = far.add(t2).mul(0.0011 * 227).div(slant.max(0.25)).max(1).log2().min(4);
      return texture(prints, vec2(column.add(u.div(ROOM).clamp(0.012, 0.988)).div(2), row.add(v.div(2.25).clamp(0.02, 0.98).oneMinus()).mul(512).add(2048).div(4096))).level(level).xyz;
    };
    const panel = smoothstep(0.17, 0.15, max(fract(x.div(1.5)).sub(0.5).abs(), fract(z.div(1.5)).sub(0.5).abs())), ceiling = mix(vec3(0.62, 0.62, 0.59), vec3(1.9, 1.86, 1.75), panel);
    const tile = smoothstep(0.012, 0.004, min(fract(x.div(0.6)).sub(0.5).abs().oneMinus().sub(0.5), fract(z.div(0.6)).sub(0.5).abs().oneMinus().sub(0.5))).mul(0.25), ground = vec3(0.42, 0.39, 0.34).mul(tile.oneMinus()).add(smoothstep(0.30, 0.05, fract(x.div(1.5)).sub(0.5).abs()).mul(0.20));
    const back = art(x, y, t, dn), side = art(mix(z.mul(0.93).add(0.2), float(3.0).sub(z.mul(0.93)), step(0, dx)), y, t, dx.abs()).mul(0.80);
    // Corners and the foot of the walls lie in shade.
    const corner = smoothstep(0, 0.35, min(x, float(ROOM).sub(x))).mul(0.25).add(0.75), foot = smoothstep(0, 0.4, y).mul(0.3).add(0.7);
    let room: Colour = mix(mix(mix(ground, ceiling, up), side.mul(foot), isSide), back.mul(corner).mul(foot), isBack).mul(z.mul(-0.07).exp());
    // A low shelf with goods, or a counter in rooms where people are served.
    const served = step(2.5, shop).mul(step(shop, 4.5)).add(step(6.5, shop)), mz = 0.95, high = 1.02, tm = float(mz).div(dn), mx = x0.add(dx.mul(tm)), my = y0.add(dy.mul(tm)), hit3 = step(0.5, mx).mul(step(mx, ROOM - 0.9)).mul(step(0, my)).mul(step(my, high)).mul(step(tm, t));
    const wood = mix(vec3(0.46, 0.30, 0.16), vec3(0.66, 0.65, 0.61), step(0.93, my)).mul(mx_noise_float(vec3(mx.mul(2), my.mul(34), 1)).mul(0.10).add(0.95));
    const tt = float(high).sub(y0).div(dy.min(-0.0005)), topZ = dn.mul(tt), topX = x0.add(dx.mul(tt)), hitTop = step(topZ, mz + 0.5).mul(step(mz, topZ)).mul(step(0.5, topX)).mul(step(topX, ROOM - 0.9)).mul(step(dy, -0.0005));
    room = mix(mix(room, vec3(0.56, 0.55, 0.52), hitTop), mix(art(mx.mul(0.55).add(1.9), my.mul(0.98).add(0.06), tm, dn).mul(0.95), wood, served), hit3);
    return room;
  })();
  /** A bare passage behind doors at the end of what is built. */
  const passageBehind = (() => {
    const g = eye.negate(), dx = g.x.mul(n.z).sub(g.z.mul(n.x)), dy = g.y, dn = g.dot(n).negate().max(0.03), x0 = fract(at.x.div(4)).mul(4), tz = float(11).div(dn), tx = mix(x0.negate(), float(4).sub(x0), step(0, dx)).div(dx.abs().max(0.0005).mul(dx.sign())).abs(), ty = mix(height.negate(), float(2.5).sub(height), step(0, dy)).div(dy.abs().max(0.0005).mul(dy.sign())).abs();
    const t = min(tz, min(tx, ty)), x = x0.add(dx.mul(t)), y = height.add(dy.mul(t)), z = dn.mul(t), isBack = step(tz, min(tx, ty)), isSide = step(tx, min(tz, ty)).mul(isBack.oneMinus()), panel = smoothstep(0.17, 0.15, max(fract(x.div(1.5)).sub(0.5).abs(), fract(z.div(1.5)).sub(0.5).abs()));
    const back = mix(vec3(0.58, 0.57, 0.53), vec3(0.10, 0.11, 0.11), step(fract(x.div(1.1)).sub(0.5).abs(), 0.42).mul(step(y, 2.1)).mul(0.8)), side = mix(vec3(0.62, 0.60, 0.55), vec3(0.088, 0.036, 0.031), step(fract(y.div(0.8)), 0.10));
    return mix(mix(mix(vec3(0.50, 0.465, 0.40), mix(vec3(0.66, 0.66, 0.63), vec3(1.9, 1.86, 1.75), panel), step(0, dy)), side.mul(0.86), isSide), back, isBack).mul(z.mul(-0.10).exp());
  })();
  {
    // Shop front of the corridor: solid teal glass below, a clear band one looks through, frosted glass above. Fronts without a name are frosted all over, with clear lines.
    const bay = floor(along.div(1.5)), solid = vec3(0.092, 0.190, 0.172).mul(hash(vec2(bay, 1)).mul(0.25).add(0.88)), lines = smoothstep(0.10, 0.20, fract(at.y.div(0.14)).sub(0.5).abs()).mul(smoothstep(24, 8, far)).mul(0.13).add(0.92);
    const dim = mx_noise_float(vec3(along.mul(0.9), at.y.mul(0.7), shop)).mul(0.14).add(1), frost = vec3(0.235, 0.350, 0.325).mul(lines).mul(dim), blind = step(7.5, shop), window = step(0.95, height).mul(step(height, 2.10)).mul(blind.oneMinus());
    const glassy = mix(mix(solid.mul(lit).mul(1.15), frost.mul(lit).add(vec3(0.05, 0.075, 0.07)), step(0.95, height)), roomBehind.mul(vec3(0.80, 0.86, 0.83)), window);
    add('shop', glassy.add(lit.mul(grazing.mul(0.42).add(0.022))));
    add('entry', roomBehind.mul(0.92).add(lit.mul(grazing.mul(0.42).add(0.020))));
    add('night', roomBehind.mul(0.17).add(lit.mul(grazing.mul(0.50).add(0.022))));
    add('hallway', passageBehind.mul(0.55).add(lit.mul(grazing.mul(0.45).add(0.014))));
  }
  add('cream', vec3(0.760, 0.715, 0.560).mul(mx_noise_float(p.mul(0.7)).mul(0.03).add(1)).mul(lit).mul(n.y.mul(0.12).add(0.95)));
  {
    // Lit wall of the passage: lime glass, brighter behind each tube. The wall opposite mixes lime and pink squares.
    add('green', limeAt(at.x, at.y));
    add('mosaic', squaresAt(at.x, at.y).add(lit.mul(grazing.mul(0.20).add(0.008))));
  }
  {
    // Beige stone round the columns with red-brown bands.
    const cloud = mx_noise_float(p.mul(2.3)).mul(0.09).add(grain.mul(0.03)).add(1);
    let band: Num = float(0);
    for (const h of [0.06, 0.86, 1.60, 2.34, 2.84]) band = band.add(step(height.sub(h).abs(), 0.065));
    const course = smoothstep(0.004, 0.0015, fract(height.div(0.37)).sub(0.5).abs().mul(0.37)).mul(0.25);
    add('column', mix(vec3(0.560, 0.520, 0.450).mul(cloud).mul(course.oneMinus()), vec3(0.088, 0.036, 0.031), band.min(1)).mul(lit).add(lit.mul(grazing.mul(0.30).add(0.022))));
  }
  {
    // Oak: boards 14 cm wide with fine grain along them.
    const board = floor(at.y.div(0.14)), id = hash(vec2(board, 7)), fibre = mx_noise_float(vec3(at.x.mul(1.6), at.y.mul(38), id.mul(30))), ring = mx_noise_float(vec3(at.x.mul(0.7), at.y.mul(7), id.mul(19))), gap = smoothstep(0.012, 0.004, fract(at.y.div(0.14)).sub(0.5).abs().oneMinus().sub(0.5).mul(0.14)).mul(smoothstep(9, 3, far));
    add('wood', mix(vec3(0.300, 0.165, 0.070), vec3(0.470, 0.290, 0.140), id.mul(0.45).add(fibre.mul(0.30)).add(ring.mul(0.22)).add(0.32).clamp(0, 1)).mul(gap.mul(-0.38).add(1)).mul(lit).mul(n.y.mul(0.10).add(0.95)).add(lit.mul(grazing.mul(0.08).add(0.006))));
    add('beech', mix(vec3(0.330, 0.190, 0.085), vec3(0.440, 0.270, 0.130), fibre.mul(0.5).add(0.5)).mul(lit).mul(n.y.mul(0.16).add(0.92)));
    // Doors of brown board in a black frame.
    const c = vec2(at.x.div(0.62), at.y.div(0.575)), f = fract(c).sub(0.5).abs(), post = step(0.44, fract(at.x.div(1.86)).sub(0.5).abs());
    add('locker', mix(vec3(0.265, 0.128, 0.052).mul(hash(floor(c)).mul(0.22).add(0.88)).mul(mx_noise_float(vec3(at.x.mul(30), at.y.mul(2), 1)).mul(0.08).add(1)), vec3(0.012, 0.011, 0.010), max(smoothstep(0.478, 0.488, max(f.x, f.y)), post)).mul(lit).add(lit.mul(grazing.mul(0.08))));
  }
  {
    const row = floor(at.x), tone = mix(mix(mix(vec3(0.440, 0.105, 0.120), vec3(0.520, 0.190, 0.030), step(0.5, row)), vec3(0.150, 0.190, 0.045), step(1.5, row)), vec3(0.030, 0.095, 0.270), step(2.5, row));
    add('cloth', tone.mul(mx_noise_float(p.mul(150)).mul(smoothstep(6, 2, far)).mul(0.30).add(1)).mul(lit).mul(n.y.mul(0.15).add(0.92)));
  }
  add('glow', texture(prints, at).xyz.mul(1.15).add(lit.mul(0.05)));
  add('print', texture(prints, at).xyz.mul(lit));
  add('dark', vec3(0.030, 0.024, 0.019).mul(lit));
  add('glaze', vec3(0.32, 0.31, 0.29).mul(lit).mul(facing.mul(0.5).add(0.6)));
  const rib = smoothstep(0.16, 0.0, at.y.sub(0.5).abs());
  add('leaf', mix(vec3(0.030, 0.072, 0.022), vec3(0.085, 0.125, 0.035), at.x).mul(rib.mul(0.6).add(0.85)).mul(lit).mul(n.y.abs().mul(0.7).add(0.75)));
  // Glass of the skylights from below.
  add('pane', mix(vec3(0.0035, 0.0045, 0.008), mix(vec3(0.62, 0.78, 1.0), vec3(0.90, 0.94, 0.97), mx_noise_float(p.mul(0.35)).mul(0.5).add(0.5)).mul(1.15), sky));
  const clear = new MeshBasicNodeMaterial({ transparent: true, side: DoubleSide, depthWrite: false }), slant = facing.oneMinus().pow(4);
  clear.colorNode = vec4(mix(vec3(0.055, 0.052, 0.044), vec3(0.50, 0.62, 0.68), sky), slant.mul(0.55).add(mix(float(0.16), float(0.09), sky))); clear.name = 'campus/in_clear'; made[clear.name] = clear;
  return made;
}

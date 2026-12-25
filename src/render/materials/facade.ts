import type { Node } from 'three/webgpu';
import { abs, attribute, cameraPosition, clamp, cross, dot, float, floor, fract, hash, max, min, mix, normalWorldGeometry, normalize, positionWorld, smoothstep, step, uv, vec2, vec3 } from 'three/tsl';
import { U } from '../uniforms.ts';
import { FACADES } from './surfaces.ts';

type F = Node<'float'>; type V2 = Node<'vec2'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
/** 1 inside [a, b], with an edge as wide as one pixel so distant windows fade instead of flickering. */
const band = (x: F, a: F, b: F, soft: F): F => smoothstep(a.sub(soft), a.add(soft), x).mul(smoothstep(b.sub(soft), b.add(soft), x).oneMinus()) as unknown as F;

/** A furnished room traced behind a flat pane. at: metres on the wall, cell: size of the opening's grid cell, id: random 0..1 per room. */
export function room(at: V2, cell: V2, id: F, lit: F): V3 {
  const n = normalWorldGeometry, right = normalize(cross(vec3(0, 1, 0), n)), v = normalize(positionWorld.sub(cameraPosition)), d = vec3(dot(v, right), v.y, dot(v, n).negate().max(0.05)), size = vec3(cell, 3.2);
  const p = vec3(fract(at.div(cell)).mul(cell), 0), t = max(size.sub(p).div(d), p.negate().div(d)), near0 = min(t.x, min(t.y, t.z)), hit = clamp(p.add(d.mul(near0)).div(size), 0, 1);
  const back = step(0.985, hit.z), floorSide = step(hit.y, 0.015), ceiling = step(0.985, hit.y), pick = (k: number): F => hash(id.mul(k)) as unknown as F, warm = mix(vec3(1, 0.64, 0.33), vec3(0.86, 0.92, 0.94), step(0.74, pick(91.7))), wall = mix(vec3(0.5, 0.42, 0.33), vec3(0.4, 0.43, 0.43), pick(31.1));
  const u = hit.x.mul(cell.x), h = hit.y.mul(cell.y), far = max(at.x.fwidth(), at.y.fwidth()).clamp(0.002, 0.5), sharp = smoothstep(0.09, 0.02, far), line = (x: Node, a: number, b: number): F => band(x as unknown as F, float(a) as unknown as F, float(b) as unknown as F, far as unknown as F);
  // Back wall: a shelf with books in some rooms, a framed picture in others.
  const row = h.div(0.34), spine = hash(floor(u.div(0.06)).add(floor(row).mul(37.7)).add(id.mul(211)).add(3000)), book = mix(mix(vec3(0.44, 0.2, 0.13), vec3(0.2, 0.28, 0.32), step(0.5, hash(spine.mul(91)))), vec3(0.5, 0.42, 0.28), step(0.8, spine)), filled = step(fract(row).mul(0.34), spine.mul(0.12).add(0.15)).mul(step(0.15, spine)).mul(step(0.03, fract(row).mul(0.34)));
  const top = pick(17.3).mul(0.3).add(0.45), board = step(hit.y, top).mul(step(0.4, pick(43.9))).mul(step(pick(23.3).mul(0.45), hit.x)), shelf = mix(vec3(0.24, 0.15, 0.09), mix(vec3(0.07, 0.045, 0.03), book, mix(float(0.55), filled, sharp)), mix(float(0.8), step(0.025, fract(row).mul(0.34)), sharp));
  const at0 = pick(67.1).mul(0.8).add(0.5), frame = line(u.sub(at0), 0, 0.55).mul(line(h, 1.35, 1.95)), inner = line(u.sub(at0), 0.04, 0.51).mul(line(h, 1.39, 1.91)), hung = step(pick(43.9), 0.4), papered = mix(mix(wall, vec3(0.08, 0.055, 0.04), frame.mul(hung)), mix(vec3(0.3, 0.36, 0.36), vec3(0.46, 0.34, 0.22), pick(19.3)), inner.mul(hung));
  const paint = mix(mix(mix(wall, mix(papered, shelf, board), back), vec3(0.2, 0.125, 0.075), floorSide), vec3(0.46, 0.43, 0.38), ceiling), lamp = ceiling.mul(line(hit.x, 0.36, 0.64)).mul(line(hit.z, 0.3, 0.62));
  // Light pools under the lamp and dies away towards the corners and the floor.
  const spot = vec3(hit.x.sub(0.5), hit.y.sub(0.85).mul(0.9), hit.z.sub(0.46).mul(0.9)), fall = float(1).div(dot(spot, spot).mul(3.2).add(0.62)), drawn = step(0.45, pick(77.3)), half = pick(57.9).mul(0.9), x = fract(at.x.div(cell.x)), y = fract(at.y.div(cell.y));
  const curtain = step(abs(x.sub(0.5)).mul(2), half).oneMinus().mul(drawn), folds = fract(at.x.mul(11)).sub(0.5).abs().mul(mix(float(0), float(0.6), sharp)).add(0.68), blind = step(pick(39.7).mul(0.75).add(0.2), y).mul(drawn.oneMinus()).mul(step(0.55, pick(29.3))), slat = mix(float(0.66), smoothstep(0.06, 0.3, fract(at.y.mul(14))).mul(0.62).add(0.2), sharp);
  // Things standing in the middle of the room slide against the wall behind them as the viewer walks past.
  const stand = pick(83.1).mul(0.9).add(0.9), tm = stand.div(d.z), reached = step(tm, near0), mu = p.x.add(d.x.mul(tm)), mh = p.y.add(d.y.mul(tm)), mid = cell.x.mul(pick(11.9).mul(0.3).add(0.35)), du = mu.sub(mid), desk = line(du, -0.62, 0.62).mul(line(mh, 0.69, 0.74)).add(line(du.abs(), 0.55, 0.6).mul(line(mh, 0, 0.7))), chair = line(du.sub(0.2), -0.21, 0.21).mul(line(mh, 0.42, 1.0)), screen = line(du.add(0.22), -0.27, 0.27).mul(line(mh, 0.82, 1.15)), pot = line(du.sub(0.75).abs(), 0, 0.13).mul(line(mh, 0, 0.32)), leaves = step(vec2(du.sub(0.75), mh.sub(0.82).mul(0.62)).length(), hash(floor(du.mul(26)).add(floor(mh.mul(22)).mul(57)).add(id.mul(77)).add(600)).mul(0.16).add(0.2)), cord = line(du, -0.008, 0.008).mul(line(mh, 1.98, 2.7)), shade = step(du.abs(), mh.sub(2.02).negate().mul(1.1).add(0.09)).mul(line(mh, 1.8, 2.0));
  const work = step(0.5, pick(5.3)), solid = desk.add(chair).mul(work).add(pot.add(leaves).mul(step(0.35, pick(3.7)))).add(cord).clamp(0, 1).mul(reached), thing = mix(vec3(0.16, 0.1, 0.06), vec3(0.09, 0.15, 0.06), leaves.mul(work.oneMinus())), glowing = shade.mul(warm).mul(1.6).add(screen.mul(work).mul(step(0.6, pick(7.9))).mul(vec3(0.5, 0.66, 0.85))).mul(reached);
  const scene = mix(paint.mul(fall), thing.mul(fall).mul(0.8), solid);
  const on = warm.mul(scene.add(lamp.mul(2.2).mul(solid.oneMinus()))).add(glowing).mul(lit), daylight = paint.mul(vec3(U.bounce)).mul(mix(float(0.55), float(0.12), hit.z)), inFront = (c: V3, thin: number): V3 => c.mul(warm.mul(lit).mul(thin).mul(y.mul(0.5).add(0.6)).add(vec3(U.bounce).mul(0.8))) as unknown as V3;
  return mix(mix(on.add(daylight), inFront(vec3(0.52, 0.44, 0.34).mul(folds) as unknown as V3, 0.5), curtain), inFront(vec3(0.56, 0.51, 0.43).mul(slat) as unknown as V3, 0.6), blind) as unknown as V3;
}

export interface FacadeLook { /** wall 0, glass 1 */ glass: F; frame: F; shade: F; glow: V3 }
/** Window grid of one wall from aFacade (wall length, wall height, floor height, seed) and uv in metres from the street. */
export function facade(name: string, traced: boolean): FacadeLook {
  const k = FACADES[name], a = attribute('aFacade', 'vec4') as unknown as V4, p = uv() as unknown as V2, count = max(floor(a.x.sub(0.5).div(k.pitch)) as never, 1), pitch = a.x.div(count), cell = vec2(pitch, a.z) as unknown as V2, g = p.div(cell), id = floor(g), q = fract(g).mul(cell), px = max(p.x.fwidth(), p.y.fwidth()).clamp(0.004, 0.6) as unknown as F;
  const w = min(float(k.width), pitch.sub(0.35)), x0 = pitch.sub(w).mul(0.5) as unknown as F, x1 = pitch.add(w).mul(0.5) as unknown as F, y0 = float(k.sill) as unknown as F, y1 = min(float(k.sill + k.height), a.z.sub(0.3)) as unknown as F, qx = q.x as unknown as F, qy = q.y as unknown as F;
  const inside = step(0, id.y).mul(step(p.y, a.y.sub(1.1))).mul(step(1.2, a.x)), hole = band(qx, x0, x1, px).mul(band(qy, y0, y1, px)).mul(inside) as unknown as F, t = 0.055;
  const pane = band(qx, x0.add(t) as unknown as F, x1.sub(t) as unknown as F, px).mul(band(qy, y0.add(t) as unknown as F, y1.sub(t) as unknown as F, px)).mul(smoothstep(0.02, 0.035, abs(q.x.sub(pitch.mul(0.5)))).max(px.mul(6).min(1))).mul(inside) as unknown as F;
  const seed = hash(id.x.mul(7.13).add(id.y.mul(131.7)).add(a.w.mul(917.3))) as unknown as F, lit = step(seed, k.lit).mul(U.night) as unknown as F, under = band(qx, x0.sub(0.06) as unknown as F, x1.add(0.06) as unknown as F, px).mul(band(qy, y0.sub(0.42) as unknown as F, y0, px)).mul(inside);
  const flat = mix(vec3(1, 0.74, 0.45), vec3(0.85, 0.93, 1), step(0.62, hash(seed.mul(91.7)))).mul(lit).mul(0.42).add(vec3(U.bounce).mul(0.16));
  return { glass: pane, frame: hole.sub(pane).clamp(0, 1) as unknown as F, shade: mix(float(1), float(0.84), under) as unknown as F, glow: (traced ? room(p, cell, seed, lit) : flat) as unknown as V3 };
}

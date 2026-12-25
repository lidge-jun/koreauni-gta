/** Walls of campus buildings: bays between buttresses, piers or fins, with windows set deep into the wall. One wall at a time. */
import { at, rgb, scaleRgb, seeded, shiftFrame } from '../core/geo.ts';
import type { Rand, Rgb, V3 } from '../core/geo.ts';
import type { CityIndex } from '../core/data.ts';
import { baysOf } from './campus.ts';
import type { CampusPlan, Clad, Glazing } from './campus.ts';
import type { BuildingPlan, WallPlan } from './plan.ts';
import { clearOfGround, footing, groundAt } from './extras.ts';
import type { Span } from './extras.ts';
import { FLUSH, pane, pipe, place, roomOf, wallWithHoles, windowUnit } from './parts.ts';
import type { Hole, Out } from './parts.ts';
import { buildPorch, planPorch } from './porch.ts';
import { roomFor } from './rooms.ts';
import { archHead, buttress, plate, surround } from './stonework.ts';

/** k 0 is the entrance level, negative ones lie below it where the ground falls away. */
interface Storey { k: number; v: number; h: number }
interface Opening extends Hole { bay: number; arched: boolean; panes: number }
interface Side { ix: CityIndex; p: BuildingPlan; c: CampusPlan; w: WallPlan; index: number; o: Out; L: number; bays: number; step: number; top: number; storeys: readonly Storey[]; glazing: Glazing; /** glass from pier to pier */ glazed: boolean; /** closed parts of a glass wall, stairs and lifts: first and last bay */ cores: readonly (readonly [number, number])[]; q: Rand }
/** Width of the stone frame at both ends of a glass wall. Glass runs on around a rounded house, whose walls are short. */ const EDGE = 0.55, edgeOf = (s: Side): number => (s.c.known && (s.glazing === 'bands' ? s.L < 4.5 : s.glazing === 'curtain' && s.p.fp.ring.length > 30) ? 0 : EDGE);
/** Height of a storey below the entrance level. */ const BELOW = 3.5;
const lintelTint = (c: CampusPlan): Rgb => c.stone;

/** Rooms two or three windows wide; whole rooms are dark or lit. */
function roomAt(s: Side, k: number, bay: number): readonly [number, number] {
  const id = `${s.p.fp.info.id} ${s.index} ${k}`, wide = 2 + Math.floor(seeded(`wide ${id}`)() * 2), r = seeded(`room ${id} ${Math.floor(bay / wide)}`), floor = seeded(`floor ${id}`)(), lit = r() < s.c.night * (0.55 + floor * 0.9); return roomFor(s.c.use, lit, `${id} ${bay}`);
}

export function campusWall(ix: CityIndex, p: BuildingPlan, w: WallPlan, index: number, o: Out, sideDoor: (h: Hole) => void): void {
  const { b } = o, c = p.campus!, f = w.f, L = f.length, low = Math.min(w.low, p.streetY) - 0.4, top = p.roofY + p.parapet, main = w === c.front, bays = baysOf(c.bay, w, main), step = bays ? L / bays : L, chart = o.near ? b.chart(L, top - low) : b.chart(L, 1), q = seeded(`wall ${p.fp.info.id} ${index}`);
  // A researched building shows its cellar as soon as the windows of it would stand clear of the ground.
  const known = c.known, below = known?.floor ? p.floorH : BELOW, sunk = known ? Math.max(0, Math.min(6, Math.ceil((p.streetY - w.low - 1.5) / below))) : Math.max(0, Math.min(3, Math.floor((p.streetY - w.low - 0.5) / BELOW)));
  const storeys: Storey[] = []; for (let k = -sunk; k < p.levels; k++) storeys.push(k < 0 ? { k, v: p.streetY + k * below, h: below } : k === 0 ? { k, v: p.streetY, h: p.firstY - p.streetY } : { k, v: p.firstY + (k - 1) * p.floorH, h: p.floorH });
  const turn = w.f.nx * c.front.f.nx + w.f.nz * c.front.f.nz, glazing = (known && (turn < -0.5 ? known.back : turn < 0.5 ? known.sides : undefined)) ?? c.glazing;
  const glazed = c.idiom === 'modern' && glazing !== 'punched' && glazing !== 'blank' && (known ? bays > 0 && (L > 3 || glazing === 'bands') : bays > 2 && (main || L > 13 && q.chance(0.72))), at0 = 1 + Math.floor(q() * 2), cores = (glazed && bays >= 12 && (!known || known.cores) ? [[at0, at0 + 1], ...(bays >= 24 ? [[bays - 3 - at0, bays - 2 - at0]] : [])] : []).filter(([a, z]) => !main || (a * step > c.door + 6 || (z + 1) * step < c.door - 6)) as [number, number][], s: Side = { ix, p, c, w, index, o, L, bays, step, top, storeys, glazing, glazed, cores, q };
  b.groundY = w.low; b.exposed = 1;
  const porch = main && bays ? planPorch(ix, p, c, w) : null, doors: Span[] = [], taken = porch ? [porch.u - porch.width / 2, porch.u + porch.width / 2] : [0, 0];
  let side: Hole | null = null; if (!porch && bays > 2 && w.street < 12 && w.clear > 2) { const i = 1 + Math.floor(q() * (bays - 2)), u = step * (i + 0.5), x = at(f, u, 0, 0.5), sill = ix.height(x[0], x[2]) + (ix.onSidewalk(x[0], x[2]) ? 0.13 : 0) + 0.12; if (Math.abs(sill - p.streetY) < 0.7 && p.firstY - 0.25 - sill > 2) side = { u0: u - 0.6, u1: u + 0.6, v0: sill, v1: Math.min(p.firstY - 0.25, sill + 2.25) }; }
  if (porch) doors.push([porch.door.u0 - 0.25, porch.door.u1 + 0.25]); if (side) doors.push([side.u0 - 0.1, side.u1 + 0.1]);
  const cladOf = (k: number): Clad => (k <= 0 ? c.base : s.glazed || c.idiom !== 'modern' ? c.skin : c.panel);
  const put = (v0: number, v1: number, holes: readonly Hole[], clad: Clad, streak = 0): void => wallWithHoles(b, clad.material, f, 0, L, v0, v1, holes, chart, low, clad.tint, streak);
  const all = storeys.map((e) => openings(s, e).filter((h) => !(e.k === 0 && side && h.u1 > side.u0 - 0.3 && h.u0 < side.u1 + 0.3) && !(porch && h.v0 < porch.top && h.u1 > taken[0] - 0.1 && h.u0 < taken[1] + 0.1) && !(main && known?.spine && e.k > 0 && Math.abs((h.u0 + h.u1) / 2 - c.door) < known.spine / 2 + (h.u1 - h.u0) / 2 + 0.2)).flatMap((h) => { const [r] = clearOfGround(ix, f, [h]); return r && r.v1 - r.v0 > 0.6 ? [{ ...h, v0: r.v0 }] : []; }));
  const doorHoles = [...(porch ? [porch.door] : []), ...(side ? [side] : [])];
  if (o.near) {
    if (storeys[0].v > low) put(low, storeys[0].v, doorHoles.filter((h) => h.v0 < storeys[0].v).map((h) => ({ ...h, v1: Math.min(h.v1, storeys[0].v) })), c.base);
    // Tall windows run through several floors, and each floor cuts its share out of the wall.
    const cut = (i: number, v0: number, v1: number): Hole[] => (known?.tall ? all.flat().filter((h) => h.v0 < v1 && h.v1 > v0).map((h) => ({ ...h, v0: Math.max(h.v0, v0), v1: Math.min(h.v1, v1) })) : all[i]);
    storeys.forEach((e, i) => { const v1 = e.v + e.h; put(e.v, v1, [...cut(i, e.v, v1), ...doorHoles.filter((h) => h.v0 < v1 && h.v1 > e.v).map((h) => ({ ...h, v0: Math.max(h.v0, e.v), v1: Math.min(h.v1, v1) }))], cladOf(e.k)); }); put(p.roofY, top, [], cladOf(1), 0.9);
  } else { put(low, p.firstY, [], c.base); put(p.firstY, top, [], cladOf(1), 0.3); }
  footing(ix, o, p, w, doors);
  storeys.forEach((e, i) => { const clad = cladOf(e.k); if (glassAt(s, e.k) && all[i].length) curtain(s, e, all[i], clad); else for (const h of all[i]) opening(s, e, h, clad); });
  if (side) sideDoor(side);
  ({ gothic: gothicRelief, brick: brickRelief, modern: modernRelief })[c.idiom](s, porch ? [taken[0], taken[1], porch.top] : null);
  if (known?.belt && turn > 0.5 && L > 4 && w.clear > 1.5) belt(s); if (known?.louvres && w.clear > 0.8) louvres(s);
  if (main && known?.spine) spine(s, porch ? porch.top : p.firstY);
  if (main && known?.keep) keep(s, porch ? [taken[0], taken[1], porch.top] : null);
  if (o.near && w.clear > 1.5) b.plain(() => b.fine(() => masonry(s, all, porch ? [taken[0], taken[1], porch.top] : null, side)));
  if (porch) buildPorch(ix, o, p, c, w, porch); services(s, porch ? [taken[0], taken[1]] : null);
}

/** Whether a storey is glass from pier to pier. */
const glassAt = (s: Side, k: number): boolean => k >= 0 && (s.glazed || !!s.c.known?.crown && s.glazing !== 'blank' && s.bays > 0 && k >= s.p.levels - s.c.known.crown);
function openings(s: Side, e: Storey): Opening[] {
  const { c, L, bays: n, step } = s, out: Opening[] = []; if (!n || e.h < 2.3 || s.glazing === 'blank') return out; const last = e.k === s.p.levels - 1, known = c.known, tall = known?.tall, joined = tall && e.k >= tall[0] && e.k <= Math.min(tall[1], s.p.levels - 1); if (joined && e.k > tall[0]) return out;
  if (glassAt(s, e.k) && !(known?.arcade && e.k === 0)) {
    const E = edgeOf(s), w = (L - E * 2) / n, [low, high, side] = e.k === 0 && !known ? [0.5, 0.55, 0] : s.glazing === 'curtain' || !s.glazed ? [0.16, 0.2, 0] : s.glazing === 'bands' ? [0.95, 0.4, 0] : [0.5, 0.42, 0.3];
    for (let i = 0; i < n; i++) if (!s.cores.some(([a, z]) => i >= a && i <= z)) out.push({ bay: i, u0: E + w * i + side, u1: E + w * (i + 1) - side, v0: e.v + low, v1: e.v + e.h - high, arched: false, panes: 2 }); return out;
  }
  if (known) {
    const [wide, high, sill] = known.window ?? (c.idiom === 'gothic' ? [step - 1.72, 2.3, 0.85] : c.idiom === 'brick' ? [step - 1.35, 2, 0.9] : [step - 1.1, 2, 0.85]), base = known.arcade && e.k === 0, w = Math.min(base ? step - 0.9 : wide, step - 0.5), end = joined ? s.storeys[s.storeys.findIndex((q) => q.k === Math.min(tall[1], s.p.levels - 1))] : e, v0 = e.v + (base ? 0.15 : sill), v1 = joined ? end.v + end.h - 0.7 : e.v + (base ? e.h - 0.75 : Math.min(sill + high, e.h - 0.32)), arched = c.idiom === 'gothic' && w > 0.6 && e.k >= 0 && (joined || (known.arches ?? [0, -1]).some((q) => (q < 0 ? s.p.levels + q : q) === e.k));
    if (w > 0.45) for (let i = 0; i < n; i++) out.push({ bay: i, u0: step * (i + 0.5) - w / 2, u1: step * (i + 0.5) + w / 2, v0, v1, arched, panes: Math.max(1, Math.round(w / 0.95)) }); return out;
  }
  for (let i = 0; i < n; i++) {
    const m = step * (i + 0.5), add = (wide: number, sill: number, high: number, arched: boolean, panes: number, shift = 0): void => { const w = Math.min(wide, step - 0.9); if (w > 0.45) out.push({ bay: i, u0: m + shift - w / 2, u1: m + shift + w / 2, v0: e.v + sill, v1: e.v + Math.min(sill + high, e.h - 0.32), arched, panes }); };
    if (c.idiom === 'gothic') add(step - 1.72, 0.85, 2.8, e.k >= 0 && (e.k === 0 || last) && step > 2.4, step > 3.2 ? 2 : 1);
    else if (c.idiom === 'brick') add(step - 1.35, 0.9, 2.2, false, step > 3 ? 3 : 2);
    else { const r = seeded(`slot ${s.p.fp.info.id} ${s.index} ${e.k} ${i}`); if (r.chance(0.82)) add(r.pick([0.95, 0.95, 1.5]), 0.35, 3, false, 1, r.pick([-0.4, 0, 0.4])); }
  }
  return out;
}

/** A single window: frame deep in the wall, stone around it, tracery or a sunshade where the style asks for it. */
function opening(s: Side, e: Storey, h: Opening, clad: Clad): void {
  const { o, c, p } = s, { b } = o, f = s.w.f, W = h.u1 - h.u0, H = h.v1 - h.v0, recess = c.idiom === 'gothic' ? 0.34 : c.idiom === 'brick' ? 0.3 : 0.28, stone = { tint: lintelTint(c), grime: 0.35 }, rise = h.arched ? Math.min(W * 0.74, H * 0.5) : 0, wallTone = { tint: scaleRgb(clad.tint, 0.94) };
  b.plain(() => windowUnit(o, f, h, { recess, frame: c.metal, glass: rgb(0xe6f0f0), panes: h.panes, wall: clad.material, wallTint: clad.tint, sill: true, lit: false, curtain: 0, high: h.v0 - p.streetY > 7, room: roomAt(s, e.k, h.bay) }, s.q));
  if (!o.near) {
    b.plain(() => { if (h.arched) archHead(b, clad.material, f, h.u0, h.u1, h.v1, rise, FLUSH + 0.03, wallTone, 2); b.face('granite', f, h.u0 - 0.15, h.v1, h.u1 + 0.15, h.v1 + 0.22, FLUSH, stone); b.face('granite', f, h.u0 - 0.12, h.v0 - 0.14, h.u1 + 0.12, h.v0, FLUSH, stone); if (h.panes > 1) b.face('metalPainted', f, (h.u0 + h.u1) / 2 - 0.06, h.v0, (h.u0 + h.u1) / 2 + 0.06, h.v1, FLUSH + 0.03, { tint: c.metal }); });
    return;
  }
  b.plain(() => {
    if (h.arched) { archHead(b, clad.material, f, h.u0, h.u1, h.v1, rise, -0.02, wallTone, 4, recess - 0.05); b.mid(() => hood(s, h, rise)); } else if (c.idiom !== 'modern') b.mid(() => surround(b, 'granite', f, h, c.stone));
    if (c.idiom === 'gothic' && c.known) b.mid(() => { const n = h.panes, w = W / n; if (h.arched && H - rise > 1.2) b.box('granite', f, h.u0, h.u1, h.v1 - rise - 0.05, h.v1 - rise + 0.05, -recess + 0.03, -0.12, stone, 'klr'); for (let i = 1; i < n; i++) b.box('granite', f, h.u0 + w * i - 0.1, h.u0 + w * i + 0.1, h.v0, h.v1, -recess + 0.03, -0.06, stone, 'ktb'); });
    else if (c.idiom === 'gothic') b.mid(() => { const v = h.v0 + (H - rise) * (h.arched ? 0.96 : 0.66); b.box('granite', f, h.u0, h.u1, v - 0.05, v + 0.05, -recess + 0.03, -0.12, stone, 'klr'); if (h.panes > 1) b.box('granite', f, (h.u0 + h.u1) / 2 - 0.065, (h.u0 + h.u1) / 2 + 0.065, h.v0, h.v1, -recess + 0.03, -0.1, stone, 'ktb'); });
    if (c.idiom === 'brick' && s.w.f.nz > 0.3 && e.k > 0 && (!c.known || c.known.shades)) b.mid(() => { const t = { tint: c.metal, grime: 0.3 }; for (let i = 0; i < 4; i++) b.box('metalPainted', f, h.u0 - 0.1, h.u1 + 0.1, h.v1 + 0.3, h.v1 + 0.335, 0.1 + i * 0.14, 0.2 + i * 0.14, t, 'k'); for (const u of [h.u0 - 0.08, h.u1 + 0.04]) b.box('metalPainted', f, u, u + 0.04, h.v1 + 0.23, h.v1 + 0.3, 0, 0.64, t, 'k'); });
  });
}
/** Moulding that follows a pointed arch. */
function hood(s: Side, h: Opening, rise: number): void {
  const { b } = s.o, f = s.w.f, half = (h.u1 - h.u0) / 2, m = h.u0 + half, spring = h.v1 - rise, t = { tint: lintelTint(s.c), grime: 0.3 }, out = 0.16, k = (half + out) / half;
  for (const d of [-1, 1]) { const line = [[m + d * (half + out), spring], [m + d * half * 0.72 * k, spring + rise * 0.72 + out * 0.7], [m, h.v1 + out * 1.7]] as const, inner = [[m + d * half, spring], [m + d * half * 0.72, spring + rise * 0.72], [m, h.v1]] as const; for (let i = 1; i < 3; i++) { const q = [inner[i - 1], line[i - 1], line[i], inner[i]].map(([u, v]) => [u, v] as const); plate(b, 'granite', f, d > 0 ? q : [...q].reverse(), 0.07, t); } }
  for (const u of [h.u0 - out - 0.03, h.u1 - 0.03]) b.box('granite', f, u, u + out + 0.06, spring - 0.16, spring, 0, 0.13, t, 'k');
}

/** Glass from pier to pier: every bay shows a room of its own behind a spandrel and a rail. */
function curtain(s: Side, e: Storey, list: readonly Opening[], clad: Clad): void {
  const { o, c } = s, { b } = o, f = s.w.f, band = e.k === 0 || s.glazed && s.glazing !== 'curtain' ? 0 : 0.74, d = o.near ? (s.glazing === 'grid' ? -0.34 : -0.2) : FLUSH, F = { tint: c.metal, grime: 0.3 }, glass = rgb(0xdcecee), sheet = { tint: scaleRgb(c.metal, 1.12), grime: 0.2 };
  b.plain(() => {
    // Runs of neighbouring bays share their reveals and rails.
    for (let i = 0; i < list.length;) {
      let j = i; while (j + 1 < list.length && list[j + 1].u0 - list[j].u1 < 0.01 && list[j + 1].v0 === list[i].v0) j++; const u0 = list[i].u0, u1 = list[j].u1, v0 = list[i].v0, v1 = list[i].v1, P = (u: number, v: number, x: number): V3 => at(f, u, v, x), t = { tint: clad.tint };
      if (band) b.face('metalPainted', f, u0, v0, u1, v0 + band, d, sheet);
      if (o.near) { b.quad(clad.material, P(u0, v0, 0), P(u0, v0, d), P(u0, v1, d), P(u0, v1, 0), t); b.quad(clad.material, P(u1, v0, d), P(u1, v0, 0), P(u1, v1, 0), P(u1, v1, d), t); b.quad(clad.material, P(u0, v0, 0), P(u1, v0, 0), P(u1, v0, d), P(u0, v0, d), t); b.quad(clad.material, P(u0, v1, d), P(u1, v1, d), P(u1, v1, 0), P(u0, v1, 0), t); for (const v of band ? [v0 + 0.03, v0 + band, v1 - 0.04] : [v0 + 0.03, v1 - 0.04]) b.box('metalPainted', f, u0, u1, v - 0.035, v + 0.035, d, d + 0.07, F, 'klr'); b.fine(() => b.box('metalPainted', f, u0, u1, v0 + band + 0.95, v0 + band + 0.99, d, d + 0.05, F, 'klr')); }
      i = j + 1;
    }
    for (const h of list) {
      if (c.known?.open) { b.face('concrete', f, h.u0, h.v0, h.u1, h.v1, d, { tint: rgb(0x262728), grime: 0.5 }); continue; }
      const all = roomOf(f, h, roomAt(s, e.k, h.bay)), v0 = h.v0 + band, room = [all[0], all[1], all[2], all[3]] as const; pane(o, f, h.u0, v0, h.u1, h.v1, d, glass, room, 0.12); if (!o.near) continue;
      const m = (h.u0 + h.u1) / 2; b.box('metalPainted', f, m - 0.025, m + 0.025, h.v0, h.v1, d, d + 0.08, F, 'ktb'); b.box('metalPainted', f, h.u0 - 0.03, h.u0 + 0.03, h.v0, h.v1, d, d + 0.1, F, 'ktb');
    }
  });
}

/** Block of masonry around the entrance that rises over the roof, with a battlemented top and tall pointed windows. */
function keep(s: Side, z: Zone): void {
  const { o, c, p, L, top } = s, { b } = o, f = s.w.f, [wide, more, deep = 0.9, back = 3] = c.known!.keep!, W = Math.min(wide, L), u = Math.max(W / 2, Math.min(L - W / 2, c.door)), a = u - W / 2, e = u + W / 2, low = Math.min(s.w.low, p.streetY) - 0.3, from = z ? z[2] : low, y1 = top + more, skin = { tint: c.skin.tint }, stone = { tint: c.stone, grime: 0.4 }, D = deep + back;
  b.box(c.skin.material, f, a, e, from, y1, -back, deep, skin, 'b'); if (z) for (const [x, y] of [[a, z[0]], [z[1], e]]) b.box(c.skin.material, f, x, y, low, from, 0, deep, skin, 'kbt');
  // The four sides, each with its own frame whose middle is u = 0.
  const mid = shiftFrame(f, u, 0, (deep - back) / 2), sides = [[f.rx, f.rz, f.nx, f.nz, W, D], [-f.nx, -f.nz, f.rx, f.rz, D, W], [-f.rx, -f.rz, -f.nx, -f.nz, W, D], [f.nx, f.nz, -f.rx, -f.rz, D, W]].map(([rx, rz, nx, nz, w, d]) => ({ g: { x: mid.x + nx * d / 2, y: 0, z: mid.z + nz * d / 2, rx, rz, nx, nz }, half: w / 2 }));
  sides.forEach(({ g, half }, k) => {
    const v = k ? p.roofY : from; b.box('granite', g, -half - 0.1, half + 0.1, y1 - 0.42, y1 - 0.14, -0.05, 0.2, stone, 'k');
    for (const x of [-half - 0.14, half - 0.72]) { const hid = k === 0 && z && u + x + 0.86 > z[0] && u + x < z[1]; b.box(c.skin.material, g, x, x + 0.86, k ? p.roofY - 0.5 : hid ? from : low, y1 + 0.75, -0.6, 0.2, skin, 'kb'); if (o.near) b.plain(() => b.box('granite', g, x - 0.06, x + 0.92, y1 + 0.75, y1 + 0.87, -0.66, 0.26, stone, 'b')); }
    const m = Math.max(3, Math.round(half * 2 / 1.7)), q = half * 2 / m; for (let i = 0; i < m; i++) b.box(c.skin.material, g, -half + q * (i + 0.24), -half + q * (i + 0.76), y1, y1 + 0.6, -0.32, 0, skin, 'b');
    // The front has two rows of windows, the other sides one above the roof. The upper row is pointed.
    const room = half * 2 - 1.9, n = Math.max(1, Math.round(room / 2.5)), step = room / n, w = Math.min(0.9, step / 2 - 0.3), high = y1 - v, rows = k || high < 6 ? [[v + Math.min(1, high * 0.2), y1 - 0.9, 1]] : [[v + 0.9, v + high * 0.44, 0], [v + high * 0.52, y1 - 1.1, 1]];
    b.plain(() => { for (const [v0, v1, pointed] of rows) if (v1 - v0 > 1.1 && w > 0.3) for (let i = 0; i < n; i++) {
      const x = -room / 2 + step * (i + 0.5), rise = pointed ? w * 1.3 : 0, h = { u0: x - w, u1: x + w, v0, v1 }; pane(o, g, h.u0, v0, h.u1, v1, 0.02, rgb(0xe2eef0), roomOf(g, h, roomAt(s, 1 + pointed + k * 7, i)), 0.1); if (rise) archHead(b, c.skin.material, g, h.u0, h.u1, v1, rise, 0.05, skin, o.near ? 4 : 2);
      if (!o.near) continue; b.box('granite', g, x - 0.05, x + 0.05, v0, v1 - rise * 0.35, 0, 0.09, stone, 'k'); for (let q1 = v0 + 1.1; q1 < v1 - rise; q1 += 1.1) b.box('metalPainted', g, h.u0, h.u1, q1 - 0.03, q1 + 0.03, 0, 0.06, { tint: c.metal, grime: 0.3 }, 'klr'); for (const q1 of [h.u0 - 0.16, h.u1]) b.box('granite', g, q1, q1 + 0.16, v0, v1 - rise, 0, 0.1, stone, 'k'); b.box('granite', g, h.u0 - 0.22, h.u1 + 0.22, v0 - 0.18, v0, 0, 0.16, stone, 'k');
    } });
  });
}
/** Glass gallery that stands out from the wall over the whole front, with a metal edge above and below. */
function belt(s: Side): void {
  const { o, c, p, L } = s, { b } = o, f = s.w.f, [first, floors, out] = c.known!.belt!, D = Math.min(out, s.w.clear * 0.6), v0 = first > 0 ? p.firstY + (first - 1) * p.floorH : p.streetY, v1 = v0 + floors * p.floorH, n = Math.max(1, Math.round(L / 2.4)), step = L / n, metal = { tint: scaleRgb(c.metal, 0.9), grime: 0.2 };
  b.box('metalPanel', f, 0, L, v0 - 0.35, v0, 0, D, metal, 'k'); b.box('metalPanel', f, 0, L, v1, v1 + 0.3, 0, D, metal, 'k');
  b.plain(() => { for (let k = 0; k < floors; k++) for (let i = 0; i < n; i++) { const h = { u0: step * i, u1: step * (i + 1), v0: v0 + k * p.floorH, v1: v0 + (k + 1) * p.floorH }; pane(o, f, h.u0, h.v0, h.u1, h.v1, D, rgb(0xd4eae8), roomOf(f, h, roomAt(s, first + k, i)), 0.1); if (o.near) b.box('metalPainted', f, h.u0 - 0.03, h.u0 + 0.03, h.v0, h.v1, D, D + 0.05, metal, 'k'); }
    if (o.near) for (let v = v0 + 1.3; v < v1; v += 1.3) b.box('metalPainted', f, 0, L, v - 0.025, v + 0.025, D, D + 0.04, metal, 'klr'); for (const [u, a] of [[0, -1], [L, 1]] as const) { const q = [at(f, u, v0, a < 0 ? 0 : D), at(f, u, v0, a < 0 ? D : 0), at(f, u, v1, a < 0 ? D : 0), at(f, u, v1, a < 0 ? 0 : D)] as const; b.quad('metalPanel', ...q, metal); } });
}
/** Upright metal slats in front of all floors but the first. The second colour rises through the first one in waves. */
function louvres(s: Side): void {
  const { o, c, p, L, top } = s, { b } = o, f = s.w.f, [one, two] = c.known!.louvres!.map((q) => rgb(q)), step = o.near ? 0.42 : 1.5, wide = o.near ? 0.16 : 0.75, D = Math.min(0.5, s.w.clear * 0.4), v0 = p.firstY - 0.1, H = top + 0.4 - v0, n = Math.floor(L / step);
  b.plain(() => { for (let i = 0; i <= n; i++) { const u = Math.min(L - wide, i * step), x = f.x + f.rx * u + f.z + f.rz * u, split = v0 + H * Math.max(0.05, Math.min(0.9, 0.36 + 0.3 * Math.sin(x * 0.13) + 0.12 * Math.sin(x * 0.31))); b.box('metalPainted', f, u, u + wide, v0, split, D - 0.16, D, { tint: two, grime: 0.2 }, 'kt'); b.box('metalPainted', f, u, u + wide, split, top + 0.4, D - 0.16, D, { tint: one, grime: 0.2 }, 'kb'); }
    for (const v of [v0, v0 + H * 0.5, top + 0.35]) b.box('metalPainted', f, 0, L, v - 0.05, v + 0.05, 0.02, D - 0.14, { tint: c.metal }, o.near ? 'k' : 'klr'); });
}
/** Strip of glass with a round head that runs from the porch to the roof. */
function spine(s: Side, from: number): void {
  const { o, c, p } = s, { b } = o, f = s.w.f, w = c.known!.spine! / 2, u = Math.max(w + 0.3, Math.min(s.L - w - 0.3, c.door)), v1 = p.roofY - 0.9, rise = w > 2 ? 0 : w * 0.95, F = { tint: c.metal, grime: 0.25 }, stone = { tint: c.stone, grime: 0.3 };
  b.plain(() => {
    for (let v = from + 0.2; v < v1; v += p.floorH) { const h = { u0: u - w, u1: u + w, v0: v, v1: Math.min(v1, v + p.floorH) }; pane(o, f, h.u0, h.v0, h.u1, h.v1, 0.03, rgb(0xcfe6e4), roomOf(f, h, roomAt(s, Math.round(v), 0)), 0.1); }
    if (rise) archHead(b, c.skin.material, f, u - w, u + w, v1, rise, 0.05, { tint: c.skin.tint }, o.near ? 6 : 3); for (const x of [u - w - 0.2, u + w]) b.box('granite', f, x, x + 0.2, from + 0.2, v1 - rise, 0, 0.14, stone, 'k');
    if (o.near) { for (let i = 1, n = Math.max(3, Math.round(w * 2 / 1.2)); i < n; i++) for (const x of [u - w + w * 2 * i / n]) b.box('metalPainted', f, x - 0.03, x + 0.03, from + 0.2, v1 - rise * 0.3, 0.02, 0.1, F, 'k'); for (let v = from + 1.3; v < v1 - rise * 0.6; v += 1.1) b.box('metalPainted', f, u - w, u + w, v - 0.03, v + 0.03, 0.02, 0.1, F, 'klr'); }
  });
}

type Zone = readonly [from: number, to: number, top: number] | null;
/** Parts of a wall beside the porch, or all of it above the porch. */
const beside = (z: Zone, L: number, v: number): Span[] => (z && v < z[2] ? [[-0.02, z[0]], [z[1], L + 0.02]] : [[-0.02, L + 0.02]]);
const clearOf = (z: Zone, u: number, half: number): boolean => !z || u + half < z[0] || u - half > z[1];
function gothicRelief(s: Side, z: Zone): void {
  const { o, c, p, L, bays: n, step, top } = s, { b } = o, f = s.w.f, base = Math.min(s.w.low, p.streetY) - 0.3, stone = { tint: c.stone, grime: 0.45 }, room = s.w.clear > 1;
  // Buttresses between the bays and at the corners; above a porch only their upper part.
  if (n && room && L > 4 && c.known?.buttresses !== false) for (let i = 0; i <= n; i++) {
    const wide = i === 0 || i === n ? 0.78 : 0.62, u = i === 0 ? wide / 2 : i === n ? L - wide / 2 : step * i, from = clearOf(z, u, wide / 2) ? base : z![2], split = Math.max(from + 0.5, p.levels > 3 ? p.firstY + p.floorH * 0.9 : p.firstY - 0.2);
    if (split < p.roofY - 1) buttress(b, c.skin, c.stone, f, u, from, split, p.roofY - 0.35, wide, 0.36, 0.2, o.near);
  }
  b.plain(() => {
    const belt = (v: number, high: number, out: number): void => { for (const [a, e] of beside(z, L, v)) if (o.near) b.box('granite', f, a, e, v, v + high, 0, out, stone, 'klr'); else b.face('granite', f, a, v, e, v + high, FLUSH - 0.02, stone); };
    belt(p.firstY - 0.1, 0.24, 0.12); if (p.levels > 3) belt(p.firstY + (p.levels - 2) * p.floorH - 0.08, 0.2, 0.1); if (o.near) b.mid(() => belt(p.streetY + 0.68, 0.14, 0.1));
  });
  b.box('granite', f, -0.06, L + 0.06, p.roofY - 0.3, p.roofY - 0.02, 0, 0.26, stone, o.near ? 'klr' : 'klrb'); if (o.near) b.mid(() => { for (let u = 0.35; u < L - 0.2; u += 0.7) b.box('granite', f, u, u + 0.26, p.roofY - 0.5, p.roofY - 0.3, 0, 0.2, stone, 'kt'); });
  // Battlements along the walls that are seen, a plain coping elsewhere.
  if (c.known ? c.known.battlements && L > 3 : L > 6 && room && (s.w === c.front || s.w.street < 14 || L > 20)) { const m = Math.max(2, Math.round(L / 1.9)), g = L / m; for (let i = 0; i < m; i++) { const u = g * (i + 0.25); b.box(c.skin.material, f, u, u + g * 0.5, top, top + 0.55, -0.28, 0.02, { tint: c.skin.tint }, o.near ? 'b' : 'bklr'); if (o.near) b.mid(() => b.box('granite', f, u - 0.05, u + g * 0.5 + 0.05, top + 0.55, top + 0.64, -0.33, 0.07, stone, 'b')); } }
}
function brickRelief(s: Side, z: Zone): void {
  const { o, c, p, L, bays: n, step, top } = s, { b } = o, f = s.w.f, stone = { tint: c.stone, grime: 0.4 }, brick = { tint: scaleRgb(c.skin.tint, 0.93) }, main = s.w === c.front && n >= 5 && (!c.known || c.known.giant === true), m = Math.max(1, Math.min(n - 2, Math.round(c.door / step - 0.5)));
  if (n && s.w.clear > 0.8 && L > 4) for (let i = 0; i <= n; i++) {
    const u = i === 0 ? 0.42 : i === n ? L - 0.42 : step * i, giant = main && i >= m - 1 && i <= m + 2, from = giant && z ? Math.max(p.firstY, z[2]) : p.firstY + 0.1;
    // Four granite piers carry the middle of the front from the canopy to the roof.
    if (giant) b.box('granite', f, u - 0.32, u + 0.32, clearOf(z, u, 0.32) ? Math.min(s.w.low, p.streetY) - 0.2 : from, top + 0.35, 0, 0.42, { tint: c.stone }, 'kb'); else b.box(c.skin.material, f, u - (i === 0 || i === n ? 0.42 : 0.3), u + (i === 0 || i === n ? 0.42 : 0.3), from, p.roofY - 0.45, 0, 0.13, brick, o.near ? 'kb' : 'kbt');
  }
  if (main) b.box('granite', f, step * (m - 1) - 0.45, step * (m + 2) + 0.45, top - 0.15, top + 0.75, -0.1, 0.52, stone, 'k');
  b.plain(() => { const belt = (v: number, high: number, out: number): void => { for (const [a, e] of beside(z, L, v)) if (o.near) b.box('granite', f, a, e, v, v + high, 0, out, stone, 'klr'); else b.face('granite', f, a, v, e, v + high, FLUSH - 0.03, stone); };
    belt(p.firstY - 0.12, 0.34, 0.1); for (let k = 1; k < p.levels - 1; k++) belt(p.firstY + k * p.floorH - 0.08, 0.16, 0.05);
    // Soldier courses: rows of bricks on end that step out below the roof.
    if (o.near) b.mid(() => { for (const [v, d] of [[p.roofY - 0.42, 0.05], [p.roofY - 0.26, 0.09]]) b.box(c.skin.material, f, -0.02, L + 0.02, v, v + 0.16, 0, d, { tint: scaleRgb(c.skin.tint, 0.78) }, 'klr'); }); });
  b.box('granite', f, -0.08, L + 0.08, top - 0.22, top + 0.08, -0.24, 0.16, stone, o.near ? 'klr' : 'klrb');
}
function modernRelief(s: Side, z: Zone): void {
  const { o, c, p, L, bays: n, top, glazed } = s, { b } = o, f = s.w.f, plain = c.known !== null && s.glazing === 'bands', [pierW, pierD] = c.known?.piers ?? [0.34, 0.24], metal = { tint: c.metal, grime: 0.25 }, stone = { tint: c.skin.tint, grime: 0.3 };
  if (glazed) {
    const a = edgeOf(s), w = (L - a * 2) / n, from = p.firstY - 0.06, closed = (i: number): boolean => s.cores.some(([x, y]) => i > x && i <= y);
    if (!plain) b.plain(() => { for (let i = 0; i <= n; i++) { if (closed(i)) continue; const u = a + w * i, v = Math.max(from, z && !clearOf(z, u, 0.1) ? z[2] : from); if (s.glazing === 'grid') b.box(c.skin.material, f, u - pierW / 2, u + pierW / 2, v, p.roofY - 0.05, 0, pierD, stone, o.near ? 'k' : 'ktb'); else b.box('metalPainted', f, u - 0.04, u + 0.04, v, p.roofY - 0.05, 0, o.near ? 0.3 : 0.32, metal, o.near ? 'k' : 'ktb'); } });
    // Stair towers in the panel material step out of the glass and stand higher than the roof.
    for (const [x, y] of s.cores) {
      const u0 = a + w * x, u1 = a + w * (y + 1), D = 0.42, m = (u0 + u1) / 2; b.box(c.panel.material, f, u0, u1, Math.min(s.w.low, p.streetY) - 0.2, top + 1.5, -0.3, D, { tint: c.panel.tint, grime: 0.3 }, 'b');
      b.plain(() => { b.box('metalPainted', f, u0 - 0.04, u1 + 0.04, top + 1.5, top + 1.6, -0.34, D + 0.05, metal, 'b'); for (const e of s.storeys) { const v0 = e.v + 0.4, v1 = e.v + e.h - 0.45; if (e.k < 0 || v1 - v0 < 1) continue; const h = { u0: m - 0.42, u1: m + 0.42, v0, v1 }; pane(o, f, h.u0, v0, h.u1, v1, D + (o.near ? 0.02 : FLUSH), rgb(0xe2eef0), roomOf(f, h, roomAt(s, e.k, x)), 0.1); if (o.near) { for (const q of [h.u0, h.u1]) b.box('metalPainted', f, q - 0.04, q + 0.04, v0, v1, D, D + 0.09, metal, 'k'); for (const q of [v0, v1]) b.box('metalPainted', f, h.u0, h.u1, q - 0.04, q + 0.04, D, D + 0.09, metal, 'k'); b.mid(() => b.box('metalPainted', f, u0, u1, e.v + e.h - 0.03, e.v + e.h, D, D + 0.02, { tint: scaleRgb(c.panel.tint, 0.4) }, 'klr')); } } });
    }
    // A stone frame holds the glass, open towards the ground.
    if (plain) { b.box('metalPainted', f, -0.05, L + 0.05, top - 0.12, top + 0.08, -0.25, 0.1, metal, o.near ? 'klr' : 'klrb'); return; }
    if (a > 0) for (const [x, y] of [[-0.02, a], [L - a, L + 0.02]]) b.box(c.skin.material, f, x, y, Math.min(s.w.low, p.streetY) - 0.2, top, 0, 0.4, stone, 'kb'); b.box(c.skin.material, f, -0.02, L + 0.02, p.roofY - 0.1, top + 0.05, -0.05, 0.4, stone, 'k');
    if (o.near) b.mid(() => { for (let k = 1; k < p.levels; k++) b.box('metalPainted', f, a, L - a, p.firstY + (k - 1) * p.floorH - 0.03, p.firstY + (k - 1) * p.floorH + 0.03, 0, 0.18, metal, 'klr'); }); return;
  }
  b.plain(() => {
    // Joints between the panels.
    if (o.near && L > 1 && !(c.known && c.skin.material === 'plaster')) b.mid(() => { for (let k = 0; k < p.levels; k++) { const v = p.firstY + k * p.floorH; if (v < top - 0.3) b.box('metalPainted', f, 0, L, v - 0.03, v + 0.03, 0, 0.025, { tint: scaleRgb(c.panel.tint, 0.4), grime: 0.2 }, 'klr'); } for (let i = 1; i < n; i++) b.face('metalPainted', f, s.step * i - 0.012, p.firstY, s.step * i + 0.012, p.roofY, 0.008, { tint: scaleRgb(c.panel.tint, 0.45), grime: 0.2 }); });
    b.box(c.skin.material, f, -0.02, L + 0.02, p.firstY - 0.2, p.firstY + 0.06, 0, o.near ? 0.1 : FLUSH, stone, o.near ? 'klr' : 'kltrb');
  });
  if (c.known?.piers && n && s.w.clear > 0.8 && L > 3) for (let i = 0; i <= n; i++) { const u = Math.max(pierW / 2, Math.min(L - pierW / 2, s.step * i)), v = z && !clearOf(z, u, pierW / 2) ? z[2] : p.firstY - 0.06; b.box(c.known.posts === undefined ? c.skin.material : 'wood', f, u - pierW / 2, u + pierW / 2, v, top - 0.12, 0, pierD, c.known.posts === undefined ? stone : { tint: rgb(c.known.posts), grime: 0.2 }, o.near ? 'k' : 'ktb'); }
  b.box('metalPainted', f, -0.05, L + 0.05, top - 0.12, top + 0.08, -0.25, 0.1, metal, o.near ? 'klr' : 'klrb');
}

/** Single stones and bricks that came from another quarry or kiln: what keeps a big wall from looking printed. */
function masonry(s: Side, holes: readonly (readonly Hole[])[], z: Zone, side: Hole | null): void {
  const { c, p, L, o } = s, f = s.w.f, q = seeded(`stones ${p.fp.info.id} ${s.index}`), chart = o.b.chart(0.5, 0.5), cuv = [0, 0, 0.5, 0, 0.5, 0.5, 0, 0.5]; if (L < 3) return;
  for (const [i, e] of s.storeys.entries()) {
    const clad = e.k <= 0 ? c.base : c.skin, brick = clad.material === 'redBrick', [course, wide] = brick ? [0.075, 0.22] : [0.42, 0.84]; if (c.idiom === 'modern' && e.k > 0) return;
    const n = Math.min(brick ? 90 : 46, Math.round(L * e.h * (brick ? 0.5 : 0.3)));
    for (let k = 0; k < n; k++) {
      const row = Math.floor(q() * e.h / course), u0 = (Math.floor(q() * L / wide) + (row % 2) * 0.5) * wide, u1 = u0 + wide - 0.012, v0 = e.v + row * course, v1 = v0 + course - 0.012, tone = brick ? q.pick([0.5, 0.62, 0.72, 1.16]) : q.pick([0.8, 0.86, 0.9, 1.07, 1.1]), warm = brick ? 1 : q.range(0.965, 1.03);
      if (u1 > L - 0.02 || v1 > e.v + e.h || v0 < s.w.low + 0.6 && groundAt(s.ix, f, u0) > v0 - 0.05 || z && v0 < z[2] && u1 > z[0] && u0 < z[1] || [...holes[i], ...(side ? [side] : [])].some((h) => u1 > h.u0 - 0.02 && u0 < h.u1 + 0.02 && v1 > h.v0 - 0.02 && v0 < h.v1 + 0.02)) continue;
      const t = scaleRgb(clad.tint, tone); o.b.face(clad.material, f, u0, v0, u1, v1, 0.008, { tint: [t[0] * warm, t[1], t[2] / warm], chart, cuv });
    }
  }
}

/** Rainwater pipes, wall units on the back, small vents: what a used building carries. */
function services(s: Side, z: readonly [number, number] | null): void {
  const { o, c, p, L, bays: n, step } = s, { b } = o, f = s.w.f, q = seeded(`services ${p.fp.info.id} ${s.index}`); if (!o.near || n < 2 || s.w.clear < 0.8 || s.glazed) return; const deep = c.idiom === 'gothic' ? 0.02 : c.idiom === 'brick' ? 0.14 : 0.02, tone = c.idiom === 'gothic' ? rgb(0x4f6b60) : rgb(0x777c7e);
  for (let i = 1; i < n; i += 5) { const u = step * i + (c.idiom === 'gothic' ? 0.42 : 0.45); if (z && u > z[0] - 0.3 && u < z[1] + 0.3) continue; pipe(o, f, u, s.w.low, p.roofY - 0.55, 0.055, tone, deep); b.mid(() => b.box('metalPainted', f, u - 0.16, u + 0.16, p.roofY - 0.62, p.roofY - 0.3, 0, 0.26, { tint: tone, grime: 0.5 }, 'k')); }
  if (s.w === c.front || c.idiom === 'gothic' && s.w.street < 12) return;
  for (const e of s.storeys) if (e.k > 0) for (let i = 0; i < n; i++) if (q.chance(c.use === 'dorm' ? 0.4 : c.idiom === 'brick' ? 0.14 : 0.05) && groundAt(s.ix, f, step * (i + 0.5)) < e.v - 1.5) place(o, 'acWall', at(f, step * (i + 0.5) - 0.4, e.v + 0.12, 0), f);
}

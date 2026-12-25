import { DoubleSide, MeshBasicNodeMaterial, MeshStandardNodeMaterial, RepeatWrapping } from 'three/webgpu';
import type { Material, Node, Texture } from 'three/webgpu';
import { attribute, Break, cameraPosition, cameraViewMatrix, cos, dFdx, dFdy, float, floor, Fn, fract, fwidth, If, int, log2, Loop, max, min, mix, modelWorldMatrix, modelWorldMatrixInverse, mx_noise_float, normalMap, normalWorld, normalGeometry, normalWorldGeometry, positionLocal, positionWorld, sign, sin, smoothstep, sqrt, step, texture, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { AssetPort } from '../../contracts/assets.ts';
import type { MaterialPort } from '../../contracts/materials.ts';
import type { Surroundings } from './environment.ts';
import { createPlazaMaterials, plazaPools } from './plaza_materials.ts';
import { createPlazaRooms } from './plaza_rooms.ts';

/** Size of one repeat, metres. */
const ASHLAR = 4, DRESSED = 2;
/** Ground lamps: distance between them and from the wall, metres. Depth of a window recess. Assumed from wm_01. */
const LAMP_GAP = 4.8, LAMP_OUT = 1.1, RECESS = 0.3;
/** The rooms rendered by rooms.py: width, height, depth, and how far in front of them the camera stood. */
const ROOM = { w: 6, h: 3.72, d: 5, eye: 4 };
/** Near black paint of the sashes, linear. */
const PAINT = vec3(0.015, 0.015, 0.016);
/**
 * Colour of the stones against their textures. Measured on report_2011 p.22 and p.34 the rough stone has red to green 1.02 and blue to
 * green .97, the smooth stone 1.0 to 1.03 and .97 to 1.0; the street views of 2026 are warmer, so both lean that way. The smooth stone is 1.05 to 1.4 times as bright as the rough one beside it.
 */
const ROUGH = [0.945, 0.900, 0.840] as const, SMOOTH = [1.25, 1.29, 1.33] as const, FLAGS = [0.93, 0.95, 0.985] as const;
/** Relief stored in the ashlar height channel, metres from the joint plane. Same numbers as LOW and HIGH in ashlar.py. */
const LOW = -0.008, HIGH = 0.056;
type Vec2 = Node<'vec2'>;
/** Height of the building's own ground line, and a direction of the model turned into the world. Models are placed with a turn and a height. */
const footing = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).y;
const facing = (share: Node<'float'>): Node<'vec3'> => { const a = share.mul(Math.PI * 2); return modelWorldMatrix.mul(vec4(a.cos(), 0, a.sin(), 0)).xyz.normalize(); };
const toView = (n: Node<'vec3'>): Node<'vec3'> => cameraViewMatrix.mul(vec4(n, 0)).xyz.normalize();
const hash2 = (p: Vec2) => fract(p.dot(vec2(127.1, 311.7)).sin().mul(43758.5453));

interface Maps { colour: Texture; detail: Texture }
/** What a polished floor reflects, in the frame of the building: bright openings in walls of constant z, and lamps. */
export interface Mirror { openings: { z: number; y: number[]; x: number[][] }[]; lamps: number[][];
  /** ceiling lights in rows: first x, step, first z, step, half their side, height */ grid?: number[]; /** lit passage: x from and to, z of the lime and of the pink wall, floor, ceiling */ passage?: number[]; /** height of the floor */ floor?: number; /** panes in walls of constant z: z, x from and to, height from and to */ panes?: number[][]; /** rooms with these lights: x from and to, z from and to */ halls?: number[][]; /** the same for the lounge, whose lights are strips: middle and step in x and z, half length, half width, height */ lounge?: number[]; strips?: number[] }

/** Turns the slot names in the models into materials. Shared by every place of the campus. */
export async function createCampusMaterials(assets: AssetPort, port: MaterialPort, env: Surroundings) {
  const load = async (name: string): Promise<Maps> => {
    const [colour, detail] = await Promise.all([assets.load<Texture>('campus.' + name + '_c'), assets.load<Texture>('campus.' + name + '_n')]);
    for (const t of [colour, detail]) { t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; }
    return { colour, detail };
  };
  const [ashlar, dressed, broken, slate, rooms, flags] = await Promise.all([load('ashlar'), load('dressed'), load('broken'), load('slate'), assets.load<Texture>('campus.rooms_c'), assets.load<Texture>('campus.flags')]);

  const roomLit = (room: Node<'float'>): Node<'float'> => step(hash2(vec2(floor(room.mul(997)), 3)), env.evening.mul(0.40));
  const lampColour = (room: Node<'float'>): Node<'vec3'> => mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.86, 0.64), hash2(vec2(floor(room.mul(733)), 5)));

  /**
   * Light of the lamps that stand along the foot of the walls after dark and shine upwards, as on wm_01.
   * out: the way the wall faces. depth and clear place a point inside a window recess, metres behind the wall face and
   * above the sill, which throws its shadow on it.
   */
  const lampLight = (out: Node<'vec3'>, depth?: Node<'float'>, clear?: Node<'float'>, flood = false): Node<'float'> => {
    if (flood) {
      // The gate has no lamps at its foot. Lanterns of the forecourt and the street light it evenly from some way off, least near the ground.
      const h = positionWorld.y.sub(footing), at = h.sub(3.2).div(h.lessThan(3.2).select(float(3.0), float(6.0)));
      return at.mul(at).negate().exp().mul(0.095).add(0.022).mul(normalWorld.dot(out).clamp(0, 1).mul(0.75).add(0.25)).mul(env.night).mul(env.wash);
    }
    const p = positionWorld, n = normalWorld, rise = max(p.y.sub(footing), 0).toVar(), run = p.x.mul(out.z).sub(p.z.mul(out.x));
    const off = fract(run.div(LAMP_GAP)).sub(0.5).toVar(), away = depth ? depth.add(LAMP_OUT) : float(LAMP_OUT);
    const seen = vec3(n.x.mul(out.z).sub(n.z.mul(out.x)), n.y, n.dot(out)).toVar(), spread = rise.mul(0.42).add(0.58).toVar();
    let sum: Node<'float'> = float(0);
    // Higher up most light has bounced off the ground further out, so it never grazes the wall more steeply than at 1.5 m.
    for (const i of [-1, 0, 1]) {
      const dx = float(i).sub(off).mul(LAMP_GAP), l = vec3(dx, rise.min(1.5).negate().sub(0.35), away).normalize();
      sum = sum.add(dx.div(spread).pow(2).negate().exp().mul(seen.dot(l).div(max(l.z, 0.22)).clamp(0, 2.6)));
    }
    const power = rise.mul(-0.24).exp().mul(0.80).add(rise.mul(-0.5).exp().mul(4.4)).add(0.05).div(max(spread.mul(1.77 / LAMP_GAP), 1));
    const shade = depth && clear ? smoothstep(-0.35, 0.40, clear.sub(depth.mul(rise).div(LAMP_OUT))).mul(0.78).add(0.22) : float(1);
    sum = sum.add(0.16);
    return sum.mul(power).mul(shade).add(max(n.y, 0).mul(power).mul(0.30)).mul(env.night).mul(env.wash);
  };
  const LAMP = vec3(1.0, 0.49, 0.085);
  /** Horizontal direction a face looks, for faces that belong to a wall. */
  const outwards = (): Node<'vec3'> => { const g = normalWorldGeometry, h = vec3(g.x, 0, g.z); return h.div(max(h.length(), 0.05)); };

  interface Extra { /** how much brighter faces of the relief are that look up to the sky */ skyward?: number; /** colour of the stone against the texture, and how much of the texture's own hue stays */ tone?: readonly [number, number, number]; hue?: number; /** strength of the stored slopes */ slope?: number; joints?: number; out?: Node<'vec3'>; depth?: Node<'float'>; clear?: Node<'float'>; shade?: Node<'float'>; /** share of the sky seen from inside a porch */ sheltered?: number; /** carving: share of the surroundings seen */ open?: Node<'float'>; /** paving: distance from the wall, width, soil */ paving?: Node<'vec4'>; /** lit after dark from afar, without lamps at the foot */ flood?: boolean }
  /** Stone with the weathering map of one place: r dirt, g water runs, b moss, a exposure to rain. */
  const layered = (m: MeshStandardNodeMaterial, sample: ReturnType<typeof vec4>, d: ReturnType<typeof vec4>, map: Texture, porosity: number, x: Extra = {}): void => {
    const light = sample.xyz.dot(vec3(0.2126, 0.7152, 0.0722)), c = { xyz: mix(vec3(light, light, light), sample.xyz, x.hue ?? 1).mul(vec3(...(x.tone ?? [1, 1, 1] as const))) };
    const at = uv(1), p = positionWorld, up = max(normalWorldGeometry.y, 0), fleck = mx_noise_float(p.mul(38)).toVar();
    const grain = mx_noise_float(p.mul(9)).mul(0.5).add(0.5).toVar(), patch = mx_noise_float(p.mul(0.45)).mul(0.5).add(0.5).toVar();
    let w: Node<'vec4'> = texture(map, vec2(at.x, at.y)) as never, close: Node<'float'> = float(1), soil: Node<'float'> = float(0);
    if (x.paving) {
      // Grit gathers against the wall, in the joints and along the free edge; the wall also hides part of the sky.
      const from = vec2(max(x.paving.x, 0), max(x.paving.w.negate(), 0)).length(), edge = x.paving.y.sub(x.paving.x), ragged = grain.mul(0.022).add(fleck.mul(0.010));
      soil = max(smoothstep(0.030, 0.004, from.sub(ragged)), max(smoothstep(0.016, 0.002, edge.sub(ragged.mul(0.6))).mul(0.8), max(x.paving.z, smoothstep(0.95, 0.6, normalWorldGeometry.y)))).clamp(0, 1);
      close = float(1).sub(max(from, 0).mul(-9).exp().mul(0.45));
      w = vec4(from.mul(-7).exp().mul(0.45).add(0.16), 0, max(from.mul(-12).exp().mul(0.5), soil.mul(0.55)), 1);
    }
    if (x.open) w = vec4(x.open.oneMinus().mul(0.9).add(0.14), 0, 0, 0.7);
    const recess = smoothstep(0.5, 0.2, d.w).mul(x.joints ?? 1);
    const dirt = w.x.mul(grain.mul(0.4).add(0.55)).add(recess.mul(smoothstep(6, 22, positionWorld.distance(cameraPosition)).mul(0.55).add(0.22))).add(w.y.mul(0.50)).add(x.paving ? 0 : up.mul(0.22)).add(patch.mul(0.03)).clamp(0, 0.85);
    const soiled = mix(c.xyz, c.xyz.mul(vec3(0.36, 0.34, 0.30)), dirt), mossy = mix(soiled, soiled.mul(vec3(0.72, 0.86, 0.50)), w.z.mul(grain).mul(1.2).clamp(0, 0.8));
    // Grit in the angle between wall and ground, darkest where the map is fullest.
    const foot = x.paving ? soil : smoothstep(0.80, 1.05, w.x.add(fleck.mul(0.14)));
    // Walls that look away from the sun get only sky and light thrown back by the ground. The sky dome of the scene is even and blue, so what
    // the photographs 0313 and 0314 of 2026 show there is added here: upper faces of the relief bright, undersides and steep breaks dark, warm stone.
    const turned = smoothstep(0.62, 0.04, (x.depth && x.out ? x.out : normalWorldGeometry).dot(env.sun)).mul(env.night.oneMinus()).mul(x.sheltered ? 0 : 1).add(x.sheltered ? env.night.oneMinus().mul(0.35) : 0).toVar(), lean = d.xy.mul(2).sub(1), sky2 = float(x.skyward ?? 0);
    const shaped = lean.y.mul(sky2).mul(turned.mul(2.2).add(1)).sub(lean.length().mul(sky2).mul(turned).mul(0.75)).add(1).clamp(0.22, 2.1);
    const body = mix(mossy, vec3(0.060, 0.052, 0.040).mul(fleck.mul(0.5).add(1)), foot.mul(0.85)).mul(close).mul(shaped).mul(mix(vec3(1, 1, 1), x.depth ? vec3(1.02, 0.85, 0.69) : vec3(2.05, 1.72, 1.44), turned));
    m.emissiveNode = body.mul(x.flood ? vec3(1.0, 0.70, 0.40) : LAMP).mul(lampLight(x.out ?? outwards(), x.depth, x.clear, x.flood)).mul(x.shade ?? 1);
    // Rain reaches exposed faces, runs down them in bands, hangs in sheets below ledges and stands on flat tops.
    const g = outwards(), band = mx_noise_float(vec3(p.x.mul(g.z).sub(p.z.mul(g.x)).mul(3.1), p.y.mul(0.35), 3)).mul(0.5).add(0.5);
    const hit = w.w.mul(w.w).mul(smoothstep(0.12, 0.62, band.mul(0.6).add(patch.mul(0.4)))), wet = env.wetness.mul(max(hit, max(w.y.mul(1.6), smoothstep(0.25, 0.6, up).mul(x.paving ? grain.mul(0.5).add(patch.mul(0.4)).add(0.3) : float(1))))).clamp(0, 1).toVar();
    const pool = smoothstep(0.7, 0.95, up).mul(env.wetness).mul(smoothstep(0.44, 0.60, mx_noise_float(p.mul(vec3(1.7, 1, 2.6))).mul(0.35).add(0.5).add(grain.sub(0.5).mul(0.25)))).mul(soil.oneMinus());
    // Beside the lamps the moon counts for little, so walls answer less to its blue light.
    const adapted = mix(vec3(1, 1, 1), vec3(0.70, 0.50, 0.32), env.night);
    m.colorNode = vec4(body.mul(adapted).mul(mix(float(1), float(1 - porosity * 0.62), wet)), 1);
    if (x.sheltered) { close = close.mul(x.sheltered); }
    const film = x.paving ? 0.24 : porosity >= 1 ? 0.46 : 0.30;
    m.roughnessNode = mix(mix(d.z, float(film), wet), float(0.03), pool);
    const graze = smoothstep(0.02, 0.24, normalWorldGeometry.dot(cameraPosition.sub(p).normalize()).abs());
    const flat = graze.mul(x.slope ?? 1).mul(float(1).sub(wet.mul(0.35))).mul(float(1).sub(pool.mul(0.92)));
    const xy = d.xy.mul(2).sub(1).mul(flat), z = sqrt(max(float(1).sub(xy.dot(xy)), 0.04));
    if (x.paving) {
      // Standing water mirrors the foot of the wall and a strip of grey sky, broken up by ripples.
      const low = float(1).sub(cameraPosition.sub(p).normalize().y.clamp(0, 1)).pow(3), ripple = mx_noise_float(p.mul(vec3(5, 1, 9))).mul(0.35).add(0.75);
      m.emissiveNode = (m.emissiveNode as Node<'vec3'>).add(vec3(0.21, 0.225, 0.24).mul(pool.mul(0.85).add(wet.mul(0.12))).mul(low).mul(ripple).mul(env.night.oneMinus()));
    }
    m.normalNode = normalMap(vec3(xy, z).mul(0.5).add(0.5));
    // Seen almost edge-on a smooth plane mirrors the sky. Broken stone hides that behind its own grain, so dry stone loses the light of the surroundings there.
    const sheer = x.paving ? float(1) : mix(smoothstep(0.0, 0.22, normalWorldGeometry.dot(cameraPosition.sub(p).normalize()).abs()).mul(0.75).add(0.25), float(1), wet);
    const stand = x.paving ? float(1).sub(env.wetness.mul(0.42)) : float(1);
    // Under ledges and in the angles of carving little of the sky is seen; the map holds that as shelter from rain.
    const sky = x.paving || x.open ? float(1) : w.w.mul(0.62).add(0.38);
    m.aoNode = smoothstep(0.05, 0.5, d.w).mul(0.5).add(0.5).mul(close).mul(stand).mul(sky).mul(sheer);
  };
  const stone = (map: Texture, figures: Texture | null, gate = false): Record<string, Material> => {
    const weathered = (...[m, sample, d, own, porosity, x]: Parameters<typeof layered>): void => layered(m, sample, d, own, porosity, { ...x, flood: gate });
    const rough = new MeshStandardNodeMaterial({ metalness: 0 }), smooth = new MeshStandardNodeMaterial({ metalness: 0 });
    // The edge stones of a tile come in two kinds. Drawing the kind per 4 m edge keeps neighbours joined.
    // Same rule as kind() in coursing.py, which places the corner stones on the joints.
    const kind = (x: Node<'float'>, row: Node<'float'>): Node<'float'> => step(0.5, fract(x.mul(0.6180340).add(row.mul(0.4142136))));
    const layerAt = (st: Node<'vec2'>): Node<'int'> => { const c = floor(st.x), r = floor(st.y), f = fract(st.x), a = kind(c, r), b = kind(c.add(1), r);
      // Within 8 cm of a tile edge take the layer that has this edge on both sides, so that filtering never mixes in another stone.
      return int(mix(a, b, step(0.98, f)).mul(2).add(mix(b, a, step(f, 0.02))).add(0.5)) as Node<'int'>; };
    const base = uv().div(ASHLAR).toVar();
    // The stones of the gate are half as large, so its joints would melt into smears at twenty metres. A finer level of the picture keeps them.
    const crisp = gate ? 0.5 : 1, dx = dFdx(vec2(base.x, base.y.negate())).mul(crisp).toVar(), dy = dFdy(vec2(base.x, base.y.negate())).mul(crisp).toVar();
    const heightAt = (st: Node<'vec2'>, gx: Node<'vec2'>, gy: Node<'vec2'>): Node<'float'> => texture(ashlar.colour, vec2(st.x, st.y.negate())).depth(layerAt(st)).grad(gx, gy).w.mul(HIGH - LOW).add(LOW);
    // A direction in the frame of the wall: along it, upwards, outwards.
    const inWall = (v: Node<'vec3'>): Node<'vec3'> => { const n = normalWorldGeometry; return vec3(v.x.mul(n.z).sub(v.z.mul(n.x)), v.y, v.dot(n)); };
    const far = positionWorld.distance(cameraPosition);
    // Derivatives have to be taken before any branch: inside one, the pixels along its border read a wrong neighbour and show as specks.
    const slopes = (): [Node<'vec2'>, Node<'vec2'>] => { const st = uv().div(ASHLAR), q = vec2(st.x, st.y.negate()); return [dFdx(q).toVar() as Node<'vec2'>, dFdy(q).toVar() as Node<'vec2'>]; };
    // Walk down from the highest stone along the line of sight until the ray enters the relief.
    const hit = Fn(() => {
      const [gx, gy] = slopes();
      const v = inWall(cameraPosition.sub(positionWorld).normalize()).toVar(), slope = v.xy.div(max(v.z, 0.22)).div(ASHLAR).toVar();
      const steps = 22, drop = (HIGH - LOW) / steps, h = float(HIGH).toVar(), last = float(HIGH).toVar(), before = float(0).toVar(), found = float(0).toVar();
      If(far.lessThan(18), () => {
        Loop(steps, () => {
          const q = heightAt(base.add(slope.mul(h)), gx, gy);
          If(q.greaterThan(h), () => { const a = q.sub(h), b = max(before, 0.0001); found.assign(mix(h, last, a.div(a.add(b)))); Break(); });
          before.assign(h.sub(q)); last.assign(h); h.subAssign(drop);
        });
      });
      const fade = smoothstep(18, 11, far);
      return vec3(base.add(slope.mul(found).mul(fade)), found);
    })().toVar();
    const at = vec2(hit.x, hit.y.negate()), layer = layerAt(hit.xy);
    // Stones shade each other and their own edges. toward: the light, in the frame of the wall.
    const relief = (toward: Node<'vec3'>, on: Node<'float'>): Node<'float'> => Fn(() => {
      const [gx, gy] = slopes(), lit = float(1).toVar();
      If(far.lessThan(40).and(on.greaterThan(0.01)), () => {
        const l = toward.toVar(), start = heightAt(hit.xy, gx, gy).toVar(), run = l.xy.div(max(l.z, 0.12)).div(ASHLAR);
        const part = float(0).toVar();
        Loop(11, () => {
          part.addAssign(1 / 11);
          const up = float(HIGH).sub(start).mul(part).add(0.002), over = heightAt(hit.xy.add(run.mul(up)), gx, gy).sub(start.add(up));
          lit.assign(min(lit, float(1).sub(over.mul(90)).clamp(0, 1)));
        });
      });
      return mix(float(1), lit, smoothstep(40, 26, far));
    })();
    // A wall that turns its back to the sun gets none of it, however its stones are tilted.
    const facesSun = smoothstep(0.0, 0.06, normalWorldGeometry.dot(env.sun));
    rough.receivedShadowNode = Fn(([shadow]: [Node<'vec4'>]) => shadow.mul(relief(inWall(env.sun), float(1))).mul(facesSun)) as never;
    const g = normalWorldGeometry, rise = max(positionWorld.y.sub(footing), 0), run = positionWorld.x.mul(g.z).sub(positionWorld.z.mul(g.x));
    const below = vec3(fract(run.div(LAMP_GAP)).sub(0.5).mul(-LAMP_GAP), rise.min(1.5).negate().sub(0.6), LAMP_OUT).normalize();
    weathered(rough, texture(ashlar.colour, at).depth(layer).grad(dx, dy) as never, texture(ashlar.detail, at).depth(layer).grad(dx, dy) as never, map, 1, { joints: 0.9, tone: ROUGH, hue: 0.4, skyward: 0.55, slope: 1, shade: relief(below, env.night).mul(0.25).add(0.75) });
    // Walls set back between buttresses see little of the sky.
    const behind = new MeshStandardNodeMaterial({ metalness: 0 });
    weathered(behind, texture(ashlar.colour, at).depth(layer).grad(dx, dy) as never, texture(ashlar.detail, at).depth(layer).grad(dx, dy) as never, map, 1, { joints: 0.9, tone: ROUGH, hue: 0.4, skyward: 0.55, slope: 1, sheltered: 0.5, shade: float(0.6) });
    behind.receivedShadowNode = rough.receivedShadowNode; behind.shadowSide = DoubleSide; behind.name = 'campus/ashlar_in';
    // Walls of the planting beds: the same stone out of reach of the ground lamps.
    const low = new MeshStandardNodeMaterial({ metalness: 0 });
    weathered(low, texture(ashlar.colour, at).depth(layer).grad(dx, dy) as never, texture(ashlar.detail, at).depth(layer).grad(dx, dy) as never, map, 1, { joints: 0.9, tone: ROUGH, hue: 0.4, skyward: 0.55, shade: float(0) });
    low.receivedShadowNode = rough.receivedShadowNode;
    low.emissiveNode = (low.colorNode as Node<'vec4'>).xyz.mul(vec3(1.0, 0.72, 0.42)).mul(env.night).mul(env.wash).mul(0.045);
    low.name = 'campus/low';
    const fine = uv().div(DRESSED), to = vec2(fine.x, fine.y.negate());
    weathered(smooth, texture(dressed.colour, to) as never, texture(dressed.detail, to) as never, map, 0.8, { tone: SMOOTH });
    // Inside the porch little sky is seen, and after dark only what the lanterns throw in.
    const inner = new MeshStandardNodeMaterial({ metalness: 0 });
    weathered(inner, texture(dressed.colour, to) as never, texture(dressed.detail, to) as never, map, 0.8, { tone: SMOOTH, sheltered: 0.42, shade: float(0.10) });
    if (!gate) {
      // The porch of the main hall is a deep recess (p.22): it darkens quickly behind the arch, least on the floor, where the sun still reaches.
      const q = positionLocal, deep = smoothstep(-3.90, -5.98, q.z), within = step(q.x.abs(), 2.01).mul(step(q.z, -4.00)).mul(step(-6.73, q.z)).mul(step(q.y, 5.51));
      const dim = mix(float(1), mix(mix(float(0.42), float(0.24), deep), mix(float(0.80), float(0.42), deep), max(normalWorldGeometry.y, 0)), within);
      for (const m of [inner, smooth]) m.colorNode = vec4((m.colorNode as Node<'vec4'>).xyz.mul(dim), 1);
    }
    inner.name = 'campus/inner';
    // Narrow upright recesses of the gate: hardly any sky, some of the lamps.
    const nook = new MeshStandardNodeMaterial({ metalness: 0 });
    weathered(nook, texture(dressed.colour, to) as never, texture(dressed.detail, to) as never, map, 0.8, { tone: SMOOTH, sheltered: 0.40, shade: float(0.45) });
    nook.name = 'campus/nook';
    // Steps and kerbs stand in front of the ground lamps, so only light thrown back by the wall reaches them.
    const kerb = new MeshStandardNodeMaterial({ metalness: 0 });
    weathered(kerb, texture(dressed.colour, to) as never, texture(dressed.detail, to) as never, map, 0.8, { tone: FLAGS, shade: float(0) });
    // The steps to the main door also get the light of the two lanterns beside it.
    const door = positionLocal.sub(vec3(0, 1.5, -3.25)).length(), near = door.mul(-0.85).exp().mul(1.5);
    kerb.emissiveNode = (kerb.colorNode as Node<'vec4'>).xyz.mul(vec3(1.0, 0.66, 0.34)).mul(env.night).mul(env.wash).mul(near.add(0.045));
    kerb.name = 'campus/kerb';
    const corner = new MeshStandardNodeMaterial({ metalness: 0 });
    weathered(corner, texture(broken.colour, to) as never, texture(broken.detail, to) as never, map, 1, { joints: 0.5, tone: ROUGH, hue: 0.4, skyward: 0.55, slope: 1 });
    for (const m of [smooth, corner, inner, nook]) m.receivedShadowNode = Fn(([shadow]: [Node<'vec4'>]) => shadow.mul(facesSun)) as never;
    corner.name = 'campus/broken'; rough.name = 'campus/ashlar'; smooth.name = 'campus/dressed';
    const tile = uv().div(2.4), tt = vec2(tile.x, tile.y.negate()), roof = new MeshStandardNodeMaterial({ metalness: 0 });
    weathered(roof, texture(slate.colour, tt) as never, texture(slate.detail, tt) as never, map, 0.5, { joints: 0.2 });
    roof.name = 'campus/slate';
    // Weathered slate is dull: seen along a slope towards a low sun it must keep its colour.
    const dull = (m: MeshStandardNodeMaterial): void => { m.roughnessNode = mix(float(1), m.roughnessNode as Node<'float'>, env.wetness); m.colorNode = vec4((m.colorNode as Node<'vec4'>).xyz.mul(mix(float(0.55), float(1), smoothstep(0.05, 0.45, normalWorldGeometry.dot(cameraPosition.sub(positionWorld).normalize()).abs()))), 1); };
    dull(roof);
    // The far side of a corner stone, seen almost edge-on, must not shine as a pale line.
    dull(corner);
    // Slate hung on upright cheeks stays darker than the weathered roof, as on report_2011 p.33.
    const cheek = new MeshStandardNodeMaterial({ metalness: 0 });
    weathered(cheek, texture(slate.colour, tt) as never, texture(slate.detail, tt) as never, map, 0.5, { joints: 0.2, tone: [0.40, 0.46, 0.56] });
    cheek.name = 'campus/cheek';
    // Reveals are the same stone, lit from the room behind them.
    const reveal = new MeshStandardNodeMaterial({ metalness: 0 });
    const w = attribute<'vec4'>('_window', 'vec4'), seen = step(w.z, 1.01);
    weathered(reveal, texture(dressed.colour, to) as never, texture(dressed.detail, to) as never, map, 0.8,
      { tone: [SMOOTH[0] * 0.86, SMOOTH[1] * 0.84, SMOOTH[2] * 0.80], out: facing(w.y), depth: w.z.min(1).mul(RECESS), clear: positionLocal.y.sub(w.w), shade: seen });
    const paving = new MeshStandardNodeMaterial({ metalness: 0 });
    weathered(paving, texture(dressed.colour, to) as never, texture(dressed.detail, to) as never, map, 0.8, { paving: w, tone: FLAGS });
    paving.name = 'campus/paving';
    const carved = new MeshStandardNodeMaterial({ metalness: 0 });
    if (figures) {
      // The fine shape of a figure is a picture taken from the front, laid over its coarse mesh.
      const t = texture(figures, uv(1)), out = facing(w.y), xy = t.xy.mul(2).sub(1), z = sqrt(max(float(1).sub(xy.dot(xy)), 0.02));
      // Finer flecks than on the walls (p.188). The picture of the stone is folded back and forth between two of its joints.
      const bed = fract(uv().y.mul(1.7).div(1.16)).mul(2).sub(1).abs().mul(0.58).add(0.57), small = vec2(uv().x.mul(1.7), bed).div(DRESSED), ts = vec2(small.x, small.y.negate());
      weathered(carved, texture(dressed.colour, ts) as never, texture(dressed.detail, ts) as never, map, 0.8, { joints: 0, tone: SMOOTH, out, open: t.z, shade: t.z });
      const shaped = vec3(out.z, 0, out.x.negate()).mul(xy.x).add(vec3(0, 1, 0).mul(xy.y)).add(out.mul(z));
      // Flanks that the picture cannot see keep the normal of the mesh.
      carved.normalNode = toView(mix(normalWorldGeometry, shaped, smoothstep(0.05, 0.35, normalWorldGeometry.dot(out))));
      carved.colorNode = vec4((carved.colorNode as Node<'vec4'>).xyz.mul(smoothstep(0.22, 0.90, t.z).mul(0.92).add(0.08)), 1);
      carved.aoNode = t.z;
    }
    carved.name = 'campus/carved';
    reveal.emissiveNode = (reveal.emissiveNode as Node<'vec3'>).add((reveal.colorNode as Node<'vec4'>).xyz.mul(lampColour(w.x)).mul(roomLit(w.x)).mul(env.night).mul(w.z.mul(w.z)).mul(seen).mul(0.80));
    // A recess in a wall without sun sees little of the sky: it is darker than the wall round it (street views 0313 and 0314).
    const away = smoothstep(0.62, 0.04, facing(w.y).dot(env.sun)).mul(env.night.oneMinus());
    reveal.colorNode = vec4((reveal.colorNode as Node<'vec4'>).xyz.mul(away.mul(-0.74).add(1)), 1);
    reveal.name = 'campus/reveal';
    // Roof and walls also cast with the side that looks at the sun. With their far side alone the shadow would begin right at the rear wall, and sunlight would leak onto every small ledge there.
    for (const m of [rough, roof]) m.shadowSide = DoubleSide;
    return { 'campus/cheek': cheek, 'campus/inner': inner, 'campus/nook': nook, 'campus/ashlar_in': behind, 'campus/ashlar': rough, 'campus/dressed': smooth, 'campus/broken': corner, 'campus/reveal': reveal, 'campus/paving': paving, 'campus/kerb': kerb, 'campus/low': low, 'campus/carved': carved, 'campus/slate': roof };
  };
  const glass = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.06 });
  {
    // x: room, y: light, z: sill height, w: height of the light. uv is metres from the middle of the group and up the wall.
    // Behind the glass stands one of eight rendered rooms. The line of sight is followed to the wall, floor or ceiling
    // it meets, and that point is looked up in the picture of the room.
    const w = attribute<'vec4'>('_window', 'vec4'), n = normalWorldGeometry, eye = positionWorld.sub(cameraPosition).normalize();
    const along = eye.x.mul(n.z).sub(eye.z.mul(n.x)), into = max(eye.dot(n).negate(), 0.05), start = uv().y.sub(w.z.sub(0.74));
    const toSide = float(ROOM.w / 2).sub(sign(along).mul(uv().x)).div(max(along.abs(), 0.001)), toBack = float(ROOM.d).div(into);
    const toEnd = mix(start.div(max(eye.y.negate(), 0.001)), float(ROOM.h).sub(start).div(max(eye.y, 0.001)), step(0, eye.y));
    const t = min(toBack, min(toSide, toEnd)), depth = into.mul(t), small = float(ROOM.eye).div(depth.add(ROOM.eye));
    const flip = step(0.5, hash2(vec2(floor(w.x.mul(577)), 6))).mul(2).sub(1), kind = floor(hash2(vec2(floor(w.x.mul(877)), 8)).mul(8));
    const px = uv().x.add(along.mul(t)).mul(small).mul(flip).div(ROOM.w).add(0.5).clamp(0.004, 0.996), py = start.add(eye.y.mul(t)).sub(ROOM.h / 2).mul(small).div(ROOM.h).add(0.5).clamp(0.004, 0.996);
    const blur = log2(max(positionWorld.distance(cameraPosition).add(t).mul(small).mul(0.26), 1));
    const inside = texture(rooms, vec2(kind.mod(4).add(px).div(4), floor(kind.div(4)).add(py.oneMinus()).div(2))).level(blur).xyz.pow(1.5).mul(1.7);
    // By day the only light comes in through the window: colours fade and the back of the room is dim.
    const grey = inside.dot(vec3(0.3, 0.6, 0.1)), shaded = mix(vec3(grey, grey, grey), inside, 0.35).mul(depth.mul(-0.45).exp().mul(0.8).add(0.2));
    const lit = roomLit(w.x), used = lit.mul(env.night), level = hash2(vec2(floor(w.x.mul(331)), 2)).mul(0.75).add(0.45);
    // Pale roller blinds hang behind the upper panes of most lights, as in the photographs. People in a lit room raise some.
    const v = uv().y.sub(w.z).div(w.w), some = hash2(vec2(floor(w.y.mul(613)), 9)), free = hash2(vec2(floor(w.y.mul(419)), 4)), lower = mix(float(0.36).add(free.mul(0.07)), free.mul(1.1).sub(0.1), step(0.6, some));
    const drawn = step(mix(float(0.1), float(0.62), used), some).mul(smoothstep(lower.sub(0.004), lower.add(0.004), v)), weave = hash2(vec2(floor(uv().y.mul(160)), 1)).mul(0.08).add(0.92);
    const cloth = vec3(0.62, 0.60, 0.54).mul(weave).mul(smoothstep(0, 0.09, v.sub(lower)).mul(0.15).add(0.85));
    // Glazing bars are painted here with the share of the pixel they cover, for views where the modelled ones are too fine.
    const at = uv(1), cell = fwidth(at).max(0.0001), half = float(0.055), wide = max(vec2(half, half), cell.mul(0.5));
    const near = fract(at.add(0.5)).sub(0.5).abs(), cover = wide.sub(near).div(cell).add(0.5).clamp(0, 1).mul(half.div(wide)), bar = max(cover.x, cover.y).toVar();
    glass.colorNode = vec4(mix(mix(shaded.mul(0.10), cloth.mul(0.42), drawn), PAINT, bar), 1);
    // A blind in a lit room glows, brighter towards the ceiling lamps.
    const glow = mix(inside.mul(0.62), cloth.mul(v.mul(0.20).add(0.20)), drawn).mul(lampColour(w.x)).mul(level).mul(used);
    // Dark rooms still get a little light from the corridor, and dark panes mirror the glow of the town.
    const faint = shaded.mul(vec3(0.9, 0.85, 0.7)).mul(0.016).mul(drawn.oneMinus()).add(vec3(0.0050, 0.0048, 0.0052).mul(uv().y.mul(0.25).fract().mul(0.5).add(0.6))).mul(env.night).mul(lit.oneMinus());
    const lamps = lampLight(n, float(RECESS), uv().y.sub(w.z)).toVar();
    glass.emissiveNode = mix(glow.add(faint).add(cloth.mul(LAMP).mul(drawn).mul(0.5).mul(lamps)), PAINT.mul(LAMP).mul(lamps).add(PAINT.mul(used).mul(0.6)), bar);
    glass.aoNode = mix(float(1), float(0.3), env.night);
    // Painted bars are timber: they must not mirror the sky like the pane they are drawn on.
    glass.roughnessNode = mix(float(0.045), float(0.6), bar);
    // Old panes are never flat, so what they mirror bends slightly.
    const bend = vec2(mx_noise_float(vec3(uv().mul(2.1), 1)), mx_noise_float(vec3(uv().mul(2.1), 7))).mul(0.012);
    // Rain: standing drops, and a few that run down and leave a wavering track.
    const beads = (scale: number, share: number): Node<'vec3'> => {
      const a = uv().mul(scale), c = floor(a), size = hash2(c.add(3)).mul(0.24).add(0.10);
      const q = fract(a).sub(0.5).sub(vec2(hash2(c.add(17)), hash2(c.add(31))).sub(0.5).mul(0.45)), r = q.div(size), on = step(hash2(c.add(53)), share).mul(smoothstep(1, 0.75, r.length()));
      return vec3(r.mul(on), on);
    };
    const col = uv().x.mul(17), lane = floor(col), own = hash2(vec2(lane, floor(w.y.mul(97)))), y = uv().y;
    const sway = mx_noise_float(vec3(lane.mul(5.3), y.mul(5), 2)).mul(0.22), xr = fract(col).sub(0.5).sub(sway), fall = fract(y.mul(0.55).add(env.seconds.mul(own.mul(0.12).add(0.05))).add(own.mul(7)));
    const track = smoothstep(0.10, 0.05, xr.abs()).mul(smoothstep(0.75, 0.05, fall)).mul(step(own, 0.55)), dry = smoothstep(0.98, 0.72, v).oneMinus();
    const drops = beads(62, 0.42).add(beads(31, 0.20)).toVar(), show = env.rain.mul(smoothstep(7, 3, positionWorld.distance(cameraPosition))).mul(dry.oneMinus()).toVar();
    const lean = bend.add(drops.xy.mul(0.55).add(vec2(xr.mul(7).mul(track), 0)).mul(show));
    // What the panes mirror: sky, and a line of trees and roofs across the way. Each pane sits a little askew.
    const pane = floor(at).add(floor(w.y.mul(211)).mul(7)), askew = vec2(hash2(pane), hash2(pane.add(41))).sub(0.5).mul(0.018).add(lean);
    const tilted = n.add(vec3(n.z, 0, n.x.negate()).mul(askew.x)).add(vec3(0, 1, 0).mul(askew.y)).normalize(), back = eye.reflect(tilted).toVar();
    const turn = back.x.div(back.z.abs().add(0.15)), high = back.y.toVar();
    const crowns = mx_noise_float(vec3(turn.mul(2.3), 3, 1)).mul(0.10).add(mx_noise_float(vec3(turn.mul(11), high.mul(9), 5)).mul(0.035)).add(0.15);
    const clouds = smoothstep(0.0, 0.5, mx_noise_float(vec3(back.x.div(high.max(0).add(0.25)).mul(1.4), back.z.div(high.max(0).add(0.25)).mul(1.4), 9)));
    const sky = mix(mix(vec3(0.62, 0.74, 0.86), vec3(0.20, 0.36, 0.66), smoothstep(0.05, 0.75, high)), vec3(0.95, 0.95, 0.95), clouds.mul(0.65));
    const leaves = vec3(0.055, 0.070, 0.035).mul(mx_noise_float(vec3(turn.mul(26), high.mul(26), 2)).mul(0.6).add(1)), overcast = mix(sky, vec3(0.42, 0.46, 0.50), env.rain.mul(0.85));
    const mirrored = mix(leaves, overcast, smoothstep(-0.008, 0.012, high.sub(crowns))).mul(float(1).sub(env.night)), rimmed = float(1).sub(eye.dot(tilted).abs()).pow(5).mul(0.9).add(0.10);
    glass.emissiveNode = (glass.emissiveNode as Node<'vec3'>).add(mirrored.mul(rimmed).mul(bar.oneMinus()));
    glass.normalNode = toView(n.add(vec3(n.z, 0, n.x.negate()).mul(lean.x)).add(vec3(0, 1, 0).mul(lean.y)).normalize());
    glass.name = 'campus/glass';
  }
  // Painted timber sashes, lit by the ground lamps where the sill lets them.
  const frames = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.82 });
  {
    const w = attribute<'vec4'>('_window', 'vec4'), lit = roomLit(w.x).mul(env.night);
    frames.colorNode = vec4(PAINT, 1);
    // Light from the room spills over the edges of the bars, and the night sky keeps them from going black.
    frames.emissiveNode = PAINT.mul(LAMP).mul(lampLight(facing(w.y), float(RECESS), positionLocal.y.sub(w.w)))
      .add(PAINT.mul(lampColour(w.x)).mul(lit).mul(0.7)).add(PAINT.mul(vec3(0.16, 0.18, 0.24)).mul(env.night));
    frames.name = 'campus/sash';
  }
  /** Plain painted or metal parts, lit by the ground lamps like the wall they stand on. */
  const plain = (name: string, base: Node<'vec3'>, roughness: number): MeshStandardNodeMaterial => {
    const m = new MeshStandardNodeMaterial({ metalness: 0 }), p = positionWorld, streak = mx_noise_float(p.mul(vec3(38, 2.2, 38))).mul(0.16).add(1), c = base.mul(streak);
    m.colorNode = vec4(c, 1); m.roughnessNode = mix(float(roughness), float(0.25), env.wetness.mul(0.6)); m.emissiveNode = c.mul(LAMP).mul(lampLight(outwards()));
    m.name = name;
    return m;
  };
  const simple: Record<string, Material> = { 'campus/wood': plain('campus/wood', vec3(0.0095, 0.0105, 0.0110), 0.92), 'campus/copper': plain('campus/copper', vec3(0.250, 0.385, 0.320), 0.7), 'campus/pipe': plain('campus/pipe', vec3(0.010, 0.030, 0.019), 0.7), 'campus/iron': plain('campus/iron', vec3(0.030, 0.031, 0.033), 0.5), 'campus/pole': plain('campus/pole', vec3(0.66, 0.67, 0.68), 0.4),
    'campus/deck': plain('campus/deck', vec3(0.062, 0.300, 0.195), 0.6), 'campus/brass': plain('campus/brass', vec3(0.42, 0.27, 0.075), 0.35), 'campus/gate': plain('campus/gate', vec3(0.026, 0.038, 0.042), 0.5) };
  {
    // Painted plaster under a roof: little sky reaches it, and a ceiling lamp warms it after dark.
    const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.92 }), p = positionWorld, q = positionLocal;
    // Old lime plaster above the granite (p.22): grainy, clouded, stained where water came through, and darker towards the ceiling and the corners.
    const cloud = mx_noise_float(p.mul(1.3)).mul(0.5).add(0.5), sand = mx_noise_float(p.mul(120)).mul(0.10).add(mx_noise_float(p.mul(42)).mul(0.08)), stain = smoothstep(0.55, 0.85, mx_noise_float(p.mul(vec3(3.1, 0.7, 3.1))).mul(0.5).add(0.5));
    const up = q.y.sub(4.06).div(1.4).clamp(0, 1), corner = smoothstep(0, 0.55, float(1.956).sub(q.x.abs())).mul(smoothstep(0, 0.30, q.y.sub(4.12)).mul(0.45).add(0.55));
    const wall = vec3(0.300, 0.278, 0.236).mul(cloud.mul(0.30).add(0.82).add(sand)).mul(stain.mul(-0.22).add(1)).mul(up.mul(-0.50).add(1)).mul(corner.mul(0.45).add(0.55)).toVar();
    m.colorNode = vec4(wall.mul(0.42), 1); m.aoNode = float(0.45); m.emissiveNode = wall.mul(vec3(1.0, 0.72, 0.42)).mul(env.night).mul(0.34); m.name = 'campus/plaster';
    const lamp = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.3 });
    lamp.colorNode = vec4(0.62, 0.58, 0.50, 1); lamp.emissiveNode = vec3(1.0, 0.70, 0.36).mul(env.night).mul(2.4); lamp.name = 'campus/lamp';
    simple['campus/plaster'] = m; simple['campus/lamp'] = lamp;
    // Small square tiles of the path at the rear door, 10 cm apart. Far away the joints melt into one tone.
    const tiles = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.8 }), t = positionLocal.xz.div(0.1), one = floor(t), rim = fract(t).sub(0.5).abs(), wide = fwidth(t).length().clamp(0.02, 1);
    const joint = smoothstep(float(0.455).sub(wide.mul(0.5)), float(0.455).add(wide.mul(0.5)), max(rim.x, rim.y)).mul(smoothstep(1.0, 0.35, wide)), worn = mx_noise_float(p.mul(2.2)).mul(0.10).add(mx_noise_float(p.mul(55)).mul(0.07)).add(1);
    const face = vec3(0.350, 0.318, 0.258).mul(hash2(one).mul(0.20).add(0.88)).mul(worn);
    tiles.colorNode = vec4(mix(face, vec3(0.105, 0.092, 0.074), joint).mul(mix(float(1), float(0.62), env.wetness)), 1); tiles.roughnessNode = mix(float(0.8), float(0.3), env.wetness); tiles.name = 'campus/tiles'; simple[tiles.name] = tiles;
    // Flat iron bars over a dark shaft.
    const grate = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.6 }), g = positionLocal, bars = max(step(0.72, fract(g.x.mul(26))), step(0.90, fract(g.z.mul(7))));
    grate.colorNode = vec4(mix(vec3(0.004, 0.004, 0.005), vec3(0.075, 0.066, 0.058), mix(bars, float(0.32), smoothstep(10, 28, p.distance(cameraPosition)))), 1); grate.name = 'campus/grate'; simple[grate.name] = grate;
  }
  {
    // Cloth in the wind: waves run from the pole to the free edge and grow on the way. u covers one flag in each half of the picture.
    const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.85, side: DoubleSide }), along = fract(uv().x.mul(1.999)), own = floor(uv().x.mul(1.999)).mul(1.7);
    const beat = env.seconds.mul(env.rain.mul(2).add(4.2)), wave = along.mul(8).add(uv().y.mul(1.2)).sub(beat).add(own), slower = along.mul(3.1).sub(beat.mul(0.43)).add(own);
    m.positionNode = positionLocal.add(vec3(0, sin(slower).mul(along).mul(0.05), sin(wave).mul(0.10).add(sin(slower).mul(0.13)).mul(along)));
    // The folds are finer than the mesh, so their shading comes from the slope of the wave itself.
    const slope = cos(wave).mul(0.10).mul(along).mul(8 / 1.6);
    const cloth = texture(flags, uv()).xyz;
    m.colorNode = vec4(cloth.mul(slope.mul(0.35).add(0.92)).mul(mix(float(1), float(0.72), env.wetness)), 1);
    m.emissiveNode = cloth.mul(vec3(0.05, 0.055, 0.07)).mul(env.night);
    m.name = 'campus/flag';
    simple['campus/flag'] = m;
  }
  {
    // The iron gates stand away from the lamps, and green paint would shine far too brightly in their yellow light.
    const m = simple['campus/gate'] as MeshStandardNodeMaterial; m.emissiveNode = vec3(0.0050, 0.0044, 0.0030).mul(env.night);
    // Old paint: chalky where the sun reaches it, rubbed bare in spots, rust below the rails and dirt near the ground.
    const p = positionWorld, cloud = mx_noise_float(p.mul(2.3)).mul(0.5).add(0.5), chip = smoothstep(0.52, 0.66, mx_noise_float(p.mul(vec3(31, 19, 31))).mul(0.5).add(0.5)), run = mx_noise_float(p.mul(vec3(26, 1.6, 26))).mul(0.5).add(0.5);
    const paint = mix(vec3(0.024, 0.034, 0.034), vec3(0.062, 0.078, 0.074), cloud.mul(0.7).add(max(normalWorldGeometry.y, 0).mul(0.4)).clamp(0, 1)), low = smoothstep(0.9, 0, p.y.sub(footing));
    const aged = mix(mix(paint, vec3(0.085, 0.048, 0.028), smoothstep(0.60, 0.80, run).mul(0.45)), vec3(0.110, 0.095, 0.082), chip.mul(0.45));
    m.colorNode = vec4(mix(aged, vec3(0.070, 0.060, 0.048), low.mul(run).mul(0.6)), 1); m.roughnessNode = mix(cloud.mul(0.25).add(0.50), float(0.25), env.wetness.mul(0.6));
  }
  if (assets.has('campus.leafage')) {
    // Garden trees: cards of needles or leaves over a dark body. The cards keep the normals of the whole crown, so it is lit as one round shape.
    const cards = await assets.load<Texture>('campus.leafage'); cards.anisotropy = 4; cards.needsUpdate = true;
    const fresh = step(1, uv().x), t = texture(cards, vec2(uv().x.sub(fresh), uv().y)), p = positionWorld, broad = mx_noise_float(p.mul(0.9)).mul(0.22).add(1), pine = step(uv().x, 0.5);
    const BOX = vec3(0.112, 0.124, 0.135), NEEDLE = vec3(0.146, 0.170, 0.150);
    // The underside of every pad lies in its own shade.
    const under = smoothstep(-0.75, 0.55, normalWorldGeometry.y).mul(0.50).add(0.50), tint = mix(mix(BOX, vec3(0.300, 0.262, 0.205), fresh), NEEDLE, pine), leaf = t.xyz.mul(tint).mul(broad).mul(under).mul(0.80);
    const leaves = new MeshStandardNodeMaterial({ metalness: 0, roughness: 1, side: DoubleSide, alphaTest: 0.42 });
    // Dense foliage shades itself: hardly any sky is mirrored, which would turn the leaves grey.
    leaves.aoNode = under.mul(0.62).sub(0.10);
    // Smaller pictures of thin needles fade; from further away they count for more, so that the crowns keep their fringe.
    leaves.colorNode = vec4(mix(leaf, leaf.mul(0.62), env.wetness), t.w.mul(smoothstep(3, 22, p.distance(cameraPosition)).mul(0.45).add(0.94)).min(1));
    leaves.normalNode = toView(normalWorldGeometry);
    // After dark the lamps at the foot of the building catch the planting too, most of all from below.
    const floods = LAMP.mul(p.y.sub(footing).max(0).mul(-0.17).exp()).mul(normalWorldGeometry.y.mul(-0.35).add(0.75)).mul(env.night).mul(env.wash).mul(1.5).toVar();
    const gust = env.seconds.mul(1.7).add(p.x.mul(0.8)).add(p.z.mul(0.6)).toVar();
    leaves.positionNode = positionLocal.add(vec3(sin(gust), sin(gust.mul(1.7)).mul(0.4), cos(gust.mul(0.9))).mul(env.rain.mul(0.010).add(0.006)));
    // Against the sun some light comes through the needles.
    leaves.emissiveNode = leaf.mul(vec3(1.0, 0.95, 0.5)).mul(max(normalWorldGeometry.dot(env.sun).negate(), 0).mul(0.35)).mul(env.night.oneMinus()).add(leaf.mul(floods));
    leaves.name = 'campus/leafage';
    const body = new MeshStandardNodeMaterial({ metalness: 0, roughness: 1 });
    body.aoNode = float(0.70);
    // Two layers of the same cards, one behind the other, cover the solid body.
    // They are laid on from the side a point faces, so that they are never stretched.
    const q = positionLocal, face = normalGeometry.abs(), top = step(max(face.x, face.z), face.y), flank = step(face.z, face.x);
    const pick = (v: Node<'vec3'>): Vec2 => mix(mix(v.xy, v.zy, flank), v.xz, top) as Vec2, at = pick(q).toVar(), ax = pick(dFdx(q)).toVar(), ay = pick(dFdy(q)).toVar();
    const box = step(40, uv().x), layer = (size: Node<'float'>, dx: number, dy: number): Node<'vec4'> => { const a = at.div(size).add(vec2(dx, dy)), one = floor(a), turn = hash2(one.add(dx)).mul(Math.PI * 2), h = fract(a).sub(0.5).mul(0.46), f = vec2(h.x.mul(turn.cos()).sub(h.y.mul(turn.sin())), h.x.mul(turn.sin()).add(h.y.mul(turn.cos()))).add(0.5); return texture(cards, vec2(f.x.add(box).mul(0.5), f.y)).grad(ax.div(size).mul(vec2(0.23, 0.46)), ay.div(size).mul(vec2(0.23, 0.46))) as never; };
    const upper = layer(mix(float(0.170), float(0.090), box), 0, 0), lower = layer(mix(float(0.130), float(0.070), box), 0.37, 0.61), own = mix(NEEDLE, BOX, box);
    const near = mix(mix(vec3(0.006, 0.010, 0.004), lower.xyz.mul(own).mul(0.55), smoothstep(0.3, 0.6, lower.w)), upper.xyz.mul(own).mul(1.12), smoothstep(0.3, 0.6, upper.w));
    // From further away thin needles melt into the gaps between them; the crown then takes their mean colour instead of the dark behind them.
    const packed = mix(near, own.mul(vec3(0.50, 0.68, 0.31)).mul(0.62), smoothstep(5, 24, p.distance(cameraPosition)).mul(0.8).mul(box.oneMinus()));
    body.colorNode = vec4(mix(packed, packed.mul(0.62), env.wetness).mul(broad).mul(under), 1); body.emissiveNode = packed.mul(floods); body.name = 'campus/leafbody';
    const bark = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.95 }), scales = mx_noise_float(p.mul(vec3(9, 4, 9))).mul(0.5).add(0.5);
    // Old pine bark: long plates parted by dark cracks that run up the stem, finer and redder towards the crown.
    const round = positionWorld.mul(vec3(15, 3.4, 15)), rough = mx_noise_float(positionWorld.mul(vec3(70, 26, 70))), plate = smoothstep(-0.10, 0.42, mx_noise_float(round).mul(0.65).add(mx_noise_float(round.mul(vec3(2.7, 2.2, 2.7)).add(9)).mul(0.45)).add(rough.mul(0.16)).add(0.08)), high = smoothstep(1.6, 4.2, p.y.sub(footing));
    bark.colorNode = vec4(mix(vec3(0.044, 0.034, 0.028), mix(vec3(0.112, 0.090, 0.075), vec3(0.168, 0.100, 0.066), high), plate).mul(scales.mul(0.45).add(0.76)).mul(rough.mul(0.16).add(1)), 1); bark.name = 'campus/bark';
    // Lawn of the beds: grass that thins out to soil with fallen needles. x: share of soil.
    const bed = new MeshStandardNodeMaterial({ metalness: 0, roughness: 1 }), cover = attribute<'vec4'>('_window', 'vec4'), bare = cover.x;
    const coarse = mx_noise_float(p.mul(1.1)), fine = mx_noise_float(p.mul(9)), dust = mx_noise_float(p.mul(46)), straw = mx_noise_float(p.mul(vec3(75, 1, 21)));
    const lawn = mix(vec3(0.050, 0.074, 0.022), vec3(0.098, 0.112, 0.036), coarse.mul(0.5).add(fine.mul(0.35)).add(0.5).clamp(0, 1)).mul(dust.mul(0.55).add(straw.mul(0.45)).add(0.95).max(0.25));
    const earth = mix(vec3(0.052, 0.036, 0.024).mul(dust.mul(0.6).add(fine.mul(0.4)).add(1)), vec3(0.150, 0.086, 0.040), smoothstep(0.32, 0.45, straw).mul(0.75));
    const soiled = smoothstep(0.38, 0.62, bare.add(fine.mul(0.30)).add(dust.mul(0.16)));
    bed.colorNode = vec4(mix(lawn, earth, soiled).mul(cover.y.mul(-0.68).add(1)).mul(mix(float(1), float(0.6), env.wetness)), 1); bed.aoNode = cover.y.mul(-0.55).add(0.8); bed.name = 'campus/bed';
    const blade = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.9, side: DoubleSide });
    blade.colorNode = vec4(mix(vec3(0.030, 0.046, 0.013), mix(vec3(0.086, 0.122, 0.034), vec3(0.150, 0.150, 0.058), uv().x.pow(3)), uv().y).mul(mix(float(1), float(0.7), env.wetness)), 1);
    blade.normalNode = toView(normalWorldGeometry); blade.aoNode = float(0.75); blade.name = 'campus/blade';
    for (const m of [leaves, body, bark, bed, blade]) simple[m.name] = m;
    // The woods of the plaza have no lamps at their feet.
    const unlit = (from: MeshStandardNodeMaterial, name: string, glow: Node<'vec3'>): void => {
      const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 1, side: from.side, alphaTest: from.alphaTest });
      m.colorNode = from.colorNode; m.aoNode = from.aoNode; m.normalNode = from.normalNode; m.positionNode = from.positionNode; m.emissiveNode = glow; m.name = name; simple[name] = m;
    };
    unlit(leaves, 'plaza/leafage', leaf.mul(vec3(1.0, 0.95, 0.5)).mul(max(normalWorldGeometry.dot(env.sun).negate(), 0).mul(0.35)).mul(env.night.oneMinus()).add(leaf.mul(plazaPools(env))));
    unlit(body, 'plaza/leafbody', packed.mul(plazaPools(env)));
  }
  /**
   * Rooms. All their light is baked (r daylight, g lamps, stored as square roots), so sun and sky of the scene are left out.
   * Lamps burn after dark and on dull days.
   */
  const rooms3d = (light: Texture, inlay: Texture, terrazzo: Texture, prints: Texture | null, mirror: Mirror | null): Record<string, Material> => {
    for (const t of [terrazzo, inlay, ...(prints ? [prints] : [])]) { t.anisotropy = 8; t.needsUpdate = true; }
    terrazzo.wrapS = terrazzo.wrapT = RepeatWrapping;
    const baked = texture(light, uv(1)), day = baked.x.mul(baked.x).mul(1.6), lamps = baked.y.mul(baked.y).mul(1.6);
    // Some lamps stay on by day, because the stair halls get little daylight.
    const sky = env.night.oneMinus().mul(env.rain.mul(-0.55).add(1)), on = max(max(env.night, env.rain.mul(0.6)), 0.38);
    const light3 = vec3(0.92, 0.97, 1.0).mul(day.div(day.mul(0.95).add(1)).mul(1.42).pow(0.72)).mul(sky).mul(1.25).add(vec3(1.0, 0.80, 0.56).mul(lamps).mul(on).mul(0.85)).add(0.006);
    const made: Record<string, Material> = {}, n = normalWorldGeometry, eye = cameraPosition.sub(positionWorld).normalize();
    const add = (name: string, colour: Node<'vec3'>): void => { const m = new MeshBasicNodeMaterial(); m.colorNode = vec4(colour, 1); m.name = 'campus/in_' + name; if (name === 'pane') m.side = DoubleSide; made[m.name] = m; };
    const at = uv(), level = smoothstep(0.9, 0.99, n.y), polish = float(1).sub(n.dot(eye).clamp(0, 1)).pow(5).mul(0.30).add(0.045).mul(max(n.y, 0));
    // A waxed floor mirrors the walls, and far more clearly the bright windows, doors and lamps. Their pictures blur with the distance.
    const bright = Fn(() => {
      const sum = vec3(0, 0, 0).toVar();
      if (!mirror) return sum;
      const uneven = vec3(mx_noise_float(positionWorld.mul(vec3(5, 1, 5))), 0, mx_noise_float(positionWorld.mul(vec3(5, 1, 5)).add(17))).mul(0.0035);
      const back = vec3(eye.x.negate(), eye.y, eye.z.negate()).add(uneven).normalize(), o = positionLocal, r = modelWorldMatrixInverse.mul(vec4(back, 0)).xyz.normalize().toVar();
      for (const w of mirror.openings) {
        const t = float(w.z).sub(o.z).div(r.z.abs().max(0.001).mul(r.z.sign())).toVar(), hit = o.add(r.mul(t)), soft = t.mul(0.085).add(0.03), x = hit.x.abs();
        const inY = smoothstep(float(w.y[0]!).sub(soft), float(w.y[0]!).add(soft), hit.y).mul(smoothstep(float(w.y[1]!).add(soft), float(w.y[1]!).sub(soft), hit.y));
        let inX: Node<'float'> = float(0);
        for (const [a, b] of w.x as [number, number][]) inX = inX.add(smoothstep(float(a).sub(soft), float(a).add(soft), x).mul(smoothstep(float(b).add(soft), float(b).sub(soft), x)));
        sum.addAssign(vec3(0.80, 0.90, 1.0).mul(2.1).mul(sky).mul(inX.min(1)).mul(inY).mul(step(0.05, t)).mul(smoothstep(16, 7, t)));
      }
      for (const l of mirror.lamps) {
        const at3 = vec3(l[0]! === 0 ? float(0) : o.x.sign().mul(l[0]!), l[1]!, l[2]!), to = at3.sub(o), t = to.dot(r).max(0), miss = to.sub(r.mul(t)).length(), wide = t.mul(0.05).add(0.30);
        sum.addAssign(vec3(1.0, 0.80, 0.54).mul(1.7).mul(on).mul(miss.div(wide).pow(2).negate().exp()));
      }
      return sum;
    })();
    const sheen = light3.mul(vec3(0.50, 0.485, 0.45)).add(bright.mul(level)).mul(polish);
    const stone = texture(terrazzo, at.div(1.2)).xyz;
    // Old paint: broad clouds, trowel marks, and a grey band where shoes, bags and mops touch the wall.
    const p = positionWorld, upright = smoothstep(0.7, 0.3, n.y.abs()), reach = p.y.sub(footing).sub(1.88), rub = mx_noise_float(p.mul(vec3(2.1, 5, 2.1))).mul(0.5).add(0.5);
    const paint = mx_noise_float(p.mul(0.55)).mul(0.055).add(mx_noise_float(p.mul(vec3(3.2, 2.1, 3.2))).mul(0.022)).add(mx_noise_float(p.mul(34)).mul(0.012)).add(1);
    const worn = smoothstep(0.75, 0.0, reach).mul(step(0, reach)).mul(rub).mul(upright).mul(0.16);
    add('plaster', vec3(0.66, 0.645, 0.59).mul(paint).mul(mix(vec3(1, 1, 1), vec3(0.80, 0.76, 0.70), worn.mul(2))).mul(light3));
    // Mouldings are lit from below and from the side: their undersides lie in half shadow. Glazed pots are round and shiny.
    add('crown', vec3(0.68, 0.665, 0.61).mul(light3).mul(mix(float(1.04), float(0.60), smoothstep(-0.2, -0.9, n.y))));
    const facingUs = n.dot(eye).abs();
    add('glaze', vec3(0.30, 0.29, 0.26).mul(light3).mul(facingUs.mul(0.55).add(0.55)).add(light3.mul(facingUs.oneMinus().pow(4).mul(0.25).add(facingUs.pow(40).mul(0.10)))));
    add('stone', stone.mul(light3).add(sheen));
    add('inlay', texture(inlay, at).xyz.mul(light3).add(sheen));
    // One row of small floor tiles between cement joints.
    const grid = positionLocal.xz.div(0.048), one = floor(grid), edge = fract(grid).sub(0.5).abs(), pick = hash2(one), gap = max(edge.x, edge.y).smoothstep(0.42, 0.47);
    const tile = mix(mix(vec3(0.40, 0.37, 0.29), vec3(0.19, 0.18, 0.16), step(0.45, pick)), mix(vec3(0.05, 0.05, 0.048), vec3(0.17, 0.06, 0.04), step(0.92, pick)), step(0.80, pick)).mul(hash2(one.add(7)).mul(0.25).add(0.87));
    add('tile', mix(tile, vec3(0.045, 0.043, 0.04), gap).mul(light3).add(sheen));
    if (prints) {
      const shown = texture(prints, at).xyz;
      add('print', shown.mul(light3).mul(0.95).add(light3.mul(float(1).sub(n.dot(eye).abs()).pow(5).mul(0.20).add(0.012))));
      add('glow', shown.mul(light3.mul(0.35).add(1.35)));
    }
    // Leaves: deep green, paler along the rib, with light coming through.
    const rib = smoothstep(0.16, 0.0, at.y.sub(0.5).abs());
    add('leaf', mix(vec3(0.030, 0.072, 0.022), vec3(0.085, 0.125, 0.035), at.x).mul(rib.mul(0.6).add(0.85)).mul(light3).mul(n.y.abs().mul(0.7).add(0.75)).add(light3.mul(0.010)));
    // The light map is coarser than the mouldings of a door, so their slopes are shaded here.
    // The entrance doors carry the same near black paint inside and outside.
    add('painted', vec3(0.0115, 0.0130, 0.0140).mul(n.y.mul(0.9).add(1).clamp(0.3, 1.9)).mul(light3.mul(1.3)).add(light3.mul(float(1).sub(n.dot(eye).abs()).pow(4).mul(0.030).add(0.004))));
    add('brass', vec3(0.42, 0.27, 0.075).mul(light3.mul(0.75)).mul(n.y.mul(0.4).add(1)).add(light3.mul(vec3(0.60, 0.42, 0.16)).mul(n.dot(eye).abs().pow(24).mul(0.45))));
    add('dark', vec3(0.050, 0.031, 0.021).mul(n.y.mul(0.9).add(1).clamp(0.25, 1.9)).mul(mx_noise_float(positionWorld.mul(vec3(24, 2, 24))).mul(0.2).add(1)).mul(light3).add(light3.mul(float(1).sub(n.dot(eye).abs()).pow(4).mul(0.03).add(0.008))));
    // Fluted opal glass: brighter where one looks into its depth, darker towards the rim and in the furrows.
    const depthOf = n.dot(eye).abs(), flute = at.x.mul(210).sin().mul(0.5).add(0.5);
    add('lamp', vec3(0.62, 0.60, 0.55).mul(light3).mul(flute.mul(0.18).add(0.82)).add(vec3(1.0, 0.80, 0.52).mul(on).mul(depthOf.pow(1.4).mul(1.55).add(0.42)).mul(flute.mul(0.14).add(0.86))));
    // Seen from inside a pane is the bright sky above a line of trees; after dark it mirrors the room.
    const low = smoothstep(-0.05, 0.10, eye.y.negate().add(mx_noise_float(positionWorld.mul(1.7)).mul(0.05))), out = mix(vec3(0.16, 0.20, 0.10), vec3(0.80, 0.90, 1.0), low);
    add('pane', out.mul(sky).mul(1.1).add(mix(vec3(0.0035, 0.0045, 0.008), vec3(0.016, 0.012, 0.008), float(1).sub(n.dot(eye).abs()).pow(2)).mul(on)));
    // Real glass towards the real street: a faint veil that thickens at grazing views, and by night a picture of the room.
    const clear = new MeshBasicNodeMaterial({ transparent: true, side: DoubleSide, depthWrite: false }), slant = float(1).sub(n.dot(eye).abs()).pow(4);
    clear.colorNode = vec4(mix(vec3(0.030, 0.022, 0.015), vec3(0.62, 0.68, 0.74), sky), slant.mul(0.55).add(mix(float(0.22), float(0.10), sky))); clear.name = 'campus/in_clear'; made[clear.name] = clear;
    return made;
  };
  Object.assign(simple, createPlazaMaterials(env));
  const places = new Map<string, Record<string, Material>>(), /** models whose own maps are there */ ready = new Set<string>();
  return {
    /** Loads the weathering map of a model. Call it before resolve. */
    async prepare(model: string, mirror: Mirror | null = null): Promise<void> {
      if (ready.has(model)) return;
      if (model.endsWith('.interior')) {
        const place = model.slice(0, model.lastIndexOf('.')), get = (n: string): Promise<Texture> => assets.load<Texture>(place + '.' + n);
        if (!assets.has(place + '.terrazzo')) {
          const [light, prints] = await Promise.all([get('interior_light'), get('prints')]);
          if (!mirror) throw new Error(model + ' has nothing for its floor to mirror');
          if (!places.has(model)) places.set(model, createPlazaRooms(env, light!, prints!, mirror));
        } else {
          const [light, inlay, floor, prints] = await Promise.all([get('interior_light'), get('inlay'), get('terrazzo'), assets.has(place + '.prints') ? get('prints') : null]);
          if (!places.has(model)) places.set(model, rooms3d(light!, inlay!, floor!, prints, mirror));
        }
        ready.add(model); return;
      }
      // Tiger and mugunghwa are the same on every place that has no picture of its own.
      const own = model.slice(0, model.lastIndexOf('.')) + '.carved', figures = assets.has(own) ? own : 'campus.main_hall.carved';
      const weather = await assets.load<Texture>(model + '_weather'), carved = assets.has(figures) ? await assets.load<Texture>(figures) : null;
      if (!places.has(model)) places.set(model, stone(weather, carved, model.startsWith('campus.main_gate.'))); ready.add(model);
    },
    resolve(slot: string, model: string): Material {
      if (model.startsWith('campus.central_plaza.') && slot.startsWith('campus/leaf')) slot = slot.replace('campus/', 'plaza/');
      const m = slot === 'campus/glass' ? glass : slot === 'campus/sash' ? frames : simple[slot] ?? places.get(model)?.[slot];
      if (m) return m;
      if (slot === 'port/grass') return port.get('grass');
      throw new Error('campus model uses an unknown material slot: ' + slot);
    },
    /** Frees the own maps of one model. */
    drop(model: string): void {
      // The materials stay, and the pictures come back into the same objects: making them anew cost ten milliseconds each whenever a player came back.
      ready.delete(model);
      const place = model.slice(0, model.lastIndexOf('.'));
      const own = model.endsWith('.interior') ? ['.interior_light', '.inlay', '.terrazzo', '.prints'].map((n) => place + n) : [model + '_weather'];
      for (const id of own) if (assets.has(id)) { void assets.load<Texture>(id).then((t) => { if (!ready.has(model)) { t.dispose(); assets.release(id); } }, () => {}); }
    },
    dispose(): void { glass.dispose(); frames.dispose(); for (const m of Object.values(simple)) m.dispose(); for (const set of places.values()) for (const m of Object.values(set)) m.dispose(); },
  };
}
export type CampusMaterials = Awaited<ReturnType<typeof createCampusMaterials>>;

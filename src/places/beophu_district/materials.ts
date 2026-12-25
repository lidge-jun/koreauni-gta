/** The surfaces of the city itself, plus two of our own: panes with a room behind them and the glass of road mirrors. Rooms people can enter wear the city's surfaces with a baked map of their light. */
import { MeshStandardNodeMaterial, NoColorSpace, SRGBColorSpace, Texture } from 'three/webgpu';
import type { Material, MeshStandardMaterial, Node, Object3D } from 'three/webgpu';
import { attribute, cameraPosition, cross, dot, float, floor, fract, materialColor, materialRoughness, max, min, mix, normalWorld, normalWorldGeometry, positionWorld, smoothstep, step, texture, uniform, uniformArray, uv, vec2, vec3 } from 'three/tsl';
import { Vector4 } from 'three/webgpu';
import type { Services } from '../../contracts/loop.ts';
import { CityMaterials } from '../../city/materials.ts';
import { skyLight } from '../../render/ambient.ts';
import { StreetMaterial } from '../../render/materials/street.ts';
import { ROOM_ART } from './generated/art.ts';

/** three's node types reject most mixed operators, so node expressions in this file are untyped, as in places/medice. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const ID = 'beophu_district.';
/** Brightest lamp light a baked map can hold. The same number as in bake.ts. */
export const LAMP_RANGE = 3;
const blank = (): Texture => { const t = new Texture(); return t; };

export async function createMaterials(s: Services) {
  const city = new CityMaterials(s.materials), night = uniform(0), wet = uniform(0), cache = new Map<string, Material>(), maps = new Map<string, Texture>(), scans = new Set<MeshStandardNodeMaterial>();
  const sheet = async (n: string, colour: boolean): Promise<Texture> => { const t = await s.assets.load<Texture>(ID + n); t.flipY = false; t.colorSpace = colour ? SRGBColorSpace : NoColorSpace; t.anisotropy = 8; t.needsUpdate = true; return t; };
  const [signs, scenes] = await Promise.all([sheet('signs_c', true), sheet('scenes_c', true), city.load(s.assets)]);
  const kept = (k: string, make: () => Material): Material => { let m = cache.get(k); if (!m) { m = make(); cache.set(k, m); } return m; };

  /** Shop windows: the line of sight runs on into a box behind the glass. It meets a row of furniture first and then the back wall, a side, the floor or the ceiling. */
  const room = (): Material => {
    const m = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.05 }), wear = attribute('aWear', 'vec4') as N, which = (attribute('aTint', 'vec4') as N).w.mul(255).add(0.5).floor(), W = wear.x.mul(8), H = wear.y.mul(4), D = wear.w.mul(8);
    const table = uniformArray(ROOM_ART.flatMap((r) => [new Vector4(...r.back), new Vector4(...r.row)]), 'vec4') as unknown as { element(i: N): N }, back = table.element(which.mul(2).toInt()), row = table.element(which.mul(2).add(1).toInt());
    const out = normalWorldGeometry as N, right = (cross(vec3(0, 1, 0) as never, out) as N).normalize(), view = (positionWorld as N).sub(cameraPosition).normalize(), d = vec3(dot(view, right), view.y, max(dot(view, out).negate(), 0.02)) as N, p = vec2((uv() as N).x.mul(W), (uv() as N).y.mul(H)) as N;
    const reach = (q: N, dir: N, size: N): N => mix(q.negate(), size.sub(q), step(0, dir)).div(mix(float(1), dir, step(0.0005, dir.abs())).add(step(dir.abs(), 0.0005).mul(1e-4))) as N, tx = reach(p.x, d.x, W).abs(), ty = reach(p.y, d.y, H).abs(), tz = D.div(d.z), t = min(min(tx, ty), tz) as N, hit = p.add(d.xy.mul(t)) as N, deep = t.mul(d.z).div(D) as N;
    // Smaller versions of the picture for windows across the street, worked out from the distance because the coordinates jump at every edge.
    const far = (positionWorld as N).sub(cameraPosition).length(), blur = max(far.add(t).mul(0.13).log2(), 0) as N, read = (r: N, x: N, y: N): N => (texture(scenes, vec2(mix(r.x, r.z, x.clamp(0.004, 0.996)), mix(r.y, r.w, y.clamp(0.006, 0.994))) as never) as N).level(blur);
    const wall = read(back, hit.x.div(W), hit.y.div(H)).rgb, side = read(back, deep.mul(0.35).add(step(0, d.x).mul(0.6)), hit.y.div(H)).rgb.mul(0.8), boards = step(0.5, fract(hit.x.mul(1.7).add(floor(deep.mul(6)).mul(0.37)))).mul(0.12).add(0.88), ground = vec3(0.24, 0.17, 0.115).mul(boards), tubes = smoothstep(0.1, 0.06, fract(hit.x.div(1.2)).sub(0.5).abs()).mul(smoothstep(0.32, 0.26, fract(deep.mul(2.5)).sub(0.5).abs())), ceiling = vec3(0.5, 0.48, 0.44).add(vec3(1, 0.88, 0.66).mul(tubes).mul(3));
    const onZ = step(tz, t.add(1e-4)), onY = step(ty, t.add(1e-4)).mul(onZ.oneMinus()), box = mix(mix(side, mix(ground, ceiling, step(0, d.y)), onY), wall, onZ) as N;
    const tr = D.mul(0.42).div(d.z), at = p.add(d.xy.mul(tr)) as N, tall = min(H.mul(0.62), 1.5), k = read(row, at.x.div(W), at.y.div(tall)), stands = k.a.mul(step(tr, t)).mul(step(at.y, tall)).mul(step(0, at.y)) as N;
    const shade = mix(float(1), float(0.55), deep).mul(mix(float(0.75), float(1), smoothstep(0, 1.6, hit.y))), seen = mix(box.mul(shade), k.rgb.mul(0.85), smoothstep(0.35, 0.65, stands)) as N;
    m.colorNode = vec3(0.02, 0.022, 0.024); m.emissiveNode = seen.mul(vec3(1, 0.92, 0.8)).mul(mix(float(0.42), float(1.15), night)); m.name = 'beophu_district/room'; return m;
  };
  /** Polished steel: shows the sky and the light around it. */
  const mirror = (): Material => { const m = new MeshStandardNodeMaterial({ metalness: 1, roughness: 0.04 }); m.colorNode = vec3(0.82, 0.85, 0.87); m.name = 'beophu_district/mirror'; return m; };

  const lit: { value: Texture }[] = [];
  /** Surfaces of a room people can enter. Every mesh brings the map of its own room in userData.light: daylight and lamps apart. */
  const indoor = (slot: string): Material => {
    const from = slot === 'sign' ? city.sign(signs) : slot === 'prints' ? city.sign(scenes) : city.get(slot, false), m = from.clone() as MeshStandardNodeMaterial; m.name = from.name; if (slot === 'glassClear') return m;
    const map = texture(blank(), uv(1)) as N; map.onObjectUpdate(({ object }: { object: Object3D }) => object.userData.light as Texture | undefined); lit.push(map as { value: Texture }); const l = (map.rgb as N).mul(map.rgb), day = l.x, lamps = l.y.mul(LAMP_RANGE), warm = vec3(1, 0.86, 0.66);
    // The renderer takes stored light instead of the sky it would otherwise see through the walls.
    if (m instanceof StreetMaterial) m.baked = { key: 'beophu-room', read: () => ({ diffuse: (skyLight(vec3(0, 1, 0) as never, float(1) as never) as N).mul(day).add(warm.mul(lamps).mul(mix(float(0.62), float(0.34), night))).mul(Math.PI), occlusion: day.add(lamps.mul(0.4)).clamp(0.05, 0.5), rain: float(0) as never }) } as never;
    return m;
  };
  const scan = (from: MeshStandardMaterial): MeshStandardNodeMaterial => {
    const m = new MeshStandardNodeMaterial({ color: from.color, roughness: from.roughness, metalness: from.metalness });
    m.name = 'beophu_district/scan/' + from.name;
    m.map = from.map; m.normalMap = from.normalMap; m.normalScale.copy(from.normalScale); m.roughnessMap = from.roughnessMap; m.metalnessMap = from.metalnessMap; m.aoMap = from.aoMap;
    for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 8;
    const share = wet.mul(smoothstep(-0.2, 0.8, (normalWorldGeometry as N).y).mul(0.7).add(0.3)) as N, c = materialColor as N, peak = max(max(c.r, c.g), c.b) as N;
    m.colorNode = c.mul(mix(float(1), float(0.8), share)); m.roughnessNode = mix(materialRoughness as N, float(0.22), share.mul(0.75));
    m.emissiveNode = c.mul(smoothstep(0.55, 0.95, peak)).mul(night).mul(0.55);
    scans.add(m); return m;
  };
  const dropScan = (m: MeshStandardNodeMaterial): void => { scans.delete(m); m.dispose(); };
  return {
    signs, scenes, scan, dropScan,
    /** Things of the street and the outside of the two houses. */
    street: (slot: string): Material => kept('out ' + slot, () => (slot === 'sign' ? city.sign(signs) : slot === 'prints' ? city.sign(scenes) : slot === 'room' ? room() : slot === 'mirror' ? mirror() : city.get(slot, false))),
    room: (slot: string): Material => kept('in ' + slot, () => indoor(slot)),
    async light(name: string): Promise<Texture> { let t = maps.get(name); if (!t) { t = await sheet(name, false); t.generateMipmaps = false; maps.set(name, t); } return t; },
    dropLight(name: string): void { const t = maps.get(name); if (!t) return; maps.delete(name); t.dispose(); s.assets.release(ID + name); },
    update(): void { night.value = s.environment.night; wet.value = s.environment.wetness; city.night.value = s.environment.night; city.wetness.value = s.environment.wetness; },
    dispose(): void { for (const m of scans) m.dispose(); scans.clear(); for (const m of cache.values()) m.dispose(); cache.clear(); for (const n of [...maps.keys()]) this.dropLight(n); signs.dispose(); scenes.dispose(); s.assets.release(ID + 'signs_c'); s.assets.release(ID + 'scenes_c'); city.dispose(); },
  };
}
export type Materials = Awaited<ReturnType<typeof createMaterials>>;
void normalWorld;

import { Color, Node as NodeBase } from 'three/webgpu';
import type { Node, NodeBuilder } from 'three/webgpu';
import { cameraViewMatrix, float, hash, materialColor, mix, positionWorld, smoothstep, uv, vec2, vec3 } from 'three/tsl';
import type { MaterialName, MaterialPort } from '../../contracts/materials.ts';
import { U } from '../uniforms.ts';
import { facade, room } from './facade.ts';
import { noise, readSurface, StreetMaterial } from './street.ts';
import { FACADES, LOOK, SURFACES } from './surfaces.ts';

type F = Node<'float'>; type V2 = Node<'vec2'>; type V3 = Node<'vec3'>;
/** Colour of the scan the material ends up with. It is looked up while the shader is built because the city renames its copies. */
class SurfaceColour extends NodeBase {
  static get type(): string { return 'SurfaceColour'; }
  constructor() { super('vec3'); }
  override setup(builder: NodeBuilder): Node {
    const m = builder.material as unknown as StreetMaterial, b = m.parts(builder); if (!b) throw new Error(`${m.name} has no surface`);
    let c = vec3(materialColor).mul(b.look.colour) as unknown as V3; const key = m.surfaceKey;
    if (key === 'asphaltMarked') { const worn = smoothstep(0.42, 0.7, noise(uv().mul(0.9) as unknown as V2).b.mul(0.35).add(noise(uv().div(2.3) as unknown as V2).a.mul(0.4)).add(b.look.height.mul(0.3))); c = mix(c, vec3(0.07).mul(b.look.colour), worn.mul(0.75)) as unknown as V3; }
    if (b.surface.wear > 0) { const p = vec2(positionWorld.x.add(positionWorld.z), positionWorld.y), spots = smoothstep(0.7, 0.86, noise(p.mul(vec2(0.9, 0.4)) as unknown as V2).a.mul(0.6).add(noise(p.mul(3.1) as unknown as V2).b.mul(0.4))).mul(b.surface.wear); c = mix(c, vec3(0.17, 0.075, 0.035), spots) as unknown as V3; }
    // Leaves are drawn as thin blades that pass light on; half of it keeps their colour in full sun.
    if (key === 'leaf') c = c.mul(0.55) as unknown as V3;
    return c.min(0.92) as unknown as Node;
  }
}
const scratches = (p: V2): F => { const a = noise(vec2(p.x.mul(0.31).add(p.y.mul(0.05)), p.y.mul(6.3).sub(p.x)) as unknown as V2).b, b = noise(vec2(p.x.mul(5.1).add(p.y.mul(1.7)), p.y.mul(0.27)) as unknown as V2).b; return smoothstep(0.72, 0.95, a.max(b)) as unknown as F; };

type Options = Parameters<MaterialPort['variant']>[1];
function make(name: MaterialName, o: Options): StreetMaterial {
  const [colour, rough, metal = 0] = LOOK[name], m = new StreetMaterial({ color: new Color(o.colour ?? colour), roughness: o.roughness ?? rough, metalness: metal }); m.name = name;
  if (name in SURFACES) { m.surface = name; m.colorNode = new SurfaceColour() as unknown as V3; }
  else if (name in FACADES) {
    const k = facade(name, name !== 'facadeFar'), wall = readSurface(SURFACES[FACADES[name].surface], uv() as unknown as V2), base = vec3(materialColor).mul(wall.colour).mul(k.shade);
    m.colorNode = mix(mix(base, vec3(0.16, 0.165, 0.17), k.frame), vec3(0.012), k.glass) as unknown as V3; m.roughnessNode = mix(float(rough), float(0.05), k.glass) as unknown as F; m.metalnessNode = mix(float(metal), float(0), k.glass) as unknown as F; m.emissiveNode = k.glow.mul(k.glass) as unknown as V3;
  } else if (name === 'glass') {
    if (o.transparent) { m.asPane(); m.opacity = 0.16; m.roughness = 0.02; }
    else { const p = vec2(uv().x, uv().y) as unknown as V2, cell = vec2(3, 2.9) as unknown as V2, seed = hash(p.div(cell).floor().dot(vec2(7.13, 131.7)).add(positionWorld.x.div(9).floor().mul(3.7)).add(positionWorld.z.div(9).floor())) as unknown as F; m.colorNode = vec3(materialColor).mul(0.35) as unknown as V3; m.emissiveNode = room(p, cell, seed, hash(seed.mul(13.7)).greaterThan(0.55).select(float(1), float(0)).mul(U.night) as unknown as F).mul(0.8) as unknown as V3; }
  } else if (name === 'ice') { const s = scratches(uv() as unknown as V2), cloud = noise(uv().div(7) as unknown as V2).r; m.colorNode = vec3(materialColor).mul(mix(float(0.9), float(1.03), cloud)).add(s.mul(0.06)) as unknown as V3; m.roughnessNode = float(rough).add(s.mul(0.3)).add(cloud.mul(0.05)) as unknown as F; }
  else if (name === 'water') { const p = positionWorld.xz, t = U.time, a = noise(p.div(5.3).add(vec2(t.mul(0.012), t.mul(0.008))) as unknown as V2), b = noise(p.div(2.1).sub(vec2(t.mul(0.017), t.mul(-0.011))) as unknown as V2); m.normalNode = vec3(a.r.sub(0.5).add(b.g.sub(0.5)).mul(0.1), 1, a.g.sub(0.5).add(b.r.sub(0.5)).mul(0.1)).normalize().transformDirection(cameraViewMatrix) as unknown as V3; }
  if (o.emissive) { m.emissive = m.color.clone(); m.emissiveIntensity = o.emissive; }
  if (o.transparent && name !== 'glass') { m.transparent = true; m.opacity = 0.35; m.depthWrite = false; }
  return m;
}

/** Shared, cached materials for every lane. Scans arrive later through setScans(); until then surfaces are plain. */
export function createMaterials(): MaterialPort {
  const cache = new Map<string, StreetMaterial>();
  const variant = (name: MaterialName, o: Options): StreetMaterial => {
    const key = `${name}|${o.colour ?? ''}|${o.roughness ?? ''}|${o.emissive ?? ''}|${o.transparent ?? ''}`; let m = cache.get(key); if (!m) cache.set(key, m = make(name, o)); return m;
  };
  return { get: (n) => variant(n, {}), variant };
}

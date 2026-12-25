import { BufferAttribute, BufferGeometry, Group, Mesh } from 'three/webgpu';
import type { EnvironmentPort } from '../../contracts/environment.ts';
import type { Services } from '../../contracts/loop.ts';
import { CityMaterials } from '../../city/materials.ts';
import type { Level } from './site.ts';

type Slice = readonly [number, number];
interface PartHead { material: string; position: Slice; normal: Slice; uv: Slice; tint: Slice; wear: Slice; index: Slice }
type Range = 'near' | 'mid' | 'far';

/**
 * Road and sidewalk that close the opened terrain cells around the entrances of the station. ground/paving.mts takes them from the city's own
 * ground, and they are drawn with the city's own materials, so the street runs on without a seam.
 */
export async function createPavement(s: Services) {
  const raw = await s.assets.load<ArrayBuffer>('anam_interiors.anam_station.pavement'), length = new Uint32Array(raw, 0, 1)[0]!, base = 4 + length;
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, length))) as { origin: [number, number, number]; groups: Record<Range, PartHead[]> };
  const materials = new CityMaterials(s.materials); await materials.load(s.assets);
  const group = (n: Range): Group => {
    const g = new Group(); g.name = 'anam_interiors pavement ' + n; g.position.set(...head.origin);
    for (const p of head.groups[n]) {
      const b = new BufferGeometry(), bytes = ([at, size]: Slice): [ArrayBuffer, number, number] => [raw, base + at, size];
      const floats = (q: Slice): Float32Array => { const [a, at, size] = bytes(q); return new Float32Array(a, at, size / 4); };
      b.setAttribute('position', new BufferAttribute(floats(p.position), 3)); b.setAttribute('uv', new BufferAttribute(floats(p.uv), 2));
      b.setAttribute('normal', new BufferAttribute(new Int8Array(...bytes(p.normal)), 4, true)); b.setAttribute('aTint', new BufferAttribute(new Uint8Array(...bytes(p.tint)), 4, true)); b.setAttribute('aWear', new BufferAttribute(new Uint8Array(...bytes(p.wear)), 4, true));
      b.setIndex(new BufferAttribute(new Uint16Array(raw, base + p.index[0], p.index[1] / 2), 1)); b.computeBoundingSphere(); b.computeBoundingBox();
      const m = new Mesh(b, materials.get(p.material, false)); m.name = p.material; m.receiveShadow = true; m.matrixAutoUpdate = false; g.add(m);
    }
    g.visible = false; g.updateMatrixWorld(true); g.matrixAutoUpdate = false; s.scene.add(g); return g;
  };
  const near = group('near'), mid = group('mid'), far = group('far');
  return {
    /** The finest ground belongs to the finest model. The far one fills the 8 m blocks that only the simplified city leaves out. */
    show(level: Level): void { near.visible = level === 0; mid.visible = level > 0; far.visible = level === 2; },
    update(e: EnvironmentPort): void { materials.night.value = e.night; materials.wetness.value = e.wetness; },
    dispose(): void { for (const g of [near, mid, far]) { s.scene.remove(g); for (const m of g.children) if (m instanceof Mesh) m.geometry.dispose(); } materials.dispose(); s.assets.release('anam_interiors.anam_station.pavement'); },
  };
}
export type Pavement = Awaited<ReturnType<typeof createPavement>>;

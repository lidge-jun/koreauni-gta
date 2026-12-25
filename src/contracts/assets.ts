export type Licence = 'CC0-1.0' | 'CC-BY-4.0' | 'MIT' | 'Apache-2.0' | 'OFL-1.1' | 'ODbL-1.0' | 'CDLA-Permissive-2.0' | 'project-original'
  /** Made from photos or drawings whose reuse is not cleared. Allowed in local builds only; the public build rejects it. */
  | 'private-reference';
export interface AssetEntry {
  id: string; lane: string; /** relative to the site root */ url: string;
  type: 'glb' | 'ktx2' | 'texture' | 'hdr' | 'audio' | 'font' | 'json' | 'bin';
  bytes: number; sha256: string;
  licence: Licence; author: string;
  /** null only for project-original */ sourceUrl: string | null;
  attribution: string | null; modified: boolean;
  lods?: readonly { url: string; triangles: number; /** metres */ maxDistance: number }[];
}
export interface AssetPort {
  entry(id: string): AssetEntry;
  has(id: string): boolean;
  all(): readonly AssetEntry[];
  /** glb -> three GLTF, texture and ktx2 -> three Texture, audio and bin -> ArrayBuffer, json -> parsed value. */
  load<T>(id: string, lod?: number): Promise<T>;
  release(id: string): void;
}

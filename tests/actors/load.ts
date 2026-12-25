import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { SOURCE, buildMoves } from '../../src/actors/moves.ts';
import type { MoveSet, SourceClips } from '../../src/actors/moves.ts';
import { readClip, readRig } from '../../src/actors/rig.ts';

/** Loads a model without its pictures, which Node cannot decode. */
export async function loadGlb(path: string): Promise<GLTF> {
  const file = readFileSync(new URL('../../public/assets/' + path, import.meta.url)), length = file.readUInt32LE(12), json = JSON.parse(file.subarray(20, 20 + length).toString()) as Record<string, unknown>, bin = file.subarray(20 + length + 8);
  delete json.images; delete json.textures; delete json.samplers; for (const m of (json.materials ?? []) as Record<string, unknown>[]) { delete m.normalTexture; delete m.occlusionTexture; delete m.emissiveTexture; const p = m.pbrMetallicRoughness as Record<string, unknown> | undefined; if (p) { delete p.baseColorTexture; delete p.metallicRoughnessTexture; } delete m.extensions; } json.extensionsUsed = ((json.extensionsUsed ?? []) as string[]).filter((e) => !/texture|material/i.test(e)); json.extensionsRequired = ((json.extensionsRequired ?? []) as string[]).filter((e) => !/texture|material/i.test(e));
  let text = JSON.stringify(json); while (Buffer.byteLength(text) % 4) text += ' '; const head = Buffer.from(text), out = Buffer.alloc(20 + head.length + 8 + bin.length); out.write('glTF', 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8); out.writeUInt32LE(head.length, 12); out.write('JSON', 16); head.copy(out, 20); out.writeUInt32LE(bin.length, 20 + head.length); out.writeUInt32LE(0x004e4942, 24 + head.length); bin.copy(out, 28 + head.length);
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(out.buffer.slice(out.byteOffset, out.byteOffset + out.length) as ArrayBuffer, '');
}
export async function movesOf(path: string): Promise<{ moves: MoveSet; file: GLTF }> {
  const [file, player, anim] = await Promise.all([loadGlb(path), loadGlb('core/player.glb'), loadGlb('core/people_animations.glb')]), rig = readRig(file.scene), source = readRig(player.scene);
  const clips = Object.fromEntries(Object.entries(SOURCE).map(([k, n]) => [k, readClip(anim.animations.find((a) => a.name === n)!, rig, source, n.endsWith('_Loop'))])) as unknown as SourceClips; return { moves: buildMoves(rig, clips), file };
}

import { Color, DoubleSide, Matrix4, SkinnedMesh } from 'three/webgpu';
import type { Mesh, MeshStandardMaterial } from 'three/webgpu';
import { float, materialColor, materialRoughness, mix, positionGeometry, smoothstep, uniform, vec3, vec4 } from 'three/tsl';
import type { Pictures } from './crowd_material.ts';
import { fabricOf } from './fabrics.ts';
import { layoutScale } from './person_model.ts';
import { BodyMaterial, Kind, bodyWet, dressMaterial } from './surface.ts';

/** First and second colour of what the player wears. */
const WORN: Readonly<Record<string, readonly [number, number]>> = { 'top.varsity': [0x7d1128, 0xe6dfce], 'bottom.jeans': [0x2f425e, 0xffffff], 'shoes.sneaker': [0xe9e8e3, 0xffffff], watch: [0x17181b, 0xffffff] }, HAIR = 0x2a211d;
const KINDS: Readonly<Record<string, number>> = { hair: Kind.Hair, lash: Kind.Lash, head: Kind.Skin, hands: Kind.Skin, eyes: Kind.Eye };
const linear = (hex: number): never => { const c = new Color(hex); return vec3(c.r, c.g, c.b) as never; };

/** From stored vertices to metres: packed files hide their scale in the inverse bind matrices. */
const rest = (o: Mesh): Matrix4 => (o instanceof SkinnedMesh ? new Matrix4().multiplyMatrices(o.skeleton.bones[0]!.matrixWorld, o.skeleton.boneInverses[0]!).multiply(o.bindMatrix) : o.matrixWorld);

/** The same surface as the crowd, with fixed colours, for a mesh that three.js skins itself. */
export function heroMaterial(o: Mesh, name: string, p: Pictures): BodyMaterial {
  const kind = KINDS[name.split('.')[0]!] ?? Kind.Cloth, worn = WORN[name], m = new BodyMaterial(); if (kind === Kind.Cloth && !worn) throw new Error('the player wears something without a colour: ' + name);
  const dark = kind === Kind.Hair || kind === Kind.Lash, { alpha, cut } = dressMaterial(m, { ...p, tint: dark ? linear(HAIR) : worn ? linear(worn[0]) : (vec3(1) as never), trim: kind === Kind.Skin ? linear(HAIR) : linear(worn?.[1] ?? 0xffffff), kind: float(kind) as never, scale: float(layoutScale(o.geometry, rest(o))) as never, fabric: float(fabricOf(name)) as never, fine: true });
  if (dark) { const solid = (cut as unknown as { select(a: unknown, b: unknown): never }).select(alpha.greaterThan(0.36), true); m.maskNode = solid; m.maskShadowNode = solid; } m.name = 'player ' + name; return m;
}

/** Middle of an eye of the student in his rest pose: x of the right and the left one, height; and half the opening. Metres. */
const EYES = { x: [-0.031, 0.0297], y: 1.6503, wide: 0.0168, up: 0.0068, down: 0.0064 } as const;
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any -- the node types of three.js reject most mixed operators
/** The surface of the player's own model, whose pictures come with the file. His eyes are part of the picture, so the lids are painted over them. */
export function studentMaterial(o: Mesh, from: MeshStandardMaterial): { material: BodyMaterial; lids: (shut: number) => void } {
  const m = new BodyMaterial(), shut = uniform(0) as N, p = (uniform(rest(o).clone()) as N).mul(vec4(positionGeometry as N, 1)).xyz.toVar(); m.name = 'player ' + from.name; m.map = from.map; m.normalMap = from.normalMap; m.normalScale.copy(from.normalScale); m.roughnessMap = from.roughnessMap; m.aoMap = from.aoMap; m.roughness = from.roughness;
  // Nothing he wears is bare metal. Where the legs part, some faces turn over; without their other side the street would show through.
  m.metalness = 0; m.side = DoubleSide; for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 8;
  let lid: N = float(0), lash: N = float(0);
  for (const x of EYES.x) { const across = p.x.sub(x).div(EYES.wide), arch = float(1).sub(across.mul(across)).max(0), above = arch.mul(EYES.up).add(EYES.y), edge = mix(above, float(EYES.y).sub(arch.mul(EYES.down)), shut), open = arch.greaterThan(0.02).and(p.z.greaterThan(0.03)).and(p.y.lessThan(above)).and(shut.greaterThan(0.01)), d = p.y.sub(edge); lid = lid.add(open.select(smoothstep(-0.0005, 0.0005, d), 0)); lash = lash.add(open.select(smoothstep(0.001, 0.0002, d.abs()), 0)); }
  const base = mix(materialColor as N, vec3(0.45, 0.25, 0.185), lid.clamp(0, 1)); m.colorNode = mix(base, vec3(0.03, 0.02, 0.016), lash.clamp(0, 1).mul(0.6)).mul(float(1).sub(bodyWet.mul(0.28)));
  m.roughnessNode = (materialRoughness as N).max(0.42).mul(float(1).sub(bodyWet.mul(0.3))); m.gloss = float(0.5) as never;
  return { material: m, lids: (v) => { shut.value = v; } };
}

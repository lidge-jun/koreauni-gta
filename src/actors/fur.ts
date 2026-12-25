import type { MeshStandardMaterial, Node } from 'three/webgpu';
import { float, modelViewMatrix, normalViewGeometry, positionGeometry, texture, uv, vec4 } from 'three/tsl';
import { BodyMaterial, bodyWet, rim } from './surface.ts';

type F = Node<'float'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
/**
 * A coat of hair over the picture that the file brings. Light runs along the hair in a soft band and glows in the tips where the body
 * turns away; the smooth reflection of plastic is almost gone. Rain mats the coat: darker, and with a wet shine.
 */
export function furMaterial(from: MeshStandardMaterial): BodyMaterial {
  const m = new BodyMaterial(), t = (from.map ? texture(from.map, uv()) : vec4(1)) as unknown as V4, light = t.g, wet = bodyWet;
  m.name = from.name; m.side = from.side; m.alphaTest = from.alphaTest; m.transparent = from.transparent; m.vertexColors = from.vertexColors; m.color.copy(from.color); m.map = from.map;
  // Tufts: the picture alone looks painted on, because all of it is equally bright.
  const tuft = positionGeometry.mul(37).sin().mul(positionGeometry.zxy.mul(23).sin()).dot(positionGeometry.yzx.mul(61).cos()).mul(0.045).add(1);
  m.colorNode = vec4(t.rgb.mul(tuft).mul(light.smoothstep(0.02, 0.5).mul(0.22).add(0.80)).mul(float(1).sub(wet.mul(0.42))) as never, t.a) as never;
  m.roughnessNode = float(0.86).sub(wet.mul(0.38)) as never; m.metalnessNode = float(0) as never;
  m.gloss = float(0.32).add(wet.mul(0.4)) as unknown as F; m.skin = float(0) as unknown as F; m.hair = float(0.30).add(wet.mul(0.5)) as unknown as F; m.fuzz = rim.mul(0.62).mul(float(1).sub(wet.mul(0.7))) as unknown as F;
  // Hair lies from the head to the tail and hangs a little; light and dark hair part the band.
  const n = normalViewGeometry.normalize(), along = modelViewMatrix.mul(vec4(0, -0.35, 1, 0)).xyz; m.strand = along.sub(n.mul(n.dot(along))).add(n.mul(light.sub(0.4).mul(0.5))).normalize() as unknown as V3; return m;
}

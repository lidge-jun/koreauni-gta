/** One painted sheet of 1 m by 1 m in the frame of a mural: x to the right, y up from the lower edge, looking along z. The instance gives it its size. */
import { PlaneGeometry } from 'three/webgpu';
import type { BufferGeometry, Matrix4 } from 'three/webgpu';
import { MODULE_NAME, pointOf, WALL_OFFSET_M } from './sites.ts';
import type { MuralSite } from './sites.ts';

export function sheetGeometry(): BufferGeometry {
  const g = new PlaneGeometry(1, 1);
  g.translate(0, 0.5, 0);
  g.name = MODULE_NAME + '.sheet';
  return g;
}

/** Puts the sheet in front of its wall. base: height of the lower edge. */
export function placeSheet(s: MuralSite, base: number, to: Matrix4): Matrix4 {
  const [x, z] = pointOf(s, 0, WALL_OFFSET_M);
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return to.set(
    cos * s.width, 0, sin, x,
    0, s.height, 0, base,
    -sin * s.width, 0, cos, z,
    0, 0, 0, 1,
  );
}

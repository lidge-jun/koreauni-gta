/**
 * One bracket and one cloth, both in the frame of a banner: x along the arm, y up from the lower arm, z along the street.
 *
 * Posts get thinner towards the top, so the clamps are modelled round a post without thickness. aPush holds the direction in which a corner
 * moves out by the radius of the post, and which clamp it belongs to (0 lower, 1 upper). See materials.ts.
 */
import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Matrix4, PlaneGeometry, RingGeometry, SphereGeometry, Vector3 } from 'three/webgpu';
import { ARM_REACH_M, CLOTH, MODULE_NAME } from './sites.ts';

/** Ring round the post, metres. slack: air between post and ring, wall: thickness. */
export const CLAMP = { half: 0.022, slack: 0.001, wall: 0.013 } as const;
export const ROD_RADIUS_M = 0.011;
export const SLEEVE_RADIUS_M = 0.016;
const KNOB_RADIUS_M = 0.017;

type Push = 'none' | 'ring' | 'arm' | 'back';
interface Part { readonly geometry: BufferGeometry; readonly push: Push; readonly upper: 0 | 1 }

const at = (g: BufferGeometry, x: number, y: number, z: number): BufferGeometry => g.applyMatrix4(new Matrix4().makeTranslation(x, y, z));
/** A cylinder between two points of the x axis. */
const alongX = (r: number, x0: number, x1: number, sides: number, open = false): BufferGeometry =>
  at(new CylinderGeometry(r, r, x1 - x0, sides, 1, open).applyMatrix4(new Matrix4().makeRotationZ(-Math.PI / 2)), (x0 + x1) / 2, 0, 0);

function armParts(upper: 0 | 1): Part[] {
  const y = upper * CLOTH.height;
  const outer = CLAMP.slack + CLAMP.wall;
  const cap = (up: 1 | -1): BufferGeometry => at(new RingGeometry(CLAMP.slack, outer, 16, 1).applyMatrix4(new Matrix4().makeRotationX(-up * Math.PI / 2)), 0, up * CLAMP.half, 0);
  const parts: [BufferGeometry, Push][] = [
    [new CylinderGeometry(outer, outer, CLAMP.half * 2, 16, 1, true), 'ring'],
    [cap(1), 'ring'],
    [cap(-1), 'ring'],
    // The two halves of the clamp are screwed together behind the post, and the arm sits in a socket before it.
    [at(new BoxGeometry(0.03, CLAMP.half * 1.7, 0.02), -(outer + 0.012), 0, 0), 'back'],
    [at(new CylinderGeometry(0.006, 0.006, 0.044, 6).applyMatrix4(new Matrix4().makeRotationX(Math.PI / 2)), -(outer + 0.016), 0, 0), 'back'],
    [alongX(0.018, outer - 0.006, outer + 0.034, 10), 'arm'],
    [alongX(ROD_RADIUS_M, 0.02, ARM_REACH_M - KNOB_RADIUS_M, 8, true), 'none'],
    [at(new SphereGeometry(KNOB_RADIUS_M, 8, 5), ARM_REACH_M - KNOB_RADIUS_M, 0, 0), 'none'],
  ];
  return parts.map(([geometry, push]) => ({ geometry: at(geometry, 0, y, 0), push, upper }));
}

/** Puts parts into one geometry with position, normal and one more attribute that write() fills. */
function join(name: string, parts: readonly BufferGeometry[], extra: string, size: number, write: (to: Float32Array, vertex: number, part: number, corner: number) => void): BufferGeometry {
  const vertices = parts.reduce((n, g) => n + g.getAttribute('position').count, 0);
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const more = new Float32Array(vertices * size);
  const index: number[] = [];
  let from = 0;
  parts.forEach((g, part) => {
    const n = g.getAttribute('position').count;
    position.set(g.getAttribute('position').array, from * 3);
    normal.set(g.getAttribute('normal').array, from * 3);
    for (let i = 0; i < n; i++) write(more, from + i, part, i);
    for (let i = 0; i < g.index!.count; i++) index.push(from + g.index!.getX(i));
    from += n;
  });
  const out = new BufferGeometry();
  out.name = MODULE_NAME + '.' + name;
  out.setAttribute('position', new BufferAttribute(position, 3));
  out.setAttribute('normal', new BufferAttribute(normal, 3));
  out.setAttribute(extra, new BufferAttribute(more, size));
  out.setIndex(index);
  for (const g of parts) g.dispose();
  return out;
}

export function bracketGeometry(): BufferGeometry {
  const parts = [...armParts(0), ...armParts(1)];
  const p = new Vector3();
  return join('brackets', parts.map((q) => q.geometry), 'aPush', 3, (to, vertex, part, corner) => {
    const { geometry, push, upper } = parts[part]!;
    p.fromBufferAttribute(geometry.getAttribute('position') as BufferAttribute, corner);
    const l = Math.hypot(p.x, p.z);
    const x = push === 'ring' ? p.x / l : push === 'arm' ? 1 : push === 'back' ? -1 : 0;
    to.set([x, push === 'ring' ? p.z / l : 0, upper], vertex * 3);
  });
}

/** The cloth hangs between two sleeves that hide the arms. uv: across from the post, and up. */
export function clothGeometry(): BufferGeometry {
  const { width, height, gap } = CLOTH;
  const parts = [
    at(new PlaneGeometry(width, height, 6, 14), gap + width / 2, height / 2, 0),
    alongX(SLEEVE_RADIUS_M, gap, gap + width, 8, true),
    at(alongX(SLEEVE_RADIUS_M, gap, gap + width, 8, true), 0, height, 0),
  ];
  return join('cloths', parts, 'uv', 2, (to, vertex, part, corner) => {
    const from = parts[part]!.getAttribute('position');
    to.set([(from.getX(corner) - gap) / width, part === 0 ? from.getY(corner) / height : part - 1], vertex * 2);
  });
}

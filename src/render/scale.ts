import { Vector2 } from 'three/webgpu';
import type { Node, WebGPURenderer } from 'three/webgpu';
import { array, uniform, vec2, vec4, vertexIndex } from 'three/tsl';

type Asked = (to: Vector2) => Vector2;
/** For the answers made here: the one of the renderer behind them. */
const behind = new WeakMap<Asked, () => Asked>();
interface Sized { updateBefore(frame: { renderer: WebGPURenderer }): unknown }
/**
 * Some effects of three.js always work at the size of the canvas, also when the picture they serve is smaller. This makes one work at a
 * share of it, and at least at one pixel. The effect asks for the size once at the start of its turn, and only that answer changes: effects it calls
 * get the real size.
 */
export function sized<N extends object>(node: N, share: () => number): N {
  const n = node as unknown as Sized, own = n.updateBefore.bind(n); let r: { getDrawingBufferSize: Asked }, real: Asked;
  // Made once: this runs for a dozen effects in every frame.
  const once: Asked = (to) => { r.getDrawingBufferSize = real; const size = real.call(r, to).multiplyScalar(share()).floor(); return size.set(Math.max(1, size.x), Math.max(1, size.y)); };
  behind.set(once, () => real);
  n.updateBefore = (frame) => {
    r = frame.renderer; /* the answer for an effect that has called this one and has not asked yet */ const was = r.getDrawingBufferSize; real = behind.get(was)?.() ?? was; r.getDrawingBufferSize = once;
    try { return own(frame); } finally { r.getDrawingBufferSize = was; }
  };
  return node;
}

/** Where in a block of two by two pixels a pass at half size looks, in pixels of the full picture. All four are visited in turn. */
export const VISITS = [[-0.5, -0.5], [0.5, 0.5], [0.5, -0.5], [-0.5, 0.5]] as const;
/**
 * Lets a pass at half size look at another pixel of each block of four in every frame. The temporal pass behind it then gathers the detail
 * of the full picture. The triangle that covers the screen moves by half a pixel and takes its coordinates along, so the effect itself stays as it is.
 * Returns where on the screen the result at a place was looked up.
 */
export function visiting<N extends object>(node: N, material: object): (at: Node<'vec2'>) => Node<'vec2'> {
  const n = node as unknown as Sized & { setSize(w: number, h: number): void; _resolution: { value: Vector2 } }, move = uniform(new Vector2()), own = n.updateBefore.bind(n), resize = n.setSize.bind(n); let turn = 0;
  const x = array([-1, -1, 3] as never).element(vertexIndex) as unknown as Node<'float'>, y = array([3, -1, -1] as never).element(vertexIndex) as unknown as Node<'float'>, at = vec4(x.add(move.x), y.add(move.y), 0, 1);
  // three.js puts its own triangle in place for each draw.
  Object.defineProperty(material, 'vertexNode', { get: () => at, set: () => {}, configurable: true, enumerable: true });
  // The pass has half the pixels of the picture each way, so half a pixel of the picture is a quarter of one here.
  n.setSize = (w, h) => { resize(w, h); const v = VISITS[turn % VISITS.length]!, size = n._resolution.value; move.value.set(v[0] / size.x, v[1] / size.y); };
  n.updateBefore = (frame) => { turn++; return own(frame); };
  return (at) => at.add(vec2(move.x.mul(-0.5), move.y.mul(0.5))) as unknown as Node<'vec2'>;
}

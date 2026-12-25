import { MeshStandardNodeMaterial } from 'three/webgpu';
import type { NodeBuilder } from 'three/webgpu';
import { Fn, positionLocal } from 'three/tsl';

/** Returns the position and assigns normalLocal and, when the pass wants motion vectors, positionPrevious. */
export type VertexProgram = (builder: { needsPreviousData(): boolean }) => unknown;
let count = 0;
/**
 * Runs a vertex program at the place where three.js itself applies skinning and instancing. A positionNode would be built apart from
 * the rest, and normals assigned there never reach the lighting. Shadow maps use the same program through castShadowPositionNode.
 */
export function setVertex(m: MeshStandardNodeMaterial, program: VertexProgram): void {
  const node = (): unknown => (Fn as unknown as (g: (args: unknown, builder: { needsPreviousData(): boolean }) => unknown) => () => unknown)((_a, b) => program(b))(), key = 'actors' + count++;
  (m as unknown as { setupPosition(b: NodeBuilder): unknown }).setupPosition = () => { (positionLocal as unknown as { assign(n: unknown): void }).assign(node()); return positionLocal; };
  m.castShadowPositionNode = node() as never; m.customProgramCacheKey = () => key;
}

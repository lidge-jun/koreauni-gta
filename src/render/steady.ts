import type { Material, Node } from 'three/webgpu';

interface Effect { setup(b: unknown): unknown; _quadMesh?: { material: Material & { fragmentNode?: Node | null; contextNode?: Node | null; version: number } } | null }
/**
 * Keeps an effect from being compiled again and again. The light of the picture reads the results of these effects, so three.js calls their
 * setup for every new material that comes into view, and each call marks the shaders of the effect as changed. The result is always the same
 * texture, so the first one is kept.
 */
export function steady<N extends object>(node: N): N {
  const n = node as unknown as Effect, setup = n.setup.bind(n); let first: { out: unknown } | null = null;
  n.setup = (b) => {
    if (!first) { first = { out: setup(b) }; return first.out; }
    const m = n._quadMesh?.material; if (!m) return first.out;
    // A texture made from an expression has work to do for each material, but its own shader stays.
    const { fragmentNode, contextNode, version } = m, out = setup(b); m.fragmentNode = fragmentNode; m.contextNode = contextNode; m.version = version; return out;
  };
  return node;
}

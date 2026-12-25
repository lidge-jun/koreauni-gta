declare module 'three/addons/libs/meshopt_simplifier.module.js' {
  export const MeshoptSimplifier: { readonly ready: Promise<void>; simplify(indices: Uint32Array, positions: Float32Array, stride: number, target: number, error: number, flags?: readonly string[]): [Uint32Array, number] };
}

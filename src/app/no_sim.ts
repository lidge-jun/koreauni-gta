import type { SimPort } from '../contracts/sim.ts';

/** An empty simulation: no traffic, crowd or pursuers. src/sim replaces it. */
export function createEmptySim(): SimPort {
  const f = new Float32Array(0), u = new Uint32Array(0);
  return {
    capacity: 0, prevF32: f, currF32: f, currU32: u, pursuit: { state: 'none', pursuers: 0, escape: 0 },
    setDensity() {}, setWarning() {}, startle() {}, takeover() {}, release() {}, disguise() {}, stateHash: () => 0,
  };
}

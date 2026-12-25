import {
  NAV_EDGE_WORDS, NAV_HEADER_WORDS, NAV_MAGIC, NAV_NODE_WORDS, NAV_SIGNAL_WORDS, NAV_VERSION, NAV_WALL_WORDS,
} from '../contracts/nav.ts';
import type { TerrainGrid } from '../contracts/world.ts';

/** Typed views over nav.bin. The f32 and u32 arrays of a section share the same bytes. */
export interface Nav {
  readonly nodeCount: number; readonly edgeCount: number; readonly wallCount: number; readonly signalCount: number;
  readonly cellsX: number; readonly cellsZ: number; /** metres */ readonly cellSize: number;
  readonly nodesF: Float32Array; readonly nodesU: Uint32Array;
  readonly edgesF: Float32Array; readonly edgesU: Uint32Array;
  readonly walls: Float32Array;
  readonly cellStart: Uint32Array; readonly cellWalls: Uint32Array;
  readonly terrain: TerrainGrid;
  readonly signalsF: Float32Array; readonly signalsU: Uint32Array;
}

export function readNav(buffer: ArrayBuffer): Nav {
  if (buffer.byteLength % 4 !== 0 || buffer.byteLength < NAV_HEADER_WORDS * 4) throw new Error(`nav.bin: bad size ${buffer.byteLength}`);
  const u = new Uint32Array(buffer), f = new Float32Array(buffer);
  if (u[0] !== NAV_MAGIC) throw new Error(`nav.bin: bad magic 0x${u[0].toString(16)}`);
  if (u[1] !== NAV_VERSION) throw new Error(`nav.bin: version ${u[1]}, expected ${NAV_VERSION}`);
  const [, , nodeCount, edgeCount, wallCount, cellIndexCount, nx, nz, cellsX, cellsZ, signalCount] = u;
  let at = NAV_HEADER_WORDS;
  const take = (words: number): [Float32Array, Uint32Array] => {
    const from = at; at += words;
    if (at > u.length) throw new Error('nav.bin: truncated');
    return [f.subarray(from, at), u.subarray(from, at)];
  };
  const [nodesF, nodesU] = take(nodeCount * NAV_NODE_WORDS);
  const [edgesF, edgesU] = take(edgeCount * NAV_EDGE_WORDS);
  const [walls] = take(wallCount * NAV_WALL_WORDS);
  const cellStart = take(cellsX * cellsZ + 1)[1];
  const cellWalls = take(cellIndexCount)[1];
  const [h] = take(nx * nz);
  const [signalsF, signalsU] = take(signalCount * NAV_SIGNAL_WORDS);
  if (at !== u.length) throw new Error(`nav.bin: ${u.length - at} words left over`);
  return {
    nodeCount, edgeCount, wallCount, signalCount, cellsX, cellsZ, cellSize: f[15],
    nodesF, nodesU, edgesF, edgesU, walls, cellStart, cellWalls,
    terrain: { x0: f[12], z0: f[13], step: f[14], nx, nz, h }, signalsF, signalsU,
  };
}

/** Inverse of readNav. Byte-for-byte equal for a file from build_world.py; also used to write small fixtures. */
export function writeNav(n: Nav): ArrayBuffer {
  const t = n.terrain, head = new Uint32Array(NAV_HEADER_WORDS), headF = new Float32Array(head.buffer);
  head.set([NAV_MAGIC, NAV_VERSION, n.nodeCount, n.edgeCount, n.wallCount, n.cellWalls.length, t.nx, t.nz, n.cellsX, n.cellsZ, n.signalCount, 0]);
  headF.set([t.x0, t.z0, t.step, n.cellSize], 12);
  const parts = [head, n.nodesU, n.edgesU, n.walls, n.cellStart, n.cellWalls, t.h, n.signalsU];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.byteLength, 0));
  let at = 0;
  for (const p of parts) { out.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), at); at += p.byteLength; }
  return out.buffer;
}

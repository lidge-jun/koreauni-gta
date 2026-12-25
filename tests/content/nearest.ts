/** For every place in the missions that is inside a building or cannot be reached: the nearest open place on foot. Prints file, old and new place. */
import { world } from '../world/load.ts';
import { files } from './load.ts';

const gate = { x: 0, y: 0, z: 0 };
const fine = (x: number, z: number): boolean => {
  for (const [a, b] of [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) if (world.buildingAt(x + a, z + b)) return false;
  const g = world.ground(x, z); return g !== null && g.surface !== 'water' && g.normal.y > 0.86 && world.route(gate, { x, y: 0, z }, 'walk') !== null;
};
for (const { file, data } of files) for (const m of new Set([...JSON.stringify(data).matchAll(/\[(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)\]/g)].map((q) => q[1] + ',' + q[2]))) {
  const [x, z] = m.split(',').map(Number); if (Math.abs(x) < 26 && Math.abs(z) < 26 && x > 0 && z > 0 && x < z) continue;
  if (!world.buildingAt(x, z) && world.route(gate, { x, y: 0, z }, 'walk')) continue;
  let found = ''; for (let r = 1; r < 40 && !found; r++) for (let k = 0; k < 24 && !found; k++) { const a = (k / 24) * Math.PI * 2, nx = Math.round(x + Math.cos(a) * r), nz = Math.round(z + Math.sin(a) * r); if (fine(nx, nz)) found = nx + ',' + nz; }
  console.log(file, m, found || 'NONE');
}

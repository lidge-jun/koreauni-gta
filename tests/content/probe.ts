/** Prints what the map knows about points: node tests/content/probe.ts name:x,z ... Used while writing content, not by the game. */
import { world } from '../world/load.ts';

const gate = { x: 0, y: 0, z: 0 };
const length = (p: readonly { x: number; z: number }[] | null): number => (p ? p.slice(1).reduce((n, q, i) => n + Math.hypot(q.x - p[i].x, q.z - p[i].z), 0) : -1);
for (const a of process.argv.slice(2)) {
  const [name, at] = a.split(':'), [x, z] = at.split(',').map(Number), g = world.ground(x, z), b = world.buildingAt(x, z), w = world.route(gate, { x, y: 0, z }, 'walk'), d = world.route(gate, { x, y: 0, z }, 'drive');
  const near = world.nearestRoad(x, z, { maxDistance: 60 }), car = world.nearestRoad(x, z, { drivable: true, mainComponentOnly: true, maxDistance: 60 });
  console.log([name.padEnd(10), x + ',' + z, b ? 'INSIDE ' + (b.name ?? b.id) : 'open', 'y ' + g?.y.toFixed(1), g?.surface, 'slope ' + (g ? Math.round((Math.acos(g.normal.y) * 180) / Math.PI) : '?'), 'walk ' + Math.round(length(w)), 'drive ' + Math.round(length(d)),
    near ? 'path ' + near.kind + ' ' + (near.name ?? '') + ' ' + near.distance.toFixed(1) + 'm @' + near.point.x.toFixed(0) + ',' + near.point.z.toFixed(0) : 'no path', car ? 'car ' + (car.name ?? car.kind) + ' ' + car.distance.toFixed(0) + 'm @' + car.point.x.toFixed(0) + ',' + car.point.z.toFixed(0) : 'no car'].join(' | '));
}

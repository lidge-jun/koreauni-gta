/** Where a car set down for a mission stands on the road, and which way it looks: node tests/content/lane.ts fromX,fromZ,toX,toZ ... */
import { world } from '../world/load.ts';

for (const a of process.argv.slice(2)) {
  const [x, z, tx, tz] = a.split(',').map(Number), car = world.nearestRoad(x, z, { drivable: true, mainComponentOnly: true, maxDistance: 80 });
  if (!car) { console.log(a, 'no road'); continue; }
  const way = world.route({ x: car.point.x, y: 0, z: car.point.z }, { x: tx, y: 0, z: tz }, 'drive'), on = way?.find((q) => Math.hypot(q.x - car.point.x, q.z - car.point.z) > 8);
  console.log(a, 'road', car.name ?? car.kind, car.point.x.toFixed(1) + ',' + car.point.z.toFixed(1), 'yaw', on ? Math.atan2(-(on.x - car.point.x), -(on.z - car.point.z)).toFixed(2) : '?', 'metres', way ? Math.round(way.slice(1).reduce((n, q, i) => n + Math.hypot(q.x - way[i].x, q.z - way[i].z), 0)) : -1);
}

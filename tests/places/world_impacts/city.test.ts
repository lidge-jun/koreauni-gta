import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadIndex } from '../../city/helpers.ts';
import { cityWorld, straights } from '../../physics/city.ts';
import { POOL } from '../../../src/places/world_impacts/breakables.ts';
import { planLayout } from '../../../src/places/world_impacts/layout.ts';
import { ride, street } from './support.ts';

test('on the real map a car that drives along the kerb meets trees, lamps and signs, and nothing falls out of the world', async () => {
  const world = cityWorld(), { bounds: b } = world, layout = planLayout(loadIndex(world)), g = await street({ world, trees: layout.trees, props: layout.props }), roads = straights(world, 60).filter((r) => [r.a, r.b].every((p) => p.x > b.minX + 40 && p.x < b.maxX - 40 && p.z > b.minZ + 40 && p.z < b.maxZ - 40)).slice(0, 30), broken = new Set<string>(); let most = 0, hits = 0;
  for (const r of roads) {
    const off = r.width / 2 + 0.6, x = r.a.x + Math.cos(r.yaw) * off, z = r.a.z - Math.sin(r.yaw) * off, id = g.car('sedan', x, z, 17, r.yaw), v = g.s.physics.vehicle(id)!; v.teleport({ x, y: world.terrainHeight(x, z) + 0.3, z }, r.yaw); v.setInput({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    g.run(6, () => { ride(g, id)(); const p = g.s.entities.get(id)!.position; g.s.camera.position.set(p.x + 6, p.y + 3, p.z + 3); most = Math.max(most, g.parts.broken.active); }); for (const t of g.parts.broken.away) broken.add(t.kind); hits += g.hits().length; g.log.length = 0; g.s.physics.remove(id); g.s.entities.despawn(id); g.s.entities.mutate(g.me(), 'physics', (e) => { e.vehicle = null; });
  }
  assert.ok(hits > 15, hits + ' crashes'); assert.ok(broken.size >= 3, [...broken].join()); assert.ok(most <= POOL); assert.equal(g.physics.stats.rescued, 0); assert.ok(g.parts.fx.sounds.asked.leaves > 0, 'trees were hit as well'); g.dispose();
});

/** Lets the player walk up to the door of campus buildings and back down with the real physics and lists where it stops: node tests/city/entrances.mjs [part/parts] */
import { planPorch } from '../../src/city/buildings/porch.ts';
import { planBuilding } from '../../src/city/buildings/plan.ts';
import { buildChunk } from '../../src/city/chunk.ts';
import { at } from '../../src/city/core/geo.ts';
import { loadFonts, loadIndex, loadWorld } from './helpers.ts';
import { rig, STILL } from '../physics/fixture.ts';
const [part, parts] = (process.argv[2] ?? '1/1').split('/').map(Number), world = loadWorld(), ix = loadIndex(world), fonts = loadFonts(), porches = new Map(), bad = []; let walks = 0;
for (const f of ix.byId.values()) { if (f.info.owner !== 'city') continue; const p = planBuilding(ix, f), c = p.campus, e = c && !c.annex && planPorch(ix, p, c, c.front); if (e) porches.set(f.info.chunk, [...(porches.get(f.info.chunk) ?? []), { p, e, f: c.front.f }]); }
for (const [key, list] of [...porches].filter((_, k) => k % parts === part - 1)) {
  const [cx, cz] = key.split('_').map(Number), chunk = buildChunk(ix, cx, cz, 0, fonts), w = await rig(world), me = w.entities.playerId, c = w.physics.createCharacter(me, { x: cx * 128, y: 50, z: cz * 128 }, 0), body = w.entities.get(me);
  for (const m of [chunk.walkway, ...chunk.extra]) if (m) w.physics.addStatic(`city ${key}`, { shape: 'trimesh', ...m }, { x: 0, y: 0, z: 0 }, 0, 'stone');
  for (const { p, e, f } of list) {
    const far = e.depth + e.steps.length * e.tread + 0.9, spot = (d) => { const [x, , z] = at(f, e.u, 0, d); return { x, z }; }, foot = spot(far), door = spot(0.45), g = world.terrainHeight(foot.x, foot.z);
    const go = (to) => { let best = Infinity, still = 0; for (let t = 0; t < 1200; t++) { const dx = to.x - body.position.x, dz = to.z - body.position.z, d = Math.hypot(dx, dz); if (d < 0.35) return true; if (d < best - 0.04) { best = d; still = 0; } else if (++still > 90) return false; c.setInput({ ...STILL, moveX: dx / d, moveZ: dz / d }); w.step(1); } return false; };
    c.teleport({ x: foot.x, y: g + 0.25, z: foot.z }, 0); w.step(20); walks++; const up = go(door), y = body.position.y, down = up && go(foot); c.setInput(STILL);
    if (!up || !down || Math.abs(y - e.floor) > 0.25) bad.push({ id: p.fp.info.id, name: p.fp.info.name, up, down, steps: e.steps.length, floor: +e.floor.toFixed(2), feet: +y.toFixed(2), ground: +g.toFixed(2) });
  }
}
console.log(JSON.stringify({ walks, stopped: bad.length })); for (const b of bad) console.log(JSON.stringify(b));

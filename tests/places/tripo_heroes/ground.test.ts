import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { segDist } from '../../../src/city/core/data.ts';
import type { CityIndex } from '../../../src/city/core/data.ts';
import { campusLamps } from '../../../src/city/props/lanterns.ts';
import { furnitureOf } from '../../../src/city/props/furniture.ts';
import { onSteps } from '../../../src/city/ground/markings.ts';
import { treesAround } from '../../../src/city/props/plants.ts';
import { NavEdgeFlag } from '../../../src/contracts/nav.ts';
import type { Services } from '../../../src/contracts/loop.ts';
import type { WorldQuery } from '../../../src/contracts/world.ts';
import { MODELS } from '../../../src/places/tripo_heroes/generated/models.ts';
import { createMaterials } from '../../../src/places/tripo_heroes/materials.ts';
import { BENCH, SQUIRREL, STANDS as ALL, toGame } from '../../../src/places/tripo_heroes/sites.ts';
import type { Stand } from '../../../src/places/tripo_heroes/sites.ts';
import { createShelf, createStand, tiers } from '../../../src/places/tripo_heroes/stand.ts';
import { readNav } from '../../../src/world/nav.ts';
import { loadIndex, loadWorld } from '../../city/helpers.ts';
import { rig, STILL } from '../../physics/fixture.ts';
import type { Rig } from '../../physics/fixture.ts';

/** What stands in rooms has the floor and the walls of its building. */
const STANDS = ALL.filter((q) => q.fixedY === null);
/** The stands on the real map, with the game's own Rapier world and character. */
const root = new URL('../../../public/', import.meta.url), read = (p: string): ArrayBuffer => { const b = readFileSync(new URL(p, root)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
let world: WorldQuery, ix: CityIndex, r: Rig, me: ReturnType<Rig['physics']['createCharacter']>;
const heights = new Map<string, number>();
/** Half sizes on the ground. */
const foot = (q: Stand): { x0: number; x1: number; z0: number; z1: number } => q.base === 'bench' ? { x0: BENCH.off - BENCH.half, x1: BENCH.off + BENCH.half, z0: -BENCH.deep, z1: BENCH.deep } : q.base === 'plinth' ? { x0: -tiers(q.model)[1]![0], x1: tiers(q.model)[1]![0], z0: -tiers(q.model)[1]![1], z1: tiers(q.model)[1]![1] } : { x0: MODELS[q.model].min[0], x1: MODELS[q.model].max[0], z0: MODELS[q.model].min[2], z1: MODELS[q.model].max[2] };
const outline = (q: Stand): [number, number][] => { const f = foot(q), out: [number, number][] = []; for (let i = 0; i <= 8; i++) for (let k = 0; k <= 4; k++) out.push(toGame(q, f.x0 + (f.x1 - f.x0) * i / 8, f.z0 + (f.z1 - f.z0) * k / 4)); return out; };
before(async () => {
  world = loadWorld(); ix = loadIndex(world); r = await rig(world);
  const s = { ...r.services, world, physics: r.physics, assets: { load: async (id: string) => read('assets/landmarks/tripo_heroes/' + id.split('.')[1] + '.collision.bin') } } as unknown as Services, m = createMaterials(), shelf = createShelf(s, m);
  for (const q of STANDS) { const l = createStand(s, m, shelf, q); await l.addCollision(); heights.set(q.id, l.y); }
  me = r.physics.createCharacter(r.entities.playerId, { x: 0, y: 60, z: 0 }, 0);
});
after(() => { r.dispose(); });
/** Walks straight towards a point for some seconds and returns where that ends. */
function push(from: readonly [number, number], to: readonly [number, number], seconds: number): { x: number; y: number; z: number } {
  me.teleport({ x: from[0], y: world.terrainHeight(...from) + 0.05, z: from[1] }, 0); me.setInput(STILL); r.step(20);
  for (let i = 0; i < seconds * 60; i++) { const p = r.entities.get(r.entities.playerId)!.position, dx = to[0] - p.x, dz = to[1] - p.z, l = Math.hypot(dx, dz); if (l < 0.1) break; me.setInput({ ...STILL, moveX: dx / l, moveZ: dz / l }); r.step(); }
  me.setInput(STILL); r.step(10); return { ...r.entities.get(r.entities.playerId)!.position };
}

test('nothing stands in a house, on a roadway, on stairs or in a tree', () => {
  for (const q of STANDS) {
    const k = [Math.floor(q.x / 128), Math.floor(q.z / 128)] as const, posts = [...treesAround(ix, ...k), ...campusLamps(ix), ...[-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => [...furnitureOf(ix, (k[0] + i) + '_' + (k[1] + j))]))];
    for (const [x, z] of outline(q)) { assert.equal(ix.buildingAt(x, z), null, q.id + ' reaches into a house'); assert.ok(ix.roadEdge(x, z) > 0.5, q.id + ' reaches to the kerb'); assert.ok(!onSteps(ix, x, z, 0.4) && !ix.open(x, z), q.id + ' stands on stairs or over an opening'); for (const p of posts) assert.ok(Math.hypot(p.x - x, p.z - z) > 0.6, q.id + ' touches something at ' + p.x.toFixed(1) + ', ' + p.z.toFixed(1)); }
  }
});
test('people on their ways keep room to pass', () => {
  const nav = readNav(read('data/nav.bin'));
  for (const q of STANDS) { const pts = outline(q); let least = 99; for (let i = 0; i < nav.edgeCount; i++) { if (!(nav.edgesU[i * 8 + 5]! & NavEdgeFlag.Walk)) continue; const a = nav.edgesU[i * 8]! * 8, b = nav.edgesU[i * 8 + 1]! * 8, ax = nav.nodesF[a]!, az = nav.nodesF[a + 2]!, bx = nav.nodesF[b]!, bz = nav.nodesF[b + 2]!; if (segDist(q.x, q.z, ax, az, bx, bz) > 9) continue; for (const [x, z] of pts) least = Math.min(least, segDist(x, z, ax, az, bx, bz)); } assert.ok(least > 0.95, q.id + ' leaves ' + least.toFixed(2) + ' m to the middle of a way'); }
});
test('no point of a mission lies inside anything but the squirrel, which is one itself', () => {
  const walk = (o: unknown, f: (x: number, z: number) => void): void => { if (Array.isArray(o)) { if (o.length === 2 && o.every((v) => typeof v === 'number')) f(o[0] as number, o[1] as number); else for (const v of o) walk(v, f); } else if (o && typeof o === 'object') for (const v of Object.values(o)) walk(v, f); };
  for (const dir of ['', 'side/', 'story/']) for (const n of readdirSync(new URL('content/' + dir, root))) if (n.endsWith('.json')) walk(JSON.parse(readFileSync(new URL('content/' + dir + n, root), 'utf8')), (x, z) => {
    for (const q of STANDS) { if (x === SQUIRREL.x && z === SQUIRREL.z) continue; const s = Math.sin(q.turn), c = Math.cos(q.turn), dx = x - q.x, dz = z - q.z, u = dx * c - dz * s, w = dx * s + dz * c, f = foot(q), gap = Math.hypot(Math.max(f.x0 - u, 0, u - f.x1), Math.max(f.z0 - w, 0, w - f.z1)); assert.ok(gap > 0.9, n + ' has a point ' + gap.toFixed(2) + ' m from ' + q.id); }
  });
});
test('statues and carts stop a runner from every side', () => {
  for (const q of STANDS) for (let i = 0; i < 8; i++) {
    if (q.base === 'plinth') continue; const a = i / 8 * Math.PI * 2 + 0.2, from = [q.x + Math.cos(a) * 3.2, q.z + Math.sin(a) * 3.2] as const, to = [q.x - Math.cos(a) * 3.2, q.z - Math.sin(a) * 3.2] as const; if (ix.buildingAt(...from) || ix.buildingAt(...to)) continue;
    const p = push(from, [q.x, q.z], 4), s = Math.sin(q.turn), c = Math.cos(q.turn), dx = p.x - q.x, dz = p.z - q.z, u = dx * c - dz * s, w = dx * s + dz * c, b = q.solids![0]!; assert.ok(Math.abs(u - b.at[0]) > b.half[0] || Math.abs(w - b.at[2]) > b.half[2], q.id + ' was walked into from ' + a.toFixed(1));
  }
});
test('the steps of 호상 can be climbed from its front and the globe is solid', () => {
  const q = STANDS[0]!, f = MODELS.ku_tiger_statue, y = heights.get(q.id)!, p = push(toGame(q, 0.9, f.max[2] + 3), toGame(q, 0.9, 0), 8), high = p.y - y; assert.ok(high > 0.2, 'ended ' + high.toFixed(2) + ' m above its foot'); assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 0.5, 'stands inside the globe');
});
test('the squirrel is within reach of its missions from the path', () => {
  const q = STANDS[1]!; assert.ok(Math.hypot(q.x - SQUIRREL.x, q.z - SQUIRREL.z) < 0.35); const p = push([-213.4, -121.6], [SQUIRREL.x, SQUIRREL.z], 5); assert.ok(Math.hypot(p.x - SQUIRREL.x, p.z - SQUIRREL.z) < 1.2, 'stops ' + Math.hypot(p.x - SQUIRREL.x, p.z - SQUIRREL.z).toFixed(2) + ' m away');
});

/**
 * Ground that belongs to a place and must keep its height: node tools/terrain/pins.mjs [--lane CHECKOUT ...]
 * Writes pins.json. Read from the finished site descriptions, the openings of the map and the ground patches, so run it again when a place is added.
 * --lane names another checkout whose landmarks are not merged yet: the ground their patches write and their own outlines are held as well.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url)), lanes = process.argv.flatMap((a, i) => (process.argv[i - 1] === '--lane' ? [resolve(a)] : []));
const world = JSON.parse(readFileSync(join(root, 'public/data/world.json'), 'utf8')), t = world.terrain;
const { PLACE_BUILDING_IDS } = await import(pathToFileURL(join(root, 'src/contracts/place.ts')).href);
const areas = [], samples = new Map();
const cm = (v) => Math.round(v * 100) / 100;
const area = (id, why, ring, margin) => areas.push({ id, why, margin, ring: ring.map(([x, z]) => [cm(x), cm(z)]) });
const keep = (id, list) => { const s = samples.get(id) ?? new Set(); for (const k of list) s.add(k); samples.set(id, s); };
/** Cells that an opening touches are closed by paving with stored heights, in the distance in blocks of 8 m. */ const OPENING = 9;
/** Every sample of a cell that an outline crosses: the ground under a model and along its edge stays exactly as it is. */ const CELL = 5.7;

/** Level ground before a door. */ const DOOR = 7;
/** Halls across a bank that take the level of their entrance from the ground all around them and only just find one: tests/city/campus.test.ts names them when it fails. */ const KEEP = new Set(['vw18070-14180', '1511652898']);

function site(id, s) {
  const [ox, , oz] = s.origin.length === 3 ? s.origin : [s.origin[0], 0, s.origin[1]], c = Math.cos(s.yaw), n = Math.sin(s.yaw), at = (x, z) => [ox + x * c + z * n, oz - x * n + z * c];
  const f = s.footprint; if (f) area(id, 'model', Array.isArray(f[0]) ? f.map(([x, z]) => at(x, z)) : [[f[0], f[2]], [f[1], f[2]], [f[1], f[3]], [f[0], f[3]]].map(([x, z]) => at(x, z)), CELL);
  for (const q of s.floors ?? []) if (q.ceilingY > 900) area(id + '.' + q.id, 'outdoor floor', q.ring.map(([x, z]) => at(x, z)), CELL);
  for (const a of s.anchors ?? []) if (['door', 'respawn', 'ambulanceBay'].includes(a.kind)) { const [x, z] = at(a.position[0], a.position[2]); area(a.id, a.kind, [[x - 0.5, z - 0.5], [x + 0.5, z - 0.5], [x + 0.5, z + 0.5], [x - 0.5, z + 0.5]], DOOR); }
  // The hospital and the rink stand on the highest ground inside this outline, see src/places/medice/ground.ts.
  if (s.aprons) area(id + '.zero', 'height of the building', (s.zeroRing ?? s.footprint).map(([x, z]) => at(x, z)), CELL);
  for (const [i, a] of (s.aprons ?? []).entries()) { const dx = a.b[0] - a.a[0], dz = a.b[1] - a.a[1]; area(id + '.apron' + i, 'ramp', [at(...a.a), at(a.a[0] + dx, a.a[1] + dz)].flatMap(([x, z]) => [[x - 0.1, z - 0.1], [x + 0.1, z + 0.1]]), a.max + CELL); }
}
async function landmarks(dir, only) {
  const places = join(dir, 'src/places');
  for (const p of readdirSync(places).sort()) {
    if (only && !only(p)) continue; const g = join(places, p, 'generated'); if (!existsSync(g)) continue;
    for (const f of readdirSync(g).filter((n) => n.endsWith('.ts')).sort()) for (const v of Object.values(await import(pathToFileURL(join(g, f)).href))) { const s = v?.site ?? v; if (s && Array.isArray(s.origin) && typeof s.yaw === 'number') site(p + '.' + s.id, s); }
  }
}
/** Samples that the ground patches of the landmarks set: by index, or by place. */
function patches(dir, only) {
  const base = join(dir, 'assets-src/landmarks');
  for (const p of readdirSync(base).sort()) for (const f of ['ground_pads.json', 'ground/ground.json', 'ground/grade.json']) {
    const file = join(base, p, f); if (!existsSync(file) || (only && !only(p))) continue; const d = JSON.parse(readFileSync(file, 'utf8')), list = d.samples ?? d.pads?.flatMap((q) => q.samples) ?? [];
    keep(p + '/' + f, list.map((q) => (Number.isInteger(q[0]) ? q[0] : Math.round((q[1] - t.z0) / t.step) * t.nx + Math.round((q[0] - t.x0) / t.step))));
  }
}
for (const h of world.holes) area(h.id, 'opening', h.ring, OPENING);
for (const b of world.buildings) if (PLACE_BUILDING_IDS.includes(b.id)) area(b.id, 'building of a place', b.ring, CELL);
for (const f of ['hospital', 'rink']) site('medice.' + f, JSON.parse(readFileSync(join(root, 'public/assets/medice', f + '.site.json'), 'utf8')));
await landmarks(root); patches(root);
// The city builds steps before every hall for the ground that is there. They need room to come down, so that ground hardly changes either.
const { loadIndex } = await import('../../tests/city/helpers.ts'), { planBuilding } = await import('../../src/city/buildings/plan.ts'), { planPorch } = await import('../../src/city/buildings/porch.ts'), ix = loadIndex();
for (const f of ix.byId.values()) {
  if (f.info.owner !== 'city') continue; const p = planBuilding(ix, f), c = p.campus, e = c && !c.annex ? planPorch(ix, p, c, c.front) : null; if (!e) continue;
  if (KEEP.has(f.info.id)) area(f.info.id, 'house across a bank', f.ring, CELL);
  const w = c.front.f, at = (u, d) => [w.x + w.rx * u + w.nx * d, w.z + w.rz * u + w.nz * d], out = e.depth + e.steps.length * e.tread + 0.8; area(f.info.id + '.porch', 'porch', [at(e.u - e.width / 2, 0), at(e.u + e.width / 2, 0), at(e.u + e.width / 2, out), at(e.u - e.width / 2, out)], CELL);
}
const have = new Set(readdirSync(join(root, 'src/places'))), done = new Set(readdirSync(join(root, 'assets-src/landmarks')).filter((p) => ['ground_pads.json', 'ground/ground.json', 'ground/grade.json'].some((f) => existsSync(join(root, 'assets-src/landmarks', p, f)))));
for (const l of lanes) { await landmarks(l, (p) => !have.has(p)); patches(l, (p) => !done.has(p)); }
const file = fileURLToPath(new URL('pins.json', import.meta.url)), out = { about: 'Written by pins.mjs. areas: outlines in game metres, held up to margin metres outside. samples: indices into terrain.h that a ground patch sets.', nx: t.nx, nz: t.nz, areas, samples: Object.fromEntries([...samples].map(([k, s]) => [k, [...s].sort((a, b) => a - b)])) };
writeFileSync(file, JSON.stringify(out) + '\n'); console.log(areas.length, 'areas,', [...samples].map(([k, s]) => k + ' ' + s.size).join(', '));

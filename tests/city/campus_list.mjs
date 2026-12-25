/** Every university building the city draws, with what the generator makes of it: node tests/city/campus_list.mjs [--json] */
import { loadIndex } from './helpers.ts';
import { planBuilding } from '../../src/city/buildings/plan.ts';
const ix = loadIndex(), rows = [];
for (const f of ix.byId.values()) {
  const i = f.info; if (i.owner !== 'city') continue; const p = planBuilding(ix, f); if (p.style !== 'campus' && !p.campus) continue; const c = p.campus, x = (f.minX + f.maxX) / 2, z = (f.minZ + f.maxZ) / 2;
  rows.push({ id: i.id, name: i.name ?? '', kind: i.kind, chunk: i.chunk, x: Math.round(x), z: Math.round(z), area: Math.round(i.area), levels: i.levels, source: i.heightSource, base: i.baseY, top: i.topGroundY, roof: i.roofY, entrance: +p.streetY.toFixed(2), door: c ? [c.front.f.x + c.front.f.rx * c.door + c.front.f.nx * 0.6, c.front.f.z + c.front.f.rz * c.door + c.front.f.nz * 0.6].map((v) => +v.toFixed(2)) : null, faces: c ? Math.round((Math.atan2(c.front.f.nx, -c.front.f.nz) * 180 / Math.PI + 360) % 360) : null, drawn: p.levels, first: +(p.firstY - p.streetY).toFixed(2), floor: +p.floorH.toFixed(2), idiom: c ? c.idiom : '-', roofKind: c?.roof ?? '-', twin: c?.annex ? 'annex' : '', corners: f.ring.length });
}
rows.sort((a, b) => a.x - b.x);
if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 1)); else for (const r of rows) console.log(Object.values(r).join('\t'));
if (!process.argv.includes('--json')) console.log(rows.length, 'buildings,', rows.filter((r) => r.idiom !== '-').length, 'with an architecture of their own');

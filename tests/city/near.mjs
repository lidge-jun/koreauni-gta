/** Plans of the buildings around a point: node tests/city/near.mjs x z [radius] */
import { loadIndex } from './helpers.ts';
import { planBuilding } from '../../src/city/buildings/plan.ts';
const [x, z, r = 15] = process.argv.slice(2).map(Number), ix = loadIndex();
for (const f of ix.byId.values()) { if (f.maxX < x - r || f.minX > x + r || f.maxZ < z - r || f.minZ > z + r) continue; const p = planBuilding(ix, f), i = f.info; console.log(i.id, i.name ?? '', i.kind, i.source, i.owner, 'area', Math.round(i.area), 'lv', i.levels, 'h', (i.roofY - i.baseY).toFixed(1), 'box', [f.minX, f.minZ, f.maxX, f.maxZ].map((v) => v.toFixed(1)).join(' '), p.style, p.material, p.walls.map((w) => w.f.length.toFixed(1) + '/s' + w.street.toFixed(1) + '/c' + w.clear.toFixed(1) + (w.shops.length ? '#' + w.shops.map((s) => s.name || '-').join('|') : '')).join(' ')); }

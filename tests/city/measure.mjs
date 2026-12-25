// Build cost of the chunks around a point: node tests/city/measure.mjs [x] [z] [radius]
import { buildChunk, buildFar } from '../../src/city/chunk.ts';
import { loadFonts, loadIndex } from './helpers.ts';
const [x, z, r] = [process.argv[2] ?? 120, process.argv[3] ?? 130, process.argv[4] ?? 250].map(Number);
const t0 = performance.now(), ix = loadIndex(), fonts = loadFonts(); console.log('index', Math.round(performance.now() - t0), 'ms');
const sum = { chunks: 0, triangles: 0, meshes: 0, bytes: 0, ms: 0, worst: 0 };
for (let cz = Math.floor((z - r) / 128); cz <= Math.floor((z + r) / 128); cz++) for (let cx = Math.floor((x - r) / 128); cx <= Math.floor((x + r) / 128); cx++) {
  const dx = Math.max(cx * 128 - x, 0, x - (cx + 1) * 128), dz = Math.max(cz * 128 - z, 0, z - (cz + 1) * 128), d = Math.hypot(dx, dz); if (d > r) continue;
  for (const layer of d < 40 ? ['base', 'detail'] : ['base']) {
  const c = buildChunk(ix, cx, cz, d < 80 ? 0 : 1, fonts, layer), bytes = c.geo.parts.reduce((n, p) => n + p.position.byteLength * 1 + p.normal.byteLength + p.uv.byteLength + (p.uv1?.byteLength ?? 0) + p.tint.byteLength + p.wear.byteLength + (p.light?.byteLength ?? 0) + p.index.byteLength, 0) + c.cover.reduce((n, k) => n + k.places.byteLength, 0);
  for (const p of c.geo.parts) for (let i = 0; i < p.position.length; i++) if (!Number.isFinite(p.position[i])) throw new Error(`${c.key} ${p.material} has a broken vertex`);
  sum.chunks += layer === 'base' ? 1 : 0; sum[layer] = (sum[layer] ?? 0) + c.geo.triangles; sum.triangles += c.geo.triangles; sum.meshes += c.geo.parts.length; sum.bytes += bytes; sum.ms += c.buildMs; sum.worst = Math.max(sum.worst, c.buildMs);
  console.log(c.key, 'lod', c.lod, layer, (bytes / 1e6).toFixed(1) + ' MB', 'cover', c.cover.map((k) => k.kind + ':' + k.places.length / 4).join(' '), 'tris', c.geo.triangles, 'parts', [...c.geo.parts.reduce((m, p) => { for (const b of p.blocks) m.set(p.material + b.tier, (m.get(p.material + b.tier) ?? 0) + b.count / 3); return m; }, new Map())].map(([k, v]) => k + ':' + v).join(' '), 'meshes', c.geo.parts.length, 'shadow', (c.geo.shadow?.index.length ?? 0) / 3, 'ms', Math.round(c.buildMs), 'sheet', c.sheet.size, Math.round(c.sheet.density), c.sheet.items.length, 'lightmap', c.geo.lightmap && `${c.geo.lightmap.width}x${c.geo.lightmap.height}`, 'lamps', c.geo.lamps.length);
  }
}
console.log(JSON.stringify({ ...sum, bytes: `${(sum.bytes / 1e6).toFixed(1)} MB`, ms: Math.round(sum.ms), worst: Math.round(sum.worst) }));
const far = buildFar(ix); console.log('far', far.triangles, 'triangles', far.chunks.length, 'chunks', far.parts.map((p) => p.material + ':' + p.index.length / 3 + '/' + p.blocks.length).join(' '), Math.round(far.buildMs), 'ms');

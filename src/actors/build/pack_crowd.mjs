// Packs finished bodies for the game: geometry-only levels and two compressed pictures.
// node pack_crowd.mjs <folder with crowd_m.glb, crowd_m_c.png ...> <gltf-transform node_modules> <ktx binary> <out folder> <m f hero>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const [from, modules, ktx, out, ...kinds] = process.argv.slice(2), need = createRequire(modules + '/x.js'), { NodeIO, PropertyType } = need('@gltf-transform/core'), { ALL_EXTENSIONS } = need('@gltf-transform/extensions'), { dedup, meshopt, prune, simplifyPrimitive, weldPrimitive } = need('@gltf-transform/functions'), { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } = need('meshoptimizer');
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
// Share of the triangles each level keeps, and the largest allowed error relative to the size of a part. Faces keep more than clothes.
const LEVELS = [[1, 0], [0.34, 0.008], [0.11, 0.022], [0.05, 0.06]], FACE = [1, 0.5, 0.16, 0.06], REACH = [3.5, 9, 26, 260];
for (const kind of kinds.length ? kinds : ['m', 'f', 'hero']) {
  const hero = kind === 'hero', name = hero ? 'hero' : 'crowd_' + kind, place = hero ? 'hero' : 'crowd', id = hero ? 'people.hero' : 'people.crowd.' + kind, folder = out + '/' + place, list = [], lods = []; mkdirSync(folder, { recursive: true });
  const used = JSON.parse(readFileSync(from + '/' + name + '.json', 'utf8')).used, authors = [...new Set(Object.values(used).map((u) => u.author).filter(Boolean))];
  const entry = (i, file, type, extra) => { const b = readFileSync(folder + '/' + file); return { id: i, lane: 'actors', url: 'assets/actors/' + place + '/' + file, type, bytes: b.length, sha256: createHash('sha256').update(b).digest('hex'), licence: 'CC0-1.0', author: ['project', ...authors].join(', '), sourceUrl: 'https://static.makehumancommunity.org/about/license.html', attribution: 'MakeHuman CC0 figure and files: ' + Object.keys(used).join(', ') + '. Faces, hair, jackets, coat, hooded pullover, bags, glasses and headphones made by src/actors/build', modified: true, ...extra }; };
  for (const [i, [ratio, error]] of (hero ? LEVELS.slice(0, 1) : LEVELS).entries()) {
    const doc = await io.read(from + '/' + name + '.glb'), root = doc.getRoot(), names = new Set(root.listMaterials().map((m) => m.getName())); let tris = 0;
    for (const m of root.listMaterials()) m.setBaseColorTexture(null).setNormalTexture(null).setAlphaMode('OPAQUE');
    for (const node of root.listNodes()) {
      const mesh = node.getMesh(); if (!mesh) continue; const prims = mesh.listPrimitives(), part = prims[0].getMaterial().getName(), [plain, at] = part.split('@'), own = i > 0 && names.has(plain + '@' + i);
      // Lashes are too fine to see from the third level on.
      if ((at ?? '0') !== (own ? String(i) : '0') || (i > 1 && plain === 'lash')) { node.dispose(); mesh.dispose(); continue; }
      for (const p of prims) {
        for (const a of ['TANGENT', 'TEXCOORD_1', 'COLOR_0']) p.setAttribute(a, null); if (at) p.getMaterial().setName(plain);
        if (i > 1) for (const t of p.listTargets()) p.removeTarget(t);
        if (ratio < 1 && !own) { weldPrimitive(p); simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: plain === 'head' ? FACE[i] : ratio, error: plain === 'head' ? error * 0.6 : error, lockBorder: false }); }
        tris += p.getIndices().getCount() / 3;
      }
      if (i > 1) mesh.setWeights([]);
    }
    await doc.transform(prune({ keepAttributes: true }), dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.SKIN] }), meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 16, quantizeTexcoord: 16 }));
    const file = name + '.lod' + i + '.glb'; writeFileSync(folder + '/' + file, await io.writeBinary(doc)); console.log(file, 'triangles of all parts', tris, 'bytes', statSync(folder + '/' + file).size); if (i > 0) lods.push({ url: 'assets/actors/' + place + '/' + file, triangles: tris, maxDistance: REACH[i] });
  }
  list.push(entry(id, name + '.lod0.glb', 'glb', lods.length ? { lods } : {}));
  for (const [k, what, args] of [['c', 'colour', ['--format', 'R8G8B8A8_SRGB', '--assign-tf', 'srgb', '--encode', 'uastc', '--uastc-quality', '2', '--uastc-rdo', '--uastc-rdo-l', hero ? '0.8' : '1.6', '--zstd', '18']], ['n', 'normal', ['--format', 'R8G8B8A8_UNORM', '--assign-tf', 'linear', '--encode', 'uastc', '--uastc-quality', '2', '--uastc-rdo', '--uastc-rdo-l', hero ? '0.8' : '1.6', '--zstd', '18']]]) { const file = name + '_' + k + '.ktx2'; execFileSync(ktx, ['create', ...args, '--generate-mipmap', '--threads', '6', from + '/' + name + '_' + k + '.png', folder + '/' + file], { stdio: 'inherit' }); console.log(file, statSync(folder + '/' + file).size); list.push(entry(id + '.' + what, file, 'ktx2', {})); }
  const at = folder + '/manifest.json', before = existsSync(at) ? JSON.parse(readFileSync(at, 'utf8')) : []; writeFileSync(at, JSON.stringify([...before.filter((e) => !list.some((n) => n.id === e.id)), ...list].sort((a, b) => a.id.localeCompare(b.id)), null, 1) + '\n');
}


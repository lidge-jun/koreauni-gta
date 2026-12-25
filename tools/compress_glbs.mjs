// Makes the models under public/assets smaller without changing what they look like, and brings the manifests up to date.
//   node tools/compress_glbs.mjs            packs every .glb that is not packed yet. Run it again after new models were merged; packed files are left alone.
//   node tools/compress_glbs.mjs --check    changes nothing, ends with 1 when a file is unpacked or a manifest does not fit its file.
//   node tools/compress_glbs.mjs --dry      packs in memory, checks the result and prints the sizes.
//   --only <text>  only files whose path contains the text.    --verbose  one line per file.
//
// What is done to a file that holds plain numbers:
//   - corners that are the same in every byte are stored once, corners nobody uses are dropped, identical blocks of data are stored once
//   - triangles and their corners keep their order, and POSITION keeps every bit. Some models have two faces in the same plane, and which of them is
//     seen depends on both: with triangles in an order the graphics card likes, walls changed their shade.
//   - texture coordinates and custom values stay 32-bit floats: the materials read them. They are rounded to a grid far below what can be seen (STEP).
//   - normals become 16-bit numbers
//   - everything is written with EXT_meshopt_compression, which src/app/assets.ts unpacks in workers
// Nodes, names, materials, extras and pictures stay as they are. Files that already use the extension are skipped.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { MeshoptEncoder } from 'meshoptimizer/encoder';

const EXT = 'EXT_meshopt_compression', QUANT = 'KHR_mesh_quantization';
/** Size of the grid that numbers are rounded to. Powers of two, so that whole and half numbers stay exact. */
export const STEP = { TEXCOORD: 2 ** -16, OTHER: 2 ** -12 };
const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }, PARTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const pad = (n, to = 4) => Math.ceil(n / to) * to, sha = (b) => createHash('sha256').update(b).digest('hex');

export function readGlb(b) {
  if (b.readUInt32LE(0) !== 0x46546c67 || b.readUInt32LE(4) !== 2) throw new Error('not a GLB of version 2');
  const n = b.readUInt32LE(12), json = JSON.parse(b.toString('utf8', 20, 20 + n)), at = 20 + n; return { json, bin: at + 8 <= b.length ? b.subarray(at + 8, at + 8 + b.readUInt32LE(at)) : Buffer.alloc(0) };
}
function writeGlb(json, bin) {
  const text = Buffer.from(JSON.stringify(json)), j = Buffer.alloc(pad(text.length), 32), d = Buffer.alloc(pad(bin.length)); text.copy(j); bin.copy(d); const head = Buffer.alloc(20), mid = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + j.length + d.length, 8); head.writeUInt32LE(j.length, 12); head.writeUInt32LE(0x4e4f534a, 16); mid.writeUInt32LE(d.length, 0); mid.writeUInt32LE(0x004e4942, 4); return Buffer.concat([head, j, mid, d]);
}
export const isPacked = (json) => (json.extensionsUsed ?? []).some((e) => /meshopt_compression$/.test(e));
/** The numbers of an accessor, one after the other. */
export function numbers({ json, bin }, i) {
  const a = json.accessors[i], T = TYPES[a.componentType], k = PARTS[a.type], v = json.bufferViews[a.bufferView], size = T.BYTES_PER_ELEMENT * k, stride = v.byteStride ?? size, from = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), out = new Uint8Array(a.count * size);
  if (a.sparse) throw new Error('sparse accessors are not supported'); for (let c = 0; c < a.count; c++) out.set(bin.subarray(from + c * stride, from + c * stride + size), c * size); return new T(out.buffer);
}
const stepOf = (name) => name === 'POSITION' ? 0 : name.startsWith('TEXCOORD') ? STEP.TEXCOORD : STEP.OTHER;
/** The nearest number of the grid that a 32-bit float can hold. */
function round(name, a) { const step = stepOf(name), out = new Float32Array(a.length); if (!step) { if (!a.every(Number.isFinite)) throw new Error(name + ' holds something that is no number'); return Float32Array.from(a); } for (let i = 0; i < a.length; i++) { if (!Number.isFinite(a[i])) throw new Error(name + ' holds something that is no number'); out[i] = Math.round(a[i] / step) * step + 0; } return out; }
/** Bytes of one corner as they are stored, filled up to steps of four bytes. */
function store(name, acc, data) {
  const k = PARTS[acc.type]; let type = acc.componentType, normalized = acc.normalized ?? false, src = data;
  if (name === 'NORMAL' && type === 5126) { src = new Int16Array(data.length); for (let i = 0; i < data.length; i += 3) { const l = Math.hypot(data[i], data[i + 1], data[i + 2]) || 1; for (let c = 0; c < 3; c++) src[i + c] = Math.round(data[i + c] / l * 32767); } type = 5122; normalized = true; } else if (type === 5126) src = round(name, data);
  const size = src.BYTES_PER_ELEMENT * k, stride = pad(size), bytes = new Uint8Array(acc.count * stride), from = new Uint8Array(src.buffer, src.byteOffset, src.byteLength); for (let c = 0; c < acc.count; c++) bytes.set(from.subarray(c * size, c * size + size), c * stride); return { type, normalized, stride, size, bytes, k };
}

/** Numbers of the grid as whole multiples of its step, in the form the filter EXPONENTIAL turns back into exactly the same floats. Null when one is too large for that. */
function asWhole(a, step) { const out = new Uint32Array(a.length), e = (Math.log2(step) & 0xff) << 24 >>> 0; for (let i = 0; i < a.length; i++) { const n = a[i] / step; if (!Number.isInteger(n) || Math.abs(n) >= 2 ** 23) return null; out[i] = ((n & 0xffffff) | e) >>> 0; } return new Uint8Array(out.buffer); }
const encode = (bytes, count, stride, mode) => mode === 'ATTRIBUTES' ? /* version 0 is what EXT_meshopt_compression allows */ MeshoptEncoder.encodeVertexBufferLevel(bytes, count, stride, 3, 0) : MeshoptEncoder.encodeGltfBuffer(bytes, count, stride, mode);

/** Packs one file. Returns null when it is packed already. */
export function pack(buffer) {
  const file = readGlb(buffer), { json, bin } = file; if (isPacked(json)) return null;
  if ((json.buffers ?? []).length !== 1 || json.buffers[0].uri) throw new Error('expected one buffer inside the file'); if (json.extensionsUsed?.includes('KHR_draco_mesh_compression')) throw new Error('draco is not supported');
  const chunks = [], views = [], known = new Map(), accessors = json.accessors.map((a) => ({ ...a })), done = new Map(); let end = 0, raw = 0, quantized = false;
  const keep = (bytes) => { const at = end; chunks.push(Buffer.from(bytes)); end += bytes.length; if (end % 4) { chunks.push(Buffer.alloc(4 - end % 4)); end = pad(end); } return at; };
  const view = (bytes, count, stride, mode, target, step = 0) => {
    const key = [mode, stride, count, target, sha(bytes)].join(); if (known.has(key)) return known.get(key); let best = encode(bytes, count, stride, mode), filter; const whole = step ? asWhole(new Float32Array(bytes.buffer), step) : null; if (whole) { const other = encode(whole, count, stride, mode); if (other.length < best.length) { best = other; filter = 'EXPONENTIAL'; } }
    const off = raw; raw += pad(bytes.length); views.push({ buffer: 1, byteOffset: off, byteLength: bytes.length, ...(mode === 'ATTRIBUTES' ? { byteStride: stride } : {}), target, extensions: { [EXT]: { buffer: 0, byteOffset: keep(best), byteLength: best.length, byteStride: stride, count, mode, ...(filter ? { filter } : {}) } } }); known.set(key, views.length - 1); return views.length - 1;
  };
  const uses = new Map(); for (const m of json.meshes ?? []) for (const p of m.primitives) for (const i of [...Object.values(p.attributes), ...(p.targets ?? []).flatMap((t) => Object.values(t))]) uses.set(i, (uses.get(i) ?? 0) + 1);
  const touched = new Set();
  for (const m of json.meshes ?? []) for (const p of m.primitives) {
    const names = Object.keys(p.attributes), key = JSON.stringify([p.attributes, p.indices, p.targets, p.mode]);
    if (done.has(key)) { const q = done.get(key); p.attributes = { ...q.attributes }; p.indices = q.indices; continue; }
    if ((p.mode ?? 4) !== 4 || p.targets) throw new Error('only plain triangles are supported');
    const count = json.accessors[p.attributes.POSITION].count, parts = names.map((n) => ({ n, ...store(n, json.accessors[p.attributes[n]], numbers(file, p.attributes[n])) })); let index = p.indices === undefined ? Uint32Array.from({ length: count }, (_, i) => i) : Uint32Array.from(numbers(file, p.indices));
    // Corners that are the same in everything are one corner.
    const row = Buffer.alloc(parts.reduce((n, q) => n + q.stride, 0)), first = new Map(), same = new Uint32Array(count); for (let c = 0; c < count; c++) { let at = 0; for (const q of parts) { row.set(q.bytes.subarray(c * q.stride, (c + 1) * q.stride), at); at += q.stride; } const k = row.toString('latin1'), f = first.get(k); if (f === undefined) { first.set(k, c); same[c] = c; } else same[c] = f; } index = index.map((i) => same[i]);
    // Corners are numbered as they come up. That packs well and changes nothing that is drawn.
    const remap = new Uint32Array(count).fill(0xffffffff); let used = 0; index = index.map((i) => { if (remap[i] === 0xffffffff) remap[i] = used++; return remap[i]; });
    const attributes = {}; for (const q of parts) {
      const bytes = new Uint8Array(used * q.stride); for (let c = 0; c < remap.length; c++) if (remap[c] !== 0xffffffff) bytes.set(q.bytes.subarray(c * q.stride, (c + 1) * q.stride), remap[c] * q.stride);
      const old = json.accessors[p.attributes[q.n]], a = { bufferView: view(bytes, used, q.stride, 'ATTRIBUTES', 34962, q.type === 5126 ? stepOf(q.n) : 0), componentType: q.type, count: used, type: old.type }; if (q.normalized) a.normalized = true; if (q.type !== 5126) quantized = true; if (old.name) a.name = old.name;
      if (q.n === 'POSITION') { const f = new Float32Array(bytes.buffer), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; if (q.type !== 5126) throw new Error('integer positions without compression are not expected'); for (let i = 0; i < f.length; i++) { lo[i % 3] = Math.min(lo[i % 3], f[i]); hi[i % 3] = Math.max(hi[i % 3], f[i]); } a.min = lo; a.max = hi; }
      touched.add(p.attributes[q.n]); accessors.push(a); attributes[q.n] = accessors.length - 1;
    }
    const wide = used > 65535, bytes = new Uint8Array((wide ? index : Uint16Array.from(index)).buffer); if (p.indices !== undefined) touched.add(p.indices);
    accessors.push({ bufferView: view(bytes, index.length, wide ? 4 : 2, 'INDICES', 34963), componentType: wide ? 5125 : 5123, count: index.length, type: 'SCALAR' }); p.attributes = attributes; p.indices = accessors.length - 1; done.set(key, p);
  }
  // Everything else, such as animations, joints and pictures, is copied byte for byte.
  const copied = new Map(), copy = (i) => { if (!copied.has(i)) { const v = json.bufferViews[i], from = v.byteOffset ?? 0; views.push({ ...v, buffer: 0, byteOffset: keep(bin.subarray(from, from + v.byteLength)) }); copied.set(i, views.length - 1); } return copied.get(i); };
  for (const im of json.images ?? []) if (im.bufferView !== undefined) im.bufferView = copy(im.bufferView);
  const refs = new Map(), list = [], ref = (i) => { if (!refs.has(i)) { const a = accessors[i]; if (i < json.accessors.length && a.bufferView !== undefined) a.bufferView = copy(a.bufferView); refs.set(i, list.length); list.push(a); } return refs.get(i); }, seen = new Set();
  for (const m of json.meshes ?? []) for (const p of m.primitives) { if (seen.has(p)) continue; seen.add(p); p.attributes = Object.fromEntries(Object.entries(p.attributes).map(([n, i]) => [n, ref(i)])); p.indices = ref(p.indices); }
  for (const s of json.skins ?? []) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = ref(s.inverseBindMatrices); for (const a of json.animations ?? []) for (const s of a.samplers) { s.input = ref(s.input); s.output = ref(s.output); }
  json.accessors = list; json.bufferViews = views; const out = Buffer.concat(chunks); json.buffers = [{ byteLength: out.length }, { byteLength: raw, extensions: { [EXT]: { fallback: true } } }];
  const add = (k, e) => { json[k] = [...new Set([...(json[k] ?? []), e])]; }; add('extensionsUsed', EXT); add('extensionsRequired', EXT); if (quantized) { add('extensionsUsed', QUANT); add('extensionsRequired', QUANT); } return writeGlb(json, out);
}

/** A packed file with its data written out again, for comparing it with what it was made from. */
export function unpack(buffer) {
  const { json, bin } = readGlb(buffer), out = Buffer.alloc(json.bufferViews.reduce((n, v) => n + pad(v.byteLength), 0)); let at = 0;
  const bufferViews = json.bufferViews.map((v) => { const e = v.extensions?.[EXT], { extensions, ...rest } = v, from = at; at += pad(v.byteLength); if (e) MeshoptDecoder.decodeGltfBuffer(out.subarray(from, from + v.byteLength), e.count, e.byteStride, bin.subarray(e.byteOffset ?? 0, (e.byteOffset ?? 0) + e.byteLength), e.mode, e.filter); else bin.copy(out, from, v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength); return { ...rest, buffer: 0, byteOffset: from }; });
  return { json: { ...json, bufferViews }, bin: out };
}
const value = (type, normalized, x) => !normalized ? x : type === 5120 ? Math.max(x / 127, -1) : type === 5121 ? x / 255 : type === 5122 ? Math.max(x / 32767, -1) : x / 65535;
/** Largest difference per kind of number between a file and its packed form, corner by corner in the order they are drawn. */
export function compare(before, after) {
  const a = readGlb(before), b = unpack(after), worst = {}; const strip = (j) => JSON.stringify([j.nodes, j.scenes, j.scene, j.materials, j.textures, j.samplers, j.skins?.map((s) => s.joints), j.meshes.map((m) => [m.name, m.extras, m.primitives.map((p) => [p.material, p.mode ?? 4, p.extras, Object.keys(p.attributes)])])]); if (strip(a.json) !== strip(b.json)) throw new Error('names, nodes or materials changed');
  a.json.meshes.forEach((m, i) => m.primitives.forEach((p, k) => {
    const q = b.json.meshes[i].primitives[k], names = Object.keys(p.attributes), side = (f, r) => { const cols = names.map((n) => { const acc = f.json.accessors[r.attributes[n]]; return { n, k: PARTS[acc.type], t: acc.componentType, z: acc.normalized ?? false, d: numbers(f, r.attributes[n]) }; }); return { cols, index: r.indices === undefined ? Uint32Array.from({ length: cols[0].d.length / cols[0].k }, (_, c) => c) : numbers(f, r.indices) }; }, x = side(a, p), y = side(b, q); if (x.index.length !== y.index.length) throw new Error('the number of triangles changed');
    x.cols.forEach((o, n) => { const d = y.cols[n]; for (let t = 0; t < x.index.length; t++) { const from = x.index[t] * o.k, to = y.index[t] * o.k;
      if (o.n === 'NORMAL') { let len = 0, dot = 0, other = 0; for (let w = 0; w < 3; w++) { const u = value(o.t, o.z, o.d[from + w]), q = value(d.t, d.z, d.d[to + w]); len += u * u; other += q * q; dot += u * q; } if (len > 0) worst.normalDegrees = Math.max(worst.normalDegrees ?? 0, Math.acos(Math.min(1, dot / Math.sqrt(len * other))) * 180 / Math.PI); continue; }
      for (let w = 0; w < o.k; w++) { const e = Math.abs(value(o.t, o.z, o.d[from + w]) - value(d.t, d.z, d.d[to + w])); if (!(e <= stepOf(o.n))) throw new Error(o.n + ' is off by ' + e); worst[o.n] = Math.max(worst[o.n] ?? 0, e); }
    } });
  })); return worst;
}

const find = (dir, test) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? find(join(dir, e.name), test) : test(e.name) ? [join(dir, e.name)] : []);
/** Writes size and hash of changed files into every manifest that lists them. The rest of the text stays, so that merges stay small. */
function updateManifests(root, write) {
  let changed = 0; const wrong = [];
  for (const file of find(join(root, 'public/assets'), (n) => n === 'manifest.json')) {
    const text = readFileSync(file, 'utf8'), json = JSON.parse(text), list = Array.isArray(json) ? json : json.assets; let next = text;
    for (const a of list) {
      const path = join(root, 'public', a.url); if (!/\.glb$/.test(a.url) || !existsSync(path)) continue; const b = readFileSync(path), hash = sha(b); if (a.bytes === b.length && a.sha256 === hash) continue; wrong.push(relative(root, file) + ' ' + a.id);
      const at = next.indexOf(a.sha256); if (at < 0 || next.indexOf(a.sha256, at + 1) >= 0) { next = null; a.bytes = b.length; a.sha256 = hash; continue; } if (next === null) { a.bytes = b.length; a.sha256 = hash; continue; }
      // The entry around the old hash is the only place where its size may be changed.
      const from = next.lastIndexOf('{', at), to = next.indexOf('}', at), part = next.slice(from, to).replace(a.sha256, hash).replace(new RegExp('("bytes"\\s*:\\s*)' + a.bytes + '\\b'), '$1' + b.length); next = next.slice(0, from) + part + next.slice(to); a.bytes = b.length; a.sha256 = hash;
    }
    if (next === text) continue; if (next === null || JSON.stringify(JSON.parse(next)) !== JSON.stringify(json)) next = JSON.stringify(json, null, /^\[?\{?\n( +)/.exec(text)?.[1].length ?? 2) + '\n'; changed++; if (write) writeFileSync(file, next);
  } return { changed, wrong };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: v } = parseArgs({ options: { check: { type: 'boolean', default: false }, dry: { type: 'boolean', default: false }, only: { type: 'string', default: '' }, verbose: { type: 'boolean', default: false } } }), root = join(dirname(fileURLToPath(import.meta.url)), '..'), files = find(join(root, 'public/assets'), (n) => n.endsWith('.glb')).filter((f) => f.includes(v.only)).sort(); await MeshoptEncoder.ready; await MeshoptDecoder.ready;
  let before = 0, after = 0, packed = 0; const worst = {}, open = [];
  for (const f of files) {
    const b = readFileSync(f), name = relative(root, f); before += b.length; if (v.check) { if (!isPacked(readGlb(b).json)) open.push(name); after += b.length; continue; }
    let out; try { out = pack(b); } catch (e) { throw new Error(name + ': ' + e.message, { cause: e }); } if (out === null || out.length >= b.length) { after += b.length; continue; } let w; try { w = compare(b, out); } catch (e) { throw new Error(name + ' would not be the same: ' + e.message, { cause: e }); }
    for (const [k, x] of Object.entries(w)) worst[k] = Math.max(worst[k] ?? 0, x); packed++; after += out.length; if (v.verbose) console.log((b.length / 1e6).toFixed(2) + ' -> ' + (out.length / 1e6).toFixed(2) + ' MB', name, JSON.stringify(w)); if (!v.dry) { writeFileSync(f + '.tmp', out); renameSync(f + '.tmp', f); }
  }
  const m = updateManifests(root, !v.check && !v.dry); console.log(files.length + ' models, ' + packed + ' packed now, ' + (before / 1e6).toFixed(1) + ' -> ' + (after / 1e6).toFixed(1) + ' MB, manifests changed ' + m.changed); if (packed) console.log('largest differences', JSON.stringify(worst));
  if (v.check) { for (const n of open) console.log('not packed: ' + n); for (const n of m.wrong) console.log('manifest does not fit: ' + n); if (open.length || m.wrong.length) process.exit(1); }
}

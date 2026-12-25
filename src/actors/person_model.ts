import { BufferAttribute, BufferGeometry, InstancedBufferAttribute, InstancedBufferGeometry, Matrix3, Matrix4, Quaternion, SkinnedMesh, StorageBufferAttribute, Vector3 } from 'three/webgpu';
import type { Material, Object3D } from 'three/webgpu';
import { fabricOf } from './fabrics.ts';
import { readRig } from './rig.ts';
import { Kind } from './surface.ts';
import type { Grip } from './moves.ts';
import type { Rig } from './pose.ts';

/** What a part is dyed with. The number is the position of the colour in the look record. */
export const Dye = { Skin: 0, Top: 1, Bottom: 2, Shoes: 3, Hair: 4, Bag: 5, Legs: 6, Eyes: 7, Umbrella: 8, Phone: 9, Hands: 10, Glasses: 11, Gear: 12, Watch: 13 } as const;
export const DYES = 14;
/** Where the colours start in the look record. */
export const DYES_AT = 3;
const DYE_OF: Readonly<Record<string, number>> = { head: Dye.Skin, hands: Dye.Hands, legs: Dye.Legs, feet: Dye.Legs, eyes: Dye.Eyes, lash: Dye.Hair, hair: Dye.Hair, glasses: Dye.Glasses, headphones: Dye.Gear, watch: Dye.Watch, top: Dye.Top, bottom: Dye.Bottom, shoes: Dye.Shoes, bag: Dye.Bag, umbrella: Dye.Umbrella, phone: Dye.Phone };
const KIND_OF: Readonly<Record<string, number>> = { hair: Kind.Hair, lash: Kind.Lash, umbrella: Kind.Held, phone: Kind.Held, head: Kind.Skin, hands: Kind.Skin, eyes: Kind.Eye };

export interface PersonModel { readonly rig: Rig; /** part names, the position is the bit in the look mask */ readonly parts: readonly string[]; readonly levels: InstancedBufferGeometry[]; /** by level, null where everybody has the first face */ readonly faces: readonly (FaceShapes | null)[]; readonly triangles: readonly number[] }
/** Offsets from the first face: three other faces and closed lids for each of the first vertices of a level. */
export interface FaceShapes { readonly vertices: number; readonly offsets: StorageBufferAttribute }
export const FACE_SHAPES = ['face.b', 'face.c', 'face.d', 'blink'] as const;

/** Metres that one unit of the layout covers; pictures are twice as wide as high. */
export function layoutScale(g: BufferGeometry, fix: Matrix4): number {
  const p = g.getAttribute('position'), u = g.getAttribute('uv'), i = g.index!, a = new Vector3(), b = new Vector3(), c = new Vector3(); let space = 0, flat = 0;
  for (let k = 0; k < i.count; k += 3) { const [x, y, z] = [i.getX(k), i.getX(k + 1), i.getX(k + 2)]; a.fromBufferAttribute(p, x).applyMatrix4(fix); b.fromBufferAttribute(p, y).applyMatrix4(fix).sub(a); c.fromBufferAttribute(p, z).applyMatrix4(fix).sub(a); space += b.cross(c).length(); flat += Math.abs((u.getX(y) - u.getX(x)) * (u.getY(z) - u.getY(x)) - (u.getX(z) - u.getX(x)) * (u.getY(y) - u.getY(x))) * 2; }
  return Math.sqrt(space / Math.max(flat, 1e-12));
}

interface Piece { part: number; name: string; geometry: BufferGeometry; bones: Uint8Array; fix: Matrix4; /** in the order of FACE_SHAPES */ shapes: readonly (BufferAttribute | null)[] | null }

/** Suffix of the half of trousers, skirts and legs that a long coat covers, and where it starts, in metres above the knee. */
export const UPPER = '.upper';
const UNDER_COAT = 0.03;
/** What lies below and above a height as two geometries, cut exactly there: a long triangle that reached up under a coat would come through it. Null where nothing is left. */
export function cutAt(g: BufferGeometry, fix: Matrix4, height: number): (BufferGeometry | null)[] {
  const names = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight'] as const, at = g.getAttribute('position'), v = new Vector3(), up = Array.from({ length: at.count }, (_, k) => v.fromBufferAttribute(at, k).applyMatrix4(fix).y - height), from = g.index!, cuts = new Map<string, number>(), rows = Object.fromEntries(names.map((n) => { const a = g.getAttribute(n); return [n, Array.from({ length: a.count }, (_, k) => Array.from({ length: a.itemSize }, (_x, c) => a.getComponent(k, c)))]; })) as Record<(typeof names)[number], number[][]>, low: number[] = [], high: number[] = [];
  const cut = (a: number, b: number): number => {
    const key = a < b ? a + ',' + b : b + ',' + a, known = cuts.get(key); if (known !== undefined) return known; const t = up[a]! / (up[a]! - up[b]!), sum = new Map<number, number>();
    for (const n of ['position', 'normal', 'uv'] as const) rows[n].push(rows[n][a]!.map((x, c) => x + (rows[n][b]![c]! - x) * t));
    for (const [k, share] of [[a, 1 - t], [b, t]] as const) rows.skinIndex[k]!.forEach((bone, c) => { sum.set(bone, (sum.get(bone) ?? 0) + rows.skinWeight[k]![c]! * share); });
    const best = [...sum].sort((x, y) => y[1] - x[1]).slice(0, 4), all = best.reduce((n, x) => n + x[1], 0) || 1; while (best.length < 4) best.push([0, 0]); rows.skinIndex.push(best.map((x) => x[0])); rows.skinWeight.push(best.map((x) => x[1] / all)); const made = rows.position.length - 1; cuts.set(key, made); return made;
  };
  for (let k = 0; k < from.count; k += 3) {
    const t = [from.getX(k), from.getX(k + 1), from.getX(k + 2)]; for (const [list, side] of [[low, -1], [high, 1]] as const) { const p: number[] = []; t.forEach((a, c) => { const b = t[(c + 1) % 3]!, inside = up[a]! * side >= 0; if (inside) p.push(a); if (up[a]! * up[b]! < 0) p.push(cut(a, b)); }); for (let c = 2; c < p.length; c++) if (p.some((x) => x >= up.length || up[x]! * side > 0)) list.push(p[0]!, p[c - 1]!, p[c]!); }
  }
  return [low, high].map((list) => {
    if (!list.length) return null; const used = [...new Set(list)], to = new Map(used.map((i, k) => [i, k])), out = new BufferGeometry();
    for (const n of names) out.setAttribute(n, new BufferAttribute(Float32Array.from(used.flatMap((i) => rows[n][i]!)), g.getAttribute(n).itemSize)); out.setIndex(list.map((i) => to.get(i)!)); return out;
  });
}

/** Merges the parts of a modular body into one instanced geometry per level of detail. Part names come from the material names. */
export function readPerson(scenes: readonly Object3D[], grips: { phone: Grip; umbrella: Grip } | null, capacity: number, order: readonly string[] | null = null): PersonModel {
  const rig = readRig(scenes[0]!), parts: string[] = order ? [...order] : [], triangles: number[] = [], faces: (FaceShapes | null)[] = [];
  const levels = scenes.map((scene) => {
    scene.updateMatrixWorld(true); const pieces: Piece[] = [], bind = new Matrix4(), q = new Quaternion(), t = new Vector3(), one = new Vector3(1, 1, 1);
    scene.traverse((o) => {
      if (!(o instanceof SkinnedMesh)) return; const name = (o.material as Material).name; let part = parts.indexOf(name); if (part < 0) { part = parts.length; parts.push(name); }
      if (DYE_OF[name.split('.')[0]!] === undefined) throw new Error(`crowd body: part "${name}" has no known kind`);
      const bones = Uint8Array.from(o.skeleton.bones.map((b) => { const i = rig.index.get(b.name); if (i === undefined) throw new Error(`crowd body: bone ${b.name} is not in the first level`); return i; }));
      // Packed files hide the scale of the vertices in the inverse bind matrices; the same factor comes back for every bone.
      const b0 = bones[0]!; bind.compose(t.fromArray(rig.bindT, b0 * 3), q.fromArray(rig.bindR, b0 * 4), one); const fix = new Matrix4().multiplyMatrices(bind, o.skeleton.boneInverses[0]!).multiply(o.bindMatrix);
      const forms = (o.geometry as BufferGeometry).morphAttributes.position as BufferAttribute[] | undefined, known = o.morphTargetDictionary ?? {}, shapes = forms ? FACE_SHAPES.map((n) => (known[n] === undefined ? null : forms[known[n]!]!)) : null; if (shapes && !shapes[3]) throw new Error(`crowd body: ${name} has shapes but no closed lids`);
      if (!/^(bottom|legs)/.test(name)) { pieces.push({ part, name, geometry: o.geometry, bones, fix, shapes }); return; }
      // What a long coat hides is a part of its own: legs that are not drawn cannot come through the coat.
      const knee = rig.bindT[rig.index.get('calf_l')! * 3 + 1]!, [low, high] = cutAt(o.geometry, fix, knee + UNDER_COAT), upper = name + UPPER; if (low) pieces.push({ part, name, geometry: low, bones, fix, shapes: null });
      if (high) { if (!parts.includes(upper)) parts.push(upper); pieces.push({ part: parts.indexOf(upper), name: upper, geometry: high, bones, fix, shapes: null }); }
    });
    // What changes with the face comes first, so that the list of offsets stays short.
    pieces.sort((a, b) => Number(b.shapes !== null) - Number(a.shapes !== null)); const moving = pieces.reduce((n, p) => n + (p.shapes ? p.geometry.getAttribute('position').count : 0), 0), offsets = new Float32Array(moving * FACE_SHAPES.length * 4), lean = new Matrix3();
    const held = grips ? [heldPiece('phone', phone(), grips.phone), heldPiece('umbrella', umbrella(), grips.umbrella)] : [];
    for (const h of held) if (!parts.includes(h.name)) parts.push(h.name);
    let nv = 0, ni = 0; for (const p of pieces) { nv += p.geometry.getAttribute('position').count; ni += p.geometry.index!.count; } for (const h of held) { nv += h.position.length / 3; ni += h.index.length; }
    const position = new Float32Array(nv * 3), normal = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), joint = new Uint8Array(nv * 4), weight = new Float32Array(nv * 4), info = new Uint8Array(nv * 4), index = new Uint32Array(ni), p = new Vector3(), n = new Vector3(); let v = 0, i = 0;
    const tag = (at: number, name: string, scale: number): void => { const kind = name.split('.')[0]!; info[at * 4] = parts.indexOf(name); info[at * 4 + 1] = DYE_OF[kind]!; info[at * 4 + 2] = Math.max(0, Math.min(255, Math.round((Math.log2(scale) + 6) * 16))); info[at * 4 + 3] = (KIND_OF[kind] ?? Kind.Cloth) | (fabricOf(name.replace(UPPER, '')) << 3); };
    for (const piece of pieces) {
      const g = piece.geometry, gp = g.getAttribute('position'), gn = g.getAttribute('normal'), gu = g.getAttribute('uv'), gj = g.getAttribute('skinIndex'), gw = g.getAttribute('skinWeight'), scale = layoutScale(g, piece.fix); lean.setFromMatrix4(piece.fix);
      piece.shapes?.forEach((s, f) => { if (s) for (let k = 0; k < s.count; k++) p.fromBufferAttribute(s, k).applyMatrix3(lean).toArray(offsets, ((v + k) * FACE_SHAPES.length + f) * 4); });
      for (let k = 0; k < gp.count; k++) {
        p.fromBufferAttribute(gp, k).applyMatrix4(piece.fix).toArray(position, (v + k) * 3); n.fromBufferAttribute(gn, k).transformDirection(piece.fix).toArray(normal, (v + k) * 3); uv[(v + k) * 2] = gu.getX(k); uv[(v + k) * 2 + 1] = gu.getY(k);
        // Strongest influences first, so that coarser levels can read fewer of them.
        const w = [gw.getX(k), gw.getY(k), gw.getZ(k), gw.getW(k)], j = [gj.getX(k), gj.getY(k), gj.getZ(k), gj.getW(k)], by = [0, 1, 2, 3].sort((a, b) => w[b]! - w[a]!), sum = w[0]! + w[1]! + w[2]! + w[3]! || 1;
        by.forEach((s, d) => { joint[(v + k) * 4 + d] = piece.bones[j[s]!]!; weight[(v + k) * 4 + d] = w[s]! / sum; }); tag(v + k, piece.name, scale);
      }
      const gi = g.index!; for (let k = 0; k < gi.count; k++) index[i++] = gi.getX(k) + v; v += gp.count;
    }
    for (const h of held) { position.set(h.position, v * 3); normal.set(h.normal, v * 3); const count = h.position.length / 3; for (let k = 0; k < count; k++) { joint[(v + k) * 4] = h.bone; weight[(v + k) * 4] = 1; uv[(v + k) * 2] = h.uv[k * 2]!; uv[(v + k) * 2 + 1] = h.uv[k * 2 + 1]!; tag(v + k, h.name, 1); } for (const k of h.index) index[i++] = k + v; v += count; }
    const g = new InstancedBufferGeometry(); g.setAttribute('position', new BufferAttribute(position, 3)); g.setAttribute('normal', new BufferAttribute(normal, 3)); g.setAttribute('uv', new BufferAttribute(uv, 2)); g.setAttribute('skinIndex', new BufferAttribute(joint, 4)); g.setAttribute('skinWeight', new BufferAttribute(weight, 4)); g.setAttribute('aPart', new BufferAttribute(info, 4));
    g.setAttribute('aSlot', new InstancedBufferAttribute(new Uint32Array(capacity), 1)); g.setIndex(new BufferAttribute(index, 1)); g.instanceCount = 0; triangles.push(index.length / 3); faces.push(moving > 0 ? { vertices: moving, offsets: new StorageBufferAttribute(offsets, 4) } : null); return g;
  });
  if (parts.length > 64) throw new Error(`crowd body: ${parts.length} parts, at most 64 fit the mask`);
  return { rig, parts, levels, faces, triangles };
}

interface Solid { position: number[]; normal: number[]; uv: number[]; index: number[] }
interface Held extends Solid { name: string; bone: number }
function heldPiece(name: string, s: Solid, g: Grip): Held {
  const q = new Quaternion().fromArray(g.q), t = new Vector3().fromArray(g.t), v = new Vector3(), position = [...s.position], normal = [...s.normal];
  for (let i = 0; i < position.length; i += 3) { v.fromArray(position, i).applyQuaternion(q).add(t).toArray(position, i); v.fromArray(normal, i).applyQuaternion(q).toArray(normal, i); } return { name, bone: g.bone, position, normal, uv: s.uv, index: s.index };
}
/** 72 x 150 x 8 mm with chamfered edges; the screen faces +z. uv.x 1 marks the screen. */
function phone(): Solid {
  const s: Solid = { position: [], normal: [], uv: [], index: [] }, w = 0.036, h = 0.075, d = 0.004, c = 0.006, ring = (x: number, y: number): readonly (readonly [number, number])[] => [[x - c, y], [x, y - c], [x, -y + c], [x - c, -y], [-x + c, -y], [-x, -y + c], [-x, y - c], [-x + c, y]];
  const face = (z: number, nz: number, mark: number): void => { const at = s.position.length / 3; for (const [x, y] of ring(w, h)) { s.position.push(x, y, z); s.normal.push(0, 0, nz); s.uv.push(mark, 0.5 + y / h / 2); } for (let i = 1; i < 7; i++) s.index.push(at, ...(nz < 0 ? [at + i, at + i + 1] : [at + i + 1, at + i])); };
  face(d, 1, 1); face(-d, -1, 0); const o = ring(w, h), at = s.position.length / 3; o.forEach(([x, y]) => { const l = Math.hypot(x / w, y / h * 0.5); for (const z of [d, -d]) { s.position.push(x, y, z); s.normal.push(x / w / l, (y / h) * 0.5 / l, 0); s.uv.push(0, 0); } }); for (let i = 0; i < 8; i++) { const a = at + i * 2, b = at + ((i + 1) % 8) * 2; s.index.push(a, b, a + 1, b, b + 1, a + 1); } return s;
}
/** Eight curved panels with scalloped edges, ribs' tips and a hooked handle. The origin is the grip, y points up. */
function umbrella(): Solid {
  const s: Solid = { position: [], normal: [], uv: [], index: [] }, R = 0.54, top = 0.80, rings = 4, seg = 16, v = new Vector3();
  for (const side of [1, -1]) {
    const at = s.position.length / 3;
    for (let r = 0; r <= rings; r++) for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2, k = r / rings, dip = i % 2 === 0 ? 1 : 0.965, rad = R * Math.sin(k * 1.22) / Math.sin(1.22) * (1 - (1 - dip) * k), y = top - 0.24 * (1 - Math.cos(k * 1.22)) / (1 - Math.cos(1.22)) + (i % 2 ? 0.012 * k * k : 0) - (side < 0 ? 0.004 : 0); s.position.push(Math.cos(a) * rad, y, Math.sin(a) * rad); v.set(Math.cos(a) * Math.sin(k * 1.05), Math.cos(k * 1.05), Math.sin(a) * Math.sin(k * 1.05)).multiplyScalar(side); s.normal.push(v.x, v.y, v.z); s.uv.push(side > 0 ? 0 : 0.2, k); }
    for (let r = 0; r < rings; r++) for (let i = 0; i < seg; i++) { const a = at + r * (seg + 1) + i, b = a + seg + 1; if (side > 0) s.index.push(a, a + 1, b, a + 1, b + 1, b); else s.index.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const tube = (path: readonly (readonly [number, number, number])[], radius: number, mark: number): void => { const at = s.position.length / 3; for (const [x, y, z] of path) for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; s.position.push(x + Math.cos(a) * radius, y, z + Math.sin(a) * radius); s.normal.push(Math.cos(a), 0, Math.sin(a)); s.uv.push(mark, 0); } for (let r = 0; r + 1 < path.length; r++) for (let i = 0; i < 6; i++) { const a = at + r * 6 + i, b = at + r * 6 + (i + 1) % 6; s.index.push(a, a + 6, b, b, a + 6, b + 6); } };
  tube([[0, -0.07, 0], [0, top + 0.05, 0]], 0.006, 0.5); tube([[0, -0.10, 0], [0, 0.06, 0]], 0.013, 0.8); return s;
}

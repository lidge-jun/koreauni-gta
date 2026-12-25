import { BoxGeometry, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, Group, InstancedMesh, LatheGeometry, LineSegments, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, SRGBColorSpace, Vector2, Vector3, Euler } from 'three/webgpu';
import type { Material } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Pose } from '../../contracts/entity.ts';
import type { FrameCtx } from '../../contracts/loop.ts';
import type { LitterType } from '../content.ts';
import type { Kit } from '../kit.ts';
import { CatBody, catSkins } from './cat_model.ts';
import type { Cats } from './cats.ts';
import type { Litter } from './litter.ts';

const picture = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!); const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t; };
const FONT = '"Noto Sans KR", "Apple SD Gothic Neo", sans-serif';
/** Parts of one thing: the same places, one material each. */
function parts(type: LitterType): [BufferGeometry, Material][] {
  const paint = (colour: number, roughness: number): MeshStandardMaterial => new MeshStandardMaterial({ color: colour, roughness });
  if (type === 'cone') {
    const r = (y: number): number => 0.142 - (y - 0.03) * 0.178, body = new LatheGeometry([[r(0.03), 0.03], [r(0.26), 0.26], [r(0.26), 0.26], [r(0.42), 0.42], [r(0.42), 0.42], [r(0.68), 0.68], [0.02, 0.7], [0, 0.7]].map(([x, y]) => new Vector2(x, y)), 24), foot = new BoxGeometry(0.38, 0.035, 0.38), band = new CylinderGeometry(r(0.41) + 0.003, r(0.27) + 0.003, 0.14, 24, 1, true);
    body.translate(0, -0.35, 0); foot.translate(0, -0.332, 0); band.translate(0, -0.01, 0);
    return [[mergeGeometries([body.toNonIndexed(), foot.toNonIndexed()]), paint(0xd9481c, 0.55)], [band, paint(0xe9e9e4, 0.35)]];
  }
  if (type === 'box') {
    const box = new BoxGeometry(0.46, 0.34, 0.4), lid = new BoxGeometry(0.48, 0.04, 0.42), label = new BoxGeometry(0.3, 0.16, 0.002); box.translate(0, -0.02, 0); lid.translate(0, 0.17, 0); label.translate(0, -0.02, 0.2015);
    return [[mergeGeometries([box, lid]), paint(0xdad7cd, 0.85)], [label, new MeshStandardMaterial({ roughness: 0.7, map: picture(300, 160, (g) => { g.fillStyle = '#b23a2a'; g.fillRect(0, 0, 300, 160); g.fillStyle = '#fff6e2'; g.textAlign = 'center'; g.font = `900 64px ${FONT}`; g.fillText('안암배달', 150, 84); g.font = `500 28px ${FONT}`; g.fillText('뒤집지 마세요', 150, 128); }) })]];
  }
  const frames: BufferGeometry[] = [], boards: BufferGeometry[] = [];
  for (const k of [1, -1]) {
    const lean = 0.235 * k, turn = (g: BufferGeometry, z = 0): BufferGeometry => { if (k < 0) g.rotateY(Math.PI); g.translate(0, 0, z * k); g.rotateX(-lean); g.translate(0, 0, 0.115 * k); return g; };
    for (const x of [-0.28, 0.28]) { const g = new BoxGeometry(0.035, 0.97, 0.025); g.translate(x, 0, 0); frames.push(turn(g)); } for (const y of [-0.3, 0.45]) { const g = new BoxGeometry(0.53, 0.035, 0.022); g.translate(0, y, 0); frames.push(turn(g)); }
    boards.push(turn(((): BufferGeometry => { const g = new BoxGeometry(0.53, 0.72, 0.012); g.translate(0, 0.075, 0); return g; })()));
  }
  return [[mergeGeometries(frames), paint(0x8a5a32, 0.7)], [mergeGeometries(boards), new MeshStandardMaterial({ roughness: 0.8, map: picture(420, 570, (g) => { g.fillStyle = '#22302b'; g.fillRect(0, 0, 420, 570); g.fillStyle = '#f2ecd8'; g.textAlign = 'center'; g.font = `800 58px ${FONT}`; g.fillText('오늘의 메뉴', 210, 100); g.fillRect(60, 130, 300, 4); g.font = `500 38px ${FONT}`; ['비빔밥', '김치찌개', '제육덮밥', '계란말이'].forEach((x, i) => { g.fillText(x, 210, 205 + i * 66); }); g.fillStyle = '#f0b429'; g.font = `700 36px ${FONT}`; g.fillText('곱빼기는 마음만', 210, 510); }) })]];
}
const MANY = 40, DOWN = { x: 0, y: -1, z: 0 } as const;
/** Draws what the sandbox puts on the street, because no other module knows these things. */
export class StreetView {
  private readonly kit: Kit; private readonly litter: Litter; private readonly cats: Cats; private readonly root = new Group();
  private readonly piles = new Map<LitterType, InstancedMesh[]>(); private readonly seen = new Map<string, CatBody>(); private built = false;
  private readonly pose: Pose = { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0 };
  private readonly m = new Matrix4(); private readonly q = new Quaternion(); private readonly e = new Euler(0, 0, 0, 'YXZ'); private readonly v = new Vector3(); private readonly one = new Vector3(1, 1, 1); private clock = 0;
  constructor(kit: Kit, litter: Litter, cats: Cats) { this.kit = kit; this.litter = litter; this.cats = cats; this.root.name = 'street'; kit.s.scene.add(this.root); if (typeof document !== 'undefined') this.build(); }
  dispose(): void {
    const geos = new Set<BufferGeometry>(), mats = new Set<MeshStandardMaterial>();
    this.root.traverse((o: Object3D) => { if (o instanceof Mesh || o instanceof LineSegments) { geos.add(o.geometry); mats.add(o.material as MeshStandardMaterial); } });
    for (const g of geos) g.dispose();
    for (const m of mats) { m.map?.dispose(); m.dispose(); }
    this.kit.s.scene.remove(this.root);
  }

  private build(): void {
    this.built = true;
    for (const type of ['cone', 'sign', 'box'] as const) this.piles.set(type, parts(type).map(([g, m]) => { const i = new InstancedMesh(g, m, MANY); i.castShadow = i.receiveShadow = true; i.frustumCulled = false; i.count = 0; i.visible = false; this.root.add(i); return i; }));
    const skins = catSkins(); for (const c of this.cats.list) { const v = new CatBody(c.def.coat, skins); v.root.visible = false; this.root.add(v.root); this.seen.set(c.def.id, v); }
    const traps = this.kit.content.map.speedTraps, s = this.kit.s;
    if (traps.length > 0) {
      const steel = new MeshStandardMaterial({ color: 0x8d9296, roughness: 0.45, metalness: 0.7 }), shell = new MeshStandardMaterial({ color: 0xd8dadb, roughness: 0.5 }), lens = new MeshStandardMaterial({ color: 0x101418, roughness: 0.08 });
      const limit = new MeshStandardMaterial({ roughness: 0.4, side: DoubleSide, map: picture(256, 256, (g) => { g.fillStyle = '#c3201f'; g.beginPath(); g.arc(128, 128, 126, 0, 7); g.fill(); g.fillStyle = '#f6f5f0'; g.beginPath(); g.arc(128, 128, 98, 0, 7); g.fill(); g.fillStyle = '#17181a'; g.textAlign = 'center'; g.font = `900 112px ${FONT}`; g.fillText('50', 128, 168); }) });
      // Local -z looks across at the road. All traps share 4 instanced draw calls instead of 6 meshes each.
      const place = (g: BufferGeometry, px: number, py: number, pz: number, rx = 0): BufferGeometry => { if (rx) g.rotateX(rx); g.translate(px, py, pz); return g; };
      const trapParts: [BufferGeometry, Material, boolean][] = [
        [mergeGeometries([place(new CylinderGeometry(0.06, 0.08, 5, 14), 0, 2.5, 0), place(new CylinderGeometry(0.04, 0.04, 2.4, 10), 0, 4.85, -1.15, Math.PI / 2)]), steel, true],
        [mergeGeometries([place(new BoxGeometry(0.28, 0.3, 0.5), 0, 4.62, -2.2), place(new BoxGeometry(0.34, 0.03, 0.6), 0, 4.79, -2.2)]), shell, true],
        [place(new CylinderGeometry(0.075, 0.075, 0.06, 18), 0, 4.6, -2.47, Math.PI / 2), lens, false],
        [place(new CylinderGeometry(0.3, 0.3, 0.012, 28), 0, 3.2, -0.09, Math.PI / 2), limit, false],
      ];
      const meshes = trapParts.map(([geo, mat, shadow]) => { const i = new InstancedMesh(geo, mat, traps.length); i.castShadow = shadow; i.receiveShadow = shadow; i.frustumCulled = false; this.root.add(i); return i; });
      traps.forEach((t, idx) => {
        const [x, z] = t.pole, y = s.world.ground(x, z)?.y ?? 0, yaw = Math.atan2(-(t.at[0] - x), -(t.at[1] - z));
        this.m.compose(this.v.set(x, y, z), this.q.setFromEuler(this.e.set(0, yaw, 0)), this.one);
        for (const i of meshes) i.setMatrixAt(idx, this.m);
        s.physics.addStatic('speed-cameras', { shape: 'box', half: { x: 0.07, y: 2.5, z: 0.07 } }, { x, y: y + 2.5, z }, 0, 'stone');
      });
      for (const i of meshes) i.instanceMatrix.needsUpdate = true;
    }
  }
  frame({ alpha, frameDt }: FrameCtx): void {
    if (typeof document === 'undefined') return;
    if (!this.built) this.build();
    const { entities, camera } = this.kit.s, { pose, m, q, e, v, one } = this, count = { cone: 0, sign: 0, box: 0 }, cx = camera.position.x, cz = camera.position.z; this.clock += frameDt;
    for (const it of this.litter.items) {
      if (it.id === null || !entities.renderPose(it.id, alpha, pose)) continue;
      m.compose(v.set(pose.position.x, pose.position.y, pose.position.z), q.setFromEuler(e.set(pose.pitch, pose.yaw, pose.roll)), one); const n = count[it.type]++; for (const i of this.piles.get(it.type)!) i.setMatrixAt(n, m);
    }
    for (const [type, list] of this.piles) for (const i of list) { i.count = count[type]; i.visible = count[type] > 0; if (i.visible) i.instanceMatrix.needsUpdate = true; }
    for (const c of this.cats.list) {
      const o = this.seen.get(c.def.id)!, hasPose = c.id !== null && entities.renderPose(c.id, alpha, pose);
      const distSq = hasPose ? (pose.position.x - cx) ** 2 + (pose.position.z - cz) ** 2 : Infinity;
      const on = hasPose && distSq < 65 * 65; o.root.visible = on; if (!on) continue;
      const e = entities.get(c.id!)!, near = distSq < 400;
      // Kerbs and slabs lie higher than the map says: the paws stand on what can really be touched.
      if (near && (o.look -= frameDt) <= 0) { o.look = 0.12; const hit = this.kit.s.physics.raycast({ x: pose.position.x, y: pose.position.y + 0.5, z: pose.position.z }, DOWN, 0.9, this.kit.s.entities.playerId); if (hit && hit.entity === null && hit.normal.y > 0.6 && Math.abs(hit.point.y - pose.position.y) < 0.32) o.lift = hit.point.y - pose.position.y; }
      o.shown += ((near ? o.lift : 0) - o.shown) * Math.min(1, frameDt * 14); o.root.position.set(pose.position.x, pose.position.y + o.shown, pose.position.z); o.root.rotation.y = pose.yaw;
      o.pose({ speed: Math.hypot(e.velocity.x, e.velocity.z), happy: Math.min(1, c.happyS * 2), time: this.clock + c.def.at[0], dt: Math.min(0.1, frameDt), distance: Math.sqrt(distSq) });
    }
  }
}

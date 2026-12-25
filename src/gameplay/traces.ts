import { CanvasTexture, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, PointLight, Quaternion, SphereGeometry, SRGBColorSpace, Vector3 } from 'three/webgpu';
import { gapTo } from './kit.ts';
import type { Kit } from './kit.ts';
import { Track } from './track.ts';

const STRAND_M = 13, REACH = 7, POLE = 5.1, HEIGHT = 5.4, SAG = 0.55, BULBS = 11, LIGHTS = 3, LIGHT_RANGE = 20;
const UP = new Vector3(0, 1, 0);
const OWNER = 'traces';
interface Strand { a: Vector3; b: Vector3; mid: Vector3 }

/** What stays in the streets after a mission: strings of lights over the alley, and film posters on the walls of the plaza. */
export class Traces {
  private readonly kit: Kit; private readonly root = new Group();
  private lit = false; private hung = false; private readonly strands: Strand[] = []; private readonly lights: PointLight[] = [];
  private readonly glow = new MeshStandardMaterial({ color: 0xffe2b0, emissive: new Color(0xffb45e), emissiveIntensity: 0.2, roughness: 0.4 });
  constructor(kit: Kit) { this.kit = kit; this.root.name = 'traces'; kit.s.scene.add(this.root); }

  tick(tick: number): void {
    if (tick % 30 !== 0) return;
    const { traces } = this.kit.content.map;
    if (!this.lit && this.kit.has(`flag.${traces.lights.flag}`)) { this.lit = true; this.string(); }
    if (!this.hung && this.kit.has(`flag.${traces.posters.flag}`)) { this.hung = true; this.posters(); }
  }
  /** Every frame: the strings follow the dusk, and the few real lamps stay with the strings nearest to the player. */
  frame(): void {
    if (!this.lit || !this.strands.length) return;
    const { night } = this.kit.s.environment, p = this.kit.body.me().position;
    this.glow.emissiveIntensity = 0.2 + 5.5 * night;
    const near = [...this.strands].sort((a, b) => gapTo(p, [a.mid.x, a.mid.z]) - gapTo(p, [b.mid.x, b.mid.z]));
    this.lights.forEach((l, i) => { const s = near[i]; if (!s) { l.intensity = 0; return; } l.position.copy(s.mid); l.intensity = 55 * night * Math.max(0, 1 - gapTo(p, [s.mid.x, s.mid.z]) / 45); });
  }
  /** Back to an untouched street, for a new game. */
  clear(): void {
    if (this.lit) this.kit.s.physics.removeOwner(OWNER);
    this.lit = this.hung = false; this.strands.length = 0; this.lights.length = 0;
    for (const o of [...this.root.children]) { this.root.remove(o); if (o instanceof Mesh) { o.geometry.dispose(); const m = o.material as MeshStandardMaterial; if (m !== this.glow) { m.map?.dispose(); m.dispose(); } } }
  }
  dispose(): void { this.clear(); this.glow.dispose(); this.kit.s.scene.remove(this.root); }

  private string(): void {
    const { s, content } = this.kit, { from, to } = content.map.traces.lights, way = s.world.route({ x: from[0], y: 0, z: from[1] }, { x: to[0], y: 0, z: to[1] }, 'drive');
    if (!way || way.length < 2) throw new Error('traces: no street for the lights');
    const track = new Track(way), posts: Vector3[] = [];
    for (let d = STRAND_M / 2; d < track.length; d += STRAND_M) {
      const q = track.at(d), y = (s.world.ground(q.x, q.z)?.y ?? q.y) + HEIGHT, side = (k: number): Vector3 | null => {
        const hit = s.physics.raycast({ x: q.x, y, z: q.z }, { x: -q.dz * k, y: 0, z: q.dx * k }, REACH);
        if (hit && hit.entity === null) return new Vector3(hit.point.x, y, hit.point.z);
        // Without a wall the shopkeepers put up a pole at the kerb.
        const x = q.x - q.dz * k * POLE, z = q.z + q.dx * k * POLE; if (s.world.buildingAt(x, z)) return null;
        const top = new Vector3(x, y, z); posts.push(top); return top;
      }, a = side(1), b = side(-1);
      if (a && b) this.strands.push({ a, b, mid: new Vector3((a.x + b.x) / 2, y - SAG - 0.2, (a.z + b.z) / 2) });
    }
    const point = (t: Strand, u: number): Vector3 => new Vector3().lerpVectors(t.a, t.b, u).setY(t.a.y - SAG * 4 * u * (1 - u)), n = this.strands.length, metal = new MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.6, metalness: 0.4 });
    const bulbs = new InstancedMesh(new SphereGeometry(0.055, 10, 8), this.glow, n * BULBS), cable = new InstancedMesh(new CylinderGeometry(0.008, 0.008, 1, 4), metal, n * (BULBS + 1)), poles = new InstancedMesh(new CylinderGeometry(0.045, 0.06, HEIGHT, 10), metal, posts.length), m = new Matrix4(), turn = new Quaternion(), one = new Vector3(1, 1, 1);
    this.strands.forEach((t, k) => {
      for (let i = 0; i < BULBS; i++) bulbs.setMatrixAt(k * BULBS + i, m.makeTranslation(point(t, (i + 1) / (BULBS + 1)).add(new Vector3(0, -0.07, 0))));
      for (let i = 0; i <= BULBS; i++) { const p = point(t, i / (BULBS + 1)), q = point(t, (i + 1) / (BULBS + 1)), d = q.clone().sub(p), l = d.length(); cable.setMatrixAt(k * (BULBS + 1) + i, m.compose(p.add(q).multiplyScalar(0.5), turn.setFromUnitVectors(UP, d.normalize()), one.set(1, l, 1))); }
    });
    posts.forEach((q, i) => { poles.setMatrixAt(i, m.makeTranslation(q.x, q.y - HEIGHT / 2, q.z)); s.physics.addStatic(OWNER, { shape: 'box', half: { x: 0.05, y: HEIGHT / 2, z: 0.05 } }, { x: q.x, y: q.y - HEIGHT / 2, z: q.z }, 0, 'stone'); });
    poles.castShadow = true; bulbs.frustumCulled = cable.frustumCulled = poles.frustumCulled = false; this.root.add(bulbs, cable, poles);
    for (let i = 0; i < LIGHTS; i++) { const l = new PointLight(0xffc27a, 0, LIGHT_RANGE, 2); this.lights.push(l); this.root.add(l); }
  }
  private posters(): void {
    if (typeof document === 'undefined') return;
    const { s, content } = this.kit, paper = new MeshStandardMaterial({ map: poster(), roughness: 0.75 });
    for (const [x, z] of content.map.traces.posters.at) {
      const y = (s.world.ground(x, z)?.y ?? 0) + 1.75; let best: { d: number; at: Vector3; n: Vector3 } | null = null;
      // The nearest upright wall around the spot.
      for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2, hit = s.physics.raycast({ x, y, z }, { x: Math.sin(a), y: 0, z: Math.cos(a) }, 14); if (hit && hit.entity === null && Math.abs(hit.normal.y) < 0.2 && (!best || hit.distance < best.d)) best = { d: hit.distance, at: new Vector3(hit.point.x, y, hit.point.z), n: new Vector3(hit.normal.x, 0, hit.normal.z).normalize() }; }
      if (!best) continue;
      const mesh = new Mesh(new PlaneGeometry(0.9, 1.27), paper); mesh.position.copy(best.at).addScaledVector(best.n, 0.07); mesh.rotation.y = Math.atan2(best.n.x, best.n.z); mesh.receiveShadow = true; this.root.add(mesh);
    }
  }
}

/** The poster of the students' film, drawn here: a very large cat before a very small campus. */
function poster(): CanvasTexture {
  const c = document.createElement('canvas'), W = c.width = 720, H = c.height = 1016, g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#1d2540'); sky.addColorStop(0.5, '#a3442f'); sky.addColorStop(0.72, '#e8a54b'); g.fillStyle = sky; g.fillRect(0, 0, W, H);
  g.fillStyle = '#f6dfa4'; g.beginPath(); g.arc(W * 0.5, H * 0.45, 170, 0, 7); g.fill();
  g.fillStyle = '#171219';
  // The cat: head, ears, back and tail in one silhouette.
  g.beginPath(); g.moveTo(120, 760); g.bezierCurveTo(130, 520, 240, 450, 330, 440); g.lineTo(322, 340); g.lineTo(378, 392); g.lineTo(436, 392); g.lineTo(494, 340); g.lineTo(486, 450); g.bezierCurveTo(560, 520, 590, 620, 600, 760); g.fill();
  g.lineWidth = 30; g.lineCap = 'round'; g.strokeStyle = '#171219'; g.beginPath(); g.moveTo(590, 720); g.bezierCurveTo(690, 640, 610, 540, 668, 470); g.stroke();
  g.strokeStyle = '#a3442f'; g.lineWidth = 12; for (const [x, y, l] of [[210, 610, 90], [250, 670, 110], [470, 610, 90], [450, 670, 110]]) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + l * 0.5, y + 22); g.stroke(); }
  g.fillStyle = '#f6dfa4'; for (const x of [372, 442]) { g.beginPath(); g.ellipse(x, 446, 15, 9, 0, 0, 7); g.fill(); }
  g.fillStyle = '#171219'; g.fillRect(0, 752, W, H - 752); for (let i = 0; i < 12; i++) g.fillRect(i * 62, 752 - 18 - ((i * 37) % 46), 50, 70);
  g.fillStyle = '#f3ead4'; g.textAlign = 'center'; g.font = '900 86px "Noto Sans KR", "Apple SD Gothic Neo", sans-serif'; g.fillText('커다란 고양이', W / 2, 862); g.font = '500 32px "Noto Sans KR", "Apple SD Gothic Neo", sans-serif'; g.fillText('제작비 4만 원 · 상영 시간 11분', W / 2, 918); g.fillText('다람쥐길 필름', W / 2, 964);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
}

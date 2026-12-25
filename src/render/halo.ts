import { AdditiveBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3 } from 'three/webgpu';
import type { Node, Object3D, PerspectiveCamera, Scene } from 'three/webgpu';
import { atan, attribute, cameraProjectionMatrix, cameraViewMatrix, exp, positionGeometry, smoothstep, varying, vec3, vec4 } from 'three/tsl';
import { GAIN, rank } from './lamps.ts';
import type { LampRecord } from './lamps.ts';
import { U, uniform } from './uniforms.ts';

type F = Node<'float'>; type V3 = Node<'vec3'>; type V4 = Node<'vec4'>;
const REACH = 130;
/**
 * Light that damp air scatters around lamps and signs. For a point light in even haze the light gathered along a view ray has an
 * exact answer, so every lamp costs one small quad instead of a march through a volume. Drawn after the temporal pass, like rain.
 */
export class Halo {
  readonly material: MeshBasicNodeMaterial; /** light scattered per metre */ readonly haze = uniform(0); private readonly mesh: Mesh; private readonly at: InstancedBufferAttribute; private readonly glow: InstancedBufferAttribute; private readonly count: number; private readonly seen = new Vector3(1e9, 0, 0); private readonly look = new Vector3(); private readonly dir = new Vector3(); private chunks = ''; private lamps: LampRecord[] = [];
  constructor(scene: Scene, count: number) {
    this.count = count; const g = new InstancedBufferGeometry(), plane = new PlaneGeometry(2, 2); g.setAttribute('position', plane.getAttribute('position')); g.setIndex(plane.index); g.instanceCount = 0; g.setAttribute('aAt', this.at = new InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 4), 4)); g.setAttribute('aGlow', this.glow = new InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 4), 4));
    this.material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending, fog: false }); this.mesh = new Mesh(g, this.material); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.visible = false; this.mesh.name = 'halos'; scene.add(this.mesh);
  }
  /** viewZ: depth of the picture behind, negative metres. Called by the pipeline, which owns that picture. */
  build(viewZ: F): void {
    const m = this.material, at = attribute('aAt', 'vec4') as unknown as V4, glow = attribute('aGlow', 'vec4') as unknown as V4, centre = cameraViewMatrix.mul(vec4(at.xyz, 1)).xyz, corner = centre.add(vec3((positionGeometry as unknown as V3).xy.mul(at.w).mul(1.15), 0));
    m.vertexNode = cameraProjectionMatrix.mul(vec4(corner, 1)) as never;
    const c = varying(centre, 'vHaloAt') as unknown as V3, d = (varying(corner, 'vHaloRay') as unknown as V3).normalize(), R = varying(at.w, 'vHaloR') as unknown as F, light = varying(glow.rgb, 'vHaloGlow') as unknown as V3;
    // Closest point of the ray to the lamp, then the integral of 1/r^2 between the edge of the halo and whatever the ray hits first.
    const along = c.dot(d), h2 = c.dot(c).sub(along.mul(along)).max(0), h = h2.add(0.012).sqrt(), half = R.mul(R).sub(h2).max(0).sqrt(), end = viewZ.div(d.z.min(-1e-3)).sub(along).clamp(half.negate(), half), path = atan(end.div(h)).add(atan(half.div(h))).div(h), rim = smoothstep(1, 0.15, h2.sqrt().div(R));
    m.colorNode = light.mul(path).mul(this.haze).mul(1 / (4 * Math.PI)).mul(rim).mul(exp(c.length().mul(U.fogDensity).mul(-1.6))) as never; m.needsUpdate = true;
  }
  update(groups: readonly Object3D[], camera: PerspectiveCamera, night: number, rain: number): void {
    const on = this.count > 0 && night > 0.02; this.mesh.visible = on; if (!on) return; this.haze.value = night * (0.02 + rain * 0.022);
    const key = groups.map((g) => g.id).join(); if (key !== this.chunks) { this.chunks = key; this.lamps = groups.flatMap((g) => (g.userData.lamps as LampRecord[] | undefined ?? []).filter((l) => l.kind !== 'interior')); this.seen.x = 1e9; }
    const p = camera.position; camera.getWorldDirection(this.dir); if (this.seen.distanceTo(p) < 2 && this.look.dot(this.dir) > 0.94) return; this.seen.copy(p); this.look.copy(this.dir);
    const list = rank(this.lamps, p.x, p.y, p.z, this.dir.x, this.dir.z, this.count, REACH), a = this.at.array as Float32Array, b = this.glow.array as Float32Array;
    list.forEach((l, i) => { const away = Math.hypot(l.x - p.x, l.y - p.y, l.z - p.z), I = l.intensity * GAIN[l.kind], r = Math.min(4.5, 0.9 + Math.sqrt(I) * 0.42), near = Math.min(1, Math.max(0, (away - r) / 2)), far = Math.min(1, (REACH - away) / 30); a.set([l.x, l.y, l.z, r], i * 4); b.set([l.colour[0] * I * near * far, l.colour[1] * I * near * far, l.colour[2] * I * near * far, 0], i * 4); });
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = list.length; this.at.needsUpdate = this.glow.needsUpdate = true;
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.material.dispose(); }
}

/** White breath of people in the cold hall: soft puffs that rise, widen and fade. */
import { AdditiveBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NodeMaterial, PlaneGeometry } from 'three/webgpu';
import { attribute, cameraViewMatrix, exp, float, length, positionGeometry, toneMappingExposure, uv, vec3, vec4, cameraProjectionMatrix } from 'three/tsl';
import type { Vec3 } from '../../contracts/math.ts';
import type { N } from './materials.ts';

const COUNT = 48, LIFE = 1.5;
export class Breath {
  readonly mesh: Mesh; readonly #data = new Float32Array(COUNT * 4); readonly #attr: InstancedBufferAttribute; readonly #p: { x: number; y: number; z: number; vx: number; vz: number; age: number }[] = []; #next = 0;
  constructor() {
    const g = new InstancedBufferGeometry(), plane = new PlaneGeometry(1, 1); g.setIndex(plane.getIndex()); g.setAttribute('position', plane.getAttribute('position')); g.setAttribute('uv', plane.getAttribute('uv')); g.instanceCount = COUNT;
    this.#attr = new InstancedBufferAttribute(this.#data, 4); g.setAttribute('aPuff', this.#attr);
    const m = new NodeMaterial(), a = attribute('aPuff', 'vec4') as N, age = a.w, size = age.mul(0.42).add(0.07), centre = (cameraViewMatrix as N).mul(vec4(a.xyz, 1)) as N, d = length((uv() as N).sub(0.5)).mul(2) as N;
    m.name = 'medice breath'; m.vertexNode = (cameraProjectionMatrix as N).mul(centre.add(vec4((positionGeometry as N).xy.mul(size), 0, 0))); m.fog = false; m.transparent = true; m.depthWrite = false; m.blending = AdditiveBlending;
    m.colorNode = vec3(0.75, 0.82, 0.88).div(toneMappingExposure as N); m.opacityNode = exp(d.mul(d).mul(-3.5)).sub(0.03).max(0).mul(float(1).sub(age).max(0)).mul(age.mul(8).min(1)).mul(0.2);
    this.mesh = new Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 5;
    for (let i = 0; i < COUNT; i++) { this.#p.push({ x: 0, y: -999, z: 0, vx: 0, vz: 0, age: 1 }); this.#data[i * 4 + 1] = -999; this.#data[i * 4 + 3] = 1; }
  }
  /** One breath out from a mouth, about eight puffs. */
  exhale(mouth: Vec3, yaw: number, velocity: Vec3, rnd: () => number): void {
    for (let i = 0; i < 8; i++) { const p = this.#p[this.#next++ % COUNT], a = yaw + (rnd() - 0.5) * 0.5, v = 0.35 + rnd() * 0.5; Object.assign(p, { x: mouth.x, y: mouth.y + (rnd() - 0.5) * 0.03, z: mouth.z, vx: -Math.sin(a) * v + velocity.x * 0.7, vz: -Math.cos(a) * v + velocity.z * 0.7, age: -i * 0.05 }); }
  }
  update(dt: number, on: boolean): void {
    this.mesh.visible = on; if (!on) return;
    this.#p.forEach((p, i) => { if (p.age < 1) { p.age += dt / LIFE; const k = Math.exp(-dt * 2.6); p.vx *= k; p.vz *= k; if (p.age > 0) { p.x += p.vx * dt; p.z += p.vz * dt; p.y += dt * 0.16; } } this.#data[i * 4] = p.x; this.#data[i * 4 + 1] = p.y; this.#data[i * 4 + 2] = p.z; this.#data[i * 4 + 3] = p.age <= 0 ? 1 : p.age; });
    this.#attr.needsUpdate = true;
  }
  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as NodeMaterial).dispose(); }
}

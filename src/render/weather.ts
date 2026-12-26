import { AdditiveBlending, DoubleSide, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Scene } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { cameraPosition, cross, float, floor, hash, instanceIndex, length, mod, normalize, positionGeometry, smoothstep, uniform, uv, varying, vec3 } from 'three/tsl';
import { U } from './uniforms.ts';
import { lampLight } from './ambient.ts';

type F = Node<'float'>; type V3 = Node<'vec3'>;
const DROPS = 14000;
/**
 * Seconds after which the rain starts over. The graphics card counts in 32 bits: after a few hours of play a frame would move the drops by
 * uneven steps. In this time every drop falls and drifts a whole number of boxes, so nobody can see the start. RAIN_SPEED.step belongs to it.
 */
export const RAIN_LOOP_S = 2600, RAIN_BOX = [26, 13, 26] as const, RAIN_DRIFT = [0.9, 0.45] as const, RAIN_SPEED = { least: 8.2, step: 0.005, steps: 320 } as const;
/**
 * Rain as short streaks in a box that follows the camera. A drop falls 8 to 9 m/s, so in a 1/50 s exposure it draws about 17 cm;
 * longer or brighter streaks look like threads. Streaks take their light from the street, and the nearest metre stays empty.
 */
export class Rain {
  readonly scene = new Scene(); /** drawn length in seconds */ readonly exposure = uniform(1 / 50); /** scales brightness with the pixel height */ readonly gain = uniform(1);
  private readonly now = uniform(0).onRenderUpdate(() => U.time.value % RAIN_LOOP_S); private readonly mesh: Mesh; readonly material: MeshBasicNodeMaterial;
  constructor(streetLight: (at: V3) => V3) {
    const m = this.material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, side: DoubleSide, blending: AdditiveBlending, fog: false }), i = float(instanceIndex), r = vec3(hash(i), hash(i.add(17431)), hash(i.add(90001))), box = vec3(...RAIN_BOX), speed = floor(r.x.mul(RAIN_SPEED.steps)).mul(RAIN_SPEED.step).add(RAIN_SPEED.least), drift = vec3(RAIN_DRIFT[0], 0, RAIN_DRIFT[1]), now = this.now;
    const fall = vec3(now.mul(drift.x), now.mul(speed).negate(), now.mul(drift.z)), at = mod(r.mul(box).add(fall).sub(cameraPosition), box).sub(box.mul(0.5)).add(cameraPosition).toVar(), away = length(at.sub(cameraPosition)), axis = normalize(vec3(drift.x, speed.negate(), drift.z)), side = normalize(cross(axis, at.sub(cameraPosition)));
    // Never thinner than a pixel: far streaks get wider and fainter by the same amount, which keeps them from crawling.
    const thin = float(0.0011), width = thin.max(away.mul(0.00085)), fade = varying(smoothstep(1.1, 3.2, away).mul(smoothstep(8, 13, away).oneMinus()).mul(thin.div(width)).mul(r.y.mul(0.7).add(0.5)));
    m.positionNode = at.add(side.mul(positionGeometry.x).mul(width)).add(axis.mul(positionGeometry.y).mul(speed).mul(this.exposure)) as unknown as V3;
    const lit = varying(streetLight(at as unknown as V3)) as unknown as V3, soft = smoothstep(0, 0.35, uv().y).mul(smoothstep(0.65, 1, uv().y).oneMinus()).mul(smoothstep(0, 0.5, uv().x).mul(smoothstep(0.5, 1, uv().x).oneMinus()).mul(1.6));
    m.colorNode = lit.mul(this.gain) as unknown as V3; m.opacityNode = fade.mul(soft).mul(U.rain) as unknown as F;
    const mesh = this.mesh = new Mesh(new PlaneGeometry(2, 1), m); (mesh as unknown as { count: number }).count = DROPS; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; this.scene.add(mesh);
  }
  set amount(v: number) { this.mesh.visible = v > 0.01; }
  get visible(): boolean { return this.mesh.visible; }
  dispose(): void { this.mesh.geometry.dispose(); this.material.dispose(); }
}
/** Light a raindrop scatters towards the eye. */
export const dropLight = (at: V3): V3 => vec3(U.bounce).mul(1.1).add(vec3(U.fogColour).mul(0.3)).add(lampLight(vec3(0, 1, 0) as unknown as V3).mul(0.6)).add(at.x.mul(0)) as unknown as V3;

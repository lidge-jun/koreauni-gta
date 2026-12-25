import { BackSide, BoxGeometry, Color, Mesh, MeshBasicNodeMaterial, PMREMGenerator, Scene, Vector3 } from 'three/webgpu';
import type { Node, RenderTarget, WebGPURenderer } from 'three/webgpu';
import { SkyNode } from 'three/addons/objects/SkyMesh.js';
import { dot, float, fract, hash, max, mix, modelViewProjection, normalize, positionWorldDirection, pow, smoothstep, uniform, vec3, vec4, floor } from 'three/tsl';
import type { EnvironmentPort } from '../contracts/environment.ts';
import { setSkyMap } from './ambient.ts';
import { colour } from './uniforms.ts';

type V3 = Node<'vec3'>;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t, smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** What the sky and sun do for a sun height and rain amount. Radiance units: a white wall in full noon sun is close to 1. */
export function skyState(up: number, night: number, rain: number): { sun: Color; fromSun: boolean; bounce: Color; /** see U.fill */ fill: Color; exposure: number; /** the lower the sun, the more of the light comes from the sky */ sky: number; fog: Color; fogDensity: number } {
  const lit = up > -0.02, high = smooth(0.02, 0.5, up), clear = 1 - rain * 0.98;
  const sun = lit ? new Color(1, lerp(0.42, 0.93, high ** 0.6), lerp(0.14, 0.82, high ** 0.75)).multiplyScalar(lerp(0, 5.2, smooth(-0.02, 0.32, up)) * clear) : new Color(0.32, 0.42, 0.62).multiplyScalar(0.05 * night * (1 - rain * 0.9));
  const day = 1 - night, warm = (1 - high) * day * (1 - rain);
  // Seoul's night sky is never black: street light comes back from haze and cloud.
  const bounce = new Color(0.105, 0.1, 0.092).multiplyScalar(day * lerp(0.3, 1, high)).add(new Color(0.05, 0.025, 0.012).multiplyScalar(warm)).add(new Color(0.066, 0.057, 0.05).multiplyScalar(night));
  const fog = new Color(0.25, 0.32, 0.43).multiplyScalar(day * lerp(0.35, 1, high)).lerp(new Color(0.46, 0.485, 0.52).multiplyScalar(day * lerp(0.3, 0.9, high)), rain).add(new Color(0.12, 0.06, 0.03).multiplyScalar(warm)).add(new Color(0.05, 0.043, 0.04).multiplyScalar(night * (1 + rain * 0.8)));
  const fill = new Color(0.145, 0.124, 0.107).multiplyScalar(smooth(0.3, 1, night)).add(new Color(0.1, 0.082, 0.07).multiplyScalar(warm));
  return { sun, fromSun: lit, bounce, fill, sky: lerp(lerp(2.8, 1, smooth(0.02, 0.42, up)), 1.9, smooth(0.5, 1, night)), exposure: lerp(lerp(2, 1.25, high), 1.02, smooth(0.5, 1, night)), fog, fogDensity: 0.0004 + rain * 0.0034 + night * 0.0004 };
}

/** Shares of the baked light sets. Day and dusk differ by where the sun stands; the lamp set follows the street lamps. */
export function setWeights(clock: number, up: number, night: number): Vector3 { const evening = smooth(14.5 * 60, 17 * 60, clock) + (1 - smooth(7.5 * 60, 10 * 60, clock)), dusk = Math.min(1, evening), sun = up > -0.02 ? 1 : 0; return new Vector3((1 - dusk) * sun, dusk * sun, /* shops keep their lights on all day */ 0.45 + 0.55 * smooth(0.15, 0.85, night)); }

/** Sky picture for the background and, as a blurred copy, for ambient light. */
export class Sky {
  readonly background: V3;
  private readonly model: SkyNode; private readonly forLight: SkyNode; private readonly grey = uniform(0); private readonly night = uniform(0); private readonly glow = colour(0.055, 0.046, 0.042); /** light left in the sky while the sun is just under the horizon */ private readonly after = uniform(0); private readonly west = uniform(new Vector3(-1, 0, 0));
  private readonly scene = new Scene(); private readonly pmrem: PMREMGenerator; private target: RenderTarget | null = null; private last = { up: 9, rain: 9, night: 9, clock: -999 }; private readonly moon = uniform(new Vector3(0.3, 0.6, 0.4));
  constructor(renderer: WebGPURenderer) {
    this.pmrem = new PMREMGenerator(renderer); const dir = positionWorldDirection as unknown as V3;
    this.model = new SkyNode(dir as never); this.forLight = new SkyNode(dir as never); this.forLight.showSunDisc.value = 0;
    this.background = this.picture(dir, this.model, true);
    const m = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false }); m.colorNode = this.picture(dir, this.forLight, false); const at = modelViewProjection as unknown as Node<'vec4'>; m.vertexNode = vec4(at.xy, at.w, at.w) as never;
    const box = new Mesh(new BoxGeometry(2, 2, 2), m); box.frustumCulled = false; this.scene.add(box);
  }
  private picture(dir: V3, model: SkyNode, detail: boolean): V3 {
    const up = max(dir.y, 0), clear = (model as unknown as V3).mul(0.2), overcast = mix(vec3(0.54, 0.575, 0.62), vec3(0.72, 0.755, 0.81), up).mul(smoothstep(-0.12, 0.5, model.sunPosition.y.div(model.sunPosition.length().max(1e-3))).mul(0.95).add(0.03));
    let dark = vec3(this.glow).mul(mix(float(1.5), float(0.35), pow(up, 0.45))).mul(mix(float(1), float(1.5), this.grey));
    if (detail) { const q = dir.mul(190), c = floor(q), r = hash(dot(c, vec3(1, 57, 113))), d = fract(q).sub(0.5).length(), star = smoothstep(0.24, 0.02, d).mul(smoothstep(0.996, 1, r)).mul(up).mul(this.grey.oneMinus()), m = dot(dir, normalize(this.moon)); dark = dark.add(vec3(0.5, 0.55, 0.65).mul(star.mul(0.35))).add(vec3(0.75, 0.78, 0.8).mul(smoothstep(0.99994, 0.99997, m)).mul(this.grey.oneMinus()).mul(0.9)) as never; }
    // The sky model goes black with the sun. High air stays lit for another half hour: blue overhead, orange where the sun went down.
    const side = dot(dir, this.west).mul(0.5).add(0.5), low = pow(up.oneMinus(), 5), blue = mix(vec3(0.035, 0.07, 0.17), vec3(0.11, 0.14, 0.2), low).add(vec3(0.5, 0.2, 0.07).mul(low).mul(pow(side, 3))).mul(this.after).mul(this.grey.mul(0.75).oneMinus());
    return mix(clear, overcast, this.grey).mul(this.night.oneMinus()).add(blue).add(vec3(dark).mul(this.night)).max(0).min(40) as unknown as V3;
  }
  /** Redraws the light picture when the sky has changed enough to see. */
  update(e: EnvironmentPort, force = false): void {
    const d = e.sunDirection, clouds = lerp(0.42, 0.9, e.rain);
    for (const m of [this.model, this.forLight]) { m.sunPosition.value.set(d.x, d.y, d.z); m.turbidity.value = 3.2; m.rayleigh.value = 1.25; m.mieCoefficient.value = 0.004; m.mieDirectionalG.value = 0.8; m.cloudCoverage.value = clouds; m.cloudDensity.value = 0.45; m.cloudSpeed.value = 0.00001; }
    this.grey.value = smooth(0, 0.7, e.rain); this.night.value = smooth(0.35, 1, e.night); this.moon.value.set(-d.x * 0.5, 0.8, -d.z * 0.5); this.after.value = smooth(0.1, 0, d.y) * smooth(-0.22, -0.04, d.y); this.west.value.set(d.x, 0, d.z).normalize();
    const l = this.last; if (!force && Math.abs(l.up - d.y) < 0.006 && Math.abs(l.rain - e.rain) < 0.05 && Math.abs(l.night - e.night) < 0.04 && Math.abs(l.clock - e.clockMinutes) < 12) return;
    this.last = { up: d.y, rain: e.rain, night: e.night, clock: e.clockMinutes }; /* The sun moves on every few seconds. With a new picture each time, everything in sight had to be tied to it again, which held up five frames in a row. */ const next = this.pmrem.fromScene(this.scene, 0, 0.1, 10, { renderTarget: this.target as never }); if (next !== this.target) { this.target = next; setSkyMap(next.texture); }
  }
  dispose(): void { this.target?.dispose(); this.pmrem.dispose(); }
}

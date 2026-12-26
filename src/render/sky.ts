import { BackSide, BoxGeometry, Color, Mesh, MeshBasicNodeMaterial, PMREMGenerator, Scene, Vector3 } from 'three/webgpu';
import type { Node, RenderTarget, WebGPURenderer } from 'three/webgpu';
import { SkyNode } from 'three/addons/objects/SkyMesh.js';
import { dot, float, fract, hash, max, mix, modelViewProjection, normalize, positionWorldDirection, pow, smoothstep, uniform, vec3, vec4, floor } from 'three/tsl';
import type { EnvironmentPort } from '../contracts/environment.ts';
import { dropSkyMap, setSkyMap } from './ambient.ts';
import { colour } from './uniforms.ts';

type V3 = Node<'vec3'>;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t, smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** v between lo and hi. A value that is not a number would stay in every light and picture it touches, so it gives way to other. */
const within = (v: number, lo: number, hi: number, other: number): number => (v >= lo ? Math.min(v, hi) : v < lo ? lo : other);
const add = (c: Color, r: number, g: number, b: number, k: number): void => { c.r += r * k; c.g += g * k; c.b += b * k; };
export interface SkyState { sun: Color; fromSun: boolean; bounce: Color; /** see U.fill */ fill: Color; exposure: number; /** the lower the sun, the more of the light comes from the sky */ sky: number; fog: Color; fogDensity: number }
/** An empty result for skyState(). Whoever asks in every frame keeps one and passes it in. */
export const blankSky = (): SkyState => ({ sun: new Color(), fromSun: true, bounce: new Color(), fill: new Color(), exposure: 1, sky: 1, fog: new Color(), fogDensity: 0 });
/** Sun height at which the light changes hands. Sun and moon stand in different directions, so both are dark at this moment. */
const HANDOVER = -0.02;
/** What the sky and sun do for a sun height and rain amount. Radiance units: a white wall in full noon sun is close to 1. */
export function skyState(up: number, night: number, rain: number, out: SkyState = blankSky()): SkyState {
  up = within(up, -1, 1, 0.5); night = within(night, 0, 1, 0); rain = within(rain, 0, 1, 0);
  const lit = up > HANDOVER, high = smooth(0.02, 0.5, up), day = 1 - night, warm = (1 - high) * day * (1 - rain), { sun, bounce, fill, fog } = out;
  if (lit) sun.setRGB(1, lerp(0.42, 0.93, high ** 0.6), lerp(0.14, 0.82, high ** 0.75)).multiplyScalar(lerp(0, 5.2, smooth(HANDOVER, 0.32, up)) * (1 - rain * 0.98));
  else sun.setRGB(0.32, 0.42, 0.62).multiplyScalar(0.05 * night * smooth(HANDOVER, -0.12, up) * (1 - rain * 0.9));
  // Seoul's night sky is never black: street light comes back from haze and cloud.
  bounce.setRGB(0.105, 0.1, 0.092).multiplyScalar(day * lerp(0.3, 1, high)); add(bounce, 0.05, 0.025, 0.012, warm); add(bounce, 0.066, 0.057, 0.05, night);
  const dry = day * lerp(0.35, 1, high), wet = day * lerp(0.3, 0.9, high); fog.setRGB(lerp(0.25 * dry, 0.46 * wet, rain), lerp(0.32 * dry, 0.485 * wet, rain), lerp(0.43 * dry, 0.52 * wet, rain)); add(fog, 0.12, 0.06, 0.03, warm); add(fog, 0.05, 0.043, 0.04, night * (1 + rain * 0.8));
  fill.setRGB(0.145, 0.124, 0.107).multiplyScalar(smooth(0.3, 1, night)); add(fill, 0.1, 0.082, 0.07, warm);
  out.fromSun = lit; out.sky = lerp(lerp(2.8, 1, smooth(0.02, 0.42, up)), 1.9, smooth(0.5, 1, night)); out.exposure = lerp(lerp(2, 1.25, high), 1.02, smooth(0.5, 1, night)); out.fogDensity = 0.0004 + rain * 0.0034 + night * 0.0004; return out;
}

/** Shares of the baked light sets. Day and dusk differ by where the sun stands; the lamp set follows the street lamps. */
export function setWeights(clock: number, up: number, night: number, out = new Vector3()): Vector3 { clock = within(clock, 0, 1440, 720); night = within(night, 0, 1, 0); const evening = smooth(14.5 * 60, 17 * 60, clock) + (1 - smooth(7.5 * 60, 10 * 60, clock)), dusk = Math.min(1, evening), sun = up <= HANDOVER ? 0 : 1; return out.set((1 - dusk) * sun, dusk * sun, /* shops keep their lights on all day */ 0.45 + 0.55 * smooth(0.15, 0.85, night)); }

/** Below this sun height the last light has left the light picture, and it stays the same until dawn. */
const DARK = -0.22;
/** From this much rain on nothing but cloud is left in it. */
const COVERED = 0.7;
/** Frames the light picture rests after it was drawn, unless the sky changes fast. */
const REST = 6;
export interface Drawn { up: number; rain: number; night: number; clock: number }
/**
 * Whether the light picture has to be drawn again. was: the sky it shows, frames: its age. A new picture changes the light of the whole
 * town at once, so while the sun is low or rain sets in the steps are small enough to pass unseen. Pure, for tests.
 */
export function outdated(was: Drawn, now: Drawn, frames: number): boolean {
  const up = Math.abs(Math.max(was.up, DARK) - Math.max(now.up, DARK)) / 0.006, rain = Math.abs(Math.min(was.rain, COVERED) - Math.min(now.rain, COVERED)) / 0.05, night = Math.abs(was.night - now.night) / 0.04, clock = now.night < 1 && now.rain < COVERED ? Math.abs(was.clock - now.clock) / 12 : 0;
  // Asked this way round, a picture of values that were not numbers is drawn again as well.
  if (!(Math.max(up, rain, night, clock) < 1)) return true; return frames >= REST && Math.max(up / lerp(0.25, 1, smooth(0.1, 0.4, now.up)), rain / 0.25, night / 0.25) >= 1;
}

/** Sky picture for the background and, as a blurred copy, for ambient light. */
export class Sky {
  readonly background: V3;
  private readonly model: SkyNode; private readonly forLight: SkyNode; private readonly grey = uniform(0); private readonly night = uniform(0); private readonly glow = colour(0.055, 0.046, 0.042); /** light left in the sky while the sun is just under the horizon */ private readonly after = uniform(0); private readonly west = uniform(new Vector3(-1, 0, 0));
  private readonly scene = new Scene(); private readonly pmrem: PMREMGenerator; private target: RenderTarget | null = null; private readonly last: Drawn = { up: 9, rain: 9, night: 9, clock: -999 }; private readonly now: Drawn = { up: 0, rain: 0, night: 0, clock: 0 }; private age = 0; private readonly box: Mesh; private readonly moon = uniform(new Vector3(0.3, 0.6, 0.4));
  constructor(renderer: WebGPURenderer) {
    this.pmrem = new PMREMGenerator(renderer); const dir = positionWorldDirection as unknown as V3;
    this.model = new SkyNode(dir as never); this.forLight = new SkyNode(dir as never); this.forLight.showSunDisc.value = 0;
    for (const m of [this.model, this.forLight]) { m.rayleigh.value = 1.25; /* as thick as turbidity 3.2 with 0.004 */ m.mieCoefficient.value = 0.0064; m.mieDirectionalG.value = 0.8; m.cloudDensity.value = 0.45; }
    // Clouds drift over the sky, and stand still in the light picture. It is drawn every few seconds, and by then moving clouds had changed the light of the whole town by a tenth and more.
    this.model.cloudSpeed.value = 0.00001; this.forLight.cloudSpeed.value = 0;
    this.background = this.picture(dir, this.model, true);
    const m = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false }); m.colorNode = this.picture(dir, this.forLight, false); const at = modelViewProjection as unknown as Node<'vec4'>; m.vertexNode = vec4(at.xy, at.w, at.w) as never;
    const box = this.box = new Mesh(new BoxGeometry(2, 2, 2), m); box.frustumCulled = false; this.scene.add(box);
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
    // A sky that is not a number would stay in the stored picture and darken the town until the next one. The old picture stays instead.
    const d = e.sunDirection; if (this.target && !Number.isFinite(d.x + d.y + d.z + e.night + e.rain + e.clockMinutes)) return;
    const rain = within(e.rain, 0, 1, 0), night = within(e.night, 0, 1, 0), clouds = lerp(0.42, 0.9, rain); for (const m of [this.model, this.forLight]) { m.sunPosition.value.set(d.x, d.y, d.z); m.cloudCoverage.value = clouds; }
    this.grey.value = smooth(0, COVERED, rain); this.night.value = smooth(0.35, 1, night); this.moon.value.set(-d.x * 0.5, 0.8, -d.z * 0.5); this.after.value = smooth(0.1, 0, d.y) * smooth(DARK, -0.04, d.y); this.west.value.set(d.x, 0, d.z).normalize();
    const n = this.now; n.up = d.y; n.rain = rain; n.night = night; n.clock = e.clockMinutes; if (!outdated(this.last, n, ++this.age) && !force) return;
    Object.assign(this.last, n); this.age = 0; /* The sun moves on every few seconds. With a new picture each time, everything in sight had to be tied to it again, which held up five frames in a row. */ const next = this.pmrem.fromScene(this.scene, 0, 0.1, 10, { renderTarget: this.target as never }); if (next !== this.target) { this.target = next; setSkyMap(next.texture); }
  }
  dispose(): void { if (this.target) { dropSkyMap(this.target.texture); this.target.dispose(); this.target = null; } this.pmrem.dispose(); this.box.geometry.dispose(); (this.box.material as MeshBasicNodeMaterial).dispose(); /* each keeps a picture of cloud noise */ this.model.dispose(); this.forLight.dispose(); }
}

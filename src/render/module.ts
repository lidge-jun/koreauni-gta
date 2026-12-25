import { AgXToneMapping, BoxGeometry, DirectionalLight, GPUTimer, Mesh, MeshStandardNodeMaterial, NoBlending, NodeMaterial, PCFShadowMap, RenderTarget, StaticDrawUsage, Vector2, WebGPURenderer } from 'three/webgpu';
import type { BufferAttribute, InstancedBufferGeometry, Object3D, PerspectiveCamera, Scene } from 'three/webgpu';
import { exp, float, mix, positionWorld, cameraPosition, vec3, vec4, dot, pow, max, fog } from 'three/tsl';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { ClusteredLighting } from 'three/addons/lighting/ClusteredLighting.js';
import type { GameModule, Services } from '../contracts/loop.ts';
import type { ErrorLog } from '../app/errors.ts';
import { Ahead } from './ahead.ts';
import { AmbientNode } from './ambient.ts';
import { Baked, signature } from './baked.ts';
import { FIRST_DRAWS_MS, HIDDEN_AT_ONCE, HIDDEN_DRAWS_MS, LOADING_AT_ONCE, LOADING_DRAWS_MS, NEW_AT_ONCE, Shaders } from './compile.ts';
import { Curtain } from './curtain.ts';
import { collectDeferredDetailMeshes, DETAIL_WARMUP_BUDGET_MS, DETAIL_WARMUP_MAX_FRAMES, DetailWarmup, isDeferredDetailMesh, isDeferredDetailRoot } from './detail_warmup.ts';
import { Halo } from './halo.ts';
import { Lamps } from './lamps.ts';
import { loadScans } from './materials/scans.ts';
import { nextFrame, refreshAll } from './materials/still.ts';
import { setScans } from './materials/street.ts';
import { buildPipeline } from './pipeline.ts';
import type { Pipeline } from './pipeline.ts';
import { effectsOf, resolutionOf } from './quality.ts';
import { trackCamera } from './screen.ts';
import { Swaps } from './swap.ts';
import { Signs } from './signs.ts';
import { pace, renewSending, Sending } from './send.ts';
import type { Buffers } from './send.ts';
import { setWeights, Sky, skyState } from './sky.ts';
import { U } from './uniforms.ts';
import { OPEN_LEVELS, setOpenness } from './volumes.ts';
import { dropLight, Rain } from './weather.ts';

export { createMaterials } from './materials/port.ts';
export { collectDeferredDetailMeshes, DETAIL_WARMUP_BUDGET_MS, DETAIL_WARMUP_MAX_FRAMES, DetailWarmup, isDeferredDetailMesh, isDeferredDetailRoot };
export class NoWebGpuError extends Error {}
declare global { interface Window { /** Present only with ?test=1, for the light baker and reviews. */ __render?: { scene: Scene; /** rain and halos */ air: Scene; renderer: WebGPURenderer; sun: DirectionalLight; uniforms: typeof U; environment: Services['environment']; sheets(m: Mesh): unknown[]; signature: typeof signature; baked(): { pending: number; stale: string[] }; /** shaders: being compiled, asked for since the start, compiled while the picture waited. curtain: the picture is still hidden */ shaders(): { pending: number; requested: number; hurried: readonly string[]; curtain: boolean; /** first draws put off to a later frame, the longest time they took in one frame, and models waiting behind others */ putOff: number; longest: number; swaps: number; /** kinds of cars and people whose shaders are still to be written, null before that has begun */ ahead: number | null } } } }

const pct = (a: number[], p: number): number => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * p))] ?? 0; };
/** A shaft of light needs one finished shadow map; the widest cascade covers the most air. */
interface CascadeLight { shadow: { autoUpdate: boolean; needsUpdate: boolean }; isDirectionalLight?: boolean }
/** The nearest cascade is drawn every frame, the others less often. Each map is read with the matrix it was drawn with, so nothing slides. */
const CASCADE_PERIOD = [1, 2, 4];
/**
 * Frames after which a still-pending shader falls back to synchronous compilation. The driver is at work on it already, so doing it again on the
 * spot only stops the picture: this is for an answer that never comes. Streets and buildings keep their old version meanwhile.
 */
const LATE = 1200;
/** Seconds in which the picture comes back from behind the curtain. */
const FADE_IN_S = 0.35;
/** What the city says about the streets around the camera, see CityStats. */
interface Around { near?: boolean; cuts?: number }
/** Time in ms a window has to keep its size before the picture is built anew for it. */
const STILL = 300;
/** Metres on the ground within which positioned landmarks compile behind the initial loading curtain. Farther models warm incrementally once the title screen is visible, except buildings near cityNext (saved spot or intro landing). */
export const STARTUP_NEAR_RADIUS = 220;
const EXTRA_NEAR_RADIUS = 150;

/** Temporarily hides positioned non-city scene roots beyond radius and origin-rooted Wave 4 detail meshes (campus_arch_detail + landmark_craft shop/plaza) while behind the initial loading curtain; caller restores visibility after rendering. */
export function deferFarObjects(scene: Pick<Scene, 'children'>, eye: { x: number; z: number }, radius = STARTUP_NEAR_RADIUS, extra?: { x: number; z: number } | null): Object3D[] {
  const limitSq = radius * radius, extraLimitSq = EXTRA_NEAR_RADIUS * EXTRA_NEAR_RADIUS, hidden: Object3D[] = [];
  for (const o of scene.children) {
    if (!o.visible || o.name === 'city' || (o as { isLight?: boolean }).isLight) continue;
    if (o.position.lengthSq() === 0) {
      if (!isDeferredDetailRoot(o)) continue;
      o.traverse((c) => {
        if (c.visible && isDeferredDetailMesh(o, c)) { c.visible = false; hidden.push(c); }
      });
      continue;
    }
    const dx = o.position.x - eye.x, dz = o.position.z - eye.z;
    if (dx * dx + dz * dz <= limitSq) continue;
    if (extra) {
      const ex = o.position.x - extra.x, ez = o.position.z - extra.z;
      if (ex * ex + ez * ez <= extraLimitSq) continue;
    }
    o.visible = false; hidden.push(o);
  }
  return hidden;
}

/** Temporarily disables frustum culling on visible positioned buildings near extra (e.g. intro landing LG-POSCO outside the south title camera frustum) during covered startup warmup so their shaders compile before the curtain lifts. */
export function uncullNear(scene: Pick<Scene, 'children'>, extra: { x: number; z: number } | null | undefined, radius = EXTRA_NEAR_RADIUS): Object3D[] {
  if (!extra) return [];
  const limitSq = radius * radius, restored: Object3D[] = [];
  for (const o of scene.children) {
    if (!o.visible || o.name === 'city' || (o as { isLight?: boolean }).isLight || o.position.lengthSq() === 0) continue;
    const dx = o.position.x - extra.x, dz = o.position.z - extra.z;
    if (dx * dx + dz * dz > limitSq) continue;
    o.traverse((c) => {
      if ((c as { isMesh?: boolean }).isMesh && c.frustumCulled) { c.frustumCulled = false; restored.push(c); }
    });
  }
  return restored;
}

/** WebGPU picture of the game: sky, sun, lamps, weather, materials and post-processing. Same interface as the first renderer. */
export async function createRenderer(canvas: HTMLCanvasElement, errors: ErrorLog, test: boolean) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter || adapter.info.isFallbackAdapter) throw new NoWebGpuError(adapter ? 'software adapter only' : 'no WebGPU adapter');
  // Street materials read up to 20 pictures. The sampler limit of 16 cannot be raised on current browsers, see 004_render_lab.md.
  const wanted = 24; if (adapter.limits.maxSampledTexturesPerShaderStage < wanted) throw new NoWebGpuError(`the graphics card offers ${adapter.limits.maxSampledTexturesPerShaderStage} textures per shader, ${wanted} are needed`);
  const renderer = new WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance', requiredLimits: { maxSampledTexturesPerShaderStage: wanted } });
  renderer.lighting = new ClusteredLighting(256, 32, 24, 48);
  renderer.onDeviceLost = (info: unknown) => { errors.add('gpu', JSON.stringify(info), 'device lost'); };
  await renderer.init();
  (renderer.backend as unknown as { device?: GPUDevice }).device?.addEventListener('uncapturederror', (e) => { errors.add('gpu', (e as GPUUncapturedErrorEvent).error.message); });
  renderer.toneMapping = AgXToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap; renderer.info.autoReset = false;
  const counts = { drawCalls: 0, triangles: 0 }, cpu: number[] = [], gpu: number[] = [], timer = test ? new GPUTimer(renderer) : null; let resolving = false, frameStart = 0;

  let waiting = (): number => 0, closed = (): boolean => true;
  const createModule = (s: Services): GameModule => {
    const camera: PerspectiveCamera = s.camera, sun = new DirectionalLight(0xffffff, 1), sky = new Sky(renderer), rain = new Rain(dropLight); let baked: Baked | null = null, lamps: Lamps, halo: Halo | null = null, csm: CSMShadowNode | null = null, pipeline: Pipeline | null = null, drawn = 0, effects = effectsOf(s.quality.current), w = 0, h = 0, ratio = 0, shown = 0, scale = 1, off = (): void => {};
    const signs = new Signs(), known = new WeakSet<object>(), calm = new WeakSet<object>();
    let arrived = false, turning = 0, cuts = 0;
    const around = (): Around | undefined => s.scene.userData.cityStats as Around | undefined, hidden = (): boolean => pace.covered || !curtain.open;
    /** What one frame may spend on things that are drawn for the first time. There is always a limit: the game answers to the keys before the last street is there. */
    const limit = (): void => { shaders.budget = pace.covered ? LOADING_DRAWS_MS : hidden() ? HIDDEN_DRAWS_MS : FIRST_DRAWS_MS; shaders.atOnce = pace.covered ? LOADING_AT_ONCE : hidden() ? HIDDEN_AT_ONCE : NEW_AT_ONCE; };
    /**
     * Newly streamed streets, landmarks and interiors compile beside the game so walking into a building never freezes the picture for hundreds
     * of milliseconds. Only meshes that have somehow waited longer than LATE fall back to synchronous compilation. What three.js itself has to do
     * for them is spread over the frames, and a building keeps its old model until the new one is complete.
     */
    const shaders: Shaders = new Shaders(renderer, (o, g, waited) => {
      if (!curtain.open || !arrived || g.drawRange.count <= 3 || (o.name === 'cover' && (g as InstancedBufferGeometry).instanceCount <= 3)) return false;
      return waited > LATE;
    });
    const curtain = new Curtain({ pending: () => shaders.pending, corePending: () => (around()?.near === false || pace.covered ? shaders.pending : 0), settled: () => shaders.settled(), restart: () => { pipeline?.restart(); }, show: (visible) => { if (!visible && curtain.jumped) return; canvas.style.transition = visible && !test ? 'opacity ' + FADE_IN_S + 's' : ''; canvas.style.opacity = visible ? '' : '0'; }, around: () => (around()?.near ?? true) && (curtain.jumped || shaders.waiting === 0) });
    const buffers = renderer as unknown as Buffers, swaps = new Swaps((meshes) => shaders.rehearse(meshes), (meshes) => { const all = new Sending(meshes.map((m) => (m as Mesh).geometry)); return { step: (everything) => all.step(buffers, everything), drop: () => { all.drop(buffers); } }; });
    const detailWarmup = new DetailWarmup((meshes) => shaders.rehearse(meshes));
    const ahead = new Ahead((meshes) => shaders.rehearse(meshes));
    waiting = () => (pace.covered
      ? shaders.pending + shaders.waiting + (curtain.open ? 0 : 1)
      : shaders.pending + shaders.waiting + swaps.busy + (baked?.pending ?? 0) + (curtain.open ? 0 : 1));
    closed = () => !curtain.open || around()?.near === false;
    const stage = (): void => { renewSending(hidden()); shaders.drawn(); arrived ||= drawn > 30 && (around()?.near ?? true); curtain.drawn(performance.now()); limit(); };
    /** three.js sends a buffer marked dynamic again for every draw, changed or not: 6 MB a frame for the distant town. Its owner raises the version after each change, which is enough. */
    const quiet = (m: Object3D): void => { const g = (m as Mesh).geometry as Mesh['geometry'] | undefined; if (!g || calm.has(g)) return; calm.add(g); for (const a of [g.index, ...Object.values(g.attributes)]) if (a && 'setUsage' in a) (a as BufferAttribute).setUsage(StaticDrawUsage); };
    /** Streets never move once built, which spares their materials most of the work per draw. Instanced props follow the viewer and stay out. */
    const settle = (city: Object3D | undefined): void => { for (const g of city?.children ?? []) { if ((g as Mesh).isMesh) quiet(g); if (!g.name.startsWith('city ') || known.has(g)) continue; known.add(g); for (const m of g.children) { quiet(m); if (m.name === 'sign') signs.dress(m as Mesh); if (m.name !== 'cover' && m.name !== 'glassClear') m.static = true; } } };
    /**
     * three.js makes a material of its own for the shadow map of every cascade. All of them are plain black, but each had its shaders written anew,
     * so everything that throws a shadow cost three shaders with the same text. One material for all cascades does the same.
     */
    let shade: NodeMaterial | null = null;
    const oneShade = (node: CSMShadowNode): void => {
      const mine = shade = new NodeMaterial(); mine.colorNode = vec4(0, 0, 0, 1) as never; (mine as unknown as { isShadowPassMaterial: boolean }).isShadowPassMaterial = true; mine.name = 'ShadowMaterial'; mine.blending = NoBlending; mine.fog = false;
      const inner = node as unknown as { _init(b: unknown): void; _shadowNodes: { getShadowMaterial(): NodeMaterial }[] }, init = inner._init.bind(node); inner._init = (b) => { init(b); for (const n of inner._shadowNodes) n.getShadowMaterial = () => mine; };
    };
    const setShadows = (): void => {
      refreshAll(); shade?.dispose();
      const q = s.quality.current; sun.castShadow = q.shadowCascades > 0; sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize); sun.shadow.bias = -0.00025; sun.shadow.normalBias = 0.025;
      // three.js keeps the shadow maps of the cascades when it frees them.
      if (csm) { for (const n of (csm as unknown as { _shadowNodes: { dispose(): void }[] })._shadowNodes) n.dispose(); csm.dispose(); }
      // three.js asks a light for its cascades only once. After this it asks again, or the sun would keep the old ones: far shadows stand still and there are no shafts.
      sun.dispose();
      csm = new CSMShadowNode(sun, { cascades: Math.max(1, q.shadowCascades), maxFar: q.shadowDistance, mode: 'practical', lightMargin: 120 }); oneShade(csm); csm.fade = true; (sun.shadow as unknown as { shadowNode: CSMShadowNode }).shadowNode = csm;
    };
    const light = (dt: number): void => {
      const e = s.environment, d = e.sunDirection, k = skyState(d.y, e.night, e.rain);
      U.time.value += dt; U.wet.value = e.wetness; U.rain.value = e.rain; U.night.value = e.night; U.bounce.value.copy(k.bounce); U.fill.value.copy(k.fill); U.fogColour.value.copy(k.fog); U.fogDensity.value = k.fogDensity; U.sets.value.copy(setWeights(e.clockMinutes, d.y, e.night)); U.fogSun.value = k.fromSun ? Math.max(0, 1 - d.y / 0.45) * (1 - e.rain) * (1 - e.night) : 0;
      // The moon stands high on the other side, so shadows never swing through the ground.
      U.sunDir.value.set(k.fromSun ? d.x : -d.x * 0.5, k.fromSun ? Math.max(0.03, d.y) : 0.8, k.fromSun ? d.z : -d.z * 0.5).normalize(); sun.position.copy(U.sunDir.value).multiplyScalar(200).add(camera.position); sun.target.position.copy(camera.position); sun.target.updateMatrixWorld();
      const peak = Math.max(k.sun.r, k.sun.g, k.sun.b, 1e-5); sun.color.copy(k.sun).multiplyScalar(1 / peak); sun.intensity = peak; U.sunColour.value.copy(k.sun); renderer.toneMappingExposure = k.exposure; U.sky.value = k.sky; sky.update(e); rain.amount = e.rain;
    };
    const rebuild = (): void => {
      // The small render below has to be complete at once.
      shaders.budget = Infinity; effects = effectsOf(s.quality.current, scale); curtain.close(); baked?.forget(); pipeline?.dispose(); halo?.dispose(); halo = new Halo(rain.scene, effects.halos); U.micro.value = effects.micro; let shaft: DirectionalLight | null = null;
      if (effects.shafts && csm) {
        // Shafts sample a cascade's shadow map, which exists only after a first small render. One small box in the light is enough for that.
        const probe = new RenderTarget(32, 32), box = new Mesh(new BoxGeometry(), new MeshStandardNodeMaterial()), rest = s.scene.children.filter((o) => o.visible && o !== sun && o !== sun.target); box.receiveShadow = true; box.frustumCulled = false; for (const o of rest) o.visible = false; s.scene.add(box);
        renderer.setRenderTarget(probe); renderer.render(s.scene, camera); renderer.setRenderTarget(null); box.removeFromParent(); for (const o of rest) o.visible = true; box.geometry.dispose(); box.material.dispose(); probe.dispose();
        const l = (csm as unknown as { lights: CascadeLight[] }).lights.at(-1); if (l) { l.isDirectionalLight = true; shaft = l as unknown as DirectionalLight; }
      }
      pipeline = buildPipeline({ renderer, scene: s.scene, camera, rain, halo, sun, effects, shaftLight: shaft }); w = 0; refreshAll(); limit();
    };
    const resize = (): void => {
      const cw = canvas.clientWidth || innerWidth, ch = canvas.clientHeight || innerHeight, q = s.quality.current; const same = cw === w && ch === h && devicePixelRatio === shown; if (same && pipeline && !turning) return; ({ ratio, scale } = resolutionOf(q, cw, ch, devicePixelRatio));
      // A window that grows past the budget changes the kind of temporal pass, which hides the picture for a moment. While it is being dragged the old kind goes on.
      if (!pipeline) rebuild(); else if (effectsOf(q, scale).antialias === effects.antialias) turning = 0; else { const now = performance.now(); if (!turning || !same) turning = now; if (now - turning < STILL) { if (effects.antialias === 'traa') scale = 1; } else { turning = 0; rebuild(); } }
      w = cw; h = ch; shown = devicePixelRatio; renderer.setPixelRatio(ratio); renderer.setSize(cw, ch, false); camera.aspect = cw / ch; camera.updateProjectionMatrix(); csm?.updateFrustums();
      const px = renderer.getDrawingBufferSize(new Vector2()); pipeline?.resize(px.x, px.y, scale); refreshAll();
    };
    const draw = (frameDt: number): void => {
      const at = around(); if (at?.cuts !== undefined && at.cuts !== cuts) { cuts = at.cuts; if (at.near === false) curtain.cover(); }
      nextFrame(); light(frameDt); resize(); limit();
      const town = s.scene.getObjectByName('city'), city = town?.children.filter((o) => o.name.startsWith('city ')) ?? []; settle(town);
      if (!hidden()) baked?.update(city, camera.position, frameDt);
      lamps.update(city, (g) => baked?.isBaked(g) ?? false, camera, U.night.value, frameDt); halo?.update(city, camera, U.night.value, U.rain.value); trackCamera(camera);
      drawn++; (csm as unknown as { lights: CascadeLight[] } | null)?.lights.forEach((l, i) => { const every = CASCADE_PERIOD[i] ?? 4; l.shadow.autoUpdate = every === 1; if (drawn < 8 || (drawn + i) % every === 0) l.shadow.needsUpdate = true; });
      const timed = timer !== null && !resolving; renderer.info.reset();
      const cityNext = s.scene.userData.cityNext as { x: number; z: number } | undefined;
      const deferred = pace.covered ? deferFarObjects(s.scene, camera.position, STARTUP_NEAR_RADIUS, cityNext ?? null) : null;
      const unculled = pace.covered ? uncullNear(s.scene, cityNext) : null;
      swaps.before(s.scene, (curtain.open || curtain.jumped) && arrived);
      const busyShaders = shaders.waiting > 0 || shaders.pending > NEW_AT_ONCE;
      detailWarmup.before(s.scene, { hidden: hidden(), spentMs: performance.now() - frameStart, budgetMs: FIRST_DRAWS_MS, busy: !(around()?.near ?? true) || swaps.busy > 0 || busyShaders });
      if (!hidden() && (around()?.near ?? true) && swaps.busy === 0) ahead.before(s.scene, { spentMs: performance.now() - frameStart, budgetMs: FIRST_DRAWS_MS, busy: detailWarmup.active || busyShaders });
      if (timed) timer.begin();
      // Nothing moves while a frame is drawn, but three.js works out where everything is again for each picture of the town.
      try { s.scene.updateMatrixWorld(); s.scene.matrixWorldAutoUpdate = false; pipeline!.render(); }
      finally {
        s.scene.matrixWorldAutoUpdate = true; if (unculled) for (const o of unculled) o.frustumCulled = true; ahead.after(); detailWarmup.after(); if (deferred) for (const o of deferred) o.visible = true; swaps.after(); stage();
        if (timed) { resolving = true; timer.end().then((t) => { if (t && t.delta > 0) gpu.push(t.delta); }).catch((e: unknown) => { errors.add('gpu', e); }).finally(() => { resolving = false; }); }
      }
      counts.drawCalls = renderer.info.render.drawCalls; counts.triangles = renderer.info.render.triangles; if (!test) return; cpu.push(performance.now() - frameStart); if (cpu.length > 4000) cpu.splice(0, 2000);
    };
    return {
      name: 'renderer',
      async init() {
        const [scans, open] = await Promise.all([loadScans(s.assets), s.assets.load<ArrayBuffer>('env.openness')]); setScans(scans.albedo, scans.detail);
        const v = new DataView(open), [nx, nz, levels] = [4, 8, 12].map((o) => v.getUint32(o, true)); if (v.getUint32(0, true) !== 0x31594b53 || levels !== OPEN_LEVELS.length) throw new Error('openness.bin has an unknown layout'); const t = s.world.terrain;
        setOpenness(new Uint8Array(open, 32), nx, nz, v.getFloat32(16, true), v.getFloat32(20, true), v.getFloat32(24, true), t.h, t.nx, t.nz);
        light(0);
        // The picture of the sky is drawn once and then kept, so it is drawn again until no part of it was left out.
        for (let i = 0; ; i++) { const before = shaders.requested; sky.update(s.environment, true); if (shaders.requested === before) break; if (i > 8) throw new Error('the picture of the sky never settled'); await shaders.settled(); }
        if (s.assets.has('env.baked.index')) baked = await Baked.load(s.assets, (m) => { errors.add('gpu', m, 'baked light'); }, (mesh, material) => shaders.warm(mesh, material)); s.scene.environmentNode = new AmbientNode() as never; (s.scene as unknown as { backgroundNode: unknown }).backgroundNode = sky.background;
        const away = positionWorld.sub(cameraPosition), far = away.length(), dir = away.div(far), glow = pow(max(dot(dir, U.sunDir), 0), 6).mul(U.fogSun), low = mix(float(1), float(0.45), positionWorld.y.sub(20).div(80).clamp(0, 1));
        (s.scene as unknown as { fogNode: unknown }).fogNode = fog(mix(vec3(U.fogColour), vec3(U.sunColour).mul(0.3), glow.mul(0.6)) as never, exp(far.mul(U.fogDensity).mul(low).negate()).oneMinus() as never);
        if (test) window.__render = { scene: s.scene, air: rain.scene, renderer, sun, uniforms: U, environment: s.environment, signature, baked: () => ({ pending: baked?.pending ?? 0, stale: [...(baked?.stale ?? [])] }), shaders: () => ({ pending: shaders.pending, requested: shaders.requested, hurried: shaders.hurried, curtain: !curtain.open, putOff: shaders.putOff, longest: shaders.longest, swaps: swaps.busy, ahead: ahead.left }), sheets: (m) => { const found: unknown[] = []; const c = (m.material as unknown as { colorNode?: { traverse(f: (n: { isTextureNode?: boolean; value?: { image?: unknown } }) => void): void } }).colorNode; c?.traverse((n) => { if (n.isTextureNode && n.value?.image && !(n.value as { isDataTexture?: boolean }).isDataTexture) found.push(n.value.image); }); return found; } };
        s.scene.add(sun, sun.target); setShadows(); lamps = new Lamps(s.scene, effects.lamps); off = s.quality.onChange(() => { setShadows(); lamps.dispose(); lamps = new Lamps(s.scene, effectsOf(s.quality.current).lamps); scale = resolutionOf(s.quality.current, canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight, devicePixelRatio).scale; rebuild(); });
        // The first frames write and compile core starting-view shaders; far landmarks and vehicle variants warm on idle frames once the title is up.
        frameStart = performance.now(); for (let i = 0; i < 3; i++) { const before = shaders.requested; draw(0); await shaders.settled(); if (i >= 1 && shaders.requested === before && shaders.waiting === 0) break; } cpu.length = gpu.length = 0;
      },
      frame: { camera() { frameStart = performance.now(); }, render({ frameDt }) { draw(frameDt); } },
      dispose() { shade?.dispose(); off(); pipeline?.dispose(); lamps.dispose(); halo?.dispose(); baked?.dispose(); signs.dispose(); rain.dispose(); sky.dispose(); renderer.dispose(); },
    };
  };
  return {
    renderer, createModule, /** things around the player whose shaders are still missing */ waiting: (): number => waiting(), /** there is no picture of the place yet: it is behind its curtain, or streets around the player are missing */ hidden: (): boolean => closed(), resetPerf(): void { cpu.length = 0; gpu.length = 0; },
    perf: () => ({ frames: cpu.length, cpuP50: pct(cpu, 0.5), cpuP95: pct(cpu, 0.95), cpuP99: pct(cpu, 0.99), gpuP50: gpu.length ? pct(gpu, 0.5) : null, gpuP95: gpu.length ? pct(gpu, 0.95) : null, ...counts }),
  };
}

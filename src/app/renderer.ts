import { AgXToneMapping, Color, DirectionalLight, FogExp2, GPUTimer, HemisphereLight, PMREMGenerator, RenderPipeline, Scene, WebGPURenderer } from 'three/webgpu';
import type { PerspectiveCamera, RenderTarget } from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import type { GameModule, Services } from '../contracts/loop.ts';
import type { ErrorLog } from './errors.ts';

export class NoWebGpuError extends Error {}

/** Daylight balance. Sky light is far brighter than its share on a street, so it is scaled down to leave contrast to the sun. */
const LOOK = { sun: 6, sky: 0.14, exposure: 0.72, clouds: 0.2, bloom: 0.05, bloomFrom: 1.5, bloomMost: 6 };

/** First renderer: sun with cascaded shadows, sky light, bloom. src/render takes over in the rendering phase. */
export async function createRenderer(canvas: HTMLCanvasElement, errors: ErrorLog, test: boolean) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter || adapter.info.isFallbackAdapter) throw new NoWebGpuError(adapter ? 'software adapter only' : 'no WebGPU adapter');
  const renderer = new WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.onDeviceLost = (info: unknown) => { errors.add('gpu', JSON.stringify(info), 'device lost'); };
  await renderer.init();
  (renderer.backend as unknown as { device?: GPUDevice }).device?.addEventListener('uncapturederror', (e) => { errors.add('gpu', (e as GPUUncapturedErrorEvent).error.message); });
  renderer.toneMapping = AgXToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.info.autoReset = false;
  const counts = { drawCalls: 0, triangles: 0 };
  const cpu: number[] = [], gpu: number[] = [];
  const timer = test ? new GPUTimer(renderer) : null;
  let resolving = false, frameStart = 0;

  const createModule = (s: Services): GameModule => {
    const sun = new DirectionalLight(0xffffff, 4), fill = new HemisphereLight(0xbfd4ff, 0x6b5d4b, 0.25);
    const sky = new SkyMesh(), skyScene = new Scene(), pmrem = new PMREMGenerator(renderer);
    const camera: PerspectiveCamera = s.camera;
    let csm: CSMShadowNode | null = null, pipeline: RenderPipeline | null = null, envTarget: RenderTarget | null = null, envClock = -999, w = 0, h = 0;
    const warm = new Color(0xffa45c), white = new Color(0xfff4e2), moon = new Color(0x8fa8d8);
    const resize = (): void => {
      const cw = canvas.clientWidth || innerWidth, ch = canvas.clientHeight || innerHeight, q = s.quality.current;
      if (cw === w && ch === h) return;
      w = cw; h = ch;
      renderer.setPixelRatio(Math.min(devicePixelRatio, q.maxPixelRatio) * q.renderScale);
      renderer.setSize(cw, ch, false);
      camera.aspect = cw / ch; camera.updateProjectionMatrix();
      csm?.updateFrustums();
    };
    const setShadows = (): void => {
      const q = s.quality.current;
      sun.castShadow = q.shadowCascades > 0;
      sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
      sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.04;
      csm = new CSMShadowNode(sun, { cascades: Math.max(1, q.shadowCascades), maxFar: q.shadowDistance, mode: 'practical', lightMargin: 120 });
      (sun.shadow as unknown as { shadowNode: CSMShadowNode }).shadowNode = csm;
    };
    const light = (): void => {
      const d = s.environment.sunDirection, up = d.y, day = Math.min(1, Math.max(0, up / 0.18 + 0.12)), night = s.environment.night;
      // Below the horizon the same light stands in for the moon, from the opposite side.
      const lit = up > -0.03;
      sun.position.set(lit ? d.x : -d.x * 0.5, lit ? Math.max(0.03, up) : 0.8, lit ? d.z : -d.z * 0.5).multiplyScalar(200).add(camera.position);
      sun.target.position.copy(camera.position); sun.target.updateMatrixWorld();
      if (lit) sun.color.copy(warm).lerp(white, Math.min(1, up / 0.45)); else sun.color.copy(moon);
      sun.intensity = lit ? LOOK.sun * day * (1 - s.environment.rain * 0.85) : 0.55;
      fill.intensity = 0.35 + 0.15 * (1 - night);
      renderer.toneMappingExposure = LOOK.exposure + night * (2.4 - LOOK.exposure);
      sky.sunPosition.value.set(d.x, d.y, d.z);
      sky.mieCoefficient.value = 0.005 * (3 + s.environment.rain * 10) / 2; sky.rayleigh.value = 1.4;
      const fog = s.scene.fog as FogExp2;
      fog.density = 0.0009 + s.environment.rain * 0.0035;
      fog.color.setRGB(0.55, 0.62, 0.72).lerp(warm, day * 0.25 * (1 - Math.min(1, up / 0.4))).multiplyScalar(0.03 + 0.8 * (1 - night));
      if (Math.abs(s.environment.clockMinutes - envClock) > 4) {
        envClock = s.environment.clockMinutes;
        skyScene.add(sky);
        const next = pmrem.fromScene(skyScene, 0, 0.1, 5000);
        s.scene.add(sky);
        s.scene.environment = next.texture; s.scene.environmentIntensity = LOOK.sky;
        envTarget?.dispose(); envTarget = next;
      }
    };
    return {
      name: 'renderer',
      async init() {
        sky.scale.setScalar(4500); sky.cloudCoverage.value = LOOK.clouds;
        s.scene.fog = new FogExp2(0x9fb0c4, 0.0009);
        s.scene.add(sky, sun, sun.target, fill);
        setShadows();
        const scenePass = pass(s.scene, camera, { samples: 4 }), colour = scenePass.getTextureNode('output');
        pipeline = new RenderPipeline(renderer, s.quality.current.bloom ? colour.add(bloom(colour.min(LOOK.bloomMost), LOOK.bloom, 0.5, LOOK.bloomFrom)) : colour);
        s.quality.onChange(() => { w = 0; setShadows(); });
      },
      frame: {
        camera() { frameStart = performance.now(); },
        render() {
          resize(); light();
          const timed = timer !== null && !resolving;
          renderer.info.reset();
          if (timed) timer.begin();
          pipeline!.render();
          if (timed) {
            resolving = true;
            timer.end().then((t) => { if (t && t.delta > 0) gpu.push(t.delta); }).catch((e: unknown) => { errors.add('gpu', e); }).finally(() => { resolving = false; });
          }
          counts.drawCalls = renderer.info.render.drawCalls; counts.triangles = renderer.info.render.triangles;
          if (!test) return;
          cpu.push(performance.now() - frameStart);
          if (cpu.length > 4000) cpu.splice(0, 2000);
        },
      },
      dispose() { envTarget?.dispose(); renderer.dispose(); },
    };
  };
  const pct = (a: number[], p: number): number => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * p))] ?? 0; };
  return {
    renderer, createModule,
    resetPerf(): void { cpu.length = 0; gpu.length = 0; },
    perf: () => ({
      frames: cpu.length, cpuP50: pct(cpu, 0.5), cpuP95: pct(cpu, 0.95), cpuP99: pct(cpu, 0.99),
      gpuP50: gpu.length ? pct(gpu, 0.5) : null, gpuP95: gpu.length ? pct(gpu, 0.95) : null,
      ...counts,
    }),
  };
}

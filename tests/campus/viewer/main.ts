import { site as plazaSite } from '../../../src/places/campus/generated/central_plaza.ts';
import { site as hallSite } from '../../../src/places/campus/generated/main_hall.ts';
import { BoxGeometry, Mesh, MeshStandardNodeMaterial, PerspectiveCamera, PlaneGeometry, Scene } from 'three/webgpu';
import type { Object3D } from 'three/webgpu';
import { createAssets } from '../../../src/app/assets.ts';
import { createBasicMaterials } from '../../../src/app/basic_materials.ts';
import { createEnvironment } from '../../../src/app/environment.ts';
import { createErrorLog } from '../../../src/app/errors.ts';
import { QUALITY, createQuality } from '../../../src/app/quality.ts';
import { createRenderer } from '../../../src/app/renderer.ts';
import type { AssetEntry } from '../../../src/contracts/assets.ts';
import type { Services } from '../../../src/contracts/loop.ts';
import { createSurroundings } from '../../../src/places/campus/environment.ts';
import { createCampusMaterials } from '../../../src/places/campus/materials.ts';

export interface Shot { eye: [number, number, number]; look: [number, number, number]; fov: number; up?: [number, number, number]; clock: number; rain: boolean; show: string; /** rooms shown with it */ rooms?: string; /** where the model stands: x, y, z, turn */ at?: [number, number, number, number]; /** diagnosis only */ ambient?: number }
export interface ViewerApi {
  shot(s: Shot): Promise<{ drawCalls: number; triangles: number; image: string }>;
  errors(): readonly { source: string; message: string }[];
}
declare global { interface Window { __viewer?: ViewerApi } }

/**
 * The host's first renderer lights shade almost as strongly as sun at midday. This factor on its sky light gives the
 * clear-sky ratio measured on the grey cards in cards.json. src/render is expected to replace both.
 */
const AMBIENT = 0.12;

/** Shows campus models with the host's renderer. World, physics and other lanes are not here. */
async function start(): Promise<void> {
  const errors = createErrorLog(() => 0);
  errors.attach();
  const canvas = document.querySelector('canvas')!;
  const r = await createRenderer(canvas, errors, true);
  const manifest = await (await fetch('/assets/campus/manifest.json')).json() as { assets: AssetEntry[] };
  const assets = createAssets(manifest.assets, '/');
  assets.detect(r.renderer);
  const env = createEnvironment(), around = createSurroundings(), scene = new Scene(), camera = new PerspectiveCamera(60, 1, 0.1, 6000);
  const services = { scene, camera, environment: env.port, quality: { ...createQuality('high'), current: { ...QUALITY.high, bloom: false } }, materials: createBasicMaterials(), assets: assets.port } as unknown as Services;
  const view = r.createModule(services);
  await view.init();
  const mats = await createCampusMaterials(assets.port, services.materials, around);
  const ground = new Mesh(new PlaneGeometry(400, 400).rotateX(-Math.PI / 2), services.materials.variant('stonePaving', { colour: 0x8d877c }));
  ground.receiveShadow = true;
  // The survey puts the ground behind the main hall one metre above the front. Building frame: d runs to the rear, so z = -d.
  const slope = new PlaneGeometry(400, 400, 400, 400).rotateX(-Math.PI / 2), at = slope.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const d = -at.getZ(i), t = Math.min(1, Math.max(0, (d - 6) / 6)), bed = Math.abs(at.getX(i)) < 38 && d < 12.6;
    at.setY(i, bed ? 0 : t * t * (3 - 2 * t));
  }
  slope.computeVertexNormals();
  const flat = ground.geometry;
  scene.add(ground);
  const parts = new Map<string, Object3D>();
  const card = new Mesh(new BoxGeometry(4, 4, 4).translate(0, 2, 0), new MeshStandardNodeMaterial({ color: 0x777777, roughness: 1 }));
  card.castShadow = card.receiveShadow = true;
  parts.set('card', card);
  const part = async (id: string): Promise<Object3D> => {
    let o = parts.get(id);
    if (!o) {
      await mats.prepare(id, (id.includes('main_hall') ? hallSite : plazaSite).mirror ?? null);
      o = (await assets.port.load<{ scene: Object3D }>(id)).scene;
      if (id.includes('wall_sample')) o.position.y = -0.705;
      o.traverse((c) => { if (c instanceof Mesh) { c.material = mats.resolve((c.material as { name: string }).name, id); c.castShadow = c.receiveShadow = true; } });
      parts.set(id, o);
    }
    return o;
  };
  // The host sets these once per sky update, so a test shot scales them around each frame.
  let ambient = AMBIENT;
  const frame = (): void => { around.update(env.port, 1 / 60); scene.environmentIntensity = 0.75 * ambient;
    for (const p of ['camera', 'render'] as const) view.frame?.[p]?.({ frameDt: 1 / 60, alpha: 1, tick: 0 }); };
  window.__viewer = {
    async shot(s) {
      const o = await part(s.show), rooms = s.rooms ? await part(s.rooms) : null;
      o.traverse((c) => { if (c.name.startsWith('doors')) c.visible = !rooms; });
      for (const q of parts.values()) scene.remove(q);
      scene.add(o);
      if (rooms) scene.add(rooms);
      ground.geometry = s.show.includes('main_hall') ? slope : flat;
      const [px, py, pz, turn] = s.at ?? [0, 0, 0, 0], sin = Math.sin(turn), cos = Math.cos(turn);
      const put = (v: [number, number, number]): [number, number, number] => [px + v[0] * cos + v[2] * sin, py + v[1], pz - v[0] * sin + v[2] * cos];
      for (const q of [o, ground]) { q.position.set(px, py + (q === o && s.show.includes('wall_sample') ? -0.705 : q === ground && s.show.includes('central_plaza') ? -8 : 0), pz); q.rotation.y = turn; }
      ambient = s.ambient ?? AMBIENT;
      env.port.setClock(s.clock);
      env.port.setWeather(s.rain ? 'rain' : 'clear', 0);
      camera.fov = s.fov;
      camera.position.set(...put(s.eye));
      camera.up.set(...(s.up ?? [0, 1, 0]));
      camera.lookAt(...put(s.look));
      camera.updateProjectionMatrix();
      for (let i = 0; i < 12; i++) { frame(); await new Promise((f) => requestAnimationFrame(f)); }
      // Page screenshots cannot see an off-screen WebGPU canvas, so read it before the frame is handed over.
      frame();
      const p = r.perf(), image = canvas.toDataURL('image/png');
      return { drawCalls: p.drawCalls, triangles: p.triangles, image };
    },
    errors: () => errors.list,
  };
}
start().catch((e: unknown) => { document.title = 'failed'; console.error(e); });

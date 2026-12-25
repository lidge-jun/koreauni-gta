/** A test street in the browser: the module, the game's physics, and the trees, lamps and materials of src/city. The scans of the ground are plain grey, because the asset files are not part of this repository. */
import { AmbientLight, BoxGeometry, BufferAttribute, BufferGeometry, Color, DataArrayTexture, DataTexture, DirectionalLight, FloatType, Group, HemisphereLight, Mesh, MeshStandardMaterial, PlaneGeometry, PMREMGenerator, RenderTarget, RGBAFormat, Scene as World, WebGPURenderer } from 'three/webgpu';
import type { Scene } from 'three/webgpu';
import type { AssetPort } from '../../../src/contracts/assets.ts';
import { Builder, standFrame } from '../../../src/city/core/geo.ts';
import type { PartData } from '../../../src/city/core/geo.ts';
import { merge } from '../../../src/city/core/merge.ts';
import type { Out } from '../../../src/city/buildings/parts.ts';
import { CityMaterials } from '../../../src/city/materials.ts';
import * as cityMaterials from '../../../src/city/materials.ts';
import { Instances } from '../../../src/city/props/instances.ts';
import type { Shape } from '../../../src/city/props/instances.ts';
import { buildProto } from '../../../src/city/props/protos.ts';
import { bollard, litterBin } from '../../../src/city/props/shapes.ts';
import { buildCampusLamp } from '../../../src/city/props/street.ts';
import type { Placements } from '../../../src/city/props/street.ts';
import { SignSheet } from '../../../src/city/signs/sheet.ts';
import { ARCHETYPES } from '../../../src/contracts/archetypes.ts';
import type { ArchetypeKey } from '../../../src/contracts/archetypes.ts';
import type { EntityId } from '../../../src/contracts/entity.ts';
import { createMaterials } from '../../../src/render/materials/port.ts';
import { setSkyMap } from '../../../src/render/ambient.ts';
import { U } from '../../../src/render/uniforms.ts';
import { prop, ride, street, tree } from './support.ts';
import type { Street } from './support.ts';

const view = document.getElementById('view') as HTMLCanvasElement, renderer = new WebGPURenderer({ canvas: document.createElement('canvas'), antialias: true }), problems: string[] = []; await renderer.init(); renderer.setSize(innerWidth, innerHeight, false); renderer.shadowMap.enabled = true;
// A software browser has no swap chain for a canvas, so the picture is drawn beside the page and copied.
view.width = innerWidth; view.height = innerHeight; const target = new RenderTarget(innerWidth * 2, innerHeight * 2, { type: FloatType }), curve = (v: number): number => { const x = v * 0.75, y = Math.min(1, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)); return 255 * (y <= 0.0031308 ? y * 12.92 : 1.055 * y ** (1 / 2.4) - 0.055); };
(renderer.backend as unknown as { device: GPUDevice }).device.addEventListener('uncapturederror', (e) => { problems.push((e as GPUUncapturedErrorEvent).error.message.slice(0, 700)); });
const air = new World(); air.background = new Color(0x9fb6cc); air.add(new HemisphereLight(0xffffff, 0x555555, 1)); setSkyMap(new PMREMGenerator(renderer).fromScene(air as never).texture); U.sky.value = 0.9;
const layers = (v: readonly number[]): DataArrayTexture => { const t = new DataArrayTexture(new Uint8Array(Array.from({ length: 4 * 4 * 40 }, () => v).flat()), 4, 4, 40); t.format = RGBAFormat; t.needsUpdate = true; return t; };
const assets = { load: async (id: string) => (id.includes('albedo') ? layers([168, 168, 168, 128]) : id.includes('detail') ? layers([128, 128, 128, 255]) : (() => { const t = new DataTexture(new Uint8Array([188, 188, 188, 255]), 1, 1); t.needsUpdate = true; return t; })()) } as unknown as AssetPort;
const materials = new CityMaterials(createMaterials()); await materials.load(assets);
function geometryOf(p: PartData): BufferGeometry { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(p.position, 3)); g.setAttribute('normal', new BufferAttribute(p.normal, 4, true)); g.setAttribute('uv', new BufferAttribute(p.uv, 2)); if (p.uv1) g.setAttribute('uv1', new BufferAttribute(p.uv1, 2)); g.setAttribute('aTint', new BufferAttribute(p.tint, 4, true)); g.setAttribute('aWear', new BufferAttribute(p.wear, 4, true)); g.setIndex(new BufferAttribute(p.index, 1)); g.computeBoundingSphere(); return g; }

let g: Street | null = null, crowd: Instances | null = null, sun: DirectionalLight, car: { id: EntityId; mesh: Mesh } | null = null;
const studio = {
  ready: true, problems,
  async stage(o: { trees?: Parameters<typeof tree>[]; props?: Parameters<typeof prop>[]; night?: number; wet?: number; hook?: boolean }): Promise<void> {
    g?.dispose(); crowd?.dispose(); car = null; const white = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true; const sign = materials.sign(white, true), plainSign = materials.sign(white), root = new Group(); root.name = 'city'; const night = o.night ?? 0;
    g = await street({
      trees: (o.trees ?? []).map((a) => tree(...a)), props: (o.props ?? []).map((a) => prop(...a)), hook: false,
      city(scene: Scene, trees, props) {
        const cleared = (cityMaterials as unknown as { CLEARED?: unknown }).CLEARED; if (cleared && o.hook !== false) scene.userData.cityCleared = cleared; scene.add(root);
        crowd = new Instances(root, (n, level): readonly Shape[] => merge(buildProto(n, level as 0)).parts.map((p) => ({ geometry: geometryOf(p), material: p.material === 'sign' ? sign : materials.get(p.material, false, true), triangles: p.index.length / 3 }))); const placed: Placements = {}; for (const t of trees) (placed[t.name] ??= []).push([t.x, t.y, t.z, t.yaw, t.scale, t.seed]); for (const p of props) if (p.kind === 'lampPost') (placed.lampPost ??= []).push([p.x, p.y, p.z, p.yaw, p.scale, 0]); crowd.set('0_0', placed);
        const b = new Builder([0, 0, 0], false), out: Out = { b, sheet: new SignSheet(256, 64), fonts: new Map(), near: true, rich: true, props: {} }; b.groundY = 0; for (const p of props) { if (p.kind === 'bollard') bollard(out, p.x, p.y, p.z); if (p.kind === 'litterBin') litterBin(out, standFrame(p.x, p.y, p.z, p.yaw)); if (p.kind === 'campusLamp') buildCampusLamp(out, { x: p.x, y: p.y, z: p.z, dx: -Math.sin(p.yaw), dz: -Math.cos(p.yaw), height: 9, transformer: false, lit: true }); }
        const chunk = new Group(); chunk.name = 'city 0_0'; chunk.userData.lamps = b.lamps; for (const d of [false, true]) for (const p of merge(b.finish(d)).parts) { const m = new Mesh(geometryOf(p), p.material === 'sign' ? plainSign : materials.get(p.material, false)); m.receiveShadow = m.castShadow = true; m.frustumCulled = false; chunk.add(m); } root.add(chunk);
      },
    });
    const { scene } = g.s; g.env.night = night; g.env.wetness = g.env.rain = o.wet ?? 0; materials.night.value = night; materials.wetness.value = o.wet ?? 0; U.sunColour.value.set(1.6, 1.45, 1.2); U.sky.value = night ? 0.05 : 0.9; scene.background = new Color(night ? 0x0b0f18 : 0xa9c0d6);
    scene.add(new HemisphereLight(0xcfe0f5, 0x6b6558, night ? 0.35 : 1.5), new AmbientLight(0xffffff, night ? 0.06 : 0.25)); sun = new DirectionalLight(night ? 0x8fa8d8 : 0xfff1d8, night ? 0.5 : 3); sun.position.set(14, 24, 12); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 80 }); sun.shadow.bias = -0.0006; scene.add(sun, sun.target);
    const ground = new Mesh(new PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: 0x5d5f61, roughness: 0.95 })); ground.receiveShadow = true; const kerb = new Mesh(new BoxGeometry(5, 0.012, 200), new MeshStandardMaterial({ color: 0xa8a299 })); kerb.position.set(4.6, 0.006, 0); kerb.receiveShadow = true; scene.add(ground, kerb);
  },
  /** The module as the game registers it, with its worker and the real map. Only this proves that the worker loads and answers. */
  async worker(): Promise<Record<string, number>> {
    const [{ createWorld }, { createModule }, data, nav] = await Promise.all([import('../../../src/world/world.ts'), import('../../../src/places/world_impacts/module.ts'), fetch('/data/world.json').then((r) => r.json()), fetch('/data/nav.bin').then((r) => r.arrayBuffer())]), t = performance.now(), m = createModule({ world: createWorld(data, nav), scene: new World(), events: { on: () => () => {} }, camera: g?.s.camera } as never) as ReturnType<typeof import('../../../src/places/world_impacts/index.ts').createWorldImpacts>;
    await m.init(); const n: Record<string, number> = { ms: Math.round(performance.now() - t), trees: 0 }; m.parts!.trunks.around(0, 0, 3000, () => { n.trees!++; }); for (const p of m.parts!.things) n[p.kind] = (n[p.kind] ?? 0) + 1; return n;
  },
  drive(archetype: ArchetypeKey, x: number, z: number, speed: number, yaw = 0): void { const id = g!.car(archetype, x, z, speed, yaw), [l, w, h] = ARCHETYPES[archetype].size, mesh = new Mesh(new BoxGeometry(w, h * 0.55, l).translate(0, h * 0.42, 0), new MeshStandardMaterial({ color: 0x9c2b2b, roughness: 0.35, metalness: 0.3 })), roof = new Mesh(new BoxGeometry(w * 0.84, h * 0.35, l * 0.5).translate(0, h * 0.83, 0), new MeshStandardMaterial({ color: 0x22272c, roughness: 0.2 })); mesh.add(roof); mesh.castShadow = roof.castShadow = true; g!.s.scene.add(mesh); car = { id, mesh }; },
  look(x: number, y: number, z: number, tx: number, ty: number, tz: number): void { const c = g!.s.camera; c.fov = 50; c.aspect = innerWidth / innerHeight; c.position.set(x, y, z); c.lookAt(tx, ty, tz); c.updateProjectionMatrix(); c.updateMatrixWorld(); sun.target.position.set(tx, 0, tz); sun.position.set(tx + 14, 24, tz + 12); sun.target.updateMatrixWorld(); },
  /** The city writes its lists in 'stream', before this module looks at them in 'animate'. */
  run(seconds: number): void { const follow = car ? ride(g!, car.id) : undefined; crowd!.update(g!.s.camera, 1, 90); g!.run(seconds, follow); if (car) { const v = g!.s.entities.get(car.id)!; car.mesh.position.set(v.position.x, v.position.y, v.position.z); car.mesh.rotation.set(v.pitch, v.yaw, v.roll, 'YXZ'); } },
  async draw(): Promise<void> {
    crowd!.update(g!.s.camera, 1, 90); g!.parts.view.frame(0); g!.parts.trees.draw(); renderer.setRenderTarget(target); await renderer.compileAsync(g!.s.scene, g!.s.camera); for (let i = 0; i < 2; i++) renderer.render(g!.s.scene, g!.s.camera);
    // Drawn at twice the size: every point of the picture is the mean of four.
    const px = await renderer.readRenderTargetPixelsAsync(target, 0, 0, target.width, target.height) as Float32Array, ctx = view.getContext('2d')!, W = view.width, H = view.height, out = ctx.createImageData(W, H), wide = px.length / target.height; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const a = y * 2 * wide + x * 8, b = (y * W + x) * 4; for (let k = 0; k < 3; k++) out.data[b + k] = (curve(px[a + k]!) + curve(px[a + k + 4]!) + curve(px[a + k + wide]!) + curve(px[a + k + wide + 4]!)) / 4; out.data[b + 3] = 255; } ctx.putImageData(out, 0, 0); renderer.setRenderTarget(null);
  },
  state(): unknown { return { leaves: g!.parts.fx.leaves.motes.alive, sparks: g!.parts.fx.sparks.motes.alive, drops: g!.parts.fx.drops.motes.alive, broken: g!.parts.broken.active, info: renderer.info.render.drawCalls }; },
};
declare global { interface Window { impactStudio: typeof studio } } window.impactStudio = studio;

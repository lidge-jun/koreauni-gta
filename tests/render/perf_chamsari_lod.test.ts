/** Scanned things of 참살이길, 안암앞, 법후 and the hospital: the fine version is for people on foot, the plain one for cars, and a frame in which nothing changes costs next to nothing. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import type { Services } from '../../src/contracts/loop.ts';
import { createCrowd as createAnam, rangeOf } from '../../src/places/anam_front_district/crowd.ts';
import { KINDS as ANAM, STANDS as ANAM_STANDS } from '../../src/places/anam_front_district/sites.ts';
import type { ThingName } from '../../src/places/anam_front_district/sites.ts';
import { STANDS as BEOPHU_STANDS } from '../../src/places/beophu_district/sites.ts';
import { createStreet, TRIPO as BEOPHU } from '../../src/places/beophu_district/street.ts';
import { createCrowd as createLife, nearOf, NEAR_SLACK } from '../../src/places/chamsari_life/crowd.ts';
import { createModule as createLifeModule } from '../../src/places/chamsari_life/module.ts';
import { KINDS as LIFE, STANDS as LIFE_STANDS } from '../../src/places/chamsari_life/sites.ts';
import type { ModelName } from '../../src/places/chamsari_life/sites.ts';
import { GROUND, KINDS as HOSPITAL_KINDS, PROPS } from '../../src/places/hospital_district/generated/district.ts';
import { createProps, TRIPO as HOSPITAL, TRIPO_GONE, TRIPO_NEAR } from '../../src/places/hospital_district/props.ts';

interface Spot { readonly x: number; readonly z: number }
/** One kind of scanned thing in the running game, whichever district it belongs to. */
interface Kind { readonly name: string; /** file without .lod0 and .lod1 */ readonly file: string; readonly spots: readonly Spot[]; readonly near: number; readonly gone: number }
interface District { readonly kinds: readonly Kind[]; start(s: Services): { update(x: number, z: number): void; dispose(): void } }

/** More frames than any of the four draws a new fine version on top of the plain one. */
const WARM = 50, FAR = 9000;
const at = ({ x, z }: Spot): Matrix4 => new Matrix4().makeTranslation(x, 0, z), seat = { y: 0, riseX: 0, riseZ: 0, base: 0, off: 0 };
const scan = (): MeshStandardNodeMaterial => new MeshStandardNodeMaterial(), drop = (m: MeshStandardNodeMaterial): void => { m.dispose(); };
const scans = (Object.keys(ANAM) as ThingName[]).filter((k) => ANAM[k].style === 'scan');

const DISTRICTS: Readonly<Record<string, District>> = {
  anam_front_district: {
    kinds: scans.map((k) => ({ name: k, file: 'anam_front_district.' + k, spots: ANAM_STANDS.filter((q) => q.model === k), near: rangeOf(k)[0], gone: rangeOf(k)[1] })),
    start(s) {
      const mats = { scan, drop } as unknown as Parameters<typeof createAnam>[1], shared = { street: scan(), pane: scan() }, all = scans.map((k) => createAnam(s, mats, shared, k, ANAM_STANDS.filter((q) => q.model === k).map((q) => ({ q, seat, matrix: at(q) }))));
      return { update(x, z) { for (const c of all) c.update(x, z); }, dispose() { for (const c of all) c.dispose(); } };
    },
  },
  beophu_district: {
    kinds: Object.entries(BEOPHU).map(([k, { asset, near, gone }]) => ({ name: k, file: 'beophu_district.' + asset, spots: BEOPHU_STANDS.filter((q) => q.model === k), near, gone })),
    start: (s) => createStreet(s, { scan, dropScan: drop, street: scan } as unknown as Parameters<typeof createStreet>[1], BEOPHU_STANDS.map((q) => ({ q, seat, matrix: at(q) }))),
  },
  hospital_district: {
    kinds: Object.entries(HOSPITAL).map(([k, name]) => ({ name: k, file: 'hospital_district.tripo.' + name, spots: PROPS.filter((q) => q.kind === k), near: TRIPO_NEAR, gone: TRIPO_GONE })).filter((k) => k.spots.length > 0),
    start: (s) => createProps(s, { scan, dropScan: drop } as unknown as Parameters<typeof createProps>[1], HOSPITAL_KINDS, PROPS, GROUND, null),
  },
  chamsari_life: {
    kinds: (Object.keys(LIFE) as ModelName[]).map((k) => ({ name: k, file: 'chamsari_life.' + k, spots: LIFE_STANDS.filter((q) => q.model === k), near: nearOf(k), gone: LIFE[k].gone })),
    start(s) {
      const mats = { dress: scan, drop } as unknown as Parameters<typeof createLife>[1], all = (Object.keys(LIFE) as ModelName[]).map((k) => createLife(s, mats, k, LIFE_STANDS.filter((q) => q.model === k).map((q) => ({ q, seat, matrix: at(q) }))));
      return { update(x, z) { for (const c of all) c.update(x, z); }, dispose() { for (const c of all) c.dispose(); } };
    },
  },
};

const settle = async (): Promise<void> => { for (let i = 0; i < 6; i++) await new Promise((r) => { setImmediate(r); }); };
function play(d: District) {
  const scene = new Group(), files = new Set(d.kinds.flatMap((k) => [k.file + '.lod0', k.file + '.lod1'])), loads: string[] = [], released: string[] = [];
  // The kits and merged props of the districts are not what this is about and never arrive.
  const load = (id: string): Promise<unknown> => { if (!files.has(id)) return new Promise(() => {}); loads.push(id); const g = new Group(); g.add(new Mesh(new BoxGeometry(), new MeshStandardMaterial())); return Promise.resolve({ scene: g }); };
  const s = { scene, assets: { has: (id: string) => files.has(id), load, release: (id: string) => released.push(id) }, world: { ground: () => ({ y: 0 }), terrainHeight: () => 0 }, quality: { current: { lod0Distance: 160 } }, physics: { addStatic() {}, removeOwner() {} } } as unknown as Services;
  const run = d.start(s), meshes = (): InstancedMesh[] => scene.children.filter((c): c is InstancedMesh => c instanceof InstancedMesh), of = (k: Kind, lod: 0 | 1): InstancedMesh | undefined => meshes().find((m) => m.name === k.file + '.lod' + lod);
  /** Where the shown things of a kind stand, as x and z. */
  const shown = (k: Kind, lod: 0 | 1): string[] => { const m = of(k, lod), out: string[] = [], q = new Matrix4(); if (m?.visible) for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, q); out.push(q.elements[12]!.toFixed(2) + ' ' + q.elements[14]!.toFixed(2)); } return out.sort(); };
  const go = async (x: number, z: number, frames = WARM + 2): Promise<void> => { run.update(x, z); await settle(); for (let i = 0; i < frames; i++) run.update(x, z); };
  return { run, scene, loads, released, meshes, of, shown, go };
}
const key = ({ x, z }: Spot): string => Math.fround(x).toFixed(2) + ' ' + Math.fround(z).toFixed(2), away = (a: Spot, x: number, z: number): number => Math.hypot(a.x - x, a.z - z);
const inside = (k: Kind, x: number, z: number, r: number): string[] => k.spots.filter((q) => away(q, x, z) < r).map(key).sort();

test('the fine version of a scanned thing is shown within 20 m at most, and nothing beyond the end of a lane', () => {
  let kinds = 0;
  for (const [district, { kinds: list }] of Object.entries(DISTRICTS)) for (const k of list) {
    kinds++; assert.ok(k.spots.length > 0, k.file + ' stands nowhere'); assert.ok(k.near >= 14 && k.near <= 20, k.file + ' is fine up to ' + k.near + ' m'); assert.ok(k.gone > k.near * 4, k.file);
    // The last sight of chamsari_life is laid down in its sites.ts.
    if (district !== 'chamsari_life') assert.ok(k.gone >= 85 && k.gone <= 135, k.file + ' is drawn up to ' + k.gone + ' m');
  }
  assert.ok(kinds >= 30, String(kinds)); for (const m of Object.keys(LIFE) as ModelName[]) assert.ok(nearOf(m) >= 16 && nearOf(m) <= 20, m); for (const m of Object.keys(ANAM) as ThingName[]) if (ANAM[m].style === 'kit') assert.deepEqual(rangeOf(m), [ANAM[m].near, ANAM[m].gone], m);
  for (const m of ['flower_pots', 'deck_terrace', 'convex_mirror', 'parcel_locker', 'ice_freezer', 'nopark_drums', 'bike_rack']) assert.ok(BEOPHU[m]!.near >= 16 && BEOPHU[m]!.gone >= 110, m); assert.ok(TRIPO_NEAR >= 16 && TRIPO_GONE >= 110);
});

for (const [name, d] of Object.entries(DISTRICTS)) {
  test(name + ': on foot the fine version, from a car the plain one, and each thing once', async () => {
    const g = play(d);
    for (const k of d.kinds) {
      const q = k.spots[0]!; await g.go(q.x + 2, q.z); assert.ok(g.shown(k, 0).includes(key(q)), k.file + ' is not fine at arm\'s length');
      assert.deepEqual([...g.shown(k, 0), ...g.shown(k, 1)].sort(), inside(k, q.x + 2, q.z, k.gone), k.file); assert.deepEqual(g.shown(k, 0), inside(k, q.x + 2, q.z, k.near), k.file); await g.go(FAR, 0);
    }
    for (const k of d.kinds) {
      const q = k.spots[0]!; let x = q.x; while (k.spots.some((o) => away(o, x, q.z) < 24)) x += 1; if (away(q, x, q.z) >= k.gone) continue;
      await g.go(FAR, 0); await g.go(x, q.z); assert.deepEqual(g.shown(k, 0), [], k.file + ' is fine from ' + away(q, x, q.z).toFixed(0) + ' m'); assert.deepEqual(g.shown(k, 1), inside(k, x, q.z, k.gone), k.file);
    }
    await g.go(FAR, 0); assert.equal(g.meshes().length, 0); assert.deepEqual([...g.released].sort(), [...g.loads].sort()); g.run.dispose();
  });

  test(name + ': nothing is ever gone while its version changes, walking there and back', async () => {
    const g = play(d), k = d.kinds[0]!, q = k.spots[0]!; await g.go(q.x + 60, q.z);
    for (const step of [-0.4, 0.4]) for (let i = 0; i <= 150; i++) { const x = q.x + (step < 0 ? 60 : 0) + step * i; g.run.update(x, q.z); await settle(); const all = [...g.shown(k, 0), ...g.shown(k, 1)]; for (const want of inside(k, x, q.z, k.gone)) assert.ok(all.includes(want), k.file + ' at ' + want + ' is gone, seen from ' + away(q, x, q.z).toFixed(1) + ' m'); }
    g.run.dispose();
  });

  test(name + ': a camera that sways at the border does not switch versions to and fro', async () => {
    const g = play(d), k = d.kinds.find((o) => o.spots.some((a) => o.spots.every((b) => a === b || away(a, b.x, b.z) > 60))) ?? d.kinds[0]!, q = k.spots.find((a) => k.spots.every((b) => a === b || away(a, b.x, b.z) > 60)) ?? k.spots[0]!;
    await g.go(q.x + k.near - 0.5, q.z); const before = g.of(k, 0)!.instanceMatrix.version; for (let i = 0; i < 60; i++) g.run.update(q.x + k.near + (i % 2 ? 1 : -1), q.z); assert.equal(g.of(k, 0)!.instanceMatrix.version, before); assert.ok(g.shown(k, 0).includes(key(q)));
    g.run.update(q.x + k.near + 6, q.z); assert.ok(!g.shown(k, 0).includes(key(q)), 'the fine version stays too long'); g.run.dispose();
  });

  test(name + ': scanned things cast no shadow and never have their own place worked out again', async () => {
    const g = play(d); for (const k of d.kinds) { const q = k.spots[0]!; await g.go(q.x + 2, q.z); for (const lod of [0, 1] as const) { const m = g.of(k, lod)!; assert.ok(m, k.file); assert.equal(m.castShadow, false, m.name); assert.equal(m.receiveShadow, true, m.name); assert.equal(m.matrixAutoUpdate, false, m.name); assert.equal(m.frustumCulled, true, m.name); assert.ok(m.matrixWorld.equals(new Matrix4()), m.name); } } g.run.dispose();
  });

  test(name + ': a frame in which nothing changes sends nothing, asks for nothing and makes no lists', async () => {
    const g = play(d), q = d.kinds[0]!.spots[0]!; await g.go(q.x + 2, q.z); const versions = g.meshes().map((m) => m.instanceMatrix.version), loads = g.loads.length; let made = 0;
    const list = Array.prototype as unknown as Record<string, (...a: unknown[]) => unknown>, promise = Promise.prototype as unknown as Record<string, (...a: unknown[]) => unknown>, undo: (() => void)[] = [];
    const count = (on: Record<string, (...a: unknown[]) => unknown>, n: string): void => { const own = on[n]!; on[n] = function (this: unknown, ...a: unknown[]) { made++; return own.apply(this, a); }; undo.push(() => { on[n] = own; }); };
    for (const n of ['filter', 'map', 'sort', 'join', 'flatMap', 'forEach', 'slice', 'includes']) count(list, n); count(promise, 'then');
    try { for (let i = 0; i < 200; i++) g.run.update(q.x + 2 + (i % 2) * 0.01, q.z); } finally { for (const f of undo) f(); }
    assert.equal(made, 0, made + ' lists or promises in 200 frames'); assert.deepEqual(g.meshes().map((m) => m.instanceMatrix.version), versions); assert.equal(g.loads.length, loads); g.run.dispose();
  });
}

test('the fine version of chamsari_life goes a little later than it comes', () => { assert.ok(NEAR_SLACK >= 2 && NEAR_SLACK <= 5); });

test('the lamps of chamsari_life are looked after at night and until they have gone out, and rest by day', async () => {
  const scene = new Group(), env = { night: 1, wetness: 0 }, q = LIFE_STANDS.find((o) => LIFE[o.model].lamp)!, eye = { x: q.x + 3, y: 0, z: q.z }; let reads = 0;
  const s = { scene, assets: { load: () => new Promise(() => {}), release() {} }, camera: { get position() { reads++; return eye; } }, environment: env, world: { ground: () => ({ y: 0 }), terrainHeight: () => 0 }, physics: { addStatic() {}, removeOwner() {} } } as unknown as Services;
  const m = createLifeModule(s); await m.init(); const ctx = { frameDt: 1 / 60, alpha: 0, tick: 0 }, lit = (): number => { let n = 0; scene.traverse((o) => { if ((o as { isPointLight?: boolean }).isPointLight && (o as unknown as { intensity: number }).intensity > 0) n++; }); return n; }, run = (n: number): number => { reads = 0; for (let i = 0; i < n; i++) m.frame!.animate!(ctx); return reads; };
  run(120); assert.ok(lit() > 0); env.night = 0; run(180); assert.equal(lit(), 0); assert.equal(run(60), 0, 'by day nobody asks where the camera is'); env.night = 1; assert.ok(run(120) > 0); assert.ok(lit() > 0, 'they burn again in the evening'); m.dispose();
});

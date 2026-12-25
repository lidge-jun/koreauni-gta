/** People with a model of their own: who gets which, when they come and go, that nobody disappears in between, and that their bones do what they should. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Group, InstancedMesh, Matrix4, Scene, SkinnedMesh, Vector3 } from 'three/webgpu';
import type { AnimationClip } from 'three/webgpu';
import { Behaviour } from '../../src/actors/agents.ts';
import type { Visual } from '../../src/actors/agents.ts';
import type { Placed } from '../../src/actors/crowd.ts';
import { crowdTime } from '../../src/actors/crowd_material.ts';
import { FADE_S, Frustum } from '../../src/actors/lod.ts';
import { SOURCE, buildMoves } from '../../src/actors/moves.ts';
import type { SourceClips } from '../../src/actors/moves.ts';
import { BODIES, COMES, LEAD, MOST, NpcCast } from '../../src/actors/npc_cast.ts';
import type { Body, House } from '../../src/actors/npc_cast.ts';
import { ROLES, quarters, roleOf, standIn } from '../../src/actors/npc_roles.ts';
import type { Quarter, Role, Who } from '../../src/actors/npc_roles.ts';
import { createPerson, resetPerson } from '../../src/actors/person.ts';
import type { PersonState } from '../../src/actors/person.ts';
import type { Rig } from '../../src/actors/pose.ts';
import { readClip, readRig } from '../../src/actors/rig.ts';
import { AgentFlag } from '../../src/contracts/sim.ts';
import { figure } from '../../src/gameplay/sandbox/sitters.ts';
import { loadGlb } from './load.ts';

interface Glb { json: unknown; read(i: number): ArrayLike<number>; view(i: number): Uint8Array }
const { BONES, BYTES, TRIANGLES, readBody, readGlb } = await import(new URL('../../assets-src/actors/npcs/pack_npcs.mjs', import.meta.url).href) as { BONES: string[]; BYTES: { most: number }; TRIANGLES: number[]; readGlb(b: Buffer): Glb; readBody(g: Glb): unknown };
const root = new URL('../../public/', import.meta.url), [shared, anim] = await Promise.all([loadGlb('core/player.glb'), loadGlb('core/people_animations.glb')]), source = readRig(shared.scene), DT = 1 / 60;
const movesFor = (rig: Rig) => buildMoves(rig, Object.fromEntries(Object.entries(SOURCE).map(([k, n]) => [k, readClip(anim.animations.find((a: AnimationClip) => a.name === n)!, rig, source, n.endsWith('_Loop'))])) as unknown as SourceClips);

// ---- a small stage

interface Someone { v: Visual; p: PersonState; tags: Set<string> | null; /** what take() said last, and how much it had taken over */ alone: boolean; given: number }
let next = 1;
const someone = (key: string, x: number, z: number, more: Partial<Visual> = {}, tags: string[] | null = null): Someone => {
  const seed = (next * 0.61803) % 1, p = createPerson(); resetPerson(p, seed, 0.3);
  return { p, alone: false, given: 0, tags: tags && new Set(tags), v: { id: next++, kind: 2, archetype: 0, key, seed, seed2: 0.3, flags: 0, behaviour: Behaviour.Idle, x, y: 0, z, yaw: 0, pitch: 0, roll: 0, px: x, py: 0, pz: z, pyaw: 0, ppitch: 0, proll: 0, ahead: 0, speed: 0, vx: 0, vz: 0, turn: 0, accel: 0, moved: 0, downedS: 0, fromSim: true, ex: 0, ey: 0, ez: 0, eyaw: 0, age: 1, distance: 0, stamp: 0, slot: -1, level: -1, fade: 1, ...more } as Visual };
};
const wide = Object.assign(new Frustum(), { sees: () => true });
class Play {
  readonly scene = new Scene(); readonly eye = { x: 0, y: 1.6, z: 0 }; readonly quality = { current: { tier: 'high' as keyof typeof MOST } }; readonly people: Someone[] = []; readonly cast: NpcCast; /** false while the renderer still compiles */ drawing = true;
  constructor(has: readonly Role[] = ROLES, broken: readonly Role[] = [], world: House['world'] = {}) {
    const load = async (id: string): Promise<unknown> => { if (broken.includes(id.slice(4) as Role)) throw new Error('404'); return loadGlb('actors/npcs/npc_student_m.glb'); };
    this.cast = new NpcCast({ scene: this.scene, assets: { has: (id: string) => has.includes(id.slice(4) as Role), load } as House['assets'], entities: { get: (id: number) => ({ tags: this.people.find((s) => (s.v.id as number) === id)?.tags ?? new Set() }) } as unknown as House['entities'], world, quality: this.quality as unknown as House['quality'], camera: { position: this.eye } }, source, movesFor);
  }
  add(...l: Someone[]): this { this.people.push(...l); return this; }
  /** What the crowd and then the renderer do in a frame. */
  frame(n = 1, dt = DT): void {
    for (let i = 0; i < n; i++) {
      this.cast.begin(); crowdTime.value += dt;
      for (const s of this.people) { const v = s.v, a: Placed = { state: s.p, key: v.key, seed: v.seed, x: v.x, y: v.y, z: v.z, yaw: v.yaw, pitch: 0, roll: 0, distance: Math.hypot(v.x - this.eye.x, v.y + 0.9 - this.eye.y, v.z - this.eye.z), show: true }; v.age += dt; s.alone = this.cast.take(a, v, 0, dt, wide, { x: 1e3, y: 0, z: 0, speed: 0 }); s.given = this.cast.handover; }
      this.cast.end(); this.draw();
    }
  }
  private draw(): void { const r = { info: { render: { drawCalls: 0 } } }; for (const o of this.scene.children) if (o instanceof SkinnedMesh && o.visible && !o.name.endsWith('shadow')) { const call = (f: unknown): void => { (f as (r: unknown) => void).call(o, r); }; call(o.onBeforeRender); if (this.drawing) r.info.render.drawCalls++; call(o.onAfterRender); } }
  body(s: Someone): Body | null { return (this.cast as unknown as { known: Map<PersonState, { body: Body | null }> }).known.get(s.p)?.body ?? null; }
  get on(): number { return this.people.filter((s) => this.body(s)).length; }
}
const play = async (...a: ConstructorParameters<typeof Play>): Promise<Play> => { const p = new Play(...a); await p.cast.load(); return p; }, /** a frame to notice the distance, two until the body has been drawn, then the dissolve */ FULL = Math.ceil(FADE_S / DT) + 6;
const bone = (b: Body, name: string): Vector3 => new Vector3().setFromMatrixPosition(b.skeleton.bones.find((q) => q.name === 'mixamorig' + name)!.matrixWorld);
const who = (key: string, seed: number, more: Partial<Who> = {}): Who => ({ key, seed, tags: null, vehicle: null, quarter: 'street', wears: null, ...more });
const share = (key: string, quarter: Quarter, role: Role | null): number => { let n = 0; for (let i = 0; i < 1000; i++) if (roleOf(who(key, i / 1000, { quarter })) === role) n++; return n / 1000; };

// ---- who is who

test('the hospital, the campus and the streets of shops are found on the real map', () => {
  const w = JSON.parse(readFileSync(new URL('data/world.json', root), 'utf8')) as { buildings: never[]; areas: never[]; pois: { kind: string; p: [number, number] }[] }, at = quarters({ buildings: w.buildings, areas: w.areas, pois: w.pois.map((p) => ({ kind: p.kind, position: { x: p.p[0], y: 0, z: p.p[1] } })) });
  for (const [name, x, z, want] of [['emergency entrance', -640, 205, 'hospital'], ['medical school', -581, 3, 'hospital'], ['central plaza', -150, -90, 'campus'], ['central library', -14, -311, 'campus'], ['science library', -660, 408, 'campus'], ['Chamsari street', -415, 408, 'shops'], ['block of flats', -908, -111, 'street']] as const) assert.equal(at(x, z), want, name);
  assert.equal(quarters({})(0, 0), 'street', 'a stage without a map');
});
test('doctors and nurses are met at the hospital and nowhere else', () => {
  assert.ok(share('studentB', 'hospital', 'nurse') > 0.5); assert.ok(share('studentA', 'hospital', 'doctor') > 0.4); assert.ok(share('resident', 'hospital', 'nurse') > 0.15);
  for (const q of ['campus', 'shops', 'street'] as const) for (const k of ['studentA', 'studentB', 'resident']) assert.equal(share(k, q, 'doctor') + share(k, q, 'nurse'), 0, k + ' in ' + q);
});
test('the campus has students of both sexes, long down coats and professors', () => {
  assert.ok(share('studentA', 'campus', 'student_m') > 0.5); assert.ok(share('studentB', 'campus', 'student_f') > 0.5); assert.equal(share('studentA', 'campus', 'student_f'), 0); assert.ok(share('studentD', 'campus', 'student_padding') > 0.2); assert.ok(share('resident', 'campus', 'professor') > 0.3); assert.equal(share('resident', 'street', 'professor'), 0);
  assert.equal(roleOf(who('studentA', 0.9, { quarter: 'campus', wears: { top: 'top.padded', quilt: false } })), 'student_padding', 'whoever the crowd dressed in a padded coat keeps one'); assert.equal(roleOf(who('studentA', 0.1, { quarter: 'campus', wears: { top: 'top.varsity', quilt: false } })), 'student_m');
});
test('streets of shops have shopkeepers and couriers, pursuers are guards, and seats decide who sits on them', () => {
  assert.ok(share('resident', 'shops', 'shopkeeper') > 0.2); assert.ok(share('resident', 'shops', 'rider') > 0.15); assert.ok(share('studentA', 'shops', 'rider') > 0.05); assert.equal(share('shopkeeper', 'campus', 'shopkeeper'), 1);
  for (const q of ['hospital', 'campus', 'shops', 'street'] as const) assert.equal(share('assistant', q, 'guard'), 1); assert.equal(roleOf(who('studentA', 0.5, { vehicle: 'scooter' })), 'rider'); assert.equal(roleOf(who('assistant', 0.5, { vehicle: 'patrolCart' })), 'guard'); assert.equal(roleOf(who('resident', 0.5, { vehicle: 'sedan' })), null);
});
test('people of the stories are who their names say, and nobody old, small or made of paper turns into a student', () => {
  const named = (name: string, key = 'resident'): Role | null => roleOf(who(key, 0.4, { tags: new Set(['mission', 'name:' + name]), quarter: 'hospital' }));
  for (const [name, role] of [['간호사 선생님', 'nurse'], ['졸린 의사 선생님', 'doctor'], ['지도교수', 'professor'], ['학과장님', 'professor'], ['구 조교', 'guard'], ['퀵 기사님', 'rider'], ['초보 배달원', 'rider'], ['토스트 사장님', 'shopkeeper'], ['복자 이모', 'shopkeeper'], ['캣맘 할머니', null], ['종이 가게 할머니', null], ['파란 잠옷 아이', null], ['회진 로봇', null], ['종이 호랑이', null]] as const) assert.equal(named(name), role, name);
  assert.equal(named('새내기', 'studentB') === 'nurse', false, 'a freshman at the hospital stays a freshman'); assert.equal(roleOf(who('resident', 0.4, { tags: new Set(['professor']) })), 'professor'); for (let i = 0; i < 50; i++) assert.equal(roleOf(who('resident', i / 50, { quarter: 'campus' })), roleOf(who('resident', i / 50, { quarter: 'campus' })));
});

// ---- the files

test('every file of the manifest is the listed one, small enough, with the same 52 bones and three levels on the same corners', async () => {
  const list = JSON.parse(readFileSync(new URL('assets/actors/npcs/manifest.json', root), 'utf8')) as { id: string; url: string; bytes: number; sha256: string }[]; assert.ok(list.length > 0); assert.ok(list.every((e) => ROLES.includes(e.id.slice(4) as Role)));
  for (const e of list) {
    const bytes = readFileSync(new URL(e.url, root)); assert.equal(bytes.length, e.bytes); assert.equal(createHash('sha256').update(bytes).digest('hex'), e.sha256); assert.ok(bytes.length <= BYTES.most, e.id);
    const file = await loadGlb(e.url.replace(/^assets\//, '')), meshes: SkinnedMesh[] = []; file.scene.traverse((o) => { if (o instanceof SkinnedMesh) meshes.push(o); }); assert.deepEqual(meshes.map((m) => m.name), ['npcnear', 'npcfar', 'npcshadow']); assert.deepEqual(meshes[0]!.skeleton.bones.map((b) => b.name), BONES); assert.equal(file.animations.length, 0);
    meshes.forEach((m, i) => { assert.ok(m.geometry.getAttribute('position') === meshes[0]!.geometry.getAttribute('position'), 'one set of corners'); assert.ok(m.geometry.index!.count / 3 <= TRIANGLES[i]! * 1.5, e.id + ' level ' + i); }); assert.equal(meshes[0]!.geometry.getAttribute('_plain').itemSize, 4);
  }
});
test('files that have not arrived completely, are packed twice or have no skeleton are refused with a reason', () => {
  const good = readFileSync(new URL('assets/actors/npcs/npc_student_m.glb', root)); assert.throws(() => readGlb(good.subarray(0, 9000)), /not arrived completely/); assert.throws(() => readGlb(Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0])), /gzip/);
  assert.throws(() => readBody({ json: { nodes: [{ mesh: 0 }], meshes: [{ primitives: [] }] }, read: () => [], view: () => new Uint8Array() }), /not rigged/); assert.throws(() => readBody({ json: { nodes: [{ mesh: 0, skin: 0 }, { name: 'Hip' }], skins: [{ joints: [1], inverseBindMatrices: 0 }], meshes: [{ primitives: [] }] }, read: () => new Float32Array(16), view: () => new Uint8Array() }), /not the one of Mixamo.*mixamorigHips/s);
});

// ---- coming and going

test('somebody gets a body at 28 m, keeps it up to 31 m and gives it back beyond', async () => {
  const p = await play(), s = someone('studentA', 0, -(COMES + 1)); p.add(s).frame(20); assert.ok(p.body(s) === null, 'too far'); s.v.z = -(COMES - 1); p.frame(FULL); assert.ok(p.body(s)); assert.ok(s.alone);
  s.v.z = -(COMES + LEAD - 0.5); p.frame(60); assert.ok(p.body(s), 'inside the lead'); s.v.z = -(COMES + LEAD + 0.5); p.frame(FULL); assert.ok(p.body(s) === null); assert.equal(s.alone, false);
});
test('walking to and fro across the border changes nothing after the first time', async () => { const p = await play(), s = someone('studentA', 0, -27); p.add(s).frame(FULL); const before = p.cast.stats.changes; for (let i = 0; i < 900; i++) { s.v.z = -(COMES + 0.3 + 2.4 * Math.sin(i / 20)); p.frame(); } assert.equal(p.cast.stats.changes, before); });
test('nobody leaves the crowd before the new body has really been drawn and has dissolved in completely', async () => {
  const p = await play(), s = someone('studentA', 0, -6); p.add(s); p.drawing = false; p.frame(200); assert.ok(p.body(s)); assert.equal(s.alone, false, 'its shader is still being compiled'); assert.equal(p.body(s)!.near.userData.npcSeen, 0);
  p.drawing = true; p.frame(2); assert.equal(s.alone, false); let frames = 0, before = 0; while (!s.alone && frames < 100) { p.frame(); frames++; assert.ok(s.given >= before, 'the crowd gives up pixel by pixel'); assert.equal(p.body(s)!.near.userData.npcSeen, s.given >= 1 ? 2 : s.given, 'both leave out the same pixels'); before = s.given; } assert.ok(frames * DT >= FADE_S * 0.8 && frames * DT < FADE_S + 0.1, frames + ' frames');
  s.v.z = -40; p.frame(); assert.ok(p.body(s)); p.frame(2); assert.equal(s.alone, false, 'the crowd draws again as soon as the body starts to go'); assert.ok(p.body(s)!.near.userData.npcSeen < 1);
});
test('never more than 24 at once, the nearest ones, and nothing is made or thrown away while playing', async () => {
  const p = await play(), keys = ['studentA', 'studentB', 'studentC', 'studentD', 'shopkeeper', 'assistant', 'resident']; for (let i = 0; i < 140; i++) p.add(someone(keys[i % 7]!, ((i * 37) % 60) - 30, ((i * 53) % 60) - 30)); p.frame(400);
  const bodies = [...p.cast.models.values()].flatMap((m) => m.bodies), skeletons = new Set(bodies.map((b) => b.skeleton)), count = p.scene.children.length; assert.equal(p.on, MOST.high); assert.equal(bodies.length, Object.values(BODIES).reduce((a, b) => a + b, 0)); let most = 0;
  for (let i = 0; i < 900; i++) { for (const [k, s] of p.people.entries()) { s.v.x += Math.sin(k + i / 90) * 0.03; s.v.z += Math.cos(k * 1.7 + i / 70) * 0.03; } p.eye.x = Math.sin(i / 120) * 12; p.frame(); most = Math.max(most, p.on); }
  assert.ok(most <= MOST.high, String(most)); assert.ok([...p.cast.models.values()].flatMap((m) => m.bodies).every((b, i) => b === bodies[i])); assert.equal(new Set(bodies.map((b) => b.skeleton)).size, skeletons.size); assert.ok(p.scene.children.length <= count + bodies.length * 3); for (const m of p.cast.models.values()) assert.equal(m.free.length + p.people.filter((s) => p.body(s)?.model === m).length, m.bodies.length, m.role);
  for (let i = 0; i < 600; i++) p.frame(); const far = (s: Someone): number => Math.hypot(s.v.x - p.eye.x, 0.7, s.v.z - p.eye.z), last = Math.max(...p.people.filter((s) => p.body(s)).map(far)), waiting = p.people.filter((s) => !p.body(s) && s.v.key === 'assistant' && ![...p.people].some((o) => o !== s && p.body(o)?.model.role === 'guard' && Math.hypot(o.v.x - s.v.x, o.v.z - s.v.z) < 2)); if (p.cast.models.get('guard')!.free.length > 0) for (const s of waiting) assert.ok(far(s) > last - LEAD - 0.01, far(s) + ' waits while somebody at ' + last + ' is on');
});
test('a place changes hands only for somebody at least 3 m nearer', async () => {
  const p = await play(), guards = Array.from({ length: BODIES.guard }, (_, i) => someone('assistant', (i - 2.5) * 3, -20)); p.add(...guards).frame(FULL); assert.equal(p.on, BODIES.guard); const last = Math.max(...guards.map((s) => Math.hypot(s.v.x, 0.7, s.v.z))), /* on the other side of the camera, so that no twin keeps him out */ late = someone('assistant', 0, last - LEAD + 0.6); p.add(late).frame(120); assert.ok(p.body(late) === null, 'only a little nearer');
  late.v.z = last - LEAD - 1; p.frame(FULL * 2 + 4); assert.ok(p.body(late)); assert.equal(p.on, BODIES.guard, 'one of the others went');
});
test('lower quality has fewer of them, also when it is chosen in the middle of the game', async () => { const p = await play(); for (let i = 0; i < 40; i++) p.add(someone(['studentA', 'studentB', 'assistant', 'shopkeeper'][i % 4]!, (i % 8) * 4 - 14, -4 - Math.floor(i / 8) * 4)); p.frame(200); assert.ok(p.on > MOST.low); p.quality.current.tier = 'low'; p.frame(FULL * 30); assert.equal(p.on, MOST.low); });
test('no two of the same model come on side by side', async () => { const p = await play(), a = someone('assistant', 0, -8), b = someone('assistant', 0.7, -8); p.add(a, b).frame(60); assert.equal(p.on, 1); b.v.x = 5; p.frame(60); assert.equal(p.on, 2); });
test('somebody who is gone gives the body back at once, and the next person starts without the past of the last one', async () => {
  const p = await play(), s = someone('studentA', 0, -5); p.add(s).frame(FULL); const b = p.body(s)!; p.people.length = 0; p.cast.drop(s.p); assert.equal(b.near.visible || b.far.visible || b.shadow.visible, false); assert.equal(b.model.free.length, b.model.bodies.length); const t = someone('studentA', 9, 9); p.add(t).frame(2); const n = p.body(t)!; assert.ok(bone(n, 'Hips').distanceTo(new Vector3(9, 0.95, 9)) < 0.3); assert.equal(n.skeleton.boneMatrices![12] !== 0, true);
});

// ---- without files

test('without any file everybody stays with the crowd and nothing is added to the picture', async () => { const p = await play([]); p.add(someone('studentA', 0, -5), someone('assistant', 2, -5)).frame(60); assert.equal(p.cast.models.size, 0); assert.ok(p.people.every((s) => !s.alone)); assert.equal(p.scene.children.filter((o) => o.visible).length, 0); });
test('a missing or damaged file leaves its role to the crowd, the others work, and a down coat becomes a jacket', async () => {
  const warn = console.warn, said: string[] = []; console.warn = (t: string) => { said.push(t); }; const p = await play(['student_m', 'guard', 'doctor'], ['doctor']); console.warn = warn; assert.deepEqual([...p.cast.models.keys()].sort(), ['guard', 'student_m']); assert.equal(said.length, 1); assert.match(said[0]!, /doctor cannot be used, the crowd stands in: 404/);
  const men = Array.from({ length: 6 }, (_, i) => someone('studentA', i * 3 - 8, -9)), keeper = someone('shopkeeper', 0, -5), woman = someone('studentB', 3, -5); p.add(...men, keeper, woman).frame(80); assert.ok(men.every((s) => p.body(s)?.model.role === 'student_m')); assert.ok(p.body(keeper) === null); assert.ok(p.body(woman) === null); assert.equal(standIn('student_padding', 'studentD'), 'student_f'); assert.equal(standIn('doctor', 'studentA'), null);
});

// ---- bodies

test('bodies of a role share corners and material, and all roles share one set of shader nodes', async () => {
  const p = await play(['student_m', 'guard']), [a, b] = [p.cast.models.get('student_m')!, p.cast.models.get('guard')!]; for (const m of [a, b]) for (const q of m.bodies) { assert.ok(q.near.geometry === m.geometries[0] && q.far.geometry === m.geometries[1]); assert.ok(q.near.material === m.material && q.far.material === m.material && q.shadow.material === m.material); assert.ok(q.near.skeleton === q.far.skeleton && q.near.skeleton === q.shadow.skeleton); }
  for (const k of ['colorNode', 'roughnessNode', 'maskNode', 'maskShadowNode'] as const) assert.ok(a.material[k] === b.material[k], k); assert.equal(a.material.customProgramCacheKey(), b.material.customProgramCacheKey());
});
test('standing, walking, running, cowering, falling and lying are told apart by the bones, and nobody sinks into the ground', async () => {
  const p = await play(['student_m']), look = (more: Partial<Visual>, frames: number, speed = 0): Record<string, Vector3> => { const s = someone('studentA', 0, -6, { ...more, speed, moved: speed * DT }); p.people.length = 0; p.add(s).frame(FULL + frames); const b = p.body(s)!, out = Object.fromEntries(['Hips', 'Head', 'LeftHand', 'RightHand', 'LeftFoot', 'RightFoot'].map((n) => [n, bone(b, n).sub(new Vector3(0, 0, -6))])); for (const q of b.skeleton.bones) { const y = q.matrixWorld.elements[13]!; assert.ok(Number.isFinite(y) && y > -0.06, q.name + ' at ' + y); } p.cast.drop(s.p); return out; };
  const idle = look({}, 20), walk = look({ behaviour: Behaviour.Walk }, 20, 1.4), run = look({ behaviour: Behaviour.Flee, flags: AgentFlag.Fleeing }, 20, 4.4), cower = look({ behaviour: Behaviour.Cower }, 60), down = look({ behaviour: Behaviour.Down, flags: AgentFlag.Downed }, 240);
  assert.ok(idle.Head!.y > 1.4 && idle.Head!.y < 1.75, 'stands'); assert.ok(Math.abs(idle.LeftFoot!.z - idle.RightFoot!.z) < 0.2); assert.ok(cower.Head!.y < idle.Head!.y - 0.4, 'ducks'); assert.ok(cower.LeftHand!.y > cower.Hips!.y, 'hands over the head'); assert.ok(down.Head!.y < 0.4 && down.Hips!.y < 0.35, 'lies'); assert.ok(run.Head!.distanceTo(walk.Head!) > 0.02); assert.ok(Math.max(Math.abs(walk.LeftFoot!.z - walk.RightFoot!.z), Math.abs(run.LeftFoot!.z - run.RightFoot!.z)) > 0.15, 'strides');
});
test('planted feet stay where they are while a body walks', async () => {
  const p = await play(['student_m']), s = someone('studentA', 0, -4, { behaviour: Behaviour.Walk, speed: 1.4, moved: 1.4 * DT }); p.add(s).frame(FULL + 20); const from: (Vector3 | null)[] = [null, null], low = [Infinity, Infinity], toes = ['LeftToeBase', 'RightToeBase']; for (let i = 0; i < 120; i++) { s.v.z -= 1.4 * DT; p.frame(); toes.forEach((t, k) => { low[k] = Math.min(low[k]!, bone(p.body(s)!, t).y); }); } let worst = 0;
  for (let i = 0; i < 240; i++) { s.v.z -= 1.4 * DT; p.eye.z = s.v.z + 4; p.frame(); toes.forEach((t, k) => { const at = bone(p.body(s)!, t); if (at.y < low[k]! + 0.008) { from[k] ??= at.clone(); worst = Math.max(worst, Math.hypot(at.x - from[k]!.x, at.z - from[k]!.z)); } else from[k] = null; }); } assert.ok(worst < 0.06, (worst * 100).toFixed(1) + ' cm');
});
test('a phone is held at the ear or in front of the chest, and an umbrella above the head', async () => {
  const p = await play(['student_m']), at = new Matrix4(), props = (n: string): InstancedMesh => p.scene.children.find((o) => o.name === 'npc ' + n) as InstancedMesh, s = someone('studentA', 0, -6, { flags: AgentFlag.Phone, seed: 0.1 }); s.p.mood = 0.1; p.add(s).frame(60); assert.equal(s.p.move, 'call'); assert.equal(props('phones').count, 1); props('phones').getMatrixAt(0, at); const ear = bone(p.body(s)!, 'Head').distanceTo(new Vector3().setFromMatrixPosition(at)); assert.ok(ear < 0.14, 'the phone is ' + ear.toFixed(2) + ' m from the head'); const low = bone(p.body(s)!, 'Head').y - bone(p.body(s)!, 'RightHand').y; assert.ok(low > 0.06 && low < 0.16, 'the hand is ' + low.toFixed(3) + ' m below the head: higher up the phone is at the forehead');
  s.p.mood = 0.9; p.frame(90); assert.equal(s.p.move, 'text'); props('phones').getMatrixAt(0, at); const y = new Vector3().setFromMatrixPosition(at).y; assert.ok(y > 0.9 && y < 1.5, String(y)); s.v.flags = AgentFlag.Umbrella; p.frame(90); assert.equal(props('phones').count, 0); assert.equal(props('umbrellas').count, 1); props('umbrellas').getMatrixAt(0, at); assert.ok(new Vector3(0, 0.8, 0).applyMatrix4(at).y > bone(p.body(s)!, 'Head').y + 0.15);
});

// ---- people at desks

const desks = (p: Play, seats: readonly [number, number, number][]): InstancedMesh[] => { const { top, rest } = figure(), l = [top, rest].map((g) => { const m = new InstancedMesh(g, undefined, 32); m.name = 'sitters'; m.count = seats.length; seats.forEach(([x, z, yaw], i) => { m.setMatrixAt(i, new Matrix4().makeRotationY(yaw).setPosition(x, 0, z)); }); m.instanceMatrix.needsUpdate = true; p.scene.add(m); return m; }); return l; };
test('students at desks take the place of their figures, sit on the chair and give it back', async () => {
  const p = await play(['student_m']), m = desks(p, [[0, -5, 0], [4, -5, Math.PI], [0, -60, 0]]), at = new Matrix4(), size = (i: number): number => { m[1]!.getMatrixAt(i, at); return Math.abs(at.elements[0]!) + Math.abs(at.elements[2]!) + at.elements[5]!; }; p.frame(35 + FULL * 2); assert.equal(p.cast.stats.seated, 2); assert.equal(size(0), 0); assert.equal(size(1), 0); assert.ok(size(2) > 1, 'the one far away stays a figure');
  const b = p.cast.models.get('student_m')!.bodies.filter((q) => q.shadow.visible); assert.equal(b.length, 2); for (const q of b) { const hips = bone(q, 'Hips'), hand = bone(q, 'LeftHand'), foot = bone(q, 'LeftFoot'); assert.ok(hips.y > 0.45 && hips.y < 0.68, 'hips at ' + hips.y); assert.ok(hand.y > 0.74 && hand.y < 0.95, 'hands at ' + hand.y); assert.ok(foot.y > 0.02 && foot.y < 0.2, 'feet at ' + foot.y); assert.ok(bone(q, 'Head').y > 0.95); }
  p.eye.z = 60; p.frame(FULL * 2); assert.equal(p.cast.stats.seated, 0); assert.ok(size(0) > 1 && size(1) > 1, 'the figures are back');
});
test('when the figures move to another building nobody keeps an old chair, and the figures survive the end of the stage', async () => {
  const p = await play(['student_m']), m = desks(p, [[0, -5, 0]]), at = new Matrix4(); p.frame(35 + FULL * 2); assert.equal(p.cast.stats.seated, 1); for (const o of m) { o.setMatrixAt(0, new Matrix4().setPosition(7, 0, -6)); o.instanceMatrix.needsUpdate = true; } p.frame(FULL * 2); const b = p.cast.models.get('student_m')!.bodies.find((q) => q.shadow.visible)!; assert.ok(Math.abs(bone(b, 'Hips').x - 7) < 0.1); p.cast.dispose(); m[0]!.getMatrixAt(0, at); assert.equal(at.elements[12], 7); assert.ok(at.elements[0]! > 0.9);
});

// ---- the end

test('the end of the stage takes everything out of the picture, also what is still loading', async () => {
  const p = await play(['student_m', 'guard']), home = new Group(); p.scene.add(home); p.add(someone('studentA', 0, -5)).frame(FULL); let freed = 0; for (const m of p.cast.models.values()) { for (const g of m.geometries) g.addEventListener('dispose', () => { freed++; }); m.material.addEventListener('dispose', () => { freed++; }); } p.cast.dispose(); assert.ok(p.scene.children.length === 1 && p.scene.children[0] === home); assert.equal(freed, 8); assert.equal(p.cast.models.size, 0);
  const late = new Play(['student_m']), loading = late.cast.load(); late.cast.dispose(); await loading; assert.equal(late.scene.children.length, 0); assert.equal(late.cast.models.size, 0);
});

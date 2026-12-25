import type { Texture } from 'three/webgpu';
import type { AnimationClip } from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { ARCHETYPES } from '../contracts/archetypes.ts';
import type { ArchetypeKey } from '../contracts/archetypes.ts';
import { EntityKind, NO_ENTITY } from '../contracts/entity.ts';
import type { ModuleFactory } from '../contracts/loop.ts';
import { Agents, Behaviour } from './agents.ts';
import type { Visual } from './agents.ts';
import { Crowd } from './crowd.ts';
import { NpcCast, prepareNpcScene } from './npc_cast.ts';
import { ROLES } from './npc_roles.ts';
import { Creatures } from './creatures.ts';
import { Footing } from './footing.ts';
import type { BodyKit, Placed } from './crowd.ts';
import { crowdTime } from './crowd_material.ts';
import { createFabrics } from './fabrics.ts';
import { bodyWet, eyeGlint } from './surface.ts';
import { Frustum, viewScale } from './lod.ts';
import { SOURCE, buildMoves } from './moves.ts';
import type { MoveSet, SourceClips } from './moves.ts';
import type { Rig } from './pose.ts';
import type { PersonState } from './person.ts';
import { readPerson } from './person_model.ts';
import { chooseModel } from './registry.ts';
import { readClip, readRig } from './rig.ts';
import { Riders } from './riders.ts';
import { Traffic, brakeLamp, isVehicle } from './traffic.ts';
import type { Drive } from './traffic.ts';
import { readVehicle } from './vehicle_model.ts';
import type { Simplify } from './vehicle_model.ts';
import { Hero } from './hero.ts';
import { fitRig, withOwn } from './fitted.ts';
import { Beams } from './beams.ts';

/** Everything else with a seat, the likeliest first. */
const RARE = ['suv', 'van', 'bus', 'shuttle', 'ambulance', 'patrolCart', 'kickboard', 'resurfacer', 'officeChair'] as const satisfies readonly ArchetypeKey[];
/** Whoever takes one of these drives with the beacon on. */
const RESCUE: ReadonlySet<string> = new Set(['ambulance', 'patrolCart']);
const CROWD_CAPACITY = 420, TRAFFIC_CAPACITY = 160;
declare global { interface Window { /** Present only with ?test=1: what the actors drew and what it cost. */ __actors?: { stats(): ActorStats; reset(): void; show(what: 'crowd' | 'traffic', on: boolean): void; agents(): readonly Visual[]; crowd: Crowd; traffic: Traffic; /** closing of the player's lids, 0 to 1 */ lids(): number } } }
export interface ActorStats { people: number; live: number; vehicles: number; triangles: number; crowdLevels: readonly number[]; trafficLevels: readonly number[]; cpuP50: number; cpuP95: number; frames: number }

export const createModule: ModuleFactory = (s) => {
  const test = new URLSearchParams(location.search).get('test') === '1', agents = new Agents(), frustum = new Frustum(), drive: Drive = { controller: null, occupied: false, braking: 0, dark: false, wet: 0 }, eye = { x: 0, y: 0, z: 0, speed: 0 };
  const placed: Placed = { state: null as unknown as PersonState, key: '', seed: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, distance: 0, show: true }, costs = new Float64Array(2048), missing = new Set<string>(), waiting = new Set<string>(); let costAt = 0, costN = 0;
  let gone = false;
  let crowd: Crowd, creatures: Creatures, traffic: Traffic, riders: Riders, hero: Hero, beams: Beams, simplify: Simplify; const footing = new Footing(s);
  const isCreature = (v: Visual): boolean => v.kind === EntityKind.Animal || v.key === 'tiger';

  /** A missing model is an error in tests and a warning in the game, where the nearest model stands in. */
  const report = (key: string, stand: string): void => { if (missing.has(key)) return; missing.add(key); const text = `actors: there is no model for ${key}, ${stand} stands in`; if (test) console.error(text); else console.warn(text); };
  const loadCreature = async (key: ArchetypeKey): Promise<void> => {
    const choice = chooseModel(key, s.assets); if (!choice) { report(key, 'nothing'); return; }
    if (choice.borrowed) report(key, choice.key);
    const lods = s.assets.entry(choice.asset).lods ?? [], files = await Promise.all(Array.from({ length: lods.length + 1 }, (_, i) => s.assets.load<GLTF>(choice.asset, i)));
    creatures.add(key, files);
  };
  const needCreature = (key: string): void => { if (creatures.has(key) || waiting.has(key) || !(key in ARCHETYPES)) return; waiting.add(key); loadCreature(key as ArchetypeKey).catch((e: unknown) => { console.error(`actors: the creature model of ${key} cannot be used: ${e instanceof Error ? e.message : String(e)}`); }); };
  const loadVehicle = async (key: ArchetypeKey): Promise<void> => {
    const choice = chooseModel(key, s.assets); if (!choice) { report(key, 'nothing'); return; }
    if (choice.borrowed) report(key, choice.key);
    const lods = s.assets.entry(choice.asset).lods ?? [], levels = lods.length, files = await Promise.all(Array.from({ length: levels + 1 }, (_, i) => s.assets.load<GLTF>(choice.asset, i)));
    // Every archetype gets its own copy of the scene graph, because reading a model re-parents it.
    traffic.add(key, choice, readVehicle(files.map((f) => f.scene.clone(true)), choice.format, TRAFFIC_CAPACITY, simplify), lods.at(-1)?.maxDistance ?? 0);
  };
  const need = (key: string): Promise<void> => { if (traffic.has(key) || waiting.has(key) || !(key in ARCHETYPES)) return Promise.resolve(); waiting.add(key); return loadVehicle(key as ArchetypeKey).catch((e: unknown) => { console.error(`actors: the model of ${key} cannot be used: ${e instanceof Error ? e.message : String(e)}`); }); };

  return {
    name: 'actors',
    async init() {
      await MeshoptSimplifier.ready; simplify = (index, position, share, error) => MeshoptSimplifier.simplify(index, position, 3, Math.floor((index.length * share) / 3) * 3, error)[0];
      const load = (id: string): Promise<GLTF[]> => Promise.all([0, 1, 2, 3].map((i) => s.assets.load<GLTF>(id, i))), [men, women, cm, nm, cf, nf, anim, player, student] = await Promise.all([load('people.crowd.m'), load('people.crowd.f'), ...['people.crowd.m.colour', 'people.crowd.m.normal', 'people.crowd.f.colour', 'people.crowd.f.normal'].map((i) => s.assets.load<Texture>(i)), s.assets.load<GLTF>('people.animations'), s.assets.load<GLTF>('people.player'), s.assets.has('people.student') ? s.assets.load<GLTF>('people.student').catch((e: unknown) => { console.warn('actors: the model of the player did not load: ' + String(e)); return null; }) : null] as const) as unknown as [GLTF[], GLTF[], Texture, Texture, Texture, Texture, GLTF, GLTF, GLTF | null], fabrics = createFabrics();
      const source = readRig(player.scene), clipsFor = (rig: Rig): SourceClips => { const find = (n: string): AnimationClip => { const c = anim.animations.find((a) => a.name === n); if (!c) throw new Error('animation ' + n + ' is missing'); return c; }; return Object.fromEntries(Object.entries(SOURCE).map(([k, n]) => [k, readClip(find(n), rig, source, n.endsWith('_Loop'))])) as unknown as SourceClips; }, movesFor = (rig: Rig): MoveSet => buildMoves(rig, clipsFor(rig));
      const kit = (name: 'm' | 'f', files: GLTF[], colour: Texture, normal: Texture): BodyKit => { const moves = movesFor(readRig(files[0]!.scene)); return { name, moves, model: readPerson(files.map((f) => f.scene), moves.grips, CROWD_CAPACITY), colour, normal, fabrics }; };
      crowd = new Crowd([kit('m', men, cm, nm), kit('f', women, cf, nf)], s.scene); creatures = new Creatures(s.scene); traffic = new Traffic(s.scene); riders = new Riders(crowd, traffic); beams = new Beams(s, traffic);
      if (ROLES.some((r) => s.assets.has('npc.' + r))) {
        const stage = new NpcCast(s, source, movesFor); crowd.stage = stage; void stage.load();
      }
      // The student in the varsity jacket has a skeleton of his own. If his file is missing or damaged, the earlier player stands in, and after him the oldest one.
      const asStudent = (file: GLTF): Hero | null => { try { prepareNpcScene(file.scene, source, file.animations); const fit = fitRig(file.scene, source); return new Hero(s, file, withOwn(movesFor(fit.rig), fit, file.animations), traffic, fit); } catch (e) { console.warn('actors: the model of the player cannot be used: ' + String(e)); return null; } };
      const asEarlier = async (): Promise<Hero> => {
        if (!s.assets.has('people.hero')) { report('player', 'the older student'); return new Hero(s, player, movesFor(source), traffic, null); }
        const [file, colour, surface] = await Promise.all([s.assets.load<GLTF>('people.hero'), s.assets.load<Texture>('people.hero.colour'), s.assets.load<Texture>('people.hero.normal')]); return new Hero(s, file, movesFor(readRig(file.scene)), traffic, { colour, surface, fabrics });
      };
      hero = (student ? asStudent(student) : null) ?? await asEarlier(); hero.lookup = (id) => agents.get(id); hero.saddle = (v, out) => creatures.saddle(v, out);
      agents.onEnter = (v) => { if (isCreature(v)) { creatures.enter(v); needCreature(v.key); } else if (isVehicle(v)) { traffic.enter(v); void need(v.key); } else if (v.key !== 'player') crowd.enter(v); };
      agents.onLeave = (v) => { if (isCreature(v)) creatures.leave(v); else if (isVehicle(v)) { riders.leave(v); traffic.leave(v); } else if (v.key !== 'player') crowd.leave(v); };
      // The usual street traffic is ready before the first frame. The rest follows at once, one after the other: a machine that loads when it
      // first appears would leave its driver sitting on nothing.
      await Promise.all((['sedan', 'taxi', 'hatchback', 'scooter'] as const).filter((k) => !chooseModel(k, s.assets)?.borrowed).map((k) => { waiting.add(k); return loadVehicle(k); }));
      void (async () => { for (const k of RARE) { if (gone) return; await need(k); } })();
      if (test) window.__actors = { crowd, traffic, lids: () => hero.shut, agents: () => agents.list.slice(0, agents.count), show(what, on) { (what === 'crowd' ? crowd : traffic).root.visible = on; }, reset() { costN = costAt = 0; }, stats() { const a = [...costs.subarray(0, costN)].sort((x, y) => x - y), at = (q: number): number => a[Math.min(a.length - 1, Math.floor(a.length * q))] ?? 0; return { people: crowd.stats.people, live: crowd.stats.live, vehicles: traffic.stats.vehicles, triangles: crowd.stats.triangles + traffic.stats.triangles, crowdLevels: [...crowd.stats.levels], trafficLevels: [...traffic.stats.levels], cpuP50: at(0.5), cpuP95: at(0.95), frames: costN }; } };
    },
    tick: { resolve(c) { hero.tick(c.dt); } },
    frame: {
      animate({ frameDt, alpha }) {
        const began = performance.now(), cam = s.camera, env = s.environment, dt = Math.min(0.1, frameDt), scale = viewScale(cam.fov, s.quality.current.tier); cam.updateMatrixWorld(); frustum.set(cam); agents.update(s.sim, s.entities, alpha, dt); crowd.begin(); traffic.begin(); beams.begin(); bodyWet.value = env.wetness; eyeGlint.value = 2.4 - 2.05 * env.night; crowdTime.value = (crowdTime.value + dt) % 3600;
        const me = s.entities.get(s.entities.playerId), mine = me?.vehicle ?? NO_ENTITY, mv = me ? agents.get(me.id) : null; if (mv) { eye.x = mv.x; eye.y = mv.y + 1.55; eye.z = mv.z; eye.speed = mv.speed; }
        drive.dark = env.night > 0.25 || env.rain > 0.3; drive.wet = env.wetness;
        for (let i = 0; i < agents.count; i++) {
          const v = agents.list[i]!; v.distance = Math.hypot(v.x - cam.position.x, v.y + 0.9 - cam.position.y, v.z - cam.position.z);
          if (v.key === 'player') continue;
          if (isCreature(v)) {
            const own = v.id === mine, ch = s.physics.character(v.id), airborne = ch ? !ch.grounded && ch.feel.airS > 0.06 : false, roar = own && s.input.value('megaphone') > 0.5;
            creatures.place(v, dt, own, airborne, roar, frustum);
            continue;
          }
          if (isVehicle(v)) {
            const own = v.id === mine, tags = s.entities.get(v.id)?.tags; drive.controller = s.physics.vehicle(v.id); drive.occupied = own || v.fromSim ? v.behaviour !== Behaviour.Parked : tags?.has('driven') === true || (v.speed > 0.5 && tags?.has('empty') !== true && tags?.has('parked') !== true); drive.braking = own ? brakeLamp(v.ahead, s.input.value('throttle'), s.input.value('brake')) : 0; drive.hazard = tags?.has('hazard') === true; drive.beacon = own && RESCUE.has(v.key);
            const c = traffic.place(v, drive, dt, frustum, scale); if (c) { beams.car(v, c, own); if (!own) riders.place(v, c, drive.occupied, env.rain, dt, frustum, scale, eye); } continue;
          }
          const st = crowd.stateOf(v); if (!st) continue;
          placed.state = st; placed.key = v.key; placed.seed = v.seed; placed.x = v.x; placed.y = v.y + footing.lift(st, v, dt); placed.z = v.z; placed.yaw = v.yaw; placed.pitch = 0; placed.roll = 0; placed.distance = v.distance; placed.show = true; crowd.place(placed, v, env.rain, dt, frustum, scale, eye);
        }
        hero.frame(mv, alpha, dt, env.wetness); crowd.end(); traffic.end(); beams.end(dt);
        if (test) { costs[costAt] = performance.now() - began; costAt = (costAt + 1) % costs.length; costN = Math.min(costs.length, costN + 1); }
      },
    },
    reset() { agents.clear(); creatures.clear(); hero.reset(); },
    dispose() { gone = true; agents.clear(); hero.dispose(); beams.dispose(); creatures.dispose(); crowd.dispose(); traffic.dispose(); delete window.__actors; },
  };
};

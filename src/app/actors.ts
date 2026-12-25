import { AnimationMixer, Color, Group, LoopOnce, LoopRepeat, Mesh, MeshPhysicalMaterial, Object3D, SpotLight } from 'three/webgpu';
import type { AnimationAction, AnimationClip } from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { EntityKind } from '../contracts/entity.ts';
import type { EntityId, Pose } from '../contracts/entity.ts';
import type { GameModule, Services } from '../contracts/loop.ts';

/** Draws the player and player-drivable vehicles for the first playable build. src/actors takes over with crowds and more models. */
interface CharacterView { root: Group; mixer: AnimationMixer; actions: Map<string, AnimationAction>; current: string }
interface VehicleView { root: Group; wheels: Object3D[]; radius: number; lamps: SpotLight[]; tail: MeshPhysicalMaterial[]; front: MeshPhysicalMaterial[] }
const PAINT = [0x5d6b78, 0xe9e9e6, 0x1b1d20, 0x8b1f2b, 0x2d4a68, 0x9a9c9e];
const WHEELS = ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR'];
/** The temporary sedan points along -x; the game's yaw 0 faces -z. */
const SEDAN_TURN = -Math.PI / 2;

export const createModule = (s: Services): GameModule => {
  const people = new Map<EntityId, CharacterView>(), vehicles = new Map<EntityId, VehicleView>();
  const pose: Pose = { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0 };
  let body: GLTF, clips: readonly AnimationClip[] = [], sedan: GLTF, stride = 0, wasAirborne = false;

  const addPerson = (id: EntityId): CharacterView => {
    const root = new Group(), model = clone(body.scene), mixer = new AnimationMixer(model), actions = new Map<string, AnimationAction>();
    // Models face +z; the game's yaw 0 faces -z.
    model.rotation.y = Math.PI;
    model.traverse((o) => { if (o instanceof Mesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
    for (const c of clips) actions.set(c.name, mixer.clipAction(c));
    root.add(model); s.scene.add(root);
    const v: CharacterView = { root, mixer, actions, current: '' };
    people.set(id, v);
    return v;
  };
  const play = (v: CharacterView, name: string, fade = 0.18, once = false): void => {
    if (v.current === name) return;
    const next = v.actions.get(name);
    if (!next) throw new Error(`animation ${name} is missing`);
    v.actions.get(v.current)?.fadeOut(fade);
    next.reset().setLoop(once ? LoopOnce : LoopRepeat, Infinity).fadeIn(fade).play();
    next.clampWhenFinished = once;
    v.current = name;
  };
  const addVehicle = (id: EntityId): VehicleView => {
    const root = new Group(), model = sedan.scene.clone(true), wheels: Object3D[] = [], tail: MeshPhysicalMaterial[] = [], front: MeshPhysicalMaterial[] = [], lamps: SpotLight[] = [];
    model.rotation.y = SEDAN_TURN;
    model.traverse((o) => {
      if (WHEELS.includes(o.name)) wheels[WHEELS.indexOf(o.name)] = o;
      if (!(o instanceof Mesh)) return;
      o.castShadow = true; o.receiveShadow = true;
      const m = o.material as MeshPhysicalMaterial;
      if (!['paint', 'tail', 'lamp'].includes(m.name)) return;
      const own = m.clone();
      if (m.name === 'paint') own.color = new Color(PAINT[id % PAINT.length]!);
      if (m.name === 'tail') tail.push(own);
      if (m.name === 'lamp') front.push(own);
      o.material = own;
    });
    if (wheels.filter(Boolean).length !== 4) throw new Error('the sedan model does not have four named wheels');
    // Each wheel turns inside its own pivot in the vehicle frame, so the model's own node rotations stay intact.
    root.add(model); root.updateMatrixWorld(true);
    wheels.forEach((wheel, i) => {
      const pivot = new Group();
      wheel.getWorldPosition(pivot.position); pivot.rotation.order = 'YXZ'; pivot.userData.restY = pivot.position.y;
      root.add(pivot); pivot.updateMatrixWorld(true); pivot.attach(wheel);
      wheels[i] = pivot;
    });
    for (const x of [-0.62, 0.62]) {
      const l = new SpotLight(0xfff1d8, 0, 45, 0.5, 0.6, 1.6);
      l.position.set(x, 0.65, -2.35); l.target.position.set(x * 1.2, 0.1, -14);
      root.add(l, l.target); lamps.push(l);
    }
    s.scene.add(root);
    const v: VehicleView = { root, wheels, radius: 0.34, lamps, tail, front };
    vehicles.set(id, v);
    return v;
  };
  const place = (root: Group, id: EntityId, alpha: number): boolean => {
    if (!s.entities.renderPose(id, alpha, pose)) return false;
    root.position.set(pose.position.x, pose.position.y, pose.position.z);
    root.rotation.set(pose.pitch, pose.yaw, pose.roll, 'YXZ');
    return true;
  };
  return {
    name: 'actors',
    async init() {
      const [b, a, c] = await Promise.all([s.assets.load<GLTF>('people.player'), s.assets.load<GLTF>('people.animations'), s.assets.load<GLTF>('vehicles.sedan')]);
      body = b; clips = a.animations; sedan = c;
    },
    tick: {
      resolve({ dt }) {
        const me = s.entities.get(s.entities.playerId), c = me && me.vehicle === null ? s.physics.character(me.id) : null;
        if (!me || !c) return;
        const speed = Math.hypot(c.velocity.x, c.velocity.z);
        // A step every 0.72 m when walking and every 1.25 m at a sprint.
        if (c.grounded && speed > 0.6) { stride += (speed * dt) / (0.72 + 0.53 * Math.min(1, speed / 7.2)); if (stride >= 1) { stride -= 1; s.events.emit('footstep', { id: me.id, surface: c.surface, speed }); } }
        if (c.grounded && wasAirborne) s.events.emit('footstep', { id: me.id, surface: c.surface, speed: Math.max(speed, c.landingSpeed) });
        wasAirborne = !c.grounded;
      },
    },
    frame: {
      animate({ frameDt, alpha }) {
        for (const e of s.entities.all(EntityKind.Player)) {
          const v = people.get(e.id) ?? addPerson(e.id);
          v.root.visible = e.vehicle === null;
          if (!v.root.visible || !place(v.root, e.id, alpha)) continue;
          const c = s.physics.character(e.id), speed = Math.hypot(e.velocity.x, e.velocity.z);
          if (e.downedS > 0) play(v, 'Death01', 0.1, true);
          else if (speed < 0.25) play(v, 'Idle_Loop', 0.22);
          else {
            const gait = speed < 2.6 ? 'Walk_Loop' : speed < 5.6 ? 'Jog_Fwd_Loop' : 'Sprint_Loop';
            play(v, gait);
            // Natural speed of each clip in m/s; feet slide if this does not match the ground speed.
            v.actions.get(gait)!.timeScale = (speed / { Walk_Loop: 1.45, Jog_Fwd_Loop: 4.1, Sprint_Loop: 7 }[gait]) * (c && !c.grounded ? 0.35 : 1);
          }
          v.mixer.update(frameDt);
        }
        for (const e of s.entities.all(EntityKind.Vehicle)) {
          if (e.archetype !== 'sedan') continue;
          const v = vehicles.get(e.id) ?? addVehicle(e.id);
          if (!place(v.root, e.id, alpha)) continue;
          const c = s.physics.vehicle(e.id), occupied = s.entities.get(s.entities.playerId)?.vehicle === e.id;
          c?.wheels.forEach((w, i) => { const o = v.wheels[i]!; o.rotation.set(-w.spin, w.steer, 0); o.position.y = (o.userData.restY as number) + w.suspension; });
          const dark = s.environment.night > 0.25 || s.environment.rain > 0.3, on = occupied && dark, braking = occupied && s.input.value('brake') > 0.05;
          for (const l of v.lamps) l.intensity = on ? 260 : 0;
          for (const m of v.front) { m.emissive.set(0xfff1d8); m.emissiveIntensity = on ? 6 : 0.2; }
          for (const m of v.tail) { m.emissive.set(0xff1a10); m.emissiveIntensity = braking ? 7 : on ? 1.6 : 0.1; }
        }
        for (const map of [people, vehicles]) for (const [id, v] of map) if (!s.entities.get(id)) { s.scene.remove(v.root); map.delete(id); }
      },
    },
    reset() { stride = 0; wasAirborne = false; },
    dispose() { for (const v of [...people.values(), ...vehicles.values()]) s.scene.remove(v.root); people.clear(); vehicles.clear(); },
  };
};

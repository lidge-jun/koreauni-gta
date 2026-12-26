import { ARCHETYPES } from '../contracts/archetypes.ts';
import type { ArchetypeKey } from '../contracts/archetypes.ts';
import type { GameModule, Services } from '../contracts/loop.ts';
import type { EntityState, Pose } from '../contracts/entity.ts';

interface Rig { distance: number; height: number; fov: number; fovFast: number; lag: number; shoulder: number; fast: number }
const FOOT: Rig = { distance: 4.2, height: 1.6, fov: 60, fovFast: 70, lag: 0.1, shoulder: 0.45, fast: 7.2 };
const CAR: Rig = { distance: 6.5, height: 2.2, fov: 62, fovFast: 78, lag: 0.16, shoulder: 0, fast: 28 };
const SCOOTER: Rig = { distance: 5, height: 1.9, fov: 64, fovFast: 80, lag: 0.12, shoulder: 0, fast: 17 };
const TIGER: Rig = { distance: 6, height: 2.4, fov: 66, fovFast: 84, lag: 0.14, shoulder: 0, fast: 19 };
const RADIUS = 0.25, CAMERA_SKIN = 0.045, MIN_CAMERA_DISTANCE = 0.05, MIN_EYE_HEIGHT = 0.65;
const REALIGN_AFTER = 1.5, MAX_SHAKE = 0.3, MAX_FOV_PUNCH = 6, MAX_HITSTOP = 0.065;
const finite = (v: number, fallback: number): number => Number.isFinite(v) ? v : fallback;
const nonNegative = (v: number, fallback = 0): number => Math.max(0, finite(v, fallback));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, finite(v, lo)));
const approach = (from: number, to: number, tau: number, dt: number): number => {
  const target = finite(to, from), current = finite(from, target), step = finite(dt, 0);
  if (!(step > 0)) return current;
  if (!(tau > 1e-4) || !Number.isFinite(tau)) return target;
  return finite(target + (current - target) * Math.exp(-Math.min(step, 0.25) / tau), target);
};
const wrap = (a: number): number => Math.atan2(Math.sin(finite(a, 0)), Math.cos(finite(a, 0)));

/** A weight on a spring with a fixed substep so a long render frame cannot explode it. */
interface Spring { x: number; v: number }
const spring = (s: Spring, to: number, stiff: number, damp: number, dt: number): number => {
  const target = finite(to, 0), step = clamp(dt, 0, 0.1);
  if (!Number.isFinite(s.x) || !Number.isFinite(s.v)) { s.x = target; s.v = 0; return target; }
  for (let left = step; left > 0; left -= 1 / 120) {
    const h = Math.min(left, 1 / 120);
    s.v += ((target - s.x) * stiff - s.v * damp) * h;
    s.x += s.v * h;
    if (!Number.isFinite(s.x) || !Number.isFinite(s.v)) { s.x = target; s.v = 0; break; }
  }
  return s.x;
};
const within = (v: number, most: number): number => clamp(v, -most, most);

export interface CameraRig {
  yaw: number; pitch: number;
  shake(metres: number): void;
  /** Fixed view for screenshots; null returns to the player. */
  fixed: null | { x: number; y: number; z: number; tx: number; ty: number; tz: number; fov?: number };
  snap(): void;
}

export function createCamera(s: Services, frameInput: () => void): { rig: CameraRig; module: GameModule } {
  const pose: Pose = { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0 };
  const focus = { x: 0, y: 0, z: 0 };
  const eye = { x: 0, y: 0, z: 0 }, anchor = { x: 0, y: 0, z: 0 }, desired = { x: 0, y: 0, z: 0 }, direction = { x: 0, y: 0, z: 0 };
  const back = { x: 0, y: 0, z: 1 }, right = { x: 1, y: 0, z: 0 }, up = { x: 0, y: 1, z: 0 };
  const surge: Spring = { x: 0, v: 0 }, sway: Spring = { x: 0, v: 0 }, swing: Spring = { x: 0, v: 0 }, dip: Spring = { x: 0, v: 0 };
  const kickSide: Spring = { x: 0, v: 0 }, kickBack: Spring = { x: 0, v: 0 }, kickUp: Spring = { x: 0, v: 0 }, kickRoll: Spring = { x: 0, v: 0 }, kickPitch: Spring = { x: 0, v: 0 };
  /** The picture hangs for a moment after a hard blow, then catches up. */
  let hold = 0, shock = 0, running = false;
  let distance = FOOT.distance, height = FOOT.height, fov = FOOT.fov, fovPunch = 0, idle = 0, amplitude = 0, phase = 0, snap = true;

  const resetMotion = (): void => {
    surge.x = surge.v = sway.x = sway.v = swing.x = swing.v = dip.x = dip.v = 0;
    kickSide.x = kickSide.v = kickBack.x = kickBack.v = kickUp.x = kickUp.v = kickRoll.x = kickRoll.v = kickPitch.x = kickPitch.v = 0;
    amplitude = fovPunch = hold = shock = idle = 0; running = false; phase = 0;
  };
  const addFovPunch = (amount: number): void => {
    const v = finite(amount, 0);
    if (v > 0) fovPunch = Math.max(fovPunch, Math.min(MAX_FOV_PUNCH, v));
  };
  const cast = (origin: Readonly<{ x: number; y: number; z: number }>, direction_: Readonly<{ x: number; y: number; z: number }>, max: number, ignore: number): number => {
    const limit = nonNegative(max);
    if (!(limit > 0)) return 0;
    const hit = s.physics.sphereCast(origin, direction_, RADIUS, limit, ignore as never);
    return clamp(hit, 0, limit);
  };
  const impactKick = (at: Readonly<{ x: number; y: number; z: number }>, strength: number, body: Readonly<EntityState>): void => {
    const power = clamp(strength, 0, 0.36), ax = finite(at.x, body.position.x), az = finite(at.z, body.position.z);
    let nx = ax - finite(body.position.x, ax), nz = az - finite(body.position.z, az), len = Math.hypot(nx, nz);
    if (!(len > 1e-4) || !Number.isFinite(len)) {
      nx = -Math.sin(finite(body.yaw, 0)); nz = -Math.cos(finite(body.yaw, 0)); len = 1;
    }
    nx /= len; nz /= len;
    const side = nx * right.x + nz * right.z, depth = nx * back.x + nz * back.z;
    kickSide.v = within(kickSide.v + side * power * 8, 3.2);
    kickBack.v = within(kickBack.v - depth * power * 5, 2.4);
    kickUp.v = within(kickUp.v + power * 1.8, 1.5);
    kickRoll.v = within(kickRoll.v - side * power * 1.5, 0.7);
    kickPitch.v = within(kickPitch.v + depth * power * 0.7, 0.35);
  };
  const rig: CameraRig = {
    yaw: 0, pitch: -0.12, fixed: null,
    shake(metres) { const v = finite(metres, 0); if (v > 0) amplitude = Math.max(amplitude, Math.min(MAX_SHAKE, v)); },
    snap() { snap = true; resetMotion(); },
  };
  const unsubs: (() => void)[] = [];
  return {
    rig,
    module: {
      name: 'camera',
      init: async () => {
        unsubs.push(
          s.events.on('vehicle.collided', (e) => {
            const p = s.entities.get(s.entities.playerId);
            if (!p) return;
            const own = p.vehicle === e.vehicle || e.other === p.id;
            if (!own) return;
            const body = p.vehicle === null ? p : s.entities.get(p.vehicle) ?? p;
            const impulse = nonNegative(e.impulse), strength = e.other === p.id
              ? Math.min(0.36, impulse / 4200)
              : Math.min(0.32, Math.max(0, (impulse - 1500) / 28000));
            if (strength > 0.015) {
              rig.shake(strength);
              impactKick(e.at, strength, body);
              addFovPunch(strength * 16);
              if (strength > 0.1) hold = Math.max(hold, Math.min(MAX_HITSTOP, 0.018 + strength * 0.14));
            }
          }),
          s.events.on('footstep', (e) => { if (e.id === s.entities.playerId) dip.v = within(dip.v - Math.min(0.22, 0.02 + nonNegative(e.speed) * 0.02), 2.2); }),
          s.events.on('entity.damaged', (e) => {
            if (e.target === s.entities.playerId) { rig.shake(Math.min(0.28, 0.08 + nonNegative(e.amount) * 0.008)); addFovPunch(3.5); }
            else if (e.source === s.entities.playerId && e.cause === 'melee') { rig.shake(0.055); addFovPunch(1.8); }
          }),
          s.events.on('crowd.startled', (e) => {
            const p = s.entities.get(s.entities.playerId);
            if (!p) return;
            const d = Math.hypot(finite(e.at.x, p.position.x) - p.position.x, finite(e.at.z, p.position.z) - p.position.z);
            if (d < 8 && e.radius >= 15) { rig.shake(0.09); addFovPunch(4.0); }
          }),
          s.events.on('player.respawned', () => { rig.snap(); }),
          s.events.on('vehicle.entered', (e) => { if (e.actor === s.entities.playerId) rig.snap(); }),
          s.events.on('vehicle.exited', (e) => { if (e.actor === s.entities.playerId) rig.snap(); }),
        );
      },
      dispose() { for (const u of unsubs.splice(0)) u(); },
      frame: {
        camera({ frameDt, alpha }) {
          frameInput();
          const dt = clamp(frameDt, 0, 0.1), cam = s.camera;
          if (rig.fixed) {
            const f = rig.fixed, x = finite(f.x, 0), y = finite(f.y, 0), z = finite(f.z, 0), tx = finite(f.tx, x), ty = finite(f.ty, y), tz = finite(f.tz, z);
            cam.position.set(x, y, z); cam.fov = clamp(f.fov ?? 60, 35, 100); cam.updateProjectionMatrix(); cam.lookAt(tx, ty, tz); cam.updateMatrixWorld();
            return;
          }
          const player = s.entities.get(s.entities.playerId);
          if (!player || !s.entities.renderPose(player.vehicle !== null ? player.vehicle : player.id, alpha, pose)) return;
          pose.position.x = finite(pose.position.x, finite(player.position.x, focus.x)); pose.position.y = finite(pose.position.y, finite(player.position.y, focus.y)); pose.position.z = finite(pose.position.z, finite(player.position.z, focus.z));
          const vehicle = player.vehicle !== null ? s.entities.get(player.vehicle) : null, body = vehicle ?? player;
          const kind = vehicle?.archetype as ArchetypeKey | undefined, known = kind && Object.hasOwn(ARCHETYPES, kind) ? kind : undefined;
          const base = !known ? FOOT : known === 'tiger' ? TIGER : known === 'scooter' || known === 'kickboard' ? SCOOTER : CAR;
          const size = known ? ARCHETYPES[known].size : null;
          const reach = base === CAR && size ? base.distance + Math.max(0, size[0] - 4.9) : base.distance;
          const feel = (s.physics.vehicle(body.id) ?? s.physics.character(body.id))?.feel ?? null;
          const ahead = finite(feel?.accelAhead ?? 0, 0), sideAccel = finite(feel?.accelSide ?? 0, 0), speed = Math.hypot(finite(body.velocity.x, 0), finite(body.velocity.z, 0));
          const fast = clamp(speed / base.fast, 0, 1), { dx, dy } = s.input.look;
          rig.yaw = wrap(rig.yaw + finite(dx, 0)); rig.pitch = clamp(rig.pitch + finite(dy, 0), -1.2, 0.9);
          idle = Math.abs(finite(dx, 0)) + Math.abs(finite(dy, 0)) > 1e-4 ? 0 : finite(idle, 0) + dt;
          if (vehicle && idle > REALIGN_AFTER && speed > 2) {
            const travel = Math.atan2(-finite(body.velocity.x, 0), -finite(body.velocity.z, 1));
            rig.yaw = wrap(rig.yaw + wrap(travel - rig.yaw) * (1 - Math.exp(-dt / 0.45)));
            rig.pitch = approach(rig.pitch, -0.14, 0.6, dt);
          }
          const seated = !vehicle && (player.tags.has('seated') || player.tags.has('sitting')), interacting = s.input.value('interact') > 0.5 || s.input.pressed('interact');
          const tall = base.height + (base === CAR && size ? Math.max(0, size[2] - 1.5) * 0.8 : 0), targetHeight = tall - (seated ? 0.34 : interacting ? 0.12 : 0);
          focus.x = snap ? pose.position.x : approach(focus.x, pose.position.x, hold > 0 ? 1e3 : base.lag, dt);
          focus.y = snap ? pose.position.y : approach(focus.y, pose.position.y, hold > 0 ? 1e3 : base.lag * 1.4, dt);
          focus.z = snap ? pose.position.z : approach(focus.z, pose.position.z, hold > 0 ? 1e3 : base.lag, dt);
          eye.x = focus.x; eye.y = focus.y + RADIUS + CAMERA_SKIN; eye.z = focus.z;
          const probeBase = RADIUS + CAMERA_SKIN, ceiling = cast(eye, up, Math.max(targetHeight + 0.9, 2), body.id);
          let eyeHeight = targetHeight;
          if (ceiling < eyeHeight) eyeHeight = Math.max(MIN_EYE_HEIGHT, probeBase + ceiling);
          height = snap ? eyeHeight : approach(height, eyeHeight, eyeHeight < height ? 0.08 : 0.22, dt);
          height = Math.min(finite(height, eyeHeight), eyeHeight);
          eye.y = focus.y + height;
          hold = Math.max(0, finite(hold, 0) - dt);
          if (snap) resetMotion();
          const heavy = vehicle !== null, off = heavy && speed > 4 ? wrap(Math.atan2(-finite(body.velocity.x, 0), -finite(body.velocity.z, 1)) - finite(body.yaw, 0)) : 0;
          spring(surge, heavy ? within(ahead * 0.06, 0.5) : within(ahead * 0.012, 0.22), 55, 10, dt);
          spring(sway, within(sideAccel * (heavy ? 0.035 : 0.008), heavy ? 0.4 : 0.12), 45, 9.5, dt);
          spring(swing, Math.abs(off) < 1.4 ? within(off * 0.32, 0.3) : 0, 26, 8, dt);
          const blow = nonNegative(feel?.shock ?? 0);
          if (blow > shock + 0.5) {
            dip.v = within(dip.v - Math.min(2.2, blow * 0.14), 2.2);
            impactKick(pose.position, Math.min(0.14, blow * 0.015), body);
          }
          shock = blow; spring(dip, 0, 150, 17, dt);
          spring(kickSide, 0, 86, 15, dt); spring(kickBack, 0, 76, 14, dt); spring(kickUp, 0, 100, 17, dt); spring(kickRoll, 0, 92, 16, dt); spring(kickPitch, 0, 80, 15, dt);
          const sprint = !heavy && speed > 5.4, fastCurve = fast * fast * (3 - 2 * fast);
          if (sprint && !running) addFovPunch(2.6); running = sprint || (running && speed > 4.7);
          const stride = finite(feel?.stride ?? 0, 0), strideDip = !heavy && speed > 2 && finite(feel?.strideHz ?? 0, 0) > 0 ? Math.sin(stride * Math.PI * 2) * Math.min(0.035, speed * 0.0045) : 0;
          const fovTarget = clamp(base.fov + (base.fovFast - base.fov) * fastCurve + fovPunch + nonNegative(feel?.surge ?? 0) * 6, 35, 100);
          fovPunch = approach(fovPunch, 0, 0.18, dt); fov = clamp(approach(fov, fovTarget, snap ? 1e-4 : 0.22, dt), 35, 100);
          const view = wrap(rig.yaw + swing.x), cp = Math.cos(rig.pitch), sp = Math.sin(rig.pitch);
          back.x = Math.sin(view) * cp; back.y = -sp; back.z = Math.cos(view) * cp; right.x = Math.cos(view); right.z = -Math.sin(view);
          const sideDistance = base.shoulder > 0 ? cast(eye, right, base.shoulder, body.id) : 0;
          const shoulder = base.shoulder > 0 ? Math.min(base.shoulder, Math.max(0, sideDistance - CAMERA_SKIN)) : 0;
          anchor.x = eye.x + right.x * shoulder; anchor.y = eye.y; anchor.z = eye.z + right.z * shoulder;
          const free = cast(eye, back, Math.max(1, reach + surge.x), body.id), safeDistance = Math.max(0, free - CAMERA_SKIN);
          distance = snap ? safeDistance : approach(distance, safeDistance, safeDistance < distance ? 0.045 : 0.34, dt);
          distance = clamp(Math.min(finite(distance, safeDistance), safeDistance), 0, Math.max(0, safeDistance));
          phase = finite(phase + dt * 38, 0); if (phase > 100000) phase -= 100000;
          amplitude = approach(amplitude, 0, 0.16, dt);
          const jolt = Math.sin(phase * 0.83 + 1.1) * amplitude * 0.6;
          desired.x = anchor.x + back.x * Math.max(MIN_CAMERA_DISTANCE, distance + kickBack.x) + right.x * (jolt + kickSide.x);
          desired.y = anchor.y + back.y * Math.max(MIN_CAMERA_DISTANCE, distance + kickBack.x) + kickUp.x + Math.sin(phase) * amplitude + dip.x + strideDip;
          desired.z = anchor.z + back.z * Math.max(MIN_CAMERA_DISTANCE, distance + kickBack.x) + right.z * (jolt + kickSide.x);
          direction.x = desired.x - anchor.x; direction.y = desired.y - anchor.y; direction.z = desired.z - anchor.z;
          const length = Math.hypot(direction.x, direction.y, direction.z);
          if (length > 1e-5 && Number.isFinite(length)) {
            direction.x /= length; direction.y /= length; direction.z /= length;
            const finalDistance = Math.max(0, cast(anchor, direction, length, body.id) - CAMERA_SKIN);
            cam.position.set(anchor.x + direction.x * finalDistance, anchor.y + direction.y * finalDistance, anchor.z + direction.z * finalDistance);
          } else cam.position.set(anchor.x, anchor.y, anchor.z);
          const roll = within(Math.sin(phase * 0.7) * amplitude * 0.09 - sway.x * 0.06 + kickRoll.x, 0.28);
          cam.rotation.set(clamp(rig.pitch + kickPitch.x * 0.12, -1.25, 0.95), view, roll, 'YXZ');
          if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
          cam.updateMatrixWorld();
          snap = false;
        },
      },
    },
  };
}

import { ARCHETYPES } from '../contracts/archetypes.ts';
import type { ArchetypeKey } from '../contracts/archetypes.ts';
import type { GameModule, Services } from '../contracts/loop.ts';
import type { Pose } from '../contracts/entity.ts';

interface Rig { distance: number; height: number; fov: number; fovFast: number; lag: number; shoulder: number; fast: number }
const FOOT: Rig = { distance: 4.2, height: 1.6, fov: 60, fovFast: 70, lag: 0.1, shoulder: 0.45, fast: 7.2 };
const CAR: Rig = { distance: 6.5, height: 2.2, fov: 62, fovFast: 78, lag: 0.16, shoulder: 0, fast: 28 };
const SCOOTER: Rig = { distance: 5, height: 1.9, fov: 64, fovFast: 80, lag: 0.12, shoulder: 0, fast: 17 };
const TIGER: Rig = { distance: 6, height: 2.4, fov: 66, fovFast: 84, lag: 0.14, shoulder: 0, fast: 19 };
const RADIUS = 0.25, REALIGN_AFTER = 1.5;
const approach = (from: number, to: number, tau: number, dt: number): number => to + (from - to) * Math.exp(-dt / Math.max(1e-4, tau));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** A weight on a spring: it lags, overshoots a little and comes to rest. */
interface Spring { x: number; v: number }
const spring = (s: Spring, to: number, stiff: number, damp: number, dt: number): number => {
  for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) { const h = Math.min(left, 1 / 120); s.v += ((to - s.x) * stiff - s.v * damp) * h; s.x += s.v * h; }
  return s.x;
};
const within = (v: number, most: number): number => Math.max(-most, Math.min(most, v));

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
  const surge: Spring = { x: 0, v: 0 }, sway: Spring = { x: 0, v: 0 }, swing: Spring = { x: 0, v: 0 }, dip: Spring = { x: 0, v: 0 };
  /** The picture hangs for a moment after a hard blow; then it catches up. */ let hold = 0, shock = 0, running = false;
  let distance = 4.2, height = 1.6, fov = 60, fovPunch = 0, idle = 0, amplitude = 0, phase = 0, snap = true;
  const rig: CameraRig = { yaw: 0, pitch: -0.12, fixed: null, shake(m) { amplitude = Math.max(amplitude, Math.min(0.45, m)); }, snap() { snap = true; } };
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
            if (p.vehicle === e.vehicle || e.other === p.id) {
              // A blow to the player's own body weighs seventy kilos, not a tonne and a half.
              const strength = e.other === p.id ? Math.min(0.36, e.impulse / 4200) : Math.min(0.32, Math.max(0, (e.impulse - 1500) / 28000));
              if (strength > 0.015) { rig.shake(strength); fovPunch = Math.max(fovPunch, strength * 16); }
              if (strength > 0.1) hold = Math.max(hold, Math.min(0.075, 0.03 + strength * 0.14));
            }
          }),
          s.events.on('footstep', (e) => { if (e.id === s.entities.playerId) dip.v -= Math.min(0.22, 0.02 + e.speed * 0.02); }),
          s.events.on('entity.damaged', (e) => {
            if (e.target === s.entities.playerId) { rig.shake(Math.min(0.28, 0.08 + e.amount * 0.008)); fovPunch = Math.max(fovPunch, 3.5); }
            else if (e.source === s.entities.playerId && e.cause === 'melee') { rig.shake(0.055); fovPunch = Math.max(fovPunch, 1.8); }
          }),
          s.events.on('crowd.startled', (e) => {
            const p = s.entities.get(s.entities.playerId);
            if (!p) return;
            const d = Math.hypot(e.at.x - p.position.x, e.at.z - p.position.z);
            if (d < 8 && e.radius >= 15) { rig.shake(0.09); fovPunch = Math.max(fovPunch, 4.0); }
          }),
        );
      },
      dispose() { for (const u of unsubs.splice(0)) u(); },
      frame: {
        camera({ frameDt: dt, alpha }) {
          frameInput();
          const cam = s.camera;
          if (rig.fixed) {
            const f = rig.fixed;
            cam.position.set(f.x, f.y, f.z); cam.fov = f.fov ?? 60; cam.updateProjectionMatrix(); cam.lookAt(f.tx, f.ty, f.tz);
            return;
          }
          const player = s.entities.get(s.entities.playerId);
          if (!player) return;
          const vehicle = player.vehicle !== null ? s.entities.get(player.vehicle) : null, body = vehicle ?? player;
          if (!s.entities.renderPose(body.id, alpha, pose)) return;
          const kind = vehicle?.archetype as ArchetypeKey | undefined;
          const base = !kind ? FOOT : kind === 'tiger' ? TIGER : kind === 'scooter' || kind === 'kickboard' ? SCOOTER : CAR;
          const size = kind ? ARCHETYPES[kind].size : null;
          const reach = base === CAR && size ? base.distance + Math.max(0, size[0] - 4.9) : base.distance;
          const feel = (s.physics.vehicle(body.id) ?? s.physics.character(body.id))?.feel ?? null, ahead = feel?.accelAhead ?? 0, side = feel?.accelSide ?? 0;
          const speed = Math.hypot(body.velocity.x, body.velocity.z), fast = Math.min(1, speed / base.fast);
          const { dx, dy } = s.input.look;
          rig.yaw = wrap(rig.yaw + dx); rig.pitch = Math.min(0.9, Math.max(-1.2, rig.pitch + dy));
          idle = Math.abs(dx) + Math.abs(dy) > 1e-4 ? 0 : idle + dt;
          if (vehicle && idle > REALIGN_AFTER && speed > 2) {
            const travel = Math.atan2(-body.velocity.x, -body.velocity.z);
            rig.yaw = wrap(rig.yaw + wrap(travel - rig.yaw) * (1 - Math.exp(-dt / 0.45)));
            rig.pitch = approach(rig.pitch, -0.14, 0.6, dt);
          }
          const tall = base.height + (base === CAR && size ? Math.max(0, size[2] - 1.5) * 0.8 : 0), still = !snap && hold > 0, k = snap ? 1e-4 : still ? 1e3 : base.lag;
          hold = Math.max(0, hold - dt);
          if (snap) for (const q of [surge, sway, swing, dip]) q.x = q.v = 0;
          // Speeding up leaves the camera behind, braking brings it close; bends push it outwards, and a drift swings it round to show the flank.
          const heavy = vehicle !== null, off = heavy && speed > 4 ? wrap(Math.atan2(-body.velocity.x, -body.velocity.z) - body.yaw) : 0;
          spring(surge, heavy ? Math.max(-0.5, Math.min(0.75, ahead * 0.06)) : within(ahead * 0.012, 0.22), 55, 10, dt);
          spring(sway, within(side * (heavy ? 0.035 : 0.008), heavy ? 0.4 : 0.12), 45, 9.5, dt);
          spring(swing, Math.abs(off) < 1.4 ? within(off * 0.32, 0.3) : 0, 26, 8, dt);
          const blow = feel?.shock ?? 0; if (blow > shock + 0.5) dip.v -= Math.min(2.2, blow * 0.14); shock = blow; spring(dip, 0, 150, 17, dt);
          // The first strides of a sprint open the view for a moment.
          const sprint = !heavy && speed > 5.4; if (sprint && !running) fovPunch = Math.max(fovPunch, 2.6); running = sprint || (running && speed > 4.7);
          focus.x = approach(focus.x, pose.position.x, k, dt); focus.y = approach(focus.y, pose.position.y, snap ? 1e-4 : still ? 1e3 : base.lag * 1.4, dt); focus.z = approach(focus.z, pose.position.z, k, dt);
          height = approach(height, tall, snap ? 1e-4 : 0.2, dt);
          fovPunch = approach(fovPunch, 0, 0.18, dt);
          fov = approach(fov, base.fov + (base.fovFast - base.fov) * fast ** 1.5 + fovPunch + (feel?.surge ?? 0) * 6, snap ? 1e-4 : 0.25, dt);
          const view = rig.yaw + swing.x, cp = Math.cos(rig.pitch), back = { x: Math.sin(view) * cp, y: -Math.sin(rig.pitch), z: Math.cos(view) * cp };
          const right = { x: Math.cos(view), z: -Math.sin(view) };
          let ox = focus.x, oz = focus.z; const oy = focus.y + height + dip.x;
          if (base.shoulder > 0) {
            const side = s.physics.sphereCast({ x: ox, y: oy, z: oz }, { x: right.x, y: 0, z: right.z }, RADIUS, base.shoulder, body.id);
            ox += right.x * side; oz += right.z * side;
          }
          const free = s.physics.sphereCast({ x: ox, y: oy, z: oz }, back, RADIUS, Math.max(1, reach + surge.x), body.id);
          distance = snap ? free : approach(distance, free, free < distance ? 0.05 : 0.35, dt);
          distance = Math.min(distance, Math.max(free, 0.3) + 0.05);
          phase += dt * 38; amplitude = approach(amplitude, 0, 0.16, dt);
          const jolt = Math.sin(phase * 0.83 + 1.1) * amplitude * 0.6;
          cam.position.set(ox + back.x * distance + right.x * jolt, oy + back.y * distance + Math.sin(phase) * amplitude, oz + back.z * distance + right.z * jolt);
          cam.rotation.set(rig.pitch, view, Math.sin(phase * 0.7) * amplitude * 0.09 - sway.x * 0.06, 'YXZ');
          if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
          cam.updateMatrixWorld();
          snap = false;
        },
      },
    },
  };
}

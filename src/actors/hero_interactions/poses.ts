import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three/webgpu';
import { ankles, bonesOf, level, maskOf, setHip } from '../moves.ts';
import type { Bones } from '../moves.ts';
import { createPose, forwardKinematics, reach, sample, setWorld, turnBone } from '../pose.ts';
import type { Clip, PoseData, Rig } from '../pose.ts';
import type { Detail, Interaction, InteractionSet } from './types.ts';

const sin = Math.sin;
const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));
/** Seconds, radians and metres, in the shared rig's +Z forward space. */
export interface Gesture {
  kind: Interaction;
  detail: Detail;
  time: number;
  look: number;
  pitch: number;
  shutter: number;
  leftGround: number;
  rightGround: number;
  leftFootZ: number;
  rightFootZ: number;
}

/** Preallocated target. Solve at full weight, then blend rotations, never the elbow pole.
 * The latter would flip elbows on the very first frame, even at infinitesimal weights. */
export class InteractionPoses {
  private readonly rig: Rig;
  private readonly b: Bones;
  private readonly clips: InteractionSet['clips'];
  private readonly upper: Float32Array;
  private readonly right: Float32Array;
  private readonly legs: Float32Array;
  private readonly target: PoseData;
  private readonly frame: Clip;
  private readonly ankle: number;
  private readonly palm = new Float32Array(4);
  private readonly head = new Float32Array(4);
  private readonly fingerL: number;
  private readonly fingerR: number;
  private readonly phone = new Group();
  private readonly shell = new Mesh(new BoxGeometry(0.078, 0.157, 0.012), new MeshStandardMaterial({ color: 0x172233, roughness: 0.26 }));
  private readonly glass = new Mesh(new BoxGeometry(0.071, 0.145, 0.002), new MeshStandardMaterial({ color: 0x98dcff, emissive: 0x325583 }));
  private readonly lens = new Mesh(new BoxGeometry(0.025, 0.031, 0.004), new MeshStandardMaterial({ color: 0x46536a, metalness: 0.4 }));

  constructor(set: InteractionSet, root: Group) {
    const rig = this.rig = set.rig, b = this.b = bonesOf(rig), p = this.target = createPose(rig);
    this.clips = set.clips;
    this.upper = maskOf(rig, [b.spine[0]]);
    this.legs = maskOf(rig, [b.l.thigh, b.r.thigh]);
    this.right = maskOf(rig, [b.r.clavicle, b.neck]);
    this.ankle = 0.088 + ankles(rig);
    this.fingerL = rig.index.get('middle_01_l') ?? -1;
    this.fingerR = rig.index.get('middle_01_r') ?? -1;
    this.frame = { name: 'interaction', frames: 1, loop: true, length: 1, r: p.r, hip: p.hip };
    sample(p, set.clips.text, 0);
    forwardKinematics(rig, p);
    this.palm.set(p.wr.subarray(b.r.hand * 4, b.r.hand * 4 + 4));
    this.head.set(rig.bindR.subarray(b.head * 4, b.head * 4 + 4));
    this.glass.position.z = -0.006;
    this.lens.position.set(0.018, 0.054, 0.007);
    this.phone.name = 'hero-phone';
    this.phone.visible = false;
    this.phone.add(this.shell, this.glass, this.lens);
    root.add(this.phone);
  }

  hide(): void { this.phone.visible = false; }
  dispose(): void {
    this.phone.removeFromParent();
    for (const part of [this.shell, this.glass, this.lens]) { part.geometry.dispose(); part.material.dispose(); }
  }

  private arm(s: Bones['r'], x: number, y: number, z: number, out = 0.55): void {
    reach(this.rig, this.target, s.upperarm, s.lowerarm, s.hand, x, y, z, s === this.b.r ? -out : out, -1, -0.35);
  }

  /** Swing the palm towards the contact without changing the roll supplied by the clip. */
  private point(side: Bones['r'], x: number, y: number, z: number): void {
    const tip = side === this.b.l ? this.fingerL : this.fingerR;
    if (tip < 0) return;
    const w = this.target.wt, h = side.hand * 3, i = tip * 3;
    const a = w[i] - w[h], b = w[i + 1] - w[h + 1], c = w[i + 2] - w[h + 2];
    const u = b * z - c * y, v = c * x - a * z, t = a * y - b * x, n = Math.hypot(u, v, t);
    if (n > 1e-6) turnBone(this.rig, this.target, side.hand, u / n, v / n, t / n, Math.atan2(n, a * x + b * y + c * z));
  }

  private gaze(yaw: number, down: number): void {
    const { rig, b, target: p } = this;
    turnBone(rig, p, b.spine[1], 0, 1, 0, yaw * 0.32);
    turnBone(rig, p, b.neck, 0, 1, 0, yaw * 0.36);
    turnBone(rig, p, b.neck, 1, 0, 0, down * 0.42);
    // Remove free-look from the base pose before aiming at a fixed object.
    setWorld(rig, p, b.head, this.head);
    turnBone(rig, p, b.head, 1, 0, 0, down);
    turnBone(rig, p, b.head, 0, 1, 0, yaw);
  }

  /** The squared hip-ankle distance at a right knee angle is thigh² + shin². */
  seatDepth(left: boolean, ground: number): number {
    const limb = left ? this.b.l : this.b.r, t = this.rig.bindT;
    const thigh = limb.thigh * 3, calf = limb.calf * 3, foot = limb.foot * 3, hip = this.b.hip * 3;
    let d2 = 0;
    for (let i = 0; i < 3; i++) d2 += (t[thigh + i] - t[calf + i]) ** 2 + (t[calf + i] - t[foot + i]) ** 2;
    const dy = 0.576 + t[thigh + 1] - t[hip + 1] - this.ankle - ground;
    const dx = (left ? 0.14 : -0.14) - (t[thigh] - t[hip]);
    return clamp(0.025 + t[thigh + 2] - t[hip + 2] + Math.sqrt(Math.max(0, d2 - dy * dy - dx * dx)), 0.3, 0.55);
  }

  private leg(side: Bones['r'], p: PoseData, x: number, y: number, z: number, seated: boolean, weight: number): void {
    const sign = side === this.b.l ? 1 : -1;
    reach(this.rig, p, side.thigh, side.calf, side.foot, x, y, z, sign * (seated ? 0.11 : 0.48), 0.16, 1);
    level(this.rig, p, side.foot, weight);
  }

  apply(base: PoseData, g: Gesture, weight: number): void {
    this.hide();
    if (!(weight > 0)) return;
    const { rig, b, target: p, clips } = this, w = Math.min(1, weight);
    const t = g.time, breath = sin(1.63 * t), sway = sin(t * 0.86), sit = g.kind === 'benchSit';
    const low = g.kind === 'inspectPickup', pet = g.detail === 'pet', plaque = g.detail === 'plaque';
    const l = b.l, r = b.r, phone = g.kind === 'phoneHold', photo = g.kind === 'photoPose';
    p.r.set(base.r);
    p.hip.set(base.hip);
    if (sit) sample(p, clips.sit, t / clips.sit.length);
    else if (g.kind === 'talk') sample(p, clips.talk, t / clips.talk.length, 0.74, this.upper);
    else if (phone || photo) sample(p, clips.text, t / clips.text.length, 1, this.right);
    forwardKinematics(rig, p);
    const hip = b.hip * 3, h = p.wt[hip + 1], z = p.wt[hip + 2];
    const nod = Math.max(0, sin(2.75 * t)) ** 4 * (0.7 + 0.3 * sin(1.2 * t));
    switch (g.kind) {
      case 'benchSit': {
        // 47.75 cm slat top plus the seated pelvis-to-fabric distance.
        setHip(rig, p, 0.014 * sway, 0.576 + 0.003 * breath, 0.025);
        turnBone(rig, p, b.spine[0], 1, 0, 0, 0.09 + 0.025 * breath + 0.32 * (1 - w));
        turnBone(rig, p, b.spine[1], 0, 0, 1, 0.035 * sway);
        this.arm(l, 0.174, 0.653, 0.237 + 0.018 * sway);
        this.arm(r, -0.158, 0.656, 0.267 - 0.012 * sway);
        this.point(l, -0.35, -0.18, 1);
        this.point(r, 0.3, -0.18, 1);
        this.gaze(0.16 * sin(0.66 * t), 0.09 + 0.045 * sway);
        break;
      }
      case 'talk': {
        this.gaze(g.look + 0.03 * sway, g.pitch + nod * 0.145);
        const beat = 0.5 + 0.5 * sin(4.8 * t + sin(2 * t));
        this.arm(r, -0.245 + 0.058 * sway + 0.09 * sin(g.look), h + 0.113 + 0.13 * beat, z + 0.295 + 0.07 * beat);
        this.point(r, 0.48, beat * 0.6, 1);
        break;
      }
      case 'kioskUse':
      case 'doorPush': {
        const door = g.kind === 'doorPush', tap = door ? sin(Math.min(1, t / 0.44) * Math.PI) : (0.5 + 0.5 * sin(12 * t)) ** 3;
        const y = g.detail === 'counter' ? 0.09 : door ? 0.24 : 0.36;
        turnBone(rig, p, b.spine[0], 1, 0, 0, 0.09 + tap * 0.046);
        this.gaze(g.look, door ? 0.025 : 0.21 + 0.02 * breath);
        this.arm(r, -0.135 + 0.05 * sin(4 * t) + 0.25 * sin(g.look), h + y + 0.036 * sin(6 * t), z + 0.411 + tap * 0.077);
        this.point(r, 0.13, door ? 1 : 0.14, door ? 0.28 : 1);
        break;
      }
      case 'phoneHold': {
        this.gaze(-0.15, 0.485 + 0.018 * breath);
        this.arm(r, -0.09, h + 0.285 + 0.012 * breath, z + 0.314, 0.33);
        setWorld(rig, p, r.hand, this.palm);
        break;
      }
      case 'photoPose': {
        const kick = g.shutter, aim = clamp(g.pitch, -0.45, 0.45);
        const y = h + 0.51 - 0.29 * sin(aim) + 0.019 * kick + 0.005 * breath, depth = z + 0.335 - 0.035 * kick;
        this.gaze(0, aim + 0.03 - 0.044 * kick);
        this.arm(l, 0.113, y, depth);
        this.arm(r, -0.113, y, depth);
        this.point(l, -0.57, 0.46, 0.86);
        this.point(r, 0.42, 0.69, 0.86);
        break;
      }
      case 'inspectPickup': {
        const dip = plaque ? 0.108 : pet ? 0.386 : 0.532;
        const stroke = pet ? sin(9.6 * t) : sin(Math.PI * clamp((t - 0.26) / 0.69, 0, 1));
        setHip(rig, p, -0.032, h - dip, z - (plaque ? 0.024 : 0.09));
        turnBone(rig, p, b.hip, 1, 0, 0, plaque ? 0.09 : pet ? 0.58 : 0.71);
        turnBone(rig, p, b.spine[0], 1, 0, 0, plaque ? 0.105 : pet ? 0.46 : 0.51);
        if (!plaque) turnBone(rig, p, b.spine[2], 0, 0, 1, pet ? 0.14 : 0.21);
        this.gaze(g.look, plaque ? 0.25 : 1.05);
        this.arm(l, 0.257, h - dip + 0.048, z + 0.211);
        this.arm(r, -0.134 + stroke * 0.028, plaque ? h + 0.14 : pet ? 0.41 + 0.03 * stroke : 0.342 - 0.149 * stroke, z + 0.482 + 0.052 * stroke);
        this.point(r, 0.12, plaque ? 0 : pet ? -0.42 : -1, pet || plaque ? 1 : 0.36);
        break;
      }
      case 'waveGreet': {
        const wave = sin(12.8 * t);
        this.gaze(g.look, 0.105 * nod);
        this.arm(r, -0.34 - 0.09 * wave, h + 0.637 + 0.025 * breath, z + 0.18, 1.8);
        this.point(r, -0.62 * wave, 1, 0.1);
        break;
      }
    }

    const a = l.foot * 3, d = r.foot * 3, feet = base.wt;
    const lx = feet[a], ly = feet[a + 1], lz = feet[a + 2], rx = feet[d], ry = feet[d + 1], rz = feet[d + 2];
    sample(base, this.frame, 0, w, sit || low ? null : this.upper);
    forwardKinematics(rig, base);
    if (sit || low) {
      // Carry the standing knee directions through the start/end of the solve.
      if (w < 0.25) p.r.set(base.r);
      // Keep the soles on the floor through the entire descent, including partial blends.
      this.leg(l, base, lx + ((sit ? 0.14 : 0.177) - lx) * w, sit ? ly + (this.ankle + g.leftGround - ly) * w : ly, lz + ((sit ? g.leftFootZ : 0.083) - lz) * w, sit, w);
      this.leg(r, base, rx + ((sit ? -0.14 : -0.175) - rx) * w, sit ? ry + (this.ankle + g.rightGround - ry) * w : ry, rz + ((sit ? g.rightFootZ : -0.078) - rz) * w, sit, w);
      if (w < 0.25) {
        const u = w * 4;
        sample(base, this.frame, 0, 1 - u * u * (3 - 2 * u), this.legs);
        forwardKinematics(rig, base);
      }
    }
    if (phone || photo) {
      const hand = r.hand * 3, other = l.hand * 3, pos = this.phone.position;
      if (photo) pos.set((feet[hand] + feet[other]) * 0.5, (feet[hand + 1] + feet[other + 1]) * 0.5 + 0.057, (feet[hand + 2] + feet[other + 2]) * 0.5 + 0.081);
      else pos.set(feet[hand] + 0.022, feet[hand + 1] + 0.094, feet[hand + 2] + 0.05);
      this.phone.rotation.set(photo ? g.pitch - 0.085 * g.shutter : 0.53, phone ? -0.15 : 0, photo ? Math.PI / 2 : 0, 'YXZ');
      this.phone.scale.setScalar(clamp((w - 0.31) * 3, 0, 1));
      this.phone.visible = w > 0.31;
    }
  }

  /** The driver's left hand briefly braces against the door during Hero's existing seat transfer. */
  carDoor(p: PoseData, progress: number, entering: boolean): void {
    if (!(progress > 0 && progress < 1)) return;
    const { rig, b, target: q } = this;
    q.r.set(p.r); q.hip.set(p.hip);
    forwardKinematics(rig, q);
    const h = b.hip * 3, u = entering ? progress : 1 - progress;
    turnBone(rig, q, b.spine[1], 0, 1, 0, 0.3);
    this.arm(b.l, 0.56, q.wt[h + 1] + 0.23, q.wt[h + 2] + 0.22 * u);
    sample(p, this.frame, 0, sin(Math.PI * progress) ** 2, this.upper);
    forwardKinematics(rig, p);
  }
}

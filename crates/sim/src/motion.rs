//! The only code that writes agent poses during a tick.
use crate::abi::{flag, Agent};
use crate::crowd::Mood;
use crate::grid::*;
use crate::math::*;
use crate::nav::NONE;
use crate::traffic::{Mode, SWERVE_SLOPE};
use crate::world::*;

pub const PROXY_ON: f32 = 25.0;
pub const PROXY_OFF: f32 = 32.0;
const BODY: f32 = 0.26;
const WALL: f32 = 0.3;

/// Velocity to go on with. A shove moves people, but it is not their own speed: carried over, it would grow with every tick.
fn own_pace(a: &Agent) -> (f32, f32) {
    let (ux, uz, v) = unit(a.vx, a.vz);
    (ux * v.min(6.5), uz * v.min(6.5))
}

impl World {

    pub fn move_all(&mut self) {
        for i in 0..self.slots.len() {
            if self.slots[i].physics {
                self.track(i);
                continue;
            }
            match self.slots[i].role {
                Role::Free => continue,
                Role::Vehicle => self.move_vehicle(i),
                Role::Ped => self.move_ped(i),
                Role::Officer => self.move_officer(i),
                Role::Flyer => self.move_flyer(i),

            }
            self.track(i);
        }
    }

    /// Counters and flags that depend on the final pose.
    fn track(&mut self, i: usize) {
        if self.slots[i].role == Role::Free {
            return;
        }
        let (x, z) = (self.curr[i].x, self.curr[i].z);
        let s = &mut self.slots[i];
        if dist2(x, z, s.mark_x, s.mark_z) > 4.0 {
            (s.mark_x, s.mark_z, s.still) = (x, z, 0.0);
        } else if !(s.role == Role::Vehicle && self.vehs[i].red) {
            s.still += DT;
        }
        let p = self.player;
        let d = if p.known { dist(x, z, p.x, p.z) } else { f32::MAX };
        let on = self.curr[i].flags & flag::WANTS_PROXY != 0;
        self.set_flag(i, flag::WANTS_PROXY, if on { d < PROXY_OFF } else { d < PROXY_ON });
    }

    fn move_vehicle(&mut self, i: usize) {
        let v = &mut self.vehs[i];
        match v.mode {
            Mode::Parked => {
                v.v = 0.0;
                self.settle(i);
                return;
            }
            Mode::Turn | Mode::Hunt => {

                self.pose_vehicle(i, false);
                return;
            }
            Mode::Drive | Mode::Reverse => {}
        }
        // Side offset: limited by speed, because wheels must roll to move sideways.
        let rate = (v.v * (SWERVE_SLOPE + 0.1)).min(1.8);
        v.off += ((v.off_to - v.off) * 2.4).clamp(-rate, rate) * DT;
        if v.off_to == 0.0 && v.off.abs() < 0.01 {
            v.off = 0.0;
        }
        v.s = (v.s + v.v * DT).min(v.path.end());
        let (x, z) = v.path.eval(v.s);
        let (dx, dz) = {
            let (a, b) = (v.path.eval((v.s - 0.6).max(v.path.start())), v.path.eval((v.s + 0.6).min(v.path.end())));
            let (dx, dz, _) = unit(b.0 - a.0, b.1 - a.1);
            (dx, dz)
        };
        let (x, z) = if v.mode == Mode::Drive { (x - dz * v.off + v.slip.0, z + dx * v.off + v.slip.1) } else { (x - dz * v.off, z + dx * v.off) };
        let (sx, sz, left) = unit(v.slip.0, v.slip.1);
        let left = (left - v.v * 0.4 * DT).max(0.0);
        v.slip = (sx * left, sz * left);
        let done = v.s >= v.path.end() - 0.05;
        if v.v > 0.0 {
            if v.mode == Mode::Reverse { v.ax.reverse(x, z, v.base) } else { v.ax.drive(x, z, v.base) }
        }
        if done {
            v.v = 0.0;
            if v.mode == Mode::Reverse {
                let e = v.turn_edge;
                self.drive_off(i, e);
            }
        }
        self.pose_vehicle(i, false);
    }

    /// Writes the pose of a vehicle from its axles.
    pub fn pose_vehicle(&mut self, i: usize, fresh: bool) {
        let v = &self.vehs[i];
        let (cx, cz) = v.ax.centre();
        let yaw = v.ax.yaw();
        let e = if v.mode == Mode::Drive { v.edge() } else { NONE };
        let y_at = |x: f32, z: f32| self.roads.surface(&self.nav, e, x, z);
        let (yf, yr) = (y_at(v.ax.fx, v.ax.fz), y_at(v.ax.rx, v.ax.rz));
        let (dx, dz) = forward(yaw);
        let hw = self.slots[i].hw;
        let (yright, yleft) = (y_at(cx - dz * hw, cz + dx * hw), y_at(cx + dz * hw, cz - dx * hw));
        let (pitch, mut roll) = (atan2(yf - yr, v.base), atan2(yright - yleft, 2.0 * hw));
        let gear = match v.mode {
            Mode::Reverse => -1.0,
            Mode::Turn | Mode::Hunt => v.gear,
            _ => 1.0,
        };
        let speed = v.v * gear;
        let two_wheels = v.class == 0;
        let a = &mut self.curr[i];
        let y = (yf + yr) * 0.5;
        if fresh {
            (a.x, a.y, a.z, a.yaw, a.pitch, a.roll) = (cx, y, cz, yaw, pitch, roll);
            (a.vx, a.vz, a.speed) = (dx * speed, dz * speed, speed);
            return;
        }
        a.yaw_rate = wrap(yaw - a.yaw) / DT;
        if two_wheels {
            roll = (speed * a.yaw_rate / 9.81).clamp(-0.55, 0.55);
        }
        // Suspension: the body follows the ground and the load change with a short delay.
        let dive = (self.vehs[i].acc * -0.006).clamp(-0.02, 0.05);
        a.pitch += (pitch - dive - a.pitch) * 0.18;
        a.roll += (roll + if two_wheels { 0.0 } else { (speed * a.yaw_rate * -0.006).clamp(-0.05, 0.05) } - a.roll) * 0.15;
        (a.vx, a.vy, a.vz) = ((cx - a.x) / DT, (y - a.y) / DT, (cz - a.z) / DT);
        (a.x, a.y, a.z, a.yaw, a.speed) = (cx, y, cz, wrap(yaw), speed);
        a.anim = wrap(a.anim + speed * DT / 0.33);
    }
    fn settle(&mut self, i: usize) {
        let a = &mut self.curr[i];
        (a.vx, a.vy, a.vz, a.yaw_rate, a.speed) = (0.0, 0.0, 0.0, 0.0, 0.0);
    }

    fn move_ped(&mut self, i: usize) {
        let a = self.curr[i];
        let p = &mut self.peds[i];
        let down = p.mood == Mood::Down;
        let (mut vx, mut vz) = own_pace(&a);
        if down {
            // Sliding to a halt.
            let (ux, uz, v) = unit(p.fell.0, p.fell.1);
            let v = (v - 9.0 * DT).max(0.0);
            p.fell = (ux * v, uz * v);
            (vx, vz) = p.fell;
        } else {
            let rate = if matches!(p.mood, Mood::Dodge | Mood::Flee) { 16.0 } else { 5.0 };
            let (ux, uz, d) = unit(p.want.0 - vx, p.want.1 - vz);
            let step = d.min(rate * DT);
            vx += ux * step;
            vz += uz * step;
        }
        let (x, z) = (a.x + vx * DT, a.z + vz * DT);
        let edge = if matches!(p.mood, Mood::Walk | Mood::Wait | Mood::Idle) { p.edge } else { NONE };
        self.place_walker(i, x, z, edge, if down { 0.0 } else { 1.0 }, 7.0);
    }

    fn move_officer(&mut self, i: usize) {
        let a = self.curr[i];
        let down = self.peds[i].mood == Mood::Down;
        let (mut vx, mut vz) = own_pace(&a);
        if down {
            let p = &mut self.peds[i];
            let (ux, uz, v) = unit(p.fell.0, p.fell.1);
            let v = (v - 9.0 * DT).max(0.0);
            p.fell = (ux * v, uz * v);
            (vx, vz) = p.fell;
        } else {
            let w = self.units[i].want;
            let (ux, uz, d) = unit(w.0 - vx, w.1 - vz);
            let step = d.min(9.0 * DT);
            vx += ux * step;
            vz += uz * step;
        }
        let (x, z) = (a.x + vx * DT, a.z + vz * DT);
        let edge = self.officer_edge(i, x, z);
        self.place_walker(i, x, z, edge, if down { 0.0 } else { 1.0 }, 9.0);
    }

    fn move_flyer(&mut self, i: usize) {
        let u = self.units[i];
        let a = &mut self.curr[i];
        // A dive is fast and direct, everything else is smooth.
        let quick = len(u.want.0, u.want.1).max(u.climb.abs()) > 18.5 || a.vy < -9.0;
        // The eagle digs its claws in where it lands.
        let landed = u.phase == crate::flyer::DOWN && self.slots[i].arch == crate::archetype::EAGLE;
        let rate = if quick || landed { 90.0 } else { 7.0 } * DT;
        let (ux, uz, d) = unit(u.want.0 - a.vx, u.want.1 - a.vz);
        a.vx += ux * d.min(rate);
        a.vz += uz * d.min(rate);
        a.vy = approach(a.vy, u.climb, if quick { 90.0 } else { 12.0 } * DT);
        a.x += a.vx * DT;
        a.z += a.vz * DT;
        let ground = self.nav.height(a.x, a.z);
        let y = a.y + a.vy * DT;
        if y < ground {
            a.vy = 0.0;
        }
        a.y = y.max(ground);
        a.speed = len(a.vx, a.vz);
        let to = if a.speed > 1.0 { wrap(yaw_of(a.vx, a.vz) - a.yaw).clamp(-3.0 * DT, 3.0 * DT) } else { 0.0 };
        a.yaw = wrap(a.yaw + to);
        a.yaw_rate = to / DT;
        a.pitch += ((a.vy * 0.03 - a.speed * 0.02).clamp(-0.9, 0.5) - a.pitch) * 0.1;
        a.roll += ((a.yaw_rate * a.speed * 0.05).clamp(-0.6, 0.6) - a.roll) * 0.08;
        a.anim += DT;
        a.anim -= a.anim.floor();
    }

    /// Moves someone on foot to x, z after separating them from bodies and walls, and writes the pose.
    pub fn place_walker(&mut self, i: usize, x: f32, z: f32, edge: u32, turn: f32, turn_rate: f32) {
        let a = self.curr[i];
        let (mut px, mut pz) = (0.0f32, 0.0f32);
        self.grid.near(x, z, 7.5, |_, b| {
            if b.slot == i as u32 || (b.y - a.y).abs() > 2.0 || (b.slot != NO_SLOT && self.slots[b.slot as usize].role == Role::Flyer && len(b.vx, b.vz) > 2.0) {
                return;
            }
            if b.hl > 0.45 {
                let (nx, nz, d) = b.away(x, z);
                let bird = b.slot != NO_SLOT && self.slots[b.slot as usize].role == Role::Flyer;
                if bird && self.slots[i].role == Role::Officer {
                    return;
                }
                if d < BODY {
                    // The eagle has a span of 14 m: it shoves people aside, it does not shoot them away.
                    let k = if bird { (BODY - d).min(0.03) } else { BODY - d };
                    px += nx * k;
                    pz += nz * k;
                }
                return;
            }
            let (nx, nz, d) = unit(x - b.x, z - b.z);
            if d < 2.0 * BODY {
                let (nx, nz) = if d < 1e-3 { forward(i as f32) } else { (nx, nz) };
                // Each of the two gives way by half. The player does not move for the crowd.
                let k = (2.0 * BODY - d) * if b.kind == BodyKind::Player { 1.0 } else { 0.5 };
                px += nx * k;
                pz += nz * k;
            }
        });
        let (ux, uz, d) = unit(px, pz);
        let d = d.min(0.12);
        let (mut nx, mut nz) = (x + ux * d, z + uz * d);
        // Walls
        let y = a.y;
        let moved = dist(a.x, a.z, nx, nz);
        let s = &mut self.slots[i];
        if s.wall_slack > moved {
            s.wall_slack -= moved;
        } else {
            if moved > 1e-4 && self.nav.wall_hit(a.x, a.z, nx, nz, y) {
                (nx, nz) = (a.x, a.z);
            }
            (nx, nz, _) = self.nav.push_out(nx, nz, y, WALL);
            if self.nav.wall_hit(a.x, a.z, nx, nz, y) {
                (nx, nz) = (a.x, a.z);
            }
            self.slots[i].wall_slack = (self.nav.wall_distance(nx, nz, y, 3.0) - WALL - 0.02).max(0.0);
        }
        let ground = self.roads.surface(&self.nav, edge, nx, nz);
        let c = &mut self.curr[i];
        let (vx, vz) = ((nx - a.x) / DT, (nz - a.z) / DT);
        let speed = len(vx, vz);
        if turn > 0.0 && speed > 0.25 {
            let to = wrap(yaw_of(vx, vz) - a.yaw);
            let step = to.clamp(-turn_rate * DT, turn_rate * DT);
            c.yaw = wrap(a.yaw + step);
            c.yaw_rate = step / DT;
        } else {
            c.yaw_rate = 0.0;
        }
        c.y = approach(a.y, ground, (0.5 + speed) * 1.2 * DT + (ground - a.y).abs() * 0.2);
        (c.x, c.z, c.vx, c.vz, c.speed) = (nx, nz, vx, vz, speed);
        c.vy = (c.y - a.y) / DT;
        // One cycle is two steps: 1.4 m when walking, longer when running.
        c.anim += speed * DT / lerp(1.35, 2.5, ((speed - 1.5) / 3.5).clamp(0.0, 1.0));
        c.anim -= c.anim.floor();
    }
}

//! Drones watch from above. The eagle circles, warns, dives and is slow to get up again.
use crate::abi::{behaviour as bh, *};
use crate::archetype::*;
use crate::math::*;
use crate::nav::NONE;
use crate::pursuit::*;
use crate::route::*;
use crate::world::*;

pub const HOVER: f32 = 12.0;
/// Seconds a drone can follow the player, and seconds until the next one takes off.
const AIRTIME: f32 = 22.0;
const RECHARGE: f32 = 25.0;
/// Dives before the eagle has to rest, and seconds until it is back.
const DIVES: u8 = 3;
const ROOST: f32 = 60.0;
const SOAR: f32 = 32.0;
const WARN: f32 = 1.2;
const DIVE: f32 = 24.0;
const GROUNDED: f32 = 2.5;
const CIRCLE: u8 = 0;
const WARNING: u8 = 1;
const DIVING: u8 = 2;
pub const DOWN: u8 = 3;

impl World {
    pub fn spawn_flyer(&mut self, arch: u32) -> Option<usize> {
        let p = self.player;
        let (far, high) = if arch == EAGLE { (120.0, SOAR + 10.0) } else { (62.0, HOVER + 10.0) };
        // From behind, and never inside the picture: buildings do not hide something this high.
        for _ in 0..8 {
            let (s, c) = sin_cos(self.pursuit.turn(1.3));
            let (dx, dz) = (-p.tx * c + p.tz * s, -p.tz * c - p.tx * s);
            let (x, z) = (p.x + dx * far, p.z + dz * far);
            if self.in_view_cone(x, z) {
                continue;
            }
            let i = self.take_slot(Role::Flyer, arch)?;
            let y = self.nav.height(x, z).max(self.nav.roof(x, z)) + high;
            let a = &mut self.curr[i];
            (a.x, a.y, a.z, a.yaw) = (x, y, z, yaw_of(-dx, -dz));
            self.announce(i);
            return Some(i);
        }
        None
    }

    pub fn think_flyer(&mut self, i: usize, mine: bool) {
        self.units[i].timer = (self.units[i].timer - DT).max(0.0);
        if self.slots[i].arch == EAGLE {
            self.think_eagle(i);
        } else if mine {
            self.think_drone(i);
        }
    }

    fn fly_to(&mut self, i: usize, x: f32, y: f32, z: f32, top: f32) {
        let a = self.curr[i];
        let (dx, dz, d) = unit(x - a.x, z - a.z);
        let v = top.min(d * 1.2);
        self.units[i].want = (dx * v, dz * v);
        self.units[i].climb = ((y - a.y) * 1.5).clamp(-6.0, 9.0);
    }
    /// Safe height here and a little further on.
    fn cruise(&self, i: usize, over: f32) -> f32 {
        let a = &self.curr[i];
        let (dx, dz) = (a.vx * 0.8, a.vz * 0.8);
        let ground = self.nav.height(a.x, a.z);
        let roof = self.nav.roof(a.x, a.z).max(self.nav.roof(a.x + dx, a.z + dz)).max(self.nav.roof(a.x + dx * 0.5, a.z + dz * 0.5));
        (ground + over).max(roof + 3.0)
    }

    fn think_drone(&mut self, i: usize) {
        let u = self.units[i];
        let p = self.player;
        let y = self.cruise(i, HOVER);
        // The battery ends the show: that is the moment to disappear.
        if u.sees && u.duty != Duty::Return {
            self.units[i].door += DECIDE_DT;
            if self.units[i].door > AIRTIME {
                self.pursuit.drone_in = RECHARGE;
                self.send_home(i);
                return;
            }
        }

        if u.duty == Duty::Return {
            let a = self.curr[i];
            let (dx, dz, _) = unit(a.x - p.x, a.z - p.z);
            self.fly_to(i, a.x + dx * 60.0, y + 15.0, a.z + dz * 60.0, 12.0);
            self.behaviour(i, bh::RETURN, NONE);
            return;
        }
        let (x, z, state) = if u.sees {
            // It circles the player and swings out now and then. Two drones keep to different sides.
            let t = self.tick as f32 / 60.0;
            let (s, c) = sin_cos(wrap(t * 0.45 + i as f32 * 2.4));
            let r = 10.0 + 6.0 * sin_cos(wrap(t * 0.31 + i as f32)).0;
            (p.x + c * r, p.z + s * r, bh::CHASE)
        } else {
            let k = if self.pursuit.team == Team::Chase { ROAD } else { [ROAD, CUT_A, CUT_B][i % 3] };
            let f = &self.router.fields[k];
            let b = self.pursuit.belief;
            let g = if self.pursuit.engaged && self.pursuit.since < 10.0 {
                // A fresh trail: on in the direction in which the player left, a little to and fro.
                let (t, v) = (self.pursuit.since, self.pursuit.vel);
                let (ux, uz, _) = unit(v.0, v.1);
                let sway = 9.0 * sin_cos(wrap(t * 1.3 + i as f32 * 2.4)).0;
                (b[0] + v.0 * t - uz * sway, b[2] + v.1 * t + ux * sway)
            } else if f.wanted {
                f.goal()
            } else {
                (b[0], b[2])
            };
            (g.0, g.1, if self.pursuit.team == Team::Search { bh::SEARCH } else { bh::PATROL })
        };
        self.fly_to(i, x, y, z, 14.0);
        self.behaviour(i, state, NONE);
    }

    fn think_eagle(&mut self, i: usize) {
        let u = self.units[i];
        let (a, p, b) = (self.curr[i], self.player, self.pursuit.belief);
        let ground = self.nav.height(a.x, a.z);
        if u.duty == Duty::Stunned || u.phase == DOWN {
            self.units[i].want = (0.0, 0.0);
            self.units[i].climb = ((ground - a.y) * 4.0).clamp(-20.0, 4.0);
            self.behaviour(i, if u.duty == Duty::Stunned { bh::STUNNED } else { bh::DIVE }, NONE);
            if u.timer <= 0.0 {
                self.units[i].phase = CIRCLE;
                self.units[i].timer = 7.0;
                self.units[i].dives += 1;
                if u.duty != Duty::Stunned && self.units[i].dives >= DIVES {
                    self.pursuit.eagle_in = ROOST;
                    self.send_home(i);
                }
                if u.duty == Duty::Stunned {
                    self.send_home(i);
                }
            }
            return;
        }
        if u.duty == Duty::Return {
            let (dx, dz, _) = unit(a.x - p.x, a.z - p.z);
            self.fly_to(i, a.x + dx * 90.0, self.cruise(i, SOAR + 15.0), a.z + dz * 90.0, 18.0);
            self.behaviour(i, bh::RETURN, NONE);
            return;
        }
        match u.phase {
            CIRCLE => {
                let (dx, dz, _) = unit(a.x - b[0], a.z - b[2]);
                // Ahead on a ring of 40 m around the last known place.
                let (s, c) = sin_cos(0.6);
                let (x, z) = (b[0] + (dx * c - dz * s) * 40.0, b[2] + (dx * s + dz * c) * 40.0);
                self.fly_to(i, x, self.cruise(i, SOAR), z, 17.0);
                self.behaviour(i, bh::CIRCLE, NONE);
                if u.timer <= 0.0 && u.sees && self.pursuit.team == Team::Chase && dist2(a.x, a.z, p.x, p.z) < 65.0 * 65.0 {
                    self.units[i].phase = WARNING;
                    self.units[i].timer = WARN;
                }
            }
            WARNING => {
                self.units[i].want = (a.vx * 0.9, a.vz * 0.9);
                self.units[i].climb = 1.5;
                self.behaviour(i, bh::DIVE_WARNING, NONE);
                if u.timer <= 0.0 {
                    // It aims where the player will be, so a change of direction or a van in between saves the player.
                    let t = len(dist(a.x, a.z, p.x, p.z), a.y - p.y) / DIVE * 0.85;
                    let (x, z) = (p.x + p.vx * t, p.z + p.vz * t);
                    let y = self.nav.height(x, z);
                    if u.sees && self.nav.sight([a.x, a.y, a.z], [x, y + 1.0, z]) {
                        self.units[i].goal = [x, y, z];
                        self.units[i].phase = DIVING;
                        self.units[i].timer = 4.0;
                    } else {
                        self.units[i].phase = CIRCLE;
                        self.units[i].timer = 2.0;
                    }
                }
            }
            _ => self.dive(i),
        }
    }

    fn dive(&mut self, i: usize) {
        let a = self.curr[i];
        let p = self.player;
        // It corrects its aim until the last moments.
        let far = len(dist(a.x, a.z, p.x, p.z), a.y - p.y);
        if far > 16.0 && self.units[i].timer > 0.5 && self.nav.sight([a.x, a.y, a.z], [p.x, p.y + 1.2, p.z]) {
            let t = far / DIVE * 0.9;
            let (x, z) = (p.x + p.vx * t, p.z + p.vz * t);
            self.units[i].goal = [x, self.nav.height(x, z), z];
        }
        let g = self.units[i].goal;

        let (dx, dy, dz) = (g[0] - a.x, g[1] - a.y, g[2] - a.z);
        let d = (dx * dx + dy * dy + dz * dz).sqrt().max(1e-3);
        let v = DIVE.min(d / DT);
        self.units[i].want = (dx / d * v, dz / d * v);
        self.units[i].climb = dy / d * v;
        self.behaviour(i, bh::DIVE, NONE);
        // Something tall in the way?
        let mut van = None;
        self.grid.near(a.x, a.z, 9.0, |_, b| {
            if b.slot == crate::grid::NO_SLOT || b.kind != crate::grid::BodyKind::Vehicle || !self.units[b.slot as usize].on {
                return;
            }
            let top = b.y + get(self.slots[b.slot as usize].arch).height;
            if b.away(a.x, a.z).2 < 1.3 && a.y < top + 0.8 {
                van = Some(b.slot as usize);
            }
        });
        if let Some(k) = van {
            self.units[i].duty = Duty::Stunned;
            self.units[i].timer = 4.0;
            self.units[i].phase = DOWN;
            self.units[k].duty = Duty::Stunned;
            self.units[k].timer = 4.0;
            self.vehs[k].clear_plan();
            self.vehs[k].v = 0.0;
            self.vehs[k].mode = crate::traffic::Mode::Parked;
            let id = self.curr[k].id;
            self.emit(event::BOSS_HIT, a.id, id, a.x, a.y, a.z, 1.0);
            self.land(i, (a.x, a.z));
            if self.pursuit.level == 5 {
                let b = self.pursuit.belief;
                self.set_warning(4, b);
                // The birds and the vans that saw it happen leave the job to the next team.
                self.units[i].retire = f32::MAX;
            }
            return;
        }
        if d < 0.8 || self.units[i].timer <= 0.0 {
            let p = self.player;
            if dist2(a.x, a.z, p.x, p.z) < 2.8 * 2.8 && (p.y - g[1]).abs() < 2.5 {
                self.emit(event::BOSS_HIT, a.id, p.id, p.x, p.y, p.z, 1.0);
            }
            self.units[i].phase = DOWN;
            self.units[i].timer = GROUNDED;
            self.land(i, (g[0], g[2]));
        }
    }
    /// The landing scares everyone around and throws the nearest over.
    fn land(&mut self, i: usize, at: (f32, f32)) {
        for k in 0..self.slots.len() {
            if k == i || self.slots[k].role != Role::Ped || self.slots[k].physics {
                continue;
            }
            let (nx, nz, d) = unit(self.curr[k].x - at.0, self.curr[k].z - at.1);
            if d < 3.5 {
                self.knock_down(k, 5.0, nx * 3.0, nz * 3.0);
            } else if d < 18.0 {
                self.scare(k, 0.9 - d * 0.03, at);
            }
        }
    }
}

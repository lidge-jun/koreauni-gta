//! Assistants on foot: straight at the player when nothing is in between, otherwise over pavements, stairs and passages.
use crate::abi::{behaviour as bh, flag};
use crate::crowd::Mood;
use crate::grid::*;
use crate::math::*;
use crate::nav::{edge_flag as ef, NONE};
use crate::pursuit::*;
use crate::world::*;

const RUN: f32 = 5.4;

impl World {
    pub fn think_officer(&mut self, i: usize, mine: bool) {
        if self.check_strike(i) {
            self.peds[i].timer = self.peds[i].timer.min(4.0);
            return;
        }
        self.units[i].timer = (self.units[i].timer - DT).max(0.0);
        self.units[i].slow = (self.units[i].slow - DT).max(0.0);
        if self.peds[i].mood == Mood::Down {
            self.peds[i].timer -= DT;
            if self.peds[i].timer <= 0.0 {
                self.peds[i].mood = Mood::Walk;
                self.set_flag(i, flag::DOWNED, false);
            }
            self.behaviour(i, bh::DOWN, NONE);
            return;
        }
        if !mine {
            return;
        }
        let u = self.units[i];
        let a = self.curr[i];
        let b = self.pursuit.belief;
        let k = u.field as usize;
        let parent = if u.parent > 1 { self.resolve(u.parent) } else { None };
        let home = u.duty == Duty::Return;
        let team = self.pursuit.team;
        let (goal, speed, state) = if let Some(c) = parent.filter(|_| home || self.boarding()) {
            // Back to the car.
            let q = self.curr[c];
            let (fx, fz) = forward(q.yaw);
            let body = Body { x: q.x, z: q.z, dx: fx, dz: fz, hl: self.slots[c].hl, hw: self.slots[c].hw, ..Default::default() };
            if body.away(a.x, a.z).2 < 0.6 {
                self.units[c].crew += 1;
                self.units[c].crew_out = self.units[c].crew_out.saturating_sub(1);
                self.remove(i);
                return;
            }
            (Some((q.x, q.z)), if home { 2.4 } else { RUN }, bh::RETURN)
        } else if home {
            (self.walk_off(i), 1.7, bh::RETURN)
        } else if u.sees && self.can_run_to(i, self.player.x, self.player.y, self.player.z, 30.0) {
            let p = self.player;
            let t = (dist(a.x, a.z, p.x, p.z) / 6.5).min(0.8);
            let (x, z) = (p.x + p.vx * t, p.z + p.vz * t);
            let ahead = !self.nav.wall_hit(a.x, a.z, x, z, a.y);
            (Some(if ahead { (x, z) } else { (p.x, p.z) }), RUN, bh::CHASE)
        } else {
            let speed = match team {
                Team::Chase => RUN,
                Team::Search => 4.2,
                _ => 3.6,
            };
            let state = match team {
                Team::Chase if k == crate::route::WALK => bh::CHASE,
                Team::Chase => bh::INTERCEPT,
                Team::Suspicious if u.sees => bh::SUSPICIOUS,
                Team::Search => bh::SEARCH,
                _ => bh::PATROL,
            };
            let aim = self.walk_aim(i, k).or_else(|| (team == Team::Chase && self.can_run_to(i, b[0], b[1], b[2], 60.0)).then_some((b[0], b[2])));
            // Someone who has just noticed the player stops and looks.
            (aim, if state == bh::SUSPICIOUS { 1.2 } else { speed }, state)
        };
        let want = match goal {
            Some((x, z)) => {
                let (dx, dz, d) = unit(x - a.x, z - a.z);
                self.run_through(i, dx, dz, speed.min(d * 4.0))
            }
            None => (0.0, 0.0),
        };
        self.units[i].want = want;
        let e = self.units[i].edge;
        self.behaviour(i, state, e);
        // Nobody gets stuck for ever.
        let trying = len(want.0, want.1) > 1.0;
        let u = &mut self.units[i];
        u.stuck = if trying && a.speed < 0.5 { u.stuck + DECIDE_DT } else { 0.0 };
    }

    fn can_run_to(&self, i: usize, x: f32, y: f32, z: f32, max: f32) -> bool {
        let a = &self.curr[i];
        dist2(a.x, a.z, x, z) < max * max && (a.y - y).abs() < 2.5 && !self.nav.wall_hit(a.x, a.z, x, z, a.y)
    }

    /// The edge whose surface carries this person: only bridges and underpasses matter.
    pub fn officer_edge(&self, i: usize, x: f32, z: f32) -> u32 {
        let e = self.units[i].edge;
        if e == NONE || !self.roads.elevated[e as usize] {
            return NONE;
        }
        let d = self.nav.edges[e as usize];
        let (p, q) = (self.nav.nodes[d.from as usize], self.nav.nodes[d.to as usize]);
        if seg_point(x, z, p.x, p.z, q.x, q.z).1 < (d.hw + 1.0) * (d.hw + 1.0) { e } else { NONE }
    }

    /// Next point to run to on the way to the target of a field.
    fn walk_aim(&mut self, i: usize, k: usize) -> Option<(f32, f32)> {
        if !self.router.fields[k].ready {
            return None;
        }
        let a = self.curr[i];
        let mut e = self.units[i].edge;
        let off = |e: u32| {
            let d = self.nav.edges[e as usize];
            let (p, q) = (self.nav.nodes[d.from as usize], self.nav.nodes[d.to as usize]);
            seg_point(a.x, a.z, p.x, p.z, q.x, q.z).1
        };
        if e == NONE || off(e) > (self.nav.edges[e as usize].hw + 2.5).powi(2) {
            let found = self.roads.nearest(&self.nav, a.x, a.z, 40.0, |e| {
                let d = self.nav.edges[e as usize];
                if d.flags & ef::WALK == 0 || self.cost_from(k, e, 0.0) == f32::MAX {
                    return false;
                }
                let (p, q) = (self.nav.nodes[d.from as usize], self.nav.nodes[d.to as usize]);
                let (t, _) = seg_point(a.x, a.z, p.x, p.z, q.x, q.z);
                let (x, z) = (lerp(p.x, q.x, t), lerp(p.z, q.z, t));
                (self.roads.surface(&self.nav, e, x, z) - a.y).abs() < 2.5 && !self.nav.wall_hit(a.x, a.z, x, z, a.y)
            });
            e = found?.0;
        }
        let len = self.nav.edges[e as usize].len;
        let mut at = self.along(e, a.x, a.z);
        let back = self.roads.walk_rev[e as usize];
        if back != NONE && self.cost_from(k, back, len - at) + 0.4 < self.cost_from(k, e, at) {
            (e, at) = (back, len - at);
        }
        let n = self.nav.nodes[self.nav.edges[e as usize].to as usize];
        let on_target = {
            let f = &self.router.fields[k];
            e == f.edge || self.roads.walk_rev[e as usize] == f.edge
        };
        let target = {
            let f = &self.router.fields[k];
            if e == f.edge { f.t * len } else { (1.0 - f.t) * len }
        };
        let arrives = on_target && target >= at - 1.0;
        if !arrives && dist2(a.x, a.z, n.x, n.z) < 2.2 {
            let mut best = (f32::MAX, NONE);
            for q in n.first..n.first + n.count {
                if self.nav.edges[q as usize].flags & ef::WALK != 0 {
                    let c = self.cost_from(k, q, 0.0);
                    if c < best.0 {
                        best = (c, q);
                    }
                }
            }
            if best.1 != NONE {
                (e, at) = (best.1, 0.0);
            }
        }
        self.units[i].edge = e;
        let d = self.nav.edges[e as usize];
        let (p, u) = (self.nav.nodes[d.from as usize], self.roads.dir[e as usize]);
        let to = if arrives { target } else { (at + 3.5).min(d.len) };
        Some((p.x + u.0 * to, p.z + u.1 * to))
    }

    /// Leaves along the pavement, away from the player.
    fn walk_off(&mut self, i: usize) -> Option<(f32, f32)> {
        let a = self.curr[i];
        let p = self.player;
        let (ux, uz, _) = unit(a.x - p.x, a.z - p.z);
        let mut e = self.units[i].edge;
        if e == NONE {
            e = self.roads.nearest(&self.nav, a.x, a.z, 40.0, |e| self.nav.edges[e as usize].flags & ef::WALK != 0)?.0;
            let q = self.roads.dir[e as usize];
            let back = self.roads.walk_rev[e as usize];
            if back != NONE && q.0 * ux + q.1 * uz < 0.0 {
                e = back;
            }
        }
        let n = self.nav.nodes[self.nav.edges[e as usize].to as usize];
        if dist2(a.x, a.z, n.x, n.z) < 2.2 {
            let mut best = (f32::MIN, e);
            for q in n.first..n.first + n.count {
                let d = self.roads.dir[q as usize];
                let s = d.0 * ux + d.1 * uz;
                if self.nav.edges[q as usize].flags & ef::WALK != 0 && s > best.0 {
                    best = (s, q);
                }
            }
            e = best.1;
        }
        self.units[i].edge = e;
        let d = self.nav.edges[e as usize];
        let at = (self.along(e, a.x, a.z) + 3.0).min(d.len);
        let (q, u) = (self.nav.nodes[d.from as usize], self.roads.dir[e as usize]);
        Some((q.x + u.0 * at, q.z + u.1 * at))
    }

    /// Picks the clearest heading near the wanted one. A dense crowd costs speed, and a collision costs more.
    fn run_through(&mut self, i: usize, dx: f32, dz: f32, speed: f32) -> (f32, f32) {
        let a = self.curr[i];
        if speed < 0.2 {
            return (0.0, 0.0);
        }
        let mut near = [(0.0f32, 0.0f32, 0.0f32); 16];
        let mut n = 0;
        let mut bump = 0.0f32;
        // The side of a car right in front: direction away from it, and how far along this side we are.
        let mut side = (0.45f32, 0.0f32, 0.0f32, 0.0f32);
        // People in panic who run across or towards the way: nobody can sprint through that.
        let mut panic = 0.0f32;
        self.grid.near(a.x, a.z, 5.5, |_, b| {
            // They duck under the wings of the eagle when it sits.
            let bird = b.slot != NO_SLOT && self.slots[b.slot as usize].role == Role::Flyer;
            if b.slot == i as u32 || bird || b.kind == BodyKind::Player || (b.y - a.y).abs() > 2.0 || n == near.len() {
                return;
            }
            let (px, pz, r) = if b.hl > 0.45 {
                let (nx, nz, d) = b.away(a.x, a.z);
                if d < side.0 && nx * dx + nz * dz < -0.2 {
                    side = (d, nx, nz, -(a.x - b.x) * nz + (a.z - b.z) * nx);
                }
                (a.x - nx * d.max(0.0), a.z - nz * d.max(0.0), 0.35)
            } else {
                (b.x, b.z, 0.55)
            };
            let d2 = dist2(px, pz, a.x, a.z);
            let bolting = b.kind == BodyKind::Ped && b.slot != NO_SLOT && self.slots[b.slot as usize].role == Role::Ped && self.peds[b.slot as usize].mood == Mood::Flee;
            if bolting && d2 < 30.0 {
                let (ux, uz, d) = unit(b.x - a.x, b.z - a.z);
                let closing = (a.vx - b.vx) * ux + (a.vz - b.vz) * uz;
                if ux * dx + uz * dz > 0.3 && closing > 2.0 {
                    panic += 1.0 - d / 7.0;
                }
            }
            if d2 > 10.0 {
                return;
            }
            if b.hl <= 0.45 && d2 < 0.56 {
                let (ux, uz, _) = unit(b.x - a.x, b.z - a.z);
                if (a.vx - b.vx) * ux + (a.vz - b.vz) * uz > 3.2 {
                    bump = bump.max(if bolting { 1.0 } else { 0.55 });
                }
            }
            near[n] = (px - a.x, pz - a.z, r);
            n += 1;
        });
        if bump > 0.0 && self.units[i].slow <= 0.0 {
            self.units[i].slow = bump;
        }
        // Pushing against it leads nowhere: along the side, to the end that lies nearer to the goal.
        let (dx, dz) = if side.0 < 0.45 {
            let (tx, tz) = (-side.2, side.1);
            let lean = dx * tx + dz * tz;
            let s = if lean.abs() > 0.35 { lean.signum() } else if side.3 >= 0.0 { 1.0 } else { -1.0 };
            // A little outwards, so that the shoulder does not drag along the paint.
            let (ux, uz, _) = unit(tx * s + side.1 * 0.15, tz * s + side.2 * 0.15);
            (ux, uz)
        } else {
            (dx, dz)
        };
        let mut best = (f32::MAX, dx, dz, 0.0);
        for (k, ang) in [0.0f32, 0.4, -0.4, 0.8, -0.8, 1.25, -1.25].iter().enumerate() {
            let (s, c) = sin_cos(*ang);
            let (ux, uz) = (dx * c + dz * s, -dx * s + dz * c);
            let mut load = 0.0;
            for q in &near[..n] {
                let along = q.0 * ux + q.1 * uz;
                let side = (-q.0 * uz + q.1 * ux).abs();
                if along > 0.0 && side < q.2 + 0.1 {
                    load += 1.0 / (0.6 + along);
                }
            }
            let mut score = ang.abs() * 0.7 + load;
            if k > 0 && self.nav.wall_hit(a.x, a.z, a.x + ux * 1.6, a.z + uz * 1.6, a.y) {
                score += 3.0;
            }
            if score < best.0 {
                best = (score, ux, uz, load);
            }
        }
        let crowd = near[..n].iter().filter(|q| q.2 > 0.5 && q.0 * dx + q.1 * dz > 0.0).count() as f32;
        let mut v = speed / (1.0 + 0.10 * crowd + 0.35 * best.3 + 0.45 * panic);
        if self.units[i].slow > 0.0 {
            v *= 0.35;
        }
        (best.1 * v, best.2 * v)
    }
}

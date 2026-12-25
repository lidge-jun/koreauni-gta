//! Pedestrians: walking the pavement network, crossing, groups, and fear.
use crate::abi::{behaviour as bh, event, flag};
use crate::archetype::*;
use crate::grid::*;
use crate::junction::Light;
use crate::math::*;
use crate::nav::{edge_flag as ef, NONE};
use crate::world::*;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Mood {
    #[default]
    Walk,
    /// Standing at a crossing.
    Wait,
    Idle,
    /// Jumping out of the way of a vehicle.
    Dodge,
    Flee,
    Cower,
    Down,
    /// Heading back to the pavement network.
    Rejoin,
}
#[derive(Clone, Copy, Debug, Default)]
pub struct Ped {
    pub mood: Mood,
    pub edge: u32,
    pub next: u32,
    /// Preferred distance to the right of the edge.
    pub lat: f32,
    pub pace: f32,
    pub leader: u32,
    pub rank: u8,
    pub mates: u8,
    pub phone: bool,
    pub owns_umbrella: bool,
    pub timer: f32,
    pub idle_in: f32,
    pub waited: f32,
    pub panic: f32,
    pub from: (f32, f32),
    pub dir: (f32, f32),
    /// Velocity the pedestrian aims for.
    pub want: (f32, f32),
    pub on_cross: u32,
    pub wait_cross: u32,
    pub cross_edge: u32,
    pub miss_in: f32,
    pub fell: (f32, f32),
}
impl Ped {
    pub fn digest(&self, add: &mut impl FnMut(u32)) {
        for v in [self.lat, self.pace, self.timer, self.idle_in, self.waited, self.panic, self.want.0, self.want.1, self.dir.0, self.miss_in] {
            add(v.to_bits());
        }
        for v in [self.mood as u32, self.edge, self.next, self.leader, self.on_cross, self.wait_cross] {
            add(v);
        }
    }
}
/// Place of a group member relative to the leader: two abreast, the others behind.
pub fn member_offset(rank: u32, dir: (f32, f32), hw: f32) -> (f32, f32) {
    let side = if rank % 2 == 1 { if hw > 0.9 { 0.72 } else { 0.0 } } else { 0.0 };
    let back = (rank / 2) as f32 * 0.95 + if rank % 2 == 1 && hw <= 0.9 { 0.9 } else { 0.0 };
    (-dir.0 * back - dir.1 * side, -dir.1 * back + dir.0 * side)
}

impl World {
    pub fn create_group(&mut self, e: u32, at: f32, n: u32) -> u32 {
        let d = self.nav.edges[e as usize];
        let a = self.nav.nodes[d.from as usize];
        let dir = self.roads.dir[e as usize];
        let mut leader = NONE;
        let lat = self.pick_lat(e);
        let pace = self.rng_crowd.range(1.05, 1.65) * if n > 1 { 0.85 } else { 1.0 };
        let mut made = 0;
        for k in 0..n {
            let r = self.rng_crowd.below(100);
            let arch = if r < 76 { STUDENT_A + r % 4 } else if r < 84 { SHOPKEEPER } else { RESIDENT };

            let (ox, oz) = member_offset(k, dir, d.hw);
            let l = if n > 1 { lat.min(d.hw - 1.0).max(-d.hw + 0.3) } else { lat };
            let (x, z) = (a.x + dir.0 * at - dir.1 * l + ox, a.z + dir.1 * at + dir.0 * l + oz);
            // Beside a tight passage the personal lane may lie behind a wall: then start on the middle of the path.
            let (mx, mz) = (a.x + dir.0 * at, a.z + dir.1 * at);
            let place = |x: f32, z: f32| {
                let y = self.nav.height(x, z);
                let (px, pz, _) = self.nav.push_out(x, z, y, 0.3);
                (!self.nav.wall_hit(mx, mz, px, pz, y) && !self.nav.inside_building(px, pz, y) && self.nav.wall_distance(px, pz, y, 0.6) >= 0.24).then_some((px, pz))
            };
            let Some((px, pz)) = place(x, z).or_else(|| place(mx, mz)) else { continue };
            let Some(i) = self.take_slot(Role::Ped, arch) else { break };

            let (r1, r2) = (self.rng_crowd.unit(), self.rng_crowd.unit());
            self.peds[i] = Ped {
                edge: e,
                next: NONE,
                lat: l,
                pace: pace * if arch == RESIDENT { 0.8 } else { 1.0 },
                leader,
                rank: k as u8,
                mates: n as u8,
                phone: n == 1 && r1 < 0.24,
                owns_umbrella: r2 < 0.85,
                idle_in: self.rng_crowd.range(8.0, 140.0),
                on_cross: NONE,
                wait_cross: NONE,
                cross_edge: NONE,
                ..Default::default()
            };
            if self.peds[i].phone {
                self.peds[i].pace *= 0.74;
            }
            if leader == NONE {
                leader = i as u32;
            }

            let c = &mut self.curr[i];
            (c.x, c.z, c.yaw) = (px, pz, yaw_of(dir.0, dir.1));
            c.y = self.roads.surface(&self.nav, e, px, pz);
            c.anim = self.slots[i].trait_a;
            self.set_flag(i, flag::GROUPED, n > 1);
            self.set_flag(i, flag::PHONE, self.peds[i].phone);
            self.announce(i);
            made += 1;
        }
        made
    }
    fn pick_lat(&mut self, e: u32) -> f32 {
        let room = (self.nav.edges[e as usize].hw - 0.35).max(0.0);
        // Most people keep right, so opposing streams pass each other.
        let r = self.rng_crowd.unit();
        if self.rng_crowd.chance(0.8) { r * room } else { -r * room }
    }

    fn choose_walk(&mut self, e: u32) -> u32 {
        let d = self.nav.edges[e as usize];
        let n = self.nav.nodes[d.to as usize];
        let back = self.roads.walk_rev[e as usize];
        let crossed = d.flags & ef::CROSSING != 0;
        let weight = |f: u32| {
            let g = self.nav.edges[f as usize];
            if g.flags & ef::WALK == 0 || f == back || g.len <= 0.05 {
                0.0
            } else if g.flags & ef::CROSSING != 0 {
                if crossed { 0.25 } else { 0.8 }
            } else if g.flags & ef::STAIRS != 0 {
                0.3
            } else {
                1.0
            }
        };
        let total: f32 = (n.first..n.first + n.count).map(weight).sum();
        if total <= 0.0 {
            return back;
        }
        let mut r = self.rng_crowd.unit() * total;
        let mut last = back;
        for f in n.first..n.first + n.count {
            let w = weight(f);
            if w > 0.0 {
                last = f;
                if r < w {
                    return f;
                }
            }
            r -= w;
        }
        last
    }

    // Fear ----------------------------------------------------------------------

    pub fn apply_threats(&mut self) {
        for t in 0..self.threats.len() {
            let q = self.threats[t];
            for i in 0..self.slots.len() {
                let s = self.slots[i];
                if s.role == Role::Free || s.physics {
                    continue;
                }
                let d = dist(self.curr[i].x, self.curr[i].z, q.x, q.z);
                if d > q.radius {
                    continue;
                }
                let near = 1.0 - 0.5 * d / q.radius.max(0.1);
                match s.role {
                    // Pursuers know the megaphone. The crowd in their way does not.
                    Role::Vehicle if self.units[i].on => {}
                    Role::Vehicle => self.vehs[i].startled = 0.8 + 1.4 * q.strength,
                    Role::Ped => self.scare(i, q.strength * near, (q.x, q.z)),
                    _ => {}
                }
            }
        }
    }
    pub fn scare(&mut self, i: usize, amount: f32, from: (f32, f32)) {
        let habit = self.slots[i].trait_b;
        let p = &mut self.peds[i];
        if p.mood == Mood::Down || amount < 0.12 || amount <= p.panic * 0.9 {
            return;
        }
        p.panic = amount;
        p.from = from;
        p.timer = 2.0 + 5.0 * amount;
        p.mood = if amount > 0.4 && habit < 0.13 { Mood::Cower } else { Mood::Flee };
        p.dir = (0.0, 0.0);
        p.wait_cross = NONE;
    }

    pub fn knock_down(&mut self, i: usize, seconds: f32, vx: f32, vz: f32) {
        let a = self.curr[i];
        let p = &mut self.peds[i];
        let fresh = p.mood != Mood::Down;
        p.mood = Mood::Down;
        p.timer = seconds;
        let (ux, uz, v) = unit(vx, vz);
        p.fell = (ux * v.min(9.0), uz * v.min(9.0));

        p.want = (0.0, 0.0);
        (p.on_cross, p.wait_cross, p.cross_edge) = (NONE, NONE, NONE);
        p.panic = 0.0;
        self.set_flag(i, flag::DOWNED, true);
        self.leave_group(i);
        if fresh {
            self.emit(event::DOWNED, a.id, 0, a.x, a.y, a.z, seconds);
        }
    }

    /// Dissolves the ties of one member. Followers of a lost leader walk on alone.
    pub fn leave_group(&mut self, i: usize) {
        if self.peds[i].leader != NONE {
            self.peds[i].leader = NONE;
            self.set_flag(i, flag::GROUPED, false);
            return;
        }
        if self.peds[i].mates < 2 {
            return;
        }
        self.peds[i].mates = 1;
        self.set_flag(i, flag::GROUPED, false);
        for k in 0..self.slots.len() {
            if self.slots[k].role == Role::Ped && self.peds[k].leader == i as u32 {
                self.peds[k].leader = NONE;
                self.peds[k].mates = 1;
                self.set_flag(k, flag::GROUPED, false);
                if matches!(self.peds[k].mood, Mood::Walk | Mood::Wait | Mood::Idle) {
                    self.rejoin_walk(k);
                }
            }
        }
    }

    pub fn rejoin_walk(&mut self, i: usize) {
        let a = self.curr[i];
        let found = self.roads.nearest(&self.nav, a.x, a.z, 45.0, |e| {
            let d = self.nav.edges[e as usize];
            if d.flags & ef::WALK == 0 || d.flags & ef::CROSSING != 0 || !self.roads.walk_main[d.from as usize] {
                return false;
            }
            let (p, q) = (self.nav.nodes[d.from as usize], self.nav.nodes[d.to as usize]);
            let (t, _) = seg_point(a.x, a.z, p.x, p.z, q.x, q.z);
            !self.nav.wall_hit(a.x, a.z, lerp(p.x, q.x, t), lerp(p.z, q.z, t), a.y)
        });
        let lat = found.map_or(0.0, |f| self.pick_lat(f.0));
        let p = &mut self.peds[i];
        p.mood = Mood::Rejoin;
        p.panic = 0.0;
        p.timer = 0.0;
        (p.on_cross, p.wait_cross, p.cross_edge) = (NONE, NONE, NONE);
        p.next = NONE;
        p.lat = lat;
        if let Some((e, _, _)) = found {
            p.edge = e;
        }
        self.set_flag(i, flag::DOWNED, false);
        self.slots[i].still = 0.0;
    }

    // Per tick ------------------------------------------------------------------

    pub fn think_ped(&mut self, i: usize, mine: bool) {
        if self.check_strike(i) {
            return;
        }
        let p = &mut self.peds[i];
        p.timer -= DT;
        p.miss_in = (p.miss_in - DT).max(0.0);
        if p.mood == Mood::Down {
            if p.timer <= 0.0 {
                self.rejoin_walk(i);
            }
            self.behaviour(i, bh::DOWN, NONE);
            return;
        }
        if !mine {
            return;
        }
        self.look_for_cars(i);
        self.catch_panic(i);
        let umbrella = self.rain > 0.15 && self.peds[i].owns_umbrella && !matches!(self.peds[i].mood, Mood::Flee | Mood::Dodge | Mood::Cower);
        self.set_flag(i, flag::UMBRELLA, umbrella);
        let mood = self.peds[i].mood;
        self.set_flag(i, flag::FLEEING, matches!(mood, Mood::Flee | Mood::Dodge | Mood::Cower));
        let state = match mood {
            Mood::Dodge => {
                if self.peds[i].timer <= 0.0 {
                    if self.peds[i].panic > 0.12 { self.peds[i].mood = Mood::Flee } else { self.rejoin_walk(i) }
                }
                let p = &mut self.peds[i];
                p.want = (p.dir.0 * 3.7, p.dir.1 * 3.7);
                bh::DODGE
            }
            Mood::Flee => {
                self.flee(i);
                bh::FLEE
            }
            Mood::Cower => {
                self.peds[i].want = (0.0, 0.0);
                if self.peds[i].timer <= 0.0 {
                    self.rejoin_walk(i);
                }
                bh::COWER
            }
            Mood::Rejoin => {
                self.walk_back(i);
                bh::WALK
            }
            _ if self.peds[i].leader != NONE => self.follow_leader(i),
            Mood::Wait => self.wait(i),
            Mood::Idle => {
                self.peds[i].want = (0.0, 0.0);
                if self.peds[i].timer <= 0.0 {
                    self.peds[i].mood = Mood::Walk;
                    self.peds[i].idle_in = self.rng_crowd.range(40.0, 160.0);
                }
                bh::IDLE
            }
            _ => self.walk(i),
        };
        self.avoid(i);
        self.behaviour(i, state, self.peds[i].edge);
    }

    /// Being hit by something fast knocks a pedestrian over.
    pub fn check_strike(&mut self, i: usize) -> bool {
        let a = self.curr[i];
        let mut hit = None;
        self.grid.near(a.x, a.z, 8.0, |_, b| {
            // The eagle knocks people down when it lands, not with its wings in passing.
            let flies = b.slot != NO_SLOT && self.slots[b.slot as usize].role == Role::Flyer;
            if b.hl < 0.45 || flies || b.slot == i as u32 || (b.y - a.y).abs() > 2.5 {
                return;
            }
            let v = len(b.vx, b.vz);
            if v < 3.0 {
                return;
            }
            let (nx, nz, d) = b.away(a.x, a.z);
            let closing = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
            if d < 0.25 && closing > 2.0 {
                hit = Some((b.vx * 0.6 + nx * 1.5, b.vz * 0.6 + nz * 1.5));
            }
        });
        let Some((vx, vz)) = hit else { return false };
        if self.peds[i].mood == Mood::Down {
            return false;
        }
        let t = self.rng_crowd.range(6.0, 10.0);
        self.knock_down(i, t, vx, vz);
        self.behaviour(i, bh::DOWN, NONE);
        true
    }

    fn look_for_cars(&mut self, i: usize) {
        let a = self.curr[i];
        let p = self.peds[i];
        if matches!(p.mood, Mood::Dodge | Mood::Cower) {
            return;
        }
        let horizon = if p.phone { 0.75 } else { 1.35 };
        let on_road = p.on_cross != NONE || matches!(p.mood, Mood::Flee | Mood::Rejoin);
        let mut worst = (horizon, 0.0, 0.0, 0.0, 0.0, 0.0);
        let mut miss = f32::MAX;
        self.grid.near(a.x, a.z, 30.0, |_, b| {
            if b.hl < 0.45 || (b.y - a.y).abs() > 2.5 {
                return;
            }
            let v = len(b.vx, b.vz);
            if v < 2.5 {
                return;
            }
            let (ux, uz) = (b.vx / v, b.vz / v);
            let (rx, rz) = (a.x - b.x, a.z - b.z);
            let (along, side) = (rx * ux + rz * uz, -rx * uz + rz * ux);
            let (hl, hw) = b.extent(ux, uz);
            if b.kind == BodyKind::Player && v > 6.0 && along.abs() < hl + 0.5 && side.abs() < hw + 2.0 {
                miss = miss.min(side.abs() - hw);
            }
            let t = (along - hl) / v;
            // Traffic that keeps to its lane is no threat to people on the pavement.
            let trusted = b.kind == BodyKind::Vehicle && !on_road;
            let reach = hw + 0.25 + if trusted { 0.3 } else { 0.9 };
            if along > 0.0 && t < worst.0 && side.abs() < reach && !(b.kind == BodyKind::Vehicle && self.will_stop(b, t)) {
                worst = (t, side, -uz, ux, b.x, b.z);
                worst.0 = t.max(0.0);
                worst.5 = b.z;
            }
        });
        if miss < 2.0 && p.miss_in <= 0.0 {
            self.peds[i].miss_in = 3.0;
            self.emit(event::NEAR_MISS, a.id, self.player.id, a.x, a.y, a.z, miss.max(0.0));
            self.scare(i, 0.45, (self.player.x, self.player.z));
        }
        if worst.0 < horizon {
            let (_, side, rx, rz, bx, bz) = worst;
            let s = if side >= 0.0 { 1.0 } else { -1.0 };
            let mut dir = (rx * s, rz * s);
            if self.nav.wall_hit(a.x, a.z, a.x + dir.0 * 1.2, a.z + dir.1 * 1.2, a.y) {
                dir = (-dir.0, -dir.1);
            }
            let p = &mut self.peds[i];
            p.mood = Mood::Dodge;
            p.dir = dir;
            p.timer = 0.65;
            p.panic = p.panic.max(0.3);
            p.from = (bx, bz);
        }
    }
    /// A driver who is braking for a crossing is not a danger.
    fn will_stop(&self, b: &Body, t: f32) -> bool {
        if b.slot == NO_SLOT || self.slots[b.slot as usize].physics {
            return false;
        }
        let v = &self.vehs[b.slot as usize];
        v.acc < -0.8 && t > 0.35 || v.lead.gap < f32::MAX && v.v * v.v < 2.0 * 4.0 * v.lead.gap.max(0.0)
    }

    /// Makes room for a vehicle that has been waiting.
    pub fn step_aside(&mut self, i: usize, vehicle: usize) {
        if self.slots[i].role != Role::Ped || !matches!(self.peds[i].mood, Mood::Walk | Mood::Wait | Mood::Idle) {
            return;
        }
        let (a, v) = (self.curr[i], self.curr[vehicle]);
        let (dx, dz) = forward(v.yaw);
        let lat = -(a.x - v.x) * dz + (a.z - v.z) * dx;
        let s = if lat >= 0.0 { 1.0 } else { -1.0 };
        self.leave_group(i);
        let p = &mut self.peds[i];
        p.mood = Mood::Dodge;
        p.dir = (-dz * s, dx * s);
        p.timer = 0.9;
        p.panic = 0.0;
    }

    fn catch_panic(&mut self, i: usize) {
        if self.peds[i].panic > 0.12 || self.peds[i].mood == Mood::Down {
            return;
        }
        let a = self.curr[i];
        let mut best = (0.0, (0.0, 0.0));
        self.grid.near(a.x, a.z, 4.0, |_, b| {
            if b.kind != BodyKind::Ped || b.slot == i as u32 || dist2(a.x, a.z, b.x, b.z) > 16.0 {
                return;
            }
            let q = &self.peds[b.slot as usize];
            if q.mood == Mood::Flee && q.panic > best.0 {
                best = (q.panic, q.from);
            }
        });
        if best.0 > 0.3 {
            self.scare(i, best.0 * 0.62, best.1);
        }
    }

    fn flee(&mut self, i: usize) {
        let a = self.curr[i];
        let p = self.peds[i];
        if p.timer <= 0.0 {
            self.rejoin_walk(i);
            return;
        }
        let (ax, az, d) = unit(a.x - p.from.0, a.z - p.from.1);
        let (ax, az) = if d < 0.05 { forward(a.yaw) } else { (ax, az) };
        let mut best = (f32::MIN, ax, az);
        for k in 0..8 {
            let (s, c) = sin_cos(k as f32 * (TAU / 8.0));
            let (dx, dz) = (ax * c - az * s, ax * s + az * c);
            let clear = if self.nav.wall_hit(a.x, a.z, a.x + dx * 7.0, a.z + dz * 7.0, a.y) {
                if self.nav.wall_hit(a.x, a.z, a.x + dx * 2.5, a.z + dz * 2.5, a.y) { -2.0 } else { -0.5 }
            } else {
                0.0
            };
            // Keeping a direction beats changing it, otherwise people jitter on the spot.
            let score = c + clear + 0.5 * (dx * p.dir.0 + dz * p.dir.1);
            if score > best.0 {
                best = (score, dx, dz);
            }
        }
        let top = get(self.slots[i].arch).max_speed;
        let speed = lerp(3.0, 5.0, p.panic.min(1.0)).min(top) * lerp(0.85, 1.0, self.slots[i].trait_a);
        let p = &mut self.peds[i];
        p.dir = (best.1, best.2);
        p.want = (best.1 * speed, best.2 * speed);
        p.panic *= 0.992;
    }

    fn walk_back(&mut self, i: usize) {
        let a = self.curr[i];
        let e = self.peds[i].edge;
        let d = self.nav.edges[e as usize];
        let (p, q) = (self.nav.nodes[d.from as usize], self.nav.nodes[d.to as usize]);
        let (t, _) = seg_point(a.x, a.z, p.x, p.z, q.x, q.z);
        let (dx, dz) = self.roads.dir[e as usize];
        let l = self.peds[i].lat;
        let (x, z) = (lerp(p.x, q.x, t) - dz * l, lerp(p.z, q.z, t) + dx * l);
        let (ux, uz, r) = unit(x - a.x, z - a.z);
        let ped = &mut self.peds[i];
        if r < 0.8 {
            ped.mood = Mood::Walk;
        }
        let v = ped.pace * 1.25;
        ped.want = (ux * v, uz * v);
        if self.slots[i].still > 5.0 {
            // Something is in the way: try a nearby stretch of pavement in another direction.
            self.slots[i].still = 0.0;
            let k = self.rng_crowd.below(8) as f32;
            let (dx, dz) = forward(k * TAU / 8.0);
            let p = &mut self.peds[i];
            (p.mood, p.timer, p.panic, p.from) = (Mood::Flee, 1.5, 0.13, (a.x - dx, a.z - dz));
        }
    }

    fn walk(&mut self, i: usize) -> u32 {
        let a = self.curr[i];
        let e = self.peds[i].edge;
        let d = self.nav.edges[e as usize];
        let (from, to) = (self.nav.nodes[d.from as usize], self.nav.nodes[d.to as usize]);
        let dir = self.roads.dir[e as usize];
        let s = (a.x - from.x) * dir.0 + (a.z - from.z) * dir.1;
        if self.peds[i].next == NONE {
            self.peds[i].next = self.choose_walk(e);
        }
        let next = self.peds[i].next;
        if next == NONE {
            self.peds[i].want = (0.0, 0.0);
            return bh::IDLE;
        }
        let left = d.len - s;
        let crossing = self.nav.edges[next as usize].flags & ef::CROSSING != 0;
        if left < 0.5 || dist2(a.x, a.z, to.x, to.z) < 0.5 {
            if crossing && !self.crossing_ok(i, next) {
                let walk = self.canonical(next);
                let p = &mut self.peds[i];
                p.mood = Mood::Wait;
                p.waited = 0.0;
                p.wait_cross = walk;
                p.want = (0.0, 0.0);
                return bh::WAIT_CROSS;
            }
            self.enter(i, next);
            return if crossing { bh::CROSS } else { bh::WALK };
        }
        let on_cross = d.flags & ef::CROSSING != 0;
        // A pause now and then: groups talk, others check their phone.
        self.peds[i].idle_in -= DECIDE_DT;
        if self.peds[i].idle_in <= 0.0 && !on_cross && !crossing && d.flags & ef::STAIRS == 0 && left > 6.0 && s > 4.0 {
            let t = self.rng_crowd.range(8.0, 30.0);
            let p = &mut self.peds[i];
            p.mood = Mood::Idle;
            p.timer = t;
            p.want = (0.0, 0.0);
            return bh::IDLE;
        }
        // Aim at a point a little ahead on the personal lane, past the corner when it is close.
        let l = self.peds[i].lat;
        let ahead = s + 1.8;
        let (tx, tz) = if ahead < d.len || crossing {
            let q = ahead.min(d.len + 0.4);
            (from.x + dir.0 * q - dir.1 * l, from.z + dir.1 * q + dir.0 * l)
        } else {
            let f = self.roads.dir[next as usize];
            let l2 = l.clamp(-self.nav.edges[next as usize].hw + 0.35, self.nav.edges[next as usize].hw - 0.35);
            let q = ahead - d.len;
            (to.x + f.0 * q - f.1 * l2, to.z + f.1 * q + f.0 * l2)
        };
        let (ux, uz, _) = unit(tx - a.x, tz - a.z);
        let hurry = if on_cross { 1.2 } else { 1.0 };
        let walk = if on_cross { self.canonical(e) } else { NONE };

        let p = &mut self.peds[i];
        p.want = (ux * p.pace * hurry, uz * p.pace * hurry);
        p.on_cross = walk;
        if on_cross { bh::CROSS } else { bh::WALK }
    }
    fn canonical(&self, e: u32) -> u32 {
        e.min(self.roads.walk_rev[e as usize])
    }
    fn enter(&mut self, i: usize, e: u32) {
        let room = (self.nav.edges[e as usize].hw - 0.35).max(0.0);
        let next = self.choose_walk(e);
        let crossing = self.nav.edges[e as usize].flags & ef::CROSSING != 0;
        let c = if crossing { self.canonical(e) } else { NONE };
        let p = &mut self.peds[i];
        p.edge = e;
        p.next = next;
        p.lat = p.lat.clamp(-room, room);
        p.mood = Mood::Walk;
        p.wait_cross = NONE;
        p.on_cross = c;
    }

    fn wait(&mut self, i: usize) -> u32 {
        let next = self.peds[i].next;
        self.peds[i].waited += DECIDE_DT;
        self.peds[i].want = if next == NONE { (0.0, 0.0) } else { self.stand_back(i, next, 0) };
        if next == NONE || self.crossing_ok(i, next) {
            if next != NONE {
                self.enter(i, next);
            }
            return bh::CROSS;
        }
        if self.peds[i].waited > 50.0 {
            // Give up and go another way.
            let e = self.peds[i].edge;
            let other = self.choose_walk(e);
            let p = &mut self.peds[i];
            (p.next, p.mood, p.wait_cross) = (other, Mood::Walk, NONE);
        }
        bh::WAIT_CROSS
    }

    /// Walks to a personal waiting place behind the kerb, clear of vehicles that cut the corner.
    fn stand_back(&self, i: usize, crossing: u32, rank: u32) -> (f32, f32) {
        let a = self.curr[i];
        let n = self.nav.nodes[self.nav.edges[crossing as usize].from as usize];
        let (dx, dz) = self.roads.dir[crossing as usize];
        let back = 0.35 + 0.5 * (rank / 2) as f32 + 0.4 * self.slots[i].trait_b;
        let side = (self.slots[i].trait_a - 0.5) * 1.1 + if rank % 2 == 1 { 0.6 } else { 0.0 };
        let (x, z) = (n.x - dx * back - dz * side, n.z - dz * back + dx * side);
        let (ux, uz, d) = unit(x - a.x, z - a.z);
        if d < 0.3 { (0.0, 0.0) } else { (ux * (d * 1.2).min(1.1), uz * (d * 1.2).min(1.1)) }
    }

    /// Green with enough time left, or no vehicle that would arrive while crossing.
    fn crossing_ok(&self, i: usize, e: u32) -> bool {
        let d = self.nav.edges[e as usize];
        let p = &self.peds[i];
        let need = d.len / (p.pace * 1.2);
        let signal = self.roads.walk_signal[e as usize];
        if signal != NONE {
            let (light, left) = self.light(signal, d.flags);
            return light == Light::Green && left > need * 0.8;
        }
        let (a, b) = (self.nav.nodes[d.from as usize], self.nav.nodes[d.to as usize]);
        let (mx, mz) = ((a.x + b.x) * 0.5, (a.z + b.z) * 0.5);
        let walk = self.canonical(e);
        let mut ok = true;
        self.grid.near(mx, mz, 45.0, |_, q| {
            if !ok || q.hl < 0.45 {
                return;
            }
            let v = len(q.vx, q.vz);
            let (rx, rz) = (mx - q.x, mz - q.z);
            let gone = rx * q.vx + rz * q.vz < 0.0;
            if q.slot != NO_SLOT && !self.slots[q.slot as usize].physics && q.kind == BodyKind::Vehicle {
                let c = &self.vehs[q.slot as usize];
                let Some(s) = c.stops[..c.stop_count as usize].iter().find(|s| s.walk == walk) else { return };
                let d = s.s - c.bumper();
                if d < -2.0 * self.slots[q.slot as usize].hl - 1.0 {
                    return;
                }
                // Give and take: someone who has let people pass for a while gets a turn.
                if d < 14.0 && !c.red && c.patience > 6.0 && p.waited < if c.patience > 14.0 { 12.0 } else { 6.0 } {
                    ok = false;
                    return;
                }
                // Standing on the crossing, or close and not slowing down.
                if d < 1.2 || (c.v > 1.2 && d / c.v < need + 1.0 && !(c.acc < -0.5 && c.v < 4.0)) {
                    ok = false;
                }
            } else if v > 1.5 && !gone && len(rx, rz) / v < need + 1.0 {
                ok = false;
            }
        });
        ok
    }

    fn follow_leader(&mut self, i: usize) -> u32 {
        let l = self.peds[i].leader as usize;
        let lead = self.peds[l];
        let (a, b) = (self.curr[i], self.curr[l]);
        if self.slots[l].role != Role::Ped || lead.leader != NONE || matches!(lead.mood, Mood::Down | Mood::Flee | Mood::Dodge) || dist2(a.x, a.z, b.x, b.z) > 144.0 {
            self.leave_group(i);
            self.rejoin_walk(i);
            return bh::WALK;
        }
        let dir = self.roads.dir[lead.edge as usize];
        let hw = self.nav.edges[lead.edge as usize].hw;
        let rank = self.peds[i].rank as u32;
        let still = matches!(lead.mood, Mood::Wait | Mood::Idle);
        let (ox, oz) = if lead.mood == Mood::Idle {
            // Close the circle for a chat.
            let n = lead.mates.max(2) as f32;
            let (s, c) = sin_cos(TAU * rank as f32 / n);
            (dir.0 * (1.0 - c) * 0.55 - dir.1 * s * 0.55, dir.1 * (1.0 - c) * 0.55 + dir.0 * s * 0.55)
        } else {
            member_offset(rank, dir, hw)
        };
        let (ex, ez) = (b.x + ox - a.x, b.z + oz - a.z);
        let far = len(ex, ez);
        let base = if still { (0.0, 0.0) } else { lead.want };
        let (vx, vz) = (base.0 + ex * 1.1, base.1 + ez * 1.1);
        let (ux, uz, v) = unit(vx, vz);
        let v = v.min(if far > 2.5 { 2.6 } else { 1.9 });
        // Crossing: the follower counts as long as it is on the roadway itself.
        if lead.on_cross != NONE {
            self.peds[i].cross_edge = lead.edge;
        }
        let c = self.peds[i].cross_edge;
        let mut on = NONE;
        if c != NONE {
            let d = self.nav.edges[c as usize];
            let n = self.nav.nodes[d.from as usize];
            let q = self.roads.dir[c as usize];
            let s = (a.x - n.x) * q.0 + (a.z - n.z) * q.1;
            if s < d.len - 0.4 {
                on = self.canonical(c);
            } else if lead.on_cross == NONE {
                self.peds[i].cross_edge = NONE;
            }
        }
        let p = &mut self.peds[i];
        p.edge = lead.edge;
        p.next = lead.next;
        p.mood = Mood::Walk;
        p.on_cross = on;
        p.want = if still && far < 0.25 { (0.0, 0.0) } else { (ux * v, uz * v) };
        if lead.mood == Mood::Wait && lead.next != NONE {
            self.peds[i].want = self.stand_back(i, lead.next, rank);
        }
        match lead.mood {
            Mood::Idle => bh::IDLE,
            Mood::Wait => bh::WAIT_CROSS,
            _ if on != NONE => bh::CROSS,
            _ => bh::WALK,
        }
    }

    /// Bends the wanted velocity around people and things that would be met within the next two seconds.
    fn avoid(&mut self, i: usize) {
        let a = self.curr[i];
        let p = self.peds[i];
        let (wx, wz) = p.want;
        let speed = len(wx, wz);
        let ahead = if p.phone { 0.8 } else { 2.0 };
        let (mut fx, mut fz) = (0.0f32, 0.0f32);
        let group = if p.leader != NONE { p.leader } else { i as u32 };
        self.grid.near(a.x, a.z, 4.5, |_, b| {
            if b.slot == i as u32 || (b.y - a.y).abs() > 2.0 {
                return;
            }
            if b.hl > 0.45 {
                let (nx, nz, d) = b.away(a.x, a.z);
                if d < 1.0 {
                    let k = (1.0 - d.max(0.0)) * 1.8;
                    // Go round the nearer end, or behind a vehicle that moves. The choice must not depend on the goal:
                    // that flips as soon as the walker steps aside.
                    let along = (a.x - b.x) * -nz + (a.z - b.z) * nx;
                    let roll = b.vx * -nz + b.vz * nx;
                    let side = if roll.abs() > 0.5 { -roll.signum() } else if along >= 0.0 { 1.0 } else { -1.0 };
                    fx += (nx - nz * side * 1.1) * k;
                    fz += (nz + nx * side * 1.1) * k;
                }
                return;
            }
            let mate = b.slot != NO_SLOT && b.kind == BodyKind::Ped && {
                let q = &self.peds[b.slot as usize];
                b.slot == group || q.leader == group
            };
            let (rx, rz) = (b.x - a.x, b.z - a.z);
            let (vx, vz) = (wx - b.vx, wz - b.vz);
            let v2 = vx * vx + vz * vz;
            let t = if v2 > 0.01 { ((rx * vx + rz * vz) / v2).clamp(0.0, ahead) } else { 0.0 };
            let (cx, cz) = (rx - vx * t, rz - vz * t);
            let r = if mate { 0.55 } else { 0.85 };
            let d = len(cx, cz);
            if d >= r {
                return;
            }
            let k = (r - d) / r * 1.5 / (0.45 + t);
            // Head-on meetings: both step to their own right.
            let (nx, nz) = if d < 0.12 && speed > 0.1 { (wz / speed, -wx / speed) } else { (cx / d.max(1e-3), cz / d.max(1e-3)) };
            fx -= nx * k;
            fz -= nz * k;
        });
        if fx == 0.0 && fz == 0.0 {
            return;
        }
        let limit = if matches!(p.mood, Mood::Wait | Mood::Idle) { 0.5 } else { (speed * 1.25).max(0.8) };
        let (ux, uz, v) = unit(wx + fx, wz + fz);
        let v = v.min(limit);
        // Tiny pushes should not make standing people shuffle.
        self.peds[i].want = if speed < 0.05 && v < 0.18 { (0.0, 0.0) } else { (ux * v, uz * v) };
    }
}

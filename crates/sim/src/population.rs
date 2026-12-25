//! Keeps the wanted number of vehicles and pedestrians around the player and never creates one in view.
use crate::archetype::{self, *};
use crate::math::*;
use crate::nav::{edge_flag as ef, NONE};
use crate::traffic::Mode;
use crate::world::*;

pub const ACTIVE_RADIUS: f32 = 230.0;
pub const RECYCLE_RADIUS: f32 = 260.0;
/// People are only worth simulating where they can be seen. The radius grows with the speed of the player.
pub const WALK_RADIUS: f32 = 125.0;
pub const SPAWN_MIN: f32 = 35.0;
/// cos 45 degrees: nothing appears closer than this to the direction of travel.
const FRONT_COS: f32 = 0.7072;
/// The final place of an agent may be up to 3.5 m from the point that was checked.
const MARGIN: f32 = 3.5;
/// Lane length per vehicle at which streets still flow.
const METRES_PER_VEHICLE: f32 = 50.0;
const FILL_PER_TICK: u32 = 64;
const SPAWN_PER_TICK: u32 = 4;
const DESPAWN_PER_TICK: u32 = 128;

impl World {
    fn centre(&self) -> (f32, f32) {
        if self.player.known { (self.player.x, self.player.z) } else { (0.0, 0.0) }
    }

    fn walk_radius(&self) -> f32 {
        (WALK_RADIUS + self.player.speed * 4.5).min(ACTIVE_RADIUS)
    }
    /// The rule for new agents: far enough, away from the direction of travel, and outside the camera view.
    pub fn spawn_allowed(&self, x: f32, z: f32) -> bool {
        if !self.player.known {
            return true;
        }
        let p = &self.player;
        let (dx, dz, d) = unit(x - p.x, z - p.z);
        d >= SPAWN_MIN + MARGIN && dx * p.tx + dz * p.tz <= FRONT_COS - MARGIN / d && !self.on_camera(x, z, 0.1)
    }
    fn on_camera(&self, x: f32, z: f32, extra: f32) -> bool {
        let v = &self.view;
        if !v.known {
            return false;
        }
        let (dx, dz, d) = unit(x - v.x, z - v.z);
        let (_, c) = sin_cos((v.half + extra).min(PI));
        d < ACTIVE_RADIUS && dx * v.dx + dz * v.dz > c && self.nav.sight([v.x, v.y, v.z], [x, self.nav.height(x, z) + 1.5, z])
    }
    /// Can the agent be removed without the player noticing?
    pub fn unseen(&self, i: usize) -> bool {
        let (a, p) = (&self.curr[i], &self.player);
        if !p.known {
            return true;
        }
        let (dx, dz, d) = unit(a.x - p.x, a.z - p.z);
        if d < SPAWN_MIN || self.on_camera(a.x, a.z, 0.2) {
            return false;
        }
        // Without a camera, assume the player may look anywhere ahead of the shoulders.
        self.view.known || dx * p.tx + dz * p.tz < 0.2 || !self.nav.sight([p.x, p.y + 1.6, p.z], [a.x, a.y + 1.2, a.z])
    }

    /// Is the direction to this point inside the picture, whatever stands in between?
    pub fn in_view_cone(&self, x: f32, z: f32) -> bool {
        let v = &self.view;
        let (dx, dz, _) = unit(x - v.x, z - v.z);
        let (_, c) = sin_cos((v.half + 0.15).min(PI));
        v.known && dx * v.dx + dz * v.dz > c
    }

    pub fn populate(&mut self) {
        let (cx, cz) = self.centre();
        let mut budget = DESPAWN_PER_TICK;
        for i in 0..self.slots.len() {
            let s = self.slots[i];
            if s.role == Role::Free || s.physics || s.kept || budget == 0 {
                continue;
            }
            let a = self.curr[i];
            let reach = if s.role == Role::Ped { self.walk_radius() + 30.0 } else { RECYCLE_RADIUS };
            let far = dist2(a.x, a.z, cx, cz) > reach * reach;
            let mine = i as u32 % 60 == self.tick % 60;
            let surplus = match s.role {
                Role::Vehicle => self.vehicles > self.want_vehicles,
                _ => self.walkers > self.want_peds,
            };
            let parked = s.role == Role::Vehicle && self.vehs[i].mode == Mode::Parked;
            let stuck = if parked { dist2(a.x, a.z, cx, cz) > 3600.0 } else { s.still > if s.role == Role::Vehicle { 20.0 } else { 45.0 } };
            let stuck = stuck && !(self.keep_stuck && s.role == Role::Vehicle && !parked);
            // Setting a density of zero clears the street at once: that is a cut, not play.
            // At the border of the map traffic drives out of the world.
            let left = s.role == Role::Vehicle && !parked && self.at_exit(i) && (mine || i as u32 % 20 == self.tick % 20) && (dist2(a.x, a.z, cx, cz) > 14400.0 || self.unseen(i) || (s.still > 5.0 && dist2(a.x, a.z, cx, cz) > 400.0));
            let clear = surplus && if s.role == Role::Vehicle { self.want_vehicles == 0 } else { self.want_peds == 0 };
            if clear || far || left || (mine && (surplus || stuck) && self.unseen(i)) {
                self.remove(i);
                budget -= 1;
            }
        }
        if dist2(self.near_at.0, self.near_at.1, cx, cz) > 400.0 && (self.want_vehicles > 0 || self.want_peds > 0 || self.pursuit.level > 0) {
            self.near_at = (cx, cz);
            self.list_near(cx, cz);
        }
        let mut budget = if self.filled { SPAWN_PER_TICK } else { FILL_PER_TICK };
        let mut misses = 0;
        let want = self.want_vehicles.min(self.room);
        while budget > 0 && self.vehicles < want && misses < 12 && self.free_slots() > 0 {
            if self.spawn_traffic() { budget -= 1 } else { misses += 1 }
        }
        misses = 0;
        while budget > 0 && self.walkers < self.want_peds && misses < 40 && self.free_slots() > 0 {
            let n = self.spawn_group();
            if n > 0 { budget = budget.saturating_sub(n) } else { misses += 1 }
        }
        if !self.filled && self.want_vehicles + self.want_peds > 0 && ((self.vehicles >= want && self.walkers >= self.want_peds) || self.tick > 120) {
            self.filled = true;
        }
    }

    fn at_exit(&self, i: usize) -> bool {
        let v = &self.vehs[i];
        let e = v.edge();
        e != NONE && v.v < 4.0 && v.path.end() - v.s < 6.0 && self.roads.exit[v.class as usize][e as usize]
    }

    fn list_near(&mut self, cx: f32, cz: f32) {
        let r = ACTIVE_RADIUS + 20.0;
        let hit = |e: u32, nav: &crate::nav::Nav| {
            let d = nav.edges[e as usize];
            let (a, b) = (nav.nodes[d.from as usize], nav.nodes[d.to as usize]);
            seg_point(cx, cz, a.x, a.z, b.x, b.z).1 < r * r
        };
        self.near_drive.clear();
        self.near_walk.clear();
        for &e in &self.roads.drive_edges {
            if self.roads.open[0][e as usize] && hit(e, &self.nav) {
                self.near_drive.push(e);
            }
        }
        // A quarter with few streets carries fewer vehicles than asked for.
        let metres: f32 = self.near_drive.iter().filter(|&&e| self.roads.open[1][e as usize]).map(|&e| self.nav.edges[e as usize].len * self.roads.lanes[e as usize] as f32).sum();
        self.room = (metres / METRES_PER_VEHICLE) as u32;
        for &e in &self.roads.walk_edges {
            let d = self.nav.edges[e as usize];
            if d.flags & (ef::CROSSING | ef::STAIRS) == 0 && self.roads.walk_main[d.from as usize] && hit(e, &self.nav) {
                self.near_walk.push(e);
            }
        }
    }

    fn pick_vehicle(&mut self) -> u32 {
        // Per mille: sedan, hatchback, taxi, SUV, van, bus, shuttle, scooter
        const MIX: [(u32, u32); 8] = [(SEDAN, 270), (HATCHBACK, 180), (TAXI, 130), (SUV, 130), (VAN, 90), (BUS, 40), (SHUTTLE, 20), (SCOOTER, 140)];
        let mut r = self.rng_spawn.below(1000);
        for (a, w) in MIX {
            if r < w {
                return a;
            }
            r -= w;
        }
        SEDAN
    }

    fn spawn_traffic(&mut self) -> bool {
        if self.near_drive.is_empty() {
            return false;
        }
        let e = self.near_drive[self.rng_spawn.below(self.near_drive.len() as u32) as usize];
        let arch = self.pick_vehicle();
        let class = road_class(arch);
        let d = self.nav.edges[e as usize];
        // Wide, fast streets carry more traffic than alleys.
        let busy = (d.limit / 14.0).min(1.0) * if class == 1 && d.hw > 5.0 { 1.0 } else { 0.7 };
        let (t, keep) = (self.rng_spawn.unit(), self.rng_spawn.unit());
        if !self.roads.open[class][e as usize] || keep > busy {
            return false;
        }
        let at = (t * d.len).max(1.0);
        let (a, dir) = (self.nav.nodes[d.from as usize], self.roads.dir[e as usize]);
        let (x, z) = (a.x + dir.0 * at, a.z + dir.1 * at);
        let (cx, cz) = self.centre();
        if dist2(x, z, cx, cz) > ACTIVE_RADIUS * ACTIVE_RADIUS || !self.spawn_allowed(x, z) || self.near_cluster(e, x, z) {
            return false;
        }
        let half = archetype::get(arch).length * 0.5;
        if !self.space_free(x, z, half + 7.0) {
            return false;
        }
        self.create_vehicle(arch, e, at).is_some()
    }
    pub fn near_cluster(&self, e: u32, x: f32, z: f32) -> bool {
        self.close_to_cluster(e, x, z, 19.0)
    }
    pub fn close_to_cluster(&self, e: u32, x: f32, z: f32, room: f32) -> bool {
        let d = self.nav.edges[e as usize];
        [d.from, d.to].iter().any(|&n| {
            let c = self.roads.cluster[n as usize];
            c != NONE && {
                let q = self.roads.clusters[c as usize];
                dist(x, z, q.x, q.z) < q.radius + room
            }
        })
    }
    /// No body within r, including those created earlier in this tick.
    pub fn space_free(&self, x: f32, z: f32, r: f32) -> bool {
        self.slots.iter().zip(&self.curr).all(|(s, a)| s.role == Role::Free || dist2(a.x, a.z, x, z) > (r + s.hl) * (r + s.hl))
    }

    fn spawn_group(&mut self) -> u32 {
        if self.near_walk.is_empty() {
            return 0;
        }
        let e = self.near_walk[self.rng_spawn.below(self.near_walk.len() as u32) as usize];
        let d = self.nav.edges[e as usize];
        let t = self.rng_spawn.range(0.1, 0.9);
        let r = self.rng_spawn.unit();
        let n = if r < 0.62 { 1 } else if r < 0.84 { 2 } else if r < 0.95 { 3 } else { 4 };
        let n = n.min(self.want_peds - self.walkers).min(self.free_slots() as u32);
        let a = self.nav.nodes[d.from as usize];
        let dir = self.roads.dir[e as usize];
        let (x, z) = (a.x + dir.0 * d.len * t, a.z + dir.1 * d.len * t);
        let (cx, cz) = self.centre();
        let reach = self.walk_radius();
        if n == 0 || dist2(x, z, cx, cz) > reach * reach || !self.space_free(x, z, 1.6) {
            return 0;
        }
        // Every member must satisfy the rule, not only the leader.
        for k in 0..n {
            let (ox, oz) = crate::crowd::member_offset(k, dir, d.hw);
            if !self.spawn_allowed(x + ox, z + oz) || self.nav.wall_hit(x, z, x + ox, z + oz, self.nav.height(x, z)) {
                return 0;
            }
        }
        self.create_group(e, t * d.len, n)
    }

    /// Explicit creation through the Spawn command: the caller chooses the place.
    pub fn spawn_at(&mut self, arch: u32, x: f32, z: f32, yaw: f32) -> Option<usize> {
        match archetype::get(arch).kind {
            crate::abi::kind::VEHICLE => {
                let class = road_class(arch);
                let (fx, fz) = forward(yaw);
                let found = self.roads.nearest(&self.nav, x, z, 40.0, |e| {
                    let d = self.roads.dir[e as usize];
                    self.roads.open[class][e as usize] && d.0 * fx + d.1 * fz > 0.3
                });
                let (e, t, _) = found?;
                let l = self.nav.edges[e as usize].len;
                self.create_vehicle(arch, e, t * l)
            }
            crate::abi::kind::PED => {
                let (e, t, _) = self.roads.nearest(&self.nav, x, z, 40.0, |e| self.nav.edges[e as usize].flags & ef::WALK != 0)?;
                let l = self.nav.edges[e as usize].len;
                if self.create_group(e, t * l, 1) == 0 {
                    return None;
                }
                Some(self.last)
            }
            _ => None,
        }
    }
}

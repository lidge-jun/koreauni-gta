//! Shared helpers for tests and examples.
#![allow(dead_code)]
#[path = "chase.rs"]
pub mod chase;
use anam_sim::abi::*;
use anam_sim::math::*;
use anam_sim::nav::{edge_flag as ef, Nav, NONE};
use anam_sim::rng::Rng;
use anam_sim::town::Town;
use anam_sim::world::*;

pub fn world(town_seed: u32, seed: u32) -> (Town, World) {
    let t = Town::new(town_seed);
    let n = Nav::parse(&t.to_bytes()).unwrap();
    (t, World::new(n, seed, 512, 256, 256))
}
pub const PLAYER_ID: u32 = (kind::PLAYER << 28) | (1 << 20) | 4096;

/// Feeds a world with one player and queued commands.
pub struct Driver {
    pub w: World,
    pub tick: u32,
    pub player: Obstacle,
    pub others: Vec<Obstacle>,
    pub queue: Vec<Command>,
    pub log: Vec<Event>,
}
impl Driver {
    pub fn new(w: World) -> Driver {
        let player = Obstacle { id: PLAYER_ID, x: 0.0, y: w.nav.height(0.0, 0.0), z: 0.0, half: Obstacle::pack(0.25, 0.25), ..Default::default() };
        Driver { w, tick: 0, player, others: vec![], queue: vec![], log: vec![] }
    }
    pub fn cmd(&mut self, op: u32, target: u32, f: &[f32]) {
        let mut c = Command { op, target, f: [0.0; 6] };
        c.f[..f.len()].copy_from_slice(f);
        self.queue.push(c);
    }
    pub fn density(&mut self, v: u32, p: u32) {
        self.cmd(op::DENSITY, 0, &[v as f32, p as f32]);
    }
    pub fn place(&mut self, x: f32, z: f32) {
        (self.player.x, self.player.z) = (x, z);
        self.player.y = self.w.nav.height(x, z);
        (self.player.vx, self.player.vz) = (0.0, 0.0);
    }
    /// Moves the player towards a point at a speed for one tick. Returns the distance left.
    pub fn walk_to(&mut self, x: f32, z: f32, v: f32) -> f32 {
        let (dx, dz, d) = unit(x - self.player.x, z - self.player.z);
        let s = (v * DT).min(d);
        self.player.x += dx * s;
        self.player.z += dz * s;
        self.player.y = self.w.nav.height(self.player.x, self.player.z);
        (self.player.vx, self.player.vz) = (dx * s / DT, dz * s / DT);
        if s > 0.0 {
            self.player.yaw = yaw_of(dx, dz);
        }
        d - s
    }
    pub fn step(&mut self) -> &[Event] {
        self.tick += 1;
        self.w.obstacles[0] = self.player;
        self.w.obstacles[1..1 + self.others.len()].copy_from_slice(&self.others);
        self.w.commands[..self.queue.len()].copy_from_slice(&self.queue);
        let n = self.w.step(self.tick, 1 + self.others.len(), self.queue.len());
        self.queue.clear();
        self.log.extend_from_slice(&self.w.events[..n]);
        let k = self.log.len() - n;
        &self.log[k..]
    }
    pub fn run(&mut self, ticks: u32) {
        for _ in 0..ticks {
            self.step();
        }
    }
    pub fn count(&self, kind: u32) -> usize {
        self.log.iter().filter(|e| e.kind == kind).count()
    }
    pub fn active(&self) -> impl Iterator<Item = usize> + '_ {
        (0..self.w.slots.len()).filter(|&i| self.w.slots[i].role != Role::Free)
    }
    pub fn vehicles(&self) -> Vec<usize> {
        self.active().filter(|&i| self.w.slots[i].role == Role::Vehicle).collect()
    }
    pub fn walkers(&self) -> Vec<usize> {
        self.active().filter(|&i| self.w.slots[i].role == Role::Ped).collect()
    }
    pub fn behaviour(&self, i: usize) -> u32 {
        self.w.curr[i].state & 0xff
    }
}

/// Two loops of road that share a middle street, 160 by 160 m, flat, without buildings.
pub fn loops(hw: f32, seed: u32) -> Driver {
    use anam_sim::town::NavBuilder;
    let mut b = NavBuilder::default();
    let flat = |_: f32, _: f32| 0.0f32;
    // The outer corners are rounded in three steps, as roads in the real map are.
    let ring = [(0.0, -80.0), (60.0, -80.0), (74.0, -74.0), (80.0, -60.0), (80.0, 60.0), (74.0, 74.0), (60.0, 80.0), (0.0, 80.0), (-60.0, 80.0), (-74.0, 74.0), (-80.0, 60.0), (-80.0, -60.0), (-74.0, -74.0), (-60.0, -80.0)];
    let p: Vec<u32> = ring.iter().map(|q| b.node(q.0, 0.0, q.1)).collect();
    for i in 0..p.len() {
        b.road(p[i], p[(i + 1) % p.len()], hw, 11.0, 1, true, i as u32, &flat);
    }
    b.road(p[0], p[7], hw, 11.0, 1, true, 99, &flat);
    let n = Nav::parse(&b.to_bytes(30.0, &flat)).unwrap();
    let mut d = Driver::new(World::new(n, seed, 64, 32, 32));
    d.place(0.0, 0.0);
    d.player.x = -40.0;
    d
}
pub fn block(x: f32, z: f32, half_w: f32, half_l: f32) -> Obstacle {
    Obstacle { id: (8 << 28) | 5000 + (x.abs() * 7.0) as u32 + (z.abs() * 131.0) as u32, x, z, half: Obstacle::pack(half_w, half_l), ..Default::default() }
}

/// Wanders over the pavement network at a given speed, like a player exploring on foot.
pub struct Stroll {
    rng: Rng,
    edge: u32,
}
impl Stroll {
    pub fn new(d: &mut Driver, seed: u32, x: f32, z: f32) -> Stroll {
        let w = &d.w;
        let (e, _, _) = w.roads.nearest(&w.nav, x, z, 80.0, |e| w.nav.edges[e as usize].flags & ef::SIDEWALK != 0).unwrap();
        let n = w.nav.nodes[w.nav.edges[e as usize].from as usize];
        d.place(n.x, n.z);
        Stroll { rng: Rng::new(seed, 55), edge: e }
    }
    pub fn step(&mut self, d: &mut Driver, v: f32) {
        let to = d.w.nav.nodes[d.w.nav.edges[self.edge as usize].to as usize];
        if d.walk_to(to.x, to.z, v) > 0.05 {
            return;
        }
        let back = d.w.roads.walk_rev[self.edge as usize];
        let next: Vec<u32> = (to.first..to.first + to.count).filter(|&e| d.w.nav.edges[e as usize].flags & ef::WALK != 0 && d.w.nav.edges[e as usize].flags & ef::STAIRS == 0 && e != back).collect();
        self.edge = if next.is_empty() { back } else { next[self.rng.below(next.len() as u32) as usize] };
        assert_ne!(self.edge, NONE);
    }
}

/// Deepest overlap of an agent with a wall at its height, in metres. 9 when its centre is inside a building.
pub fn wall_overlap(w: &World, i: usize) -> f32 {
    let (a, s) = (&w.curr[i], &w.slots[i]);
    if w.nav.inside_building(a.x, a.z, a.y) {
        return 9.0;
    }
    if s.role == Role::Ped {
        return 0.25 - w.nav.wall_distance(a.x, a.z, a.y, 0.6);
    }
    let (dx, dz) = forward(a.yaw);
    let mut worst = 0.0f32;
    let mut l = -(s.hl - s.hw);
    while l <= s.hl - s.hw + 0.01 {
        worst = worst.max(s.hw - w.nav.wall_distance(a.x + dx * l, a.z + dz * l, a.y, s.hw + 0.3));
        l += s.hw;
    }
    worst
}

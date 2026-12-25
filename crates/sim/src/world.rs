//! The whole state and the order in which one tick runs.
use crate::abi::*;
use crate::archetype;
use crate::crowd::Ped;
use crate::grid::*;
use crate::junction::Grant;
use crate::math::*;
use crate::nav::{Nav, NONE};
use crate::pursuit::{Pursuit, Unit};

use crate::rng::Rng;
use crate::roads::Roads;
use crate::route::Router;

use crate::traffic::{Mode, Veh};

pub const DT: f32 = 1.0 / 60.0;
/// Decisions run every sixth tick for each slot.
pub const GROUPS: u32 = 6;
pub const DECIDE_DT: f32 = GROUPS as f32 * DT;
pub const MAX_EVENTS: usize = 512;
/// Honks, near misses and other optional events stop here so that spawns always fit.
const OPTIONAL_EVENTS: usize = 128;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Role {
    #[default]
    Free,
    Vehicle,
    Ped,
    /// An assistant on foot.
    Officer,
    Flyer,
}
/// Private state common to every agent.
#[derive(Clone, Copy, Debug, Default)]
pub struct Slot {
    pub role: Role,
    pub generation: u8,
    pub arch: u32,
    pub hl: f32,
    pub hw: f32,
    /// Handed to physics: Rust copies the pose from the obstacle list.
    pub physics: bool,
    pub seen_obstacle: bool,
    pub fault: bool,
    /// Placed by a Spawn command. It belongs to the caller: never recycled and not counted in the density.
    pub kept: bool,
    /// Distance the body can still move before walls need another look.
    pub wall_slack: f32,
    /// Constant per agent, 0..1. Sets temper, politeness and habits.
    pub trait_a: f32,
    pub trait_b: f32,
    pub mark_x: f32,
    pub mark_z: f32,
    /// Seconds since the agent last got 2 m away from its mark, not counting red lights.
    pub still: f32,
}
#[derive(Clone, Copy, Debug, Default)]
pub struct Player {
    pub known: bool,
    pub id: u32,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub yaw: f32,
    pub vx: f32,
    pub vz: f32,
    pub speed: f32,
    pub hl: f32,
    pub hw: f32,
    pub seated: bool,
    /// Slot of the vehicle the player drives, when it is one of ours.
    pub slot: u32,
    /// Direction of travel, or the way the player faces when standing.
    pub tx: f32,
    pub tz: f32,
}
#[derive(Clone, Copy, Debug, Default)]
pub struct View {
    pub known: bool,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub dx: f32,
    pub dz: f32,
    pub half: f32,
}
#[derive(Clone, Copy, Debug)]
pub struct Threat {
    pub x: f32,
    pub z: f32,
    pub radius: f32,
    pub strength: f32,
}

pub struct World {
    pub nav: Nav,
    pub roads: Roads,
    pub prev: Vec<Agent>,
    pub curr: Vec<Agent>,
    pub obstacles: Vec<Obstacle>,
    pub commands: Vec<Command>,
    pub events: Vec<Event>,
    pub event_count: usize,
    pub slots: Vec<Slot>,
    pub vehs: Vec<Veh>,
    pub peds: Vec<Ped>,
    pub units: Vec<Unit>,
    pub pursuit: Pursuit,
    pub router: Router,
    /// Tick until which pursuers expect a jam on an edge.
    pub edge_jam: Vec<u32>,

    pub free: Vec<u32>,
    free_head: usize,
    free_len: usize,
    pub tick: u32,
    pub seed: u32,
    pub grid: Grid,
    pub player: Player,
    pub view: View,
    pub rain: f32,
    pub want_vehicles: u32,
    pub want_peds: u32,
    pub vehicles: u32,
    pub walkers: u32,
    pub filled: bool,
    pub rng_traffic: Rng,
    pub rng_crowd: Rng,
    pub rng_spawn: Rng,
    pub grants: Vec<Grant>,
    pub requests: Vec<(f32, u32)>,
    pub claims: Vec<Grant>,
    /// People on and waiting at each crossing, by canonical walk edge.
    pub cross_busy: Vec<u8>,
    pub cross_wait: Vec<u8>,
    /// Tick until which drivers avoid an edge.
    pub edge_block: Vec<u32>,
    /// Vehicles on each edge. Drivers prefer quieter streets.
    pub edge_load: Vec<u8>,
    /// Vehicles that the streets around the player can carry.
    pub room: u32,
    pub near_drive: Vec<u32>,
    pub near_walk: Vec<u32>,
    pub near_at: (f32, f32),
    pub threats: Vec<Threat>,
    pub push: Vec<(f32, f32)>,
    /// Vehicles removed while stuck for more than 20 s, red lights included.
    pub removed_stuck: u32,
    /// For measurements only: leaves stuck vehicles in place, so that a jam cannot hide behind the recycling.
    pub keep_stuck: bool,
    /// Slot announced most recently.
    pub last: usize,
}

impl World {
    pub fn new(nav: Nav, seed: u32, agents: u32, obstacles: u32, commands: u32) -> World {
        let roads = Roads::build(&nav);
        Self::with_roads(nav, roads, seed, agents, obstacles, commands)
    }
    pub fn with_roads(nav: Nav, roads: Roads, seed: u32, agents: u32, obstacles: u32, commands: u32) -> World {
        assert!((1..=SLOT_LIMIT).contains(&agents), "agents must be 1..={SLOT_LIMIT}, got {agents}");
        let (n, ne) = (agents as usize, nav.edges.len());
        let mut w = World {
            prev: vec![Agent::default(); n],
            curr: vec![Agent::default(); n],
            obstacles: vec![Obstacle::default(); obstacles as usize],
            commands: vec![Command::default(); commands as usize],
            events: vec![Event::default(); MAX_EVENTS],
            event_count: 0,
            slots: vec![Slot::default(); n],
            vehs: vec![Veh::default(); n],
            peds: vec![Ped::default(); n],
            units: vec![Unit::default(); n],
            pursuit: Pursuit::new(seed),
            router: Router::new(nav.nodes.len(), ne),
            edge_jam: vec![0; ne],

            free: vec![0; n],
            free_head: 0,
            free_len: 0,
            tick: 0,
            seed,
            grid: Grid::new(n, obstacles as usize),
            player: Player::default(),
            view: View::default(),
            rain: 0.0,
            want_vehicles: 0,
            want_peds: 0,
            vehicles: 0,
            walkers: 0,
            filled: false,
            rng_traffic: Rng::new(seed, 1),
            rng_crowd: Rng::new(seed, 2),
            rng_spawn: Rng::new(seed, 3),
            grants: Vec::with_capacity(n * 4),
            requests: Vec::with_capacity(n),
            claims: Vec::with_capacity(n),
            cross_busy: vec![0; ne],
            cross_wait: vec![0; ne],
            edge_block: vec![0; ne],
            edge_load: vec![0; ne],
            room: 0,
            near_drive: Vec::with_capacity(ne),
            near_walk: Vec::with_capacity(ne),
            near_at: (f32::MAX, 0.0),
            threats: Vec::with_capacity(commands as usize + 16),
            push: vec![(0.0, 0.0); n],
            removed_stuck: 0,
            keep_stuck: false,
            last: 0,
            nav,
            roads,
        };
        w.reset(seed);
        w
    }

    /// Back to the state of a new world on the same map.
    pub fn reset(&mut self, seed: u32) {
        self.seed = seed;
        self.tick = 0;
        self.event_count = 0;
        self.prev.fill(Agent::default());
        self.curr.fill(Agent::default());
        self.slots.fill(Slot::default());
        self.units.fill(Unit::default());
        self.pursuit = Pursuit::new(seed);
        self.router.reset();
        self.edge_jam.fill(0);

        for (i, f) in self.free.iter_mut().enumerate() {
            *f = i as u32;
        }
        (self.free_head, self.free_len) = (0, self.free.len());
        self.player = Player::default();
        self.view = View::default();
        self.rain = 0.0;
        (self.want_vehicles, self.want_peds, self.vehicles, self.walkers) = (0, 0, 0, 0);
        self.filled = false;
        self.rng_traffic = Rng::new(seed, 1);
        self.rng_crowd = Rng::new(seed, 2);
        self.rng_spawn = Rng::new(seed, 3);
        self.grants.clear();
        self.requests.clear();
        self.claims.clear();
        self.cross_busy.fill(0);
        self.cross_wait.fill(0);
        self.edge_block.fill(0);
        self.edge_load.fill(0);
        self.room = 0;
        self.near_drive.clear();
        self.near_walk.clear();
        self.near_at = (f32::MAX, 0.0);
        self.threats.clear();
        self.removed_stuck = 0;
        self.last = 0;

        self.grid.clear();
        self.grid.index();
    }

    /// One tick of 1/60 s. Returns the number of events written.
    pub fn step(&mut self, tick: u32, obstacles: usize, commands: usize) -> usize {
        self.prev.copy_from_slice(&self.curr);
        self.event_count = 0;
        self.tick = tick;
        self.threats.clear();
        let obstacles = obstacles.min(self.obstacles.len());
        self.read_player(obstacles);
        for k in 0..commands.min(self.commands.len()) {
            let c = self.commands[k];
            self.command(&c);
        }
        self.mirror_physics(obstacles);
        self.populate();
        self.populate_units();

        self.collect_bodies(obstacles);
        self.apply_threats();
        self.count_crossings();
        self.count_traffic();
        self.update_pursuit();

        for i in 0..self.slots.len() {
            let mine = i as u32 % GROUPS == tick % GROUPS;
            match self.slots[i].role {
                Role::Vehicle if !self.slots[i].physics => self.think_vehicle(i, mine),
                Role::Ped if !self.slots[i].physics => self.think_ped(i, mine),
                Role::Officer if !self.slots[i].physics => self.think_officer(i, mine),
                Role::Flyer if !self.slots[i].physics => self.think_flyer(i, mine),

                _ => {}
            }
        }
        self.grant_junctions();
        self.move_all();
        self.event_count
    }

    pub fn emit(&mut self, kind: u32, a: u32, b: u32, x: f32, y: f32, z: f32, value: f32) {
        let must = matches!(kind, event::SPAWNED | event::DESPAWNED | event::CAUGHT | event::PURSUIT_CHANGED);
        if self.event_count >= if must { MAX_EVENTS } else { OPTIONAL_EVENTS } {
            debug_assert!(!must, "event buffer overflow");
            return;
        }
        self.events[self.event_count] = Event { kind, a, b, tick: self.tick, x, y, z, value };
        self.event_count += 1;
    }

    fn read_player(&mut self, obstacles: usize) {
        let known = obstacles > 0 && kind_of(self.obstacles[0].id) == kind::PLAYER;
        if !known {
            self.player.known = false;
            return;
        }
        let o = self.obstacles[0];
        let speed = len(o.vx, o.vz);
        let (tx, tz) = if speed > 0.5 { (o.vx / speed, o.vz / speed) } else { forward(o.yaw) };
        self.player = Player {
            known: true,
            id: o.id,
            x: o.x,
            y: o.y,
            z: o.z,
            yaw: o.yaw,
            vx: o.vx,
            vz: o.vz,
            speed,
            hl: o.half_l().max(0.2),
            hw: o.half_w().max(0.2),
            seated: o.half_l() > 0.6,
            slot: NO_SLOT,
            tx,
            tz,
        };
    }

    fn command(&mut self, c: &Command) {
        match c.op {
            op::SPAWN => {
                if archetype::known(c.target) {
                    if let Some(i) = self.spawn_at(c.target, c.f[0], c.f[2], c.f[3]) {
                        self.keep(i);
                    }
                }
            }
            op::DESPAWN => {
                if let Some(i) = self.resolve(c.target) {
                    self.remove(i);
                }
            }
            op::SET_WARNING => self.set_warning(c.target, [c.f[0], c.f[1], c.f[2]]),
            op::DISGUISE => self.disguise(c.f[0]),
            op::STARTLE => self.threats.push(Threat { x: c.f[0], z: c.f[2], radius: c.f[3], strength: c.f[4].clamp(0.0, 1.0) }),
            op::TAKEOVER => {
                if let Some(i) = self.resolve(c.target) {
                    let s = &mut self.slots[i];
                    (s.physics, s.seen_obstacle, s.fault) = (true, false, false);
                    self.curr[i].flags |= flag::PHYSICS;
                }
            }
            op::RELEASE => {
                if let Some(i) = self.resolve(c.target) {
                    self.release(i, c.f);
                }
            }
            op::ABANDON => {
                if let Some(i) = self.resolve(c.target) {
                    self.vehs[i].abandoned = true;
                    if self.slots[i].role == Role::Vehicle && !self.slots[i].physics {
                        self.vehs[i].mode = Mode::Parked;
                    }
                }
            }
            op::DENSITY => {
                let room = self.slots.len() as u32;
                self.want_vehicles = (c.f[0].max(0.0) as u32).min(room);
                self.want_peds = (c.f[1].max(0.0) as u32).min(room - self.want_vehicles);
            }
            op::VIEW => {
                let (dx, dz) = forward(c.f[3]);
                self.view = View { known: true, x: c.f[0], y: c.f[1], z: c.f[2], dx, dz, half: c.f[4] };
            }
            op::RAIN => self.rain = c.f[0].clamp(0.0, 1.0),
            op::DOWN => {
                if let Some(i) = self.resolve(c.target) {
                    if self.slots[i].role == Role::Ped {
                        self.knock_down(i, c.f[0].clamp(0.5, 60.0), 0.0, 0.0);
                    }
                }
            }
            _ => {}
        }
    }

    /// Slot of a live id. Stale generations do not resolve.
    pub fn resolve(&self, id: u32) -> Option<usize> {
        let i = slot_of(id) as usize;
        (i < self.slots.len() && self.slots[i].role != Role::Free && self.curr[i].id == id).then_some(i)
    }

    /// Bodies owned by physics follow the obstacle that carries their id.
    fn mirror_physics(&mut self, obstacles: usize) {
        for k in 0..obstacles {
            let o = self.obstacles[k];
            let Some(i) = self.resolve(o.id) else { continue };
            if !self.slots[i].physics {
                continue;
            }
            self.slots[i].seen_obstacle = true;
            let p = self.prev[i];
            let a = &mut self.curr[i];
            (a.x, a.y, a.z, a.yaw, a.vx, a.vz) = (o.x, o.y, o.z, o.yaw, o.vx, o.vz);
            a.vy = (a.y - p.y) / DT;
            a.yaw_rate = wrap(a.yaw - p.yaw) / DT;
            let (dx, dz) = forward(o.yaw);
            a.speed = o.vx * dx + o.vz * dz;
            if self.player.known && self.player.seated && dist2(o.x, o.z, self.player.x, self.player.z) < 1.0 {
                self.player.slot = i as u32;
            }
        }
        for i in 0..self.slots.len() {
            if !self.slots[i].physics {
                continue;
            }
            if !self.slots[i].seen_obstacle {
                let a = &mut self.curr[i];
                (a.vx, a.vy, a.vz, a.yaw_rate, a.speed) = (0.0, 0.0, 0.0, 0.0, 0.0);
                let a = *a;
                if !self.slots[i].fault {
                    self.slots[i].fault = true;
                    self.emit(event::ABI_FAULT, a.id, 0, a.x, a.y, a.z, 1.0);
                }
            }
            self.slots[i].seen_obstacle = false;
        }
    }

    fn collect_bodies(&mut self, obstacles: usize) {
        self.grid.clear();
        let p = self.player;
        for (i, s) in self.slots.iter().enumerate() {
            let kind = match s.role {
                Role::Free => continue,
                Role::Vehicle => BodyKind::Vehicle,
                Role::Ped | Role::Officer => BodyKind::Ped,
                Role::Flyer => BodyKind::Thing,

            };
            let a = &self.curr[i];
            let (dx, dz) = forward(a.yaw);
            let kind = if p.known && p.slot == i as u32 { BodyKind::Player } else { kind };
            self.grid.add(Body { x: a.x, y: a.y, z: a.z, dx, dz, hl: s.hl, hw: s.hw, vx: a.vx, vz: a.vz, slot: i as u32, kind, id: a.id });
        }
        for k in 0..obstacles {
            let o = self.obstacles[k];
            if self.resolve(o.id).is_some() || (k == 0 && p.slot != NO_SLOT) {
                continue;
            }
            let (dx, dz) = forward(o.yaw);
            let kind = if k == 0 && p.known { BodyKind::Player } else { BodyKind::Thing };
            self.grid.add(Body { x: o.x, y: o.y, z: o.z, dx, dz, hl: o.half_l().max(0.2), hw: o.half_w().max(0.2), vx: o.vx, vz: o.vz, slot: NO_SLOT, kind, id: o.id });
        }
        self.grid.index();
    }

    // Slots -----------------------------------------------------------------

    pub fn take_slot(&mut self, role: Role, arch: u32) -> Option<usize> {
        if self.free_len == 0 {
            return None;
        }
        let i = self.free[self.free_head] as usize;
        self.free_head = (self.free_head + 1) % self.free.len();
        self.free_len -= 1;
        let t = archetype::get(arch);
        let generation = self.slots[i].generation.wrapping_add(1);
        self.slots[i] = Slot {
            role,
            generation,
            arch,
            hl: t.length * 0.5,
            hw: t.width * 0.5,
            trait_a: self.rng_spawn.unit(),
            trait_b: self.rng_spawn.unit(),
            ..Default::default()
        };
        let colour = self.rng_spawn.next_u32() & 0xffff;
        self.curr[i] = Agent { id: make_id(t.kind, generation as u32, i as u32), arch: arch | (colour << 16), flags: flag::ACTIVE, ..Default::default() };
        Some(i)
    }
    /// Announces a new agent once its first pose is known.
    pub fn announce(&mut self, i: usize) {
        self.prev[i] = self.curr[i];
        self.last = i;

        let a = self.curr[i];
        (self.slots[i].mark_x, self.slots[i].mark_z) = (a.x, a.z);
        self.emit(event::SPAWNED, a.id, a.arch & 0xffff, a.x, a.y, a.z, a.yaw);
        match self.slots[i].role {
            Role::Vehicle => self.vehicles += 1,
            Role::Ped => self.walkers += 1,
            _ => {}
        }
    }
    /// Takes an agent out of the managed population.
    pub fn keep(&mut self, i: usize) {
        if !self.slots[i].kept {
            self.slots[i].kept = true;
            match self.slots[i].role {
                Role::Vehicle => self.vehicles -= 1,
                Role::Ped => self.walkers -= 1,
                _ => {}
            }
        }
    }
    pub fn remove(&mut self, i: usize) {
        let a = self.curr[i];
        let managed = !self.slots[i].kept as u32;
        match self.slots[i].role {
            Role::Free => return,
            Role::Vehicle => {
                self.vehicles -= managed;
                if self.slots[i].still > 20.0 && self.vehs[i].mode != Mode::Parked {
                    self.removed_stuck += 1;
                }
            }
            Role::Ped => {
                self.walkers -= managed;
                self.leave_group(i);
            }
            Role::Officer | Role::Flyer => {}
        }
        self.units[i] = Unit::default();
        self.grants.retain(|g| g.slot != i as u32);
        self.emit(event::DESPAWNED, a.id, 0, a.x, a.y, a.z, 0.0);
        self.slots[i] = Slot { generation: self.slots[i].generation, ..Default::default() };
        self.curr[i] = Agent::default();
        self.prev[i] = Agent::default();
        let at = (self.free_head + self.free_len) % self.free.len();
        self.free[at] = i as u32;
        self.free_len += 1;
    }
    pub fn free_slots(&self) -> usize {
        self.free_len
    }

    // Hash ------------------------------------------------------------------

    /// Covers visible records and the hidden state that steers them, so a divergence shows on the tick it happens.
    pub fn state_hash(&self) -> u32 {
        let mut h = 0x811c_9dc5u32;
        let mut add = |w: u32| h = (h ^ w).wrapping_mul(0x0100_0193).rotate_left(5);
        for (i, a) in self.curr.iter().enumerate() {
            let s = &self.slots[i];
            if s.role == Role::Free {
                continue;
            }
            for v in [a.x, a.y, a.z, a.yaw, a.vx, a.vy, a.vz, a.yaw_rate, a.pitch, a.roll, a.speed, a.anim] {
                add(v.to_bits());
            }
            for v in [a.id, a.arch, a.flags, a.state, s.still.to_bits(), s.physics as u32] {
                add(v);
            }
            match s.role {
                Role::Vehicle => self.vehs[i].digest(&mut add),
                Role::Ped | Role::Officer => self.peds[i].digest(&mut add),
                _ => {}
            }
        }
        for r in [&self.rng_traffic, &self.rng_crowd, &self.rng_spawn] {
            add(r.state as u32);
            add((r.state >> 32) as u32);
        }
        for g in &self.grants {
            add(g.slot);
            add(g.cluster);
        }
        self.pursuit_digest(&mut add);
        add(self.tick);

        add(self.vehicles << 16 | self.walkers);
        h
    }

    pub fn behaviour(&mut self, i: usize, b: u32, edge: u32) {
        self.curr[i].state = b | (if edge == NONE { 0xff_ffff } else { edge & 0xff_ffff }) << 8;
    }
    pub fn set_flag(&mut self, i: usize, f: u32, on: bool) {
        if on {
            self.curr[i].flags |= f;
        } else {
            self.curr[i].flags &= !f;
        }
    }
}

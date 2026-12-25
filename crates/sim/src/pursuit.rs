//! The team: what it believes, how long it looks, who goes where, and when the player is caught or away.
//! Units never read the position of the player unless one of them sees it.
use crate::abi::*;
use crate::archetype::*;
use crate::grid::*;
use crate::math::*;
use crate::nav::{edge_flag as ef, NONE};
use crate::rng::Rng;
use crate::route::*;
use crate::traffic::Mode;
use crate::world::*;

/// Seconds without sight after which each level gives up.
pub const HOLD: [f32; 6] = [0.0, 8.0, 14.0, 22.0, 32.0, 45.0];
pub const SIGHT: [f32; 6] = [0.0, 25.0, 35.0, 50.0, 65.0, 90.0];
pub const SEARCH: [f32; 6] = [0.0, 40.0, 65.0, 100.0, 150.0, 220.0];
pub const PACE: [f32; 6] = [0.0, 5.4, 8.5, 14.0, 22.0, 26.0];
const TEAM: [&[(u32, usize)]; 6] = [&[], &[(ASSISTANT, 2)], &[(KICKBOARD, 4)], &[(PATROL_CART, 3), (DRONE, 1)], &[(SUV, 4), (SHUTTLE, 1), (DRONE, 2)], &[(VAN, 6), (EAGLE, 1)]];
/// Continuous sight that turns suspicion into a chase, and that passes a sighting on to the others.
const NOTICE: f32 = 0.8;
const SHARE: f32 = 0.4;
/// The clock starts at the latest this long after a warning.
const ARRIVE: f32 = 20.0;
/// Seconds without sight before a chase turns into a search.
const GRACE: f32 = 2.0;

/// Longest way in seconds for an assistant who joins.
const WALK_IN: f32 = 25.0;

pub const CATCH_TIME: f32 = 1.5;
const CATCH_REACH: f32 = 1.2;
/// People that a full team brings along, on foot or on board.
pub const MAX_CREW: [usize; 6] = [8, 8, 8, 8, 10, 12];
const MAX_UNITS: usize = 32;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Team {
    #[default]
    None,
    Patrol,
    Suspicious,
    Chase,
    Search,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Duty {
    #[default]
    Active,
    /// A vehicle that waits while its crew is on foot.
    Crew,
    Stunned,
    Return,
}
#[derive(Clone, Copy, Debug, Default)]
pub struct Unit {
    pub on: bool,
    pub level: u8,
    /// Route field this unit follows.
    pub field: u8,
    pub duty: Duty,
    pub sees: bool,
    pub seen_for: f32,
    pub lost_for: f32,
    /// Id of the vehicle an assistant came from, or 0.
    pub parent: u32,
    pub crew: u8,
    pub crew_out: u8,
    pub timer: f32,
    pub stuck: f32,
    /// Seconds in service.
    pub age: f32,
    /// Stands at the entrance of a narrow street.
    pub mouth: bool,
    /// Seconds at a crawl in a narrow street.
    pub crawl: f32,



    /// Seconds left before a unit of another level goes home.
    pub retire: f32,
    pub halt: bool,
    pub turning: bool,
    /// Seconds during which a failed turn is not tried again.
    pub no_turn: f32,
    /// Seconds the vehicle has stood with the doors opening.
    pub door: f32,


    // On foot and in the air
    pub edge: u32,
    pub want: (f32, f32),
    pub climb: f32,
    pub slow: f32,
    pub phase: u8,
    pub dives: u8,

    pub goal: [f32; 3],
}
#[derive(Clone, Copy, Debug, Default)]
pub struct Pursuit {
    pub level: usize,
    pub team: Team,
    /// The player has been identified since the warning began.
    pub engaged: bool,
    pub belief: [f32; 3],
    pub vel: (f32, f32),
    /// Seconds since the belief was last confirmed.
    pub since: f32,
    pub clock: f32,
    running: bool,
    waited: f32,
    pub capture: f32,
    spawn_in: f32,
    /// Seconds until another drone may take off.
    pub drone_in: f32,
    /// Seconds until the eagle has rested.
    pub eagle_in: f32,


    /// Seconds until each field gets a new search point.
    look_in: [f32; FIELDS],
    pub pursuers: u32,
    reported: (Team, usize),
    pub caught: u32,
    rng: Rng,
}
impl Pursuit {
    pub fn new(seed: u32) -> Pursuit {
        Pursuit { rng: Rng::new(seed, 4), ..Default::default() }
    }
    /// A random angle up to the given size.
    pub fn turn(&mut self, most: f32) -> f32 {
        self.rng.range(-most, most)
    }
    /// Progress of the escape, 0..1.
    pub fn escape(&self) -> f32 {
        if self.level == 0 { 0.0 } else { (self.clock / HOLD[self.level]).clamp(0.0, 1.0) }
    }
    pub fn code(&self) -> u32 {
        match self.team {
            Team::None => 0,
            Team::Patrol | Team::Suspicious => 1,
            Team::Chase => 2,
            Team::Search => 3,
        }
    }
}

impl World {
    // Commands ------------------------------------------------------------------

    pub fn set_warning(&mut self, level: u32, at: [f32; 3]) {
        let level = level.min(5) as usize;
        if level == self.pursuit.level {
            return;
        }
        if level == 0 {
            self.stand_down();
            return;
        }
        let fresh = self.pursuit.level == 0;
        self.pursuit.level = level;
        if fresh || !self.pursuit.engaged {
            let p = &mut self.pursuit;
            (p.belief, p.vel, p.since) = (at, (0.0, 0.0), 0.0);
            (p.clock, p.running, p.waited, p.capture, p.spawn_in) = (0.0, false, 0.0, 0.0, 0.0);
            p.look_in = [0.0; FIELDS];
            p.team = Team::Patrol;
        }
        self.pursuit.spawn_in = 0.0;
        for i in 0..self.slots.len() {
            if self.units[i].on && self.units[i].duty != Duty::Return {
                self.units[i].retire = if self.units[i].level as usize == level { f32::MAX } else { 12.0 };
            }
        }
    }
    /// Shortens the rest of the search.
    pub fn disguise(&mut self, f: f32) {
        let p = &mut self.pursuit;
        if p.level > 0 {
            let left = HOLD[p.level] - p.clock;
            p.clock += left * f.clamp(0.0, 1.0);
        }
    }
    pub fn stand_down(&mut self) {
        let p = &mut self.pursuit;
        (p.level, p.team, p.engaged, p.clock, p.running, p.capture) = (0, Team::None, false, 0.0, false, 0.0);
        self.router.stop();
        for i in 0..self.slots.len() {
            if self.units[i].on {
                self.send_home(i);
            }
        }
    }
    pub fn send_home(&mut self, i: usize) {
        let u = &mut self.units[i];
        u.duty = Duty::Return;
        (u.sees, u.halt, u.turning) = (false, false, false);
        self.set_flag(i, flag::PURSUING | flag::BEACON, false);
        self.set_flag(i, flag::RETURNING, true);
        if self.slots[i].role == Role::Vehicle && !self.slots[i].physics && self.vehs[i].mode == Mode::Parked && !self.vehs[i].abandoned {
            self.rejoin_road(i);
        }
    }

    // Arrival and departure -------------------------------------------------------

    pub fn make_unit(&mut self, i: usize, level: usize) {
        let arch = self.slots[i].arch;
        let crew = match arch {
            PATROL_CART | KICKBOARD => 1,
            SUV | VAN | SHUTTLE => 2,
            _ => 0,
        };
        self.units[i] = Unit { on: true, level: level as u8, retire: f32::MAX, edge: NONE, crew, field: if self.slots[i].role == Role::Officer { WALK } else { ROAD } as u8, ..Default::default() };
        self.keep(i);
        self.set_flag(i, flag::PURSUING, true);
        self.set_flag(i, flag::BEACON, self.slots[i].role == Role::Vehicle && arch != KICKBOARD);
    }

    /// Runs next to populate(), before bodies are collected.
    pub fn populate_units(&mut self) {
        for i in 0..self.slots.len() {
            if !self.units[i].on || self.slots[i].physics {
                continue;
            }
            self.units[i].age += DT;
            let u = self.units[i];
            let a = self.curr[i];
            let far = self.player.known && dist2(a.x, a.z, self.player.x, self.player.z) > 260.0 * 260.0;
            let mine = i as u32 % 20 == self.tick % 20;
            let gone = match u.duty {
                Duty::Return => far || (mine && self.gone_from_view(i)),
                _ => mine && self.slots[i].role != Role::Flyer && (u.stuck > 12.0 || self.useless(i) || dist2(a.x, a.z, self.pursuit.belief[0], self.pursuit.belief[2]) > if self.pursuit.team == Team::Chase { 150.0f32.powi(2) } else { 190.0f32.powi(2) }) && self.unseen(i) && self.out_of_reach(i),
            };
            if gone {
                self.remove(i);
                continue;
            }
            if u.retire < f32::MAX && u.duty != Duty::Return {
                self.units[i].retire -= DT;
                if self.units[i].retire <= 0.0 {
                    self.send_home(i);
                }
            }
        }
        let level = self.pursuit.level;
        if level == 0 || !self.player.known {
            return;
        }
        self.pursuit.drone_in = (self.pursuit.drone_in - DT).max(0.0);
        self.pursuit.eagle_in = (self.pursuit.eagle_in - DT).max(0.0);
        self.pursuit.spawn_in -= DT;
        if self.pursuit.spawn_in > 0.0 || self.free_slots() == 0 {
            return;
        }
        self.pursuit.spawn_in = 0.1;
        for &(arch, want) in TEAM[level] {
            let have = (0..self.slots.len()).filter(|&i| self.units[i].on && self.units[i].duty != Duty::Return && self.slots[i].arch == arch && self.units[i].parent == 0 && self.units[i].level as usize == level).count();
            // The crews on foot belong to the team: without room for its own, another van would only stand in the queue.
            let large = get(arch).length > 4.0 && road_class(arch) > 0 && arch != EAGLE;
            if large && (2..want).contains(&have) && self.crew_on_foot() + self.crew_on_board() + 2 > MAX_CREW[level] {
                continue;
            }
            if have < want && !(arch == DRONE && self.pursuit.drone_in > 0.0) && !(arch == EAGLE && self.pursuit.eagle_in > 0.0) {
                let made = match arch {
                    ASSISTANT => self.spawn_officer(),
                    DRONE | EAGLE => self.spawn_flyer(arch),
                    _ => self.spawn_road_unit(arch),
                };
                if let Some(i) = made {
                    self.make_unit(i, level);
                    self.pursuit.spawn_in = 0.35;
                }
                return;
            }
        }
    }
    /// Jammed or on a long way round while the chase is elsewhere: a colleague on a better approach takes over. The caller
    /// checks that the player cannot see it.
    fn useless(&self, i: usize) -> bool {
        let (u, a, b) = (&self.units[i], &self.curr[i], self.pursuit.belief);
        // Crew members left far behind make room for a fresh van.
        if self.slots[i].role == Role::Officer {
            return self.pursuit.level >= 4 && self.pursuit.engaged && u.duty == Duty::Active && !u.sees && u.age > 8.0 && dist2(a.x, a.z, b[0], b[2]) > 55.0 * 55.0;
        }
        if self.slots[i].role != Role::Vehicle || !self.pursuit.engaged || u.duty != Duty::Active || u.age < 5.0 || dist2(a.x, a.z, b[0], b[2]) < 70.0 * 70.0 {
            return false;
        }
        u.stuck > 3.0 || matches!(self.vehs[i].mode, crate::traffic::Mode::Turn | crate::traffic::Mode::Reverse) || (self.pursuit.team == Team::Chase && self.unit_cost(i, ROAD) > 22.0)
    }
    /// Far away or behind something: a player who turns round at this moment misses nothing.
    fn out_of_reach(&self, i: usize) -> bool {
        let (a, p) = (&self.curr[i], &self.player);
        dist2(a.x, a.z, p.x, p.z) > 60.0 * 60.0 || !self.nav.sight([p.x, p.y + 1.6, p.z], [a.x, a.y + 1.2, a.z])
    }
    fn gone_from_view(&self, i: usize) -> bool {
        if self.slots[i].role == Role::Flyer {
            let (a, p) = (&self.curr[i], &self.player);
            return dist2(a.x, a.z, p.x, p.z) > 170.0 * 170.0;
        }
        self.unseen(i) && self.out_of_reach(i)
    }
    fn spawn_road_unit(&mut self, arch: u32) -> Option<usize> {
        if self.near_drive.is_empty() || !self.router.fields[ROAD].ready {
            return None;
        }
        let class = road_class(arch);
        let (near, reach) = if class == 0 { (40.0, 85.0) } else { (45.0, 140.0) };
        let half = get(arch).length * 0.5;
        let mut best = (f32::MAX, NONE, 0.0);
        for _ in 0..40 {
            let e = self.near_drive[self.pursuit.rng.below(self.near_drive.len() as u32) as usize];
            let d = self.nav.edges[e as usize];
            let at = self.pursuit.rng.range(0.2, 0.8) * d.len;
            let (a, dir) = (self.nav.nodes[d.from as usize], self.roads.dir[e as usize]);
            let (x, z) = (a.x + dir.0 * at, a.z + dir.1 * at);
            let away = dist(x, z, self.player.x, self.player.z);
            if !self.roads.open[class][e as usize] || away < near || away > reach || !self.spawn_allowed(x, z) || self.close_to_cluster(e, x, z, half + 6.0) || !self.space_free(x, z, half + 4.0) {
                continue;
            }
            // Different approaches make a net, so the shortest way is only a preference.
            // Someone who comes from ahead meets a player who runs.
            let v = self.pursuit.vel;
            let (vx, vz, _) = unit(v.0, v.1);
            let (bx, bz, _) = unit(x - self.pursuit.belief[0], z - self.pursuit.belief[2]);
            // Two in one street only queue behind each other.
            let crowd = (0..self.slots.len()).filter(|&k| self.units[k].on && self.slots[k].role == Role::Vehicle && dist2(self.curr[k].x, self.curr[k].z, x, z) < 1600.0).count() as f32;
            let c = self.cost_from(ROAD, e, at) + self.pursuit.rng.range(0.0, 6.0) - (vx * bx + vz * bz) * 6.0 + crowd * 8.0 + if half > 2.0 && self.narrow(e) { 60.0 } else { 0.0 };
            if c < best.0 {
                best = (c, e, at);
            }
        }
        if best.1 == NONE { None } else { self.create_vehicle(arch, best.1, best.2) }
    }
    fn spawn_officer(&mut self) -> Option<usize> {
        if self.near_walk.is_empty() || !self.router.fields[WALK].ready {
            return None;
        }
        let mut best = (f32::MAX, NONE, 0.0, 0.0);
        for _ in 0..40 {
            let e = self.near_walk[self.pursuit.rng.below(self.near_walk.len() as u32) as usize];
            let d = self.nav.edges[e as usize];
            let at = self.pursuit.rng.range(0.2, 0.8) * d.len;
            let (a, dir) = (self.nav.nodes[d.from as usize], self.roads.dir[e as usize]);
            let (x, z) = (a.x + dir.0 * at, a.z + dir.1 * at);
            if dist(x, z, self.player.x, self.player.z) > 75.0 || !self.spawn_allowed(x, z) || !self.space_free(x, z, 0.8) {
                continue;
            }
            let c = self.cost_from(WALK, e, at);
            // Near as the crow flies may be a long way round: such a patrol would walk away from the player first.
            if c > WALK_IN && self.pursuit.waited < 6.0 && !self.pursuit.engaged {
                continue;
            }
            let c = c + self.pursuit.rng.range(0.0, 4.0);
            if c < best.0 {
                best = (c, e, x, z);
            }
        }
        if best.1 == NONE {
            return None;
        }
        let y = self.roads.surface(&self.nav, best.1, best.2, best.3);
        self.create_officer(best.2, y, best.3, best.1)
    }
    pub fn create_officer(&mut self, x: f32, y: f32, z: f32, _edge: u32) -> Option<usize> {
        let i = self.take_slot(Role::Officer, ASSISTANT)?;
        self.peds[i] = crate::crowd::Ped { edge: NONE, next: NONE, leader: NONE, on_cross: NONE, wait_cross: NONE, cross_edge: NONE, pace: 1.6, ..Default::default() };
        let b = self.pursuit.belief;
        let a = &mut self.curr[i];
        (a.x, a.y, a.z, a.yaw) = (x, y, z, yaw_of(b[0] - x, b[2] - z));
        self.announce(i);
        Some(i)
    }

    // The team ------------------------------------------------------------------

    pub fn update_pursuit(&mut self) {
        let mut count = 0;
        for u in &self.units {
            count += (u.on && u.duty != Duty::Return) as u32;
        }
        self.pursuit.pursuers = count;
        if self.pursuit.level > 0 && self.player.known {
            self.sense();
            self.think_team();
            if self.pursuit.level > 0 {
                self.aim_fields();
                self.update_fields();
                if self.tick % 30 == 0 {
                    self.assign();
                }
                self.try_catch();
            }
        }
        let now = (self.pursuit.team, self.pursuit.level);
        if now != self.pursuit.reported {
            self.pursuit.reported = now;
            let b = self.pursuit.belief;
            self.emit(event::PURSUIT_CHANGED, self.pursuit.code(), self.pursuit.pursuers, b[0], b[1], b[2], now.1 as f32);
        }
    }

    fn sense(&mut self) {
        for i in 0..self.slots.len() {
            let u = self.units[i];
            if !u.on || i as u32 % GROUPS != self.tick % GROUPS {
                continue;
            }
            let blind = matches!(u.duty, Duty::Return | Duty::Stunned) || self.curr[i].flags & flag::DOWNED != 0;
            let range = SIGHT[self.pursuit.level];
            let alert = matches!(self.pursuit.team, Team::Chase | Team::Search);
            let sees = !blind && match self.slots[i].role {
                // Down on the ground and climbing back up, the eagle has lost sight of its prey.
                Role::Flyer if self.slots[i].arch == EAGLE && (u.phase == crate::flyer::DOWN || (u.dives > 0 && u.phase == 0 && u.timer > 2.0)) => false,
                Role::Flyer => self.sees_player(i, range, PI, 0.0, true),
                Role::Officer => self.sees_player(i, range, if alert { 1.75 } else { 0.96 }, 1.6, false),
                _ => self.sees_player(i, range, if alert { 1.75 } else { 0.96 }, 1.55, false),
            };
            let u = &mut self.units[i];
            // The first look counts from zero, so the total never exceeds the real time in view.
            u.seen_for = if !sees { 0.0 } else if u.sees { u.seen_for + DECIDE_DT } else { 1e-3 };
            u.lost_for = if sees { 0.0 } else { u.lost_for + DECIDE_DT };
            u.sees = sees;
        }
    }

    fn think_team(&mut self) {
        let (mut any, mut longest) = (false, 0.0f32);
        let mut arrived = false;
        let b = self.pursuit.belief;
        for i in 0..self.slots.len() {
            let u = &self.units[i];
            if u.on && u.duty != Duty::Return {
                any |= u.sees;
                longest = longest.max(u.seen_for);
                if self.slots[i].role == Role::Flyer {
                    continue;
                }

                arrived |= dist2(self.curr[i].x, self.curr[i].z, b[0], b[2]) < 144.0 || (self.slots[i].role == Role::Vehicle && u.field as usize == ROAD && self.pursuit.waited > 2.0 && self.router.fields[ROAD].goal() == (b[0], b[2]) && self.unit_left(i).is_some_and(|l| l < 4.0));
            }
        }
        let pl = self.player;
        let p = &mut self.pursuit;
        if !p.engaged {
            p.waited += DT;
            p.running |= arrived || p.waited > ARRIVE;
            p.team = if any { Team::Suspicious } else { Team::Patrol };
            if longest >= NOTICE - 0.01 {
                p.engaged = true;
                p.since = 0.0;
            }
        }
        if p.engaged {
            p.running = true;
            let sharing = p.team == Team::Chase && p.since < 0.05;
            if any && (longest >= SHARE - 0.01 || sharing) {
                p.belief = [pl.x, pl.y, pl.z];
                p.vel = (pl.vx, pl.vz);
                p.since = 0.0;
                p.team = Team::Chase;
            } else {
                p.since += DT;
                if p.since <= GRACE {

                    p.belief[0] += p.vel.0 * DT;
                    p.belief[2] += p.vel.1 * DT;
                } else if !any && p.team != Team::Search {
                    p.team = Team::Search;
                    p.look_in = [0.0; FIELDS];
                    // Two groups check the last place itself.
                    (p.look_in[ROAD], p.look_in[WALK]) = (9.0, 9.0);
                }
            }
            if any {
                p.clock = 0.0;
                if p.team == Team::Search {
                    // A glimpse is no chase yet, but it tells where to look.
                    p.belief = [pl.x, pl.y, pl.z];
                    p.vel = (pl.vx, pl.vz);
                    (p.look_in[ROAD], p.look_in[WALK]) = (9.0, 9.0);
                    self.router.aim(ROAD, pl.x, pl.z);
                    self.router.aim(WALK, pl.x, pl.z);
                }
            }
        }
        if p.running && !any {
            p.clock += DT;
            if p.clock >= HOLD[p.level] {
                self.stand_down();
            }
        }
    }

    // Where to go -----------------------------------------------------------------

    fn aim_fields(&mut self) {
        let b = self.pursuit.belief;
        if self.pursuit.team == Team::Chase {
            self.router.aim(ROAD, b[0], b[2]);
            self.router.aim(WALK, b[0], b[2]);
            if self.tick % 30 == 0 {
                self.pick_cuts();
            }
            return;
        }
        // Looking around: every field leads to its own point. On a fresh trail nobody stops for long.
        let pause = if self.pursuit.engaged && self.pursuit.since < 9.0 { 0.2 } else { 1.6 };

        for k in 0..FIELDS {
            self.pursuit.look_in[k] -= DT;
            let f = &self.router.fields[k];
            let g = f.goal();
            let reach = if on_foot(k) { 5.0 } else { 9.0 };
            if f.wanted && self.pursuit.look_in[k] > pause && self.tick % 6 == 0 {
                let there = (0..self.slots.len()).any(|i| self.units[i].on && self.slots[i].role != Role::Flyer && self.units[i].duty != Duty::Return && self.units[i].field as usize == k && (dist2(self.curr[i].x, self.curr[i].z, g.0, g.1) < reach * reach || (!on_foot(k) && self.slots[i].role == Role::Vehicle && self.unit_left(i).is_some_and(|l| l < 4.0))));
                if there {
                    self.pursuit.look_in[k] = pause;
                }
            }
            if self.pursuit.look_in[k] > 0.0 && f.wanted {
                continue;
            }
            let first = self.pursuit.team != Team::Search && self.pursuit.look_in[k] > -1.0 && (k == ROAD || k == WALK) && !f.wanted;
            let to = if first { Some((b[0], b[2])) } else { self.pick_look(k) };
            if let Some((x, z)) = to {
                self.router.aim(k, x, z);
            }
            self.pursuit.look_in[k] = if first { 20.0 } else { 14.0 };
        }
    }
    /// A point inside the search radius, away from the other points and rather in the direction in which the player left.
    fn pick_look(&mut self, k: usize) -> Option<(f32, f32)> {
        let foot = on_foot(k);
        // The circle grows with the time the player had to get away.
        let gone = if self.pursuit.engaged { self.pursuit.since } else { self.pursuit.waited * 0.7 };
        let r = (32.0 + gone * 6.0).min(SEARCH[self.pursuit.level]);

        let n = if foot { self.near_walk.len() } else { self.near_drive.len() } as u32;
        if n == 0 {
            return None;
        }
        let (b, v) = (self.pursuit.belief, self.pursuit.vel);
        let (vx, vz, _) = unit(v.0, v.1);
        let mut best = (f32::MIN, None);
        for _ in 0..60 {
            let j = self.pursuit.rng.below(n) as usize;
            let e = if foot { self.near_walk[j] } else { self.near_drive[j] };
            let q = self.nav.nodes[self.nav.edges[e as usize].to as usize];
            let (dx, dz, d) = unit(q.x - b[0], q.z - b[2]);
            if d > r {
                continue;
            }
            let mut apart = r;
            for (o, f) in self.router.fields.iter().enumerate() {
                if f.wanted && (o == k || on_foot(o) == foot) {
                    apart = apart.min(dist(q.x, q.z, f.goal().0, f.goal().1));
                }
            }
            // Fresh tracks count most.
            let trail = if gone < 8.0 { 1.0 } else { 0.5 };
            let score = apart / r * 1.4 + (dx * vx + dz * vz) * trail + self.pursuit.rng.range(0.0, 0.5);
            if score > best.0 {
                best = (score, Some((q.x, q.z)));
            }
        }
        best.1
    }
    /// Junctions ahead of the player, one on either side of the line of flight.
    fn pick_cuts(&mut self) {
        let (b, v) = (self.pursuit.belief, self.pursuit.vel);
        let (ux, uz, speed) = unit(v.0, v.1);
        if speed < 1.5 {
            for k in [CUT_A, CUT_B, WALK_CUT] {
                self.router.fields[k].wanted = false;
                self.router.fields[k].ready = false;
            }
            return;
        }
        let ahead = (45.0 + speed * 4.0).min(95.0);
        for (k, near, want, far) in [(CUT_A, 35.0, ahead, 130.0), (CUT_B, 35.0, ahead, 130.0), (WALK_CUT, 14.0, 32.0, 60.0)] {
            let foot = on_foot(k);
            let sign = if k == CUT_A { 1.0 } else if k == CUT_B { -1.0 } else { 0.0 };
            let rate = |x: f32, z: f32| {
                let (dx, dz, d) = unit(x - b[0], z - b[2]);
                let (along, side) = (dx * ux + dz * uz, -dx * uz + dz * ux);
                if d < near || d > far || along < 0.3 {
                    return f32::MAX;
                }
                (d - want).abs() / want + (1.0 - along) * 0.8 + if side * sign < -0.05 { 1.2 } else { 0.0 }
            };
            let now = self.router.fields[k].goal();
            let other = if k == CUT_B && self.router.fields[CUT_A].wanted { Some(self.router.fields[CUT_A].goal()) } else { None };
            let clash = |x: f32, z: f32| other.is_some_and(|o| dist2(x, z, o.0, o.1) < 625.0);
            // A post stays manned until the player has passed it or turned away.
            let keep = if self.router.fields[k].wanted && !clash(now.0, now.1) {
                let (dx, dz, d) = unit(now.0 - b[0], now.1 - b[2]);
                let along = dx * ux + dz * uz;
                if d > far || along < 0.15 { f32::MAX } else { (1.0 - along) * 0.8 }
            } else {
                f32::MAX
            };
            let mut best = (f32::MAX, (0.0, 0.0));
            self.roads.edges_near(&self.nav, b[0], b[2], far, |e| {
                let ok = if foot { self.nav.edges[e as usize].flags & ef::WALK != 0 } else { self.roads.open[1][e as usize] };
                if !ok {
                    return;
                }
                let q = self.nav.nodes[self.nav.edges[e as usize].to as usize];
                let r = rate(q.x, q.z);
                if r < best.0 && !clash(q.x, q.z) {
                    best = (r, (q.x, q.z));
                }
            });
            if best.0 + 0.35 < keep {
                self.router.aim(k, best.1 .0, best.1 .1);
            } else if keep == f32::MAX {
                self.router.fields[k].wanted = false;
                self.router.fields[k].ready = false;
            }
        }
    }

    /// Seconds a unit needs to the target of a field.
    pub fn unit_cost(&self, i: usize, k: usize) -> f32 {
        let a = &self.curr[i];
        let e = if self.slots[i].role == Role::Officer { self.units[i].edge } else { self.vehs[i].edge() };
        if e == NONE {
            return f32::MAX;
        }
        self.cost_from(k, e, self.along(e, a.x, a.z))
    }
    pub fn along(&self, e: u32, x: f32, z: f32) -> f32 {
        let d = self.nav.edges[e as usize];
        let n = self.nav.nodes[d.from as usize];
        let u = self.roads.dir[e as usize];
        ((x - n.x) * u.0 + (z - n.z) * u.1).clamp(0.0, d.len)
    }

    fn assign(&mut self) {
        let mut list = [(0usize, false); MAX_UNITS];
        let (mut road, mut foot) = (0, 0);
        for i in 0..self.slots.len() {
            let u = &self.units[i];
            if !u.on || u.duty != Duty::Active || self.slots[i].role == Role::Flyer || road + foot == MAX_UNITS {
                continue;
            }
            let on_foot = self.slots[i].role == Role::Officer;
            list[road + foot] = (i, on_foot);
            if on_foot { foot += 1 } else { road += 1 }
        }
        let list = &list[..road + foot];
        if self.pursuit.team != Team::Chase {
            // Everyone keeps the present task as long as the groups stay even: a new one often means turning round.
            let mut taken = [0usize; FIELDS];
            let most = |foot_unit: bool| if foot_unit { foot.div_ceil(2) } else { road.div_ceil(3) };
            let mut open = [false; MAX_UNITS];
            for (n, &(i, on_foot)) in list.iter().enumerate() {
                let k = self.units[i].field as usize;
                open[n] = crate::route::on_foot(k) != on_foot || taken[k] >= most(on_foot);
                if !open[n] {
                    taken[k] += 1;
                }
            }
            for (n, &(i, on_foot)) in list.iter().enumerate() {
                if open[n] {
                    let fields: &[usize] = if on_foot { &[WALK, WALK_CUT] } else { &[ROAD, CUT_A, CUT_B] };
                    let k = *fields.iter().min_by_key(|&&k| taken[k]).unwrap();
                    taken[k] += 1;
                    self.units[i].field = k as u8;
                }
            }
            return;
        }
        let mut before = [0u8; MAX_UNITS];
        for (n, &(i, on_foot)) in list.iter().enumerate() {
            before[n] = self.units[i].field;
            self.units[i].field = if on_foot { WALK } else { ROAD } as u8;
        }
        let b = self.pursuit.belief;
        let quota = |n: usize| if n < 2 { 0 } else { (n / 3).max(1) };
        for (k, n) in [(CUT_A, quota(road)), (CUT_B, if road < 3 { 0 } else { quota(road) }), (WALK_CUT, quota(foot))] {
            if !self.router.fields[k].ready {
                continue;
            }
            for _ in 0..n {
                let mut best = (f32::MAX, usize::MAX);
                for (n, &(i, on_foot)) in list.iter().enumerate() {
                    let direct = self.units[i].field as usize == ROAD || self.units[i].field as usize == WALK;
                    // Whoever is close behind the player stays there.
                    let close = if on_foot { 12.0 } else { 26.0 };
                    if on_foot != crate::route::on_foot(k) || !direct || dist2(self.curr[i].x, self.curr[i].z, b[0], b[2]) < close * close {
                        continue;
                    }
                    // Whoever has the job keeps it, unless someone else is much quicker.
                    let c = self.unit_cost(i, k) - if self.slots[i].arch == SHUTTLE { 20.0 } else { 0.0 } - if before[n] as usize == k { 3.0 } else { 0.0 };
                    if c < best.0 {
                        best = (c, i);
                    }
                }
                if best.1 != usize::MAX {
                    self.units[best.1].field = k as u8;
                }
            }
        }
    }

    // Capture -------------------------------------------------------------------

    fn try_catch(&mut self) {
        let p = self.player;
        let (dx, dz) = forward(p.yaw);
        let hull = Body { x: p.x, y: p.y, z: p.z, dx, dz, hl: p.hl, hw: p.hw, ..Default::default() };
        let mut by = NO_SLOT;
        if !p.seated || p.speed < 1.5 {
            for i in 0..self.slots.len() {
                let u = &self.units[i];
                let grabs = u.on && u.duty == Duty::Active && (self.slots[i].role == Role::Officer || (self.slots[i].arch == KICKBOARD && u.crew > 0)) && self.curr[i].flags & flag::DOWNED == 0;
                let a = &self.curr[i];
                if !grabs || (a.y - p.y).abs() > 1.6 || dist2(a.x, a.z, p.x, p.z) > 36.0 {
                    continue;
                }
                let half = if self.slots[i].role == Role::Officer { 0.25 } else { 0.35 };
                if hull.away(a.x, a.z).2 - half <= CATCH_REACH && !self.nav.wall_hit(a.x, a.z, p.x, p.z, a.y) {
                    by = i as u32;
                    break;
                }
            }
        }
        let c = &mut self.pursuit.capture;
        // Holding on to someone who sprints past takes longer.
        *c = if by != NO_SLOT { *c + DT * lerp(1.0, 0.35, ((p.speed - 2.0) / 4.0).clamp(0.0, 1.0)) } else { (*c - DT).max(0.0) };
        if *c >= CATCH_TIME && by != NO_SLOT {
            self.pursuit.caught += 1;
            let id = self.curr[by as usize].id;
            self.emit(event::CAUGHT, id, p.id, p.x, p.y, p.z, self.pursuit.level as f32);
            self.stand_down();
        }
    }

    pub fn pursuit_digest(&self, add: &mut impl FnMut(u32)) {
        let p = &self.pursuit;
        for v in [p.belief[0], p.belief[2], p.vel.0, p.since, p.clock, p.capture, p.spawn_in, p.waited] {
            add(v.to_bits());
        }
        add(p.level as u32 | (p.team as u32) << 8 | (p.engaged as u32) << 16);
        add(p.rng.state as u32);
        for u in &self.units {
            if u.on {
                add(u.field as u32 | (u.duty as u32) << 8 | (u.sees as u32) << 16 | (u.crew_out as u32) << 24);
                for v in [u.seen_for, u.timer, u.stuck, u.want.0, u.want.1, u.slow] {
                    add(v.to_bits());
                }
            }
        }
    }
}

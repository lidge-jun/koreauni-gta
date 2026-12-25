//! Vehicles: route, speed, lane position and what to do when the way is blocked.
use crate::abi::{behaviour as bh, event, flag};
use crate::archetype;
use crate::grid::*;
use crate::junction::Light;
use crate::math::*;
use crate::nav::{edge_flag as ef, NONE};
use crate::path::*;
use crate::roads::{CORNER_ANGLE, PLAIN_WINDOW};
use crate::world::*;

const ROUTE: usize = 20;
const GATES: usize = 8;
const STOPS: usize = 24;
const BENDS: usize = 16;
const LOOK: f32 = 70.0;
/// Comfortable values of a civilian driver, m/s2.
const ACCEL: f32 = 1.9;
const BRAKE: f32 = 2.5;
const HARD_BRAKE: f32 = 8.5;
const SIDE_G: f32 = 3.2;
const SAMPLES: usize = 13;
/// Metres sideways per metre forward when steering around something.
pub const SWERVE_SLOPE: f32 = 0.5;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Mode {
    #[default]
    Drive,
    /// Backing along the path, rear axle first.
    Reverse,
    /// Turning round in several moves.
    Turn,
    Parked,
    /// A pursuer that steers freely, away from the lanes.
    Hunt,
}
/// A junction ahead. Distances are positions of the front axle's path for the front bumper.
#[derive(Clone, Copy, Debug, Default)]
pub struct Gate {
    pub cluster: u32,
    pub s_in: f32,
    pub s_out: f32,
    pub signal: u32,
    pub bits: u32,
    pub edge: u32,
    pub lane: u8,
    pub granted: bool,
}
#[derive(Clone, Copy, Debug, Default)]
pub struct Stop {
    pub s: f32,
    pub walk: u32,
}
#[derive(Clone, Copy, Debug, Default)]
pub struct Bend {
    pub s: f32,
    pub v: f32,
}
/// The nearest body on the planned line.
#[derive(Clone, Copy, Debug)]
pub struct Lead {
    pub gap: f32,
    pub v: f32,
    pub body: Body,
    /// Position of the body along the path and its side offset from it.
    pub s: f32,
    pub lat: f32,
    pub half: f32,
    pub half_lat: f32,
}
impl Default for Lead {
    fn default() -> Self {
        Lead { gap: f32::MAX, v: 0.0, body: Body { slot: NO_SLOT, ..Default::default() }, s: 0.0, lat: 0.0, half: 0.0, half_lat: 0.0 }
    }
}
#[derive(Clone, Debug, Default)]
pub struct Veh {
    pub path: Path,
    /// Position of the leading axle on the path.
    pub s: f32,
    pub ax: Axles,
    pub base: f32,
    /// From axle to bumper.
    pub over: f32,
    pub class: u8,
    pub route: [u32; ROUTE],
    pub lane_in: [u8; ROUTE],
    pub lane_out: [u8; ROUTE],
    pub route_len: u8,
    /// route[built] is the last edge whose start is on the path.
    pub built: u8,
    pub gates: [Gate; GATES],
    pub gate_count: u8,
    pub stops: [Stop; STOPS],
    pub stop_count: u8,
    pub bends: [Bend; BENDS],
    pub bend_count: u8,
    pub v: f32,
    pub acc: f32,
    pub off: f32,
    pub off_to: f32,
    pub off_until: f32,
    pub lead: Lead,
    /// Sideways distance of a lane change in progress, 0 when keeping the lane.
    pub merging: f32,
    /// Keeping the old lane by a side offset until the new one is free.
    pub holding: bool,
    pub merge_stop: bool,
    pub mode: Mode,
    pub abandoned: bool,
    pub factor: f32,
    // Junction request of this tick
    pub asks: bool,
    pub gate_span: u8,
    pub gate_wait: f32,
    /// gate_wait at the last change of plan.
    pub rethink: f32,
    pub priority: f32,
    /// Seconds spent in front of a junction although it was granted.
    pub unused: f32,
    /// Standing because of a red light, directly or in the queue behind it.
    pub red: bool,
    pub forced: bool,
    pub forced_for: f32,
    /// From the start of the smoothed line to where the vehicle really stands. Fades while it drives.
    pub slip: (f32, f32),

    /// Seconds a pursuer has been held up by people on foot, and seconds left of rolling past them.
    pub behind: f32,
    pub creep: f32,

    pub waits_for: u32,
    // Patience
    pub patience: f32,
    pub blocked: f32,
    pub cross_wait: f32,
    pub honk_in: f32,
    pub startled: f32,
    // Reverse and turn
    pub avoid: u32,
    pub turn_edge: u32,
    pub turn_yaw: f32,
    pub gear: f32,
    pub moves: u8,
    pub pause: f32,
    pub tries: u8,
    /// Seconds left of keeping to the right for a beacon.
    pub give_way: f32,
}

impl Veh {
    pub fn digest(&self, add: &mut impl FnMut(u32)) {
        for v in [self.s, self.v, self.acc, self.off, self.off_to, self.gate_wait, self.blocked, self.patience, self.honk_in, self.ax.fx, self.ax.rx, self.lead.gap, self.path.end()] {
            add(v.to_bits());
        }
        add(self.mode as u32 | (self.gate_count as u32) << 8 | (self.route_len as u32) << 16);
        for &e in &self.route[..self.route_len as usize] {
            add(e);
        }
    }
    pub fn bumper(&self) -> f32 {
        self.s + self.over
    }
    fn shift(&mut self, d: f32) {
        if d == 0.0 {
            return;
        }
        self.s -= d;
        if self.off_until < f32::MAX {
            self.off_until -= d;
        }
        self.lead.s -= d;
        for g in &mut self.gates[..self.gate_count as usize] {
            g.s_in -= d;
            g.s_out -= d;
        }
        for q in &mut self.stops[..self.stop_count as usize] {
            q.s -= d;
        }
        for q in &mut self.bends[..self.bend_count as usize] {
            q.s -= d;
        }
    }
    pub fn clear_plan(&mut self) {
        self.path.clear();
        (self.gate_count, self.stop_count, self.bend_count) = (0, 0, 0);
        (self.route_len, self.built) = (0, 0);
        self.asks = false;
        self.lead = Lead::default();
    }
    pub fn edge(&self) -> u32 {
        if self.path.is_empty() { NONE } else { self.path.edge_at(self.s) }
    }
}
fn pop<T: Copy>(a: &mut [T], n: &mut u8) {
    a.copy_within(1..*n as usize, 0);
    *n -= 1;
}

/// Intelligent driver model.
pub fn follow(v: f32, v0: f32, gap: f32, lead_v: f32, accel: f32, brake: f32, time: f32) -> f32 {
    let r = v / v0.max(0.1);
    let free = accel * (1.0 - r * r * r * r).max(-2.5);
    if gap == f32::MAX {
        return free;
    }
    let want = 1.8 + (v * time + v * (v - lead_v) / (2.0 * (accel * brake).sqrt())).max(0.0);
    let q = want / gap.max(0.1);
    free.min(accel) - accel * q * q
}

impl World {
    // Creation and routes -----------------------------------------------------

    pub fn create_vehicle(&mut self, arch: u32, e: u32, at: f32) -> Option<usize> {
        let i = self.take_slot(Role::Vehicle, arch)?;
        self.setup_vehicle(i, arch);
        let lane = self.rng_traffic.below(self.roads.lanes[e as usize] as u32) as u8;
        let d = self.nav.edges[e as usize];
        let a = self.nav.nodes[d.from as usize];
        let (dx, dz) = self.roads.dir[e as usize];
        let o = self.roads.lane_offset(&self.nav, e, lane);
        let at = at.min(d.len - 0.2).max(0.2);
        let p = |s: f32| (a.x + dx * s - dz * o, a.z + dz * s + dx * o);
        let base = self.vehs[i].base;
        let (rx, rz) = p(at - base * 0.5);
        let (fx, fz) = p(at + base * 0.5);
        self.vehs[i].ax = Axles { fx, fz, rx, rz };
        self.begin_route(i, e, lane, Some((rx, rz)), (at + base * 0.5).min(d.len - 0.1));
        let v = &mut self.vehs[i];
        v.v = d.limit * v.factor * 0.6;
        self.curr[i].speed = self.vehs[i].v;
        self.pose_vehicle(i, true);
        self.announce(i);
        Some(i)
    }
    pub fn setup_vehicle(&mut self, i: usize, arch: u32) {
        let t = archetype::get(arch);
        let (a, b) = (self.slots[i].trait_a, self.slots[i].trait_b);
        let v = &mut self.vehs[i];
        *v = Veh { waits_for: NONE, avoid: NONE, turn_edge: NONE, ..Default::default() };
        v.base = wheelbase(t.length);
        v.over = (t.length - v.base) * 0.5;
        v.class = archetype::road_class(arch) as u8;
        v.factor = lerp(0.85, 1.12, a);
        v.honk_in = 1.0 + 3.0 * b;
    }

    /// Starts a plan on edge e. The leading axle already stands at v.ax; from is a point behind it, along is the position
    /// on the edge from which the lane line is followed.
    pub fn begin_route(&mut self, i: usize, e: u32, lane: u8, from: Option<(f32, f32)>, along: f32) {
        let d = self.nav.edges[e as usize];
        let a = self.nav.nodes[d.from as usize];
        let (dx, dz) = self.roads.dir[e as usize];
        let o = self.roads.lane_offset(&self.nav, e, lane);
        let v = &mut self.vehs[i];
        v.clear_plan();
        let w = PLAIN_WINDOW[v.class as usize];
        if let Some((x, z)) = from {
            v.path.push(x, z, w, e);
        }
        let (fx, fz) = (v.ax.fx, v.ax.fz);
        v.path.push(fx, fz, w, e);
        v.s = v.path.end();
        let (x, z) = (a.x + dx * along - dz * o, a.z + dz * along + dx * o);
        if (x - fx) * dx + (z - fz) * dz > 0.5 {
            v.path.push(x, z, w, e);
        }
        v.route[0] = e;
        (v.lane_in[0], v.lane_out[0]) = (lane, lane);
        v.route_len = 1;
        (v.off, v.off_to, v.off_until, v.holding) = (0.0, 0.0, 0.0, false);
        v.mode = Mode::Drive;
        (v.blocked, v.patience, v.forced) = (0.0, 0.0, false);
        self.extend(i);
        // Smoothing cuts the corner at the first point. Without this the vehicle would jump onto the line.
        let v = &mut self.vehs[i];
        let (x, z) = v.path.eval(v.s);
        v.slip = (fx - x, fz - z);

    }

    pub fn count_traffic(&mut self) {
        self.edge_load.fill(0);
        for i in 0..self.slots.len() {
            if self.slots[i].role != Role::Vehicle || self.slots[i].physics {
                continue;
            }
            let e = self.vehs[i].edge();
            if e != NONE {

                let c = &mut self.edge_load[e as usize];
                *c = c.saturating_add(1);
            }
        }
    }

    /// Is this edge closed, or does it lead without a choice into one that is?
    fn closed_ahead(&self, e: u32) -> bool {
        let mut e = e;
        for _ in 0..24 {
            if self.edge_block[e as usize] > self.tick {
                return true;
            }
            match self.roads.turns_of(e) {
                [t] => e = t.next,
                _ => return false,
            }
        }
        false
    }
    fn choose_next(&mut self, e: u32, class: usize, avoid: u32) -> u32 {
        let pick = self.rng_traffic.unit();
        let blocked = |f: u32| f == avoid || self.closed_ahead(f);
        let weight = |t: &crate::roads::Turn| {
            if t.mask & (1 << class) == 0 || !self.roads.open[class][t.next as usize] {
                return 0.0;
            }
            let d = self.nav.edges[t.next as usize];
            let w = if t.angle.abs() < CORNER_ANGLE { 2.6 } else { 1.0 } * (0.4 + d.limit * 0.08);
            let w = w / (1.0 + self.edge_load[t.next as usize] as f32 * 0.8);
            if blocked(t.next) { w * 0.002 } else { w }
        };
        let turns = self.roads.turns_of(e);
        let total: f32 = turns.iter().map(weight).sum();
        if total <= 0.0 && self.roads.exit[class][e as usize] {
            return NONE;
        }
        if total <= 0.0 {

            // Off the open network, for example after a release: take any turn that fits at all.
            return turns.iter().find(|t| t.mask & (1 << class) != 0).map_or(NONE, |t| t.next);
        }
        let mut r = pick * total;
        for t in turns {
            let w = weight(t);
            if w > 0.0 && r < w {
                return t.next;
            }
            r -= w;
        }
        turns.iter().rev().find(|t| weight(t) > 0.0).map_or(NONE, |t| t.next)
    }

    /// Adds edges and path points until the plan reaches LOOK metres ahead.
    pub fn extend(&mut self, i: usize) {
        let class = self.vehs[i].class as usize;
        loop {
            let v = &self.vehs[i];
            if v.path.end() - v.s > LOOK || v.path.free() < 4 || v.gate_count as usize == GATES || v.stop_count as usize > STOPS - 4 || v.bend_count as usize == BENDS {
                return;
            }
            // Look a few edges further, so that lane changes for a turn start early.
            while (self.vehs[i].route_len as usize) < (self.vehs[i].built as usize + 6).min(ROUTE) {
                let v = &self.vehs[i];
                let last = v.route[v.route_len as usize - 1];
                let next = self.pick_edge(i, last, class);
                if next == NONE {
                    break;
                }
                let v = &mut self.vehs[i];
                v.route[v.route_len as usize] = next;
                v.route_len += 1;
            }
            let v = &self.vehs[i];
            let k = v.built as usize;
            if k + 1 >= v.route_len as usize {
                // The last edge of all: drive it to its end.
                let (e, lane) = (v.route[k], v.lane_in[k]);
                let d = self.nav.edges[e as usize];
                let n = self.nav.nodes[d.to as usize];
                let (o, (dx, dz)) = (self.roads.lane_offset(&self.nav, e, lane), self.roads.dir[e as usize]);
                let (x, z) = (n.x - dz * o, n.z + dx * o);
                let l = v.path.points()[v.path.len() - 1];
                if (x - l.x) * dx + (z - l.z) * dz > 0.5 {
                    self.vehs[i].path.push(x, z, PLAIN_WINDOW[class], e);
                }
                return;
            }
            let (e, f) = (v.route[k], v.route[k + 1]);
            // Lane at the end of e, decided by the next corner on the route.
            let mut lane = v.lane_in[k].min(self.roads.lanes[e as usize] - 1);
            let at_junction = self.roads.cluster[self.nav.edges[e as usize].to as usize] != NONE;
            for q in k..v.route_len as usize - 1 {
                // No lane change on the last stretch before a junction, except for the turn at that junction.
                if q > k && at_junction {
                    break;
                }
                let angle = self.roads.turn(v.route[q], v.route[q + 1]).map_or(0.0, |t| t.angle);
                if angle.abs() > CORNER_ANGLE {
                    lane = self.roads.corner_lanes(e, e, angle).0;
                    break;
                }
            }
            let t = self.roads.turn(e, f).copied();
            let (angle, w, swing) = t.map_or((0.0, PLAIN_WINDOW[class], 0.0), |t| (t.angle, t.w[class], t.swing[class]));
            let lane_f = if angle.abs() > CORNER_ANGLE { self.roads.corner_lanes(e, f, angle).1 } else { lane.min(self.roads.lanes[f as usize] - 1) };
            let mut j = [(0.0, 0.0); 2];
            let n = self.roads.join(&self.nav, e, lane, f, lane_f, swing, &mut j);
            let node = self.nav.nodes[self.nav.edges[e as usize].to as usize];
            let cluster = self.roads.cluster[self.nav.edges[e as usize].to as usize];
            let (back, clear, dir) = (self.roads.stop_back[e as usize], self.roads.clear[f as usize], self.roads.dir[e as usize]);
            let v = &mut self.vehs[i];
            v.lane_out[k] = lane;
            let mut l = v.path.points()[v.path.len() - 1];
            let main = n - 1;
            if (j[main].0 - l.x) * dir.0 + (j[main].1 - l.z) * dir.1 < 0.3 {
                // A slip road meets the lane before the node: join it there. Driving on to the node would mean turning back.
                let u = self.roads.dir[f as usize];
                let o = self.roads.lane_offset(&self.nav, f, lane_f);
                let q = (node.x - u.1 * o, node.z + u.0 * o);
                let v = &self.vehs[i];
                // Only a real slip road: the way round by the node is hardly longer, and nothing stands in between.
                let (hw, y) = (self.slots[i].hw + 0.3, node.y);
                let meet = v.path.crossing(v.s + 2.0, (q.0 - u.0 * 28.0, q.1 - u.1 * 28.0), (q.0 + u.0, q.1 + u.1)).filter(|&(s, x, z)| {
                    let straight = dist(x, z, q.0, q.1);
                    v.path.end() - s < straight * 1.3 + 4.0
                        && !self.nav.wall_hit(x, z, q.0, q.1, y)
                        && (0..=8).all(|k| {
                            let t = k as f32 / 8.0;
                            self.nav.wall_distance(lerp(x, q.0, t), lerp(z, q.1, t), y, hw + 0.1) >= hw
                        })
                });
                let v = &mut self.vehs[i];
                if let Some((s, x, z)) = meet {
                    v.path.cut(s);
                    while v.stop_count > 0 && v.stops[v.stop_count as usize - 1].s > s {
                        v.stop_count -= 1;
                    }
                    while v.bend_count > 0 && v.bends[v.bend_count as usize - 1].s > s {
                        v.bend_count -= 1;
                    }
                    j[main] = (x, z);
                } else {
                    let on = (self.nav.edges[f as usize].len * 0.6).min(8.0);
                    j[main] = (q.0 + u.0 * on, q.1 + u.1 * on);
                }
                l = v.path.points()[v.path.len() - 1];
            }
            let v = &mut self.vehs[i];
            let mut s_main = l.s;
            for (q, p) in j[..n].iter().enumerate() {
                // A plan that starts close to a corner must not double back to the start of the swing.
                if q < main && (p.0 - l.x) * dir.0 + (p.1 - l.z) * dir.1 < 0.5 {
                    continue;
                }
                v.path.push(p.0, p.1, w, if q <= main { e } else { f });
                if q == main {
                    s_main = v.path.end();
                }
            }
            v.route[k + 1] = f;
            v.lane_in[k + 1] = lane_f;
            v.built += 1;
            // Crossings on e
            let a = self.nav.nodes[self.nav.edges[e as usize].from as usize];
            for c in self.roads.crosses_of(e) {
                let (px, pz) = (a.x + dir.0 * c.s - l.x, a.z + dir.1 * c.s - l.z);
                let s = l.s + px * dir.0 + pz * dir.1;
                if s > l.s - 1.0 && (v.stop_count as usize) < STOPS {
                    v.stops[v.stop_count as usize] = Stop { s, walk: c.walk };
                    v.stop_count += 1;
                }
            }
            if angle.abs() > 0.12 {
                let (sn, cs) = sin_cos(angle.abs() * 0.5);
                let r = w * cs * cs / sn;
                v.bends[v.bend_count as usize] = Bend { s: s_main, v: (SIDE_G * r).sqrt().max(1.8) };
                v.bend_count += 1;
            }
            if cluster != NONE {
                // Lines are measured from the node. The corner of the path lies before or behind it, depending on the turn.
                let u = self.roads.dir[f as usize];
                let m = j[main];
                let s_node = s_main - ((m.0 - node.x) * dir.0 + (m.1 - node.z) * dir.1);
                let s_leave = s_main - ((m.0 - node.x) * u.0 + (m.1 - node.z) * u.1) + clear;
                let n = v.gate_count as usize;
                if n > 0 && v.gates[n - 1].cluster == cluster {
                    v.gates[n - 1].s_out = s_leave;
                } else {
                    let bits = self.nav.edges[e as usize].flags & (ef::PHASE_A | ef::PHASE_B);
                    v.gates[n] = Gate { cluster, s_in: s_node - back, s_out: s_leave.max(s_node), signal: node.signal, bits, edge: e, lane, granted: false };
                    v.gate_count += 1;
                }
            }
        }
    }
    /// Next edge for a vehicle. Pursuit units replace this with their own routing.
    fn pick_edge(&mut self, i: usize, last: u32, class: usize) -> u32 {
        if self.chasing(i) {
            let e = self.unit_next(i, last);
            if e != NONE {
                return e;
            }
        }
        if self.units[i].on {
            let e = self.way_home(i, last);
            if e != NONE {
                return e;
            }
        }
        let avoid = self.vehs[i].avoid;
        self.choose_next(last, class, avoid)
    }

    /// Drops what lies behind the vehicle.
    fn trim(&mut self, i: usize) {
        let hl = self.slots[i].hl;
        let v = &mut self.vehs[i];
        let tail = v.s - v.base - v.over;
        while v.gate_count > 0 && v.gates[0].s_out < tail {
            pop(&mut v.gates, &mut v.gate_count);
        }
        while v.stop_count > 0 && v.stops[0].s < tail {
            pop(&mut v.stops, &mut v.stop_count);
        }
        while v.bend_count > 0 && v.bends[0].s < v.s - 6.0 {
            pop(&mut v.bends, &mut v.bend_count);
        }
        let shift = v.path.trim(v.s - 12.0 - hl);
        v.shift(shift);
        if v.mode == Mode::Drive {
            let first = v.path.points()[1.min(v.path.len() - 1)].edge;
            while v.built > 0 && v.route[0] != first {
                v.lane_in.copy_within(1.., 0);
                v.lane_out.copy_within(1.., 0);
                pop(&mut v.route, &mut v.route_len);
                v.built -= 1;
            }
        }
    }

    // Perception ----------------------------------------------------------------

    /// Nearest body on the planned line when the vehicle keeps the given side offset, within reach metres of the bumper.
    pub fn scan(&self, i: usize, off: f32, reach: f32) -> Lead {
        let (v, me) = (&self.vehs[i], &self.slots[i]);
        let mut p = [(0.0f32, 0.0f32); SAMPLES];
        let s0 = v.s;
        let step = (reach + v.over) / (SAMPLES - 1) as f32;
        for (k, q) in p.iter_mut().enumerate() {
            let s = (s0 + step * k as f32).min(v.path.end());
            let (x, z) = v.path.eval(s);
            let (dx, dz) = v.path.dir(s);
            // A side offset needs some distance to build up.
            let o = approach(v.off, off, (s - s0) * SWERVE_SLOPE);
            *q = (x - dz * o, z + dx * o);
        }
        let mid = p[SAMPLES / 2];
        let r = reach * 0.5 + v.over + 7.0;
        let my_y = self.curr[i].y;
        let mut best = Lead::default();
        // In a narrow street people walk within arm's reach. The slower the car, the closer it may pass someone on foot: it creeps along.
        let alley = v.mode == Mode::Drive && {
            let e = self.nav.edges[v.edge() as usize];
            e.flags & ef::WALK != 0 || e.hw < 3.3
        };
        let beside = if alley { 0.12 + 0.33 * (v.v / 4.0).min(1.0) } else { 0.45 };
        self.grid.near(mid.0, mid.1, r, |_, b| {
            if b.slot == i as u32 || (b.y - my_y).abs() > 3.0 {
                return;
            }
            // Walkers and the player are judged where they will be when the vehicle arrives.
            let walker = matches!(b.kind, BodyKind::Ped | BodyKind::Player) && b.hl < 0.6;
            let still = b.vx * b.vx + b.vz * b.vz < 0.1;
            for look in 0..if walker && !still { 2 } else { 1 } {
                let (mut bx, mut bz) = (b.x, b.z);
                if look == 1 {
                    let t = (dist(b.x, b.z, p[0].0, p[0].1) / v.v.max(3.0)).min(1.6);
                    bx += b.vx * t;
                    bz += b.vz * t;
                }
                let moved = Body { x: bx, z: bz, ..*b };
                for k in 0..SAMPLES - 1 {
                    let (a, c) = (p[k], p[k + 1]);
                    let (dx, dz, l) = unit(c.0 - a.0, c.1 - a.1);
                    if l < 1e-3 {
                        continue;
                    }
                    // The strip that the vehicle covers between two samples, as a box.
                    let strip = Body { x: (a.0 + c.0) * 0.5, z: (a.1 + c.1) * 0.5, dx, dz, hl: l * 0.5, hw: me.hw + if walker { if v.creep > 0.0 && b.kind == BodyKind::Ped { (if v.behind > 4.0 { 0.05 } else { 0.35 } - me.hw).min(-0.1) } else if still { 0.12 } else { beside } } else if v.forced { 0.02 } else { 0.22 }, ..Default::default() };
                    if !strip.overlaps(&moved, 0.0) {
                        continue;
                    }
                    let along = (bx - a.0) * dx + (bz - a.1) * dz;
                    let lat = -(bx - a.0) * dz + (bz - a.1) * dx;
                    let (half, half_lat) = b.extent(dx, dz);
                    let s = s0 + step * k as f32 + along;
                    let gap = (s - half).max(s0 + step * k as f32) - v.s - v.over;
                    // Something beside or behind the leading axle is not ahead.
                    if s < v.s - 0.3 && gap <= -v.over + 0.01 {
                        continue;
                    }
                    if gap < best.gap {
                        let bv = if look == 1 { 0.0 } else { b.vx * dx + b.vz * dz };
                        best = Lead { gap, v: bv, body: *b, s, lat: lat + off, half, half_lat };
                    }
                    break;
                }
            }
        });
        if v.mode == Mode::Drive && v.v > 0.3 {
            self.merge_check(i, off, &mut best);
        }
        if best.gap > reach { Lead::default() } else { best }

    }

    /// Room to keep on top of the usual gap: enough to steer around an obstacle, and space for a vehicle that turns round.
    fn extra_gap(&self, lead: &Lead) -> f32 {
        if lead.gap == f32::MAX {
            return 0.0;
        }
        let b = &lead.body;
        if b.slot != NO_SLOT && b.kind == BodyKind::Vehicle && !self.slots[b.slot as usize].physics {
            return match self.vehs[b.slot as usize].mode {
                Mode::Turn | Mode::Reverse => 5.0,
                Mode::Parked | Mode::Hunt => 1.7,
                Mode::Drive => 0.0,
            };
        }
        if b.kind == BodyKind::Ped || b.vx * b.vx + b.vz * b.vz > 0.5 { 0.0 } else { 1.7 }
    }

    /// When the lane line moves sideways, a vehicle alongside in the target lane goes first.
    fn merge_check(&self, i: usize, off: f32, best: &mut Lead) {
        let (v, me, a) = (&self.vehs[i], &self.slots[i], &self.curr[i]);
        let (dx, dz) = self.roads.dir[v.edge() as usize];
        let shift = self.lane_shift(i, off);
        if shift == 0.0 {
            return;
        }
        self.grid.near(a.x, a.z, me.hl + 9.0, |_, b| {
            if b.slot == i as u32 || b.hl < 0.6 || b.dx * dx + b.dz * dz < 0.8 {
                return;
            }
            let along = (b.x - a.x) * dx + (b.z - a.z) * dz;
            let lat = -(b.x - a.x) * dz + (b.z - a.z) * dx;
            let speed = b.vx * dx + b.vz * dz;
            let beside = along.abs() < me.hl + b.hl + 1.0;
            // A standing vehicle takes nobody's place. If it is really in the way, the scan ahead finds it.
            if speed < 0.5 {
                return;
            }
            // Someone closing in from behind also has the right of way.
            let closing = along < 0.0 && speed > v.v + 0.5 && -along < me.hl + b.hl + 1.0 + (speed - v.v) * 2.0;
            if !(beside || closing) || lat * shift < 0.0 || lat.abs() < 0.8 || (lat - shift).abs() > me.hw + b.hw + 0.3 {
                return;
            }
            // If both want each other's lane, the one in front goes first.
            let other = if b.slot == NO_SLOT { 0.0 } else { self.vehs[b.slot as usize].merging };
            if other * shift < 0.0 && (along < -0.05 || (along < 0.05 && (i as u32) < b.slot)) {
                return;
            }
            let gap = (along + me.hl).clamp(1.0, 4.0);
            if gap < best.gap {
                *best = Lead { gap, v: (speed - 1.5).max(0.0), body: *b, s: v.s + along, lat, half: b.hl, half_lat: b.hw };
            }
        });
    }
    /// Stays in the old lane while a slow or standing vehicle occupies the new one.
    fn hold_lane(&mut self, i: usize) {
        let (v, a) = (&self.vehs[i], self.curr[i]);
        let shift = v.merging;
        if v.holding && shift == 0.0 && v.off.abs() < 0.05 {
            self.vehs[i].holding = false;
            return;
        }
        if (shift == 0.0 && !v.holding) || (v.off_to != 0.0 && !v.holding) {
            return;
        }
        let (hl, hw) = (self.slots[i].hl, self.slots[i].hw);
        let (dx, dz) = self.roads.dir[v.edge() as usize];
        // Where the plan wants to be next to the present position.
        let s = (v.s + (v.v * 1.2).clamp(3.0, 12.0)).min(v.path.end());
        let (x, z) = v.path.eval(s);
        let goal = -(x - a.x) * dz + (z - a.z) * dx;
        let gate = v.gates[..v.gate_count as usize].iter().find(|g| !g.granted).map_or(f32::MAX, |g| g.s_in - v.bumper());
        let mut taken = false;
        self.grid.near(a.x, a.z, hl + 12.0, |_, b| {
            if taken || b.slot == i as u32 || b.hl < 0.6 || (b.dx * dx + b.dz * dz).abs() < 0.7 || (b.y - a.y).abs() > 3.0 {
                return;
            }
            let along = (b.x - a.x) * dx + (b.z - a.z) * dz;
            let lat = -(b.x - a.x) * dz + (b.z - a.z) * dx;
            let slow = b.vx * dx + b.vz * dz < v.v + 0.5;
            taken = (slow || v.holding) && along > -(hl + b.hl + 0.6) && along < hl + b.hl + 3.0 && lat * goal > 0.0 && lat.abs() > hw + b.hw - 0.1 && (lat - goal).abs() < hw + b.hw + 0.35;
        });
        // Only where there is an old lane to stay in, and never into a bend or a junction.
        let two_lanes = [v.s, s].iter().all(|&q| self.roads.lanes[v.path.edge_at(q) as usize] > 1);
        let d = v.path.dir((v.s + 16.0).min(v.path.end()));
        let straight = d.0 * dx + d.1 * dz > 0.94;
        let v = &mut self.vehs[i];
        v.merge_stop = false;
        if taken && v.holding && (gate <= 14.0 || !two_lanes || !straight) {
            // No room yet and the lane ends soon: keep to the old line and wait for a gap.
            v.merge_stop = !straight || gate < 5.0;
        } else if taken && gate > 14.0 && two_lanes && straight {
            v.holding = true;
            v.off_to = (v.off - goal).clamp(-3.6, 3.6);
            v.off_until = f32::MAX;
        } else if v.holding {
            v.off_to = 0.0;
            v.off_until = 0.0;
        }
    }
    /// Sideways movement of the planned line over the next second or two, when it stays on the same road.
    fn lane_shift(&self, i: usize, off: f32) -> f32 {
        let (v, a) = (&self.vehs[i], &self.curr[i]);
        // Measured against the road, because the vehicle itself already points along the slanted line.
        let (dx, dz) = self.roads.dir[v.edge() as usize];
        let s = (v.s + (v.v * 1.6).clamp(7.0, 16.0)).min(v.path.end());
        let ((x, z), d) = (v.path.eval(s), v.path.dir(s));
        // Corners are handled by junction grants. This is for lane changes on the same road.
        if d.0 * dx + d.1 * dz < 0.94 {
            return 0.0;
        }
        let shift = -(x - d.1 * off - a.x) * dz + (z + d.0 * off - a.z) * dx;
        if shift.abs() < 0.7 { 0.0 } else { shift }
    }


    /// Does the queue ahead start with something that will not move by itself?
    fn dead_queue(&self, i: usize) -> bool {
        let mut at = i;
        for _ in 0..12 {
            let v = &self.vehs[at];
            if at != i && (matches!(v.mode, Mode::Parked | Mode::Reverse) || self.slots[at].physics) {
                return true;
            }
            if v.mode == Mode::Turn {
                return false;
            }
            // Waiting at a light, a junction or a crossing ends by itself.
            if v.lead.gap > 6.0 || (at != i && matches!(self.curr[at].state & 0xff, bh::SIGNAL | bh::YIELD)) {
                return false;
            }
            let b = &v.lead.body;
            if b.kind == BodyKind::Ped {
                return b.slot != NO_SLOT && self.curr[b.slot as usize].flags & flag::DOWNED != 0;
            }
            if b.slot == NO_SLOT || b.kind != BodyKind::Vehicle {
                return len(b.vx, b.vz) < 0.5;
            }
            at = b.slot as usize;
            if at == i {
                return false;
            }
        }
        false
    }

    /// Is this vehicle, or the head of its queue, waiting for a red or amber light?
    fn waits_for_light(&self, i: usize) -> bool {
        let mut at = i;
        for _ in 0..24 {
            let v = &self.vehs[at];
            let g = &v.gates[0];
            if v.gate_count > 0 && !g.granted && g.s_in - v.bumper() < 4.0 && !matches!(self.light(g.signal, g.bits).0, Light::Green | Light::None) {
                return true;
            }
            let b = &v.lead.body;
            if v.lead.gap > 6.0 || b.slot == NO_SLOT || b.kind != BodyKind::Vehicle || b.slot as usize == i {
                return false;
            }
            at = b.slot as usize;
        }
        false
    }

    // Decisions -----------------------------------------------------------------

    pub fn think_vehicle(&mut self, i: usize, mine: bool) {
        if self.units[i].on && self.think_unit(i, mine) {
            return;
        }
        match self.vehs[i].mode {
            Mode::Parked => {
                self.behaviour(i, bh::PARKED, NONE);
                return;
            }
            Mode::Turn => {
                self.turn_round(i);
                self.behaviour(i, bh::MANOEUVRE, self.vehs[i].turn_edge);
                return;
            }
            _ => {}
        }
        if self.vehs[i].mode == Mode::Hunt {
            return;
        }
        if mine {
            self.trim(i);
            if self.vehs[i].mode == Mode::Drive {
                self.extend(i);
            }
        }
        if mine && self.vehs[i].mode == Mode::Drive {
            self.vehs[i].merging = self.lane_shift(i, 0.0);
            self.hold_lane(i);
        }
        let p = &self.player;
        let a = &self.curr[i];
        let near = p.known && dist2(a.x, a.z, p.x, p.z) < 900.0;
        let v = &self.vehs[i];
        if mine || near || v.lead.gap < 5.0 {
            let reach = (v.v * 3.4 + 12.0).clamp(14.0, 60.0);
            let mut lead = self.scan(i, v.off_to, reach);
            lead.gap -= self.extra_gap(&lead);
            self.vehs[i].lead = lead;
        }
        if mine {
            self.decide_vehicle(i);
        }
        self.control(i);
    }

    fn decide_vehicle(&mut self, i: usize) {

        let v = &self.vehs[i];
        let lead = v.lead;
        let moving = v.v > 0.4;
        let red = !moving && self.waits_for_light(i);
        self.vehs[i].red = red;
        let v = &self.vehs[i];

        let body_still = len(lead.body.vx, lead.body.vz) < 0.5;
        // Wait while the light or a junction holds us: that is not a blockage.
        // After a long wait with a free light, whoever stands in the junction is the obstacle.
        let held = (red || v.patience < 10.0) && v.gates[..v.gate_count as usize].iter().any(|g| !g.granted && g.s_in - v.bumper() < lead.gap.min(3.0));
        let dead = lead.gap < 9.0 && body_still && self.dead_queue(i);
        let v = &mut self.vehs[i];
        if dead && !held {
            if !moving {
                v.blocked += DECIDE_DT;
            }
        } else if moving {
            v.blocked = (v.blocked - DECIDE_DT * 2.0).max(0.0);
        }
        if moving {
            v.patience = 0.0;

        } else {
            v.patience += DECIDE_DT;
        }
        if lead.gap < 4.0 && !moving {
            v.waits_for = lead.body.slot;
        } else if !v.asks {
            v.waits_for = NONE;
        }
        let past = v.off_to != 0.0 && v.s - v.base - v.over > v.off_until;
        let unit = self.chasing(i);
        if past && (!unit || self.lane_free(i)) {
            self.vehs[i].off_to = 0.0;
        }
        if unit {
            self.pass_slow(i);
        } else {
            self.make_way(i);
        }

        let v = &mut self.vehs[i];
        v.forced_for = (v.forced_for - DECIDE_DT).max(0.0);
        v.forced = v.forced_for > 0.0;
        // Beacon on, walking pace: the crowd parts. The player is no crowd.
        let crowd = unit && lead.body.kind == BodyKind::Ped && lead.gap < 3.0;
        v.behind = if crowd && v.v < 1.7 { v.behind + DECIDE_DT } else { (v.behind - DECIDE_DT).max(0.0) };
        v.creep = if v.behind > 0.8 { 1.5 } else { (v.creep - DECIDE_DT).max(0.0) };


        if self.vehs[i].patience > 5.0 && i as u32 % 5 == self.tick / GROUPS % 5 {
            self.break_ring(i);
            if self.vehs[i].mode != Mode::Drive {
                return;
            }
        }
        // A granted junction that is not entered goes back into the pool.
        let v = &mut self.vehs[i];
        let unused = v.gate_count > 0 && v.gates[0].granted && !moving && v.bumper() < v.gates[0].s_in + 0.3;
        v.unused = if unused { v.unused + DECIDE_DT } else { 0.0 };
        if v.unused > 1.5 {
            v.unused = 0.0;
            for g in &mut v.gates[..v.gate_count as usize] {
                g.granted = false;
            }
        }
        if self.vehs[i].mode == Mode::Reverse {
            return;
        }
        // Someone on foot stands right in front of the bumper: a short horn, and they step aside.
        let shared = lead.body.kind == BodyKind::Ped && lead.body.slot != NO_SLOT && {
            // In an alley without pavement people and cars share the lane.
            let e = self.peds[lead.body.slot as usize].edge;
            e != NONE && self.nav.edges[e as usize].flags & ef::DRIVE != 0
        };
        if !moving && lead.gap < if shared { 3.5 } else { 1.2 } && lead.body.kind == BodyKind::Ped && lead.body.slot != NO_SLOT && (shared || self.slots[lead.body.slot as usize].still > 2.0) && self.vehs[i].patience > 2.0 {
            if self.vehs[i].honk_in <= 0.0 {
                self.honk(i, 0.4);
            }
            self.step_aside(lead.body.slot as usize, i);
        }
        // Signals of trouble: horn, then around, then another way.
        let blocker_is_queue = lead.body.kind == BodyKind::Vehicle && lead.body.slot != NO_SLOT && !self.slots[lead.body.slot as usize].physics && self.vehs[lead.body.slot as usize].mode != Mode::Parked;
        let v = &self.vehs[i];
        if dead && !held && !blocker_is_queue && lead.gap < 9.0 {
            let person = matches!(lead.body.kind, BodyKind::Player | BodyKind::Ped);
            if v.blocked > 1.3 && v.honk_in <= 0.0 {
                self.honk(i, 1.0);
            }
            if self.vehs[i].off_to == 0.0 && (self.vehs[i].blocked > if person { 2.2 } else { 0.3 }) {
                self.try_swerve(i, &lead);
            }
        }
        // Nobody lets us in: take another turn, as drivers do. The place in the queue is kept.
        let v = &self.vehs[i];
        if v.gate_wait > 11.0 && v.gate_wait - v.rethink > 8.0 && !v.gates[0].granted && v.gate_count > 0 {
            if let Some(k) = v.route[..v.built as usize].iter().position(|&e| e == v.gates[0].edge) {
                let v = &mut self.vehs[i];
                v.rethink = v.gate_wait;
                v.avoid = v.route[k + 1];
                self.rebuild_after(i, k);
                self.vehs[i].avoid = NONE;
            }
        }
        let v = &self.vehs[i];
        if v.blocked > 3.0 && v.off_to == 0.0 && dead {
            self.mark_blocked(&lead.body);
            self.try_detour(i);
        } else if i as u32 % 3 == self.tick / GROUPS % 3 {
            self.avoid_blocked(i);
        }
        let v = &self.vehs[i];
        let limit = if self.roads.oneway(v.edge()) { 14.0 } else { 8.0 };
        if v.blocked > limit && dead && v.v < 0.1 {
            self.turn_back(i);
        }
    }

    /// Pulls to the right and slows down for a beacon coming from behind.
    fn make_way(&mut self, i: usize) {
        let v = &self.vehs[i];
        if v.mode != Mode::Drive || v.holding || (v.off_to != 0.0 && v.give_way <= 0.0) || !self.beacon_behind(i) {
            return;
        }
        let e = v.edge();
        let lane = v.lane_in[0].min(self.roads.lanes[e as usize] - 1);
        let right = self.roads.lane_room(&self.nav, e, lane, self.slots[i].hw).1;
        let v = &mut self.vehs[i];
        v.give_way = 1.2;
        let straight = v.bends[..v.bend_count as usize].iter().all(|b| b.s < v.s || b.s > v.s + 14.0);
        if v.off_to == 0.0 && right > 0.25 && straight {
            v.off_to = right.min(1.6);
            v.off_until = v.s + 6.0;
        }
    }

    pub fn honk(&mut self, i: usize, strength: f32) {
        let a = self.curr[i];
        let wait = self.rng_traffic.range(3.0, 6.0);
        self.vehs[i].honk_in = wait;
        self.emit(event::HONK, a.id, 0, a.x, a.y, a.z, strength);
    }

    /// Looks for a side offset that passes the body ahead without leaving the road or meeting oncoming traffic.
    pub fn try_swerve(&mut self, i: usize, lead: &Lead) {
        let (v, hw) = (&self.vehs[i], self.slots[i].hw);
        let k = v.route[..v.route_len as usize].iter().position(|&e| e == v.path.edge_at(lead.s)).unwrap_or(0);
        let e = v.route[k];
        let (l, r) = self.roads.lane_room(&self.nav, e, v.lane_in[k], hw);
        let need = hw + lead.half_lat + 0.55;
        let (left, right) = (lead.lat - need, lead.lat + need);
        let long = 2.0 * lead.half + 2.0 * self.slots[i].hl;
        let order = if left.abs() <= right.abs() { [left, right] } else { [right, left] };
        for off in order {
            if off < -l - 0.05 || off > r + 0.05 {
                continue;
            }
            let reach = lead.gap.max(0.0) + long + 26.0;
            let q = self.scan(i, off, reach.min(60.0));
            let oncoming = q.v < -0.5;
            if q.gap < lead.gap + long + if oncoming { 24.0 } else { 3.0 } {
                continue;
            }
            // The body must also have room between it and the walls.
            let v = &self.vehs[i];
            let (x, z) = v.path.eval(lead.s.min(v.path.end()));
            let (dx, dz) = v.path.dir(lead.s);
            if self.nav.wall_distance(x - dz * off, z + dx * off, self.curr[i].y, hw + 0.4) < hw + 0.1 {
                continue;
            }
            let v = &mut self.vehs[i];
            v.off_to = off;
            v.off_until = lead.s + lead.half + 1.0;
            v.lead = q;
            v.blocked = 0.0;
            if self.units[i].on && self.offset_blocked(i) {
                let v = &mut self.vehs[i];
                (v.off_to, v.lead) = (0.0, *lead);
                continue;
            }
            return;
        }
    }

    /// Tells other drivers that the edge under a dead obstacle is closed for a while.
    fn mark_blocked(&mut self, b: &Body) {
        let near = self.roads.nearest(&self.nav, b.x, b.z, 8.0, |e| self.nav.edges[e as usize].flags & ef::DRIVE != 0 && {
            let d = self.roads.dir[e as usize];
            // On two-way roads the side of the road tells which direction is closed.
            let a = self.nav.nodes[self.nav.edges[e as usize].from as usize];
            self.roads.oneway(e) || -(b.x - a.x) * d.1 + (b.z - a.z) * d.0 >= -0.2
        });
        if let Some((e, _, _)) = near {
            self.edge_block[e as usize] = self.tick + 20 * 60;
        }
    }
    /// Changes the route when a closed edge lies beyond the next junction.
    fn avoid_blocked(&mut self, i: usize) {
        let v = &self.vehs[i];
        for k in 1..v.route_len as usize {
            if self.edge_block[v.route[k] as usize] > self.tick {
                self.try_detour(i);
                return;
            }
        }
    }
    fn try_detour(&mut self, i: usize) -> bool {
        let v = &self.vehs[i];
        let Some(g) = v.gates[..v.gate_count as usize].iter().find(|g| !g.granted && g.s_in > v.bumper() - 0.5).copied() else { return false };
        let Some(k) = v.route[..v.built as usize].iter().position(|&e| e == g.edge) else { return false };
        // Only useful when something beyond the junction is closed and another way exists.
        if !(k + 1..v.route_len as usize).any(|q| self.edge_block[v.route[q] as usize] > self.tick) {
            return false;
        }
        let class = v.class as usize;
        let e = g.edge;
        if !self.roads.turns_of(e).iter().any(|t| t.mask & (1 << class) != 0 && self.roads.open[class][t.next as usize] && !self.closed_ahead(t.next)) {
            return false;
        }
        self.rebuild_after(i, k)
    }
    /// Keeps route[0..=k] and chooses everything after it again.
    pub fn rebuild_after(&mut self, i: usize, k: usize) -> bool {
        let v = &mut self.vehs[i];
        let e = v.route[k];
        // Last path point that lies on route[k] before its end join.
        let end = v.path.points().iter().rev().find(|p| p.edge == e).map_or(v.s, |p| p.s);
        let keep = (v.s + 1.0).max(v.path.points().iter().filter(|p| p.edge != e && p.s < end).map(|p| p.s).fold(0.0, f32::max));
        if keep > end - 1.0 {
            return false;
        }
        v.path.cut(keep);
        v.route_len = k as u8 + 1;
        v.built = k as u8;
        let s = keep;
        while v.gate_count > 0 && v.gates[v.gate_count as usize - 1].s_in + 0.1 > s && !v.gates[v.gate_count as usize - 1].granted {
            v.gate_count -= 1;
        }
        while v.stop_count > 0 && v.stops[v.stop_count as usize - 1].s > s {
            v.stop_count -= 1;
        }
        while v.bend_count > 0 && v.bends[v.bend_count as usize - 1].s > s {
            v.bend_count -= 1;
        }
        v.asks = false;
        self.extend(i);
        true
    }

    // Speed -----------------------------------------------------------------------

    fn control(&mut self, i: usize) {
        let light_hold = self.gate_hold(i);
        let chasing = self.chasing(i);
        let squeezed = chasing && self.vehs[i].off != 0.0 && self.offset_blocked(i);

        let cross_hold = if chasing { f32::MAX } else { self.crossing_hold(i) };
        let goal_speed = if chasing { self.goal_speed(i) } else { f32::MAX };

        let t = archetype::get(self.slots[i].arch);
        let v = &mut self.vehs[i];
        v.honk_in = (v.honk_in - DT).max(0.0);
        let unit = self.units[i].on && self.units[i].duty == crate::pursuit::Duty::Active;
        v.give_way = (v.give_way - DT).max(0.0);
        let mut want = t.max_speed;

        let e = v.edge();
        if e != NONE {
            let limit = self.nav.edges[e as usize].limit;
            want = want.min(if unit { (limit * 1.7).max(7.0) } else { limit * v.factor });
        }
        if squeezed {
            // Back to the lane before the road gets narrow.
            v.off_to = 0.0;
            want = want.min(4.0);
        }
        if v.give_way > 0.0 {
            want = want.min(3.5);
        }
        if v.mode == Mode::Reverse {
            want = if unit { 5.0 } else { 2.5 };
        }
        if !v.holding && (v.off_to != 0.0 || v.off.abs() > 0.3) {
            want = want.min(if unit { 9.0 } else { 5.0 });
        }
        if v.creep > 0.0 {
            want = want.min(1.6);
        }
        if v.merge_stop {
            want = 0.4;
        }
        if v.startled > 0.0 {
            v.startled -= DT;
            want = 0.5;
        }
        for b in &v.bends[..v.bend_count as usize] {
            let d = b.s - 3.0 - v.s;
            // The rear of a long vehicle is still in the bend long after its front.
            if d > if unit { -4.0 - v.base } else { -8.0 } {
                let (k, brake) = if unit { (if v.class == 0 { 3.0 } else { 1.6 }, 4.0) } else { (1.0, 2.0) };
                want = want.min((b.v * b.v * k + 2.0 * brake * d.max(0.0)).sqrt());
            }
        }
        if v.mode == Mode::Drive && v.built + 1 >= v.route_len {
            // The plan ends here: roll to a stop.
            want = want.min((2.0 * 2.0 * (v.path.end() - v.s - 0.5).max(0.0)).sqrt());
        }
        let (accel, brake, hold_brake, time) = if unit { (3.6, 5.0, 4.5, 0.6) } else { (ACCEL, BRAKE, 2.2, lerp(1.3, 0.8, self.slots[i].trait_a)) };
        if unit {
            want = want.min(goal_speed);
        }
        let mut acc = follow(v.v, want, v.lead.gap, v.lead.v, accel, brake, time);
        if unit && want < v.v {
            acc = acc.min(((want - v.v) * 3.0).max(-6.0));
        }

        for hold in [light_hold, cross_hold] {
            if hold < f32::MAX {
                let d = hold - v.bumper() - 0.3;
                let top = (2.0 * hold_brake * d.max(0.0)).sqrt();
                let a = if v.v > top { -(v.v * v.v / (2.0 * d.max(0.25))).max(1.0) } else { (top - v.v) * 2.0 };
                acc = acc.min(a);
            }
        }
        if v.lead.gap < 0.6 && v.lead.v < v.v {
            acc = -HARD_BRAKE;
        }
        acc = acc.clamp(-HARD_BRAKE, accel);
        // Gentle inputs change over a third of a second, emergencies act at once.
        v.acc = if acc < -4.0 { acc } else { approach(v.acc, acc, 9.0 * DT) };
        v.v = (v.v + v.acc * DT).max(0.0);
        if v.v < 0.05 && acc < 0.05 {
            v.v = 0.0;
        }
        v.lead.gap = if v.lead.gap == f32::MAX { f32::MAX } else { v.lead.gap + (v.lead.v - v.v) * DT };
        let (stopped, braking) = (v.v < 0.2, v.acc < -0.7);
        let state = if v.mode == Mode::Reverse {
            bh::MANOEUVRE
        } else if v.off_to != 0.0 && !v.holding {
            bh::SWERVE
        } else if v.blocked > 0.3 {
            bh::BLOCKED
        } else if stopped && light_hold < f32::MAX {
            if v.gates[0].signal != NONE && v.gates[0].bits != 0 { bh::SIGNAL } else { bh::YIELD }
        } else if stopped && cross_hold < f32::MAX {
            bh::YIELD
        } else {
            bh::CRUISE
        };
        let state = if chasing { self.unit_state(i, state) } else { state };
        self.set_flag(i, flag::BRAKING, braking || stopped);
        self.behaviour(i, state, e);
    }

    /// Position where the bumper must stop for a junction, and the request for this tick.
    fn gate_hold(&mut self, i: usize) -> f32 {
        let v = &self.vehs[i];
        if v.gate_count > 0 && v.gates[0].granted && v.bumper() > v.gates[0].s_in + 1.0 {
            // Through: the waiting time counts for one junction only.
            let v = &mut self.vehs[i];
            (v.gate_wait, v.rethink) = (0.0, 0.0);
        }
        let v = &self.vehs[i];
        let Some(k) = v.gates[..v.gate_count as usize].iter().position(|g| !g.granted) else {
            self.vehs[i].asks = false;
            return f32::MAX;
        };
        let g = v.gates[k];
        let unit = self.chasing(i);
        let d = g.s_in - v.bumper();
        let stop = v.v * v.v / (2.0 * if unit { 4.5 } else { BRAKE });
        if d > stop + 5.0 {
            // Far away: no claim yet, but the approach already allows for a stop.
            self.vehs[i].asks = false;
            return if d > stop + 14.0 { f32::MAX } else { g.s_in };
        }
        if d < -2.0 && k == 0 {
            // Already past the line without a right, for example after rolling back: ask from here and wait. After a
            // long wait clear the junction anyway, bodies permitting.
            let v = &mut self.vehs[i];
            v.gate_span = 1;
            v.priority = 6.0;
            v.asks = true;
            v.gate_wait += DT;
            if v.gate_wait > 12.0 {
                v.gates[k].granted = true;
                v.asks = false;
                v.gate_wait = 0.0;
                return f32::MAX;
            }
            return v.bumper() + 0.3;
        }
        let (light, left) = self.light(g.signal, g.bits);
        // A beacon behind: even a red light does not hold the queue.
        let urged = !unit && v.give_way > 0.0;
        let pass = unit || urged || match light {
            Light::Red => false,
            Light::Amber => d < v.v * v.v / (2.0 * 4.0) && d < v.v * left,
            _ => true,
        };
        // The vehicle must fit behind the junction. Short links are crossed together with the junction after them.
        let need = 2.0 * self.slots[i].hl + 2.0;
        let mut span = 1;
        while k + span < v.gate_count as usize && v.gates[k + span].s_in - v.gates[k + span - 1].s_out < need {
            span += 1;
        }
        let out = v.gates[k + span - 1].s_out;
        let tail = v.lead.s - v.lead.half;
        // Only a vehicle that stands in the exit fills it. Crossing traffic in the junction is the business of the grants.
        let (ex, ez) = v.path.dir(out.min(v.path.end()));
        let same_way = v.lead.body.dx * ex + v.lead.body.dz * ez > 0.5;
        let full = v.lead.gap < f32::MAX && v.lead.v < 2.0 && same_way && tail > g.s_in + 1.0 && tail - out < need;
        // Whoever is in front before the line goes first.
        let queued = v.lead.gap < f32::MAX && v.lead.s < g.s_in + 1.0;
        let e = g.edge;
        let hw = self.nav.edges[e as usize].hw;
        // Someone is on the crossing at the exit: wait here and leave the junction to others.
        let walkers = v.stops[..v.stop_count as usize].iter().any(|q| q.s > g.s_in - 1.0 && q.s < out + 4.0 && self.cross_busy[q.walk as usize] > 0 && self.in_my_way(i, *q));
        // Turning traffic gives way to traffic that goes straight on.
        let k0 = v.route[..(v.route_len as usize).saturating_sub(1)].iter().position(|&q| q == e);
        let angle = k0.and_then(|k| self.roads.turn(e, v.route[k + 1])).map_or(0.0, |t| t.angle);
        let turning = if angle > CORNER_ANGLE { 2.5 } else if angle < -CORNER_ANGLE { 0.8 } else { 0.0 };
        // The tail cannot leave the junction before a line that follows at once: ask for the next one from inside.
        let joined = k > 0 && v.gates[k].s_in - v.gates[k - 1].s_out < need;
        let v = &mut self.vehs[i];
        v.gate_span = (k + span) as u8;
        v.priority = hw * 0.6 - turning + if urged { 15.0 } else { 0.0 };
        // gate_span counts from the first gate. Junctions that the vehicle already holds are skipped.
        v.asks = pass && !full && !queued && (k == 0 || joined) && (unit || !(walkers && v.gate_wait < 7.0));
        if d < 6.0 && v.v < 1.0 && pass && !full {
            v.gate_wait += DT;
        }
        if unit {
            // Beacon on: first in line, and after a moment through whatever room is left.
            v.priority = 30.0;
            // Riders thread through on sight and need no reserved junction.
            if (v.gate_wait > 1.0 || (v.class == 0 && v.lead.gap > 5.0)) && v.asks {
                v.gates[k].granted = true;
                v.asks = false;
                v.gate_wait = 0.0;
                return f32::MAX;
            }
        }
        g.s_in
    }

    fn crossing_hold(&mut self, i: usize) -> f32 {
        let v = &self.vehs[i];
        let stop = v.v * v.v / (2.0 * BRAKE);
        for k in 0..v.stop_count as usize {
            let q = v.stops[k];
            let at = q.s - 2.6;
            let d = at - v.bumper();
            if d < -1.2 {
                continue;
            }
            if d > stop + 8.0 {
                break;
            }
            let busy = self.cross_busy[q.walk as usize] > 0 && self.in_my_way(i, q);
            let waiting = self.cross_wait[q.walk as usize] > 0;
            let lit = self.nav.edges[q.walk as usize].flags & (ef::PHASE_A | ef::PHASE_B) != 0;
            // Courtesy ends after a few seconds, or both sides would wait for each other.
            let polite = self.slots[i].trait_b < 0.65 && d > stop * 0.8 && self.vehs[i].patience < 3.5;
            if (busy || (waiting && !lit && polite)) && v.cross_wait < 12.0 {
                let v = &mut self.vehs[i];
                if v.v < 0.5 {
                    v.cross_wait += DT;
                }
                return at;
            }
        }
        let v = &mut self.vehs[i];
        if v.v > 1.5 {
            v.cross_wait = 0.0;
        }
        f32::MAX
    }

    /// Is someone on this crossing close to the vehicle's line, or walking towards it?
    fn in_my_way(&self, i: usize, q: Stop) -> bool {
        let v = &self.vehs[i];
        let (x, z) = v.path.eval(q.s.min(v.path.end()));
        let (dx, dz) = v.path.dir(q.s.min(v.path.end()));
        let mut hit = false;
        self.grid.near(x, z, 8.0, |_, b| {
            if hit || b.kind != BodyKind::Ped || b.slot == NO_SLOT || self.peds[b.slot as usize].on_cross != q.walk {
                return;
            }
            let lat = -(b.x - x) * dz + (b.z - z) * dx;
            let side = -b.vx * dz + b.vz * dx;
            hit = lat.abs() < self.slots[i].hw + 0.9 || (lat * side < 0.0 && lat.abs() < 7.0);
        });
        hit
    }

    /// Rolls back a few metres along the line just driven, to let someone else through.
    pub fn back_off(&mut self, i: usize) -> bool {
        let v = &self.vehs[i];
        let from = v.s - v.base;
        let room = (from - v.path.start() - 0.5).min(5.0);
        if room < 2.0 {
            return false;
        }
        let a = self.curr[i];
        let (dx, dz) = forward(a.yaw);
        let back = self.slots[i].hl + room * 0.5 + 0.4;
        let me = Body { x: a.x - dx * back, z: a.z - dz * back, dx, dz, hl: room * 0.5 + 0.4, hw: self.slots[i].hw + 0.1, ..Default::default() };
        let mut free = true;
        self.grid.near(me.x, me.z, 9.0, |_, b| free &= b.slot == i as u32 || (b.y - a.y).abs() > 3.0 || !me.overlaps(b, 0.0));
        if !free {
            return false;
        }
        let mut p = Path::default();
        p.push(v.ax.rx, v.ax.rz, 1.0, v.edge());
        let mut k = 1.0;
        while k <= room {
            let (x, z) = v.path.eval(from - k);
            p.push(x, z, 1.0, v.edge());
            k += 1.0;
        }
        let e = v.path.edge_at(from - room + v.base * 0.5);
        let v = &mut self.vehs[i];
        v.clear_plan();
        v.path = p;
        v.mode = Mode::Reverse;
        v.turn_edge = e;
        (v.s, v.v, v.acc, v.off, v.off_to) = (0.0, 0.0, 0.0, 0.0, 0.0);
        true
    }

    // Blocked for good --------------------------------------------------------------

    pub fn turn_back(&mut self, i: usize) {
        let e = self.vehs[i].edge();
        if e == NONE || self.vehs[i].tries > 3 {
            return;
        }
        let d = self.nav.edges[e as usize];
        let room = if self.units[i].on { self.turn_room(i) } else if self.vehs[i].class == 0 { 1.4 } else { 3.45 };
        let v = &mut self.vehs[i];
        v.tries += 1;
        v.avoid = v.route[1.min(v.route_len as usize - 1)];
        let back = self.roads.rev[e as usize];
        let class = v.class as usize;
        if back != NONE && class < 2 && d.hw >= room && self.roads.open[class][back as usize] {
            let (dx, dz) = self.roads.dir[back as usize];
            v.mode = Mode::Turn;
            (v.turn_edge, v.turn_yaw, v.gear, v.moves, v.pause) = (back, yaw_of(dx, dz), 1.0, 0, 0.3);
            v.v = 0.0;
            v.asks = false;
            return;
        }
        self.start_reverse(i, e);
    }

    /// Builds a path backwards along the lane to a point before the last junction.
    fn start_reverse(&mut self, i: usize, e: u32) {
        let class = self.vehs[i].class as usize;
        let k = self.vehs[i].route[..self.vehs[i].route_len as usize].iter().position(|&q| q == e).unwrap_or(0);
        let lane = self.vehs[i].lane_in[k];
        let length = 2.0 * self.slots[i].hl;
        let ax = self.vehs[i].ax;
        let mut p = Path::default();
        p.push(ax.rx, ax.rz, PLAIN_WINDOW[class], e);
        let (mut at, mut total, mut target) = (e, 0.0f32, f32::MAX);
        let mut gate = None;
        for _ in 0..12 {
            let node = self.nav.edges[at as usize].from;
            let before = self.roads.incoming(node).iter().copied().filter(|&q| self.roads.turn(q, at).is_some_and(|t| t.mask & (1 << class) != 0) && self.roads.open[class][q as usize]);
            let bend = |q: u32| self.roads.turn(q, at).map_or(9.0, |t| t.angle.abs());
            let Some(q) = before.min_by(|a, b| bend(*a).total_cmp(&bend(*b)).then(a.cmp(b))) else { break };
            let t = *self.roads.turn(q, at).unwrap();
            let mut j = [(0.0, 0.0); 2];
            let lq = lane.min(self.roads.lanes[q as usize] - 1);
            let n = self.roads.join(&self.nav, q, lq, at, lane.min(self.roads.lanes[at as usize] - 1), 0.0, &mut j);
            for w in (0..n).rev() {
                p.push(j[w].0, j[w].1, t.w[class], at);
            }
            total = p.end();
            if self.roads.cluster[node as usize] != NONE && target == f32::MAX {
                let back = self.roads.stop_back[q as usize];
                gate = Some(Gate { cluster: self.roads.cluster[node as usize], s_in: total - back - 0.5, s_out: total + back, signal: NONE, bits: 0, edge: at, lane, granted: false });
                target = total + back + length + 1.5;
            }
            at = q;
            if total >= target {
                break;
            }
            let d = self.nav.edges[q as usize];
            if target - total < d.len {
                let a = self.nav.nodes[d.to as usize];
                let (dx, dz) = self.roads.dir[q as usize];
                let o = self.roads.lane_offset(&self.nav, q, lq);
                let l = target - total + 1.0;
                p.push(a.x - dx * l - dz * o, a.z - dz * l + dx * o, PLAIN_WINDOW[class], q);
                total = target;
                break;
            }
        }
        if target == f32::MAX || total + 0.5 < target {
            return;
        }
        let v = &mut self.vehs[i];
        v.clear_plan();
        v.path = p;
        v.mode = Mode::Reverse;
        v.turn_edge = at;
        (v.s, v.v, v.acc, v.off, v.off_to) = (0.0, 0.0, 0.0, 0.0, 0.0);
        if let Some(g) = gate {
            v.gates[0] = g;
            v.gate_count = 1;
        }
        v.blocked = 0.0;
    }

    /// Ends a reversing or turning manoeuvre by driving off along edge e.
    pub fn drive_off(&mut self, i: usize, e: u32) -> bool {
        let class = self.vehs[i].class as usize;
        let ax = self.vehs[i].ax;
        let d = self.nav.edges[e as usize];
        let a = self.nav.nodes[d.from as usize];
        let (dx, dz) = self.roads.dir[e as usize];
        let along = (ax.fx - a.x) * dx + (ax.fz - a.z) * dz;
        let side = -(ax.fx - a.x) * dz + (ax.fz - a.z) * dx;
        let mut lane = 0;
        for l in 0..self.roads.lanes[e as usize] {
            let o = |l: u8| (self.roads.lane_offset(&self.nav, e, l) - side).abs();
            if o(l) < o(lane) {
                lane = l;
            }
        }
        let off = (self.roads.lane_offset(&self.nav, e, lane) - side).abs();
        let ahead = along + (off * 2.5).max(1.0) + if class == 2 { 4.0 } else { 0.0 };
        self.begin_route(i, e, lane, Some((ax.rx, ax.rz)), ahead.clamp(0.0, d.len));
        true
    }

    /// Several moves forward and back between the kerbs until the car faces the other way.
    fn turn_round(&mut self, i: usize) {
        const STEER_TAN: f32 = 0.78; // 38 degrees
        let (hl, hw) = (self.slots[i].hl, self.slots[i].hw);
        let v = &self.vehs[i];
        let (ax, base, gear, edge) = (v.ax, v.base, v.gear, v.turn_edge);
        if v.pause > 0.0 {
            self.vehs[i].pause -= DT;
            self.vehs[i].v = 0.0;
            self.set_flag(i, flag::BRAKING, true);
            return;
        }
        let yaw = ax.yaw();
        let left = wrap(v.turn_yaw - yaw);
        if gear > 0.0 && left.abs() < 0.5 {
            self.vehs[i].tries = 0;
            self.drive_off(i, edge);
            return;
        }
        if gear < 0.0 && left.abs() < 0.4 {
            // Round already: forward again.
            let v = &mut self.vehs[i];
            (v.gear, v.v, v.pause) = (1.0, 0.0, 0.2);
            return;
        }
        let speed = if self.chasing(i) { approach(v.v, 3.0, 3.5 * DT) } else { approach(v.v, 1.7, 1.5 * DT) };
        // Turn to the left: full lock left going forward, full lock right going back.
        let yaw2 = yaw + speed * STEER_TAN / base * DT;
        let (dx, dz) = forward(yaw2);
        let (rx, rz) = (ax.rx + dx * speed * gear * DT, ax.rz + dz * speed * gear * DT);
        let (cx, cz) = (rx + dx * base * 0.5, rz + dz * base * 0.5);
        let d = self.nav.edges[edge as usize];
        let a = self.nav.nodes[d.from as usize];
        let u = self.roads.dir[edge as usize];
        let end = hl * gear;
        let mut stop = false;
        for o in [-hw, hw] {
            let (px, pz) = (cx + dx * end - dz * o, cz + dz * end + dx * o);
            let side = -(px - a.x) * u.1 + (pz - a.z) * u.0;
            let out = -(dx * gear * u.1) + dz * gear * u.0;
            // Overhang above the kerb is normal, wheels stay on the road.
            stop |= side.abs() > d.hw + 0.35 && side * out > 0.0;
        }
        let y = self.curr[i].y;
        stop |= self.nav.wall_distance(cx + dx * (end - hw * gear), cz + dz * (end - hw * gear), y, hw + 0.4) < hw + 0.15;
        let me = Body { x: cx + dx * gear * 0.5, z: cz + dz * gear * 0.5, y, dx, dz, hl: hl + 0.4, hw: hw + 0.15, slot: i as u32, ..Default::default() };
        let mut busy = false;
        self.grid.near(cx, cz, hl + 7.0, |_, b| busy |= b.slot != i as u32 && (b.y - y).abs() < 3.0 && me.overlaps(b, 0.0));
        let v = &mut self.vehs[i];
        if stop || busy {
            v.v = 0.0;
            v.pause = if busy && !stop { 0.6 } else { 0.35 };
            v.gear = -gear;
            v.moves += 1;
            if v.moves > 24 {
                // No room at all: wait here like a stranded car until something changes.
                v.moves = 0;
                v.pause = 6.0;
            }
            return;
        }
        v.v = speed;
        v.ax = Axles { rx, rz, fx: rx + dx * base, fz: rz + dz * base };
        self.set_flag(i, flag::BRAKING, false);
    }

    /// Continues after physics gave the vehicle back.
    pub fn release(&mut self, i: usize, f: [f32; 6]) {
        self.slots[i].physics = false;
        self.slots[i].still = 0.0;
        (self.slots[i].mark_x, self.slots[i].mark_z) = (f[0], f[2]);
        self.slots[i].wall_slack = 0.0;
        self.curr[i].flags &= !flag::PHYSICS;
        let a = &mut self.curr[i];
        (a.x, a.y, a.z, a.yaw, a.vx, a.vz) = (f[0], f[1], f[2], f[3], f[4], f[5]);
        if self.slots[i].role == Role::Ped {
            self.rejoin_walk(i);
            return;
        }
        let v = &mut self.vehs[i];
        v.ax = Axles::place(f[0], f[2], f[3], v.base);
        self.rejoin_road(i);
    }

    /// Drives off along the nearest lane that points forward. Without one the vehicle stays parked.
    pub fn rejoin_road(&mut self, i: usize) -> bool {
        let a = self.curr[i];
        let f = [a.x, a.y, a.z, a.yaw];
        let v = &mut self.vehs[i];
        v.v = 0.0;
        v.acc = 0.0;
        v.clear_plan();
        let (fx, fz) = forward(f[3]);
        let (class, abandoned, ax) = (v.class as usize, v.abandoned, v.ax);
        v.mode = Mode::Parked;
        if abandoned {
            return false;
        }
        let found = self.roads.nearest(&self.nav, f[0], f[2], 12.0, |e| {
            let d = self.roads.dir[e as usize];
            if !self.roads.open[class][e as usize] || d.0 * fx + d.1 * fz < 0.1 {
                return false;
            }
            let g = self.nav.edges[e as usize];
            let n = self.nav.nodes[g.from as usize];
            let along = (((f[0] - n.x) * d.0 + (f[2] - n.z) * d.1) + 8.0).clamp(0.0, g.len);
            let (x, z) = (n.x + d.0 * along, n.z + d.1 * along);
            let need = self.slots[i].hw + 0.1;
            !self.nav.wall_hit(ax.fx, ax.fz, x, z, f[1]) && [0.35f32, 0.7, 1.0].iter().all(|t| self.nav.wall_distance(lerp(ax.fx, x, *t), lerp(ax.fz, z, *t), f[1], need + 0.1) >= need)

        });
        match found {
            Some((e, _, _)) => self.drive_off(i, e),
            None => false,
        }
    }
}

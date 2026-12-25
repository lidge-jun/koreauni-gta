//! Signals and junction reservations.
use crate::abi::flag;
use crate::math::*;
use crate::nav::{edge_flag as ef, NONE};
use crate::traffic::Mode;
use crate::world::*;

pub const AMBER: f32 = 3.0;
pub const ALL_RED: f32 = 1.5;
pub const POLY: usize = 9;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Light {
    None,
    Green,
    Amber,
    Red,
}
/// The right to cross one junction, with the line the vehicle will take through it.
#[derive(Clone, Copy, Debug)]
pub struct Grant {
    pub slot: u32,
    pub cluster: u32,
    /// Road edge and lane it came from. Two vehicles from one lane follow each other instead of excluding each other.
    pub from: u32,
    pub lane: u8,
    pub hw: f32,
    pub line: [(f32, f32); POLY],
    /// Points of the line that the whole vehicle has already passed. That part is free again.
    pub done: u8,
    /// Metres per piece of the line, and where the bumpers are on it. Negative before the line starts.
    pub piece: f32,
    pub front: f32,
    pub tail: f32,
    pub v: f32,
}
/// Seconds to cover a distance from speed v with a normal start.
fn travel(d: f32, v: f32) -> f32 {
    const A: f32 = 1.8;
    if d <= 0.0 { 0.0 } else { ((v * v + 2.0 * A * d).sqrt() - v) / A }
}
impl Grant {
    /// Would the new vehicle (self) meet the holder (o)? Paths that cross are fine when one is through well before the other
    /// arrives.
    pub fn conflicts(&self, o: &Grant) -> bool {
        if self.cluster != o.cluster || self.slot == o.slot || (self.from == o.from && self.lane == o.lane) {
            return false;
        }
        let r = self.hw + o.hw + 0.5;
        for (i, a) in self.line.windows(2).enumerate().skip(self.done as usize) {
            for (j, b) in o.line.windows(2).enumerate().skip(o.done as usize) {
                if seg_seg_dist2(a[0].0, a[0].1, a[1].0, a[1].1, b[0].0, b[0].1, b[1].0, b[1].1) < r * r {
                    let (mine_in, mine_out) = (i as f32 * self.piece - self.front, (i + 1) as f32 * self.piece - self.tail);
                    let (its_in, its_out) = (j as f32 * o.piece - o.front, (j + 1) as f32 * o.piece - o.tail);
                    // The holder leaves before we get there. It must be rolling.
                    if o.v > 1.5 && its_out / o.v + 0.5 < travel(mine_in, self.v) {
                        continue;
                    }
                    // We are gone before the holder comes, even if it speeds up.
                    if travel(mine_out, self.v) + 1.2 < its_in / (o.v * 1.15 + 1.5) {
                        continue;
                    }
                    return true;
                }
            }
        }
        false
    }
}

impl World {
    /// Light shown to traffic or pedestrians whose edge carries the given phase bits, and the seconds until it turns red.
    pub fn light(&self, signal: u32, flags: u32) -> (Light, f32) {
        let bits = flags & (ef::PHASE_A | ef::PHASE_B);
        if signal == NONE || bits == 0 {
            return (Light::None, f32::MAX);
        }
        let g = self.nav.signals[signal as usize];
        let t = ((self.tick / 60 + g.offset) % g.cycle) as f32 + (self.tick % 60) as f32 * DT;
        let half = g.cycle as f32 * 0.5;
        let (phase, t) = if t < half { (ef::PHASE_A, t) } else { (ef::PHASE_B, t - half) };
        if bits & phase == 0 {
            return (if bits == (ef::PHASE_A | ef::PHASE_B) { Light::Green } else { Light::Red }, 0.0);
        }
        let left = half - ALL_RED - t;
        if left > AMBER {
            (Light::Green, left)
        } else if left > 0.0 {
            (Light::Amber, left)
        } else {
            (Light::Red, 0.0)
        }
    }

    /// Hands out junctions for this tick: wide roads first, then whoever has waited longest, then the lower slot.
    pub fn grant_junctions(&mut self) {
        self.release_junctions();
        self.requests.clear();
        self.claims.clear();
        for i in 0..self.slots.len() {
            if self.slots[i].role != Role::Vehicle || self.slots[i].physics || !self.vehs[i].asks {
                continue;
            }
            let v = &self.vehs[i];
            let score = v.gate_wait * 1.6 + v.priority;
            self.requests.push((score, i as u32));
        }
        self.requests.sort_unstable_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
        for k in 0..self.requests.len() {
            let i = self.requests[k].1 as usize;
            self.request(i);
        }
    }

    fn request(&mut self, i: usize) {
        let hw = self.slots[i].hw;
        let first = self.grants.len();
        let mut blocker = NONE;
        let count = self.vehs[i].gate_span as usize;
        for g in 0..count {
            let v = &self.vehs[i];
            let gate = v.gates[g];
            if gate.granted {
                continue;
            }

            // In a corner the rear cuts inside the line of the front.
            let (a, b) = (v.path.dir(gate.s_in.clamp(v.path.start(), v.path.end())), v.path.dir(gate.s_out.clamp(v.path.start(), v.path.end())));
            let hw = hw + if a.0 * b.0 + a.1 * b.1 < 0.8 { v.base * 0.12 } else { 0.0 };
            let mut line = [(0.0, 0.0); POLY];
            for (k, p) in line.iter_mut().enumerate() {
                let s = lerp(gate.s_in - v.over, gate.s_out, k as f32 / (POLY - 1) as f32).clamp(v.path.start(), v.path.end());
                *p = v.path.eval(s);
            }
            let want = Grant { slot: i as u32, cluster: gate.cluster, from: gate.edge, lane: gate.lane, hw, line, done: 0, piece: (gate.s_out - gate.s_in + v.over) / (POLY - 1) as f32, front: v.bumper() - gate.s_in + v.over, tail: v.s - v.base - v.over - gate.s_in + v.over, v: v.v };
            blocker = self.grants[..first].iter().chain(self.claims.iter()).find(|o| want.conflicts(o)).map_or(NONE, |o| o.slot);
            if blocker != NONE {
                self.grants.truncate(first);
                // After a while the place in the queue is kept, so a steady stream cannot starve this vehicle.
                if self.vehs[i].gate_wait > 2.0 && self.claims.len() < self.claims.capacity() {
                    self.claims.push(want);
                }
                break;
            }
            if self.grants.len() == self.grants.capacity() {
                self.grants.truncate(first);
                blocker = i as u32;
                break;
            }
            self.grants.push(want);
        }
        let v = &mut self.vehs[i];
        if blocker == NONE {
            for g in &mut v.gates[..count] {
                g.granted = true;
            }
            v.asks = false;
        } else {
            v.waits_for = blocker;
        }
    }

    fn release_junctions(&mut self) {
        let (slots, vehs, curr, roads) = (&self.slots, &self.vehs, &self.curr, &self.roads);
        for g in &mut self.grants {
            let v = &vehs[g.slot as usize];
            if slots[g.slot as usize].physics || v.mode != Mode::Drive {
                continue;
            }
            if let Some(q) = v.gates[..v.gate_count as usize].iter().find(|q| q.cluster == g.cluster) {
                let from = q.s_in - v.over;
                (g.front, g.tail, g.v) = (v.bumper() - from, v.s - v.base - v.over - from, v.v);

                let k = (v.s - v.base - v.over - from) / (q.s_out - from) * (POLY - 1) as f32;
                g.done = g.done.max(k.clamp(0.0, (POLY - 2) as f32) as u8);
            }
        }
        self.grants.retain(|g| {
            let i = g.slot as usize;
            let s = &slots[i];
            if s.physics || matches!(vehs[i].mode, Mode::Parked | Mode::Turn | Mode::Hunt) {
                let c = roads.clusters[g.cluster as usize];
                return dist(curr[i].x, curr[i].z, c.x, c.z) < c.radius + 9.0 + s.hl;
            }
            let v = &vehs[i];
            v.gates[..v.gate_count as usize].iter().any(|q| q.cluster == g.cluster && q.granted)
        });
    }

    /// Finds rings of vehicles that wait for each other. A member that fits through with little room goes; otherwise one
    /// of them rolls back, the lowest slot first.
    pub fn break_ring(&mut self, i: usize) {
        let mut at = self.vehs[i].waits_for;
        let mut lowest = i;

        for _ in 0..16 {
            if at == NONE || at as usize >= self.slots.len() || self.slots[at as usize].role != Role::Vehicle {
                return;
            }
            if at as usize == i {
                let first = lowest == i;
                self.vehs[i].forced = true;
                let fits = self.scan(i, self.vehs[i].off_to, 12.0).gap > 2.5;
                self.vehs[i].forced = fits;
                self.vehs[i].forced_for = if fits { 5.0 } else { 0.0 };
                if !fits && self.vehs[i].patience > if first { 8.0 } else { 13.0 } {
                    self.back_off(i);
                }
                return;
            }
            lowest = lowest.min(at as usize);

            at = self.vehs[at as usize].waits_for;
        }
    }

    pub fn count_crossings(&mut self) {
        self.cross_busy.fill(0);
        self.cross_wait.fill(0);
        for i in 0..self.slots.len() {
            if self.slots[i].role != Role::Ped || self.curr[i].flags & flag::DOWNED != 0 {
                continue;
            }
            let p = &self.peds[i];
            if p.on_cross != NONE {
                let c = &mut self.cross_busy[p.on_cross as usize];
                *c = c.saturating_add(1);
            } else if p.wait_cross != NONE {
                let c = &mut self.cross_wait[p.wait_cross as usize];
                *c = c.saturating_add(1);
            }
        }
    }
}

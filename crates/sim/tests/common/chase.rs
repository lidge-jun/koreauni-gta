//! Scripted players for the pursuit tests, the chase example and the trace.
#![allow(dead_code)]
use super::*;
use anam_sim::pursuit::*;

/// Shortest way over the pavement or road network, as points. Only tests use this: the crate has its own router.
pub fn route(w: &World, from: (f32, f32), to: (f32, f32), foot: bool) -> Vec<(f32, f32)> {
    let ok = |e: u32| if foot { w.nav.edges[e as usize].flags & ef::WALK != 0 } else { w.roads.open[1][e as usize] };
    let (a, _, _) = w.roads.nearest(&w.nav, from.0, from.1, 80.0, ok).unwrap();
    let (b, t, _) = w.roads.nearest(&w.nav, to.0, to.1, 80.0, ok).unwrap();
    let n = w.nav.nodes.len();
    let (mut cost, mut via, mut done) = (vec![f32::MAX; n], vec![NONE; n], vec![false; n]);
    let start = w.nav.edges[a as usize].to;
    let goal = w.nav.edges[b as usize].from;
    cost[start as usize] = 0.0;
    loop {
        let Some(k) = (0..n).filter(|&k| !done[k] && cost[k] < f32::MAX).min_by(|&p, &q| cost[p].total_cmp(&cost[q])) else { break };
        if k as u32 == goal {
            break;
        }
        done[k] = true;
        let q = w.nav.nodes[k];
        for e in q.first..q.first + q.count {
            let d = w.nav.edges[e as usize];
            if ok(e) && cost[k] + d.len < cost[d.to as usize] {
                cost[d.to as usize] = cost[k] + d.len;
                via[d.to as usize] = e;
            }
        }
    }
    let mut p = vec![];
    let (e, f) = (w.nav.edges[b as usize], w.nav.nodes[goal as usize]);
    let g = w.nav.nodes[e.to as usize];
    p.push((lerp(f.x, g.x, t), lerp(f.z, g.z, t)));
    let mut at = goal;
    while at != start && via[at as usize] != NONE {
        let q = w.nav.nodes[at as usize];
        p.push((q.x, q.z));
        at = w.nav.edges[via[at as usize] as usize].from;
    }
    let q = w.nav.nodes[start as usize];
    p.push((q.x, q.z));
    p.reverse();
    p
}
pub struct Runner {
    pub way: Vec<(f32, f32)>,
    pub k: usize,
    pub v: f32,
}
impl Runner {
    pub fn new(way: Vec<(f32, f32)>) -> Runner {
        Runner { way, k: 0, v: 0.0 }
    }
    /// The player of the game: 4.6 m/s, 7.2 m/s in a sprint of eight seconds, and ten seconds to get the breath back.
    pub fn breath(&mut self) -> f32 {
        if self.v < 0.0 {
            self.v = (self.v + DT / 10.0).min(0.0);
            4.6
        } else {
            self.v += DT / 8.0;
            if self.v >= 1.0 {
                self.v = -1.0;
            }
            7.2
        }
    }
    /// Runs along the points. The height follows bridges and underpasses.
    pub fn step(&mut self, d: &mut Driver, v: f32) -> bool {
        if self.k >= self.way.len() {
            (d.player.vx, d.player.vz) = (0.0, 0.0);
            return true;
        }
        let (x, z) = self.way[self.k];
        if d.walk_to(x, z, v) < 0.05 {
            self.k += 1;
        }
        let w = &d.w;
        let e = w.roads.nearest(&w.nav, d.player.x, d.player.z, 1.5, |e| w.nav.edges[e as usize].flags & ef::WALK != 0 && w.roads.elevated[e as usize]);
        d.player.y = w.roads.surface(&w.nav, e.map_or(NONE, |q| q.0), d.player.x, d.player.z);
        false
    }
    /// Drives along the points: brakes for corners, for vehicles ahead and for walls of traffic.
    pub fn drive(&mut self, d: &mut Driver, top: f32) -> bool {
        d.player.half = Obstacle::pack(0.93, 2.4);
        if self.k >= self.way.len() {
            self.v = (self.v - 8.0 * DT).max(0.0);
            let (dx, dz) = forward(d.player.yaw);
            d.player.x += dx * self.v * DT;
            d.player.z += dz * self.v * DT;
            (d.player.vx, d.player.vz) = (dx * self.v, dz * self.v);
            return self.v == 0.0;
        }
        let me = (d.player.x, d.player.z);
        let (x, z) = self.way[self.k];
        let left = dist(me.0, me.1, x, z);
        let mut want = top;
        if self.k + 1 < self.way.len() {
            let (ax, az, _) = unit(x - me.0, z - me.1);
            let (bx, bz, _) = unit(self.way[self.k + 1].0 - x, self.way[self.k + 1].1 - z);
            let bend = 1.0 - (ax * bx + az * bz);
            want = want.min((((6.0 + 12.0 * (1.0 - bend).max(0.0)) as f32).powi(2) + 2.0 * 6.0 * left).sqrt());
        }
        let (fx, fz) = forward(d.player.yaw);
        for i in 0..d.w.slots.len() {
            let b = &d.w.curr[i];
            if d.w.slots[i].role != Role::Vehicle {
                continue;
            }
            let (rx, rz) = (b.x - me.0, b.z - me.1);
            let (along, side) = (rx * fx + rz * fz, -rx * fz + rz * fx);
            let (bx, bz) = forward(b.yaw);
            let half = (bx * fx + bz * fz).abs() * d.w.slots[i].hl + (bx * fz - bz * fx).abs() * d.w.slots[i].hw;
            let wide = (bx * fz - bz * fx).abs() * d.w.slots[i].hl + (bx * fx + bz * fz).abs() * d.w.slots[i].hw;
            if along > 0.0 && side.abs() < wide + 0.95 {
                let gap = along - half - 2.4 - 1.0;
                let ahead = (b.vx * fx + b.vz * fz).max(0.0);
                want = want.min((ahead * ahead + 2.0 * 7.0 * gap.max(0.0)).sqrt());
            }
        }
        self.v = if want < self.v { (self.v - 9.0 * DT).max(want) } else { (self.v + 5.0 * DT).min(want) };
        if d.walk_to(x, z, self.v) < 0.1 {
            self.k += 1;
        }
        false
    }
}

/// Picks footpaths that lead away from every ground pursuer in sight, and prefers those that wheels cannot use.
pub struct Dodger {
    edge: u32,
}
impl Dodger {
    pub fn new(d: &Driver) -> Dodger {
        let w = &d.w;
        Dodger { edge: w.roads.nearest(&w.nav, d.player.x, d.player.z, 60.0, |e| w.nav.edges[e as usize].flags & ef::WALK != 0).unwrap().0 }
    }
    pub fn step(&mut self, d: &mut Driver, v: f32) {
        let q = d.w.nav.nodes[d.w.nav.edges[self.edge as usize].to as usize];
        if d.walk_to(q.x, q.z, v) > 0.05 {
            return;
        }
        let w = &d.w;
        let foes: Vec<(f32, f32)> = units(d).into_iter().filter(|&i| w.slots[i].role != Role::Flyer).map(|i| (w.curr[i].x, w.curr[i].z)).filter(|p| dist(p.0, p.1, q.x, q.z) < 90.0).collect();
        // The danger of a way is judged a few turns ahead.
        fn look(w: &World, foes: &[(f32, f32)], e: u32, depth: u32) -> f32 {
            let d = w.nav.edges[e as usize];
            let n = w.nav.nodes[d.to as usize];
            let risk: f32 = foes.iter().map(|p| 30.0 / (4.0 + dist(p.0, p.1, n.x, n.z)) * if w.nav.wall_hit(p.0, p.1, n.x, n.z, n.y) { 0.35 } else { 1.0 }).sum();
            let here = -risk + if d.flags & ef::DRIVE == 0 { 0.25 } else { 0.0 } + if d.flags & ef::STAIRS != 0 { 0.4 } else { 0.0 };
            if depth == 0 {
                return here;
            }
            let back = w.roads.walk_rev[e as usize];
            let next = (n.first..n.first + n.count).filter(|&f| f != back && w.nav.edges[f as usize].flags & ef::WALK != 0).map(|f| look(w, foes, f, depth - 1)).fold(f32::MIN, f32::max);
            here + if next == f32::MIN { -4.0 } else { next * 0.9 }
        }
        let back = w.roads.walk_rev[self.edge as usize];
        let best = (q.first..q.first + q.count).filter(|&e| w.nav.edges[e as usize].flags & ef::WALK != 0).max_by(|&a, &b| {
            let s = |e: u32| look(w, &foes, e, 6) - if e == back { 1.5 } else { 0.0 };
            s(a).total_cmp(&s(b))
        });
        self.edge = best.unwrap_or(back);
    }
}

pub fn units(d: &Driver) -> Vec<usize> {
    d.active().filter(|&i| d.w.units[i].on && d.w.units[i].duty != Duty::Return).collect()
}
pub fn warn(d: &mut Driver, level: u32) {
    let p = d.player;
    d.cmd(op::SET_WARNING, level, &[p.x, p.y, p.z]);
}
pub fn describe(d: &Driver) -> String {
    let p = &d.w.pursuit;
    let mut s = format!("{:?} clock {:.1} catch {:.1} player {:.0},{:.0} v {:.1} |", p.team, p.clock, p.capture, d.player.x, d.player.z, d.w.player.speed);
    for i in units(d) {
        let (a, u) = (&d.w.curr[i], &d.w.units[i]);
        s += &format!(" {}:{}{}{} f{} {:.0}m v{:.1} b{}", i, d.w.slots[i].arch, if u.sees { "*" } else { "" }, if u.duty == Duty::Active { String::new() } else { format!("{:?}", u.duty) }, u.field, dist(a.x, a.z, d.player.x, d.player.z), a.speed, a.state & 0xff);
        if std::env::var("COST").is_ok() {
            let g = d.w.router.fields[u.field as usize].goal();
            s += &format!("[{:.0},{:.0} to {:.0},{:.0} cost {:.0} e{} mode {:?} st {:.1}]", a.x, a.z, g.0, g.1, d.w.unit_cost(i, u.field as usize).min(999.0), a.state >> 8, d.w.vehs[i].mode, u.stuck);
        }
    }
    s
}

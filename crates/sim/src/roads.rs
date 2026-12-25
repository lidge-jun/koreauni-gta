//! Everything the simulation derives from the nav file once, at load time.
use crate::math::*;
use crate::nav::{edge_flag as ef, Nav, NONE};
use crate::path::{wheelbase, Axles, Path};

pub const CLASSES: usize = 3;
/// Length and width used to test each road class: two-wheeler, car (the van is the largest), long vehicle.
pub const CLASS_SIZE: [(f32, f32); CLASSES] = [(1.95, 0.75), (5.2, 2.0), (11.0, 2.5)];
/// Averaging window where the road only bends slightly.
pub const PLAIN_WINDOW: [f32; CLASSES] = [2.2, 4.0, 7.0];
const WINDOWS: [[f32; 3]; CLASSES] = [[2.2, 1.6, 1.2], [6.0, 5.0, 4.0], [10.0, 9.0, 8.0]];
const MAX_SWING: [f32; CLASSES] = [0.0, 0.8, 1.5];
/// Sine of the largest steering angle: 60, 45 and 45 degrees.
const MAX_STEER_SIN: [f32; CLASSES] = [0.866, 0.7072, 0.7072];
const KERB_RADIUS: f32 = 4.0;
pub const CORNER_ANGLE: f32 = 0.35;
const MAX_TURN: f32 = 2.45;
const MERGE_LINK: f32 = 8.0;
const MAX_CLUSTER: f32 = 35.0;
const EDGE_CELL: f32 = 24.0;

#[derive(Clone, Copy, Debug)]
pub struct Turn {
    pub next: u32,
    /// Bit per road class that may take it.
    pub mask: u8,
    /// Radians, positive to the left.
    pub angle: f32,
    pub w: [f32; CLASSES],
    pub swing: [f32; CLASSES],
    pub overlap: [f32; CLASSES],
}
/// A pedestrian crossing met while driving along an edge.
#[derive(Clone, Copy, Debug)]
pub struct Cross {
    pub s: f32,
    /// Canonical walk edge: the lower index of the two directions.
    pub walk: u32,
}
#[derive(Clone, Copy, Debug, Default)]
pub struct Cluster {
    pub x: f32,
    pub z: f32,
    pub radius: f32,
}
#[derive(Clone, Debug, Default)]
pub struct Roads {
    pub rev: Vec<u32>,
    pub walk_rev: Vec<u32>,
    pub dir: Vec<(f32, f32)>,
    pub lanes: Vec<u8>,
    pub elevated: Vec<bool>,
    pub open: [Vec<bool>; CLASSES],
    /// Open edges that end at the border of the map. Traffic leaves the world there.
    pub exit: [Vec<bool>; CLASSES],

    /// Drive edges that end at each node.
    pub in_start: Vec<u32>,
    pub ins: Vec<u32>,
    pub turn_start: Vec<u32>,

    pub turns: Vec<Turn>,
    pub cluster: Vec<u32>,
    pub clusters: Vec<Cluster>,
    /// Metres before the end node at which a vehicle waits.
    pub stop_back: Vec<f32>,
    /// Metres past its start node at which an edge has left the junction.

    pub clear: Vec<f32>,
    pub cross_start: Vec<u32>,
    pub crosses: Vec<Cross>,
    pub walk_main: Vec<bool>,
    /// Signal that controls a pedestrian crossing. The file may name it on either end; otherwise the nearest one within 25 m.
    pub walk_signal: Vec<u32>,

    pub drive_edges: Vec<u32>,
    pub walk_edges: Vec<u32>,
    grid: Vec<u32>,
    grid_start: Vec<u32>,
    gx: usize,
    gz: usize,
}

fn find(p: &mut [u32], mut i: u32) -> u32 {
    while p[i as usize] != i {
        p[i as usize] = p[p[i as usize] as usize];
        i = p[i as usize];
    }
    i
}
fn csr<T: Copy>(lists: &[Vec<T>]) -> (Vec<u32>, Vec<T>) {
    let mut start = vec![0];
    let mut all = Vec::new();
    for l in lists {
        all.extend_from_slice(l);
        start.push(all.len() as u32);
    }
    (start, all)
}

impl Roads {
    pub fn build(nav: &Nav) -> Roads {
        let ne = nav.edges.len();
        let drives = |e: usize| nav.edges[e].flags & ef::DRIVE != 0 && nav.edges[e].len > 0.05 && nav.edges[e].from != nav.edges[e].to;
        let walks = |e: usize| nav.edges[e].flags & ef::WALK != 0 && nav.edges[e].len > 0.05;
        let mut r = Roads { rev: vec![NONE; ne], walk_rev: vec![NONE; ne], ..Default::default() };
        for (i, e) in nav.edges.iter().enumerate() {
            let t = nav.nodes[e.to as usize];
            for k in t.first..t.first + t.count {
                if nav.edges[k as usize].to == e.from && k as usize != i {
                    if drives(i) && drives(k as usize) && r.rev[i] == NONE {
                        r.rev[i] = k;
                    }
                    if walks(i) && walks(k as usize) && r.walk_rev[i] == NONE {
                        r.walk_rev[i] = k;
                    }
                }
            }
            let a = nav.nodes[e.from as usize];
            let (dx, dz, _) = unit(t.x - a.x, t.z - a.z);
            r.dir.push((dx, dz));
            let room = if r.rev[i] == NONE { 2.0 * e.hw } else { e.hw };
            r.lanes.push((e.lanes.clamp(1, 4)).min(((room / 2.7) as u32).max(1)) as u8);
            r.elevated.push((0..=4).any(|k| {
                let q = k as f32 / 4.0;
                (lerp(a.y, t.y, q) - nav.height(lerp(a.x, t.x, q), lerp(a.z, t.z, q))).abs() > 1.0
            }));
        }
        r.drive_edges = (0..ne as u32).filter(|&e| drives(e as usize)).collect();
        r.walk_edges = (0..ne as u32).filter(|&e| walks(e as usize)).collect();
        let mut ins: Vec<Vec<u32>> = vec![Vec::new(); nav.nodes.len()];
        for &e in &r.drive_edges {
            ins[nav.edges[e as usize].to as usize].push(e);
        }
        (r.in_start, r.ins) = csr(&ins);
        r.index_edges(nav);

        r.find_clusters(nav);
        r.find_crossings(nav);
        r.find_turns(nav);
        for c in 0..CLASSES {
            r.open[c] = r.largest_loop(nav, c);
            r.add_through_roads(nav, c);
            r.exit[c] = (0..ne).map(|e| r.open[c][e] && !r.turns_of(e as u32).iter().any(|t| t.mask & (1 << c) != 0 && r.open[c][t.next as usize])).collect();
        }

        r.find_walk_main(nav);
        r.walk_signal = nav.edges.iter().map(|e| {
            let (a, b) = (nav.nodes[e.from as usize], nav.nodes[e.to as usize]);
            if e.flags & ef::CROSSING == 0 || e.flags & (ef::PHASE_A | ef::PHASE_B) == 0 {
                return NONE;
            }
            if a.signal != NONE || b.signal != NONE {
                return a.signal.min(b.signal);
            }
            let d = |s: &crate::nav::Signal| dist((a.x + b.x) * 0.5, (a.z + b.z) * 0.5, s.x, s.z);
            let k = (0..nav.signals.len()).min_by(|&i, &j| d(&nav.signals[i]).total_cmp(&d(&nav.signals[j])));
            k.filter(|&k| d(&nav.signals[k]) < 25.0).map_or(NONE, |k| k as u32)
        }).collect();
        r

    }

    /// Height of the driving or walking surface on an edge at a point.
    pub fn surface(&self, nav: &Nav, e: u32, x: f32, z: f32) -> f32 {
        if e == NONE || !self.elevated[e as usize] {
            return nav.height(x, z);
        }
        let d = nav.edges[e as usize];
        let (a, b) = (nav.nodes[d.from as usize], nav.nodes[d.to as usize]);
        let (t, _) = seg_point(x, z, a.x, a.z, b.x, b.z);
        lerp(a.y, b.y, t)
    }
    pub fn turns_of(&self, e: u32) -> &[Turn] {
        &self.turns[self.turn_start[e as usize] as usize..self.turn_start[e as usize + 1] as usize]
    }
    pub fn incoming(&self, node: u32) -> &[u32] {
        &self.ins[self.in_start[node as usize] as usize..self.in_start[node as usize + 1] as usize]
    }
    pub fn turn(&self, e: u32, next: u32) -> Option<&Turn> {
        self.turns_of(e).iter().find(|t| t.next == next)
    }
    pub fn crosses_of(&self, e: u32) -> &[Cross] {
        &self.crosses[self.cross_start[e as usize] as usize..self.cross_start[e as usize + 1] as usize]
    }
    pub fn oneway(&self, e: u32) -> bool {
        self.rev[e as usize] == NONE
    }
    /// Metres to the right of the centre line. Lane 0 is the one farthest from the kerb.
    pub fn lane_offset(&self, nav: &Nav, e: u32, lane: u8) -> f32 {
        let (hw, n) = (nav.edges[e as usize].hw, self.lanes[e as usize] as f32);
        let k = (lane as f32).min(n - 1.0) + 0.5;
        if self.oneway(e) { -hw + 2.0 * hw * k / n } else { hw * k / n }
    }
    /// Space to the left and right of a lane before the kerb. On two-way roads the left side is the oncoming half.
    pub fn lane_room(&self, nav: &Nav, e: u32, lane: u8, half_w: f32) -> (f32, f32) {
        let o = self.lane_offset(nav, e, lane);
        let hw = nav.edges[e as usize].hw;
        ((hw + o - half_w).max(0.0), (hw - o - half_w).max(0.0))
    }

    /// Path points for the join of two edges: lane lines meet at their crossing. A swing moves the approach away from the
    /// inner kerb and still lands on the lane line of the next road, clear of anyone waiting there.
    #[allow(clippy::too_many_arguments)]
    pub fn join(&self, nav: &Nav, e: u32, le: u8, f: u32, lf: u8, swing: f32, out: &mut [(f32, f32); 2]) -> usize {
        let v = nav.nodes[nav.edges[e as usize].to as usize];
        let ((ax, az), (bx, bz)) = (self.dir[e as usize], self.dir[f as usize]);
        let (oe, of) = (self.lane_offset(nav, e, le), self.lane_offset(nav, f, lf));
        let (px, pz) = (v.x - az * oe, v.z + ax * oe);
        let (qx, qz) = (v.x - bz * of, v.z + bx * of);
        let cross = ax * bz - az * bx;
        let dot = ax * bx + az * bz;
        if dot < -0.8 {
            // Not used by open turns, which stop at 140 degrees.
            out[0] = ((px + qx) * 0.5, (pz + qz) * 0.5);
            return 1;
        }

        if cross.abs() < 0.2 {
            out[0] = ((px + qx) * 0.5, (pz + qz) * 0.5);
            return 1;
        }
        let t = (((qx - px) * bz - (qz - pz) * bx) / cross).clamp(-12.0, 12.0);
        let (cx, cz) = (px + ax * t, pz + az * t);
        if swing < 0.05 {
            out[0] = (cx, cz);
            return 1;
        }
        let b0 = (nav.edges[e as usize].len * 0.5).min(12.0);
        let k = swing / cross.abs().max(0.5);
        out[0] = (cx - ax * b0, cz - az * b0);
        out[1] = (cx - bx * k, cz - bz * k);
        2
    }

    fn index_edges(&mut self, nav: &Nav) {
        self.gx = ((nav.nx as f32 * nav.step) / EDGE_CELL).ceil().max(1.0) as usize;
        self.gz = ((nav.nz as f32 * nav.step) / EDGE_CELL).ceil().max(1.0) as usize;
        let mut lists: Vec<Vec<u32>> = vec![Vec::new(); self.gx * self.gz];
        for &e in self.drive_edges.iter().chain(self.walk_edges.iter().filter(|&&e| nav.edges[e as usize].flags & ef::DRIVE == 0)) {
            let d = nav.edges[e as usize];
            let (a, b) = (nav.nodes[d.from as usize], nav.nodes[d.to as usize]);
            let (x0, z0) = self.edge_cell(nav, a.x.min(b.x), a.z.min(b.z));
            let (x1, z1) = self.edge_cell(nav, a.x.max(b.x), a.z.max(b.z));
            for j in z0..=z1 {
                for i in x0..=x1 {
                    lists[j * self.gx + i].push(e);
                }
            }
        }
        (self.grid_start, self.grid) = csr(&lists);
    }
    fn edge_cell(&self, nav: &Nav, x: f32, z: f32) -> (usize, usize) {
        (
            ((x - nav.x0) / EDGE_CELL).floor().clamp(0.0, (self.gx - 1) as f32) as usize,
            ((z - nav.z0) / EDGE_CELL).floor().clamp(0.0, (self.gz - 1) as f32) as usize,
        )
    }
    /// Visits every edge near a point. An edge may be visited more than once.
    pub fn edges_near(&self, nav: &Nav, x: f32, z: f32, r: f32, mut f: impl FnMut(u32)) {
        let (x0, z0) = self.edge_cell(nav, x - r, z - r);
        let (x1, z1) = self.edge_cell(nav, x + r, z + r);
        for j in z0..=z1 {
            for i in x0..=x1 {
                let c = j * self.gx + i;
                for &e in &self.grid[self.grid_start[c] as usize..self.grid_start[c + 1] as usize] {
                    f(e);
                }
            }
        }
    }
    /// Nearest edge accepted by the filter: edge, position along it 0..1, distance.
    pub fn nearest(&self, nav: &Nav, x: f32, z: f32, max: f32, mut ok: impl FnMut(u32) -> bool) -> Option<(u32, f32, f32)> {
        let mut best: Option<(u32, f32, f32)> = None;
        self.edges_near(nav, x, z, max, |e| {
            let d = nav.edges[e as usize];
            let (a, b) = (nav.nodes[d.from as usize], nav.nodes[d.to as usize]);
            let (t, d2) = seg_point(x, z, a.x, a.z, b.x, b.z);
            let limit = best.map_or(max * max, |q| q.2);
            if (d2 < limit || (d2 == limit && best.is_some_and(|q| e < q.0))) && ok(e) {
                best = Some((e, t, d2));
            }
        });
        best.map(|(e, t, d2)| (e, t, d2.sqrt()))
    }

    fn find_clusters(&mut self, nav: &Nav) {
        let nn = nav.nodes.len();
        let mut near: Vec<Vec<(u32, f32)>> = vec![Vec::new(); nn];
        for &e in &self.drive_edges {
            let d = nav.edges[e as usize];
            for (a, b) in [(d.from, d.to), (d.to, d.from)] {
                if !near[a as usize].iter().any(|q| q.0 == b) {
                    near[a as usize].push((b, d.len));
                }
            }
        }
        let junction: Vec<bool> = near.iter().map(|l| l.len() >= 3).collect();
        let mut parent: Vec<u32> = (0..nn as u32).collect();
        let mut bounds: Vec<[f32; 4]> = nav.nodes.iter().map(|n| [n.x, n.z, n.x, n.z]).collect();
        for a in 0..nn {
            if !junction[a] {
                continue;
            }
            for &(first, l0) in &near[a] {
                let (mut prev, mut at, mut l) = (a as u32, first, l0);
                let mut chain = vec![];
                while l < MERGE_LINK && !junction[at as usize] && near[at as usize].len() == 2 {
                    chain.push(at);
                    let q = near[at as usize].iter().find(|q| q.0 != prev);
                    let Some(&(n, d)) = q else { break };
                    prev = at;
                    at = n;
                    l += d;
                }
                if l >= MERGE_LINK || !junction[at as usize] {
                    continue;
                }
                let (p, q) = (find(&mut parent, a as u32), find(&mut parent, at));
                if p == q {
                    continue;
                }
                let (u, v) = (bounds[p as usize], bounds[q as usize]);
                let b = [u[0].min(v[0]), u[1].min(v[1]), u[2].max(v[2]), u[3].max(v[3])];
                if dist(b[0], b[1], b[2], b[3]) > MAX_CLUSTER {
                    continue;
                }
                parent[q as usize] = p;
                bounds[p as usize] = b;
                for c in chain {
                    parent[c as usize] = p;
                }
            }
        }
        self.cluster = vec![NONE; nn];
        let mut ids = vec![NONE; nn];
        for a in 0..nn as u32 {
            let p = find(&mut parent, a);
            if !junction[a as usize] && (p == a || !junction[p as usize]) {
                continue;
            }
            if ids[p as usize] == NONE {
                ids[p as usize] = self.clusters.len() as u32;
                let b = bounds[p as usize];
                self.clusters.push(Cluster { x: (b[0] + b[2]) * 0.5, z: (b[1] + b[3]) * 0.5, radius: dist(b[0], b[1], b[2], b[3]) * 0.5 });
            }
            self.cluster[a as usize] = ids[p as usize];
        }
        self.stop_back = vec![0.0; nav.edges.len()];
        self.clear = vec![0.0; nav.edges.len()];
        let mut touching: Vec<Vec<u32>> = vec![Vec::new(); nn];
        for &e in &self.drive_edges {
            touching[nav.edges[e as usize].from as usize].push(e);
            touching[nav.edges[e as usize].to as usize].push(e);
        }
        for &e in &self.drive_edges {
            let v = nav.edges[e as usize].to as usize;
            if self.cluster[v] == NONE {
                continue;
            }
            let (ax, az) = self.dir[e as usize];
            let mut back: f32 = 1.5;
            for &g in &touching[v] {
                let (bx, bz) = self.dir[g as usize];
                if (ax * bz - az * bx).abs() > 0.4 {
                    back = back.max(nav.edges[g as usize].hw + 1.0);
                }
            }
            // At a slanted junction the crossing road reaches further down this one: both front corners must stay out of it.
            let far = self.lanes[e as usize] - 1;
            let sides = [self.lane_offset(nav, e, 0) - 1.0, self.lane_offset(nav, e, far) + 1.0];
            let clear = |b: f32| {
                touching[v].iter().all(|&g| {
                    let (mut bx, mut bz) = self.dir[g as usize];
                    if nav.edges[g as usize].to as usize == v {
                        (bx, bz) = (-bx, -bz);
                    }
                    let (cross, dot) = (ax * bz - az * bx, ax * bx + az * bz);
                    // Straight on, or this road itself.
                    if cross.abs() < 0.3 && (dot > 0.0 || g == e || g == self.rev[e as usize]) {
                        return true;
                    }
                    sides.iter().all(|o| {
                        let (x, z) = (-ax * b - az * o, -az * b + ax * o);
                        x * bx + z * bz < 0.0 || (x * bz - z * bx).abs() > nav.edges[g as usize].hw + 0.4
                    })
                })
            };
            while back < 16.0 && !clear(back + 2.2) {
                back += 0.5;
            }
            // The stop line lies behind the zebra crossing, which leaves turning vehicles the width of the junction.
            // In narrow streets they also need part of the oncoming lane.
            self.stop_back[e as usize] = back + 2.2 + ((3.2 - nav.edges[e as usize].hw) * 1.6).max(0.0);
        }
        for &f in &self.drive_edges {
            let v = nav.edges[f as usize].from as usize;
            let (ax, az) = self.dir[f as usize];
            let wide = touching[v].iter().filter(|&&g| (ax * self.dir[g as usize].1 - az * self.dir[g as usize].0).abs() > 0.4).map(|&g| nav.edges[g as usize].hw);
            self.clear[f as usize] = wide.fold(0.5, f32::max) + 1.0;
        }

    }

    fn find_crossings(&mut self, nav: &Nav) {
        let mut lists: Vec<Vec<Cross>> = vec![Vec::new(); nav.edges.len()];
        for &w in &self.walk_edges {
            let d = nav.edges[w as usize];
            if d.flags & ef::CROSSING == 0 || self.walk_rev[w as usize] < w {
                continue;
            }
            let (a, b) = (nav.nodes[d.from as usize], nav.nodes[d.to as usize]);
            self.edges_near(nav, (a.x + b.x) * 0.5, (a.z + b.z) * 0.5, d.len * 0.5 + 1.0, |e| {
                let g = nav.edges[e as usize];
                if g.flags & ef::DRIVE == 0 || lists[e as usize].iter().any(|c| c.walk == w) {
                    return;
                }
                let (p, q) = (nav.nodes[g.from as usize], nav.nodes[g.to as usize]);
                if let Some((t, _)) = seg_cross(p.x, p.z, q.x, q.z, a.x, a.z, b.x, b.z) {
                    lists[e as usize].push(Cross { s: t * g.len, walk: w });
                }
            });
        }
        for l in &mut lists {
            l.sort_by(|a, b| a.s.total_cmp(&b.s).then(a.walk.cmp(&b.walk)));
        }
        (self.cross_start, self.crosses) = csr(&lists);
    }

    /// Bit mask of classes that fit along an edge.
    fn edge_mask(&self, nav: &Nav, e: u32) -> u8 {
        let d = nav.edges[e as usize];
        let two = !self.oneway(e);
        let width = 2.0 * d.hw;
        let mut m = 1u8;
        if (two && width >= 4.4) || (!two && width >= 2.6) {
            m |= 2;
        }
        if (two && width >= 6.4) || (!two && width >= 3.4) {
            m |= 4;
        }
        let (a, b) = (nav.nodes[d.from as usize], nav.nodes[d.to as usize]);
        let (dx, dz) = self.dir[e as usize];
        let n = (d.len / 3.0).ceil() as i32;
        for lane in 0..self.lanes[e as usize] {
            let o = self.lane_offset(nav, e, lane);
            for k in 0..=n {
                let t = k as f32 / n as f32;
                let (x, z) = (lerp(a.x, b.x, t) - dz * o, lerp(a.z, b.z, t) + dx * o);
                let y = self.surface(nav, e, x, z);
                let free = nav.wall_distance(x, z, y, 1.6);
                for (c, size) in CLASS_SIZE.iter().enumerate() {
                    if free < size.1 * 0.5 + 0.1 || nav.inside_building(x, z, y) {
                        m &= !(1 << c);
                    }
                }
            }
        }
        m
    }

    fn find_turns(&mut self, nav: &Nav) {
        let masks: Vec<u8> = (0..nav.edges.len() as u32).map(|e| if nav.edges[e as usize].flags & ef::DRIVE != 0 && nav.edges[e as usize].len > 0.05 { self.edge_mask(nav, e) } else { 0 }).collect();
        let mut lists: Vec<Vec<Turn>> = vec![Vec::new(); nav.edges.len()];
        for &e in &self.drive_edges {
            let v = nav.nodes[nav.edges[e as usize].to as usize];
            for f in v.first..v.first + v.count {
                if nav.edges[f as usize].flags & ef::DRIVE == 0 || nav.edges[f as usize].len <= 0.05 || f == self.rev[e as usize] {
                    continue;
                }
                let ((ax, az), (bx, bz)) = (self.dir[e as usize], self.dir[f as usize]);
                let angle = wrap(yaw_of(bx, bz) - yaw_of(ax, az));
                if angle.abs() > MAX_TURN {
                    continue;
                }
                let mut t = Turn { next: f, mask: masks[e as usize] & masks[f as usize], angle, w: PLAIN_WINDOW, swing: [0.0; CLASSES], overlap: [0.0; CLASSES] };
                if angle.abs() > CORNER_ANGLE {
                    for c in 0..CLASSES {
                        if t.mask & (1 << c) != 0 && !self.fit_corner(nav, e, f, c, &mut t) {
                            t.mask &= !(1 << c);
                        }
                    }
                }
                lists[e as usize].push(t);
            }
        }
        self.clear_waiting_lanes(nav, &mut lists);
        (self.turn_start, self.turns) = csr(&lists);
    }

    /// A turning vehicle sweeps through part of the lane in which others wait to enter the junction. Their stop line moves
    /// back behind that area. When it would have to move too far, the turn is closed to that class.
    fn clear_waiting_lanes(&mut self, nav: &Nav, lists: &mut [Vec<Turn>]) {
        const FARTHEST: f32 = 13.0;
        for &e in &self.drive_edges {
            for t in &mut lists[e as usize] {
                let f = t.next;
                let r = self.rev[f as usize];
                if t.angle.abs() < CORNER_ANGLE || r == NONE {
                    continue;
                }
                let v = nav.nodes[nav.edges[f as usize].from as usize];
                let (ux, uz) = self.dir[f as usize];
                let (le, lf) = self.corner_lanes(e, f, t.angle);
                // Waiting cars, measured to the right of f. The oncoming lanes lie on the left.
                let inner = -self.lane_offset(nav, r, 0) + 1.0;
                for c in 0..CLASSES {
                    if t.mask & (1 << c) == 0 {
                        continue;
                    }
                    let (l, w) = CLASS_SIZE[c];
                    let mut reach = 0.0f32;
                    self.drive_corner(nav, e, le, f, lf, t.w[c], t.swing[c], l, w, |x, z, dx, dz| {
                        for a in [-1.0, -0.5, 0.0, 0.5, 1.0] {
                            for o in [-0.5, 0.5] {
                                let (px, pz) = (x + dx * l * 0.5 * a - dz * w * o - v.x, z + dz * l * 0.5 * a + dx * w * o - v.z);
                                let (along, side) = (px * ux + pz * uz, -px * uz + pz * ux);
                                if side < inner && side > -nav.edges[f as usize].hw && along > 0.0 {
                                    reach = reach.max(along);
                                }
                            }
                        }
                        true
                    });
                    // At a bend nobody waits behind a line, so long vehicles may not reach into the oncoming lane at all.
                    let bend = self.cluster[nav.edges[f as usize].from as usize] == NONE;
                    if reach + 0.6 > FARTHEST || (bend && c == 2 && reach > 0.5) {
                        t.mask &= !(1 << c);
                    } else {
                        self.stop_back[r as usize] = self.stop_back[r as usize].max(reach + 0.6);
                    }
                }
            }
        }
    }

    pub fn corner_lanes(&self, e: u32, f: u32, angle: f32) -> (u8, u8) {
        if angle > 0.0 { (0, 0) } else { (self.lanes[e as usize] - 1, self.lanes[f as usize] - 1) }
    }

    /// Picks window and swing for one corner by driving it. False when no choice clears the walls and the steering limit.
    fn fit_corner(&self, nav: &Nav, e: u32, f: u32, class: usize, t: &mut Turn) -> bool {
        let (length, width) = CLASS_SIZE[class];
        let (le, lf) = self.corner_lanes(e, f, t.angle);
        let room = |edge: u32, lane: u8| {
            let (l, r) = self.lane_room(nav, edge, lane, width * 0.5);
            if t.angle > 0.0 { r } else { l }
        };
        let swing = MAX_SWING[class].min(room(e, le)).min(room(f, lf));
        let mut tried = [(f32::MAX, 0.0f32, 0.0f32); 6];
        for (k, q) in tried.iter_mut().enumerate() {
            let (w, s) = (WINDOWS[class][k % 3], if k < 3 { 0.0 } else { swing });
            if k >= 3 && swing < 0.1 {
                continue;
            }
            let (over, steer) = self.drive_corner(nav, e, le, f, lf, w, s, length, width, |_, _, _, _| true);
            if steer <= MAX_STEER_SIN[class] {
                *q = (over + 0.02 * k as f32, w, s);
            }
        }
        tried.sort_by(|a, b| a.0.total_cmp(&b.0));
        for q in tried {
            if q.0 == f32::MAX {
                return false;
            }
            let mut clear = true;
            let (over, _) = self.drive_corner(nav, e, le, f, lf, q.1, q.2, length, width, |x, z, dx, dz| {
                for l in [length * 0.5 - width * 0.5, 0.0, width * 0.5 - length * 0.5] {
                    let (x, z) = (x + dx * l, z + dz * l);
                    clear &= nav.wall_distance(x, z, nav.height(x, z), width * 0.5 + 0.1) >= width * 0.5 + 0.05;
                }
                clear
            });
            // Long vehicles use only corners that they can take without mounting the pavement.
            if clear && !(class == 2 && over > 1.0) {
                (t.w[class], t.swing[class], t.overlap[class]) = (q.1, q.2, over);
                return true;
            }
        }
        false
    }

    /// Drives one corner with the real path code. Returns pavement overlap and the sine of the largest steering angle.
    /// at receives the centre and the heading at every step; returning false stops the run.
    #[allow(clippy::too_many_arguments)]
    pub fn drive_corner(&self, nav: &Nav, e: u32, le: u8, f: u32, lf: u8, w: f32, swing: f32, length: f32, width: f32, mut at: impl FnMut(f32, f32, f32, f32) -> bool) -> (f32, f32) {
        let mut j = [(0.0, 0.0); 2];
        let n = self.join(nav, e, le, f, lf, swing, &mut j);
        let ((ax, az), (bx, bz)) = (self.dir[e as usize], self.dir[f as usize]);
        let run = 12.0 + length;
        let mut p = Path::default();
        let (first, last) = (j[n - 1], j[n - 1]);

        // Lead-in and lead-out run along the lanes, so the swing starts from the lane line.
        let v = nav.nodes[nav.edges[e as usize].to as usize];
        let (oe, of) = (self.lane_offset(nav, e, le), self.lane_offset(nav, f, lf));
        let along = |p: (f32, f32), dx: f32, dz: f32| (p.0 - v.x) * dx + (p.1 - v.z) * dz;
        let (s0, s1) = (along(first, ax, az) - run, along(last, bx, bz) + run);
        p.push(v.x + ax * s0 - az * oe, v.z + az * s0 + ax * oe, PLAIN_WINDOW[0], e);
        for q in &j[..n] {
            p.push(q.0, q.1, w, e);
        }
        p.push(v.x + bx * s1 - bz * of, v.z + bz * s1 + bx * of, PLAIN_WINDOW[0], f);
        let base = wheelbase(length);
        let (x, z) = p.eval(0.0);
        let mut a = Axles::place(x - ax * base * 0.5, z - az * base * 0.5, yaw_of(ax, az), base);
        let (mut over, mut steer) = (0.0f32, 0.0f32);
        let (he, hf) = (nav.edges[e as usize].hw, nav.edges[f as usize].hw);
        let mut s = 0.0;
        let mut yaw = a.yaw();
        while s < p.end() - 0.5 {
            s += 0.5;
            let (x, z) = p.eval(s);
            let moved = dist(x, z, a.fx, a.fz);
            a.drive(x, z, base);
            let y2 = a.yaw();
            if moved > 0.1 {
                steer = steer.max(base * wrap(y2 - yaw).abs() / moved);
            }
            yaw = y2;
            let ((cx, cz), (dx, dz)) = (a.centre(), forward(yaw));
            let (hl, hw) = (length * 0.5, width * 0.5);
            for (l, o) in [(hl, hw), (hl, -hw), (0.0, hw), (0.0, -hw), (-hl, hw), (-hl, -hw)] {
                let (qx, qz) = (cx + dx * l - dz * o - v.x, cz + dz * l + dx * o - v.z);
                let side = |ux: f32, uz: f32, behind: bool, h: f32| {
                    let along = if behind { -(qx * ux + qz * uz) } else { qx * ux + qz * uz };
                    let off = (qx * uz - qz * ux).abs();
                    if along >= 0.0 { off - h } else { len(along, off) - h }
                };
                let (u, v) = (side(ax, az, true, he), side(bx, bz, false, hf));
                let d = if u > 0.0 && v > 0.0 && u < KERB_RADIUS && v < KERB_RADIUS {
                    KERB_RADIUS - len(KERB_RADIUS - u, KERB_RADIUS - v)
                } else {
                    u.min(v)
                };
                over = over.max(d);
            }
            if !at(cx, cz, dx, dz) {
                return (over, steer);
            }
        }
        (over, steer)
    }

    /// Main roads run off the map. Everything on a way from the border or the loop to the border or the loop is open too.
    fn add_through_roads(&mut self, nav: &Nav, class: usize) {
        const RIM: f32 = 50.0;
        let bit = 1u8 << class;
        let (x1, z1) = (nav.x0 + (nav.nx - 1) as f32 * nav.step, nav.z0 + (nav.nz - 1) as f32 * nav.step);
        let rim = |n: u32| {
            let q = nav.nodes[n as usize];
            (q.x - nav.x0).min(x1 - q.x).min(q.z - nav.z0).min(z1 - q.z) < RIM
        };
        let ahead = |e: u32| -> Vec<u32> { self.turns_of(e).iter().filter(|t| t.mask & bit != 0).map(|t| t.next).collect() };
        let behind = |e: u32| -> Vec<u32> { self.incoming(nav.edges[e as usize].from).iter().copied().filter(|&q| self.turn(q, e).is_some_and(|t| t.mask & bit != 0)).collect() };

        let spread = |start: &dyn Fn(u32) -> bool, forward: bool| {
            let mut seen = self.open[class].clone();
            let mut list: Vec<u32> = self.drive_edges.iter().copied().filter(|&e| seen[e as usize] || start(e)).collect();
            list.iter().for_each(|&e| seen[e as usize] = true);
            while let Some(e) = list.pop() {
                for f in if forward { ahead(e) } else { behind(e) } {
                    if !seen[f as usize] {
                        seen[f as usize] = true;
                        list.push(f);
                    }
                }
            }
            seen
        };
        let from = spread(&|e| rim(nav.edges[e as usize].from) && behind(e).is_empty() && !ahead(e).is_empty(), true);
        let to = spread(&|e| rim(nav.edges[e as usize].to) && ahead(e).is_empty() && !behind(e).is_empty(), false);
        self.open[class] = from.iter().zip(&to).map(|(a, b)| *a && *b).collect();
    }

    /// Edges of the largest set in which every edge can reach every other one, so vehicles never run into a dead end.
    fn largest_loop(&self, nav: &Nav, class: usize) -> Vec<bool> {
        let n = nav.edges.len();
        let bit = 1u8 << class;
        let (mut index, mut low, mut on) = (vec![NONE; n], vec![0u32; n], vec![false; n]);
        let mut comp = vec![NONE; n];
        let (mut stack, mut calls): (Vec<u32>, Vec<(u32, u32)>) = (vec![], vec![]);
        let (mut next, mut comps) = (0u32, 0u32);
        let mut size: Vec<f32> = vec![];
        for &root in &self.drive_edges {
            if index[root as usize] != NONE {
                continue;
            }
            calls.push((root, 0));
            while let Some(&mut (v, ref mut k)) = calls.last_mut() {
                let vi = v as usize;
                if *k == 0 {
                    index[vi] = next;
                    low[vi] = next;
                    next += 1;
                    stack.push(v);
                    on[vi] = true;
                }
                let ts = self.turns_of(v);
                let mut child = None;
                while (*k as usize) < ts.len() {
                    let t = ts[*k as usize];
                    *k += 1;
                    if t.mask & bit == 0 {
                        continue;
                    }
                    if index[t.next as usize] == NONE {
                        child = Some(t.next);
                        break;
                    }
                    if on[t.next as usize] {
                        low[vi] = low[vi].min(index[t.next as usize]);
                    }
                }
                if *k == 0 {
                    *k = 1;
                }
                if let Some(c) = child {
                    calls.push((c, 0));
                    continue;
                }
                calls.pop();
                if let Some(&(p, _)) = calls.last() {
                    low[p as usize] = low[p as usize].min(low[vi]);
                }
                if low[vi] == index[vi] {
                    let mut total = 0.0;
                    let mut members = 0;
                    loop {
                        let w = stack.pop().unwrap();
                        on[w as usize] = false;
                        comp[w as usize] = comps;
                        total += nav.edges[w as usize].len;
                        members += 1;
                        if w == v {
                            break;
                        }
                    }
                    size.push(if members > 1 { total } else { 0.0 });
                    comps += 1;
                }
            }
        }
        let best = (0..size.len()).fold(0, |b, i| if size[i] > size[b] { i } else { b });
        comp.iter().map(|&c| c != NONE && size[c as usize] > 0.0 && c as usize == best).collect()
    }

    fn find_walk_main(&mut self, nav: &Nav) {
        let nn = nav.nodes.len();
        let mut p: Vec<u32> = (0..nn as u32).collect();
        for &e in &self.walk_edges {
            let d = nav.edges[e as usize];
            let (a, b) = (find(&mut p, d.from), find(&mut p, d.to));
            p[a.max(b) as usize] = a.min(b);
        }
        let mut size = vec![0u32; nn];
        for i in 0..nn as u32 {
            size[find(&mut p, i) as usize] += 1;
        }
        let best = (0..nn).fold(0, |b, i| if size[i] > size[b] { i } else { b }) as u32;
        self.walk_main = (0..nn as u32).map(|i| find(&mut p, i) == best && size[best as usize] > 1).collect();
    }
}

//! Synthetic town and nav.bin writer for tests, benchmarks and traces.
use crate::math::*;
use crate::nav::{edge_flag as ef, node_flag as nf, Edge, Node, Signal, Wall, MAGIC, NONE, VERSION};
use crate::rng::Rng;

/// Collects nodes, edges and walls and writes them in the documented layout.
#[derive(Clone, Default)]
pub struct NavBuilder {
    pub nodes: Vec<Node>,
    pub edges: Vec<Edge>,
    pub walls: Vec<Wall>,
    pub signals: Vec<Signal>,
    pub outlines: Vec<Vec<(f32, f32)>>,
}
#[allow(clippy::too_many_arguments)]
impl NavBuilder {
    pub fn node(&mut self, x: f32, y: f32, z: f32) -> u32 {
        self.nodes.push(Node { x, y, z, flags: 0, signal: NONE, first: 0, count: 0, component: 0 });
        self.nodes.len() as u32 - 1
    }
    pub fn edge(&mut self, from: u32, to: u32, hw: f32, limit: f32, lanes: u32, flags: u32, road: u32) {
        let (a, b) = (self.nodes[from as usize], self.nodes[to as usize]);
        self.edges.push(Edge { from, to, len: dist(a.x, a.z, b.x, b.z), hw, limit, flags, lanes, road });
        let f = if flags & ef::DRIVE != 0 { nf::DRIVE } else { 0 } | if flags & ef::WALK != 0 { nf::WALK } else { 0 };
        self.nodes[from as usize].flags |= f;
        self.nodes[to as usize].flags |= f;
    }
    pub fn both(&mut self, a: u32, b: u32, hw: f32, limit: f32, lanes: u32, flags: u32, road: u32) {
        self.edge(a, b, hw, limit, lanes, flags, road);
        self.edge(b, a, hw, limit, lanes, flags, road);
    }
    pub fn walk(&mut self, a: u32, b: u32, hw: f32, flags: u32) {
        self.both(a, b, hw, 1.4, 0, ef::WALK | flags, 0);
    }
    /// Adds a building outline.
    pub fn outline(&mut self, p: &[(f32, f32)], bottom: f32, top: f32) {
        for i in 0..p.len() {
            let (a, b) = (p[i], p[(i + 1) % p.len()]);
            self.walls.push(Wall { ax: a.0, az: a.1, bx: b.0, bz: b.1, bottom, top });
        }
        self.outlines.push(p.to_vec());
    }
    pub fn rect(&mut self, x0: f32, z0: f32, x1: f32, z1: f32, bottom: f32, top: f32) {
        self.outline(&[(x0, z0), (x1, z0), (x1, z1), (x0, z1)], bottom, top);
    }
    /// Straight road cut into pieces of about 20 m. Returns every node including both ends.
    pub fn road(&mut self, a: u32, b: u32, hw: f32, limit: f32, lanes: u32, two_way: bool, road: u32, h: &dyn Fn(f32, f32) -> f32) -> Vec<u32> {
        let (p, q) = (self.nodes[a as usize], self.nodes[b as usize]);
        let n = (dist(p.x, p.z, q.x, q.z) / 20.0).round().max(1.0) as u32;
        let mut list = vec![a];
        for k in 1..n {
            let t = k as f32 / n as f32;
            let (x, z) = (lerp(p.x, q.x, t), lerp(p.z, q.z, t));
            list.push(self.node(x, h(x, z), z));
        }
        list.push(b);
        for w in list.clone().windows(2) {
            if two_way {
                self.both(w[0], w[1], hw, limit, lanes, ef::DRIVE, road);
            } else {
                self.edge(w[0], w[1], hw, limit, lanes, ef::DRIVE, road);
            }
        }
        list
    }

    pub fn to_bytes(&self, margin: f32, height: &dyn Fn(f32, f32) -> f32) -> Vec<u8> {
        const STEP: f32 = 4.0;
        const CELL: f32 = 16.0;
        let mut nodes = self.nodes.clone();
        let mut edges = self.edges.clone();
        edges.sort_by_key(|e| e.from);
        let mut at = 0;
        for (i, n) in nodes.iter_mut().enumerate() {
            n.first = at;
            n.count = edges.iter().skip(at as usize).take_while(|e| e.from == i as u32).count() as u32;
            at += n.count;
            if n.signal != NONE {
                n.flags |= nf::SIGNAL;
            }
        }
        let fold = |f: fn(f32, f32) -> f32, g: fn(&Node) -> f32, s: f32| nodes.iter().map(g).fold(s, f);
        let (x0, z0) = (fold(f32::min, |n| n.x, f32::MAX) - margin, fold(f32::min, |n| n.z, f32::MAX) - margin);
        let (x1, z1) = (fold(f32::max, |n| n.x, f32::MIN) + margin, fold(f32::max, |n| n.z, f32::MIN) + margin);
        let (nx, nz) = (((x1 - x0) / STEP).ceil() as usize + 1, ((z1 - z0) / STEP).ceil() as usize + 1);
        let (cx, cz) = (((x1 - x0) / CELL).ceil() as usize + 1, ((z1 - z0) / CELL).ceil() as usize + 1);
        let mut cells = vec![Vec::new(); cx * cz];
        for (k, w) in self.walls.iter().enumerate() {
            let c = |v: f32, o: f32, n: usize| (((v - o) / CELL).floor().max(0.0) as usize).min(n - 1);
            for j in c(w.az.min(w.bz), z0, cz)..=c(w.az.max(w.bz), z0, cz) {
                for i in c(w.ax.min(w.bx), x0, cx)..=c(w.ax.max(w.bx), x0, cx) {
                    cells[j * cx + i].push(k as u32);
                }
            }
        }
        let mut o: Vec<u32> = vec![MAGIC, VERSION, nodes.len() as u32, edges.len() as u32, self.walls.len() as u32];
        o.push(cells.iter().map(|c| c.len() as u32).sum());
        o.extend([nx as u32, nz as u32, cx as u32, cz as u32, self.signals.len() as u32, 0]);
        o.extend([x0, z0, STEP, CELL].map(f32::to_bits));
        o.extend([0; 8]);
        for n in &nodes {
            o.extend([n.x.to_bits(), n.y.to_bits(), n.z.to_bits(), n.flags, n.signal, n.first, n.count, n.component]);
        }
        for e in &edges {
            o.extend([e.from, e.to, e.len.to_bits(), e.hw.to_bits(), e.limit.to_bits(), e.flags, e.lanes, e.road]);
        }
        for w in &self.walls {
            o.extend([w.ax, w.az, w.bx, w.bz, w.bottom, w.top].map(f32::to_bits));
        }
        let mut s = 0;
        o.push(0);
        for c in &cells {
            s += c.len() as u32;
            o.push(s);
        }
        for c in &cells {
            o.extend(c);
        }
        for j in 0..nz {
            for i in 0..nx {
                o.push(height(x0 + i as f32 * STEP, z0 + j as f32 * STEP).to_bits());
            }
        }
        for g in &self.signals {
            o.extend([g.x.to_bits(), g.z.to_bits(), g.cycle, g.offset]);
        }
        o.iter().flat_map(|w| w.to_le_bytes()).collect()
    }
}

#[derive(Clone, Copy)]
struct Street {
    hw: f32,
    lanes: u32,
    /// 0 two-way, 1 towards growing coordinate, -1 the other way.
    way: i32,
    limit: f32,
}
const fn st(hw: f32, lanes: u32, way: i32, limit: f32) -> Street {
    Street { hw, lanes, way, limit }
}
const X_STREETS: [Street; 8] =
    [st(3.5, 1, 0, 11.0), st(3.0, 1, 0, 8.3), st(2.1, 1, -1, 5.6), st(7.0, 2, 0, 13.9), st(2.25, 1, 0, 6.9), st(2.1, 1, 1, 5.6), st(3.0, 1, 0, 8.3), st(3.5, 1, 0, 11.0)];
const Z_STREETS: [Street; 8] =
    [st(3.5, 1, 0, 11.0), st(2.25, 1, 0, 6.9), st(3.0, 1, 0, 8.3), st(7.0, 2, 0, 13.9), st(2.1, 1, 1, 5.6), st(3.5, 1, 0, 11.0), st(2.1, 1, -1, 5.6), st(3.5, 1, 0, 11.0)];
const SIGNALS: [(usize, usize); 7] = [(3, 3), (3, 0), (3, 5), (3, 2), (0, 3), (1, 3), (6, 3)];

/// Named spots for the tests.
#[derive(Clone, Debug, Default)]
pub struct Spots {
    pub xs: Vec<f32>,
    pub zs: Vec<f32>,
    pub covered: (f32, f32),
    pub underpass: (f32, f32),
    pub underpass_y: f32,
    pub hill: (f32, f32),
    pub bridge: (f32, f32),
    pub dead_end: (f32, f32),
    pub blocked_road: (f32, f32),
    pub stair: (f32, f32),
}
pub struct Town {
    pub build: NavBuilder,
    pub spots: Spots,
}

impl Town {
    pub fn new(seed: u32) -> Town {
        let mut rng = Rng::new(seed, 77);
        let line = |rng: &mut Rng| {
            let mut v = vec![0.0f32];
            for _ in 0..7 {
                v.push(v[v.len() - 1] + (rng.range(70.0, 95.0) * 2.0).round() * 0.5);
            }
            let half = (v[7] * 0.5).round();
            v.iter().map(|q| q - half).collect::<Vec<f32>>()
        };
        let (xs, zs) = (line(&mut rng), line(&mut rng));
        let mut s = Spots { xs: xs.clone(), zs: zs.clone(), ..Default::default() };
        s.hill = ((xs[1] + xs[2]) * 0.5, (zs[1] + zs[2]) * 0.5);
        s.bridge = (xs[7], (zs[5] + zs[6]) * 0.5);
        let h = Self::height_fn(&s);
        let top = s.hill;
        let flat = |x: f32, z: f32| Self::hill(top, x, z);
        let mut b = NavBuilder::default();

        // Streets
        let mut inter = [[0u32; 8]; 8];
        for (i, row) in inter.iter_mut().enumerate() {
            for (j, n) in row.iter_mut().enumerate() {
                *n = b.node(xs[i], flat(xs[i], zs[j]), zs[j]);
            }
        }
        for (k, &(i, j)) in SIGNALS.iter().enumerate() {
            b.signals.push(Signal { x: xs[i], z: zs[j], cycle: 40, offset: (k as u32 * 11) % 40 });
            b.nodes[inter[i][j] as usize].signal = k as u32;
        }
        let mut lines: Vec<Vec<u32>> = vec![];
        for i in 0..8 {
            for j in 0..7 {
                let t = X_STREETS[i];
                let (p, q) = if t.way < 0 { (inter[i][j + 1], inter[i][j]) } else { (inter[i][j], inter[i][j + 1]) };
                lines.push(b.road(p, q, t.hw, t.limit, t.lanes, t.way == 0, i as u32, &flat));
            }
        }
        for j in 0..8 {
            for i in 0..7 {
                let t = Z_STREETS[j];
                let (p, q) = if t.way < 0 { (inter[i + 1][j], inter[i][j]) } else { (inter[i][j], inter[i + 1][j]) };
                lines.push(b.road(p, q, t.hw, t.limit, t.lanes, t.way == 0, 8 + j as u32, &flat));
            }
        }
        for e in &mut b.edges {
            if b.nodes[e.to as usize].signal != NONE {
                let (p, q) = (b.nodes[e.from as usize], b.nodes[e.to as usize]);
                e.flags |= if (p.x - q.x).abs() < (p.z - q.z).abs() { ef::PHASE_A } else { ef::PHASE_B };
            }
        }
        // A dead end to the west and a road that runs into a building.
        let mid = lines[1][1];
        let m = b.nodes[mid as usize];
        let end = b.node(m.x - 40.0, flat(m.x - 40.0, m.z), m.z);
        b.road(mid, end, 2.25, 5.6, 1, true, 20, &flat);
        s.dead_end = (m.x - 40.0, m.z);
        let (top, bottom) = (lines[56 + 7 + 5][1], lines[56 + 2 * 7 + 5][1]);
        let (p, q) = (b.nodes[top as usize], b.nodes[bottom as usize]);
        b.road(top, bottom, 2.25, 5.6, 1, true, 21, &flat);
        s.blocked_road = ((p.x + q.x) * 0.5, (p.z + q.z) * 0.5);

        // Blocks: pavement nodes, passages, buildings
        let edge_x = |i: usize, side: f32| xs[i] + side * X_STREETS[i].hw;
        let edge_z = |j: usize, side: f32| zs[j] + side * Z_STREETS[j].hw;
        let mut corner = vec![[NONE; 4]; 49];
        let mut mids = vec![[NONE; 4]; 49];
        for bi in 0..7 {
            for bj in 0..7 {
                let (x0, x1) = (edge_x(bi, 1.0), edge_x(bi + 1, -1.0));
                let (z0, z1) = (edge_z(bj, 1.0), edge_z(bj + 1, -1.0));
                let (cx, cz) = (((x0 + x1) * 0.5).round(), ((z0 + z1) * 0.5).round());
                let mut n = |x: f32, z: f32| b.node(x, flat(x, z), z);
                let c = [n(x0 + 1.5, z0 + 1.5), n(x1 - 1.5, z0 + 1.5), n(x1 - 1.5, z1 - 1.5), n(x0 + 1.5, z1 - 1.5)];
                // north, east, south, west
                let m = [n(cx, z0 + 1.5), n(x1 - 1.5, cz), n(cx, z1 - 1.5), n(x0 + 1.5, cz)];
                for k in 0..4 {
                    b.walk(c[k], m[k], 1.2, ef::SIDEWALK);
                    b.walk(m[k], c[(k + 1) % 4], 1.2, ef::SIDEWALK);
                }
                corner[bi * 7 + bj] = c;
                mids[bi * 7 + bj] = m;
                let (l, r, t, d) = (x0 + 3.0, x1 - 3.0, z0 + 3.0, z1 - 3.0);
                let floor = h(l, t).min(h(r, t)).min(h(l, d)).min(h(r, d)).min(h(cx, cz)) - 1.0;
                let mut tall = |a: f32, c: f32| h(cx, cz) + rng.range(a, c);
                if (bi, bj) == (6, 5) {
                    continue;
                }
                if (bi, bj) == (5, 1) {
                    b.rect(l, t, r, d, floor, tall(9.0, 15.0));
                    continue;
                }
                let kind = if (bi, bj) == (4, 2) || (bi, bj) == (1, 1) { 1 } else { (bi * 3 + bj * 5 + bi * bj) % 6 };
                let g = 1.6;
                let flags = if (bi, bj) == (1, 1) { ef::STAIRS } else { 0 };
                let middle = b.node(cx, h(cx, cz), cz);
                match kind {
                    0 => b.rect(l, t, r, d, floor, tall(8.0, 20.0)),
                    1 | 5 => {
                        b.walk(m[0], middle, 1.0, flags);
                        b.walk(middle, m[2], 1.0, flags);
                        b.rect(l, t, cx - g, d, floor, tall(7.0, 18.0));
                        if kind == 1 {
                            b.rect(cx + g, t, r, d, floor, tall(7.0, 18.0));
                        } else {
                            b.outline(&[(cx + g, t), (r, t), (r, cz), (cx + g + 12.0, cz), (cx + g + 12.0, d), (cx + g, d)], floor, tall(7.0, 18.0));
                        }
                    }
                    2 => {
                        b.walk(m[3], middle, 1.0, 0);
                        b.walk(middle, m[1], 1.0, 0);
                        b.rect(l, t, r, cz - g, floor, tall(7.0, 18.0));
                        b.rect(l, cz + g, r, d, floor, tall(7.0, 18.0));
                    }
                    3 => {
                        for q in m {
                            b.walk(q, middle, 1.0, 0);
                        }
                        b.rect(l, t, cx - g, cz - g, floor, tall(6.0, 14.0));
                        b.rect(cx + g, t, r, cz - g, floor, tall(6.0, 14.0));
                        b.rect(l, cz + g, cx - g, d, floor, tall(6.0, 14.0));
                        b.rect(cx + g, cz + g, r, d, floor, tall(6.0, 14.0));
                    }
                    _ => {
                        for q in m {
                            b.walk(q, middle, 3.0, 0);
                        }
                        b.rect(l, t, l + 14.0, t + 14.0, floor, tall(4.0, 9.0));
                        b.rect(r - 14.0, d - 14.0, r, d, floor, tall(4.0, 9.0));
                    }
                }
                if (bi, bj) == (4, 2) {
                    b.rect(cx - g, cz - 14.0, cx + g, cz + 14.0, h(cx, cz) + 3.6, h(cx, cz) + 12.0);
                    s.covered = (cx, cz);
                }
                if (bi, bj) == (1, 1) {
                    s.stair = (cx, (cz + z1) * 0.5);
                }
            }
        }
        // Crossings
        let at = |i: usize, j: usize, k: usize| corner[i * 7 + j][k];
        for i in 0..8 {
            for j in 0..8 {
                let lit = SIGNALS.contains(&(i, j));
                let (pa, pb) = if lit { (ef::PHASE_A, ef::PHASE_B) } else { (0, 0) };
                if i > 0 && i < 7 {
                    if j > 0 {
                        b.walk(at(i - 1, j - 1, 2), at(i, j - 1, 3), 1.5, ef::CROSSING | pb);
                    }
                    if j < 7 {
                        b.walk(at(i - 1, j, 1), at(i, j, 0), 1.5, ef::CROSSING | pb);
                    }
                }
                if j > 0 && j < 7 {
                    if i > 0 {
                        b.walk(at(i - 1, j - 1, 2), at(i - 1, j, 1), 1.5, ef::CROSSING | pa);
                    }
                    if i < 7 {
                        b.walk(at(i, j - 1, 3), at(i, j, 0), 1.5, ef::CROSSING | pa);
                    }
                }
            }
        }
        // Walk underpass below the east-west arterial
        let (a, d) = (mids[7 + 2][2], mids[7 + 3][0]);
        let (p, q) = (b.nodes[a as usize], b.nodes[d as usize]);
        let ux = p.x + 9.0;
        s.underpass_y = flat(ux, zs[3]) - 4.0;
        let (u1, u2) = (b.node(ux, s.underpass_y, p.z), b.node(ux, s.underpass_y, q.z));
        b.walk(a, u1, 1.0, ef::STAIRS);
        b.walk(u1, u2, 1.2, 0);
        b.walk(u2, d, 1.0, ef::STAIRS);
        s.underpass = (ux, zs[3]);
        Town { build: b, spots: s }
    }

    fn hill(top: (f32, f32), x: f32, z: f32) -> f32 {
        let d = dist(x, z, top.0, top.1) / 90.0;
        let q = 1.0 + d * d;
        30.0 + 14.0 / (q * q)
    }
    fn height_fn(s: &Spots) -> impl Fn(f32, f32) -> f32 {
        let (top, channel, east) = (s.hill, s.bridge.1, s.xs[6] + 20.0);

        move |x, z| {
            let d = (z - channel).abs();
            let dip = if x > east && d < 11.0 { 5.0 * (1.0 - (d / 11.0) * (d / 11.0)) } else { 0.0 };
            Self::hill(top, x, z) - dip
        }
    }
    pub fn height(&self, x: f32, z: f32) -> f32 {
        Self::height_fn(&self.spots)(x, z)
    }
    pub fn to_bytes(&self) -> Vec<u8> {
        let f = Self::height_fn(&self.spots);
        self.build.to_bytes(60.0, &f)
    }
}

//! Reader for public/data/nav.bin. The layout is documented in src/contracts/nav.ts.
use crate::math::*;

pub const MAGIC: u32 = 0x5641_4e41;
pub const VERSION: u32 = 1;
pub const NONE: u32 = 0xffff_ffff;
pub const HEADER_WORDS: usize = 24;

pub mod node_flag {
    pub const DRIVE: u32 = 1;
    pub const WALK: u32 = 2;
    pub const SIGNAL: u32 = 4;
    pub const MAIN_DRIVE: u32 = 8;
    pub const MAIN_WALK: u32 = 16;
}
pub mod edge_flag {
    pub const DRIVE: u32 = 1;
    pub const WALK: u32 = 2;
    pub const CROSSING: u32 = 4;
    pub const STAIRS: u32 = 8;
    pub const SIDEWALK: u32 = 16;
    pub const PHASE_A: u32 = 32;
    pub const PHASE_B: u32 = 64;
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Node {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub flags: u32,
    pub signal: u32,
    pub first: u32,
    pub count: u32,
    pub component: u32,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Edge {
    pub from: u32,
    pub to: u32,
    pub len: f32,
    pub hw: f32,
    pub limit: f32,
    pub flags: u32,
    pub lanes: u32,
    pub road: u32,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Wall {
    pub ax: f32,
    pub az: f32,
    pub bx: f32,
    pub bz: f32,
    pub bottom: f32,
    pub top: f32,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Signal {
    pub x: f32,
    pub z: f32,
    pub cycle: u32,
    pub offset: u32,
}
/// A closed outline of consecutive walls: one building.
#[derive(Clone, Copy, Debug)]
pub struct Block {
    pub first: u32,
    pub count: u32,
    pub bottom: f32,
    pub top: f32,
    pub min: [f32; 2],
    pub max: [f32; 2],
}
#[derive(Clone, Debug, PartialEq)]
pub struct NavError(pub String);
impl core::fmt::Display for NavError {
    fn fmt(&self, f: &mut core::fmt::Formatter) -> core::fmt::Result {
        write!(f, "nav.bin: {}", self.0)
    }
}
fn fail<T>(m: String) -> Result<T, NavError> {
    Err(NavError(m))
}

#[derive(Clone, Debug, Default)]
pub struct Nav {
    pub nodes: Vec<Node>,
    pub edges: Vec<Edge>,
    pub walls: Vec<Wall>,
    pub signals: Vec<Signal>,
    pub blocks: Vec<Block>,
    pub open_walls: usize,
    cell_start: Vec<u32>,
    cell_walls: Vec<u32>,
    block_start: Vec<u32>,
    block_items: Vec<u32>,
    pub cells_x: usize,
    pub cells_z: usize,
    pub cell: f32,
    pub terrain: Vec<f32>,
    pub nx: usize,
    pub nz: usize,
    pub x0: f32,
    pub z0: f32,
    pub step: f32,
}

struct Reader<'a> {
    b: &'a [u8],
    at: usize,
}
impl Reader<'_> {
    fn u(&mut self) -> u32 {
        let i = self.at;
        self.at += 4;
        u32::from_le_bytes([self.b[i], self.b[i + 1], self.b[i + 2], self.b[i + 3]])
    }
    fn f(&mut self, what: &str, i: usize) -> Result<f32, NavError> {
        let v = f32::from_bits(self.u());
        if v.is_finite() { Ok(v) } else { fail(format!("{what} {i} holds {v}")) }
    }
}

impl Nav {
    pub fn parse(b: &[u8]) -> Result<Nav, NavError> {
        if b.len() < HEADER_WORDS * 4 {
            return fail(format!("{} bytes is shorter than the header", b.len()));
        }
        let mut r = Reader { b, at: 0 };
        let magic = r.u();
        if magic != MAGIC {
            return fail(format!("magic is {magic:#010x}, expected {MAGIC:#010x}"));
        }
        let version = r.u();
        if version != VERSION {
            return fail(format!("version is {version}, this build reads version {VERSION}"));
        }
        let mut c = [0usize; 9];
        for v in c.iter_mut() {
            *v = r.u() as usize;
        }
        let [nn, ne, nw, nci, nx, nz, cx, cz, ns] = c;
        r.u();
        let x0 = r.f("header terrainX0", 0)?;
        let z0 = r.f("header terrainZ0", 0)?;
        let step = r.f("header terrainStep", 0)?;
        let cell = r.f("header cellSize", 0)?;
        if step <= 0.0 || cell <= 0.0 || nx < 2 || nz < 2 || cx == 0 || cz == 0 {
            return fail(format!("bad grid: terrain {nx} x {nz} step {step}, cells {cx} x {cz} size {cell}"));
        }
        let words = [(nn, 8), (ne, 8), (nw, 6), (1, 1), (nci, 1), (ns, 4)]
            .iter()
            .try_fold(HEADER_WORDS as u64, |s, &(n, w)| s.checked_add(n as u64 * w))
            .and_then(|s| s.checked_add((cx as u64).checked_mul(cz as u64)?))
            .and_then(|s| s.checked_add((nx as u64).checked_mul(nz as u64)?));
        match words {
            Some(w) if w.checked_mul(4) == Some(b.len() as u64) => {}
            _ => return fail(format!("size is {} bytes, the header describes {} words", b.len(), words.unwrap_or(u64::MAX))),
        }
        r.at = HEADER_WORDS * 4;
        let mut n = Nav { cells_x: cx, cells_z: cz, cell, nx, nz, x0, z0, step, ..Default::default() };
        for i in 0..nn {
            let (x, y, z) = (r.f("node", i)?, r.f("node", i)?, r.f("node", i)?);
            n.nodes.push(Node { x, y, z, flags: r.u(), signal: r.u(), first: r.u(), count: r.u(), component: r.u() });
        }
        for i in 0..ne {
            let (from, to) = (r.u(), r.u());
            let (len, hw, limit) = (r.f("edge", i)?, r.f("edge", i)?, r.f("edge", i)?);
            n.edges.push(Edge { from, to, len, hw, limit, flags: r.u(), lanes: r.u(), road: r.u() });
        }
        for i in 0..nw {
            let v = [r.f("wall", i)?, r.f("wall", i)?, r.f("wall", i)?, r.f("wall", i)?, r.f("wall", i)?, r.f("wall", i)?];
            n.walls.push(Wall { ax: v[0], az: v[1], bx: v[2], bz: v[3], bottom: v[4], top: v[5] });
        }
        n.cell_start = (0..cx * cz + 1).map(|_| r.u()).collect();
        n.cell_walls = (0..nci).map(|_| r.u()).collect();
        for i in 0..nx * nz {
            n.terrain.push(r.f("terrain", i)?);
        }
        for i in 0..ns {
            let (x, z) = (r.f("signal", i)?, r.f("signal", i)?);
            let (cycle, offset) = (r.u(), r.u());
            if cycle < 10 {
                return fail(format!("signal {i} has a cycle of {cycle} s, at least 10 is needed"));
            }
            n.signals.push(Signal { x, z, cycle, offset });
        }
        n.check()?;
        n.find_blocks();
        Ok(n)
    }

    fn check(&self) -> Result<(), NavError> {
        let mut at = 0u32;
        for (i, n) in self.nodes.iter().enumerate() {
            if n.first != at || n.count as usize > self.edges.len() - at as usize {
                return fail(format!("node {i} lists edges {} + {}, expected to start at {at}", n.first, n.count));
            }
            for e in at..at + n.count {
                if self.edges[e as usize].from != i as u32 {
                    return fail(format!("edge {e} starts at node {}, but node {i} lists it", self.edges[e as usize].from));
                }
            }
            at += n.count;
            if n.signal != NONE && n.signal as usize >= self.signals.len() {
                return fail(format!("node {i} refers to signal {} of {}", n.signal, self.signals.len()));
            }
        }
        if at as usize != self.edges.len() {
            return fail(format!("nodes list {at} edges, the file holds {}", self.edges.len()));
        }
        for (i, e) in self.edges.iter().enumerate() {
            if e.to as usize >= self.nodes.len() {
                return fail(format!("edge {i} ends at node {} of {}", e.to, self.nodes.len()));
            }
            if e.len < 0.0 || e.hw <= 0.0 || (e.flags & edge_flag::DRIVE != 0 && e.limit <= 0.0) {
                return fail(format!("edge {i} has length {}, half width {}, limit {}", e.len, e.hw, e.limit));
            }
        }
        if self.cell_start[0] != 0 || *self.cell_start.last().unwrap() as usize != self.cell_walls.len() {
            return fail(format!("cellStart runs {}..{}, expected 0..{}", self.cell_start[0], self.cell_start.last().unwrap(), self.cell_walls.len()));
        }
        if let Some(i) = self.cell_start.windows(2).position(|w| w[1] < w[0]) {
            return fail(format!("cellStart decreases after cell {i}"));
        }
        if let Some(i) = self.cell_walls.iter().position(|&w| w as usize >= self.walls.len()) {
            return fail(format!("cellWalls {i} refers to wall {} of {}", self.cell_walls[i], self.walls.len()));
        }
        Ok(())
    }

    fn find_blocks(&mut self) {
        let close = |a: f32, b: f32| (a - b).abs() < 0.05;
        let w = &self.walls;
        let mut i = 0;
        while i < w.len() {
            let mut j = i;
            let closed = loop {
                if j > i + 1 && close(w[j].bx, w[i].ax) && close(w[j].bz, w[i].az) {
                    break true;
                }
                if j + 1 >= w.len() || !close(w[j].bx, w[j + 1].ax) || !close(w[j].bz, w[j + 1].az) {
                    break false;
                }
                j += 1;
            };
            if !closed {
                self.open_walls += j - i + 1;
                i = j + 1;
                continue;
            }
            let mut b = Block { first: i as u32, count: (j - i + 1) as u32, bottom: f32::MAX, top: f32::MIN, min: [f32::MAX; 2], max: [f32::MIN; 2] };
            for q in &w[i..=j] {
                b.bottom = b.bottom.min(q.bottom);
                b.top = b.top.max(q.top);
                b.min = [b.min[0].min(q.ax), b.min[1].min(q.az)];
                b.max = [b.max[0].max(q.ax), b.max[1].max(q.az)];
            }
            self.blocks.push(b);
            i = j + 1;
        }
        let mut lists: Vec<Vec<u32>> = vec![Vec::new(); self.cells_x * self.cells_z];
        for (k, b) in self.blocks.iter().enumerate() {
            let (ax, az) = self.cell_at(b.min[0], b.min[1]);
            let (bx, bz) = self.cell_at(b.max[0], b.max[1]);
            for z in az..=bz {
                for x in ax..=bx {
                    lists[z * self.cells_x + x].push(k as u32);
                }
            }
        }
        self.block_start.push(0);
        for l in lists {
            self.block_items.extend(l);
            self.block_start.push(self.block_items.len() as u32);
        }
    }

    #[inline]
    fn cell_at(&self, x: f32, z: f32) -> (usize, usize) {
        let i = ((x - self.x0) / self.cell).floor().clamp(0.0, (self.cells_x - 1) as f32) as usize;
        let j = ((z - self.z0) / self.cell).floor().clamp(0.0, (self.cells_z - 1) as f32) as usize;
        (i, j)
    }
    #[inline]
    pub fn cell_walls(&self, x: usize, z: usize) -> &[u32] {
        let c = z * self.cells_x + x;
        &self.cell_walls[self.cell_start[c] as usize..self.cell_start[c + 1] as usize]
    }
    #[inline]
    fn cell_blocks(&self, x: usize, z: usize) -> &[u32] {
        let c = z * self.cells_x + x;
        &self.block_items[self.block_start[c] as usize..self.block_start[c + 1] as usize]
    }

    /// Terrain height with the (x0,z1)-(x1,z0) diagonal used by the renderer and physics.
    pub fn height(&self, x: f32, z: f32) -> f32 {
        let u = ((x - self.x0) / self.step).clamp(0.0, (self.nx - 1) as f32 - 1e-3);
        let v = ((z - self.z0) / self.step).clamp(0.0, (self.nz - 1) as f32 - 1e-3);
        let (i, j) = (u as usize, v as usize);
        let (fx, fz) = (u - i as f32, v - j as f32);
        let h = |a: usize, b: usize| self.terrain[b * self.nx + a];
        if fx + fz <= 1.0 {
            let o = h(i, j);
            o + (h(i + 1, j) - o) * fx + (h(i, j + 1) - o) * fz
        } else {
            let o = h(i + 1, j + 1);
            o + (h(i, j + 1) - o) * (1.0 - fx) + (h(i + 1, j) - o) * (1.0 - fz)
        }
    }

    /// Does this wall stand in the way of a body that occupies y+0.3 .. y+1.6?
    #[inline]
    fn blocks_body(w: &Wall, y: f32) -> bool {
        w.bottom < y + 1.6 && w.top > y + 0.3
    }

    fn each_near(&self, x: f32, z: f32, r: f32, mut f: impl FnMut(&Wall)) {
        let (ax, az) = self.cell_at(x - r, z - r);
        let (bx, bz) = self.cell_at(x + r, z + r);
        for j in az..=bz {
            for i in ax..=bx {
                for &k in self.cell_walls(i, j) {
                    f(&self.walls[k as usize]);
                }
            }
        }
    }

    /// Distance to the nearest wall at body height, at most max.
    pub fn wall_distance(&self, x: f32, z: f32, y: f32, max: f32) -> f32 {
        let mut d2 = max * max;
        self.each_near(x, z, max, |w| {
            if Self::blocks_body(w, y) {
                d2 = d2.min(seg_point(x, z, w.ax, w.az, w.bx, w.bz).1);
            }
        });
        d2.sqrt()
    }

    /// Moves a circle out of walls. Returns the new position and whether it touched one.
    pub fn push_out(&self, mut x: f32, mut z: f32, y: f32, r: f32) -> (f32, f32, bool) {
        let mut hit = false;
        for _ in 0..3 {
            let mut worst = (r, 0.0, 0.0);
            self.each_near(x, z, r, |w| {
                if !Self::blocks_body(w, y) {
                    return;
                }
                let (t, d2) = seg_point(x, z, w.ax, w.az, w.bx, w.bz);
                if d2 < worst.0 * worst.0 {
                    let (nx, nz, d) = unit(x - lerp(w.ax, w.bx, t), z - lerp(w.az, w.bz, t));
                    worst = (d, nx, nz);
                }
            });
            if worst.0 >= r {
                break;
            }
            hit = true;
            x += worst.1 * (r - worst.0 + 1e-3);
            z += worst.2 * (r - worst.0 + 1e-3);
        }
        (x, z, hit)
    }

    /// Visits grid cells along a segment until f returns true.
    fn walk_cells(&self, ax: f32, az: f32, bx: f32, bz: f32, mut f: impl FnMut(usize, usize) -> bool) -> bool {
        let (mut i, mut j) = self.cell_at(ax, az);
        let (ei, ej) = self.cell_at(bx, bz);
        let (dx, dz) = (bx - ax, bz - az);
        let side = |c: usize, d: f32, o: f32| o + (c as f32 + if d > 0.0 { 1.0 } else { 0.0 }) * self.cell;
        let inv = |d: f32| if d.abs() > 1e-9 { 1.0 / d } else { f32::MAX };
        let (ix, iz) = (inv(dx), inv(dz));
        for _ in 0..self.cells_x + self.cells_z + 2 {
            if f(i, j) {
                return true;
            }
            if i == ei && j == ej {
                return false;
            }
            let tx = if i == ei || ix == f32::MAX { f32::MAX } else { (side(i, dx, self.x0) - ax) * ix };
            let tz = if j == ej || iz == f32::MAX { f32::MAX } else { (side(j, dz, self.z0) - az) * iz };
            if tx <= tz && i != ei {
                i = if dx > 0.0 { i + 1 } else { i - 1 };
            } else if j != ej {
                j = if dz > 0.0 { j + 1 } else { j - 1 };
            } else {
                i = if ei > i { i + 1 } else { i - 1 };
            }
        }
        false
    }

    /// True when a body moving from a to b at ground height y would pass through a wall.
    pub fn wall_hit(&self, ax: f32, az: f32, bx: f32, bz: f32, y: f32) -> bool {
        self.walk_cells(ax, az, bx, bz, |i, j| {
            self.cell_walls(i, j).iter().any(|&k| {
                let w = &self.walls[k as usize];
                Self::blocks_body(w, y) && seg_cross(ax, az, bx, bz, w.ax, w.az, w.bx, w.bz).is_some()
            })
        })
    }

    pub fn in_block(&self, b: &Block, x: f32, z: f32) -> bool {
        if x < b.min[0] || x > b.max[0] || z < b.min[1] || z > b.max[1] {
            return false;
        }
        let mut odd = false;
        for w in &self.walls[b.first as usize..(b.first + b.count) as usize] {
            if (w.az > z) != (w.bz > z) && x < w.ax + (z - w.az) / (w.bz - w.az) * (w.bx - w.ax) {
                odd = !odd;
            }
        }
        odd
    }
    /// Is the point inside a building volume at body height?
    pub fn inside_building(&self, x: f32, z: f32, y: f32) -> bool {
        let (i, j) = self.cell_at(x, z);
        self.cell_blocks(i, j).iter().any(|&k| {
            let b = &self.blocks[k as usize];
            b.bottom < y + 1.6 && b.top > y + 0.3 && self.in_block(b, x, z)
        })
    }

    /// Top of the highest building over this point, or a very low number.
    pub fn roof(&self, x: f32, z: f32) -> f32 {
        let (i, j) = self.cell_at(x, z);
        self.cell_blocks(i, j).iter().map(|&k| &self.blocks[k as usize]).filter(|b| self.in_block(b, x, z)).fold(-1e6, |h, b| h.max(b.top))
    }

    /// Can a see b? Walls block between their bottom and top, roofs and floors of closed outlines block, terrain blocks.
    pub fn sight(&self, a: [f32; 3], b: [f32; 3]) -> bool {
        let dy = b[1] - a[1];
        let steep = dy.abs() > 0.3;
        let blocked = self.walk_cells(a[0], a[2], b[0], b[2], |i, j| {
            self.cell_walls(i, j).iter().any(|&k| {
                let w = &self.walls[k as usize];
                match seg_cross(a[0], a[2], b[0], b[2], w.ax, w.az, w.bx, w.bz) {
                    Some((t, _)) => {
                        let y = a[1] + dy * t;
                        y > w.bottom && y < w.top
                    }
                    None => false,
                }
            }) || (steep
                && self.cell_blocks(i, j).iter().any(|&k| {
                    let q = &self.blocks[k as usize];
                    [q.top, q.bottom].iter().any(|&h| {
                        let t = (h - a[1]) / dy;
                        (0.0..=1.0).contains(&t) && self.in_block(q, a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t)
                    })
                }))
        });
        if blocked {
            return false;
        }
        let under = |p: &[f32; 3]| p[1] < self.height(p[0], p[2]);
        match (under(&a), under(&b)) {
            (true, true) => return true,
            (false, false) => {}
            _ => return false,
        }
        let n = (dist(a[0], a[2], b[0], b[2]) / self.step).ceil() as i32;
        for k in 1..n {
            let t = k as f32 / n as f32;
            let (x, z) = (a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t);
            if a[1] + dy * t < self.height(x, z) {
                return false;
            }
        }
        true
    }
}

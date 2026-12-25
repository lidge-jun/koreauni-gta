//! Bodies of the current tick, sorted into 8 m cells by a counting sort. Nothing here allocates after creation.
use crate::math::*;

pub const NO_SLOT: u32 = u32::MAX;
const BUCKETS: usize = 2048;
const CELL: f32 = 8.0;

/// Oriented box on the ground plane. d is the unit heading.
#[derive(Clone, Copy, Debug, Default)]
pub struct Body {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub dx: f32,
    pub dz: f32,
    pub hl: f32,
    pub hw: f32,
    pub vx: f32,
    pub vz: f32,
    /// Agent slot, or NO_SLOT for an obstacle that is not an agent.
    pub slot: u32,
    pub kind: BodyKind,
    pub id: u32,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum BodyKind {
    #[default]
    Thing,
    Player,
    Ped,
    Vehicle,
}
impl Body {
    /// Half extents of the box along and across a direction.
    #[inline]
    pub fn extent(&self, dx: f32, dz: f32) -> (f32, f32) {
        let c = (self.dx * dx + self.dz * dz).abs();
        let s = (self.dx * dz - self.dz * dx).abs();
        (self.hl * c + self.hw * s, self.hl * s + self.hw * c)
    }
    /// Vector from the closest point of the box to p, and the distance. Inside the box the distance is negative.
    pub fn away(&self, px: f32, pz: f32) -> (f32, f32, f32) {
        let (qx, qz) = (px - self.x, pz - self.z);
        let l = qx * self.dx + qz * self.dz;
        let o = -qx * self.dz + qz * self.dx;
        let (cl, co) = (l.clamp(-self.hl, self.hl), o.clamp(-self.hw, self.hw));
        let (el, eo) = (l - cl, o - co);
        let (ul, uo, d) = if el == 0.0 && eo == 0.0 {
            let (gl, go) = (self.hl - l.abs(), self.hw - o.abs());
            if gl < go { (if l < 0.0 { -1.0 } else { 1.0 }, 0.0, -gl) } else { (0.0, if o < 0.0 { -1.0 } else { 1.0 }, -go) }
        } else {
            let (a, b, d) = unit(el, eo);
            (a, b, d)
        };
        (ul * self.dx - uo * self.dz, ul * self.dz + uo * self.dx, d)
    }
    /// Do two boxes overlap when both shrink by the margin?
    pub fn overlaps(&self, o: &Body, margin: f32) -> bool {
        let (rx, rz) = (o.x - self.x, o.z - self.z);
        for (ux, uz) in [(self.dx, self.dz), (-self.dz, self.dx), (o.dx, o.dz), (-o.dz, o.dx)] {
            let gap = (rx * ux + rz * uz).abs() - self.extent(ux, uz).0 - o.extent(ux, uz).0 + 2.0 * margin;
            if gap > 0.0 {
                return false;
            }
        }
        true
    }
}

pub struct Grid {
    pub bodies: Vec<Body>,
    /// Body index of each agent slot.
    pub of_slot: Vec<u32>,
    start: Vec<u32>,
    items: Vec<u32>,
}
#[inline]
fn cell(v: f32) -> i32 {
    (v / CELL).floor() as i32
}
#[inline]
fn bucket(i: i32, j: i32) -> usize {
    ((i.wrapping_mul(73_856_093) ^ j.wrapping_mul(19_349_663)) as u32 as usize) & (BUCKETS - 1)
}

impl Grid {
    pub fn new(slots: usize, extra: usize) -> Grid {
        Grid {
            bodies: Vec::with_capacity(slots + extra),
            of_slot: vec![NO_SLOT; slots],
            start: vec![0; BUCKETS + 1],
            items: vec![0; slots + extra],
        }
    }
    pub fn clear(&mut self) {
        self.bodies.clear();
        self.of_slot.fill(NO_SLOT);
    }
    pub fn add(&mut self, b: Body) {
        if b.slot != NO_SLOT {
            self.of_slot[b.slot as usize] = self.bodies.len() as u32;
        }
        self.bodies.push(b);
    }
    pub fn index(&mut self) {
        self.start.fill(0);
        for b in &self.bodies {
            self.start[bucket(cell(b.x), cell(b.z)) + 1] += 1;
        }
        for k in 0..BUCKETS {
            self.start[k + 1] += self.start[k];
        }
        // Filling backwards keeps the order stable and leaves start[k] at the beginning of bucket k.
        for i in (0..self.bodies.len()).rev() {
            let k = bucket(cell(self.bodies[i].x), cell(self.bodies[i].z)) + 1;
            self.start[k] -= 1;
            self.items[self.start[k] as usize] = i as u32;
        }
        for k in 0..BUCKETS {
            self.start[k] = self.start[k + 1];
        }
        self.start[BUCKETS] = self.bodies.len() as u32;
    }
    /// Visits every body whose centre lies within r, plus some just outside.
    #[inline]
    pub fn near(&self, x: f32, z: f32, r: f32, mut f: impl FnMut(u32, &Body)) {
        for j in cell(z - r)..=cell(z + r) {
            for i in cell(x - r)..=cell(x + r) {
                let k = bucket(i, j);
                for &b in &self.items[self.start[k] as usize..self.start[k + 1] as usize] {
                    let q = &self.bodies[b as usize];
                    if cell(q.x) == i && cell(q.z) == j {
                        f(b, q);
                    }
                }
            }
        }
    }
    pub fn slot_body(&self, slot: u32) -> Option<&Body> {
        self.of_slot.get(slot as usize).and_then(|&b| self.bodies.get(b as usize))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rng::Rng;

    #[test]
    fn queries_find_every_body_once() {
        let mut g = Grid::new(400, 0);
        let mut r = Rng::new(1, 1);
        for round in 0..3 {
            g.clear();
            for i in 0..400 {
                g.add(Body { x: r.range(-300.0, 300.0), z: r.range(-300.0, 300.0), slot: i, dx: 1.0, ..Default::default() });
            }
            g.index();
            for _ in 0..50 {
                let (x, z, q) = (r.range(-300.0, 300.0), r.range(-300.0, 300.0), r.range(1.0, 40.0));
                let mut got = vec![];
                g.near(x, z, q, |i, b| if dist(x, z, b.x, b.z) <= q { got.push(i) });
                got.sort();
                let want: Vec<u32> = (0..400u32).filter(|&i| dist(x, z, g.bodies[i as usize].x, g.bodies[i as usize].z) <= q).collect();
                assert_eq!(got, want, "round {round}");
            }
        }
    }
    #[test]
    fn boxes_report_distance_and_overlap() {
        let a = Body { hl: 2.0, hw: 1.0, dx: 1.0, ..Default::default() };
        assert!((a.away(5.0, 0.0).2 - 3.0).abs() < 1e-5);
        assert!((a.away(0.0, 0.5).2 + 0.5).abs() < 1e-5);
        let b = Body { x: 2.5, z: 0.0, hl: 2.0, hw: 1.0, dz: 1.0, ..Default::default() };
        assert!(a.overlaps(&b, 0.0) && !a.overlaps(&Body { x: 3.2, ..b }, 0.0));
    }
}

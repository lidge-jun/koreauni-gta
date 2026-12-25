//! The line a vehicle follows. The front axle sits on the path, the rear axle trails behind it.
use crate::math::*;

pub const PATH_CAP: usize = 48;

/// w is half the length over which the path is averaged here. A larger w gives a wider corner.
#[derive(Clone, Copy, Debug, Default)]
pub struct PathPoint {
    pub x: f32,
    pub z: f32,
    pub s: f32,
    pub w: f32,
    pub edge: u32,
}

#[derive(Clone, Debug)]
pub struct Path {
    p: [PathPoint; PATH_CAP],
    n: usize,
}
impl Default for Path {
    fn default() -> Self {
        Path { p: [PathPoint::default(); PATH_CAP], n: 0 }
    }
}

impl Path {
    pub fn clear(&mut self) {
        self.n = 0;
    }
    pub fn len(&self) -> usize {
        self.n
    }
    pub fn is_empty(&self) -> bool {
        self.n == 0
    }
    pub fn points(&self) -> &[PathPoint] {
        &self.p[..self.n]
    }
    pub fn start(&self) -> f32 {
        if self.n > 0 { self.p[0].s } else { 0.0 }
    }
    pub fn end(&self) -> f32 {
        if self.n > 0 { self.p[self.n - 1].s } else { 0.0 }
    }
    pub fn free(&self) -> usize {
        PATH_CAP - self.n
    }
    /// Appends a point. edge is the road edge that leads up to it. Points closer than 5 cm are merged.
    pub fn push(&mut self, x: f32, z: f32, w: f32, edge: u32) -> bool {
        if self.n == 0 {
            self.p[0] = PathPoint { x, z, s: 0.0, w, edge };
            self.n = 1;
            return true;
        }
        let l = self.p[self.n - 1];
        let d = dist(l.x, l.z, x, z);
        if d < 0.05 {
            self.p[self.n - 1].w = l.w.max(w);
            return true;
        }
        if self.n == PATH_CAP {
            return false;
        }
        self.p[self.n] = PathPoint { x, z, s: l.s + d, w, edge };
        self.n += 1;
        true
    }
    /// Drops points that end before s and keeps distances small enough for f32.
    pub fn trim(&mut self, s: f32) -> f32 {
        let mut k = 0;
        while k + 2 < self.n && self.p[k + 1].s < s {
            k += 1;
        }
        if k > 0 {
            self.p.copy_within(k..self.n, 0);
            self.n -= k;
        }
        if self.n > 0 && self.p[0].s > 1024.0 {
            let shift = self.p[0].s;
            for q in &mut self.p[..self.n] {
                q.s -= shift;
            }
            return shift;
        }
        0.0
    }
    /// Removes everything after s and ends the path exactly there.
    pub fn cut(&mut self, s: f32) {
        while self.n > 1 && self.p[self.n - 2].s >= s {
            self.n -= 1;
        }
        if self.n > 1 && self.p[self.n - 1].s > s {
            let (x, z) = self.raw(s);
            let l = &mut self.p[self.n - 1];
            l.x = x;
            l.z = z;
            l.s = s;
        }
    }
    /// Index of the segment that contains s.
    /// Last crossing of the path with a segment, not before s: position and point.
    pub fn crossing(&self, s: f32, a: (f32, f32), b: (f32, f32)) -> Option<(f32, f32, f32)> {
        for k in (1..self.n).rev() {
            let (p, q) = (self.p[k - 1], self.p[k]);
            if q.s <= s {
                break;
            }
            if let Some((t, _)) = seg_cross(p.x, p.z, q.x, q.z, a.0, a.1, b.0, b.1) {
                let at = lerp(p.s, q.s, t);
                if at > s {
                    return Some((at, lerp(p.x, q.x, t), lerp(p.z, q.z, t)));
                }
            }
        }
        None
    }
    pub fn seg(&self, s: f32) -> usize {
        let mut i = 1;
        while i + 1 < self.n && self.p[i].s < s {
            i += 1;
        }
        i
    }
    pub fn edge_at(&self, s: f32) -> u32 {
        if self.n == 0 { u32::MAX } else { self.p[self.seg(s).min(self.n - 1)].edge }
    }
    /// Unrounded point.
    pub fn raw(&self, s: f32) -> (f32, f32) {
        if self.n < 2 {
            return (self.p[0].x, self.p[0].z);
        }
        let i = self.seg(s);
        let (a, b) = (self.p[i - 1], self.p[i]);
        let t = ((s - a.s) / (b.s - a.s)).clamp(0.0, 1.0);
        (lerp(a.x, b.x, t), lerp(a.z, b.z, t))
    }
    pub fn dir(&self, s: f32) -> (f32, f32) {
        if self.n < 2 {
            return (0.0, -1.0);
        }
        let i = self.seg(s);
        let (x, z, _) = unit(self.p[i].x - self.p[i - 1].x, self.p[i].z - self.p[i - 1].z);
        (x, z)
    }
    /// Rounded point: the mean of the path over s-w .. s+w. The mean of a polyline has a continuous direction.
    pub fn eval(&self, s: f32) -> (f32, f32) {
        if self.n < 2 {
            return (self.p[0].x, self.p[0].z);
        }
        let i = self.seg(s);
        let (a, b) = (self.p[i - 1], self.p[i]);
        let w = lerp(a.w, b.w, ((s - a.s) / (b.s - a.s)).clamp(0.0, 1.0));
        let w = w.min(s - self.start()).min(self.end() - s);
        if w < 0.05 {
            return self.raw(s);
        }
        let (lo, hi) = (s - w, s + w);
        let (mut x, mut z) = (0.0, 0.0);
        let mut k = self.seg(lo);
        while k < self.n && self.p[k - 1].s < hi {
            let (a, b) = (self.p[k - 1], self.p[k]);
            let (s0, s1) = (a.s.max(lo), b.s.min(hi));
            if s1 > s0 {
                let t = ((s0 + s1) * 0.5 - a.s) / (b.s - a.s);
                x += lerp(a.x, b.x, t) * (s1 - s0);
                z += lerp(a.z, b.z, t) * (s1 - s0);
            }
            k += 1;
        }
        (x / (2.0 * w), z / (2.0 * w))
    }
}

/// Two axles. lead moves to a given point, the other is dragged behind at the wheelbase.
#[derive(Clone, Copy, Debug, Default)]
pub struct Axles {
    pub fx: f32,
    pub fz: f32,
    pub rx: f32,
    pub rz: f32,
}
impl Axles {
    pub fn place(x: f32, z: f32, yaw: f32, base: f32) -> Axles {
        let (dx, dz) = forward(yaw);
        let h = base * 0.5;
        Axles { fx: x + dx * h, fz: z + dz * h, rx: x - dx * h, rz: z - dz * h }
    }
    pub fn drive(&mut self, x: f32, z: f32, base: f32) {
        let (dx, dz, l) = unit(x - self.rx, z - self.rz);
        self.fx = x;
        self.fz = z;
        if l > 1e-4 {
            self.rx = x - dx * base;
            self.rz = z - dz * base;
        }
    }
    pub fn reverse(&mut self, x: f32, z: f32, base: f32) {
        let (dx, dz, l) = unit(self.fx - x, self.fz - z);
        self.rx = x;
        self.rz = z;
        if l > 1e-4 {
            self.fx = x + dx * base;
            self.fz = z + dz * base;
        }
    }
    pub fn yaw(&self) -> f32 {
        yaw_of(self.fx - self.rx, self.fz - self.rz)
    }
    pub fn centre(&self) -> (f32, f32) {
        ((self.fx + self.rx) * 0.5, (self.fz + self.rz) * 0.5)
    }
}
pub fn wheelbase(length: f32) -> f32 {
    length * 0.58
}

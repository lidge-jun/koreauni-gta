//! Small top-down renderer with its own PNG writer, for traces and debugging.
#![allow(dead_code)]
use anam_sim::abi::{behaviour as bh, flag};
use anam_sim::junction::Light;
use anam_sim::math::*;
use anam_sim::nav::{edge_flag as ef, NONE};
use anam_sim::traffic::Mode;
use anam_sim::world::*;

pub type Rgb = [u8; 3];
pub struct Canvas {
    pub w: usize,
    pub h: usize,
    pub px: Vec<u8>,
    pub cx: f32,
    pub cz: f32,
    pub scale: f32,
}
// 3 x 5 glyphs, one octal digit per row
const DIGITS: [u16; 10] = [0o75557, 0o26227, 0o71747, 0o71717, 0o55711, 0o74717, 0o74757, 0o71111, 0o75757, 0o75717];
const LETTERS: [u16; 26] = [
    0o25755, 0o65656, 0o34443, 0o65556, 0o74647, 0o74644, 0o34553, 0o55755, 0o72227, 0o11152, 0o55655, 0o44447, 0o57755, 0o65555, 0o25552, 0o65644, 0o25563, 0o65655, 0o34216, 0o72222, 0o55557,
    0o55552, 0o55775, 0o55255, 0o55222, 0o71247,
];

impl Canvas {
    pub fn new(w: usize, h: usize, cx: f32, cz: f32, scale: f32) -> Canvas {
        Canvas { w, h, px: vec![0; w * h * 3], cx, cz, scale }
    }
    pub fn at(&self, x: f32, z: f32) -> (f32, f32) {
        ((x - self.cx) * self.scale + self.w as f32 * 0.5, (z - self.cz) * self.scale + self.h as f32 * 0.5)
    }
    pub fn dot(&mut self, x: i32, y: i32, c: Rgb) {
        if x >= 0 && y >= 0 && (x as usize) < self.w && (y as usize) < self.h {
            let i = (y as usize * self.w + x as usize) * 3;
            self.px[i..i + 3].copy_from_slice(&c);
        }
    }
    pub fn poly(&mut self, p: &[(f32, f32)], c: Rgb) {
        let q: Vec<(f32, f32)> = p.iter().map(|p| self.at(p.0, p.1)).collect();
        let (lo, hi) = q.iter().fold((f32::MAX, f32::MIN), |a, p| (a.0.min(p.1), a.1.max(p.1)));
        for y in lo.floor().max(0.0) as i32..=hi.ceil().min(self.h as f32) as i32 {
            let v = y as f32 + 0.5;
            let mut xs: Vec<f32> = (0..q.len())
                .filter_map(|i| {
                    let (a, b) = (q[i], q[(i + 1) % q.len()]);
                    ((a.1 > v) != (b.1 > v)).then(|| a.0 + (v - a.1) / (b.1 - a.1) * (b.0 - a.0))
                })
                .collect();
            xs.sort_by(f32::total_cmp);
            for s in xs.chunks(2) {
                if let [a, b] = s {
                    for x in (a + 0.5).floor().max(0.0) as i32..=(b - 0.5).floor().min(self.w as f32) as i32 {
                        self.dot(x, y, c);
                    }
                }
            }
        }
    }
    pub fn line(&mut self, a: (f32, f32), b: (f32, f32), half: f32, c: Rgb) {
        let (dx, dz, l) = unit(b.0 - a.0, b.1 - a.1);
        if l > 0.0 {
            let (ox, oz) = (-dz * half, dx * half);
            self.poly(&[(a.0 + ox, a.1 + oz), (b.0 + ox, b.1 + oz), (b.0 - ox, b.1 - oz), (a.0 - ox, a.1 - oz)], c);
        }
    }
    pub fn disc(&mut self, x: f32, z: f32, r: f32, c: Rgb) {
        let (u, v) = self.at(x, z);
        let r = (r * self.scale).max(1.2);
        for j in (v - r).floor() as i32..=(v + r).ceil() as i32 {
            for i in (u - r).floor() as i32..=(u + r).ceil() as i32 {
                if dist2(i as f32 + 0.5, j as f32 + 0.5, u, v) <= r * r {
                    self.dot(i, j, c);
                }
            }
        }
    }
    pub fn text(&mut self, x: i32, y: i32, s: &str, size: i32, c: Rgb) {
        let mut x = x;
        for ch in s.chars() {
            let g = match ch.to_ascii_uppercase() {
                d @ '0'..='9' => DIGITS[d as usize - 48],
                l @ 'A'..='Z' => LETTERS[l as usize - 65],
                '.' => 0o00002,
                '-' => 0o00700,
                ':' => 0o02020,
                '%' => 0o51245,
                '/' => 0o11244,
                _ => 0,
            };
            for r in 0..5 {
                for k in 0..3 {
                    if g >> ((4 - r) * 3 + (2 - k)) & 1 == 1 {
                        for q in 0..size * size {
                            self.dot(x + k * size + q % size, y + r * size + q / size, c);
                        }
                    }
                }
            }
            x += 4 * size;
        }
    }
    pub fn label(&mut self, x: f32, z: f32, s: &str, size: i32, c: Rgb) {
        let (u, v) = self.at(x, z);
        self.text(u as i32 - s.len() as i32 * 2 * size, v as i32 - 2 * size, s, size, c);
    }
    pub fn paste(&mut self, o: &Canvas, x: usize, y: usize) {
        for r in 0..o.h {
            let to = ((y + r) * self.w + x) * 3;
            self.px[to..to + o.w * 3].copy_from_slice(&o.px[r * o.w * 3..(r + 1) * o.w * 3]);
        }
    }

    pub fn save(&self, path: &str) {
        let mut raw = Vec::with_capacity((self.w * 3 + 1) * self.h);
        for r in self.px.chunks(self.w * 3) {
            raw.push(0);
            raw.extend_from_slice(r);
        }
        let mut z = vec![0x78, 0x01];
        let n = raw.chunks(65535).count();
        for (i, c) in raw.chunks(65535).enumerate() {
            z.push((i + 1 == n) as u8);
            z.extend((c.len() as u16).to_le_bytes());
            z.extend((!(c.len() as u16)).to_le_bytes());
            z.extend_from_slice(c);
        }
        let (mut a, mut b) = (1u32, 0u32);
        for &v in &raw {
            a = (a + v as u32) % 65521;
            b = (b + a) % 65521;
        }
        z.extend((b << 16 | a).to_be_bytes());
        let mut out = vec![0x89, b'P', b'N', b'G', 13, 10, 26, 10];
        let table: Vec<u32> = (0..256u32).map(|i| (0..8).fold(i, |c, _| if c & 1 == 1 { 0xedb8_8320 ^ (c >> 1) } else { c >> 1 })).collect();
        let mut chunk = |name: &[u8], data: &[u8]| {
            out.extend((data.len() as u32).to_be_bytes());
            let body: Vec<u8> = name.iter().chain(data).copied().collect();
            let crc = !body.iter().fold(!0u32, |c, &v| table[((c ^ v as u32) & 255) as usize] ^ (c >> 8));
            out.extend(&body);
            out.extend(crc.to_be_bytes());
        };
        let mut head = vec![];
        head.extend((self.w as u32).to_be_bytes());
        head.extend((self.h as u32).to_be_bytes());
        head.extend([8, 2, 0, 0, 0]);
        chunk(b"IHDR", &head);
        chunk(b"IDAT", &z);
        chunk(b"IEND", &[]);
        std::fs::write(path, out).unwrap();
    }
}

pub struct Style {
    pub slots: bool,
    pub plans: bool,
}

/// Draws the map and every agent. Vehicles are coloured by what they are doing.
pub fn draw(w: &World, c: &mut Canvas, style: &Style) {
    let n = &w.nav;
    for p in c.px.chunks_mut(3) {
        p.copy_from_slice(&[112, 122, 104]);
    }
    let node = |i: u32| (n.nodes[i as usize].x, n.nodes[i as usize].z);
    let r = c.w.max(c.h) as f32 * 0.75 / c.scale;
    let near = |a: (f32, f32), b: (f32, f32), c: &Canvas| seg_point(c.cx, c.cz, a.0, a.1, b.0, b.1).1 < r * r;
    for pass in 0..3 {
        for (i, e) in n.edges.iter().enumerate() {
            let (a, b) = (node(e.from), node(e.to));
            if !near(a, b, c) {
                continue;
            }
            let walk = e.flags & ef::WALK != 0;
            match pass {
                0 if walk && e.flags & ef::CROSSING == 0 => {
                    c.line(a, b, e.hw, if e.flags & ef::STAIRS != 0 { [150, 128, 150] } else { [168, 164, 154] });
                    c.disc(b.0, b.1, e.hw, [168, 164, 154]);
                }
                1 if !walk => {
                    c.line(a, b, e.hw, [74, 76, 80]);
                    c.disc(b.0, b.1, e.hw * 0.98, [74, 76, 80]);
                }
                2 if walk && e.flags & ef::CROSSING != 0 && w.roads.walk_rev[i] > i as u32 => {
                    let l = e.len;
                    let d = w.roads.dir[i];
                    let mut s = 1.5;
                    while s < l - 1.5 {
                        c.line((a.0 + d.0 * s, a.1 + d.1 * s), (a.0 + d.0 * (s + 0.5), a.1 + d.1 * (s + 0.5)), e.hw, [150, 150, 148]);
                        s += 1.1;
                    }
                }
                2 if !walk && w.roads.rev[i] != NONE => c.line(a, b, 0.08, [170, 150, 80]),
                _ => {}
            }
        }
    }
    for b in &n.blocks {
        let p: Vec<(f32, f32)> = n.walls[b.first as usize..(b.first + b.count) as usize].iter().map(|w| (w.ax, w.az)).collect();
        let raised = b.bottom > n.height(p[0].0, p[0].1) + 1.0;
        c.poly(&p, if raised { [96, 84, 80] } else { [58, 48, 46] });
    }
    for (i, e) in n.edges.iter().enumerate() {
        let node_to = n.nodes[e.to as usize];
        if e.flags & ef::DRIVE != 0 && node_to.signal != NONE && near(node(e.from), node(e.to), c) {
            let col = match w.light(node_to.signal, e.flags).0 {
                Light::Green => [70, 230, 90],
                Light::Amber => [250, 200, 60],
                Light::Red => [240, 60, 50],
                Light::None => continue,
            };
            let (d, back) = (w.roads.dir[i], w.roads.stop_back[i]);
            let (x, z) = (node_to.x - d.0 * back, node_to.z - d.1 * back);
            c.line((x, z), (x - d.1 * e.hw, z + d.0 * e.hw), 0.25, col);
        }
    }
    for i in 0..w.slots.len() {
        let (s, a) = (&w.slots[i], &w.curr[i]);
        if s.role == Role::Free {
            continue;
        }
        let b = a.state & 0xff;
        if s.role == Role::Ped {
            let col = match b {
                bh::FLEE | bh::DODGE => [255, 90, 40],
                bh::COWER => [230, 130, 230],
                bh::DOWN => [120, 0, 0],
                bh::WAIT_CROSS => [250, 240, 120],
                bh::IDLE => [130, 170, 230],
                _ => [235, 235, 225],
            };
            c.disc(a.x, a.z, 0.33, col);
            continue;
        }
        let v = &w.vehs[i];
        if style.plans && v.mode != Mode::Parked && !v.path.is_empty() {
            let mut q = v.path.eval(v.s);
            for k in 1..16 {
                let p = v.path.eval((v.s + k as f32 * 1.5).min(v.path.end()));
                c.line(q, p, 0.1, [90, 190, 230]);
                q = p;
            }
        }
        let col = match b {
            _ if a.flags & flag::PURSUING != 0 => [40, 40, 220],
            bh::SIGNAL => [200, 80, 70],
            bh::YIELD => [230, 180, 60],
            bh::BLOCKED => [230, 60, 200],
            bh::SWERVE => [80, 220, 220],
            bh::MANOEUVRE => [150, 90, 230],
            bh::PARKED => [130, 130, 130],
            _ => [90, 200, 110],
        };
        let (dx, dz) = forward(a.yaw);
        let corner = |l: f32, o: f32| (a.x + dx * l - dz * o, a.z + dz * l + dx * o);
        c.poly(&[corner(s.hl, s.hw), corner(s.hl, -s.hw), corner(-s.hl, -s.hw), corner(-s.hl, s.hw)], col);
        c.poly(&[corner(s.hl * 0.55, s.hw * 0.8), corner(s.hl * 0.55, -s.hw * 0.8), corner(s.hl * 0.2, -s.hw * 0.8), corner(s.hl * 0.2, s.hw * 0.8)], [20, 24, 30]);
        if style.slots {
            c.label(a.x, a.z, &format!("{i}"), 1, [255, 255, 255]);
        }
    }
    let p = &w.player;
    if p.known {
        c.disc(p.x, p.z, 0.9, [255, 255, 255]);
        c.disc(p.x, p.z, 0.65, [230, 30, 30]);
        c.line((p.x, p.z), (p.x + p.tx * 2.2, p.z + p.tz * 2.2), 0.15, [255, 255, 255]);
    }
}

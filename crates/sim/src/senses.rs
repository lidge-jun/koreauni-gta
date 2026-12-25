//! What a pursuer can see. Walls, roofs, terrain, long vehicles and dense crowds all give cover.
use crate::grid::*;
use crate::math::*;
use crate::world::*;

/// Height above which a body hides what is behind it.
const TALL: f32 = 2.8;

impl World {
    /// Can the unit see the player right now? half is the half view angle in radians.
    pub fn sees_player(&self, i: usize, range: f32, half: f32, eye: f32, flying: bool) -> bool {
        let p = &self.player;
        if !p.known {
            return false;
        }
        let a = &self.curr[i];
        let (dx, dz, d) = unit(p.x - a.x, p.z - a.z);
        if d > range {
            return false;
        }
        if d > 6.0 {
            let (fx, fz) = forward(a.yaw);
            let (_, c) = sin_cos(half.min(PI));
            if fx * dx + fz * dz < c {
                return false;
            }
        }
        let from = [a.x, a.y + eye, a.z];
        let open = self.nav.sight(from, [p.x, p.y + 1.55, p.z]) || self.nav.sight(from, [p.x, p.y + 0.8, p.z]);
        open && (flying || !self.covered_by_bodies(i, d, dx, dz))
    }

    fn covered_by_bodies(&self, i: usize, d: f32, dx: f32, dz: f32) -> bool {
        let (a, p) = (&self.curr[i], &self.player);
        let mut people = 0;
        let mut tall = false;
        let steps = (d / 8.0).ceil().max(1.0);
        let mut seen = [NO_SLOT; 12];
        let mut count = 0;
        for k in 0..steps as i32 {
            let t = (k as f32 + 0.5) / steps * d;
            self.grid.near(a.x + dx * t, a.z + dz * t, d / steps * 0.5 + 6.0, |b, q| {
                // Nobody loses sight of the player because the eagle sits next to him.
                let flyer = q.slot != NO_SLOT && self.slots[q.slot as usize].role == Role::Flyer;
                if q.slot == i as u32 || flyer || q.kind == BodyKind::Player || (q.y - a.y).abs() > 4.0 {
                    return;
                }
                let along = (q.x - a.x) * dx + (q.z - a.z) * dz;
                let lat = -(q.x - a.x) * dz + (q.z - a.z) * dx;
                if along < 1.0 || along > d - 0.6 {
                    return;
                }
                if q.hl > 0.45 {
                    let (_, half) = q.extent(dx, dz);
                    let height = if q.slot == NO_SLOT { 1.6 } else { crate::archetype::get(self.slots[q.slot as usize].arch).height };
                    tall |= height > TALL && lat.abs() < half - 0.2;
                } else if d > 8.0 && lat.abs() < 0.42 && count < seen.len() && !seen[..count].contains(&b) {
                    seen[count] = b;
                    count += 1;
                    people += 1;
                }
            });
        }
        let _ = p;
        tall || people >= 3
    }
}

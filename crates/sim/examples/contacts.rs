//! How often and how deep do vehicles overlap? contacts minutes seeds [nav.bin x z]
#[path = "../tests/common/mod.rs"]
mod common;
use anam_sim::grid::Body;
use anam_sim::math::*;
use anam_sim::nav::Nav;
use anam_sim::world::*;
use common::*;

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (minutes, seeds) = (a[0].parse::<u32>().unwrap(), a[1].parse::<u32>().unwrap());
    let map = a.get(2).map(|f| Nav::parse(&std::fs::read(f).unwrap()).unwrap());
    for seed in 1..=seeds {
        let mut d = Driver::new(match &map {
            Some(n) => World::new(n.clone(), seed, 512, 256, 256),
            None => world(1 + seed % 4, seed).1,
        });
        if map.is_some() {
            d.place(a[3].parse().unwrap(), a[4].parse().unwrap());
        } else {
            Stroll::new(&mut d, seed, 0.0, 0.0);
        }
        d.density(80, 200);
        let mut long = std::collections::BTreeMap::new();
        let (mut worst, mut deep, mut samples, mut total) = (0.0f32, 0u32, 0u32, 0u32);
        for t in 0..minutes * 3600 {
            d.step();
            if t % 10 != 0 {
                continue;
            }
            let v = d.vehicles();
            total += v.len() as u32;
            let body = |i: usize| {
                let (q, s) = (&d.w.curr[i], &d.w.slots[i]);
                let (dx, dz) = forward(q.yaw);
                Body { x: q.x, y: q.y, z: q.z, dx, dz, hl: s.hl, hw: s.hw, ..Default::default() }
            };
            for (k, &i) in v.iter().enumerate() {
                for &j in &v[k + 1..] {
                    let (p, q) = (body(i), body(j));
                    if dist2(p.x, p.z, q.x, q.z) > 150.0 || (p.y - q.y).abs() > 2.0 || !p.overlaps(&q, 0.0) {
                        continue;
                    }
                    samples += 1;
                    let mut o = 0.0;
                    let slim = |b: &Body, o: f32| Body { hl: b.hl - o * 0.5, hw: b.hw - o * 0.5, ..*b };
                    while o < 0.7 && slim(&p, o).overlaps(&slim(&q, o), 0.0) {
                        o += 0.02;
                    }
                    let n = long.entry((d.w.curr[i].id, d.w.curr[j].id)).or_insert(0u32);
                    *n += 1;
                    if *n == 30 {
                        for k in [i, j] {
                            let (q, v) = (&d.w.curr[k], &d.w.vehs[k]);
                            println!("   {:.0} s depth {o:.2}: arch {} at {:.1},{:.1} yaw {:.2} v {:.1} {:?} off {:.1}>{:.1} hold {} edge {} hw {:.1} cluster {} gate {} state {} age {:.0}", t as f32 / 60.0, d.w.slots[k].arch, q.x, q.z, q.yaw, q.speed, v.mode, v.off, v.off_to, v.holding, q.state >> 8, d.w.nav.edges.get((q.state >> 8) as usize).map_or(0.0, |e| e.hw), v.gate_count > 0 && v.gates[0].granted && v.bumper() > v.gates[0].s_in, v.gates[0].granted, q.state & 255, d.w.slots[k].still);
                        }
                    }
                    worst = worst.max(o);
                    deep += (o > 0.3) as u32;
                }
            }
        }
        println!("seed {seed}: overlapping {:.3} % of vehicle time, deeper than 0.3 m {:.4} %, worst {worst:.2} m", samples as f32 * 200.0 / total as f32, deep as f32 * 200.0 / total as f32);
    }
}

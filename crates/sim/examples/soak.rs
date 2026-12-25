//! Ten simulated minutes of traffic and crowd with statistics.
//! cargo run --release -p anam-sim --features town --example soak -- [seed] [minutes] [nav.bin]
#[path = "../tests/common/mod.rs"]
mod common;
#[path = "../tests/common/draw.rs"]
mod draw;

use anam_sim::abi::*;
use anam_sim::math::*;
use anam_sim::nav::{edge_flag as ef, Nav};
use anam_sim::world::*;
use common::*;

fn main() {
    let arg: Vec<String> = std::env::args().skip(1).collect();
    let seed: u32 = arg.first().map_or(1, |a| a.parse().unwrap());
    let minutes: u32 = arg.get(1).map_or(10, |a| a.parse().unwrap());
    let w = match arg.get(2) {
        Some(f) => World::new(Nav::parse(&std::fs::read(f).unwrap()).unwrap(), seed, 512, 256, 256),
        None => world(seed, seed).1,
    };
    let mut d = Driver::new(w);
    let mut walk = Stroll::new(&mut d, seed, 0.0, 0.0);
    d.density(80, 200);
    let n = d.w.slots.len();
    let mut mark = vec![(0.0f32, 0.0f32, 0u32, 0u32); n];
    let mut free_wait = vec![0u32; n];
    let (mut raw, mut worst_share) = (0u32, 0usize);
    let mut told = vec![];
    let (mut sum, mut long) = (0u64, 0usize);
    let mut stuck = std::collections::BTreeSet::new();
    let (mut speed, mut samples, mut wall, mut inside, mut overlap) = (0.0f64, 0u64, 0u32, 0u32, 0u32);
    let mut low = (u32::MAX, u32::MAX);
    let mut kinds = [0u64; 64];
    let mut deep = vec![];
    let (mut heads, mut shots) = (vec![], vec![]);
    // WATCH=slot,slot,from,to prints those vehicles every sixth tick between two times in seconds.
    let watch: Vec<f32> = std::env::var("WATCH").map_or(vec![], |s| s.split(',').map(|v| v.parse().unwrap()).collect());
    let t0 = std::time::Instant::now();
    for _ in 0..minutes * 3600 {
        walk.step(&mut d, 3.0);
        d.step();
        let t = d.tick;
        if watch.len() == 4 && t % 6 == 0 && (watch[2]..watch[3]).contains(&(t as f32 / 60.0)) {
            for &i in &watch[..2] {
                let (v, a) = (&d.w.vehs[i as usize], d.w.curr[i as usize]);
                if v.path.is_empty() { continue }
                let n = d.w.nav.edges[v.edge() as usize];
                println!("{:.1} s slot {i} arch {} ({:.1}, {:.1}) yaw {:.2} v {:.1} state {} edge {} hw {} lanes {:?}>{:?} off {:.1}>{:.1} merging {:.1} gap {:.1} lead {} gate {:?} light {:?} asks {} wait {:.1} for {}", t as f32 / 60.0, a.arch & 0xffff, a.x, a.z, a.yaw, v.v, a.state & 0xff, v.edge(), n.hw, &v.lane_in[..3], &v.lane_out[..3], v.off, v.off_to, v.merging, v.lead.gap.min(999.0), v.lead.body.slot as i32, (v.gate_count > 0).then(|| (v.gates[0].cluster, v.gates[0].s_in - v.bumper(), v.gates[0].granted)), (v.gate_count > 0).then(|| d.w.light(v.gates[0].signal, v.gates[0].bits)), v.asks, v.gate_wait, v.waits_for as i32);
            }
        }

        if t > 600 {
            low = (low.0.min(d.w.vehicles), low.1.min(d.w.walkers));
        }
        for i in 0..n {
            let a = d.w.curr[i];
            if d.w.slots[i].role != Role::Vehicle {
                mark[i].3 = 0;
                continue;
            }
            if mark[i].3 != a.id || dist(mark[i].0, mark[i].1, a.x, a.z) > 2.0 {
                mark[i] = (a.x, a.z, t, a.id);
                free_wait[i] = 0;
                continue;
            }
            raw += (t - mark[i].2 == 1800) as u32;
            free_wait[i] += !d.w.vehs[i].red as u32;
            if free_wait[i] == 1800 && !d.w.vehs[i].red {
                let id = a.id;
                // Follow the queue to its head.
                let mut h = i;
                for _ in 0..20 {
                    let l = &d.w.vehs[h].lead;
                    if l.gap > 6.0 || l.body.slot as usize >= n || d.w.slots[l.body.slot as usize].role != Role::Vehicle { break }
                    h = l.body.slot as usize;
                }


                let seen = heads.iter().any(|q: &(usize, u32)| q.0 == h && t - q.1 < 2400);
                if !seen {
                    heads.push((h, t));
                    if shots.len() < 9 {
                        let mut c = draw::Canvas::new(416, 416, d.w.curr[h].x, d.w.curr[h].z, 416.0 / 44.0);
                        draw::draw(&d.w, &mut c, &draw::Style { slots: true, plans: true });
                        c.text(4, 4, &format!("{:.0} s head {h}", t as f32 / 60.0), 2, [255, 255, 255]);
                        shots.push(c);
                    }
                }
                let i = h;
                let a = d.w.curr[i];
                let v = &d.w.vehs[i];
                if !seen && heads.len() < 16 { println!("stuck at {:>5.0} s: head {i} arch {} ({:.0}, {:.0}) state {} mode {:?} gap {:.1} on slot {} blocked {:.0} gate wait {:.1} waits for {}", t as f32 / 60.0, a.arch & 0xffff, a.x, a.z, a.state & 0xff, v.mode, v.lead.gap.min(999.0), v.lead.body.slot as i32, v.blocked, v.gate_wait, v.waits_for as i32);
                    let b = v.lead.body;
                    if v.lead.gap < 6.0 && b.slot < 512 && d.w.slots[b.slot as usize].role == Role::Ped { println!("    pedestrian: {:?} at ({:.1}, {:.1}) v {:.2} still {:.1}", d.w.peds[b.slot as usize], b.x, b.z, len(b.vx, b.vz), d.w.slots[b.slot as usize].still) }
                }
                stuck.insert(id);
            }
        }
        if std::env::var("RIGHTS").is_ok() {
            for i in d.vehicles() {
                let v = &d.w.vehs[i];
                if v.mode != anam_sim::traffic::Mode::Drive || v.gate_count == 0 || v.v < 0.5 { continue }
                let g = v.gates[0];
                if v.bumper() > g.s_in + 1.5 && v.bumper() - v.base - 2.0 * v.over < g.s_out && !d.w.grants.iter().any(|q| q.slot == i as u32 && q.cluster == g.cluster) && !told.contains(&(i, d.w.curr[i].id, g.cluster)) {
                    told.push((i, d.w.curr[i].id, g.cluster));
                    println!("without right at {:.1} s: slot {i} v {:.1} bumper {:.1} past the line, gate granted {} wait {:.1} forced {} age {}", t as f32 / 60.0, v.v, v.bumper() - g.s_in, g.granted, v.gate_wait, v.forced, v.path.start());
                }
            }
        }
        let now = (0..n).filter(|&i| free_wait[i] >= 1800 && d.w.slots[i].role == Role::Vehicle).count();
        long += (0..n).filter(|&i| free_wait[i] == 3600 && !d.w.vehs[i].red && d.w.slots[i].role == Role::Vehicle).count();
        worst_share = worst_share.max(now);
        sum += now as u64;
        if t % 10 == 0 {

            for i in d.active() {
                kinds[(d.w.curr[i].state & 63) as usize] += 1;
                let o = wall_overlap(&d.w, i);
                if o > 0.05 {
                    if o > 8.0 { inside += 1 } else { wall += 1 }
                    if deep.len() < 12 {
                        let a = d.w.curr[i];
                        deep.push(format!("  wall {o:.2} m: slot {i} arch {} ({:.1}, {:.1}) state {} at {:.1} s", a.arch & 0xffff, a.x, a.z, a.state & 0xff, t as f32 / 60.0));
                    }
                }
            }
            let v = d.vehicles();
            for (k, &i) in v.iter().enumerate() {
                speed += d.w.curr[i].speed.abs() as f64;
                samples += 1;
                let a = d.w.grid.slot_body(i as u32).copied();
                for &j in &v[k + 1..] {
                    if let (Some(a), Some(b)) = (a, d.w.grid.slot_body(j as u32)) {
                        if dist2(a.x, a.z, b.x, b.z) < 150.0 && (a.y - b.y).abs() < 3.0 && a.overlaps(b, 0.05) {
                            overlap += 1;
                            if deep.len() < 24 {
                                deep.push(format!("  overlap: {i} state {} v {:.1} and {j} state {} v {:.1} at ({:.0}, {:.0}) {:.1} s", d.behaviour(i), d.w.vehs[i].v, d.behaviour(j), d.w.vehs[j].v, a.x, a.z, t as f32 / 60.0));
                            }
                        }
                    }
                }
            }
        }
    }
    let secs = t0.elapsed().as_secs_f64();
    deep.iter().for_each(|l| println!("{l}"));
    let one_way = d.w.roads.drive_edges.iter().filter(|&&e| d.w.nav.edges[e as usize].flags & ef::DRIVE != 0 && d.w.roads.oneway(e)).count();
    println!("map: {} drive edges ({one_way} one-way), {} walk edges, {} junctions", d.w.roads.drive_edges.len(), d.w.roads.walk_edges.len(), d.w.roads.clusters.len());
    println!("stuck over 30 s: {} ({} removed while stuck), {:.1} % of 80", stuck.len(), d.w.removed_stuck, stuck.len() as f32 * 100.0 / 80.0);
    println!("separate blockages: {}; at any moment {:.2} % on average, {worst_share} at most; over 60 s: {long}; standing over 30 s with red lights included: {raw}", heads.len(), sum as f64 * 100.0 / (minutes * 3600) as f64 / 80.0);
    if let Ok(f) = std::env::var("SHOTS") {
        let mut s = draw::Canvas::new(1260, 1260, 0.0, 0.0, 1.0);
        shots.iter().enumerate().for_each(|(k, c)| s.paste(c, k % 3 * 420, k / 3 * 420));
        s.save(&f);
    }
    println!("lowest population after 10 s: {} vehicles, {} walkers", low.0, low.1);
    println!("mean vehicle speed {:.2} m/s, wall contacts {wall}, inside buildings {inside}, vehicle overlaps {overlap} of {samples} samples", speed / samples as f64);
    println!("honks {}, near misses {}, knocked down {}, spawned {}, removed {}", d.count(event::HONK), d.count(event::NEAR_MISS), d.count(event::DOWNED), d.count(event::SPAWNED), d.count(event::DESPAWNED));
    let total: u64 = kinds.iter().sum();
    println!("behaviour share: {}", kinds.iter().enumerate().filter(|k| *k.1 > 0).map(|(k, c)| format!("{k}:{:.1}%", *c as f64 * 100.0 / total as f64)).collect::<Vec<_>>().join(" "));
    println!("hash {:08x}, {:.3} ms per step including checks", d.w.state_hash(), secs * 1000.0 / (minutes * 3600) as f64);
}

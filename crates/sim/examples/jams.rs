//! Shows how jams begin on a map: jams file.bin [minutes] [how many per place]
//! With `play` as the last word, stuck vehicles are recycled as in the game and only those within 60 m count.
//! With 0 per place it prints the share of vehicles that stand for more than 30 s, for eight seeds at each place.

//! Stuck vehicles stay in place. Each line follows one stuck vehicle to whatever holds up the head of its queue.
#[path = "../tests/common/mod.rs"]
mod common;
use anam_sim::grid::BodyKind;
use anam_sim::math::*;
use anam_sim::nav::{edge_flag as ef, Nav, NONE};
use anam_sim::world::*;
use common::*;

/// Signals keep a queue for up to 45 s, so vehicles held by a red light do not count.
fn summary(nav: &Nav, roads: &anam_sim::roads::Roads, side: &[u32], minutes: u32, play: bool) {
    let mut all = 0.0;
    for k in 0..4usize {
        let e = side[(side.len() / 9 * (2 * k + 1)).min(side.len() - 1)];
        let s = nav.nodes[nav.edges[e as usize].from as usize];
        let shares: Vec<(f64, f64)> = (0..2u32).flat_map(|half| std::thread::scope(|t| {
            let runs: Vec<_> = (half * 4..half * 4 + 4).map(|seed| t.spawn(move || {
                let mut d = Driver::new(World::with_roads(nav.clone(), roads.clone(), 100 + seed, 512, 256, 256));
                d.w.keep_stuck = !play;
                d.place(s.x, s.z);
                d.density(80, 200);
                let (mut stuck, mut total, mut speed) = (0u64, 0u64, 0.0f64);
                for i in 0..minutes * 3600 {
                    let (sn, cs) = sin_cos((i as f32 * 0.01) % TAU);
                    d.walk_to(s.x + sn * 3.0, s.z + cs * 3.0, 1.0);
                    d.step();
                    d.log.clear();
                    if i % 30 == 0 {
                        for j in d.vehicles() {
                            if play && dist(d.w.curr[j].x, d.w.curr[j].z, s.x, s.z) > 60.0 {
                                continue;
                            }
                            total += 1;
                            stuck += (d.w.slots[j].still > 30.0 && !d.w.vehs[j].red) as u64;
                            speed += d.w.vehs[j].v as f64;
                        }
                    }
                }
                (stuck as f64 / total as f64 * 100.0, speed / total as f64)
            })).collect();
            runs.into_iter().map(|r| r.join().unwrap()).collect::<Vec<_>>()
        })).collect();
        let mean = shares.iter().map(|q| q.0).sum::<f64>() / 8.0;
        all += mean / 4.0;
        println!("place {k}: stuck {mean:5.1} % ({}), {:.1} m/s", shares.iter().map(|q| format!("{:.0}", q.0)).collect::<Vec<_>>().join(" "), shares.iter().map(|q| q.1).sum::<f64>() / 8.0);
    }
    println!("ALL {all:.1} %");
}


fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let nav = Nav::parse(&std::fs::read(&a[0]).expect("file")).expect("nav");
    let minutes: u32 = a.get(1).map_or(5, |s| s.parse().unwrap());
    let show: u32 = a.get(2).map_or(5, |s| s.parse().unwrap());
    let w = World::new(nav, 1, 512, 256, 256);
    let (nav, roads) = (w.nav.clone(), w.roads.clone());
    let side: Vec<u32> = roads.walk_edges.iter().copied().filter(|&e| nav.edges[e as usize].flags & ef::SIDEWALK != 0 && roads.walk_main[nav.edges[e as usize].from as usize]).collect();
    if show == 0 {
        summary(&nav, &roads, &side, minutes, a.get(3).is_some_and(|s| s == "play"));
        return;
    }
    for k in 0..4u32 {
        let e = side[(side.len() / 9 * (2 * k as usize + 1)).min(side.len() - 1)];
        let s = nav.nodes[nav.edges[e as usize].from as usize];
        let mut d = Driver::new(World::with_roads(nav.clone(), roads.clone(), 10 + k, 512, 256, 256));
        d.w.keep_stuck = true;
        d.place(s.x, s.z);
        d.density(80, 200);
        let mut told = 0;



        println!("place {k}");
        for i in 0..minutes * 3600 {
            let (sn, cs) = sin_cos((i as f32 * 0.01) % TAU);
            d.walk_to(s.x + sn * 3.0, s.z + cs * 3.0, 1.0);
            d.step();
            d.log.clear();

            for j in d.vehicles() {
                let still = d.w.slots[j].still;
                if told >= show || !(20.0..20.0 + 1.0 / 60.0).contains(&still) {
                    continue;
                }
                told += 1;

                println!("  {:.0} s", i as f32 / 60.0);
                let (mut h, mut seen) = (j, Vec::new());
                loop {
                    let (v, q, l) = (&d.w.vehs[h], &d.w.curr[h], &d.w.vehs[h].lead);
                    let g = &v.gates[0];
                    let at_gate = v.gate_count > 0 && !g.granted && g.s_in - v.bumper() < 4.0;
                    let e = v.edge();
                    println!("    {h} at {:.0},{:.0} yaw {:.1} {:?} still {:.0} hw {:.1} lanes {} off {:.1} | lead {:?} gap {:.1} slot {} | gate {at_gate} dist {:.1} box {:.0} waits {} asks {} | red {} cross {:.0} gate {:.0} span {}",
                        q.x, q.z, q.yaw, v.mode, d.w.slots[h].still, if e == NONE { 0.0 } else { nav.edges[e as usize].hw }, if e == NONE { 0 } else { roads.lanes[e as usize] }, v.off, l.body.kind, l.gap, l.body.slot as i32, g.s_in - v.bumper(), g.s_out - g.s_in, v.waits_for as i32, v.asks, v.red, v.cross_wait, v.gate_wait, v.gate_span);
                    seen.push(h);
                    let next = if at_gate && v.waits_for != NONE { v.waits_for } else if l.gap < 30.0 && l.body.kind == BodyKind::Vehicle { l.body.slot } else { NONE };
                    if next == NONE && l.gap > 30.0 && v.route_len > 0 {
                        let last = v.route[v.route_len as usize - 1];
                        println!("      left {:.1} class {} arch {} route {} built {} exit {} open next {} stops {} hold {} still kept {} free path {}", v.path.end() - v.s, v.class, d.w.slots[h].arch, v.route_len, v.built, roads.exit[v.class as usize][last as usize], roads.drive_edges.iter().filter(|&&q| nav.edges[q as usize].from == nav.edges[last as usize].to && roads.open[v.class as usize][q as usize]).count(), v.stop_count, v.holding, d.w.slots[h].kept, v.path.free());
                        for g in &v.gates[..v.gate_count as usize] {
                            println!("      gate in {:.1} out {:.1} granted {} bumper {:.1} v {:.2}", g.s_in, g.s_out, g.granted, v.bumper(), v.v);
                        }
                    }
                    if next == NONE || d.w.slots[next as usize].role != Role::Vehicle {

                        break;
                    }
                    if seen.contains(&(next as usize)) {
                        println!("    CIRCLE back to {next}");
                        break;
                    }
                    h = next as usize;
                }
            }
        }

    }
}

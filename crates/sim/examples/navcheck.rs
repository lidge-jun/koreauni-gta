//! Reports on any nav.bin and plays ordinary traffic on it: navcheck file.bin [minutes] [keep]
//! With `keep`, stuck vehicles are not recycled, so the figures show every jam.
#[path = "../tests/common/mod.rs"]
mod common;
use anam_sim::abi::*;
use anam_sim::math::*;
use anam_sim::nav::{edge_flag as ef, Nav, NONE};
use anam_sim::world::*;
use common::*;
use std::time::Instant;

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let bytes = std::fs::read(&a[0]).expect("file");
    let t = Instant::now();
    let n = match Nav::parse(&bytes) {
        Ok(n) => n,
        Err(e) => {
            println!("REFUSED: {e}");
            std::process::exit(1);
        }
    };
    println!("{} bytes, parsed in {:.0} ms", bytes.len(), t.elapsed().as_secs_f64() * 1e3);
    println!("nodes {} edges {} walls {} signals {} buildings {} terrain {}x{} at {} m from {:.0},{:.0}", n.nodes.len(), n.edges.len(), n.walls.len(), n.signals.len(), n.blocks.len(), n.nx, n.nz, n.step, n.x0, n.z0);
    for (name, bit) in [("drive", ef::DRIVE), ("walk", ef::WALK), ("crossing", ef::CROSSING), ("stairs", ef::STAIRS), ("sidewalk", ef::SIDEWALK), ("phase A", ef::PHASE_A), ("phase B", ef::PHASE_B)] {
        let q: Vec<_> = n.edges.iter().filter(|e| e.flags & bit != 0).collect();
        println!("  {name:9} {:6} edges {:8.0} m", q.len(), q.iter().map(|e| e.len).sum::<f32>());
    }
    let t = Instant::now();
    let w = World::new(n, 1, 512, 256, 256);
    println!("roads analysed in {:.0} ms, {} clusters, largest radius {:.0} m", t.elapsed().as_secs_f64() * 1e3, w.roads.clusters.len(), w.roads.clusters.iter().map(|c| c.radius).fold(0.0, f32::max));
    let total: f32 = w.roads.drive_edges.iter().map(|&e| w.nav.edges[e as usize].len).sum();
    for (c, name) in ["two wheels", "cars", "buses"].iter().enumerate() {
        let open: f32 = w.roads.drive_edges.iter().filter(|&&e| w.roads.open[c][e as usize]).map(|&e| w.nav.edges[e as usize].len).sum();
        println!("  open to {name:10} {:5.1} % of the road length", open / total * 100.0);
    }

    let walk: f32 = w.roads.walk_edges.iter().map(|&e| w.nav.edges[e as usize].len).sum();
    let main: f32 = w.roads.walk_edges.iter().filter(|&&e| w.roads.walk_main[w.nav.edges[e as usize].from as usize]).map(|&e| w.nav.edges[e as usize].len).sum();
    println!("  main walking network {:.1} % of {:.0} m, elevated edges {}", main / walk * 100.0, walk, w.roads.elevated.iter().filter(|&&q| q).count());

    let minutes: u32 = a.get(1).map_or(3, |s| s.parse().unwrap());
    let nav = w.nav.clone();
    let roads = w.roads.clone();
    drop(w);
    // Several places, spread over the pavements.
    let side: Vec<u32> = roads.walk_edges.iter().copied().filter(|&e| nav.edges[e as usize].flags & ef::SIDEWALK != 0 && roads.walk_main[nav.edges[e as usize].from as usize]).collect();
    let pick = if side.is_empty() { &roads.walk_edges } else { &side };
    for k in 0..4u32 {
        let e = pick[(pick.len() / 9 * (2 * k as usize + 1)).min(pick.len() - 1)];
        let s = nav.nodes[nav.edges[e as usize].from as usize];
        let mut d = Driver::new(World::with_roads(nav.clone(), roads.clone(), 10 + k, 512, 256, 256));
        d.w.keep_stuck = a.get(2).is_some_and(|s| s == "keep");
        d.place(s.x, s.z);
        d.density(80, 200);
        let (mut deep, mut who, mut worst_stuck, mut stuck_sum, mut speed, mut n_speed) = (0.0f32, String::new(), 0, 0u64, 0.0f64, 0u64);
        let mut reasons: std::collections::BTreeMap<String, u32> = Default::default();
        let mut times = Vec::with_capacity((minutes * 3600) as usize);
        let (mut cars, mut people) = (0, 0);
        for i in 0..minutes * 3600 {
            let a = i as f32 * 0.01;
            let (sn, cs) = sin_cos(a % TAU);
            d.walk_to(s.x + sn * 3.0, s.z + cs * 3.0, 1.0);
            let t = Instant::now();
            d.step();
            times.push(t.elapsed().as_secs_f32() * 1e3);
            d.log.clear();
            if i % 30 == 0 {
                let mut stuck = 0;
                for j in d.active().collect::<Vec<_>>() {
                    let o = wall_overlap(&d.w, j);
                    if o > deep {
                        let q = &d.w.curr[j];
                        deep = o;
                        who = format!("arch {} at {:.1},{:.1} edge {} mode {:?}", d.w.slots[j].arch, q.x, q.z, q.state >> 8, d.w.vehs[j].mode);
                    }
                    if d.w.slots[j].role == Role::Vehicle {
                        stuck += (d.w.slots[j].still > 30.0) as u32;
                        if d.w.slots[j].still > 30.0 && d.w.slots[j].still < 30.51 {
                            // The head of the queue tells the reason.
                            let mut h = j;
                            for _ in 0..20 {
                                let l = &d.w.vehs[h].lead;
                                if l.gap > 5.0 || l.body.slot == u32::MAX || d.w.slots[l.body.slot as usize].role != Role::Vehicle || l.body.slot as usize == j {
                                    break;
                                }
                                h = l.body.slot as usize;
                            }
                            let (v, q) = (&d.w.vehs[h], &d.w.curr[h]);
                            let e = v.edge();
                            let exit = e != NONE && d.w.roads.exit[v.class as usize][e as usize];
                            let g = &v.gates[0];
                            let ring = v.waits_for != NONE && v.gate_count > 0 && !g.granted;
                            let ped = if v.lead.gap < 9.0 && v.lead.body.kind == anam_sim::grid::BodyKind::Ped && v.lead.body.slot != u32::MAX {
                                let k = v.lead.body.slot as usize;
                                let p = &d.w.peds[k];
                                format!("PED {:?} still {:.0} gap {:.0} lat {:.0} edge flags {} cross {} wait {} leader {}", p.mood, d.w.slots[k].still / 10.0, v.lead.gap, v.lead.lat, if p.edge == NONE { 0 } else { d.w.nav.edges[p.edge as usize].flags }, p.on_cross != NONE, p.wait_cross != NONE, p.leader != NONE)
                            } else {
                                format!("bits {} light {:?} lead gap {} v {:.0} past line {} at exit {} same way {} span {} class {} cross_wait {:.0} gate_wait {:.0} asks {} waits for {}", v.gates[0].bits, d.w.light(v.gates[0].signal, v.gates[0].bits).0, if v.lead.gap > 60.0 { "none".into() } else { format!("{:.0} {:?}", v.lead.gap / 3.0, v.lead.body.kind) }, v.lead.v, v.lead.s > v.gates[0].s_in + 1.0, v.lead.s > v.gates[0].s_out - 2.0, { let q = v.path.dir(v.gates[0].s_out.min(v.path.end())); v.lead.body.dx * q.0 + v.lead.body.dz * q.1 > 0.5 }, v.gate_span, v.class, v.cross_wait, v.gate_wait / 10.0, v.asks, if v.waits_for == NONE { "-".into() } else { format!("{:?} {:?}", d.w.slots[v.waits_for as usize].role, d.w.vehs[v.waits_for as usize].mode) })
                            };
                            let why = format!("{ped} | left {:.0} class {} exit {exit} state {} gate {} light {} lead {} blocked {:.0} at {:.0},{:.0} hw {:.1}", (v.path.end() - v.s) / 10.0, v.class, q.state & 0xff, v.gate_count > 0 && !g.granted && g.s_in - v.bumper() < 4.0, g.signal != NONE, if v.lead.gap < 5.0 { format!("{:?}", v.lead.body.kind) } else { "none".into() }, v.blocked, q.x / 5.0, q.z / 5.0, if e == NONE { 0.0 } else { d.w.nav.edges[e as usize].hw });
                            let _ = ring;
                            *reasons.entry(why).or_insert(0) += 1;
                        }

                        speed += d.w.curr[j].speed.abs() as f64;
                        n_speed += 1;
                    }
                }
                worst_stuck = worst_stuck.max(stuck);
                stuck_sum += stuck as u64;
                cars = d.w.vehicles;
                people = d.w.walkers;
            }
        }
        times.sort_by(f32::total_cmp);
        let p = |q: f32| times[((times.len() - 1) as f32 * q) as usize];
        println!("place {k} at {:.0},{:.0}: {cars} vehicles (room for {}) {people} people, mean speed {:.1} m/s, stuck {:.1} mean {worst_stuck} most, removed while stuck {}, deepest wall contact {deep:.2} m {who}", s.x, s.z, d.w.room, speed / n_speed.max(1) as f64, stuck_sum as f64 / (minutes * 120) as f64, d.w.removed_stuck);
        let mut list: Vec<_> = reasons.into_iter().collect();
        list.sort_by(|a, b| b.1.cmp(&a.1));
        for (r, n) in list.iter().take(9) {
            println!("        {n} x {r}");
        }
        println!("        step p50 {:.3} p95 {:.3} p99 {:.3} most {:.3} ms", p(0.5), p(0.95), p(0.99), p(1.0));
    }
    let _ = (NONE, op::DENSITY);
}

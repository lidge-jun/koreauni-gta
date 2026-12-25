//! Chases on a real map: mapchase nav.bin [places] [levels, such as 3,5]

//! For every level: a careless jogger, a runner who keeps going, and the cost of a tick.
#[path = "../tests/common/mod.rs"]
mod common;
use anam_sim::abi::*;
use anam_sim::math::*;
use anam_sim::nav::{edge_flag as ef, Nav};

use anam_sim::world::*;
use common::chase::*;
use common::*;
use std::time::Instant;

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let n = Nav::parse(&std::fs::read(&a[0]).unwrap()).unwrap();
    let roads = anam_sim::roads::Roads::build(&n);
    let places: usize = a.get(1).map_or(8, |s| s.parse().unwrap());
    let (x1, z1) = (n.x0 + (n.nx - 1) as f32 * n.step, n.z0 + (n.nz - 1) as f32 * n.step);
    // Pavements in the playable middle of the map.
    let side: Vec<u32> = roads.walk_edges.iter().copied().filter(|&e| {
        let (d, q) = (n.edges[e as usize], n.nodes[n.edges[e as usize].from as usize]);
        d.flags & ef::SIDEWALK != 0 && d.len > 6.0 && roads.walk_main[d.from as usize] && (q.x - n.x0).min(x1 - q.x).min(q.z - n.z0).min(z1 - q.z) > 250.0
    }).collect();
    let levels: Vec<u32> = a.get(2).map_or(vec![1, 2, 3, 4, 5], |s| s.split(',').map(|q| q.parse().unwrap()).collect());
    for level in levels {
        for script in ["jog", "run", "evade"] {
            let (mut caught, mut away, mut found, mut deep) = (0, 0, 0.0, 0.0f32);
            let mut times = vec![];
            let mut slow = std::collections::BTreeMap::new();
            let (mut pressed, mut ticks, mut fast, mut moving) = (0u32, 0u32, 0.0f64, 0u32);
            // Three or more pursuit vehicles that hardly move within 90 m: the player sees a queue.
            let mut queue = 0u32;
            for k in 0..places {
                let e = n.edges[side[(k * 7919 + 131) % side.len()] as usize];
                let ends = [e.from, e.to].map(|q| (n.nodes[q as usize].x, n.nodes[q as usize].z));
                let mut d = Driver::new(World::with_roads(n.clone(), roads.clone(), k as u32 + 1, 512, 256, 256));
                d.place(ends[0].0, ends[0].1);
                d.density(80, 200);
                d.run(150);
                warn(&mut d, level);
                let far = n.nodes[n.edges[side[(k * 104729 + 977) % side.len()] as usize].from as usize];
                let mut run = Runner::new(route(&d.w, ends[0], (far.x, far.z), true));
                let mut first = None;
                let mut dodge = Dodger::new(&d);
                for t in 0..240 * 60u32 {
                    if script == "jog" {
                        let q = ends[(t / 600 % 2) as usize];
                        d.walk_to(q.0, q.1, 3.2);
                    } else if script == "evade" && first.is_some() {
                        let v = run.breath();
                        dodge.step(&mut d, v);
                    } else if first.is_some() {
                        let v = run.breath();
                        run.step(&mut d, v);
                    }
                    let c = Instant::now();
                    d.step();
                    times.push(c.elapsed().as_secs_f32() * 1e3);
                    if first.is_none() && d.w.pursuit.engaged {
                        first = Some(t);
                        found += t as f32 / 60.0;
                    }
                    if t % 30 == 0 && d.w.pursuit.team == anam_sim::pursuit::Team::Chase {
                        let u: Vec<usize> = units(&d).into_iter().filter(|&i| d.w.slots[i].role != Role::Flyer).collect();
                        ticks += 1;
                        queue += (u.iter().filter(|&&i| d.w.slots[i].role == Role::Vehicle && d.w.units[i].duty == anam_sim::pursuit::Duty::Active && d.w.curr[i].speed.abs() < 1.5 && dist(d.w.curr[i].x, d.w.curr[i].z, d.player.x, d.player.z) < 90.0).count() >= 3) as u32;

                        pressed += u.iter().any(|&i| dist(d.w.curr[i].x, d.w.curr[i].z, d.player.x, d.player.z) < 30.0) as u32;
                        for i in u {
                            if d.w.slots[i].role == Role::Vehicle && d.w.units[i].duty == anam_sim::pursuit::Duty::Active {
                                fast += d.w.curr[i].speed.abs() as f64;
                                moving += 1;
                                let (v, q) = (&d.w.vehs[i], &d.w.units[i]);
                                let why = if v.v > 5.0 { "fast" } else if v.mode != anam_sim::traffic::Mode::Drive { "manoeuvre" } else if q.turning { "wants to turn" } else if q.halt { "crew stop" } else if v.lead.gap < 8.0 { match v.lead.body.kind { anam_sim::grid::BodyKind::Ped => "behind person", anam_sim::grid::BodyKind::Player => "at player", _ => if v.lead.body.slot != u32::MAX && d.w.units[v.lead.body.slot as usize].on { "behind unit" } else { "behind car" } } } else if v.gate_count > 0 && !v.gates[0].granted && v.gates[0].s_in - v.bumper() < 8.0 { "junction" } else if d.w.unit_left(i).is_some_and(|l| l < 8.0) { "at post" } else if v.bends[..v.bend_count as usize].iter().any(|b| (b.s - v.s).abs() < 8.0) { "bend" } else { "other" };
                                *slow.entry(why).or_insert(0u32) += 1;
                            }
                        }
                    }
                    if t % 6 == 0 {
                        for i in units(&d) {
                            if d.w.slots[i].role != Role::Flyer {
                                let o = wall_overlap(&d.w, i);
                                if o > 0.1 && (deep < 0.1 || (o > 0.4 && deep < 0.4) || (o > 5.0 && deep < 5.0)) {
                                    let (q, v) = (&d.w.curr[i], &d.w.vehs[i]);
                                    if d.w.slots[i].role == Role::Officer {
                                        let p = d.w.prev[i];
                                        println!("  officer {:?} before {:.2},{:.2},{:.2} ground {:.2} y {:.2} parent {} want {:?} mood {:?}", d.w.units[i].duty, p.x, p.y, p.z, d.w.nav.height(q.x, q.z), q.y, d.w.units[i].parent, d.w.units[i].want, d.w.peds[i].mood);
                                    }
                                    println!("  wall {o:.2} m: place {k} t {:.1} arch {} at {:.1},{:.1} yaw {:.2} v {:.1} mode {:?} off {:.2} to {:.2} edge {} hw {:.2} duty {:?} gear {} state {} tries {}", t as f32 / 60.0, d.w.slots[i].arch, q.x, q.z, q.yaw, q.speed, v.mode, v.off, v.off_to, q.state >> 8, d.w.nav.edges.get((q.state >> 8) as usize).map_or(0.0, |e| e.hw), d.w.units[i].duty, v.gear, q.state & 255, v.tries);
                                    println!("       s {:.1} ax f {:.1},{:.1} r {:.1},{:.1} points {:?}", v.s, v.ax.fx, v.ax.fz, v.ax.rx, v.ax.rz, v.path.points().iter().map(|p| ((p.x * 10.0).round() / 10.0, (p.z * 10.0).round() / 10.0, p.s.round(), p.edge)).collect::<Vec<_>>());
                                }
                                deep = deep.max(o);
                            }
                        }
                    }
                    if d.w.pursuit.level == 0 {
                        break;
                    }
                }
                caught += (d.w.pursuit.caught > 0) as u32;
                away += (d.w.pursuit.caught == 0 && d.w.pursuit.level == 0) as u32;
            }
            let all: u32 = slow.values().sum();
            println!("   {}", slow.iter().map(|(k, n)| format!("{k} {} %", n * 100 / all.max(1))).collect::<Vec<_>>().join(", "));
            times.sort_by(f32::total_cmp);
            println!("level {level} {script}: caught {caught}, away {away}, open {}, of {places}; a pursuer within 30 m {} % of the chase, vehicles at {:.1} m/s, a queue in {} % of it; found after {:.0} s, wall contact {deep:.2} m, step p50 {:.3} p99 {:.3} most {:.3} ms", places as u32 - caught - away, pressed * 100 / ticks.max(1), fast / moving.max(1) as f64, queue * 100 / ticks.max(1), found / places as f32, times[times.len() / 2], times[times.len() * 99 / 100], times[times.len() - 1]);
        }
    }
    let _ = (op::SPAWN, PI);
}

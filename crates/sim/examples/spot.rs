//! The same chase with many seeds: spot nav.bin level x z targetx targetz [seeds]
//! The player runs to the target when the chase begins and stands there, as in trace.
#[path = "../tests/common/mod.rs"]
mod common;
use anam_sim::math::dist;
use anam_sim::nav::{edge_flag as ef, Nav};
use anam_sim::pursuit::{Duty, Team};
use anam_sim::world::*;
use common::chase::*;
use common::*;

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let f = |i: usize| a[i].parse::<f32>().unwrap();
    let n = Nav::parse(&std::fs::read(&a[0]).unwrap()).unwrap();
    let roads = anam_sim::roads::Roads::build(&n);
    let seeds = a.get(6).map_or(16, |s| s.parse::<u32>().unwrap());
    let near = |x: f32, z: f32| {
        let e = roads.nearest(&n, x, z, 80.0, |e| n.edges[e as usize].flags & ef::SIDEWALK != 0).unwrap().0;
        let q = n.nodes[n.edges[e as usize].from as usize];
        (q.x, q.z)
    };
    let (from, to) = (near(f(2), f(3)), near(f(4), f(5)));
    let (mut caught, mut close_all, mut queue_all, mut all, mut far) = (0, 0, 0, 0, 0);
    // Highest speed on foot, from one tick to the next.
    let mut foot = 0.0f32;
    // Nearest pursuit vehicle that disappeared although nothing hid it from the player.
    let mut lost = 999.0f32;
    let mut line = Vec::new();
    for seed in 1..=seeds {
        let mut d = Driver::new(World::with_roads(n.clone(), roads.clone(), seed, 512, 256, 256));
        d.place(from.0, from.1);
        d.density(80, 200);
        d.run(180);
        warn(&mut d, f(1) as u32);
        let mut run = Runner::new(route(&d.w, from, to, true));
        let (mut began, mut nearest, mut close, mut queue, mut time) = (false, 999.0f32, 0, 0, 0);
        for t in 0..150 * 60u32 {
            began |= d.w.pursuit.team == Team::Chase;
            if began {
                let v = run.breath();
                run.step(&mut d, v);
            }
            let there: Vec<_> = units(&d).into_iter().filter(|&i| d.w.slots[i].role == Role::Vehicle).map(|i| (i, d.w.curr[i])).collect();
            d.step();
            for (i, q) in there {
                let p = &d.player;
                if d.w.curr[i].id != q.id && d.w.nav.sight([p.x, p.y + 1.6, p.z], [q.x, q.y + 1.2, q.z]) {
                    lost = lost.min(dist(q.x, q.z, p.x, p.z));
                }
            }
            for i in units(&d) {
                let (p, q) = (&d.w.prev[i], &d.w.curr[i]);
                if d.w.slots[i].role == Role::Officer && p.id == q.id {
                    foot = foot.max(dist(p.x, p.z, q.x, q.z) * 60.0);
                }
            }
            if d.w.pursuit.level == 0 {
                break;
            }
            if began && t % 30 == 0 {
                time += 1;
                let gap = |i: usize| dist(d.w.curr[i].x, d.w.curr[i].z, d.player.x, d.player.z);
                let u: Vec<usize> = units(&d).into_iter().filter(|&i| d.w.slots[i].role != Role::Flyer).collect();
                let g = u.iter().map(|&i| gap(i)).fold(999.0, f32::min);
                nearest = nearest.min(g);
                close += (g < 30.0) as u32;
                queue += (u.iter().filter(|&&i| d.w.slots[i].role == Role::Vehicle && d.w.units[i].duty == Duty::Active && d.w.curr[i].speed.abs() < 1.5 && gap(i) < 90.0).count() >= 3) as u32;
            }
        }
        let got = d.w.pursuit.caught > 0;
        caught += got as u32;
        far += (nearest > 30.0) as u32;
        (close_all, queue_all, all) = (close_all + close, queue_all + queue, all + time);
        line.push(format!("{}{:.0}", if got { "c" } else { "a" }, nearest));
    }
    println!("level {}: caught {caught} of {seeds}, never within 30 m in {far}, within 30 m {} % of the time, a queue in {} % of it, fastest on foot {foot:.1} m/s, nearest vehicle that vanished in the open {lost:.0} m | {}", a[1], close_all * 100 / all.max(1), queue_all * 100 / all.max(1), line.join(" "));
}

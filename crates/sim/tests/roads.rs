use anam_sim::math::*;
use anam_sim::nav::*;
use anam_sim::path::*;
use anam_sim::roads::*;
use anam_sim::town::Town;
use std::collections::VecDeque;

fn town(seed: u32) -> (Town, Nav, Roads) {
    let t = Town::new(seed);
    let n = Nav::parse(&t.to_bytes()).unwrap();
    let r = Roads::build(&n);
    (t, n, r)
}
fn near(n: &Nav, r: &Roads, p: (f32, f32)) -> Vec<u32> {
    r.drive_edges.iter().copied().filter(|&e| {
        let d = n.edges[e as usize];
        let (a, b) = (n.nodes[d.from as usize], n.nodes[d.to as usize]);
        seg_point(p.0, p.1, a.x, a.z, b.x, b.z).1 < 4.0
    }).collect()
}

#[test]
fn dead_ends_and_blocked_roads_are_closed() {
    let (t, n, r) = town(1);
    let dead = near(&n, &r, (t.spots.dead_end.0 + 10.0, t.spots.dead_end.1));
    let blocked = near(&n, &r, t.spots.blocked_road);
    assert!(!dead.is_empty() && !blocked.is_empty());
    for e in dead.iter().chain(&blocked) {
        assert!((0..CLASSES).all(|c| !r.open[c][*e as usize]), "edge {e} should be closed");
    }
    let share = |c: usize| r.open[c].iter().filter(|o| **o).count() as f32 / r.drive_edges.len() as f32;
    println!("open share: two-wheeler {:.2} car {:.2} long {:.2}, clusters {}", share(0), share(1), share(2), r.clusters.len());
    assert!(share(0) > 0.9 && share(1) > 0.9 && share(2) > 0.12);
}

#[test]
fn open_edges_reach_each_other() {
    let (_, n, r) = town(2);
    for c in 0..CLASSES {
        let open: Vec<u32> = r.drive_edges.iter().copied().filter(|&e| r.open[c][e as usize]).collect();
        assert!(!r.exit[c].contains(&true), "the town has no roads across its border");
        for &start in open.iter().step_by(37) {
            let mut seen = vec![false; n.edges.len()];
            let mut q = VecDeque::from([start]);
            seen[start as usize] = true;
            while let Some(e) = q.pop_front() {
                for t in r.turns_of(e) {
                    if t.mask & (1 << c) != 0 && !seen[t.next as usize] {
                        seen[t.next as usize] = true;
                        q.push_back(t.next);
                    }
                }
            }
            assert!(open.iter().all(|&e| seen[e as usize]), "class {c}: edge {start} cannot reach every open edge");
        }
    }
}

#[test]
fn one_way_streets_have_no_way_back() {
    let (t, n, r) = town(1);
    let lane = near(&n, &r, (t.spots.xs[2], (t.spots.zs[0] + t.spots.zs[1]) * 0.5));
    assert!(lane.iter().all(|&e| r.oneway(e) && r.dir[e as usize].1 < -0.99), "x street 2 runs north");
    for &e in &r.drive_edges {
        assert!(r.turns_of(e).iter().all(|q| q.next != r.rev[e as usize]));
        if !r.oneway(e) {
            assert!(r.lane_offset(&n, e, 0) > 0.0, "two-way traffic keeps right");
        }
    }
}

#[test]
fn every_open_turn_can_be_driven() {
    let (_, n, r) = town(3);
    let (mut near_side, mut near_open, mut worst) = (0, 0, [0.0f32; CLASSES]);
    let mut over: Vec<f32> = vec![];
    for &e in &r.drive_edges {
        for t in r.turns_of(e) {
            if t.angle.abs() < 0.35 {
                continue;
            }
            if t.angle < 0.0 && !r.oneway(e) && !r.oneway(t.next) && r.open[1][e as usize] && r.open[1][t.next as usize] {
                near_side += 1;
                near_open += (t.mask >> 1 & 1) as i32;
            }
            for c in 0..CLASSES {
                if t.mask & (1 << c) == 0 {
                    continue;
                }
                let (le, lf) = r.corner_lanes(e, t.next, t.angle);
                let (l, w) = CLASS_SIZE[c];
                let (o, steer) = r.drive_corner(&n, e, le, t.next, lf, t.w[c], t.swing[c], l, w, |x, z, dx, dz| {
                    let clear = [l - w, 0.0, w - l].iter().all(|q| n.wall_distance(x + dx * q * 0.5, z + dz * q * 0.5, n.height(x, z), 3.0) >= w * 0.5);
                    assert!(clear, "class {c} touches a wall turning from {e} to {}", t.next);
                    true
                });
                assert!(steer < 0.87);
                worst[c] = worst[c].max(o);
                if c == 1 { over.push(o) }
            }
        }
    }
    over.sort_by(f32::total_cmp);
    println!("near-side turns {near_open}/{near_side}, worst overlap {worst:?}, car p95 {:.2}", over[over.len() * 95 / 100]);
    assert!(near_side > 20 && near_open * 10 >= near_side * 9, "{near_open} of {near_side}");
    assert!(over[over.len() * 95 / 100] <= 0.6);
}

#[test]
fn crossings_and_clusters_are_found() {
    let (t, n, r) = town(1);
    let c = |i: usize, j: usize| {
        let k = n.nodes.iter().position(|q| q.x == t.spots.xs[i] && q.z == t.spots.zs[j]).unwrap();
        r.cluster[k]
    };
    assert!(c(3, 3) != NONE && c(1, 1) != NONE && c(3, 3) != c(3, 2));
    let arterial: usize = near(&n, &r, (t.spots.xs[3], t.spots.zs[3] + 8.5)).iter().map(|&e| r.crosses_of(e).len()).sum();
    assert!(arterial >= 2, "both directions meet the crossing south of the main junction");
    assert!(r.crosses.iter().all(|c| n.edges[c.walk as usize].flags & edge_flag::CROSSING != 0));
    let main = n.nodes.iter().zip(&r.walk_main).filter(|(q, m)| q.flags & node_flag::WALK != 0 && **m).count();
    let all = n.nodes.iter().filter(|q| q.flags & node_flag::WALK != 0).count();
    assert!(main * 100 >= all * 95, "{main} of {all} walk nodes are connected");
}

#[test]
fn the_path_is_smooth_and_the_rear_axle_trails() {
    let mut p = Path::default();
    for q in [(0.0, 0.0), (0.0, -30.0), (30.0, -30.0), (30.0, -31.0), (30.0, -60.0)] {
        p.push(q.0, q.1, 5.0, 0);
    }
    let mut a = Axles::place(0.0, 1.0, 0.0, 2.8);
    let (mut last, mut s) = (a.yaw(), 0.0);
    while s < p.end() {
        s += 0.1;
        let (x, z) = p.eval(s);
        a.drive(x, z, 2.8);
        assert!(wrap(a.yaw() - last).abs() < 0.04, "yaw jumps at {s}");
        assert!((dist(a.fx, a.fz, a.rx, a.rz) - 2.8).abs() < 1e-3);
        last = a.yaw();
    }
    assert!(last.abs() < 0.1, "ends facing north, {last}");
    let before = p.eval(40.0);
    assert_eq!(p.trim(35.0), 0.0);
    let after = p.eval(40.0);
    assert!(dist(before.0, before.1, after.0, after.1) < 1e-4);
    p.cut(50.0);
    assert!((p.end() - 50.0).abs() < 1e-4);
}

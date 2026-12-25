mod common;
use anam_sim::abi::*;
use anam_sim::archetype::*;
use anam_sim::junction::Light;
use anam_sim::math::*;
use anam_sim::nav::{edge_flag as ef, Nav, NONE};
use anam_sim::town::NavBuilder;
use anam_sim::traffic::Mode;
use anam_sim::world::*;
use common::*;

#[test]
fn traffic_keeps_its_direction_and_stops_at_red() {
    let mut d = Driver::new(world(1, 2).1);
    let mut walk = Stroll::new(&mut d, 2, 0.0, 0.0);
    d.density(80, 100);
    let (mut checked, mut passed, mut one_way) = (0u32, [0u32; 2], 0u32);
    let mut last = vec![(NONE, 0.0f32); d.w.slots.len()];
    let (mut yielded, mut served) = (0, 0);
    let mut manoeuvre = vec![-999i32; d.w.slots.len()];
    for t in 0..18_000 {
        walk.step(&mut d, 3.0);
        d.step();
        for i in d.vehicles() {
            let (v, a) = (&d.w.vehs[i], &d.w.curr[i]);
            if v.mode != Mode::Drive {
                last[i].0 = NONE;
                manoeuvre[i] = t;
                continue;
            }
            let e = v.edge();
            let (dx, dz) = forward(a.yaw);
            let u = d.w.roads.dir[e as usize];
            let bend = v.bends[..v.bend_count as usize].iter().any(|b| (b.s - v.s).abs() < 9.0);
            // Long vehicles need more than ten metres to straighten after a corner.
            if !bend && v.class < 2 && t - manoeuvre[i] > 300 {
                checked += 1;
                one_way += d.w.roads.oneway(e) as u32;
                assert!(dx * u.0 + dz * u.1 > 0.5, "slot {i} class {} drives against edge {e} at {t}, ({:.1}, {:.1}) yaw {:.2} v {:.1} off {:.1}>{:.1} s {:.1} points {:?}", v.class, a.x, a.z, a.yaw, v.v, v.off, v.off_to, v.s, &v.path.points()[..5]);
            }
            if v.gate_count > 0 {
                let g = v.gates[0];
                let at = v.bumper() - g.s_in;
                if last[i].0 == g.cluster && last[i].1 < 0.6 && at >= 0.6 && g.bits != 0 {
                    let (light, _) = d.w.light(g.signal, g.bits);
                    assert!(light != Light::Red || g.granted, "slot {i} enters on red at {:.1} m/s at {t}, ({:.1}, {:.1}) granted {}", v.v, a.x, a.z, g.granted);
                    passed[(g.bits == ef::PHASE_B) as usize] += 1;
                }
                last[i] = (g.cluster, at);
            }
            if d.behaviour(i) == behaviour::YIELD {
                yielded += 1;
                served += v.stops[..v.stop_count as usize].iter().any(|s| d.w.cross_busy[s.walk as usize] > 0 && s.s - v.bumper() < 6.0) as u32;
            }
        }
    }
    println!("{checked} headings checked ({one_way} on one-way streets), {passed:?} vehicles through signals, {yielded} yielding ticks, {served} at an occupied crossing");
    assert!(one_way > 5_000 && passed[0] > 30 && passed[1] > 30 && yielded > 1000 && served > 200);
    assert_eq!(d.count(event::DOWNED), 0, "traffic must not run people over");
}

#[test]
fn cars_follow_with_a_gap() {
    let mut d = loops(5.0, 3);
    for k in 0..5 {
        d.cmd(op::SPAWN, if k == 2 { BUS } else { SEDAN }, &[80.0, 0.0, 60.0 - k as f32 * 22.0, 0.0]);
    }
    let mut least = f32::MAX;
    let mut fastest = 0.0f32;
    for _ in 0..3600 {
        d.step();
        let v = d.vehicles();
        for &i in &v {
            fastest = fastest.max(d.w.curr[i].speed);
            let a = *d.w.grid.slot_body(i as u32).unwrap();
            for &j in &v {
                if j > i {
                    let b = d.w.grid.slot_body(j as u32).unwrap();
                    assert!(!a.overlaps(b, 0.05), "{i} touches {j}");
                    if a.dx * b.dx + a.dz * b.dz > 0.98 && (-(b.x - a.x) * a.dz + (b.z - a.z) * a.dx).abs() < 0.5 {
                        least = least.min(((b.x - a.x) * a.dx + (b.z - a.z) * a.dz).abs() - a.hl - b.hl);
                    }
                }
            }
        }
    }
    println!("smallest gap {least:.2} m, top speed {fastest:.1} m/s");
    assert_eq!(d.vehicles().len(), 5);
    assert!(least > 0.8 && fastest > 8.0);
}

#[test]
fn unsigned_junctions_are_shared() {
    // Two cars reach the T junction at (0, -80) together: one from the side street, one along the top road.
    let mut d = loops(3.5, 5);
    d.cmd(op::SPAWN, SEDAN, &[0.0, 0.0, -45.0, 0.0]);
    d.cmd(op::SPAWN, SEDAN, &[35.0, 0.0, -80.0, HALF_PI]);
    let mut slowest = [f32::MAX; 2];
    let mut through = [false; 2];
    for _ in 0..1500 {
        d.step();
        for (k, i) in d.vehicles().into_iter().enumerate() {
            let a = d.w.curr[i];
            let r = dist(a.x, a.z, 0.0, -80.0);
            if r < 16.0 {
                slowest[k] = slowest[k].min(a.speed);
                through[k] = true;
            }
        }
        let v = d.vehicles();
        let (a, b) = (d.w.grid.slot_body(v[0] as u32).unwrap(), d.w.grid.slot_body(v[1] as u32).unwrap());
        assert!(!a.overlaps(b, 0.0));
    }
    println!("slowest near the junction: {slowest:?}");
    assert!(through[0] && through[1]);
}

#[test]
fn drivers_stop_honk_and_pass_a_player_in_the_road() {
    let mut d = loops(3.5, 1);
    // The player stands in the northbound lane of the east street.
    d.place(81.4, 0.0);
    d.cmd(op::SPAWN, SEDAN, &[81.75, 0.0, 60.0, 0.0]);
    d.step();
    let i = d.vehicles()[0];
    let (mut stopped, mut closest, mut swerved, mut passed) = (0, f32::MAX, false, 0);
    for t in 0..1800 {
        d.step();
        let a = *d.w.grid.slot_body(i as u32).unwrap();
        closest = closest.min(a.away(d.player.x, d.player.z).2);
        if d.w.curr[i].speed < 0.05 && stopped == 0 {
            stopped = t;
        }
        swerved |= d.behaviour(i) == behaviour::SWERVE;
        if d.w.curr[i].z < -8.0 && passed == 0 {
            passed = t;
        }
    }
    println!("stopped at {:.1} s, passed at {:.1} s, closest {closest:.2} m, {} honks", stopped as f32 / 60.0, passed as f32 / 60.0, d.count(event::HONK));
    assert!(stopped > 0 && swerved && passed > stopped && closest > 0.3);
    assert!(d.count(event::HONK) >= 1);
}

/// Closes the east street in the middle and counts how vehicles get out.
fn closed_street(hw: f32) -> (Driver, usize, bool, bool) {
    let mut d = loops(hw, 1);
    d.others = vec![block(80.0, 0.0, hw - 0.2, 1.0)];
    d.cmd(op::SPAWN, SEDAN, &[80.5, 0.0, 45.0, 0.0]);
    d.cmd(op::SPAWN, HATCHBACK, &[80.5, 0.0, 60.0, 0.0]);
    d.step();
    let v = d.vehicles();
    let (mut reversed, mut turned) = (false, false);
    let mut out = 0;
    for t in 1..=60 * 75 {
        d.step();
        if hw > 3.2 && t % 120 == 0 && t < 3000 {
            for &i in &v {
                let (q, a) = (&d.w.vehs[i], d.w.curr[i]);
                println!("  {:.0} s: {i} {:?} ({:.1}, {:.1}) yaw {:.2} v {:.1} gear {} moves {} pause {:.1} blocked {:.1} gap {:.1}", t as f32 / 60.0, q.mode, a.x, a.z, a.yaw, q.v, q.gear, q.moves, q.pause, q.blocked, q.lead.gap.min(99.0));
            }
        }
        reversed |= v.iter().any(|&i| d.w.vehs[i].mode == Mode::Reverse);
        turned |= v.iter().any(|&i| d.w.vehs[i].mode == Mode::Turn);
        for &i in &v {
            assert!(!d.w.grid.slot_body(i as u32).unwrap().overlaps(&anam_sim::grid::Body { x: 80.0, z: 0.0, dz: -1.0, hl: 1.0, hw: hw - 0.2, ..Default::default() }, 0.02), "drives into the barrier");
        }
        if out == 0 && v.iter().all(|&i| dist(d.w.curr[i].x, d.w.curr[i].z, 80.0, 40.0) > 45.0) {
            out = t;
        }
    }
    println!("half width {hw}: everyone out after {:.0} s, reversed {reversed}, turned {turned}, detour marks {}", out as f32 / 60.0, d.w.edge_block.iter().filter(|b| **b > 0).count());
    (d, out, reversed, turned)
}
#[test]
fn a_blocked_street_empties() {
    for hw in [2.25, 3.0] {
        let (_, out, reversed, _) = closed_street(hw);
        assert!(out > 0 && reversed, "narrow streets are left in reverse");
    }
    let (d, out, _, turned) = closed_street(3.5);
    assert!(out > 0 && turned, "wide streets are left by turning round");
    assert!(d.w.edge_block.iter().any(|b| *b > 0), "other drivers know about it");
}
#[test]
fn drivers_avoid_a_street_that_is_known_to_be_closed() {
    let entered = |mark: bool| {
        let mut d = loops(3.5, 9);
        let mut n = 0;
        let east: Vec<usize> = (0..d.w.nav.edges.len()).filter(|&e| d.w.nav.nodes[d.w.nav.edges[e].from as usize].x == 80.0 && d.w.nav.nodes[d.w.nav.edges[e].to as usize].x == 80.0).collect();
        for k in 0..6 {
            d.cmd(op::SPAWN, HATCHBACK, &[0.0, 0.0, -50.0 + 20.0 * k as f32, if k % 2 == 0 { 0.0 } else { PI }]);
        }
        let mut inside = [false; 64];
        for _ in 0..3600 {
            if mark {
                east.iter().for_each(|&e| d.w.edge_block[e] = u32::MAX);
            }
            d.step();
            for i in d.vehicles() {
                let on = d.w.curr[i].x > 76.0 && d.w.curr[i].z.abs() < 60.0;
                n += (on && !inside[i]) as i32;
                inside[i] = on;
            }
        }
        n
    };
    let (open, closed) = (entered(false), entered(true));
    println!("entered the east street: {open} when open, {closed} when closed");
    assert!(open >= 4 && closed * 4 <= open);
}

#[test]
fn a_bus_clears_two_close_junctions_in_one_go() {
    let mut b = NavBuilder::default();
    let flat = |_: f32, _: f32| 0.0f32;
    let p: Vec<u32> = [(-60.0, -60.0), (-4.5, -60.0), (4.5, -60.0), (60.0, -60.0), (75.0, -45.0), (75.0, 45.0), (60.0, 60.0), (4.5, 60.0), (-4.5, 60.0), (-60.0, 60.0), (-75.0, 45.0), (-75.0, -45.0)].iter().map(|q| b.node(q.0, 0.0, q.1)).collect();
    for (i, j) in (0..12).map(|i| (i, (i + 1) % 12)).chain([(1, 8), (2, 7)]) {
        b.road(p[i], p[j], 3.5, 9.0, 1, true, 0, &flat);
    }
    let mut d = Driver::new(World::new(Nav::parse(&b.to_bytes(30.0, &flat)).unwrap(), 2, 32, 8, 8));
    d.place(0.0, 0.0);
    let c = &d.w.roads.clusters;
    assert_eq!(c.iter().filter(|c| c.z < 0.0).count(), 2, "the two junctions stay separate");
    for (k, x) in [-50.0, -30.0, 30.0, 55.0].iter().enumerate() {
        d.cmd(op::SPAWN, if k == 0 { BUS } else { SEDAN }, &[*x, 0.0, -60.0, if *x < 0.0 { -HALF_PI } else { HALF_PI }]);
    }
    let (mut crossed, mut inside) = (0, 0);
    let mut was = false;
    for _ in 0..7200 {
        d.step();
        let bus = d.vehicles().into_iter().find(|&i| d.w.curr[i].arch & 0xffff == BUS).unwrap();
        let a = d.w.curr[bus];
        let on = a.x.abs() < 10.0 && (a.z.abs() - 60.0).abs() < 4.0;
        crossed += (on && !was) as i32;
        was = on;
        inside += (on && a.speed < 0.2) as i32;
    }
    println!("bus crossed the pair {crossed} times, stood inside for {inside} ticks");
    assert!(crossed >= 2 && inside < 60);
}

#[test]
fn junction_rights_survive_a_takeover_until_the_body_is_gone() {
    let mut d = loops(3.5, 1);
    d.cmd(op::SPAWN, SEDAN, &[0.0, 0.0, -50.0, 0.0]);
    d.step();
    let i = d.vehicles()[0];
    for _ in 0..900 {
        d.step();
        if !d.w.grants.is_empty() && dist(d.w.curr[i].x, d.w.curr[i].z, 0.0, -80.0) < 6.0 {
            break;
        }
    }
    let a = d.w.curr[i];
    assert_eq!(d.w.grants.len(), 1);
    d.cmd(op::TAKEOVER, a.id, &[]);
    d.others = vec![Obstacle { id: a.id, x: a.x, z: a.z, yaw: a.yaw, half: Obstacle::pack(0.93, 2.45), ..Default::default() }];
    d.run(120);
    assert_eq!(d.w.grants.len(), 1, "still in the junction");
    d.others[0].z = -40.0;
    d.run(5);
    assert_eq!(d.w.grants.len(), 0);
}

/// The acceptance run of the lane on four towns. The soak example prints more detail.
/// Stuck means less than 2 m of movement in 30 s without a red light as the reason. The share is taken at every tick.
/// A wait of more than 60 s counts as a deadlock and is not allowed at all.
#[test]
fn ten_minutes_of_city_life() {
    let runs: Vec<_> = (1..=4).map(|s| std::thread::spawn(move || ten_minutes(s))).collect();
    for r in runs {
        let (share, long) = r.join().unwrap();
        assert!(share <= 0.02 && long == 0, "{share} of the vehicles stuck, {long} for more than 60 s");
    }
}
fn ten_minutes(seed: u32) -> (f64, u32) {
    let mut d = Driver::new(world(seed, seed).1);
    // Recycling removes a stuck vehicle after 20 s, which would hide every longer wait from this test.
    d.w.keep_stuck = true;
    let mut walk = Stroll::new(&mut d, seed, 0.0, 0.0);
    d.density(80, 200);
    let n = d.w.slots.len();
    let mut mark = vec![(0.0f32, 0.0f32, 0u32, 0u32); n];
    let (mut stuck, mut speed, mut samples, mut deep) = (0, 0.0f64, 0u32, 0.0f32);
    let mut told = false;
    let (mut sum, mut long, mut most) = (0u64, 0u32, 0u32);

    for t in 1..=36_000u32 {
        walk.step(&mut d, 3.0);
        d.step();
        assert!(t < 600 || (d.w.vehicles >= 76 && d.w.walkers >= 190));
        let mut now = 0;
        for i in 0..n {
            if d.w.slots[i].role == Role::Free {
                mark[i].3 = 0;
                continue;
            }
            let a = d.w.curr[i];
            if d.w.slots[i].role == Role::Vehicle {
                if mark[i].3 != a.id || dist(mark[i].0, mark[i].1, a.x, a.z) > 2.0 {
                    mark[i] = (a.x, a.z, 0, a.id);
                } else if !d.w.vehs[i].red {
                    mark[i].2 += 1;
                    stuck += (mark[i].2 == 1800) as u32;
                    long += (mark[i].2 == 3600) as u32;
                }
                now += (mark[i].3 == a.id && mark[i].2 >= 1800) as u32;
                speed += a.speed as f64;
                samples += 1;
            }
            if t % 20 == i as u32 % 20 {
                let o = wall_overlap(&d.w, i);
                assert!(o <= 0.05, "slot {i} overlaps a wall by {o:.2} m at ({:.1}, {:.1})", a.x, a.z);
            }
        }
        sum += now as u64;
        most = most.max(now);
        if t % 20 == 0 {
            let v = d.vehicles();
            for (k, &i) in v.iter().enumerate() {
                let Some(&a) = d.w.grid.slot_body(i as u32) else { continue };
                for &j in &v[k + 1..] {
                    let Some(b) = d.w.grid.slot_body(j as u32) else { continue };
                    if (a.y - b.y).abs() < 3.0 && a.overlaps(b, 0.0) {
                        while a.overlaps(b, deep) {
                            deep += 0.02;
                            if deep > 0.3 && !told {
                                told = true;

                                println!("contact {deep:.2} m at {:.1} s ({:.0}, {:.0}): {i} state {} v {:.1} off {:.1}>{:.1} and {j} state {} v {:.1} off {:.1}>{:.1}", t as f32 / 60.0, a.x, a.z, d.behaviour(i), d.w.vehs[i].v, d.w.vehs[i].off, d.w.vehs[i].off_to, d.behaviour(j), d.w.vehs[j].v, d.w.vehs[j].off, d.w.vehs[j].off_to);
                            }
                        }
                    }
                }
            }
        }
    }
    let mean = speed / samples as f64;
    let share = sum as f64 / 36_000.0 / 80.0;
    println!("town {seed}: {:.2} % stuck on average, {most} at most, {stuck} waits over 30 s, {long} over 60 s, mean", share * 100.0);
    println!("town {seed}: mean speed {mean:.2} m/s, deepest vehicle contact {deep:.2} m, removed while stuck {}", d.w.removed_stuck);
    assert!(mean >= 3.0 && deep < 0.4);
    (share, long)
}

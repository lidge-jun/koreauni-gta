//! A chase must depend on what happens around it: the same chase, once with and once without the disturbance.
mod common;
use anam_sim::abi::*;
use anam_sim::archetype as arch;
use anam_sim::math::*;
use anam_sim::nav::edge_flag as ef;
use anam_sim::pursuit::*;
use anam_sim::world::*;
use common::chase::*;
use common::*;

/// Metres an assistant gains in five seconds through a busy pavement, with or without the megaphone.
fn through_the_crowd(seed: u32, people: u32, startle: bool) -> (f32, f32) {
    let (_, w) = world(1 + seed % 4, seed);
    let mut d = Driver::new(w);
    // A long straight pavement.
    let nav = &d.w.nav;
    let mut long: Vec<u32> = d.w.roads.walk_edges.iter().copied().filter(|&e| nav.edges[e as usize].flags & ef::SIDEWALK != 0 && nav.edges[e as usize].len > 34.0).collect();
    long.sort_unstable();
    let e = long[(seed as usize * 17) % long.len()];
    let (q, u) = (nav.edges[e as usize], d.w.roads.dir[e as usize]);
    let a = nav.nodes[q.from as usize];
    let at = |s: f32| (a.x + u.0 * s, a.z + u.1 * s);
    let start = at(1.0);
    let p = at(21.0);
    d.place(p.0, p.1);
    for k in 0..people {
        let c = at(5.0 + (k as f32 + 0.5) * 16.0 / people as f32);
        d.cmd(op::SPAWN, arch::STUDENT_A + k % 4, &[c.0, 0.0, c.1, 0.0]);
    }
    warn(&mut d, 1);
    d.step();
    let y = d.w.nav.height(start.0, start.1);
    let i = d.w.create_officer(start.0, y, start.1, e).unwrap();
    d.w.make_unit(i, 1);
    d.w.pursuit.engaged = true;
    d.w.pursuit.team = Team::Chase;
    if startle {
        d.cmd(op::STARTLE, 0, &[p.0, y, p.1, 22.0, 1.0]);
    }
    let end = at(q.len);
    for _ in 0..240 {
        d.walk_to(end.0, end.1, 5.0);
        d.step();
        if d.w.pursuit.level == 0 {
            break;
        }
    }
    let c = d.w.curr[i];
    ((c.x - start.0) * u.0 + (c.z - start.1) * u.1, dist(c.x, c.z, d.player.x, d.player.z))
}

#[test]
fn a_startled_crowd_holds_a_pursuer_up() {
    for people in [0, 6, 10, 14, 18, 22] {
        let sum = |s: bool| (1..=12).map(|k| through_the_crowd(k, people, s).0).sum::<f32>() / 12.0;
        println!("{people} people: {:.1} m calm, {:.1} m startled", sum(false), sum(true));
    }
    let mut good = 0;
    for seed in 1..=8 {
        let (calm, wild) = (through_the_crowd(seed, 12, false), through_the_crowd(seed, 12, true));
        println!("seed {seed}: progress {:.1} m, with the megaphone {:.1} m, distance {:.1} and {:.1} m", calm.0, wild.0, calm.1, wild.1);
        good += (wild.0 < calm.0 * 0.85) as u32;
    }
    assert!(good >= 6, "the crowd slowed the pursuer in only {good} of 8 chases");
}

/// Seconds until the player is rid of the riders, or None when they still have him after 40 s.
fn past_the_bus(seed: u32, blocked: bool) -> (Option<f32>, bool) {
    let mut d = loops(3.0, seed);
    d.density(10, 0);
    // Up the middle street and round to the right.
    let way = vec![(1.5, 70.0), (1.5, -60.0)];
    d.place(1.5, 70.0);

    d.run(150);
    warn(&mut d, 2);
    // The ride starts when a rider is on the player's tail.
    let tail = (0..60 * 60).any(|_| {
        d.step();
        d.w.pursuit.team == Team::Chase && units(&d).iter().any(|&i| d.w.curr[i].z > 70.0 && dist(d.w.curr[i].x, d.w.curr[i].z, d.player.x, d.player.z) < 24.0)
    });
    if !tail {
        return (None, false);
    }
    let mut run = Runner::new(way);
    let mut from = None;
    for _ in 0..70 * 60 {
        run.step(&mut d, 6.4);
        d.player.y = 0.0;
        if from.is_none() && d.player.z < 20.0 {
            from = Some(d.tick);
            if blocked {
                // A bus stops across the street behind the player.
                let mut b = block(0.0, 30.0, 1.25, 5.5);
                b.yaw = HALF_PI;
                d.others.push(b);
            }
        }
        d.step();
        if std::env::var("SHOW").is_ok_and(|s| s == format!("{seed}{blocked}")) && d.tick % 60 == 0 {
            println!("{}", describe(&d));
        }
        if d.w.pursuit.level == 0 {
            let t = (d.tick - from.unwrap_or(d.tick)) as f32 * DT;
            return ((d.w.pursuit.caught == 0 && t < 40.0).then_some(t), true);
        }
        if from.is_some_and(|f| d.tick - f > 40 * 60) {
            break;
        }
    }
    (None, true)
}

#[test]
fn a_blocked_street_saves_the_player() {
    let mut good = 0;
    let mut rides = 0;
    for seed in 1..=8 {
        let ((open, a), (shut, b)) = (past_the_bus(seed, false), past_the_bus(seed, true));
        println!("seed {seed}: open street {open:?}, bus across {shut:?}, valid {a} {b}");
        rides += (a && b) as u32;
        good += (open.is_none() && shut.is_some()) as u32;
    }
    assert!(good >= 6, "the bus decided only {good} of {rides} chases");
}

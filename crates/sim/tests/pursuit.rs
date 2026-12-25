//! Levels 1 to 5: noticing, chasing, searching, giving up, catching.
mod common;
use anam_sim::abi::*;
use anam_sim::archetype as arch;
use anam_sim::math::*;
use anam_sim::nav::edge_flag as ef;
use anam_sim::pursuit::*;
use anam_sim::route::*;
use anam_sim::world::*;
use common::chase::*;
use common::*;

/// The player on open ground at a street corner. Below the surface nobody can see him: that is how the tests hide him.
fn scene(seed: u32, cars: u32, people: u32) -> (anam_sim::town::Town, Driver) {
    let (t, w) = world(1 + seed % 4, seed);
    let mut d = Driver::new(w);
    let (x, z) = (t.spots.xs[3] + 5.0, t.spots.zs[4] + 1.0);
    d.place(x, z);
    d.density(cars, people);
    d.run(150);
    (t, d)
}
fn hide(d: &mut Driver, hidden: bool) {
    d.player.y = d.w.nav.height(d.player.x, d.player.z) - if hidden { 6.0 } else { 0.0 };
}
fn until(d: &mut Driver, limit: u32, f: impl Fn(&Driver) -> bool) -> Option<u32> {
    (0..limit).find(|_| {
        d.step();
        f(d)
    })
}
fn chase(d: &mut Driver, level: u32) {
    warn(d, level);
    assert!(until(d, 60 * 60, |d| d.w.pursuit.team == Team::Chase).is_some(), "level {level}: no chase within a minute: {}", describe(d));
}
fn seen(d: &Driver) -> bool {
    units(d).iter().any(|&i| d.w.units[i].sees)
}

#[test]
fn a_short_look_is_not_enough() {
    let mut tried = 0;
    for seed in 1..=6 {
        let (_, mut d) = scene(seed, 0, 0);
        warn(&mut d, 2);
        hide(&mut d, true);
        // Wait for a rider who would see the player well for the next second.
        let up = d.w.nav.height(d.player.x, d.player.z);
        let found = (0..18 * 60).any(|_| {
            d.step();
            let down = d.w.player.y;
            d.w.player.y = up;
            let good = units(&d).iter().filter(|&&i| d.w.sees_player(i, 24.0, 0.45, 1.55, false)).count() == 1;
            d.w.player.y = down;
            good
        });
        if !found {
            continue;
        }
        hide(&mut d, false);
        d.run(42);
        assert_ne!(d.w.pursuit.team, Team::Chase, "seed {seed}: chase after 0.7 s");
        hide(&mut d, true);
        d.run(12);
        assert_eq!(d.w.pursuit.team, Team::Patrol, "seed {seed}");
        if d.w.pursuit.engaged {
            continue;
        }
        hide(&mut d, false);
        let mut run = 0;
        for _ in 0..600 {
            d.step();
            run = if seen(&d) { run + 1 } else { 0 };
            if d.w.pursuit.team == Team::Chase {
                break;
            }
            assert!(run < 54, "seed {seed}: in view for 0.9 s without a chase");
        }
        if d.w.pursuit.team == Team::Chase {
            assert!(run >= 46, "seed {seed}: chase after {run} ticks in view");
            tried += 1;
        }
    }
    assert!(tried >= 3, "only {tried} seeds showed the change from suspicion to chase");
}

#[test]
fn every_level_gives_up_after_its_own_time() {
    for level in 1..=5u32 {
        let (_, mut d) = scene(level + 1, 40, 60);
        chase(&mut d, level);
        hide(&mut d, true);
        let hold = HOLD[level as usize];
        let mut last = d.tick;
        // Half the time later the player shows up for 0.3 s: the clock starts again.
        for _ in 0..(hold * 30.0) as u32 {
            d.step();
            if seen(&d) {
                last = d.tick;
            }
        }
        assert!(d.w.pursuit.clock > hold * 0.4, "level {level}: clock {}", d.w.pursuit.clock);
        for i in units(&d).into_iter().take(1) {
            // Someone looks right at the place: put the player in front of a unit on open ground.
            let a = d.w.curr[i];
            let (dx, dz) = forward(a.yaw);
            d.place(a.x + dx * 4.0, a.z + dz * 4.0);
        }
        let mut again = false;
        for _ in 0..18 {
            d.step();
            if seen(&d) {
                (last, again) = (d.tick, true);
            }
        }
        hide(&mut d, true);
        if again {
            assert!(d.w.pursuit.clock < 0.5, "level {level}: the clock was not reset");
        }
        let end = until(&mut d, 60 * 60, |d| d.w.pursuit.level == 0).unwrap_or_else(|| panic!("level {level} never ends"));
        let _ = end;
        let took = (d.tick - last) as f32 * DT;
        assert!((took - hold).abs() < 0.25, "level {level}: gave up after {took} s, expected {hold}");
        assert_eq!(d.w.pursuit.caught, 0);
        assert!(units(&d).is_empty());
    }
}

#[test]
fn a_disguise_shortens_the_rest() {
    let (_, mut d) = scene(2, 20, 20);
    chase(&mut d, 3);
    hide(&mut d, true);
    assert!(until(&mut d, 1200, |d| d.w.pursuit.clock > 4.0).is_some());
    d.cmd(op::DISGUISE, 0, &[0.5]);
    d.step();
    let c = d.w.pursuit.clock;
    assert!((c - 13.0).abs() < 0.2, "clock {c}");
}

#[test]
fn hidden_players_are_not_tracked() {
    for level in 2..=5 {
        let (t, mut d) = scene(level + 3, 40, 60);
        chase(&mut d, level);
        hide(&mut d, true);
        // Sight is sampled ten times a second.
        d.run(12);
        let b = d.w.pursuit.belief;
        // Somewhere else entirely, still out of sight.
        d.place(t.spots.xs[6] - 8.0, t.spots.zs[1] + 8.0);
        hide(&mut d, true);
        for _ in 0..(HOLD[level as usize] * 50.0) as u32 {
            d.step();
            let q = d.w.pursuit.belief;
            let who = units(&d).into_iter().filter(|&i| d.w.units[i].sees).map(|i| (d.w.slots[i].arch, d.w.curr[i].x, d.w.curr[i].y, d.w.curr[i].z, d.w.nav.height(d.w.curr[i].x, d.w.curr[i].z), d.w.curr[i].state >> 8)).collect::<Vec<_>>();
            assert!(dist(b[0], b[2], q[0], q[2]) < 9.0, "level {level}: belief moved from {b:?} to {q:?}, seen by {who:?}");
        }
        // A false hint at the same level changes nothing either.
        d.cmd(op::SET_WARNING, level, &[0.0, 0.0, 0.0]);
        d.step();
        let q = d.w.pursuit.belief;
        assert!(dist(b[0], b[2], q[0], q[2]) < 9.0);
    }
}

#[test]
fn a_search_covers_different_places() {
    for level in 2..=5u32 {
        let (_, mut d) = scene(level, 40, 60);
        chase(&mut d, level);
        hide(&mut d, true);
        let b = d.w.pursuit.belief;
        let mut cells = std::collections::BTreeSet::new();
        let mut far = 0.0f32;
        while d.w.pursuit.level > 0 {
            d.step();
            if d.w.pursuit.team == Team::Search {
                for i in units(&d) {
                    let a = &d.w.curr[i];
                    cells.insert(((a.x / 20.0).floor() as i32, (a.z / 20.0).floor() as i32));
                    far = far.max(dist(a.x, a.z, b[0], b[2]));
                }
            }
        }
        assert!(cells.len() >= 6, "level {level}: only {} places searched", cells.len());
    }
}

#[test]
fn pursuers_go_home_unseen() {
    for level in [1, 2, 3, 4, 5] {
        let (_, mut d) = scene(level + 5, 30, 40);
        chase(&mut d, level);
        let n = units(&d).len();
        assert!(n > 0);
        d.cmd(op::SET_WARNING, 0, &[]);
        d.step();
        let all: Vec<usize> = d.active().filter(|&i| d.w.units[i].on).collect();
        for &i in &all {
            assert!(d.w.curr[i].flags & flag::RETURNING != 0 && d.w.curr[i].flags & (flag::PURSUING | flag::BEACON) == 0);
        }
        d.log.clear();
        let left = until(&mut d, 150 * 60, |d| d.active().all(|i| !d.w.units[i].on));
        assert!(left.is_some(), "level {level}: still here: {:?}", d.active().filter(|&i| d.w.units[i].on).map(|i| (d.w.slots[i].arch, d.w.units[i].duty, d.w.vehs[i].mode, d.w.curr[i].x, d.w.curr[i].z, d.w.curr[i].speed, d.w.curr[i].state & 0xff, d.w.slots[i].still, d.w.vehs[i].lead.gap, d.w.vehs[i].patience, d.w.unseen(i), (d.player.x, d.player.z))).collect::<Vec<_>>());
    }
}

#[test]
fn a_new_level_keeps_what_the_team_knows() {
    let (_, mut d) = scene(3, 30, 40);
    chase(&mut d, 2);
    d.run(60);
    let b = d.w.pursuit.belief;
    d.cmd(op::SET_WARNING, 3, &[150.0, 30.0, 150.0]);
    d.step();
    let q = d.w.pursuit.belief;
    assert!(dist(b[0], b[2], q[0], q[2]) < 3.0 && d.w.pursuit.team == Team::Chase && d.w.pursuit.engaged);
    d.run(8 * 60);
    if d.w.pursuit.level > 0 {
        assert!(units(&d).iter().any(|&i| d.w.slots[i].arch == arch::PATROL_CART || d.w.slots[i].arch == arch::DRONE));
    }
}

#[test]
fn feet_take_the_stairs_and_wheels_do_not() {
    let (t, w) = world(2, 2);
    let mut d = Driver::new(w);
    let s = t.spots.stair;
    // The player hides south of the stepped passage, the assistant starts north of it.
    let steps: Vec<_> = d.w.nav.edges.iter().filter(|e| e.flags & ef::STAIRS != 0).map(|e| d.w.nav.nodes[e.from as usize]).filter(|n| (n.x - s.0).abs() < 1.0 && (n.z - s.1).abs() < 70.0).collect();
    let (a, b) = (steps.iter().map(|n| n.z).fold(f32::MAX, f32::min), steps.iter().map(|n| n.z).fold(f32::MIN, f32::max));
    let (south, north) = ((s.0, b), (s.0, a));
    d.place(south.0, south.1);
    hide(&mut d, true);
    warn(&mut d, 1);
    d.step();
    let y = d.w.nav.height(north.0, north.1);
    let i = d.w.create_officer(north.0, y, north.1, u32::MAX).unwrap();
    d.w.make_unit(i, 1);
    d.w.pursuit.belief = [south.0, d.w.nav.height(south.0, south.1), south.1];
    d.w.router.aim(WALK, south.0, south.1);
    let mut on_stairs = false;
    for _ in 0..30 * 60 {
        d.w.units[i].field = WALK as u8;
        d.step();
        let a = &d.w.curr[i];
        on_stairs |= dist(a.x, a.z, s.0, s.1) < 3.0;


        if on_stairs {
            break;
        }
    }
    assert!(on_stairs, "the assistant went round: now at {:?}", (d.w.curr[i].x, d.w.curr[i].z, south, north, s));

    // Riders and cars never leave the ground that carries wheels.
    for seed in 1..=4 {
        let (t, w) = world(2, seed);
        let mut d = Driver::new(w);
        d.place(south.0, south.1);
        d.density(20, 20);
        d.run(100);
        chase(&mut d, 2);
        let mut run = Runner::new(vec![t.spots.stair, (t.spots.stair.0, t.spots.stair.1 - 50.0)]);
        for _ in 0..25 * 60 {
            run.step(&mut d, 6.0);
            d.step();
            for i in d.vehicles() {
                let a = &d.w.curr[i];
                assert!(!d.w.units[i].on || dist(a.x, a.z, t.spots.stair.0, t.spots.stair.1) > 4.0, "seed {seed}: a vehicle on the stairs");
            }
        }
    }
}

/// Plays one script and returns true when the player was caught, false when the pursuit gave up.
fn play(seed: u32, level: u32, script: &str) -> Option<bool> {
    let (t, w) = world(1 + seed % 4, seed);
    let mut d = Driver::new(w);
    let mut walk = Stroll::new(&mut d, seed, 0.0, 0.0);
    for _ in 0..(400 + seed * 137 % 900) {
        walk.step(&mut d, 3.0);
    }
    (d.player.vx, d.player.vz) = (0.0, 0.0);
    // Careless players are out in the open, on the pavement of a street.
    let e = d.w.roads.nearest(&d.w.nav, d.player.x, d.player.z, 60.0, |e| d.w.nav.edges[e as usize].flags & ef::SIDEWALK != 0).unwrap().0;
    let ends = [d.w.nav.edges[e as usize].from, d.w.nav.edges[e as usize].to].map(|n| (d.w.nav.nodes[n as usize].x, d.w.nav.nodes[n as usize].z));
    d.place((ends[0].0 + ends[1].0) * 0.5, (ends[0].1 + ends[1].1) * 0.5);
    if script == "sit" {
        d.player.half = Obstacle::pack(0.93, 2.4);
    }
    d.density(80, 200);
    d.run(150);
    warn(&mut d, level);
    let mut run = Runner::new(route(&d.w, (d.player.x, d.player.z), t.spots.underpass, true));
    for k in 0..200 * 60 {
        match script {
            "jog" => {
                let q = ends[(k / 600 % 2) as usize];
                d.walk_to(q.0, q.1, 3.2);
            }
            "flee" if run.k > 0 || d.w.pursuit.team == Team::Chase => {
                run.step(&mut d, 6.4);
            }
            _ => {}
        }
        d.step();
        if std::env::var("SHOW").is_ok_and(|s| s == format!("{seed}{level}{script}")) && k % 600 == 0 {
            println!("{} {}", k / 60, describe(&d));
        }
        if d.w.pursuit.level == 0 {
            return Some(d.w.pursuit.caught > 0);
        }
    }
    None
}
#[test]
fn careless_players_are_caught_and_clever_ones_get_away() {
    for level in 1..=5 {
        for script in ["stand", "jog", "sit"] {
            let r: Vec<Option<bool>> = (1..=8).map(|s| play(s, level, script)).collect();
            let caught = r.iter().filter(|q| **q == Some(true)).count();
            println!("level {level} {script}: {r:?}");
            assert!(caught >= 7, "level {level} {script}: caught {caught} of 8: {r:?}");
        }
        let r: Vec<Option<bool>> = (1..=8).map(|s| play(s, level, "flee")).collect();
        let away = r.iter().filter(|q| **q == Some(false)).count();
        println!("level {level} flee: {r:?}");
        assert!(away >= 3, "level {level}: only {away} of 8 clever escapes worked: {r:?}");
    }
}

#[test]
fn two_units_cut_off_the_way_ahead() {
    let mut good = 0;
    for seed in 1..=6 {
        let (t, w) = world(1 + seed % 4, seed);
        let mut d = Driver::new(w);
        let s = &t.spots;
        let way = route(&d.w, (s.xs[1], s.zs[1]), (s.xs[6], s.zs[6]), true);
        d.place(way[0].0, way[0].1);
        d.density(40, 60);
        d.run(150);
        warn(&mut d, 4);
        let mut run = Runner::new(way);
        let mut posts = [false; 2];
        let (mut set, mut nearest) = ([0u32; 2], [999.0f32; 2]);

        for _ in 0..90 * 60 {
            if d.w.pursuit.team == Team::Chase || run.k > 0 {
                run.step(&mut d, 7.5);
            }
            d.step();
            let p = &d.w.pursuit;
            if p.level == 0 {
                break;
            }
            for i in units(&d) {
                let k = d.w.units[i].field as usize;
                let a = &d.w.curr[i];
                if p.team == Team::Chase && (k == CUT_A || k == CUT_B) && d.w.router.fields[k].wanted {
                    let g = d.w.router.fields[k].goal();
                    let ahead = (a.x - d.player.x) * p.vel.0 + (a.z - d.player.z) * p.vel.1 > 0.0;
                    set[k - CUT_A] += 1;
                    if ahead {
                        nearest[k - CUT_A] = nearest[k - CUT_A].min(dist(a.x, a.z, g.0, g.1));
                    }
                    posts[k - CUT_A] |= ahead && dist(a.x, a.z, g.0, g.1) < 20.0;
                }
            }
        }
        println!("seed {seed} posts {posts:?} set {set:?} nearest {nearest:?} caught {}", d.w.pursuit.caught);
        good += (posts[0] && posts[1]) as u32;
    }
    assert!(good >= 3, "both flanks were manned in only {good} of 6 chases");
}

/// A player who turns round must not miss a van that stood there a moment ago, even when it is on its way home.
#[test]
fn no_pursuer_vanishes_close_behind_the_player() {
    let (mut tried, mut gone) = (0, Vec::new());
    for seed in 1..=12 {
        let (t, w) = world(1 + seed % 4, seed);
        let mut d = Driver::new(w);
        let s = &t.spots;
        d.place(s.xs[1], s.zs[1]);
        d.density(30, 60);
        d.run(150);
        warn(&mut d, 5);
        let open = |d: &Driver, i: usize| {
            let a = &d.w.curr[i];
            let far = dist(a.x, a.z, d.player.x, d.player.z);
            far > 36.0 && far < 55.0 && d.w.nav.sight([d.player.x, d.player.y + 1.6, d.player.z], [a.x, a.y + 1.2, a.z])
        };
        for _ in 0..60 * 60 {
            d.step();
            if d.w.pursuit.level == 0 {
                break;
            }
            let Some(i) = units(&d).into_iter().find(|&i| d.w.slots[i].role == Role::Vehicle && open(&d, i)) else { continue };
            tried += 1;
            let (a, id) = (d.w.curr[i], d.w.curr[i].id);
            d.w.send_home(i);
            for _ in 0..60 {
                // The player walks away and has the van at the back.
                let (dx, dz, _) = unit(d.player.x - a.x, d.player.z - a.z);
                d.walk_to(d.player.x + dx, d.player.z + dz, 1.0);
                let before = open(&d, i);
                d.step();
                if d.w.curr[i].id != id {
                    if before {
                        gone.push(seed);
                    }
                    break;
                }
            }
            break;
        }
    }
    println!("{tried} vans sent home in the open, vanished in chases {gone:?}");
    assert!(tried >= 6, "only {tried} tries");
    assert!(gone.is_empty(), "vans vanished close behind the player in chases {gone:?}");
}


/// The crew gets out on one side and the player is on the other: they run round the van instead of into it.
#[test]
fn people_on_foot_run_round_a_parked_car() {
    let mut late = Vec::new();

    for (seed, shift) in [(1, -1.6f32), (2, -0.6), (3, 0.0), (4, 0.6), (5, 1.6)] {
        let mut d = loops(3.0, seed);
        d.density(0, 0);
        d.place(12.0, 20.0);
        d.run(30);
        warn(&mut d, 1);
        // A van stands lengthwise between the assistant and the player.
        d.others.push(block(4.0, 20.0, 1.0, 2.6));
        d.step();
        let y = d.w.nav.height(2.4, 20.0 + shift);
        let i = d.w.create_officer(2.4, y, 20.0 + shift, u32::MAX).unwrap();
        d.w.make_unit(i, 1);
        // In the middle of a chase the team knows where the player is.
        (d.w.pursuit.engaged, d.w.pursuit.team, d.w.pursuit.since) = (true, Team::Chase, 0.0);
        d.w.pursuit.belief = [d.player.x, d.player.y, d.player.z];
        let id = d.w.curr[i].id;
        let mut t = 0;
        while t < 8 * 60 && d.w.curr[i].id == id && dist(d.w.curr[i].x, d.w.curr[i].z, d.player.x, d.player.z) > 3.0 {
            d.step();
            t += 1;
        }
        let a = &d.w.curr[i];
        println!("shift {shift}: {:.1} s, now at {:.1},{:.1}", t as f32 / 60.0, a.x, a.z);
        late.extend((t >= 5 * 60).then_some(shift));
    }
    assert!(late.is_empty(), "still not round the van after 5 s from {late:?}");
}

/// Nothing moves faster than it can: no one is thrown by a push, and no vehicle jumps when it starts from the kerb.
#[test]
fn nobody_is_flung_and_no_vehicle_jumps() {
    let (mut runner, mut jump) = ((0.0f32, String::new()), (0.0f32, String::new()));
    for seed in 1..=8 {
        let (t, w) = world(1 + seed % 4, seed);
        let mut d = Driver::new(w);
        let s = &t.spots;
        let way = route(&d.w, (s.xs[1], s.zs[1]), (s.xs[4], s.zs[4]), true);
        d.place(way[0].0, way[0].1);
        d.density(60, 120);
        d.run(150);
        warn(&mut d, 4 + seed % 2);
        let mut run = Runner::new(way);
        for _ in 0..80 * 60 {
            if d.w.pursuit.team == Team::Chase || run.k > 0 {
                let v = run.breath();
                run.step(&mut d, v);
            }
            d.step();
            if d.w.pursuit.level == 0 {
                break;
            }
            for i in units(&d) {
                let (a, b) = (&d.w.prev[i], &d.w.curr[i]);
                if a.id != b.id || d.w.slots[i].role == Role::Flyer {
                    continue;
                }
                let v = dist(a.x, a.z, b.x, b.z) * 60.0;
                let what = || format!("seed {seed} tick {} arch {} at {:.1},{:.1} {:?} {:?}", d.tick, d.w.slots[i].arch, b.x, b.z, d.w.units[i].duty, d.w.vehs[i].mode);
                if d.w.slots[i].role == Role::Officer {
                    if v > runner.0 {
                        runner = (v, what());
                    }
                } else if v - d.w.vehs[i].v.abs() > jump.0 {
                    jump = (v - d.w.vehs[i].v.abs(), what());
                }
            }
        }
    }
    println!("fastest on foot {:.1} m/s ({}), most sudden vehicle {:.1} m/s above its speed ({})", runner.0, runner.1, jump.0, jump.1);
    assert!(runner.0 < 15.0, "someone on foot moved at {:.1} m/s: {}", runner.0, runner.1);
    assert!(jump.0 < 6.0, "a vehicle jumped at {:.1} m/s: {}", jump.0, jump.1);
}

#[test]
fn crews_get_out_and_back_in() {
    let mut boarded = 0;
    for seed in 1..=5 {
        let (_, mut d) = scene(seed, 10, 10);
        warn(&mut d, 3);
        let out = until(&mut d, 60 * 60, |d| d.active().any(|i| d.w.units[i].duty == Duty::Crew && d.w.units[i].crew_out > 0));
        if out.is_none() {
            continue;
        }
        let car = d.active().find(|&i| d.w.units[i].duty == Duty::Crew).unwrap();
        let id = d.w.curr[car].id;
        let on_foot = d.active().filter(|&i| d.w.units[i].parent == id && d.w.slots[i].role == Role::Officer).count();
        assert!((1..=2).contains(&on_foot) && d.w.curr[car].speed.abs() < 0.6);
        // The player gets into a car and drives off.
        d.player.half = Obstacle::pack(0.93, 2.4);
        for _ in 0..10 * 60 {
            let (x, z) = (d.player.x + 20.0, d.player.z);
            d.walk_to(x, z, 6.0);
            d.step();
            if d.w.resolve(id).is_none() || d.w.units[car].duty != Duty::Crew {
                break;
            }
        }
        if d.w.resolve(id).is_some() && d.w.units[car].duty == Duty::Active && d.w.units[car].crew > 0 {
            boarded += 1;
        }
    }
    assert!(boarded >= 2, "the crew came back in only {boarded} of 5 runs");
}

#[test]
fn a_roof_hides_the_player_from_a_drone() {
    let (t, w) = world(1, 1);
    let mut d = Driver::new(w);
    let c = t.spots.covered;
    d.place(c.0, c.1);
    d.step();
    let i = d.w.take_slot(Role::Flyer, arch::DRONE).unwrap();
    let y = d.w.nav.height(c.0, c.1);
    for (dx, dz, sees) in [(0.0, 0.0, false), (3.0, 0.0, false), (0.0, 20.0, false)] {
        (d.w.curr[i].x, d.w.curr[i].y, d.w.curr[i].z) = (c.0 + dx, y + 20.0, c.1 + dz);
        assert_eq!(d.w.sees_player(i, 65.0, PI, 0.0, true), sees, "{dx} {dz}");
    }
    let open = (t.spots.xs[3], t.spots.zs[3]);
    d.place(open.0, open.1);
    d.step();
    (d.w.curr[i].x, d.w.curr[i].y, d.w.curr[i].z) = (open.0 + 5.0, d.player.y + 12.0, open.1 + 5.0);
    assert!(d.w.sees_player(i, 65.0, PI, 0.0, true));
}

#[test]
fn an_eagle_that_hits_a_van_ends_level_five() {
    let (_, mut d) = scene(1, 20, 20);
    warn(&mut d, 5);
    let ok = until(&mut d, 40 * 60, |d| {
        let u = units(d);
        u.iter().any(|&i| d.w.slots[i].arch == arch::EAGLE) && u.iter().any(|&i| d.w.slots[i].arch == arch::VAN)
    });
    assert!(ok.is_some());
    let eagle = units(&d).into_iter().find(|&i| d.w.slots[i].arch == arch::EAGLE).unwrap();
    let van = units(&d).into_iter().find(|&i| d.w.slots[i].arch == arch::VAN).unwrap();
    let (id, v) = (d.w.curr[van].id, d.w.curr[van]);
    let e = &mut d.w.curr[eagle];
    (e.x, e.y, e.z) = (v.x + 6.0, v.y + 14.0, v.z);
    // Out of sight, so that the eagle keeps to the place it was sent to.
    hide(&mut d, true);
    d.step();
    d.w.units[eagle].phase = 2;
    d.w.units[eagle].timer = 4.0;
    d.w.units[eagle].goal = [v.x, v.y, v.z];
    d.log.clear();
    let hit = (0..120).find(|_| {
        let v = d.w.curr[van];
        d.w.units[eagle].goal = [v.x, v.y, v.z];
        d.step();
        d.w.pursuit.level == 4
    });
    assert!(hit.is_some(), "no hit: {}", describe(&d));
    d.step();
    assert!(d.log.iter().any(|e| e.kind == event::BOSS_HIT && e.b == id));
    assert!(d.log.iter().any(|e| e.kind == event::PURSUIT_CHANGED && e.value == 4.0));
    assert!(d.w.units[eagle].duty == Duty::Stunned && d.w.units[van].duty == Duty::Stunned);
}

#[test]
fn pursuers_arrive_out_of_view() {
    let mut checked = 0;
    for level in 1..=5 {
        for seed in 1..=4 {
            let (t, w) = world(1 + seed % 4, seed);
            let mut d = Driver::new(w);
            let way = route(&d.w, (t.spots.xs[2], t.spots.zs[2]), (t.spots.xs[5], t.spots.zs[6]), true);
            d.place(way[0].0, way[0].1);
            d.density(40, 80);
            d.run(130);
            warn(&mut d, level);
            let mut run = Runner::new(way);
            for _ in 0..40 * 60 {
                run.step(&mut d, 5.0);
                d.log.clear();
                d.step();
                let p = d.w.player;
                for e in d.log.clone().iter().filter(|e| e.kind == event::SPAWNED) {
                    let i = d.w.resolve(e.a);
                    let Some(i) = i.filter(|&i| d.w.units[i].on && d.w.units[i].parent == 0) else { continue };
                    let (dx, dz, l) = unit(e.x - p.x, e.z - p.z);
                    assert!(l >= 35.0, "level {level}: arch {} appeared {l} m away", d.w.slots[i].arch);
                    assert!(dx * p.tx + dz * p.tz < 0.7072, "level {level}: arch {} appeared in front", d.w.slots[i].arch);
                    checked += 1;
                }
            }
        }
    }
    assert!(checked > 60, "only {checked} arrivals");
}

#[test]
fn chases_repeat_exactly_and_never_touch_walls() {
    let play = |seed: u32, level: u32| {
        let (t, w) = world(1 + seed % 4, seed);
        let mut d = Driver::new(w);
        let way = route(&d.w, (t.spots.xs[5], t.spots.zs[5]), t.spots.covered, true);
        d.place(way[0].0, way[0].1);
        d.density(60, 120);
        warn(&mut d, level);
        let mut run = Runner::new(way);
        let mut worst = (0.0f32, 0u32);
        for _ in 0..60 * 60 {
            if d.w.pursuit.team == Team::Chase || run.k > 0 {
                run.step(&mut d, 5.6);
            }
            d.step();
            for i in d.active().collect::<Vec<_>>() {
                if d.w.units[i].on && d.w.slots[i].role != Role::Flyer {
                    let o = wall_overlap(&d.w, i);
                    if o > worst.0 {
                        worst = (o, d.w.slots[i].arch);
                    }
                }
            }
        }
        (d.w.state_hash(), worst)
    };
    for level in 1..=5 {
        let (a, b) = (play(level + 2, level), play(level + 2, level));
        assert_eq!(a.0, b.0, "level {level}");
        assert!(a.1 .0 < 0.12, "level {level}: archetype {} is {} m inside a wall", a.1 .1, a.1 .0);
    }
}

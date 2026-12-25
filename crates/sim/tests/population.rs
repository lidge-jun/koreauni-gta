mod common;
use anam_sim::abi::*;
use anam_sim::math::*;
use anam_sim::nav::NONE;
use anam_sim::world::*;
use common::*;

#[test]
fn nothing_appears_near_or_in_front_of_the_player() {
    let mut d = Driver::new(world(1, 4).1);
    d.density(80, 200);
    // Drive along the ring road at 20 m/s for five minutes.
    let (x, z) = (d.w.nav.nodes.iter().map(|n| n.x).fold(0.0, f32::max) * 0.55, 200.0);
    let route = [(x, -z), (x, z), (-x, z), (-x, -z)];
    d.place(-x, -z);
    d.player.half = Obstacle::pack(0.93, 2.45);
    let mut k = 0;
    let (mut spawned, mut closest, mut angle) = (0, f32::MAX, PI);
    for _ in 0..18_000 {
        if d.walk_to(route[k].0, route[k].1, 20.0) < 0.1 {
            k = (k + 1) % 4;
        }
        let p = d.player;
        let (tx, tz, _) = unit(p.vx, p.vz);
        for e in d.step().iter().filter(|e| e.kind == event::SPAWNED) {
            let (dx, dz, r) = unit(e.x - p.x, e.z - p.z);
            closest = closest.min(r);
            angle = angle.min(wrap(yaw_of(dx, dz) - yaw_of(tx, tz)).abs());
            spawned += 1;
        }
    }
    println!("{spawned} spawned, closest {closest:.1} m, smallest angle {:.1} degrees, {} vehicles, {} walkers", angle.to_degrees(), d.w.vehicles, d.w.walkers);
    assert!(spawned > 600);
    assert!(closest >= 34.9 && angle >= 44.9f32.to_radians());
    assert!(d.w.vehicles >= 70 && d.w.walkers >= 180, "{} {}", d.w.vehicles, d.w.walkers);
}

#[test]
fn the_camera_never_sees_a_spawn() {
    let mut d = Driver::new(world(2, 4).1);
    let mut walk = Stroll::new(&mut d, 1, 0.0, 0.0);
    d.density(80, 200);
    let (mut hidden, mut n) = (0, 0);
    for t in 0..7200 {
        walk.step(&mut d, 5.0);
        // The camera looks sideways, away from the direction of travel.
        let yaw = wrap(d.player.yaw + 1.8 + (t as f32 * 0.01));
        let eye = [d.player.x, d.player.y + 3.0, d.player.z];
        d.cmd(op::VIEW, 0, &[eye[0], eye[1], eye[2], yaw, 0.7]);
        for e in d.step().to_vec().iter().filter(|e| e.kind == event::SPAWNED) {
            n += 1;
            let (dx, dz, r) = unit(e.x - eye[0], e.z - eye[2]);
            if wrap(yaw_of(dx, dz) - yaw).abs() < 0.7 && r < 230.0 {
                hidden += 1;
                assert!(!d.w.nav.sight(eye, [e.x, e.y + 1.5, e.z]), "visible spawn at {r:.0} m");
            }
        }
    }
    println!("{n} spawns, {hidden} inside the view angle but behind walls");
    assert!(n > 300);
}

/// Every path gets its people, and nobody starts inside a building, even where the path runs along a wall.
#[test]
fn nobody_is_created_inside_a_wall() {
    for seed in 1..=4 {
        let (_, mut w) = world(seed, seed);
        let mut people = 0;
        for k in 0..w.roads.walk_edges.len() {
            let e = w.roads.walk_edges[k];
            let d = w.nav.edges[e as usize];
            if d.flags & (anam_sim::nav::edge_flag::CROSSING | anam_sim::nav::edge_flag::STAIRS) != 0 || d.len < 3.0 {
                continue;
            }
            w.create_group(e, d.len * 0.5, 4);
            let now: Vec<usize> = (0..w.slots.len()).filter(|&i| w.slots[i].role == Role::Ped).collect();
            assert!(!now.is_empty(), "town {seed}: nobody on edge {e}");
            for i in now {
                people += 1;
                let o = wall_overlap(&w, i);
                assert!(o <= 0.05, "town {seed}: someone on edge {e} starts {o:.2} m inside a wall");
                w.remove(i);
            }
        }
        assert!(people > 1000, "town {seed}: only {people} people");
    }
}

#[test]
fn every_spawn_and_despawn_is_reported_once() {
    let mut d = Driver::new(world(1, 5).1);
    let mut live = std::collections::BTreeSet::new();
    let mut note = |ev: &[Event]| {
        for e in ev {
            match e.kind {
                event::SPAWNED => assert!(live.insert(e.a), "spawned twice"),
                event::DESPAWNED => assert!(live.remove(&e.a), "removed twice"),
                _ => {}
            }
        }
        live.len()
    };
    d.density(150, 362);
    let mut most = 0;
    for t in 0..1500 {
        if t == 600 {
            d.density(0, 0);
        }
        if t == 700 {
            assert_eq!(d.active().count(), 0);
            d.density(30, 60);
        }
        let n = note(d.step());
        most = most.max(n);
        assert_eq!(n, d.active().count());
    }
    assert!(most >= 480, "{most}");
    assert_eq!((d.w.vehicles, d.w.walkers), (30, 60));
    assert!(d.active().all(|i| slot_of(d.w.curr[i].id) == i as u32 && d.w.curr[i].flags & flag::ACTIVE != 0));
}

#[test]
fn proxies_are_wanted_near_the_player_only() {
    let mut d = loops(3.5, 1);
    d.place(-80.0, 0.0);
    d.cmd(op::SPAWN, archetype_sedan(), &[-80.0, 0.0, 10.0, PI]);
    d.step();
    let i = d.vehicles()[0];
    let (x, z) = (d.w.curr[i].x, d.w.curr[i].z);
    let mut at = |r: f32| {
        d.place(x - r, z);
        d.w.vehs[i].v = 0.0;
        d.step();
        d.w.curr[i].flags & flag::WANTS_PROXY != 0
    };
    assert_eq!([at(40.0), at(30.0), at(24.0), at(30.0), at(33.5), at(28.0)], [false, false, true, true, false, false]);
}
fn archetype_sedan() -> u32 {
    anam_sim::archetype::SEDAN
}

#[test]
fn takeover_mirrors_and_release_resumes_or_parks() {
    let mut d = loops(3.5, 1);
    d.cmd(op::SPAWN, archetype_sedan(), &[80.0, 0.0, 0.0, 0.0]);
    d.run(30);
    let i = d.vehicles()[0];
    let id = d.w.curr[i].id;
    d.cmd(op::TAKEOVER, id, &[]);
    let mut o = Obstacle { id, x: 81.0, z: -5.0, yaw: 0.4, vx: 1.0, half: Obstacle::pack(0.93, 2.45), ..Default::default() };
    d.others = vec![o];
    d.step();
    assert_eq!((d.w.curr[i].x, d.w.curr[i].z, d.w.curr[i].yaw), (81.0, -5.0, 0.4));
    assert!(d.w.curr[i].flags & flag::PHYSICS != 0 && d.w.resolve(id) == Some(i));
    // A missing obstacle freezes the body and reports once.
    d.others.clear();
    d.run(10);
    assert_eq!((d.w.curr[i].x, d.w.curr[i].vx, d.count(event::ABI_FAULT)), (81.0, 0.0, 1));
    // Clear case: back to the lane.
    d.cmd(op::RELEASE, id, &[82.0, 0.0, -5.0, 0.2, 0.0, 0.0]);
    d.run(240);
    let a = d.w.curr[i];
    assert!(a.flags & flag::PHYSICS == 0 && a.z < -15.0 && a.speed > 3.0 && (a.x - 81.75).abs() < 0.4, "rejoined at {:.1} {:.1} v {:.1}", a.x, a.z, a.speed);
    // Without a driver it stays where it was left.
    d.cmd(op::TAKEOVER, id, &[]);
    o.x = 90.0;
    o.z = 40.0;
    d.others = vec![o];
    d.cmd(op::ABANDON, id, &[]);
    d.run(5);
    d.others.clear();
    d.cmd(op::RELEASE, id, &[90.0, 0.0, 40.0, 1.0, 0.0, 0.0]);
    d.run(300);
    assert_eq!((d.w.curr[i].x, d.w.curr[i].z, d.behaviour(i)), (90.0, 40.0, behaviour::PARKED));
}

#[test]
fn release_behind_a_wall_parks() {
    let (t, w) = world(1, 1);
    let mut d = Driver::new(w);
    d.cmd(op::SPAWN, archetype_sedan(), &[t.spots.xs[3], 0.0, 0.0, 0.0]);
    d.run(5);
    let i = d.vehicles()[0];
    let id = d.w.curr[i].id;
    // Inside the building next to the arterial, 11 m from its centre line.
    let (x, z) = (t.spots.xs[3] + 13.0, (t.spots.zs[0] + t.spots.zs[1]) * 0.5);
    d.cmd(op::TAKEOVER, id, &[]);
    d.others = vec![Obstacle { id, x, z, y: d.w.nav.height(x, z), half: Obstacle::pack(0.93, 2.45), ..Default::default() }];
    d.run(2);
    d.others.clear();
    d.cmd(op::RELEASE, id, &[x, d.w.nav.height(x, z), z, 0.0, 0.0, 0.0]);
    d.run(60);
    assert_eq!(d.behaviour(i), behaviour::PARKED);
    assert_ne!(d.w.vehs[i].edge(), 0);
    assert_eq!(d.w.vehs[i].edge(), NONE);
    assert_eq!(d.w.slots[i].role, Role::Vehicle);
}

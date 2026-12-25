mod common;
use anam_sim::abi::*;
use anam_sim::crowd::Mood;
use anam_sim::junction::Light;
use anam_sim::math::*;
use anam_sim::nav::{edge_flag as ef, NONE};
use common::*;

fn city(seed: u32) -> Driver {
    let mut d = Driver::new(world(1, seed).1);
    d.density(40, 200);
    d
}

#[test]
fn people_stay_on_the_pavement_and_cross_on_green() {
    let mut d = city(3);
    let mut walk = Stroll::new(&mut d, 3, 0.0, 0.0);
    let (mut on, mut all, mut entered, mut close, mut pairs) = (0u32, 0u32, 0u32, 0u32, 0u32);
    let mut was = vec![NONE; d.w.slots.len()];
    for t in 0..10_800 {
        walk.step(&mut d, 2.0);
        d.step();
        for i in d.walkers() {
            let p = d.w.peds[i];
            if p.leader == NONE && p.on_cross != NONE && was[i] == NONE {
                let e = p.edge;
                if d.w.roads.walk_signal[e as usize] != NONE {
                    entered += 1;
                    let (light, left) = d.w.light(d.w.roads.walk_signal[e as usize], d.w.nav.edges[e as usize].flags);
                    assert!(light != Light::Red, "walker {i} starts on red, {left} s left");
                }
            }
            was[i] = p.on_cross;
        }
        if t % 30 == 0 {
            let w = d.walkers();
            for (k, &i) in w.iter().enumerate() {
                let a = d.w.curr[i];
                all += 1;
                let near = d.w.roads.nearest(&d.w.nav, a.x, a.z, 12.0, |e| d.w.nav.edges[e as usize].flags & ef::WALK != 0);
                on += near.is_some_and(|(e, _, r)| r <= d.w.nav.edges[e as usize].hw + 0.5) as u32;
                for &j in &w[k + 1..] {
                    let b = d.w.curr[j];
                    let r = dist(a.x, a.z, b.x, b.z);
                    pairs += (r < 1.5) as u32;
                    close += (r < 0.36) as u32;
                }
            }
        }
    }
    let share = on as f32 / all as f32;
    println!("{:.1} % on the pavement, {entered} signalled crossings started, {close} of {pairs} close pairs overlap", share * 100.0);
    assert!(share > 0.97 && entered > 20);
    assert!(close * 100 <= pairs, "people walk through each other");
    assert_eq!(d.count(event::DOWNED), 0);
}

#[test]
fn groups_phones_and_umbrellas() {
    let mut d = city(4);
    let mut walk = Stroll::new(&mut d, 4, 0.0, 0.0);
    d.run(1200);
    let flagged = |d: &Driver, f: u32| d.walkers().into_iter().filter(|&i| d.w.curr[i].flags & f != 0).count();
    let (groups, phones) = (flagged(&d, flag::GROUPED), flagged(&d, flag::PHONE));
    let mean = |v: Vec<f32>| v.iter().sum::<f32>() / v.len() as f32;
    let far: Vec<f32> = d.walkers().into_iter().filter(|&i| d.w.peds[i].leader != NONE).map(|i| {
        let (a, b) = (d.w.curr[i], d.w.curr[d.w.peds[i].leader as usize]);
        dist(a.x, a.z, b.x, b.z)
    }).collect();
    let pace = |d: &Driver, phone: bool| mean(d.walkers().into_iter().filter(|&i| d.w.peds[i].phone == phone && d.w.peds[i].mates == 1).map(|i| d.w.peds[i].pace).collect());
    println!("{groups} in groups, {phones} on the phone, members {:.2} m from their leader, pace {:.2} against {:.2} m/s", mean(far.clone()), pace(&d, true), pace(&d, false));
    assert!(groups > 60 && phones > 12 && mean(far) < 1.8);
    assert!(pace(&d, true) < pace(&d, false) * 0.85);
    assert_eq!(flagged(&d, flag::UMBRELLA), 0);
    d.cmd(op::RAIN, 0, &[0.8]);
    for _ in 0..30 {
        walk.step(&mut d, 1.0);
        d.step();
    }
    assert!(flagged(&d, flag::UMBRELLA) * 10 > d.walkers().len() * 7);
    d.cmd(op::RAIN, 0, &[0.0]);
    d.run(30);
    assert_eq!(flagged(&d, flag::UMBRELLA), 0);
}

#[test]
fn the_megaphone_scatters_the_crowd_and_fear_spreads() {
    let mut d = city(5);
    d.run(900);
    // The busiest spot
    let w = d.walkers();
    let count = |d: &Driver, x: f32, z: f32, r: f32| w.iter().filter(|&&i| dist(d.w.curr[i].x, d.w.curr[i].z, x, z) < r).count();
    let c = *w.iter().max_by_key(|&&i| count(&d, d.w.curr[i].x, d.w.curr[i].z, 9.0)).unwrap();
    let (x, z) = (d.w.curr[c].x, d.w.curr[c].z);
    // Half of the bystanders are out of earshot and only see the others run.
    let inside: Vec<usize> = w.iter().copied().filter(|&i| dist(d.w.curr[i].x, d.w.curr[i].z, x, z) < 5.0).collect();
    let spread = |d: &Driver| inside.iter().map(|&i| dist(d.w.curr[i].x, d.w.curr[i].z, x, z)).sum::<f32>() / inside.len() as f32;
    let before = spread(&d);
    d.cmd(op::STARTLE, 0, &[x, 0.0, z, 5.0, 1.0]);
    d.step();
    let started: Vec<usize> = w.iter().copied().filter(|&i| matches!(d.w.peds[i].mood, Mood::Flee | Mood::Cower)).collect();
    let mut caught = 0;
    let mut top = 0.0f32;
    for _ in 0..240 {
        d.step();
        caught = caught.max(w.iter().filter(|&&i| d.w.peds[i].mood == Mood::Flee && !started.contains(&i)).count());
        top = top.max(inside.iter().map(|&i| d.w.curr[i].speed).fold(0.0, f32::max));
    }
    println!("{} people within 5 m, mean distance {before:.1} to {:.1} m, {caught} more caught the panic, top speed {top:.1} m/s", inside.len(), spread(&d));
    assert!(caught >= 1, "fear does not spread");
    assert!(inside.len() >= 2 && started.len() >= inside.len());
    assert!(spread(&d) > before + 6.0 && top > 3.0);
    d.run(60 * 25);
    let calm = inside.iter().filter(|&&i| matches!(d.w.peds[i].mood, Mood::Walk | Mood::Wait | Mood::Idle)).count();
    assert!(calm * 10 >= inside.len() * 8, "{calm} of {} calmed down", inside.len());
}

#[test]
fn people_jump_away_from_a_speeding_car_and_get_up_after_a_hit() {
    let mut d = city(6);
    d.run(900);
    d.player.half = Obstacle::pack(0.93, 2.45);
    let (mut dodged, mut hits) = (0, 0);
    // Drive along pavements at 13 m/s, straight at people.
    for round in 0..14 {
        let w = d.walkers();
        let i = w[(round * 17) % w.len()];
        let (a, e) = (d.w.curr[i], d.w.peds[i].edge);
        let u = d.w.roads.dir[e as usize];
        d.place(a.x - u.0 * 26.0, a.z - u.1 * 26.0);
        let mut seen = std::collections::BTreeSet::new();
        for _ in 0..200 {
            let p = d.player;
            d.walk_to(p.x + u.0, p.z + u.1, 13.0);
            d.step();
            for i in d.walkers() {
                if d.w.peds[i].mood == Mood::Dodge && seen.insert(i) {
                    dodged += 1;
                }
            }
        }
        hits = d.count(event::DOWNED);
    }
    println!("{dodged} dodged, {hits} knocked down, {} near misses", d.count(event::NEAR_MISS));
    assert!(dodged > 10 && dodged > hits && d.count(event::NEAR_MISS) > 3);
    // A deliberate knock-out through the command
    let i = d.walkers()[0];
    let id = d.w.curr[i].id;
    let a = d.w.curr[i];
    d.place(a.x + 40.0, a.z);
    d.player.half = Obstacle::pack(0.25, 0.25);
    d.cmd(op::DOWN, id, &[3.0]);
    d.run(30);
    assert!(d.w.curr[i].flags & flag::DOWNED != 0 && d.behaviour(i) == behaviour::DOWN);
    d.run(60 * 12);
    if d.w.curr[i].id == id {
        assert!(d.w.curr[i].flags & flag::DOWNED == 0 && wrap(d.w.curr[i].yaw).abs() <= PI);
    }
}

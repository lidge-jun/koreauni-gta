mod common;
use anam_sim::abi::*;
use anam_sim::math::*;
use anam_sim::world::*;
use common::*;

/// One minute with every kind of input: walking, driving, startling, rain, takeover and release.
fn script(d: &mut Driver, ticks: u32) -> Vec<u32> {
    let mut walk = Stroll::new(d, 5, 0.0, 0.0);
    d.density(80, 200);
    let mut hashes = vec![];
    let mut taken = None;
    for t in 1..=ticks {
        walk.step(d, if t % 900 < 450 { 4.6 } else { 7.2 });
        match t % 1200 {
            300 => d.cmd(op::STARTLE, 0, &[d.player.x, 0.0, d.player.z, 14.0, 0.9]),
            400 => d.cmd(op::RAIN, 0, &[(t / 1200 % 2) as f32]),
            500 => {
                let i = d.vehicles()[3];
                taken = Some(d.w.curr[i].id);
                d.cmd(op::TAKEOVER, d.w.curr[i].id, &[]);
            }
            700 => {
                if let Some(id) = taken.take() {
                    let o = d.others.pop().unwrap();
                    d.cmd(op::RELEASE, id, &[o.x, o.y, o.z, o.yaw, 0.0, 0.0]);
                }
            }
            _ => {}
        }
        if let Some(id) = taken {
            let i = d.w.resolve(id).unwrap();
            let a = d.w.curr[i];
            let (dx, dz) = forward(a.yaw);
            let s = &d.w.slots[i];
            d.others = vec![Obstacle { id, x: a.x + dx * 0.01, y: a.y, z: a.z + dz * 0.01, yaw: a.yaw, vx: dx * 0.6, vz: dz * 0.6, half: Obstacle::pack(s.hw, s.hl) }];
        }
        d.step();
        if t % 600 == 0 {
            hashes.push(d.w.state_hash());
        }
    }
    hashes
}

#[test]
fn the_same_seed_and_inputs_give_the_same_hash() {
    let run = |seed: u32| script(&mut Driver::new(world(1, seed).1), 3600);
    let (a, b, c) = (run(7), run(7), run(8));
    println!("{a:08x?}");
    assert_eq!(a, b);
    assert!(a.iter().zip(&c).all(|(x, y)| x != y));
    assert!(a.windows(2).all(|w| w[0] != w[1]));
}

#[test]
fn reset_equals_a_new_world() {
    let mut d = Driver::new(world(1, 3).1);
    script(&mut d, 900);
    d.w.reset(9);
    let mut e = Driver::new(world(1, 9).1);
    let mut d = Driver::new(d.w);
    assert_eq!(script(&mut d, 1200), script(&mut e, 1200));
}

#[test]
fn hidden_state_is_part_of_the_hash() {
    let mut d = Driver::new(world(1, 3).1);
    d.density(10, 10);
    d.run(60);
    let h = d.w.state_hash();
    d.w.rng_crowd.next_u32();
    assert_ne!(h, d.w.state_hash());
    let i = d.vehicles()[0];
    let h = d.w.state_hash();
    d.w.vehs[i].gate_wait += 1.0;
    assert_ne!(h, d.w.state_hash());
    assert!(d.w.slots.iter().filter(|s| s.role != Role::Free).count() == 20);
}

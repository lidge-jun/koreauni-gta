use anam_sim::abi::*;
use anam_sim::archetype;
use anam_sim::math;
use anam_sim::rng::Rng;

#[test]
fn records_have_the_documented_layout() {
    let mut a = Agent { x: 1.0, yaw: 2.0, vx: 3.0, pitch: 4.0, speed: 5.0, anim: 6.0, id: 7, arch: 8, flags: 9, state: 10, ..Default::default() };
    a.z = 11.0;
    let w: [u32; 16] = unsafe { core::mem::transmute(a) };
    let f = |i: usize| f32::from_bits(w[i]);
    assert_eq!([f(0), f(2), f(3), f(4), f(8), f(10), f(11)], [1.0, 11.0, 2.0, 3.0, 4.0, 5.0, 6.0]);
    assert_eq!([w[12], w[13], w[14], w[15]], [7, 8, 9, 10]);
    let o = Obstacle { half: Obstacle::pack(0.93, 2.45), ..Default::default() };
    assert!((o.half_w() - 0.93).abs() < 1e-4 && (o.half_l() - 2.45).abs() < 1e-4);
    let id = make_id(kind::VEHICLE, 255, 511);
    assert_eq!((kind_of(id), slot_of(id), (id >> 20) & 0xff), (3, 511, 255));
}

#[test]
fn maths_stays_close_to_std() {
    let mut a = -40.0f32;
    while a < 40.0 {
        let (s, c) = math::sin_cos(a);
        assert!((s - a.sin()).abs() < 2e-4 && (c - a.cos()).abs() < 2e-4, "{a}: {s} {c}");
        let (x, z) = (c * 3.0, s * 3.0);
        assert!(math::wrap(math::atan2(z, x) - z.atan2(x)).abs() < 2e-4, "{a}");
        let (fx, fz) = math::forward(a);
        assert!(math::wrap(math::yaw_of(fx, fz) - a).abs() < 4e-4, "{a}");
        assert!(math::wrap(a).abs() <= math::PI + 1e-5);
        a += 0.013;
    }
    // Yaw 0 faces north, positive turns left, as in contracts/math.ts.
    assert_eq!(math::forward(0.0), (0.0, -1.0));
    assert!(math::forward(0.5).0 < 0.0);
}

#[test]
fn archetypes_are_unique_and_the_hash_reacts() {
    for (i, a) in archetype::TABLE.iter().enumerate() {
        assert!(archetype::TABLE[..i].iter().all(|b| b.index != a.index));
    }
    assert_ne!(archetype::table_hash(), 0);
}

#[test]
fn random_streams_repeat_and_differ() {
    let take = |s: u32, k: u32| { let mut r = Rng::new(s, k); (0..8).map(|_| r.next_u32()).collect::<Vec<_>>() };
    assert_eq!(take(1, 1), take(1, 1));
    assert_ne!(take(1, 1), take(1, 2));
    assert_ne!(take(1, 1), take(2, 1));
    let mut r = Rng::new(5, 5);
    let mean = (0..10_000).map(|_| r.unit()).sum::<f32>() / 10_000.0;
    assert!((mean - 0.5).abs() < 0.02);
    assert!((0..1000).all(|_| r.below(7) < 7));
}

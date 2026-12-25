mod common;
use anam_sim::abi::*;
use common::*;
use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};

struct Counting;
static COUNT: AtomicU64 = AtomicU64::new(0);
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        COUNT.fetch_add(1, Relaxed);
        System.alloc(l)
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        System.dealloc(p, l)
    }
}
#[global_allocator]
static A: Counting = Counting;

#[test]
fn step_never_allocates() {
    let mut w = world(1, 1).1;
    let p = Obstacle { id: PLAYER_ID, y: 30.0, half: Obstacle::pack(0.25, 0.25), ..Default::default() };
    let mut used = 0;
    let mut most = 0;

    for t in 1..=3600u32 {
        w.obstacles[0] = Obstacle { x: t as f32 * 0.05, vx: 3.0, ..p };
        let mut n = 0;
        let mut cmd = |op: u32, target: u32, f: [f32; 6]| {
            w.commands[n] = Command { op, target, f };
            n += 1;
        };
        match t % 600 {
            1 => cmd(op::DENSITY, 0, [if t > 1800 { 40.0 } else { 80.0 }, 200.0, 0.0, 0.0, 0.0, 0.0]),
            200 => cmd(op::STARTLE, 0, [t as f32 * 0.05, 0.0, 0.0, 30.0, 1.0, 0.0]),
            300 => cmd(op::RAIN, 0, [1.0; 6]),
            // Every level gets ten seconds with the player in the open.
            310 => cmd(op::SET_WARNING, 1 + t / 600 % 5, [t as f32 * 0.05, 30.0, 0.0, 0.0, 0.0, 0.0]),

            _ => {}
        }
        let before = COUNT.load(Relaxed);
        w.step(t, 1, n);
        w.state_hash();
        used += COUNT.load(Relaxed) - before;
        most = most.max(w.pursuit.pursuers);

    }
    assert!(w.vehicles > 20 && w.walkers > 150);
    assert!(most >= 5, "only {most} pursuers");
    assert_eq!(used, 0, "allocations inside step");
}

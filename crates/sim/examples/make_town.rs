//! Writes the synthetic town for the TypeScript tests and prints native hashes of the shared script: make_town out.bin
use anam_sim::abi::*;
use anam_sim::nav::Nav;
use anam_sim::town::Town;
use anam_sim::world::World;

fn main() {
    let bytes = Town::new(1).to_bytes();
    std::fs::write(std::env::args().nth(1).expect("path"), &bytes).unwrap();
    let mut w = World::new(Nav::parse(&bytes).unwrap(), 7, 512, 256, 256);
    // The same script is in tests/sim/wasm.test.ts.
    for t in 1..=3600u32 {
        let x = ((t % 1200) as f32 - 600.0) * 0.05;
        w.obstacles[0] = Obstacle { id: 0x1010_1000, x, y: 30.0, z: 4.0, vx: 3.0, half: Obstacle::pack(0.25, 0.2), ..Default::default() };
        let mut n = 0;
        let mut cmd = |op: u32, target: u32, f: [f32; 6]| {
            w.commands[n] = Command { op, target, f };
            n += 1;
        };
        if t == 1 {
            cmd(op::DENSITY, 0, [80.0, 200.0, 0.0, 0.0, 0.0, 0.0]);
        }
        if t % 700 == 300 {
            cmd(op::SET_WARNING, t / 700 % 5 + 1, [x, 30.0, 4.0, 0.0, 0.0, 0.0]);
        }
        if t % 900 == 500 {
            cmd(op::STARTLE, 0, [x, 30.0, 4.0, 25.0, 1.0, 0.0]);
        }
        w.step(t, 1, n);
        if t % 600 == 0 {
            println!("{t} {}", w.state_hash());
        }
    }
}

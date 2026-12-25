//! Plays scripted chases: chase -- log seed level script seconds   or   chase -- table level script seeds
#[path = "../tests/common/mod.rs"]
mod common;
use common::chase::*;
use anam_sim::abi::*;
use anam_sim::math::*;

use common::*;


struct Play {
    d: Driver,
    run: Runner,
    script: String,
    jog: [(f32, f32); 2],
}
fn start(seed: u32, script: &str) -> Play {
    let (t, w) = world(1 + seed % 4, seed);
    let mut d = Driver::new(w);
    let s = &t.spots;
    let mut walk = Stroll::new(&mut d, seed, 0.0, 0.0);
    for _ in 0..(400 + seed * 137 % 900) {
        walk.step(&mut d, 3.0);
    }
    d.density(80, 200);
    let me = (d.player.x, d.player.z);
    // The careless player jogs up and down one stretch of pavement.
    let jog = {
        let w = &d.w;
        let e = w.roads.nearest(&w.nav, me.0, me.1, 40.0, |e| w.nav.edges[e as usize].flags & anam_sim::nav::edge_flag::SIDEWALK != 0).unwrap().0;
        let q = w.nav.edges[e as usize];
        [q.from, q.to].map(|n| (w.nav.nodes[n as usize].x, w.nav.nodes[n as usize].z))
    };

    let way = match script {
        "cover" => route(&d.w, me, s.covered, true),
        "under" => route(&d.w, me, s.underpass, true),
        "far" => route(&d.w, me, (s.xs[(seed % 6 + 1) as usize], s.zs[6]), true),
        "drive" => route(&d.w, me, (s.xs[if me.0 > 0.0 { 1 } else { 6 }], s.zs[if me.1 > 0.0 { 1 } else { 6 }]), false),
        _ => vec![me],
    };
    if script == "drive" {
        d.place(way[0].0, way[0].1);
        d.player.half = Obstacle::pack(0.93, 2.4);
        d.player.yaw = yaw_of(way[1].0 - way[0].0, way[1].1 - way[0].1);
    }
    if script == "sit" {
        d.player.half = Obstacle::pack(0.93, 2.4);
    }
    (d.player.vx, d.player.vz) = (0.0, 0.0);
    d.run(150);

    Play { d, run: Runner::new(way), script: script.into(), jog }
}
impl Play {
    fn step(&mut self, t: u32) {
        let d = &mut self.d;
        // The run begins when the first pursuer is noticed, as a real player would do.
        let go = self.run.k > 0 || d.w.pursuit.team == anam_sim::pursuit::Team::Chase;
        match self.script.as_str() {
            "jog" => {
                let q = self.jog[(t / 600 % 2) as usize];
                d.walk_to(q.0, q.1, 3.2);
            }
            "stand" | "sit" => {}
            "drive" if go => {
                self.run.drive(d, 19.0);
            }
            _ if go => {
                self.run.step(d, 6.4);
            }
            _ => {}
        }
        d.step();
    }
}
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let n = |i: usize| a[i].parse::<u32>().unwrap();
    if a[0] == "log" {
        let mut p = start(n(1), &a[3]);
        warn(&mut p.d, n(2));
        for t in 0..n(4) * 60 {
            p.step(t);
            if t % 60 == 0 {
                println!("{:3} {}", t / 60, describe(&p.d));
            }
            for e in p.d.log.drain(..).filter(|e| matches!(e.kind, event::CAUGHT | event::PURSUIT_CHANGED | event::BOSS_HIT)) {
                println!("    event {} a {} value {} at {:.1}s", e.kind, e.a, e.value, t as f32 / 60.0);
            }
            if p.d.w.pursuit.level == 0 {
                break;
            }
        }
        return;
    }
    let (mut caught, mut away) = (0, 0);
    for seed in 1..=n(3) {
        let mut p = start(seed, &a[2]);
        warn(&mut p.d, n(1));
        let mut end = "open";
        let (mut t, mut first) = (0, 0);
        while t < 180 * 60 {
            p.step(t);
            t += 1;
            if first == 0 && p.d.w.pursuit.engaged {
                first = t;
            }
            if p.d.w.pursuit.level == 0 {
                end = if p.d.w.pursuit.caught > 0 { "caught" } else { "away" };
                break;
            }
        }
        caught += (end == "caught") as u32;
        away += (end == "away") as u32;
        print!("{}:{} {:.0}/{:.0}s  ", seed, end, first as f32 / 60.0, t as f32 / 60.0);
    }
    println!("\nlevel {} {}: caught {} away {} of {}", n(1), a[2], caught, away, n(3));
}

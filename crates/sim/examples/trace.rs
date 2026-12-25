//! Pictures and a log of one chase: trace nav.bin out level seed x z targetx targetz [seconds between pictures]
//! The player notices the first pursuer who gives chase, then runs to the target and stays there.
#[path = "../tests/common/mod.rs"]
mod common;
#[path = "../tests/common/draw.rs"]
mod draw;
use anam_sim::abi::*;
use anam_sim::nav::{edge_flag as ef, Nav};
use anam_sim::world::World;
use common::chase::*;
use common::*;
use draw::*;
use std::fmt::Write;

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let f = |i: usize| a[i].parse::<f32>().unwrap();
    let n = Nav::parse(&std::fs::read(&a[0]).unwrap()).unwrap();
    let mut d = Driver::new(World::new(n, f(3) as u32, 512, 256, 256));
    let near = |d: &Driver, x: f32, z: f32| {
        let e = d.w.roads.nearest(&d.w.nav, x, z, 80.0, |e| d.w.nav.edges[e as usize].flags & ef::SIDEWALK != 0).unwrap().0;
        let q = d.w.nav.nodes[d.w.nav.edges[e as usize].from as usize];
        (q.x, q.z)
    };
    let (from, to) = (near(&d, f(4), f(5)), near(&d, f(6), f(7)));
    d.place(from.0, from.1);
    d.density(80, 200);
    d.run(180);
    warn(&mut d, f(2) as u32);
    let mut run = Runner::new(route(&d.w, from, to, true));
    let every = a.get(8).map_or(5.0, |s| s.parse::<f32>().unwrap()) * 60.0;
    let (mut log, mut shots, mut began) = (String::new(), vec![], false);
    let (mut after, mut down) = (0, 0u32);
    for t in 0..150 * 60u32 {
        began |= d.w.pursuit.team == anam_sim::pursuit::Team::Chase;
        if began && d.w.pursuit.level > 0 {
            // The eagle throws the player to the ground for a moment.
            down = down.saturating_sub(1);
            if down == 0 {
                let v = run.breath();
                run.step(&mut d, v);
            } else {
                (d.player.vx, d.player.vz) = (0.0, 0.0);
            }
        } else {
            (d.player.vx, d.player.vz) = (0.0, 0.0);
        }
        d.step();
        let events: Vec<Event> = d.log.drain(..).collect();
        if events.iter().any(|e| e.kind == event::BOSS_HIT && e.b == PLAYER_ID) {
            down = 90;
        }
        for e in events.iter().filter(|e| matches!(e.kind, event::CAUGHT | event::PURSUIT_CHANGED | event::BOSS_HIT)) {
            writeln!(log, "{:6.1} s  EVENT {} a {} value {}", t as f32 / 60.0, ["", "", "", "caught", "pursuit changed"].get(e.kind as usize).unwrap_or(&"boss hit"), e.a, e.value).unwrap();
        }
        if t % 60 == 0 {
            writeln!(log, "{:6.1} s  {}", t as f32 / 60.0, describe(&d)).unwrap();
        }
        if t % every as u32 == 0 && shots.len() < 9 {
            let mut c = Canvas::new(400, 400, d.player.x, d.player.z, 400.0 / 130.0);
            draw(&d.w, &mut c, &Style { slots: false, plans: false });
            c.text(6, 6, &format!("{:.0} s {:?}", t as f32 / 60.0, d.w.pursuit.team).to_uppercase(), 2, [255, 255, 255]);
            shots.push(c);
        }
        after += (d.w.pursuit.level == 0) as u32;
        if after > 300 {
            break;
        }
    }
    let mut sheet = Canvas::new(404 * shots.len().min(3), 404 * shots.len().div_ceil(3), 0.0, 0.0, 1.0);
    for (k, c) in shots.iter().enumerate() {
        sheet.paste(c, (k % 3) * 404, k / 3 * 404);
    }
    sheet.save(&format!("{}.png", a[1]));
    std::fs::write(format!("{}.txt", a[1]), log).unwrap();
}

//! Pictures of ordinary traffic on a real map: mapshot nav.bin playerx playerz seed x z metres out.png second...
#[path = "../tests/common/mod.rs"]
mod common;
#[path = "../tests/common/draw.rs"]
mod draw;
use anam_sim::nav::Nav;
use anam_sim::world::World;
use common::*;
use draw::*;

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let f = |i: usize| a[i].parse::<f32>().unwrap();
    let n = Nav::parse(&std::fs::read(&a[0]).unwrap()).unwrap();
    let mut d = Driver::new(World::new(n, f(3) as u32, 512, 256, 256));
    d.place(f(1), f(2));
    d.density(80, 200);
    let times: Vec<u32> = (8..a.len()).map(|i| (f(i) * 60.0) as u32).collect();
    let mut sheet = Canvas::new(820 * times.len().min(2), 820 * times.len().div_ceil(2), 0.0, 0.0, 1.0);
    for t in 1..=*times.last().unwrap() {
        d.step();
        if let Some(k) = times.iter().position(|q| *q == t) {
            let mut c = Canvas::new(816, 816, f(4), f(5), 816.0 / f(6));
            draw(&d.w, &mut c, &Style { slots: true, plans: true });
            c.text(6, 6, &format!("{:.0} s", t as f32 / 60.0), 2, [255, 255, 255]);
            sheet.paste(&c, (k % 2) * 820, k / 2 * 820);
        }
    }
    sheet.save(&a[7]);
}

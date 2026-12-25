//! Pictures of the soak scenario for debugging: shot -- seed x z metres out.png second...
#[path = "../tests/common/mod.rs"]
mod common;
#[path = "../tests/common/draw.rs"]
mod draw;
use common::*;
use draw::*;

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let f = |i: usize| a[i].parse::<f32>().unwrap();
    let seed = f(0) as u32;
    let mut d = Driver::new(world(seed, seed).1);
    let mut walk = Stroll::new(&mut d, seed, 0.0, 0.0);
    d.density(80, 200);
    let times: Vec<u32> = (5..a.len()).map(|i| (f(i) * 60.0) as u32).collect();
    let mut sheet = Canvas::new(620 * times.len().min(3), 620 * times.len().div_ceil(3), 0.0, 0.0, 1.0);
    for t in 1..=*times.last().unwrap() {
        walk.step(&mut d, 3.0);
        d.step();
        if let Some(k) = times.iter().position(|q| *q == t) {
            let mut c = Canvas::new(616, 616, f(1), f(2), 616.0 / f(3));
            draw(&d.w, &mut c, &Style { slots: true, plans: true });
            c.text(6, 6, &format!("{:.1} s", t as f32 / 60.0), 2, [255, 255, 255]);
            sheet.paste(&c, (k % 3) * 620, k / 3 * 620);
        }
    }
    sheet.save(&a[4]);
}

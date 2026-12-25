//! Why are roads closed? roadstat file.bin
use anam_sim::nav::{edge_flag as ef, Nav, NONE};
use anam_sim::roads::*;

fn main() {
    let n = Nav::parse(&std::fs::read(std::env::args().nth(1).unwrap()).unwrap()).unwrap();
    let r = Roads::build(&n);
    let len = |f: &dyn Fn(u32) -> bool| r.drive_edges.iter().filter(|&&e| f(e)).map(|&e| n.edges[e as usize].len).sum::<f32>() / 1000.0;
    println!("all {:.1} km, one-way {:.1} km", len(&|_| true), len(&|e| r.oneway(e)));
    for (a, b) in [(0.0, 2.2), (2.2, 2.6), (2.6, 3.2), (3.2, 3.5), (3.5, 5.0), (5.0, 7.0), (7.0, 99.0)] {
        let hit = |e: u32| (a..b).contains(&n.edges[e as usize].hw);
        println!("half width {a}-{b}: {:.1} km, one-way {:.1} km, open {:?}", len(&hit), len(&|e| hit(e) && r.oneway(e)), [0, 1, 2].map(|c| (len(&|e| hit(e) && r.open[c][e as usize]) * 10.0).round() / 10.0));
    }
    let (x1, z1) = (n.x0 + (n.nx - 1) as f32 * n.step, n.z0 + (n.nz - 1) as f32 * n.step);
    let rim = |e: u32| {
        let q = n.nodes[n.edges[e as usize].to as usize];
        (q.x - n.x0).min(x1 - q.x).min(q.z - n.z0).min(z1 - q.z)
    };
    for c in 0..3 {
        let some = |e: u32| r.turns_of(e).iter().any(|t| t.mask & (1 << c) != 0);
        let fits = |e: u32| some(e) || r.incoming(n.edges[e as usize].from).iter().any(|&q| r.turn(q, e).is_some_and(|t| t.mask & (1 << c) != 0));
        let ends: Vec<u32> = r.drive_edges.iter().copied().filter(|&e| fits(e) && !some(e)).collect();
        let border = ends.iter().filter(|&&e| rim(e) < 60.0).count();
        let true_end = ends.iter().filter(|&&e| r.turns_of(e).is_empty()).count();
        println!("class {c}: usable {:.1} km, open {:.1} km, ends {} (border {border}, dead end {true_end})", len(&fits), len(&|e| r.open[c][e as usize]), ends.len());
        if c == 2 {
            // The widest streets that stop a bus, and why.
            let mut k = 0;
            for &e in &ends {
                let d = n.edges[e as usize];
                if d.hw < 5.0 || rim(e) < 60.0 || r.turns_of(e).is_empty() || k > 14 {
                    continue;
                }
                k += 1;
                let q = n.nodes[d.to as usize];
                let t: Vec<String> = r.turns_of(e).iter().map(|t| format!("{:.2} rad to hw {:.1} lanes {} mask {}", t.angle, n.edges[t.next as usize].hw, r.lanes[t.next as usize], t.mask)).collect();
                println!("  end at {:.0},{:.0} hw {:.1} lanes {} oneway {} cluster {} : {}", q.x, q.z, d.hw, r.lanes[e as usize], r.oneway(e), r.cluster[d.to as usize] != NONE, t.join(", "));
            }
        }
    }
    let _ = ef::DRIVE;
}

use anam_sim::math::*;
use anam_sim::nav::*;
use anam_sim::rng::Rng;
use anam_sim::town::{NavBuilder, Town};

fn set(b: &mut [u8], word: usize, v: u32) {
    b[word * 4..word * 4 + 4].copy_from_slice(&v.to_le_bytes());
}

#[test]
fn a_town_survives_the_round_trip() {
    let t = Town::new(1);
    let n = Nav::parse(&t.to_bytes()).unwrap();
    assert_eq!((n.nodes.len(), n.edges.len(), n.walls.len(), n.signals.len()), (t.build.nodes.len(), t.build.edges.len(), t.build.walls.len(), 7));
    assert_eq!((n.blocks.len(), n.open_walls), (t.build.outlines.len(), 0));
    assert_eq!(n.nodes[5].x, t.build.nodes[5].x);
    let mut worst = 0.0f32;
    let mut r = Rng::new(3, 3);
    for _ in 0..500 {
        let (x, z) = (r.range(-200.0, 200.0), r.range(-200.0, 200.0));
        worst = worst.max((n.height(x, z) - t.height(x, z)).abs());
    }
    assert!(worst < 0.6, "terrain error {worst}");
}

#[test]
fn damaged_files_name_the_problem() {
    let good = Town::new(1).to_bytes();
    let n = Nav::parse(&good).unwrap();
    let edges = HEADER_WORDS + n.nodes.len() * 8;
    let walls = edges + n.edges.len() * 8;
    let cells = walls + n.walls.len() * 6;
    let index = cells + n.cells_x * n.cells_z + 1;
    let signals = good.len() / 4 - n.signals.len() * 4;
    let nan = f32::NAN.to_bits();
    let cases: [(usize, u32, &str); 15] = [
        (0, 1, "magic"),
        (1, 2, "version is 2, this build reads version 1"),
        (2, 7, "size is"),
        (6, 1, "bad grid"),
        (14, 0, "bad grid"),
        (HEADER_WORDS, nan, "node 0 holds NaN"),
        (HEADER_WORDS + 5, 3, "node 0 lists edges"),
        (HEADER_WORDS + 4, 99, "refers to signal 99"),
        (edges, 9, "edge 0 starts at node 9"),
        (edges + 1, 1 << 30, "edge 0 ends at node"),
        (edges + 3, 0, "edge 0 has length"),
        (walls + 4, nan, "wall 0 holds NaN"),
        (cells + 1, 1 << 20, "cellStart decreases"),
        (index, 1 << 20, "cellWalls 0 refers"),
        (signals + 2, 0, "signal 0 has a cycle"),
    ];
    for (w, v, text) in cases {
        let mut b = good.clone();
        set(&mut b, w, v);
        let e = Nav::parse(&b).expect_err(text).to_string();
        assert!(e.contains(text), "expected '{text}', got '{e}'");
    }
    assert!(Nav::parse(&good[..50]).unwrap_err().0.contains("shorter than the header"));
    assert!(Nav::parse(&good[..good.len() - 4]).unwrap_err().0.contains("size is"));
}

#[test]
fn terrain_uses_the_documented_diagonal() {
    let mut b = NavBuilder::default();
    b.node(0.0, 0.0, 0.0);
    b.node(8.0, 0.0, 8.0);
    // Saddle: only the corner (x0, z0) of the first cell is raised, so points past the diagonal stay flat.
    let n = Nav::parse(&b.to_bytes(4.0, &|x, z| if x < -3.0 && z < -3.0 { 8.0 } else { 0.0 })).unwrap();
    assert_eq!(n.height(-4.0, -4.0), 8.0);
    assert!((n.height(-3.0, -3.0) - 4.0).abs() < 1e-3);
    assert!(n.height(-1.9, -1.9).abs() < 1e-3);
    assert!((n.height(-3.0, -2.0) - 2.0).abs() < 1e-3);
}

/// Sight worked out the slow way: every wall and every outline, with no grid.
fn slow_sight(n: &Nav, a: [f32; 3], b: [f32; 3]) -> bool {
    let at = |t: f32| [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
    for w in &n.walls {
        if let Some((t, _)) = seg_cross(a[0], a[2], b[0], b[2], w.ax, w.az, w.bx, w.bz) {
            if at(t)[1] > w.bottom && at(t)[1] < w.top {
                return false;
            }
        }
    }
    let steps = 800;
    for k in 1..steps {
        let p = at(k as f32 / steps as f32);
        if n.blocks.iter().any(|q| p[1] > q.bottom + 0.05 && p[1] < q.top - 0.05 && n.in_block(q, p[0], p[2])) || p[1] < n.height(p[0], p[2]) - 0.05 {
            return false;
        }
    }
    true
}

#[test]
fn sight_agrees_with_a_brute_force_check() {
    let t = Town::new(2);
    let n = Nav::parse(&t.to_bytes()).unwrap();
    let mut r = Rng::new(9, 9);
    let (mut seen, mut hidden, mut differ) = (0, 0, 0);
    while seen + hidden < 2000 {
        let (x, z) = (r.range(-250.0, 250.0), r.range(-250.0, 250.0));
        let (u, v) = (x + r.range(-70.0, 70.0), z + r.range(-70.0, 70.0));
        if n.inside_building(x, z, n.height(x, z)) || n.inside_building(u, v, n.height(u, v)) {
            continue;
        }
        let up = if r.chance(0.3) { 14.0 } else { 1.6 };
        let (a, b) = ([x, n.height(x, z) + up, z], [u, n.height(u, v) + 1.2, v]);
        if n.inside_building(x, z, a[1]) {
            continue;
        }
        let s = n.sight(a, b);
        if s { seen += 1 } else { hidden += 1 }
        if s != slow_sight(&n, a, b) {
            differ += 1;
        }
    }
    println!("seen {seen} hidden {hidden} differ {differ}");
    // Terrain is sampled every 4 m, so rays that graze the ground may differ.
    assert!(seen > 200 && hidden > 200 && differ <= 6, "{seen} {hidden} {differ}");
}

#[test]
fn sight_handles_heights_roofs_passages_and_the_ground() {
    let mut b = NavBuilder::default();
    b.node(-60.0, 0.0, -60.0);
    b.node(60.0, 0.0, 60.0);
    b.rect(-5.0, -5.0, 5.0, 5.0, -1.0, 6.0);
    b.rect(20.0, -5.0, 30.0, 5.0, 3.5, 9.0);
    let n = Nav::parse(&b.to_bytes(8.0, &|x, z| if len(x, z - 40.0) < 9.0 { 5.0 } else { 0.0 })).unwrap();
    assert!(!n.sight([-10.0, 1.6, 0.0], [10.0, 1.2, 0.0]), "wall between");
    assert!(n.sight([-10.0, 7.5, 0.0], [10.0, 7.0, 0.0]), "over the roof");
    assert!(!n.sight([-6.0, 12.0, 0.0], [0.0, 1.2, 0.0]), "through the roof into the building");
    assert!(n.sight([15.0, 1.6, 0.0], [35.0, 1.2, 0.0]), "below a raised building");
    assert!(!n.sight([25.0, 14.0, 0.0], [25.0, 1.2, 0.5]), "from above into the covered passage");
    assert!(!n.sight([-15.0, 1.6, 40.0], [15.0, 1.2, 40.0]), "behind a hill");
    assert!(n.sight([-15.0, 1.6, 20.0], [15.0, 1.2, 20.0]), "open ground");
    assert!(!n.sight([40.0, 1.6, 0.0], [45.0, -3.0, 0.0]), "from the street into an underpass");
    assert!(n.sight([40.0, -2.5, 0.0], [50.0, -3.0, 0.0]), "inside the underpass");
    assert!(!n.inside_building(25.0, 0.0, 0.0) && n.inside_building(0.0, 0.0, 0.0));
}

#[test]
fn circles_leave_walls_and_crossings_are_caught() {
    let mut b = NavBuilder::default();
    b.node(-30.0, 0.0, -30.0);
    b.node(30.0, 0.0, 30.0);
    b.rect(-5.0, -5.0, 5.0, 5.0, -1.0, 6.0);
    let n = Nav::parse(&b.to_bytes(8.0, &|_, _| 0.0)).unwrap();
    let (x, _, hit) = n.push_out(5.1, 0.0, 0.0, 0.3);
    assert!(hit && x >= 5.299);
    let (x, z, _) = n.push_out(5.1, 5.1, 0.0, 0.5);
    assert!(n.wall_distance(x, z, 0.0, 2.0) >= 0.499);
    assert!(n.wall_hit(-10.0, 0.0, 10.0, 0.0, 0.0) && !n.wall_hit(-10.0, 6.0, 10.0, 6.0, 0.0));
    assert!(!n.wall_hit(-10.0, 0.0, 10.0, 0.0, 8.0), "above the building");
}

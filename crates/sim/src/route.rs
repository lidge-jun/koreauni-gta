//! Travel cost from every node to a target, kept up to date a little each tick. Pursuers walk down the slope.
use crate::math::*;
use crate::nav::{edge_flag as ef, NONE};
use crate::world::*;

pub const ROAD: usize = 0;
pub const WALK: usize = 1;
pub const CUT_A: usize = 2;
pub const CUT_B: usize = 3;
pub const WALK_CUT: usize = 4;
pub const FIELDS: usize = 5;
/// Heap operations per tick for all fields together.
const BUDGET: usize = 500;
/// Costs are seconds. Nothing beyond this matters for a chase.
const FARTHEST: f32 = 75.0;
const REFRESH: u32 = 60;

#[derive(Clone, Debug, Default)]
pub struct Field {
    /// Seconds to the target; f32::MAX when unknown. On foot per node, by road from the start of each edge, because a
    /// vehicle cannot turn round at every junction.

    pub cost: Vec<f32>,
    pub target: (f32, f32),
    /// Edge nearest to the target. Units on it go straight there.
    pub edge: u32,
    /// Position of the target along that edge, 0..1.
    pub t: f32,
    pub ready: bool,
    pub wanted: bool,
    pub built: u32,
    work: Vec<f32>,
    goal: (f32, f32),
    /// Target, edge and position of the field under construction.
    next: ((f32, f32), u32, f32),
}
impl Field {
    pub fn goal(&self) -> (f32, f32) {
        self.goal
    }
}
#[derive(Clone, Debug, Default)]
pub struct Router {
    pub fields: Vec<Field>,
    heap: Vec<(f32, u32)>,
    busy: u32,
}
impl Router {
    pub fn new(nodes: usize, edges: usize) -> Router {
        let n = nodes.max(edges);
        let f = Field { cost: vec![f32::MAX; n], work: vec![f32::MAX; n], edge: NONE, ..Default::default() };
        Router { fields: vec![f; FIELDS], heap: Vec::with_capacity(edges + 8), busy: NONE }
    }
    pub fn reset(&mut self) {
        for f in &mut self.fields {
            f.cost.fill(f32::MAX);
            f.work.fill(f32::MAX);
            (f.target, f.goal, f.edge, f.t, f.ready, f.wanted, f.built) = ((0.0, 0.0), (0.0, 0.0), NONE, 0.0, false, false, 0);
            f.next = ((0.0, 0.0), NONE, 0.0);
        }
        self.heap.clear();
        self.busy = NONE;
    }
    pub fn aim(&mut self, k: usize, x: f32, z: f32) {
        let f = &mut self.fields[k];
        f.goal = (x, z);
        f.wanted = true;
    }
    pub fn stop(&mut self) {
        for f in &mut self.fields {
            f.wanted = false;
            f.ready = false;
        }
        self.busy = NONE;
        self.heap.clear();
    }
    fn push(&mut self, c: f32, n: u32) {
        if self.heap.len() == self.heap.capacity() {
            return;
        }
        self.heap.push((c, n));
        let mut i = self.heap.len() - 1;
        while i > 0 {
            let p = (i - 1) / 2;
            if self.heap[p].0 <= self.heap[i].0 {
                break;
            }
            self.heap.swap(p, i);
            i = p;
        }
    }
    fn pop(&mut self) -> Option<(f32, u32)> {
        let top = *self.heap.first()?;
        let last = self.heap.pop()?;
        if !self.heap.is_empty() {
            self.heap[0] = last;
            let mut i = 0;
            loop {
                let (l, r) = (2 * i + 1, 2 * i + 2);
                let mut m = i;
                if l < self.heap.len() && self.heap[l].0 < self.heap[m].0 {
                    m = l;
                }
                if r < self.heap.len() && self.heap[r].0 < self.heap[m].0 {
                    m = r;
                }
                if m == i {
                    break;
                }
                self.heap.swap(i, m);
                i = m;
            }
        }
        Some(top)
    }
}
pub fn on_foot(k: usize) -> bool {
    k == WALK || k == WALK_CUT
}

impl World {
    /// Seconds to pass an edge for a pursuer, or None when the edge is closed to it.
    fn edge_cost(&self, e: u32, foot: bool) -> Option<f32> {
        let d = self.nav.edges[e as usize];
        if foot {
            if d.flags & ef::WALK == 0 {
                return None;
            }
            return Some(d.len / if d.flags & ef::STAIRS != 0 { 4.0 } else { 5.4 });
        }
        if d.flags & ef::DRIVE == 0 || !self.roads.open[1][e as usize] {
            return None;
        }
        let jam = if self.edge_jam[e as usize] > self.tick { 12.0 } else { 0.0 };
        // People walk on narrow shared streets: even with a beacon nobody gets through faster than this.
        let shared = d.flags & ef::WALK != 0 && d.hw < 3.3;
        let pace = if shared { 3.5 } else { (d.limit * 1.35).max(6.0) };
        // In an alley every vehicle that is already there costs time. On wider roads the figure changes too fast to steer by.
        let load = if shared { self.edge_load[e as usize] as f32 * 1.5 } else { 0.0 };
        Some(d.len / pace + jam + load)
    }

    /// Spends this tick's budget. A finished field replaces the old one at once.
    pub fn update_fields(&mut self) {
        let mut left = BUDGET;
        while left > 0 {
            if self.router.busy == NONE {
                let tick = self.tick;
                let due = |f: &Field| f.wanted && (!f.ready || tick.wrapping_sub(f.built) >= REFRESH || (dist2(f.goal.0, f.goal.1, f.target.0, f.target.1) > 25.0 && tick.wrapping_sub(f.built) >= 12));
                let k = (0..FIELDS).filter(|&k| due(&self.router.fields[k])).min_by_key(|&k| (self.router.fields[k].ready, self.router.fields[k].built));
                let Some(k) = k else { return };
                self.start_field(k);
                left = left.saturating_sub(40);
                continue;
            }
            let k = self.router.busy as usize;
            let foot = on_foot(k);
            match self.router.pop() {
                Some((c, n)) if c < FARTHEST => {
                    left -= 1;
                    if c > self.router.fields[k].work[n as usize] {
                        continue;
                    }
                    // Edges that end here, because units travel towards the target.
                    if foot {
                        let q = self.nav.nodes[n as usize];
                        for e in q.first..q.first + q.count {
                            let r = self.roads.walk_rev[e as usize];
                            if r != NONE {
                                self.relax(k, r, c);
                            }
                        }
                    } else {
                        // n is an edge here.
                        let node = self.nav.edges[n as usize].from as usize;
                        for a in self.roads.in_start[node]..self.roads.in_start[node + 1] {
                            let e = self.roads.ins[a as usize];
                            if self.roads.turn(e, n).is_some_and(|t| t.mask & 2 != 0) {
                                self.relax(k, e, c);
                            }
                        }
                    }
                }
                _ => {
                    let f = &mut self.router.fields[k];
                    core::mem::swap(&mut f.cost, &mut f.work);
                    (f.target, f.edge, f.t) = f.next;
                    f.ready = f.wanted;
                    f.built = self.tick;
                    self.router.busy = NONE;
                    self.router.heap.clear();
                }
            }
        }
    }
    fn relax(&mut self, k: usize, e: u32, c: f32) {
        if let Some(w) = self.edge_cost(e, on_foot(k)) {
            let from = if on_foot(k) { self.nav.edges[e as usize].from } else { e };
            let q = &mut self.router.fields[k].work[from as usize];
            if c + w < *q {
                *q = c + w;
                self.router.push(c + w, from);
            }
        }
    }
    fn start_field(&mut self, k: usize) {
        let foot = on_foot(k);
        let (x, z) = self.router.fields[k].goal;
        let found = self.roads.nearest(&self.nav, x, z, 90.0, |e| self.edge_cost(e, foot).is_some());
        let f = &mut self.router.fields[k];
        let Some((e, t, _)) = found else {
            f.ready = false;
            f.wanted = false;
            return;
        };
        f.next = ((x, z), e, t);
        f.work.fill(f32::MAX);
        self.router.busy = k as u32;
        self.router.heap.clear();
        let d = self.nav.edges[e as usize];
        let w = self.edge_cost(e, foot).unwrap_or(0.0);
        let (a, b) = if foot { (d.from, d.to) } else { (e, self.roads.rev[e as usize]) };
        self.router.fields[k].work[a as usize] = w * t;
        self.router.push(w * t, a);
        let back = if foot { self.roads.walk_rev[e as usize] } else { self.roads.rev[e as usize] };
        if back != NONE && self.edge_cost(back, foot).is_some() {
            self.router.fields[k].work[b as usize] = w * (1.0 - t);
            self.router.push(w * (1.0 - t), b);
        }
    }
    /// Seconds to the target from a position in metres along an edge, driving in its direction.
    pub fn cost_from(&self, k: usize, e: u32, at: f32) -> f32 {
        let f = &self.router.fields[k];
        let foot = on_foot(k);
        let Some(w) = (if f.ready { self.edge_cost(e, foot) } else { None }) else { return f32::MAX };
        let len = self.nav.edges[e as usize].len;
        let pace = w / len.max(0.1);
        let back = if foot { self.roads.walk_rev[e as usize] } else { self.roads.rev[e as usize] };
        if e == f.edge || (back != NONE && back == f.edge) {
            let t = if e == f.edge { f.t * len } else { (1.0 - f.t) * len };
            if t >= at - 1.0 {
                return (t - at).max(0.0) * pace;
            }
        }
        let c = if foot {
            f.cost[self.nav.edges[e as usize].to as usize]
        } else {
            self.roads.turns_of(e).iter().filter(|t| t.mask & 2 != 0).fold(f32::MAX, |c, t| c.min(f.cost[t.next as usize]))
        };
        if c == f32::MAX { c } else { (len - at).max(0.0) * pace + c }
    }
}

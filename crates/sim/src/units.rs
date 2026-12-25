//! Pursuit vehicles: how they use the road, leave it for the last metres, and let their crew out.
use crate::abi::{behaviour as bh, flag};
use crate::grid::*;
use crate::math::*;
use crate::nav::NONE;
use crate::path::Axles;
use crate::pursuit::*;
use crate::route::*;
use crate::traffic::Mode;
use crate::world::*;

impl World {
    pub fn chasing(&self, i: usize) -> bool {
        self.units[i].on && self.units[i].duty != Duty::Return
    }
    pub fn unit_pace(&self, i: usize) -> f32 {
        PACE[self.units[i].level as usize] * if self.pursuit.team == Team::Chase || (self.pursuit.engaged && self.pursuit.since < 10.0) { 1.0 } else { 0.7 }
    }

    /// Next edge downhill on the route field, or NONE when the field knows nothing here.
    pub fn unit_next(&self, i: usize, e: u32) -> u32 {
        let class = self.vehs[i].class as usize;
        let k = self.units[i].field as usize;
        let mut best = (f32::MAX, NONE);
        for t in self.roads.turns_of(e) {
            if t.mask & (1 << class) == 0 || !self.roads.open[class][t.next as usize] {
                continue;
            }
            let c = self.cost_from(k, t.next, 0.0);
            if c < best.0 {
                best = (c, t.next);
            }
        }
        best.1
    }

    /// The turn that leads away from the player.
    pub fn way_home(&self, i: usize, e: u32) -> u32 {
        let class = self.vehs[i].class as usize;
        let n = self.nav.nodes[self.nav.edges[e as usize].to as usize];
        let (ux, uz, _) = unit(n.x - self.player.x, n.z - self.player.z);
        let mut best = (f32::MIN, NONE);
        for t in self.roads.turns_of(e) {
            let d = self.roads.dir[t.next as usize];
            let s = d.0 * ux + d.1 * uz - if self.edge_block[t.next as usize] > self.tick { 3.0 } else { 0.0 };
            if t.mask & (1 << class) != 0 && self.roads.open[class][t.next as usize] && s > best.0 {
                best = (s, t.next);
            }
        }
        best.1
    }

    /// Runs before the rules of ordinary traffic. True when the tick is settled for this vehicle.
    pub fn think_unit(&mut self, i: usize, mine: bool) -> bool {
        self.units[i].timer = (self.units[i].timer - DT).max(0.0);
        self.units[i].no_turn = (self.units[i].no_turn - DT).max(0.0);
        let u = self.units[i];
        let mode = self.vehs[i].mode;
        match u.duty {
            Duty::Return => {
                if mode == Mode::Hunt && mine && !self.rejoin_road(i) {
                    self.vehs[i].mode = Mode::Parked;
                }
                return false;
            }
            Duty::Stunned => {
                self.vehs[i].mode = Mode::Parked;
                self.behaviour(i, bh::STUNNED, NONE);
                if u.timer <= 0.0 {
                    self.units[i].duty = Duty::Active;
                    self.rejoin_road(i);
                }
                return true;
            }
            Duty::Crew => {
                self.behaviour(i, bh::CREW_OUT, NONE);
                if mine {
                    self.wait_for_crew(i);
                }
                return true;
            }
            Duty::Active => {}
        }
        if mode == Mode::Hunt {
            self.hunt(i, mine);
            return true;
        }
        if mode == Mode::Parked {
            self.units[i].stuck += DT;
            if u.timer <= 0.0 && !self.vehs[i].abandoned {
                self.units[i].timer = 1.0;
                if !self.rejoin_road(i) {
                    self.vehs[i].mode = Mode::Hunt;
                    self.vehs[i].gear = 1.0;
                }
            }
            return true;
        }
        if mine && matches!(mode, Mode::Turn | Mode::Reverse) {
            // Wedged in: the crew goes on without the car.
            let a = self.curr[i];
            let b = self.pursuit.belief;
            let still = self.vehs[i].v < 0.3;
            let s = &mut self.units[i].stuck;
            *s = if still { *s + DECIDE_DT } else { (*s - DECIDE_DT).max(0.0) };
            if still && self.units[i].stuck > 3.5 && self.units[i].no_turn <= 0.0 {
                // This manoeuvre leads nowhere: on along the street instead.
                self.units[i].stuck = 1.0;
                if self.rejoin_road(i) {
                    self.units[i].no_turn = 8.0;

                    return true;
                }
                self.vehs[i].mode = mode;
            }
            let close = dist2(a.x, a.z, b[0], b[2]) < 45.0 * 45.0 && !(self.player.seated && self.player.speed > 1.5);
            // The player comes right past a van that is turning: the doors open at once.
            let beside = self.vehs[i].class != 0 && self.vehs[i].v < 2.5 && dist2(a.x, a.z, b[0], b[2]) < 14.0 * 14.0;
            if (beside || (still && u.stuck > 3.0)) && u.crew > 0 && u.timer <= 0.0 && close && self.pursuit.engaged && self.pursuit.since < 1.5 {
                self.let_out(i);
                return self.units[i].duty == Duty::Crew;
            }
        }
        if mine && mode == Mode::Drive {
            self.plan_unit(i);
            if self.vehs[i].mode != Mode::Drive {
                return true;
            }
        }
        false
    }

    fn plan_unit(&mut self, i: usize) {
        let (a, u, p) = (self.curr[i], self.units[i], self.player);
        let b = self.pursuit.belief;
        let e = self.vehs[i].edge();
        let d = dist(a.x, a.z, b[0], b[2]);
        let warm = self.pursuit.engaged && self.pursuit.since < 1.5;
        // Out of the car?
        let look = !self.pursuit.engaged || self.pursuit.team == Team::Search;
        let ends = self.unit_left(i).is_some_and(|l| l < 4.0) && self.vehs[i].v < 1.0 && u.field as usize == ROAD;
        // As near as the road gets to someone who hardly moves: stop here, or it would roll past and drive all the way round.
        let nearest = warm && p.speed < 3.0 && u.field as usize == ROAD && d > 4.0 && d < 50.0 && (u.halt || self.unit_left(i).is_some_and(|l| l < 14.0));
        let level = (a.y - b[1]).abs() < 4.0;
        self.units[i].halt = u.crew > 0 && u.timer <= 0.0 && (warm || (ends && look)) && level && if p.seated && warm { p.speed < 1.5 && d < 10.0 + self.slots[i].hl } else { (warm && d < 60.0 && u.stuck > 2.0) || (warm && d < if p.speed > 3.0 { 7.0 + self.slots[i].hl } else { 16.0 } + if u.halt { 10.0 } else { 0.0 } && (self.vehs[i].class != 0 || !self.clear_line(i, b[0], b[2]))) || nearest || (ends && d > 4.0 && d < 45.0) };
        if self.units[i].halt {
            if self.vehs[i].v < 0.5 {
                self.units[i].door += DECIDE_DT;
                if self.units[i].door > 0.7 {
                    self.let_out(i);
                }
            }
            return;
        }
        self.units[i].door = 0.0;
        // A van in an alley is a van in a jam. It stops at the entrance and sends the crew ahead on foot.
        let reach = if u.mouth { 110.0 } else { 90.0 };
        self.units[i].mouth = self.slots[i].hl > 2.0 && d < reach && self.pursuit.engaged && self.pursuit.since < 5.0 && !(p.seated && p.speed > 1.5) && self.alley_ahead(i, e);
        if self.units[i].mouth {
            if self.vehs[i].v < 0.5 && u.crew > 0 && u.timer <= 0.0 && self.crew_on_foot() < MAX_CREW[self.pursuit.level] {
                self.let_out(i);
            }
            return;
        }
        // At a crawl in an alley the crew is faster on foot. The driver goes on, or the van would block the street for all.
        let slow = self.slots[i].hl > 2.0 && self.narrow(e) && self.vehs[i].v < 1.5;
        let c = &mut self.units[i].crawl;
        *c = if slow { *c + DECIDE_DT } else { (*c - DECIDE_DT).max(0.0) };
        if *c > 1.5 && u.crew > 0 && u.timer <= 0.0 && d < 90.0 && self.pursuit.engaged && self.pursuit.since < 5.0 && !(p.seated && p.speed > 1.5) && self.crew_on_foot() < MAX_CREW[self.pursuit.level] {
            self.drop_off(i);
            return;
        }
        // Without a crew it cannot catch anyone on foot: it makes room for the next one.
        if self.slots[i].hl > 2.0 && u.crew == 0 && self.pursuit.engaged && !p.seated && (self.units[i].crawl > 3.0 || d > 90.0) {
            self.send_home(i);
            return;
        }

        // The horn and the light clear the way.

        let lead = self.vehs[i].lead;
        if lead.body.kind == BodyKind::Ped && lead.body.slot != NO_SLOT && lead.gap < 16.0 {
            self.step_aside(lead.body.slot as usize, i);
        }
        // Off the lane for the last metres?
        let slow = !p.seated || p.speed < 3.0;
        if u.sees && slow && d < 18.0 && self.vehs[i].class < 2 && !self.roads.elevated[e as usize] && self.clear_line(i, p.x, p.z) {
            let to = wrap(yaw_of(p.x - a.x, p.z - a.z) - a.yaw).abs();
            if to < 1.2 || self.vehs[i].class == 0 {
                self.vehs[i].clear_plan();
                self.vehs[i].mode = Mode::Hunt;
                self.vehs[i].gear = 1.0;
                return;
            }
        }
        // Standing in a jam: tell the others.
        let v = &self.vehs[i];
        let waiting = self.unit_left(i).is_some_and(|l| l < 5.0);
        let still = v.v < 0.4 && !waiting && v.lead.gap < 8.0;
        let u = &mut self.units[i];
        u.stuck = if still { u.stuck + DECIDE_DT } else { (u.stuck - DECIDE_DT * 3.0).max(0.0) };
        if u.stuck > 3.0 {
            self.edge_jam[e as usize] = self.tick + 900;
        }
        self.reroute(i, e);
    }

    pub fn narrow(&self, e: u32) -> bool {
        let d = self.nav.edges[e as usize];
        d.flags & crate::nav::edge_flag::WALK != 0 && d.hw < 3.3
    }
    /// Is the vehicle about to turn from a wider road into a narrow street?
    fn alley_ahead(&self, i: usize, e: u32) -> bool {
        let v = &self.vehs[i];
        // Not in the middle of a junction.
        if self.narrow(e) || (v.gate_count > 0 && v.bumper() > v.gates[0].s_in - 1.0) {
            return false;
        }
        let mut left = self.nav.edges[e as usize].len - self.along(e, self.curr[i].x, self.curr[i].z);
        for k in 1..v.route_len as usize {
            if left > 22.0 {
                break;
            }
            if self.narrow(v.route[k]) {
                return true;
            }
            left += self.nav.edges[v.route[k] as usize].len;
        }
        false
    }


    /// Metres along the present edge to the target of the field, when the target lies ahead on it.
    pub fn unit_left(&self, i: usize) -> Option<f32> {
        let e = self.vehs[i].edge();
        let f = &self.router.fields[self.units[i].field as usize];
        if e == NONE || !f.ready || f.edge == NONE {
            return None;
        }
        let len = self.nav.edges[e as usize].len;
        let t = if e == f.edge { f.t * len } else if self.roads.rev[e as usize] == f.edge { (1.0 - f.t) * len } else { return None };
        let left = t - self.along(e, self.curr[i].x, self.curr[i].z);
        (left > -3.0).then_some(left.max(0.0))
    }

    /// Speed limit that comes from the task: stop at a post, for the crew, or before turning round.
    pub fn goal_speed(&self, i: usize) -> f32 {
        let u = &self.units[i];
        if u.halt || u.turning || u.mouth {
            return 0.0;
        }
        let pace = self.unit_pace(i);
        // Behind a player who is moving there is no reason to brake at the last sighting.
        let post = u.field as usize != ROAD || len(self.pursuit.vel.0, self.pursuit.vel.1) < 3.0 || self.pursuit.team != Team::Chase;
        match self.unit_left(i) {
            Some(l) if post => pace.min((2.0 * 4.0 * (l - 1.0).max(0.0)).sqrt()),
            _ => pace,
        }
    }
    pub fn unit_state(&self, i: usize, traffic: u32) -> u32 {
        let u = &self.units[i];
        if matches!(traffic, bh::MANOEUVRE) {
            return traffic;
        }
        match self.pursuit.team {
            Team::Chase if u.field as usize == ROAD => bh::CHASE,
            Team::Chase if self.vehs[i].v < 0.3 && self.unit_left(i).is_some_and(|l| l < 6.0) => bh::ROADBLOCK,
            Team::Chase => bh::INTERCEPT,
            Team::Suspicious if u.sees => bh::SUSPICIOUS,
            Team::Search => bh::SEARCH,
            _ => bh::PATROL,
        }
    }

    /// Half width of the street in which this vehicle can turn in a few moves.
    pub fn turn_room(&self, i: usize) -> f32 {
        (self.slots[i].hl * 1.35).clamp(1.4, 3.45)
    }

    /// Changes the plan when the field now prefers another turn, or the way back.
    fn reroute(&mut self, i: usize, e: u32) {
        let k = self.units[i].field as usize;
        let a = self.curr[i];
        let at = self.along(e, a.x, a.z);
        let back = self.roads.rev[e as usize];
        let class = self.vehs[i].class as usize;
        let ahead = self.cost_from(k, e, at);
        if back != NONE && self.roads.open[class][back as usize] {
            let len = self.nav.edges[e as usize].len;
            // In a narrow street turning means backing up to the last junction.
            let turn = if class == 0 { 2.0 } else if self.nav.edges[e as usize].hw >= self.turn_room(i) { 3.0 + self.slots[i].hl * 4.0 } else { 30.0 };
            let round = self.cost_from(k, back, len - at);
            let inside = self.vehs[i].gate_count > 0 && self.vehs[i].gates[0].granted && self.vehs[i].bumper() > self.vehs[i].gates[0].s_in;
            self.units[i].turning = round < f32::MAX && round + turn < ahead && !inside;
            if self.units[i].turning {
                // After a failed turn the street ahead has to do for a while.
                if self.units[i].no_turn > 0.0 {
                    self.units[i].turning = false;
                } else if self.vehs[i].v < 1.0 {
                    self.vehs[i].tries = 0;
                    self.turn_back(i);
                    self.units[i].turning = false;
                }
                return;
            }
        } else {
            self.units[i].turning = false;
        }
        for q in 0..self.vehs[i].built as usize {
            let v = &self.vehs[i];
            let (f, n) = (v.route[q], v.route[q + 1]);
            if v.gates[..v.gate_count as usize].iter().any(|g| g.edge == f && g.granted) {
                continue;
            }
            let better = self.unit_next(i, f);
            if better != NONE && better != n && self.cost_from(k, better, 0.0) + 0.8 < self.cost_from(k, n, 0.0) {
                if self.rebuild_after(i, q) {
                    return;
                }
            }
        }
    }

    /// Nothing solid and no steep step between the vehicle and a point.
    pub fn clear_line(&self, i: usize, x: f32, z: f32) -> bool {
        let a = &self.curr[i];
        let (dx, dz, d) = unit(x - a.x, z - a.z);
        let w = self.slots[i].hw + 0.15;
        for o in [-w, w] {
            if self.nav.wall_hit(a.x - dz * o, a.z + dx * o, x - dz * o * 0.3, z + dx * o * 0.3, a.y) {
                return false;
            }
        }
        let mut y = a.y;
        let n = (d / 1.5).ceil().max(1.0) as i32;
        for k in 1..=n {
            let t = k as f32 / n as f32 * d;
            let h = self.nav.height(a.x + dx * t, a.z + dz * t);
            if (h - y).abs() > d / n as f32 * 0.35 + 0.15 || self.on_stairs(a.x + dx * t, a.z + dz * t) {
                return false;
            }
            y = h;
        }
        true
    }

    pub fn on_stairs(&self, x: f32, z: f32) -> bool {
        self.roads.nearest(&self.nav, x, z, 1.6, |e| self.nav.edges[e as usize].flags & crate::nav::edge_flag::STAIRS != 0).is_some()
    }

    // Off the road ----------------------------------------------------------------

    /// Steers freely towards the player, or back to the road when the player is out of sight.
    fn hunt(&mut self, i: usize, mine: bool) {
        let (a, u, p) = (self.curr[i], self.units[i], self.player);
        let class = self.vehs[i].class;
        let (base, hl, hw) = (self.vehs[i].base, self.slots[i].hl, self.slots[i].hw);
        let near = dist(a.x, a.z, p.x, p.z);
        if mine && near > 2.0 && !self.clear_line(i, p.x, p.z) {
            // Steps or a corner in between: no way through for wheels.
            self.units[i].lost_for = 9.0;
        }
        let lost_for = self.units[i].lost_for;
        let keen = lost_for < 1.0 && near < 26.0 && (!p.seated || p.speed < 4.0) && u.stuck < 3.0;
        if mine {
            // Once it brakes for the crew it stops: a player who trots on would otherwise pull it along for ever.
            if keen && class != 0 && u.crew > 0 && u.timer <= 0.0 && near < if u.halt { 22.0 } else { 12.0 } {
                self.units[i].halt = true;
                if self.vehs[i].v < 0.5 {
                    self.let_out(i);
                    return;
                }
            } else {
                self.units[i].halt = false;
            }
            if !keen && self.rejoin_road(i) {
                self.units[i].stuck = 0.0;
                return;
            }
        }
        let (tx, tz) = if keen {
            (p.x + p.vx * 0.3, p.z + p.vz * 0.3)
        } else {
            let class = class as usize;
            match self.roads.nearest(&self.nav, a.x, a.z, 40.0, |e| self.roads.open[class][e as usize]) {
                Some((e, _, _)) => {
                    let d = self.nav.edges[e as usize];
                    let at = (self.along(e, a.x, a.z) + 7.0).min(d.len);
                    let (n, q) = (self.nav.nodes[d.from as usize], self.roads.dir[e as usize]);
                    (n.x + q.0 * at, n.z + q.1 * at)
                }
                None => (a.x, a.z),
            }
        };
        let (dx, dz, d) = unit(tx - a.x, tz - a.z);
        let ang = wrap(yaw_of(dx, dz) - a.yaw);
        let lock = if class == 0 { 1.5 } else { 0.78 };
        let v = &mut self.vehs[i];
        v.pause = (v.pause - DT).max(0.0);
        if v.gear < 0.0 && v.v < 0.3 && (ang.abs() < 0.8 || v.pause <= 0.0) {
            v.gear = 1.0;
            v.pause = 1.5;
        } else if v.gear > 0.0 && class != 0 && ang.abs() > 1.9 && v.v < 0.8 && v.pause <= 0.0 {
            v.gear = -1.0;
            v.pause = 2.2;
        }
        let steer = if v.gear < 0.0 {
            -ang.signum() * lock
        } else if ang.abs() > 1.5 {
            ang.signum() * lock
        } else {
            (2.0 * base * sin_cos(ang).0 / d.max(1.0)).clamp(-lock, lock)
        };
        // A kickboard rides up to the player, a car stops short.
        let stop = hl + if class == 0 { 0.55 } else { 2.2 };
        let room = (d - stop).max(0.0);
        let mut top = PACE[u.level as usize].min((2.0 * 3.5 * room).sqrt());
        top = top.min((5.0 * base / steer.abs().max(0.02)).sqrt());
        if v.gear < 0.0 {
            top = top.min(3.0);
        }
        if u.halt {
            top = 0.0;
        }
        let (fx, fz) = forward(a.yaw);
        let look = v.v * v.v / 9.0 + 0.5;
        let g = v.gear;
        let me = Body { x: a.x + fx * g * (hl + look * 0.5), z: a.z + fz * g * (hl + look * 0.5), y: a.y, dx: fx, dz: fz, hl: look * 0.5, hw: hw + 0.1, ..Default::default() };
        let mut busy = false;
        self.grid.near(me.x, me.z, hl + look + 7.0, |_, b| busy |= b.slot != i as u32 && b.kind != BodyKind::Player && (b.y - a.y).abs() < 2.5 && me.overlaps(b, 0.0));
        let reach = hl + look - hw;
        busy |= self.nav.wall_hit(a.x, a.z, a.x + fx * g * (hl + look), a.z + fz * g * (hl + look), a.y) || self.nav.wall_distance(a.x + fx * g * reach, a.z + fz * g * reach, a.y, hw + 0.4) < hw + 0.08;
        let v = &mut self.vehs[i];
        if busy {
            top = 0.0;
            if v.v < 0.2 {
                self.units[i].stuck += DT;
                if v.pause <= 0.0 {
                    v.gear = -v.gear;
                    v.pause = 1.2;
                }
            }
        } else if v.v > 0.5 {
            self.units[i].stuck = (self.units[i].stuck - DT).max(0.0);
        }
        v.acc = if top < v.v { -6.5 } else { 3.0 };
        v.v = if top < v.v { (v.v - 6.5 * DT).max(top) } else { (v.v + 3.0 * DT).min(top) };
        let move_by = v.v * v.gear * DT;
        let yaw = v.ax.yaw() + move_by * steer / base;
        let (dx, dz) = forward(yaw);
        let (rx, rz) = (v.ax.rx + dx * move_by, v.ax.rz + dz * move_by);
        let next = Axles { rx, rz, fx: rx + dx * base, fz: rz + dz * base };
        let (cx, cz) = next.centre();
        let mut hit = false;
        let mut l = -(hl - hw).max(0.0);
        while l <= (hl - hw).max(0.0) + 0.01 {
            hit |= self.nav.wall_distance(cx + dx * l, cz + dz * l, a.y, hw + 0.1) < hw + 0.02;
            l += hw.max(0.25);
        }
        let v = &mut self.vehs[i];
        if hit {
            v.v = 0.0;
            v.gear = -v.gear;
            v.pause = 1.0;
            self.units[i].stuck += 0.3;
        } else {
            v.ax = next;
        }
        let braking = v.acc < 0.0;
        self.set_flag(i, flag::BRAKING, braking);
        self.behaviour(i, if keen { bh::CHASE } else { bh::MANOEUVRE }, NONE);
    }

    // Crew ------------------------------------------------------------------------

    pub fn crew_on_foot(&self) -> usize {
        (0..self.slots.len()).filter(|&i| self.units[i].on && self.units[i].duty != Duty::Return && self.slots[i].role == Role::Officer).count()
    }
    pub fn crew_on_board(&self) -> usize {
        self.units.iter().filter(|u| u.on && u.duty != Duty::Return).map(|u| u.crew as usize).sum()
    }
    fn let_out(&mut self, i: usize) {
        let a = self.curr[i];
        let (dx, dz) = forward(a.yaw);
        let e = self.vehs[i].edge();
        let mut out = 0;
        // The side facing the player first.
        let p = self.pursuit.belief;
        let s = if -(p[0] - a.x) * dz + (p[2] - a.z) * dx >= 0.0 { 1.0 } else { -1.0 };
        for (side, o) in [(s, 0.4), (s, -0.7), (-s, 0.4), (-s, -0.7)] {
            if self.units[i].crew == 0 || self.crew_on_foot() >= MAX_CREW[self.pursuit.level] {
                break;
            }
            let w = (self.slots[i].hw + 0.45) * side;
            let (x, z) = (a.x - dz * w + dx * o, a.z + dx * w + dz * o);
            let mut free = !self.nav.wall_hit(a.x, a.z, x, z, a.y) && self.nav.wall_distance(x, z, a.y, 0.5) > 0.3;
            self.grid.near(x, z, 8.0, |_, b| free &= b.slot == i as u32 || (b.y - a.y).abs() > 2.0 || b.away(x, z).2 > if b.hl > 0.45 { 0.28 } else { 0.3 });
            if !free {
                continue;
            }
            let y = self.roads.surface(&self.nav, e, x, z);
            let Some(k) = self.create_officer(x, y, z, NONE) else { break };
            let level = self.units[i].level as usize;
            self.make_unit(k, level);
            self.units[k].parent = a.id;
            self.units[k].retire = self.units[i].retire;
            self.units[i].crew -= 1;
            out += 1;
        }
        self.units[i].halt = false;
        if out == 0 {
            self.units[i].timer = 2.0;
            return;
        }
        let u = &mut self.units[i];
        u.crew_out += out;
        u.duty = Duty::Crew;
        u.timer = 0.0;
        self.vehs[i].clear_plan();
        self.vehs[i].mode = Mode::Parked;
    }
    /// The crew gets out and the driver stays on the road.
    fn drop_off(&mut self, i: usize) {
        let a = self.curr[i];
        self.vehs[i].v = 0.0;
        self.let_out(i);
        if self.units[i].duty != Duty::Crew {
            return;
        }
        for k in 0..self.slots.len() {
            if self.units[k].on && self.units[k].parent == a.id {
                self.units[k].parent = 1;
            }
        }
        let u = &mut self.units[i];
        (u.duty, u.crew_out, u.stuck, u.crawl) = (Duty::Active, 0, 0.0, 0.0);
        self.rejoin_road(i);
    }
    fn wait_for_crew(&mut self, i: usize) {
        let a = self.curr[i];
        let b = self.pursuit.belief;
        let mut near = 0;
        for k in 0..self.slots.len() {
            if self.units[k].on && self.units[k].parent == a.id && self.slots[k].role == Role::Officer {
                near += 1;
            }
        }
        self.units[i].crew_out = near;
        // The driver moves on alone when the chase has left this street.
        let d = dist(a.x, a.z, b[0], b[2]);
        let alone = d > if self.units[i].mouth { 110.0 } else { 45.0 } && !self.boarding();
        if self.boarding() && near > 0 {
            self.units[i].stuck += DECIDE_DT;
        } else {
            self.units[i].stuck = 0.0;
        }
        if near == 0 || alone || self.units[i].stuck > 7.0 {
            for k in 0..self.slots.len() {
                if self.units[k].on && self.units[k].parent == a.id {
                    self.units[k].parent = 1;
                }
            }
            let u = &mut self.units[i];
            (u.duty, u.crew_out, u.stuck, u.mouth) = (Duty::Active, 0, 0.0, false);
            u.timer = if near == 0 { 1.5 } else { 0.0 };
            self.rejoin_road(i);
        }
    }
    /// The player drives away: everybody back into the cars.
    pub fn boarding(&self) -> bool {
        self.player.seated && len(self.pursuit.vel.0, self.pursuit.vel.1) > 4.0 && self.pursuit.engaged
    }

    /// Is a vehicle with a beacon coming up from behind?
    pub fn beacon_behind(&self, i: usize) -> bool {
        if self.pursuit.level == 0 {
            return false;
        }
        let a = &self.curr[i];
        let (dx, dz) = forward(a.yaw);
        (0..self.slots.len()).any(|k| {
            let b = &self.curr[k];
            if !self.units[k].on || b.flags & flag::BEACON == 0 || self.vehs[k].mode != Mode::Drive || dist2(a.x, a.z, b.x, b.z) > 1600.0 {
                return false;
            }
            let (fx, fz) = forward(b.yaw);
            let (rx, rz) = (b.x - a.x, b.z - a.z);
            fx * dx + fz * dz > 0.6 && rx * dx + rz * dz < 0.0 && (-rx * dz + rz * dx).abs() < 7.0
        })
    }

    /// Overtakes slower traffic without waiting for it to stop.
    pub fn pass_slow(&mut self, i: usize) {
        let v = &self.vehs[i];
        let lead = v.lead;
        if v.mode != Mode::Drive || v.off_to != 0.0 || v.holding || lead.gap > 14.0 || lead.body.kind == BodyKind::Player || lead.v > 6.0 {
            return;
        }
        // Not into a junction that is not ours yet.
        if v.gates[..v.gate_count as usize].iter().any(|g| !g.granted && g.s_in - v.bumper() < 10.0) {
            return;
        }
        self.try_swerve(i, &lead);
    }
    /// Does the line beside the lane run into a wall within the next metres?
    pub fn offset_blocked(&self, i: usize) -> bool {
        let v = &self.vehs[i];
        let o = if v.off_to.abs() > v.off.abs() { v.off_to } else { v.off };
        let need = self.slots[i].hw + 0.15;
        // Beside the lane there is no telling where a corner leads: straight stretches only.
        let (ux, uz) = v.path.dir(v.s);
        let corner = [4.0f32, 8.0, 12.0].iter().any(|k| {
            let d = v.path.dir((v.s + k).min(v.path.end()));
            d.0 * ux + d.1 * uz < 0.92
        });
        o.abs() > 0.25
            && (corner && o.abs() > 0.5 || [0.0f32, 3.0, 6.0, 9.0, 12.0].iter().any(|k| {
                let s = (v.s + k).min(v.path.end());
                let ((x, z), (dx, dz)) = (v.path.eval(s), v.path.dir(s));
                self.nav.wall_distance(x - dz * o, z + dx * o, self.curr[i].y, need + 0.1) < need
            }))
    }
    /// May the unit return to its lane? Not while something is still beside it.
    pub fn lane_free(&self, i: usize) -> bool {
        let (v, a) = (&self.vehs[i], &self.curr[i]);
        let (dx, dz) = forward(a.yaw);
        let (hl, hw) = (self.slots[i].hl, self.slots[i].hw);
        let me = Body { x: a.x + dz * v.off + dx * 1.5, z: a.z - dx * v.off + dz * 1.5, y: a.y, dx, dz, hl: hl + 2.5, hw: hw + 0.2, ..Default::default() };
        let mut free = true;
        self.grid.near(me.x, me.z, hl + 10.0, |_, b| free &= b.slot == i as u32 || (b.y - a.y).abs() > 3.0 || !me.overlaps(b, 0.0));
        free
    }
}

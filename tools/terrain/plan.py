"""Evens out streets, walkways and the banks beside them:  python tools/terrain/plan.py [--data DIR] [--hold=CHUNK,...]   (numpy, scipy)

Writes slopes.json: every sample that changes, with its height before and after, and the walkways that become steps. apply.py puts that into the map.

The drawn ground, the physics and terrainHeight share one 4 m grid whose cells are split into two triangles. A way across the grid is even exactly when
the triangles under it do not fold against each other, so that is what is made small here, for all 150,000 samples at once:

  fold     the bend along each edge between two triangles, on ways and, more weakly, on the banks beside them
  run      the bend of the centre line and of both edges of a way
  tilt     the height difference between both edges of a way
  grade    streets above 12 %, walkways above 16 %, and any bank too steep to stay up
  keep     the distance to the height of the map, weak on ways, strong away from them; measured points count more

Samples in pins.json do not move. --hold=-4_1,-4_2 names chunks with stored light that are to stay as they are too. Without it all nine are eased, and the
light of those that changed has to be baked again (tests/city/signatures.mjs names them). The folds between held and eased ground count as well, so the one
runs into the other without a kink."""
import argparse
import json
import math
from pathlib import Path

import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import splu

from ground import STEP, CHUNK, DATA, ROOT, Line, Near, in_ring, length, lines, load, on_ground, to_ring
from measure import along
from pins import held

HERE = Path(__file__).resolve().parent
wave = lambda metres: (2 * math.pi / metres) ** 4  # noqa: E731    weight of 'keep' at which waves of this length are halved
# Waves shorter than this go: on streets, on walkways, on the banks beside them.
# The build has already laid the carriageways along smooth lines: an even one stays and the ground beside it comes to it. Only its rough places give way.
STREET, ROUGH_STREET, WALK, BANK = wave(8), wave(20), wave(50), wave(24)
ROUGH = dict(wave=2.0, kink=4.5, tilt=5.0, grade=13.5)     # as in measure.py
RUN, HINGE = {True: 30.0, False: 5.0}, 0.06
STIFF = wave(14)        # at the steps the city builds before a hall, see pins.py
# Tilt costs its square up to BEND and no more than in proportion above it: where two ways of different height lie side by side, a slanting one is the
# lesser evil, and neither may be dragged metres up or down for it.
TILT, BEND = {True: 1.2, False: 1.0}, {True: 0.08, False: 0.15}
# Upper grade and what a metre of way above it costs; the second pair of each kind is the one that must hold.
CAPS = {True: ((0.115, 48.0), (0.135, 120.0)), False: ((0.155, 0.5), (0.195, 2.0))}
BANKS = ((0.55, 0.06), (0.75, 2.0))
REACH = 24.0        # metres beside a way at which the ground is left alone
# Footpaths that stay steeper than this over at least so many metres become flights of steps.
STEPS_FROM, STEPS_LEAST = 18.0, 4.0
PASSES = 14
# What counts as a street that came out worse: above the first number and by more than the second one above what it was.
WORSE, STIFFER, GUARDS = dict(wave=(2.5, 1.5), kink=(5.5, 3.0), tilt=(8.0, 4.0)), 4.0, 4


def smoothstep(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Rows:
    """Sparse rows of 'sum of coefficient times height is about target', each with a weight."""

    def __init__(self, n):
        self.n, self.parts = n, []

    def add(self, k, c, target, weight):
        """k, c: rows by corners; target and weight: one per row."""
        keep = np.asarray(weight) > 0
        self.parts.append((k[keep], c[keep], np.broadcast_to(target, keep.shape)[keep], np.asarray(weight)[keep]))

    def normal(self):
        a, b = sp.csr_matrix((self.n, self.n)), np.zeros(self.n)
        for k, c, t, w in self.parts:
            m = sp.csr_matrix((c.ravel(), (np.repeat(np.arange(len(k)), k.shape[1]), k.ravel())), shape=(len(k), self.n))
            mw = m.multiply(w[:, None]).tocsr()
            a, b = a + mw.T @ m, b + mw.T @ t
        return a, b


def folds(t):
    """The four samples and the middle line of every edge between two triangles: value = first two - last two."""
    nx, nz = t.nx, t.nz
    n = np.arange(nx * nz).reshape(nz, nx)
    out = [(n[:-1, :-1], n[1:, 1:], n[:-1, 1:], n[1:, :-1]),          # diagonal
           (n[:-2, 1:], n[2:, :-1], n[1:-1, :-1], n[1:-1, 1:]),        # along x
           (n[1:, :-2], n[:-1, 2:], n[:-1, 1:-1], n[1:, 1:-1])]        # along z
    return np.concatenate([np.stack([q.ravel() for q in e], -1) for e in out])


def baked_samples(world, t, chunks):
    """Samples that shape anything built in a chunk with stored light, houses that reach over its border included."""
    x, z = t.grid()
    out = np.zeros(len(x), bool)
    m = 4 * t.step + 0.1      # trees and the ground they stand on reach over the border
    for cx, cz in chunks:
        out |= (x > cx * CHUNK - m) & (x < (cx + 1) * CHUNK + m) & (z > cz * CHUNK - m) & (z < (cz + 1) * CHUNK + m)
    for b in world["buildings"]:
        r = b["ring"]
        c = (math.floor(sum(p[0] for p in r) / len(r) / CHUNK), math.floor(sum(p[1] for p in r) / len(r) / CHUNK))
        if c not in chunks:
            continue
        xs, zs = [p[0] for p in r], [p[1] for p in r]
        k = np.flatnonzero((x > min(xs) - 8) & (x < max(xs) + 8) & (z > min(zs) - 8) & (z < max(zs) + 8) & ~out)
        out[k] = to_ring(x[k], z[k], r) < 7
    return out


def plan(world, t, pins, baked):
    n, x, z, s = t.nx * t.nz, *t.grid(), t.step
    old = t.h.copy()
    fixed, stiff = held(t, pins)
    fixed |= baked_samples(world, t, baked)
    ways = [q for q in lines(world) if q.length > 2]
    drive = [r for r in world["roads"] if r["drive"] and on_ground(r)]
    walk = [r for r in world["roads"] if not r["drive"] and on_ground(r) and r["kind"] != "steps"]
    near_drive, near_walk = Near(drive, REACH), Near(walk, REACH)
    # Under houses nobody sees the ground, so all the height that is left over may go there.
    under = np.zeros(n, bool)
    for b in world["buildings"]:
        xs, zs = [p[0] for p in b["ring"]], [p[1] for p in b["ring"]]
        k = np.flatnonzero((x > min(xs)) & (x < max(xs)) & (z > min(zs)) & (z < max(zs)))
        under[k] |= in_ring(x[k], z[k], b["ring"])
    d_street, d_walk = near_drive.edge(x, z, REACH), near_walk.edge(x, z, REACH)
    d = np.minimum(d_street, d_walk)

    base = Rows(n)
    # keep
    fixed |= d >= REACH
    on = smoothstep(1.5, 5, d)
    rough, streets = np.zeros(n, bool), Near(drive, 2.0)

    def beside(m, spots):
        """Samples under a street and one cell beside it, at some of its points."""
        out = np.zeros(n, bool)
        for i in np.flatnonzero(spots)[::4]:
            r = m["half"][i] + 5
            a, b = np.arange(max(0, math.ceil((m["x"][i] - r - t.x0) / s)), min(t.nx, int((m["x"][i] + r - t.x0) / s) + 1)), np.arange(max(0, math.ceil((m["z"][i] - r - t.z0) / s)), min(t.nz, int((m["z"][i] + r - t.z0) / s) + 1))
            out[(b[:, None] * t.nx + a).ravel()] = True
        return out
    def shape_rows(rows, q, factor):
        """What makes one street even: no bend along it and no tilt, factor times as much as usual. The tilt that comes from a street across it stays."""
        m = q.sample(1.0)
        half = np.maximum(0.6, m["half"] * 0.95)
        free = ~near_drive.crossed(m["x"], m["z"], m["dx"], m["dz"], m["half"])
        side = [t.corners(m["x"] - o * m["dz"] * half, m["z"] + o * m["dx"] * half) for o in (0, -1, 1)]
        (kr, cr), (kl, cl) = side[1:]
        rows.add(np.concatenate([kl, kr], 1), np.concatenate([cl, -cr], 1) / (2 * half)[:, None], 0.0, factor * TILT[True] * 2 * half * free)
        for o, (kk, cc) in enumerate(side):
            for arm in (2, 4):
                if len(kk) > 2 * arm:
                    f = factor[arm:-arm] * (free[arm:-arm] | (o == 0)) * RUN[True] / 6 * 2 * half[arm:-arm]
                    rows.add(np.concatenate([kk[:-2 * arm], kk[arm:-arm], kk[2 * arm:]], 1), np.concatenate([cc[:-2 * arm], -2 * cc[arm:-arm], cc[2 * arm:]], 1) / arm ** 2, 0.0, f)
    for q in ways:
        if q.drive:
            m = along(t, q, streets=streets)
            rough |= beside(m, np.any([np.abs(np.nan_to_num(m[key])) > most for key, most in ROUGH.items()], axis=0))
    # A sample one cell beside the kerb still carries the edge of the carriageway.
    weight = np.where(d_street < 1.5, np.where(rough, ROUGH_STREET, STREET), WALK) * (1 - on) + BANK * on
    weight = weight * (1 + (np.maximum(0, d - 6) / 6) ** 4)
    weight = np.where(under & (d > 1.5), weight * 0.15, weight)
    weight = np.where(stiff, np.maximum(weight, STIFF), weight)
    survey = json.loads((ROOT / "tools/survey_heights.json").read_text())
    for r in world["roads"]:        # flights of steps keep their rise
        if r["kind"] == "steps":
            for a, b in zip(r["pts"], r["pts"][1:]):
                m = r["width"] / 2 + 2
                k = np.flatnonzero((x > min(a[0], b[0]) - m) & (x < max(a[0], b[0]) + m) & (z > min(a[1], b[1]) - m) & (z < max(a[1], b[1]) + m))
                weight[k] = np.maximum(weight[k], STIFF)
    base.add(np.arange(n)[:, None], np.ones((n, 1)), old, weight * s * s)
    points = [(p["x"], p["z"], p["y"], p.get("confidence", 0.8)) for p in survey["points"]]
    points += [(px, pz, line["y"], line.get("confidence", 0.8)) for c in survey["contours"] for line in c["lines"] for px, pz in line["line"]]
    p = np.array([q for q in points if t.x0 < q[0] < t.x0 + (t.nx - 1) * s and t.z0 < q[1] < t.z0 + (t.nz - 1) * s])
    k, c = t.corners(p[:, 0], p[:, 1])
    # The build has fitted the ground to the measured points as well as it could. Here they hold on to that, the printed spot heights firmly.
    base.add(k, c, (old[k] * c).sum(1), p[:, 3] * np.where(np.arange(len(p)) < len(survey["points"]), STREET * s * s, WALK * 6))

    # fold
    e = folds(t)
    ends = e[:, 2:]
    on_way = np.full(len(e), REACH)
    for u in (0.0, 0.25, 0.5, 0.75, 1.0):
        px, pz = x[ends[:, 0]] * (1 - u) + x[ends[:, 1]] * u, z[ends[:, 0]] * (1 - u) + z[ends[:, 1]] * u
        on_way = np.minimum(on_way, np.minimum(near_drive.edge(px, pz, REACH), near_walk.edge(px, pz, REACH)))
    # The ground may turn from the way into the bank within one cell beside it.
    w = 1 - (1 - HINGE) * smoothstep(0.2, 2.5, on_way)
    w = np.where(under[ends].all(1) & (on_way > 1), 0.01, w)
    base.add(e, np.tile([1.0, 1.0, -1.0, -1.0], (len(e), 1)), 0.0, w / (s * s))

    # run and tilt
    grade_rows, tilt_rows = [], []
    for q in ways:
        m = q.sample(1.0)
        half = np.maximum(0.6, m["half"] * 0.95)
        free = ~near_drive.crossed(m["x"], m["z"], m["dx"], m["dz"], m["half"] if q.drive else np.zeros(len(half)))
        lx, lz, rx, rz = m["x"] - m["dz"] * half, m["z"] + m["dx"] * half, m["x"] + m["dz"] * half, m["z"] - m["dx"] * half
        kl, cl = t.corners(lx, lz)
        kr, cr = t.corners(rx, rz)
        tilt_rows.append((np.concatenate([kl, kr], 1), np.concatenate([cl, -cr], 1) / (2 * half)[:, None], TILT[q.drive] * 2 * half * free * q.length / max(1, len(half) - 1), np.full(len(half), BEND[q.drive])))
        for ox in (0, -1, 1):
            kk, cc = t.corners(m["x"] - ox * m["dz"] * half, m["z"] + ox * m["dx"] * half)
            for arm in (2, 4):
                if len(kk) > 2 * arm:
                    f = (free[arm:-arm] | (ox == 0)) * RUN[q.drive] / 6 * 2 * half[arm:-arm]
                    base.add(np.concatenate([kk[:-2 * arm], kk[arm:-arm], kk[2 * arm:]], 1), np.concatenate([cc[:-2 * arm], -2 * cc[arm:-arm], cc[2 * arm:]], 1) / arm ** 2, 0.0, f)
        kk, cc = t.corners(m["x"], m["z"])
        arm = min(4, len(kk) - 1)
        grade_rows.append((np.concatenate([kk[arm:], kk[:-arm]], 1), np.concatenate([cc[arm:], -cc[:-arm]], 1) / (arm * q.length / (len(kk) - 1)), np.full(len(kk) - arm, q.drive), 2 * half[arm:]))
    # A flight of steps may climb as it likes, but its treads are level: where one side of the ground is higher, the first tread stands too high to climb.
    for r in world["roads"]:
        if r["kind"] == "steps" and on_ground(r) and length(r["pts"]) > 1:
            m = Line([(r, False)], False).sample(1.0)
            half = np.maximum(0.7, m["half"])
            kl, cl = t.corners(m["x"] - m["dz"] * half, m["z"] + m["dx"] * half)
            kr, cr = t.corners(m["x"] + m["dz"] * half, m["z"] - m["dx"] * half)
            tilt_rows.append((np.concatenate([kl, kr], 1), np.concatenate([cl, -cr], 1) / (2 * half)[:, None], TILT[False] * 2 * half, np.full(len(half), BEND[False])))
    gk, gc, gd, gw = (np.concatenate([r[i] for r in grade_rows]) for i in range(4))
    tk, tc, tw, bend = (np.concatenate([r[i] for r in tilt_rows]) for i in range(4))
    # banks: along x and along z
    g = np.arange(n).reshape(t.nz, t.nx)
    bk = np.concatenate([np.stack([g[:, 1:].ravel(), g[:, :-1].ravel()], -1), np.stack([g[1:].ravel(), g[:-1].ravel()], -1)])
    bk = bk[~(under[bk].all(1)) & ~(fixed[bk].all(1))]
    bc = np.tile([1 / s, -1 / s], (len(bk), 1))

    a0, b0 = base.normal()
    free = np.flatnonzero(~fixed)
    h = old.copy()
    # A carriageway does not pay for the pavement beside it: where one came out worse than it was, its shape counts for more, a step at a time, and
    # everything is solved again. Its height stays free, so the pavement can still come to it.
    before, stiffer = {id(q): along(t, q, streets=streets) for q in ways if q.drive}, {}
    for _ in range(GUARDS):
        shape = Rows(n)
        for q in ways:
            if id(q) in stiffer:
                shape_rows(shape, q, stiffer[id(q)] - 1)
        a1, b1 = shape.normal()
        h = solve(old.copy(), a0 + a1, b0 + b1, free, fixed, old, (gk, gc, gd, gw), (tk, tc, tw, bend), (bk, bc))
        count = 0
        for q in ways:
            if not q.drive:
                continue
            m, was = along(t, q, h, streets=streets), before[id(q)]
            worse = np.any([np.abs(np.nan_to_num(m[key])) > np.maximum(least, np.abs(np.nan_to_num(was[key])) + more) for key, (least, more) in WORSE.items()], axis=0)
            if worse.any():
                count += int(worse.sum())
                s1 = q.sample(1.0)["s"]
                near = np.abs(s1[:, None] - m["s"][worse]).min(1) < 10
                k = stiffer.get(id(q), np.ones(len(s1)))
                stiffer[id(q)] = np.where(near, k * STIFFER, k)
        print(round(count * STEP), "m of street came out worse", flush=True)
        if not count:
            break
    h = np.round(h, 3)
    h[fixed | (np.abs(h - old) < 0.004)] = old[fixed | (np.abs(h - old) < 0.004)]
    return h, fixed


def solve(h, a0, b0, free, fixed, old, grades, tilts, banks):
    """Least squares over all samples. What only counts above a limit is weighed again from the last answer until nothing moves any more."""
    (gk, gc, gd, gw), (tk, tc, tw, bend), (bk, bc), n = grades, tilts, banks, len(h)
    for it in range(PASSES):
        more = Rows(n)
        more.add(tk, tc, 0.0, tw / np.maximum(1, np.abs((h[tk] * tc).sum(1)) / bend))
        v = (h[gk] * gc).sum(1)
        for kind in (True, False):
            for cap, cost in CAPS[kind]:
                hit = (gd == kind) & (np.abs(v) > cap)
                more.add(gk[hit], gc[hit], np.sign(v[hit]) * cap, cost * gw[hit])
        v = (h[bk] * bc).sum(1)
        for cap, cost in BANKS:
            hit = np.abs(v) > cap
            more.add(bk[hit], bc[hit], np.sign(v[hit]) * cap, np.full(hit.sum(), cost * 16))
        a, b = more.normal()
        a, b = (a0 + a).tocsr(), b0 + b
        rhs = b[free] - a[free][:, np.flatnonzero(fixed)] @ old[fixed]
        new = splu(a[free][:, free].tocsc(), permc_spec="MMD_AT_PLUS_A", options=dict(SymmetricMode=True), diag_pivot_thresh=0.0).solve(rhs)
        moved = float(np.abs(new - h[free]).max())
        h = h.copy()
        h[free] = new
        if moved < 0.01:
            break
    print(f"{it + 1} passes, last {moved * 100:.1f} cm", flush=True)
    return h


def steps(world, t, h, fixed):
    """Footpaths that are still too steep to walk up on a slope: the piece, and the pieces of path that remain before and behind it."""
    used, out = {r["id"] for r in world["roads"]}, []
    paths = {r["id"]: r for r in world["roads"]}
    for q in lines(world):
        if q.drive or q.kind == "sidewalk":
            continue
        m = along(t, q, h)
        steep = np.nan_to_num(m["grade"]) > STEPS_FROM
        held_here = fixed[t.corners(m["x"], m["z"])[0]].any(-1)
        for name in dict.fromkeys(m["id"]):
            r = paths[name]
            own = np.array([i == name for i in m["id"]])
            if r["kind"] not in ("footway", "path", "pedestrian") or r["bridge"]:
                continue
            on = np.flatnonzero(own & steep & ~held_here)
            if not len(on):
                continue
            # short gaps close, short pieces drop out
            groups = np.split(on, np.flatnonzero(np.diff(on) > 8) + 1)
            groups = [(g[0], g[-1]) for g in groups if (g[-1] - g[0]) * STEP >= STEPS_LEAST and not held_here[g[0]:g[-1] + 1].any()]
            ends = np.concatenate([[0], np.cumsum([math.dist(a, b) for a, b in zip(r["pts"], r["pts"][1:])])])

            def at(i):
                """Metres along this road of a point of the line."""
                best = (9e9, 0)
                for k, (a, b) in enumerate(zip(r["pts"], r["pts"][1:])):
                    dx, dz = b[0] - a[0], b[1] - a[1]
                    u = min(1, max(0, ((m["x"][i] - a[0]) * dx + (m["z"][i] - a[1]) * dz) / max(dx * dx + dz * dz, 1e-9)))
                    best = min(best, (math.hypot(m["x"][i] - a[0] - u * dx, m["z"][i] - a[1] - u * dz), ends[k] + u * math.hypot(dx, dz)))
                return best[1]
            cuts = [0.0]
            for a, b in sorted(sorted((at(a), at(b))) for a, b in groups):
                a, b = (0.0 if a < 2 else a), (ends[-1] if ends[-1] - b < 2 else b)
                if a >= cuts[-1]:
                    cuts += [a, b]
            cuts.append(float(ends[-1]))

            def piece(a, b):
                inner = [p for p, e in zip(r["pts"], ends) if a + 1 < e < b - 1]      # no flight of a single tread
                point = lambda v: [round(float(np.interp(v, ends, [p[c] for p in r["pts"]])), 2) for c in (0, 1)]  # noqa: E731
                return [point(a), *inner, point(b)]
            for k in range(1, len(cuts) - 1, 2):
                raw, i = name.split("#")[0], 2
                while f"{raw}#{i}" in used:
                    i += 1
                used.add(f"{raw}#{i}")
                out.append(dict(road=name, id=f"{raw}#{i}", steps=piece(cuts[k], cuts[k + 1])))
            left = [piece(cuts[k], cuts[k + 1]) for k in range(0, len(cuts), 2) if cuts[k + 1] - cuts[k] > 0.05]
            if len(cuts) > 2:
                out[-1]["rest"], out[-1]["before"] = [], r["pts"]
                for k, p in enumerate(left):
                    i, raw = 2, name.split("#")[0]
                    while f"{raw}#{i}" in used:
                        i += 1
                    if k:
                        used.add(f"{raw}#{i}")
                    out[-1]["rest"].append([name if k == 0 else f"{raw}#{i}", p])
    return out


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--data", type=Path, default=DATA)
    p.add_argument("--hold", default="", help="chunks with stored light that stay as they are")
    p.add_argument("--out", type=Path, default=HERE / "slopes.json")
    o = p.parse_args()
    world, t = load(o.data)
    h, fixed = plan(world, t, json.loads((HERE / "pins.json").read_text()), {tuple(map(int, c.split("_"))) for c in o.hold.split(",") if c})
    changed = np.flatnonzero(h != t.h)
    off = np.abs(h - t.h)[changed]
    print(len(changed), "samples change,", int(fixed.sum()), "held; change cm 50/90/99/max:", [round(float(np.percentile(off, q)) * 100, 1) for q in (50, 90, 99, 100)])
    runs = []
    for k in changed:
        if not runs or runs[-1][0] + len(runs[-1][1]) != k:
            runs.append([int(k), [], []])
        runs[-1][1].append(round(t.h[k] * 1000))
        runs[-1][2].append(round(h[k] * 1000))
    new = steps(world, t, h, fixed)
    print(len(new), "pieces of footpath become steps,", round(sum(length(q["steps"]) for q in new)), "m")
    o.out.write_text(json.dumps({"about": "Written by plan.py, applied by apply.py. runs: first index in terrain.h, heights before, heights after, millimetres. steps: a footpath, the piece of it that becomes a flight of steps, and what is left of it.",
                                 "nx": t.nx, "nz": t.nz, "runs": runs, "steps": new}, ensure_ascii=False, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()

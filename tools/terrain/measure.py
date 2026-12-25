"""How even the ground of the map is, along every street and walkway:  python tools/terrain/measure.py [--data DIR] [--against DIR] [--json FILE] [--top 15]

wave    what a parabola fitted to 12 m of the centre line leaves over, cm: washboard and steps, but not the round top of a hill
kink    change of grade between the 4 m before and the 4 m after a point, percent
tilt    height difference between both edges, percent of the width; not where another street runs across, whose slope is the tilt of this one
twist   change of tilt over 4 m, percent: what rocks a car or a walker sideways
steep   metres of street above 12 % and of walkway above 16 % that are no steps, measured over 4 m
walls   grade of the ground within 6 m of buildings that nobody can walk up (over 60 %), square metres
survey  metres between the ground and the contours and spot heights of tools/survey_heights.json

--against DIR compares with the files of an older map, line by line. Openings of the terrain are skipped, a place module builds those floors.
Zones: baked (the nine chunks with a stored light map), fixed (samples that tools/terrain/pins.json holds), free (everything else)."""
import argparse
import json
from pathlib import Path

import numpy as np

from ground import BAKED, CHUNK, DATA, ROOT, STEP, Near, in_ring, lines, load, on_ground

HERE = Path(__file__).resolve().parent
WAVE, ARM = 12.0, 4.0
# Residual at the middle of a parabola fitted to a window; the same numbers for every place.
_n = int(WAVE / STEP / 2)
_t = np.arange(-_n, _n + 1) * STEP
FIT = np.linalg.pinv(np.stack([np.ones_like(_t), _t, _t * _t], -1))[0]


def along(t, line, h=None, holes=(), streets=None):
    """Every measure at every half metre of one line."""
    q = line.sample()
    y = t.at(q["x"], q["z"], h)
    half = np.maximum(0.6, q["half"] * 0.9)
    left = t.at(q["x"] - q["dz"] * half, q["z"] + q["dx"] * half, h)
    right = t.at(q["x"] + q["dz"] * half, q["z"] - q["dx"] * half, h)
    n, m = len(y), round(ARM / STEP)
    nan = np.full(n, np.nan)
    out = dict(q, y=y, wave=nan.copy(), kink=nan.copy(), grade=nan.copy(), tilt=(left - right) / (2 * half) * 100, twist=nan.copy())
    if streets is not None:
        out["tilt"] = np.where(streets.crossed(q["x"], q["z"], q["dx"], q["dz"], q["half"] if line.drive else np.zeros(n)), np.nan, out["tilt"])
    if n > 2 * _n:
        out["wave"][_n:n - _n] = (y[_n:n - _n] - np.convolve(y, FIT[::-1], "valid")) * 100
    if n > 2 * m:
        out["kink"][m:n - m] = (y[2 * m:] - 2 * y[m:n - m] + y[:n - 2 * m]) / ARM * 100
    k = m // 2
    if n > m:
        out["grade"][k:n - k] = np.abs(y[m:] - y[:n - m])[:n - 2 * k] / ARM * 100
        out["twist"][k:n - k] = np.abs(out["tilt"][m:] - out["tilt"][:n - m])[:n - 2 * k]
    for r in holes:
        gone = in_ring(q["x"], q["z"], r)
        if gone.any():
            near = np.convolve(gone, np.ones(2 * _n + 1))[_n:_n + n] > 0
            for key in ("wave", "kink", "grade", "tilt", "twist"):
                out[key][near] = np.nan
    return out


def zones(t, x, z, pins):
    baked = np.array([(int(a), int(b)) in BAKED for a, b in zip(np.floor(np.asarray(x) / CHUNK), np.floor(np.asarray(z) / CHUNK))])
    held = pins[t.corners(x, z)[0]].any(-1) if pins is not None else np.zeros(len(baked), bool)
    return np.where(baked, "baked", np.where(held, "fixed", "free"))


def pinned(t):
    """Samples that belong to a place, True where tools/terrain/plan.py must not touch the ground."""
    path = HERE / "pins.json"
    if not path.exists():
        return None
    from pins import held
    return held(t, json.loads(path.read_text()))[0]


def percentile(v, q):
    v = v[np.isfinite(v)]
    return float(np.percentile(np.abs(v), q)) if len(v) else 0.0


def summary(rows):
    """rows: measures of many lines, joined."""
    m = {k: np.concatenate([r[k] for r in rows]) if rows else np.zeros(0) for k in ("wave", "kink", "tilt", "twist", "grade")}
    drive = np.concatenate([r["drive"] for r in rows]) if rows else np.zeros(0, bool)
    w = m["wave"][np.isfinite(m["wave"])]
    out = {"km": round(len(drive) * STEP / 1000, 2), "wave_rms_cm": round(float(np.sqrt((w * w).mean())), 2) if len(w) else 0}
    for k, name in (("wave", "wave_cm"), ("kink", "kink_pct"), ("tilt", "tilt_pct"), ("twist", "twist_pct")):
        out[name] = [round(percentile(m[k], q), 1) for q in (50, 95, 99, 100)]
    out["wave_over_3cm_m"] = round(float((np.abs(m["wave"]) > 3).sum() * STEP))
    out["kink_over_6pct_m"] = round(float((np.abs(m["kink"]) > 6).sum() * STEP))
    out["tilt_over_6pct_m"] = round(float((np.abs(m["tilt"]) > 6).sum() * STEP))
    out["steep_m"] = round(float((m["grade"] > np.where(drive, 12, 16)).sum() * STEP))
    return out


def measure(world, t, pins, roads=None):
    holes, all_rows, every, streets = [h["ring"] for h in world["holes"]], [], [], Near([r for r in world["roads"] if r["drive"] and on_ground(r)], 2.0)
    for line in lines(world):
        if line.length < 6:
            continue
        r = along(t, line, holes=holes, streets=streets)
        r["zone"] = zones(t, r["x"], r["z"], pins)
        r["drive"] = np.full(len(r["x"]), line.drive)
        r["side"] = np.array([line.kind == "sidewalk"] * len(r["x"]))
        all_rows.append(r)
        every.append((line, r))
    out = {}
    keys = ("wave", "kink", "tilt", "twist", "grade", "drive")
    for name, keep in (("streets", lambda r: r["drive"]), ("walkways", lambda r: ~r["drive"] & ~r["side"]), ("sidewalks", lambda r: r["side"])):
        for zone in ("all", "free", "fixed", "baked"):
            sel = [{k: r[k][keep(r) & ((r["zone"] == zone) | (zone == "all"))] for k in keys} for r in all_rows]
            out[name + "/" + zone] = summary(sel)
    return out, every


def worst(every, key, top, limit=40):
    """The worst places, at most one within limit metres."""
    spots = []
    for line, r in every:
        v = np.abs(np.nan_to_num(r[key]))
        if key == "grade":
            v = np.maximum(0, v - (12 if line.drive else 16))
        for k in np.argsort(-v)[:max(1, int(line.length / limit) * 3 + 1)]:
            spots.append((float(v[k]), float(r["x"][k]), float(r["z"][k]), str(r["id"][k]), line.name or "", line.kind, str(r["zone"][k]), float(np.nan_to_num(r[key][k]))))
    out = []
    for q in sorted(spots, key=lambda q: -q[0]):
        if len(out) >= top or q[0] <= 0:
            break
        if all((q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2 > limit ** 2 for p in out):
            out.append(q)
    return [dict(at=[round(q[1], 1), round(q[2], 1)], value=round(q[7], 1), road=q[3], name=q[4], kind=q[5], zone=q[6]) for q in out]


def walls(world, t):
    """Steep ground beside buildings, square metres, and the places."""
    x, z = t.grid()
    i, j = np.arange(t.nx * t.nz) % t.nx, np.arange(t.nx * t.nz) // t.nx
    a = np.flatnonzero((i < t.nx - 1) & (j < t.nz - 1))
    h, cells = t.h, []
    for p, q, r in ((a, a + 1, a + t.nx), (a + t.nx + 1, a + t.nx, a + 1)):
        cells.append(np.hypot(h[q] - h[p], h[r] - h[p]) / t.step * 100)
    steep = np.maximum(*cells)
    # The ground under a house is not seen: only cells whose middle is outdoors count.
    cx, cz = x[a] + t.step / 2, z[a] + t.step / 2
    near, under = np.zeros(len(a), bool), np.zeros(len(a), bool)
    for b in world["buildings"]:
        xs, zs = [p[0] for p in b["ring"]], [p[1] for p in b["ring"]]
        k = np.flatnonzero((cx > min(xs) - 6) & (cx < max(xs) + 6) & (cz > min(zs) - 6) & (cz < max(zs) + 6))
        near[k] = True
        under[k] |= in_ring(cx[k], cz[k], b["ring"])
    hit = near & ~under & (steep > 60)
    order = np.flatnonzero(hit)[np.argsort(-steep[hit])][:12]
    return dict(area_m2=int(hit.sum() * t.step ** 2), worst=[dict(at=[round(float(cx[k])), round(float(cz[k]))], value=round(float(steep[k]))) for k in order])


def survey(t):
    """How far the ground is from what was measured, and the places where it is furthest off."""
    q = json.loads((ROOT / "tools/survey_heights.json").read_text())
    p = [(a["x"], a["z"], a["y"]) for a in q["points"]] + [(x, z, line["y"]) for c in q["contours"] for line in c["lines"] for x, z in line["line"]]
    p = np.array([a for a in p if t.x0 < a[0] < t.x0 + (t.nx - 1) * t.step and t.z0 < a[1] < t.z0 + (t.nz - 1) * t.step])
    off, out = t.at(p[:, 0], p[:, 1]) - p[:, 2], []
    for k in np.argsort(-np.abs(off)):
        if len(out) >= 10:
            break
        if all((p[k, 0] - a) ** 2 + (p[k, 1] - b) ** 2 > 3600 for a, b, _ in out):
            out.append((round(float(p[k, 0])), round(float(p[k, 1])), round(float(off[k]), 1)))
    return dict(points=len(p), off_m={str(q): round(float(np.percentile(np.abs(off), q)), 2) for q in (50, 90, 97)}, worst=out)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--data", type=Path, default=DATA)
    p.add_argument("--against", type=Path)
    p.add_argument("--json", type=Path)
    p.add_argument("--top", type=int, default=15)
    o = p.parse_args()
    world, t = load(o.data)
    pins = pinned(t)
    out, every = measure(world, t, pins)
    print(f"{'':20}{'km':>7}{'wave rms':>9}  wave cm 50/95/99/max    kink % 50/95/99/max    tilt % 50/95/99/max   twist % 50/95/99/max   m: wave>3 kink>6 tilt>6 steep")

    def show(name, q):
        f = lambda v: "/".join(f"{x:g}" for x in v).rjust(23)  # noqa: E731
        print(f"{name:20}{q['km']:7}{q['wave_rms_cm']:9}{f(q['wave_cm'])}{f(q['kink_pct'])}{f(q['tilt_pct'])}{f(q['twist_pct'])}{q['wave_over_3cm_m']:10}{q['kink_over_6pct_m']:7}{q['tilt_over_6pct_m']:7}{q['steep_m']:6}")
    for name, q in out.items():
        show(name, q)
    result = {"lines": out, "walls": walls(world, t), "survey": survey(t), "worst": {k: worst(every, k, o.top) for k in ("wave", "kink", "tilt", "twist", "grade")}}
    print("steep ground beside buildings:", result["walls"])
    print("against the survey:", result["survey"])
    for k, v in result["worst"].items():
        print("worst", k)
        for q in v:
            print("  ", q)
    if o.against:
        old = load(o.against)
        before, _ = measure(old[0], old[1], pins)
        print("before")
        for name, q in before.items():
            show(name, q)
        result["before"] = dict(lines=before, walls=walls(*old), survey=survey(old[1]))
        print("steep ground beside buildings:", result["before"]["walls"])
        print("against the survey:", result["before"]["survey"])
    if o.json:
        o.json.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()

"""Checks on generated geometry: every face must be wound the way its normal points, and openings must face inwards."""
import sys
from pathlib import Path

import numpy as np
from shapely.geometry import box

ROOT = Path(__file__).resolve().parents[2] / "assets-src/campus"
sys.path.insert(0, str(ROOT / "kit"))
from mesh import Mesh, Wall, ring  # noqa: E402
from openings import window  # noqa: E402


def wound(mesh):
    for slot, chunks in mesh.slots.items():
        for p, n, *_ in chunks:
            g = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
            k = np.linalg.norm(g, axis=1) > 1e-9
            assert ((g[k] * n[k].mean(1)).sum(1) > 0).all(), slot


m = Mesh()
w = Wall(m, (0, 0), (8, 0))
hole = box(3, 2, 5, 4)
w.face("a", box(0, 0, 8, 6).difference(hole))
assert np.allclose(m.slots["a"][0][1][0, 0], (0, 0, 1)), "a front wall faces +Z"
assert abs(sum(np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1).sum() / 2 for p, *_ in m.slots["a"]) - 44) < 1e-4
w.band("reveal", ring(hole), 0, ring(hole), -.35)
for p, n, *_ in m.slots["reveal"]:
    c = p.mean(1)
    assert (((np.array([4, 3, -.175]) - c) * n[:, 0]).sum(1) > 0).all(), "a reveal faces the middle of its opening"
w.block("b", 1, 2, 1, 2, 0, .3, .02, .05)
for p, n, *_ in m.slots["b"]:
    assert (((p.mean(1) - np.array([1.5, 1.5, .15])) * n[:, 0]).sum(1) > 0).all(), "a block faces outwards"
D = dict(clear_share=0, hood=.19, tooth=.349, tooth_rise=(.106, .180, .108, .188, .112, .194, .112), pitch=1.181, width=.946, sill=2.4, head=4.9, bottom=2.15, top=5.1, side=.27, proud=.015, glass=.35, sash=.057, bevel=.012, splay=.045, slope=.06,
         sash_out=.05, bar=.022, bar_out=.02, panes=(3, 2, 3), transom=1.87, lug=.27, jamb=.06, teeth=7, style="frame", clear=False, step=.04, leaf=.035, arch=.64, field=(.08, .018, .03), foil=.07, cut=.055)
# a pointed light is the same on both sides, however few steps its arch has
from openings import light  # noqa: E402

for steps in (1, 3, 5):
    a = light(.946, 2.4, 4.9, "pointed", steps)
    b = np.array(a.exterior.coords) * (-1, 1)
    from shapely.geometry import Polygon  # noqa: E402
    assert a.symmetric_difference(Polygon(b)).area < 1e-9, "a pointed light leans to one side"

# the head of a grouped light may spring just above the meeting rail
for arch in np.linspace(.56, 1.08, 14):
    t = Mesh()
    window(Wall(t, (0, 0), (8, 0)), 4, 3, dict(D, kind="pointed", arch=float(arch)), 2)
    wound(t)
for kind, style in (("rect", "frame"), ("rect", "teeth"), ("pointed", "lugs"), ("pointed", "frame")):
    for detail in (0, 1, 2):
        t = Mesh()
        window(Wall(t, (0, 0), (8, 0)), 4, 2, dict(D, kind=kind, style=style), detail)
        wound(t)
        print(kind, style, detail, t.count(), sum(t.count().values()) // 2, "per light")
wound(m)

# the mesh of a carved figure is closed: inside the outline every edge belongs to two triangles
import ornament  # noqa: E402

for which in (0, 1):
    t = Mesh()
    ornament.figure(Wall(t, (0, 0), (8, 0)), which, 4, 2, 0, .15, .095)
    p = np.round(np.concatenate([c[0] for c in t.slots["campus/carved"]]), 5)
    _, k = np.unique(p.reshape(-1, 3), axis=0, return_inverse=True)
    k = k.reshape(-1, 3)
    e, n = np.unique(np.sort(np.concatenate([k[:, [0, 1]], k[:, [1, 2]], k[:, [2, 0]]]), 1), axis=0, return_counts=True)
    v = np.zeros((k.max() + 1, 3))
    v[k.reshape(-1)] = p.reshape(-1, 3)
    loose = (v[e[n == 1]][..., 2] > .02).all(1).sum()
    assert loose == 0, (which, "holes in a carved figure", int(loose))

sys.path[:0] = [str(ROOT), str(ROOT / "textures")]
from dims import Dims  # noqa: E402
from places.main_hall import model  # noqa: E402


def surfaces(mesh, skip=()):
    """Corners, the slot of every triangle, and the way its front looks."""
    P = np.concatenate([c[0] for k, v in mesh.slots.items() if k not in skip for c in v]).astype(float)
    S = [k for k, v in mesh.slots.items() if k not in skip for c in v for _ in range(len(c[0]))]
    return P, S, np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])


def first(P, o, w):
    """Index and distance of the first triangle met from o along w."""
    e1, e2 = P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]
    h = np.cross(w, e2)
    det = (e1 * h).sum(1)
    f = np.divide(1, det, out=np.zeros_like(det), where=np.abs(det) > 1e-12)
    s_ = o - P[:, 0]
    u = f * (s_ * h).sum(1)
    q = np.cross(s_, e1)
    v = f * (q @ w)
    t = f * (e2 * q).sum(1)
    t = np.where((f != 0) & (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 1e-3), t, np.inf)
    return int(np.argmin(t)), float(t.min())


# seen from outside, the tower must be closed: whatever is met first shows its front, and nothing is seen through a gap
P, S, G = surfaces(model(Dims("main_hall"), 0))
g = np.random.default_rng(4)
faults = {}
for eye in ((-14, 9, 9), (14, 17, 9), (0, 30, 12), (-13, 12, -30), (13, 20, -30), (-16, 26, -10), (-3, 8, 4), (3, 19, 4)):
    o = np.array(eye, float)
    for _ in range(150):
        # points on the skin of the tower between the string course and the coping
        to = np.array([g.uniform(-5.2, 5.2), g.uniform(6.2, 23), -g.uniform(3.6, 16.3)])
        w_ = (to - o) / np.linalg.norm(to - o)
        i, far = first(P, o, w_)
        if far == np.inf:
            faults.setdefault("gap", []).append((eye, to.round(2).tolist()))
        elif (G[i] * w_).sum() > 1e-9 * np.linalg.norm(G[i]):
            hit = o + w_ * far
            faults.setdefault("back of " + S[i], []).append(hit.round(2).tolist())
for k_, v_ in faults.items():
    print(k_, len(v_), v_[:6])
assert not faults, "the tower shows gaps or backs of faces"

from places.main_gate import build as gate  # noqa: E402

P, S, G = surfaces(gate(Dims("main_gate"))["lod0"], ("campus/gate",))
faults = {}
for eye in ((0, 1.7, 14), (-16, 3, 10), (15, 9, 9), (-6, 12, -15), (12, 2, -16), (0, 5, -17)):
    o = np.array(eye, float)
    for _ in range(220):
        to = np.array([g.choice([-1, 1]) * g.uniform(4.8, 11.1), g.uniform(.1, 8.2), -g.uniform(.1, 3.9)])
        w_ = (to - o) / np.linalg.norm(to - o)
        i, far = first(P, o, w_)
        if far < np.inf and (G[i] * w_).sum() > .02 * np.linalg.norm(G[i]):
            faults.setdefault("back of " + S[i], []).append((o + w_ * far).round(2).tolist())
for k_, v_ in faults.items():
    print("gate:", k_, len(v_), v_[:6])
assert not faults, "the gate shows backs of faces"

# the same for the plaza, its courts and the rooms below: stone, glass and furniture show their front wherever a person can stand
from places.central_plaza import build as plaza  # noqa: E402
from places.central_plaza_interior import build as basement  # noqa: E402

# one looks through leaves and clear glass, and the panes that close the court are taken away once the rooms are there; dark panes stop the eye but may show either side
LOOSE = ("campus/leafage", "campus/leafbody", "campus/bark", "plaza/pane@doors", "campus/in_leaf", "campus/in_clear", "plaza/canvas")
open_air = plaza(Dims("central_plaza"))["lod0"]
P, S, G = surfaces(open_air, LOOSE)
B = surfaces(basement(Dims("central_plaza"))["interior"], LOOSE)
P, S, G = np.concatenate([P, B[0]]), S + B[1], np.concatenate([G, B[2]])
# two different surfaces in one place that look the same way would flicker
def sheets(mesh, skip):
    q, slot, n = surfaces(mesh, skip)
    long = np.linalg.norm(n, axis=1)
    k = (long > .3) & (np.abs(n[:, 1]) < .1 * long)
    return q[k], n[k] / long[k, None], [v for v, one in zip(slot, k) if one]
A, An, As = sheets(open_air, (*LOOSE, "plaza/pane"))
C, Cn, Cs = sheets(basement(Dims("central_plaza"))["interior"], LOOSE)
twins = []
for q, n, slot in zip(C, Cn, Cs):
    k = np.where((An @ n > .999) & (np.abs((A[:, 0] - q[0]) @ n) < .004))[0]
    for i in k:
        lo, hi = np.maximum(A[i].min(0), q.min(0)), np.minimum(A[i].max(0), q.max(0))
        if np.sort(hi - lo)[1] > .15:
            twins.append((slot, As[i], ((lo + hi) / 2).round(2).tolist()))
assert not twins, ("walls of the rooms and of the court share a plane", len(twins), twins[:4])
faults, k = {}, np.arange(420) + .5
polar, turn = np.arccos(1 - 2 * k / 420), np.pi * (1 + 5 ** .5) * k
ways = np.stack([np.cos(turn) * np.sin(polar), np.cos(polar), np.sin(turn) * np.sin(polar)], 1)
for x, d_, z_ in ((-60, -3, 1.0), (-47.5, 9.5, .3), (-66, 17.0 - 1.2, -1.7), (-49.4, 17.6, -1.7), (38, -1.5, 3.0), (56, 1, 1.0), (54, 14.4, -1.7), (49.4, 17.6, -1.7), (0, -30, 2.6), (24, 40, 5.0), (-24, 40, 5.0), (0, 80, 7.7),
                  (-47, 21, -1.7), (-64, 26, -1.7), (-75, 26, -1.7), (-20, 23.5, -1.7), (-10, 29, -1.7), (-50, 36, -1.7), (50, 36, -1.7), (62, 24, -1.7)):
    o = np.array([x, z_, -d_], float)
    for w_ in ways:
        i, far = first(P, o, w_)
        if far < np.inf and not S[i].endswith("pane") and G[i] @ w_ > .02 * np.linalg.norm(G[i]):
            # backs are not drawn: where a front lies in the same place, that is what one sees
            seen = first(P[G @ w_ < 0], o + w_ * (far - .004), w_)[1]
            if seen > .008:
                faults.setdefault("back of " + S[i], []).append([*(o + w_ * far).round(2).tolist()])
for k_, v_ in faults.items():
    print("plaza:", k_, len(v_), v_[:: max(1, len(v_) // 5)])
assert sum(len(v_) for v_ in faults.values()) <= 4, "the plaza shows backs of faces"

# standing in the rooms, the first surface met in any direction must show its front
from places.main_hall_interior import build as rooms  # noqa: E402

inner = rooms(Dims("main_hall"))["interior"]
P = np.concatenate([c[0] for v in inner.slots.values() for c in v]).astype(float)
S = [k for k, v in inner.slots.items() for c in v for _ in range(len(c[0]))]
E1, E2 = P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]
G = np.cross(E1, E2)
k = np.arange(700) + .5
polar, turn = np.arccos(1 - 2 * k / 700), np.pi * (1 + 5 ** .5) * k
ways = np.stack([np.cos(turn) * np.sin(polar), np.cos(polar), np.sin(turn) * np.sin(polar)], 1)
wrong = []
for x, d_, z_ in ((0.3, 9.1, 3.2), (.4, 14.2, 3.2), (15.3, 13.9, 3.2), (-15.3, 13.9, 3.2), (26.1, 14.1, 3.2), (-26.1, 14.1, 3.2), (32.1, 13.7, 3.2), (-32.1, 13.7, 3.2)):
    o = np.array([x, z_, -d_])
    for w_ in ways:
        h = np.cross(w_, E2)
        det = (E1 * h).sum(1)
        with np.errstate(divide="ignore", invalid="ignore"):
            f = 1 / det
            s_ = o - P[:, 0]
            u_ = f * (s_ * h).sum(1)
            q_ = np.cross(s_, E1)
            v_ = f * (q_ @ w_)
            t_ = f * (E2 * q_).sum(1)
        t_ = np.where((np.abs(det) > 1e-12) & (u_ >= 0) & (v_ >= 0) & (u_ + v_ <= 1) & (t_ > 1e-3), t_, np.inf)
        i = int(np.argmin(t_))
        # panes and leaves are drawn from both sides
        if np.isfinite(t_[i]) and G[i] @ w_ > 0 and not S[i].endswith(("in_pane", "in_leaf", "in_clear")):
            at = o + w_ * t_[i]
            wrong.append((S[i], *np.round((at[0], -at[2], at[1]), 2)))
assert len(wrong) <= 6, ("backs of surfaces seen from inside", len(wrong), wrong[:: max(1, len(wrong) // 12)])
# no gap between the lining of a doorway and the stone round it: every line of sight from inside towards the rim of an opening ends on a face that looks back
from places.main_hall import build as hall  # noqa: E402
shell = hall(Dims("main_hall"))["lod0"]
both = [(k, c[0]) for part in (inner, shell) for k, v in part.slots.items() for c in v]
P = np.concatenate([c for _, c in both]).astype(float)
E1, E2 = P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]
G = np.cross(E1, E2)
v = Dims("main_hall")
door, arch = v("side.door"), v("side.door_arch")
outside = v("grid.cols")[-1] + v("wall.half")
gaps, rays = [], 0
for q in (-1, 1):
    for eye in ((31.2, 14.4, 3.3), (33.0, 14.6, 2.9), (32.4, 14.2, 3.4)):
        o = np.array([q * eye[0], eye[2], -eye[1]])
        for t in np.linspace(0, np.pi, 41):
            # points a little outside the clear opening, halfway through the wall
            spread = arch["radius"] - arch["centre"] + .035
            z = min(door["spring"] + .9 * np.sin(t), v("side.door_top") + .03)
            half = spread if z <= door["spring"] else np.sqrt(max((arch["radius"] + .035) ** 2 - (z - door["spring"]) ** 2, 0)) - arch["centre"]
            aim = np.array([q * (v("inside.lobby")["x1"] + .06), z, -(door["d"] + np.sign(np.cos(t)) * half)])
            w_ = (aim - o) / np.linalg.norm(aim - o)
            h = np.cross(w_, E2)
            det = (E1 * h).sum(1)
            with np.errstate(divide="ignore", invalid="ignore"):
                f = 1 / det
                s_ = o - P[:, 0]
                u_ = f * (s_ * h).sum(1)
                q_ = np.cross(s_, E1)
                v_ = f * (q_ @ w_)
                t_ = f * (E2 * q_).sum(1)
            hit = (np.abs(det) > 1e-12) & (u_ >= 0) & (v_ >= 0) & (u_ + v_ <= 1) & (t_ > 1e-3) & (G @ w_ < 0)
            rays += 1
            reach = np.linalg.norm(aim - o) * (outside - eye[0]) / (abs(aim[0]) - eye[0])
            if not (hit & (t_ < reach)).any():
                gaps.append(tuple(np.round((aim[0], -aim[2], aim[1]), 2)))
assert not gaps, ("sky shows beside a side door", len(gaps), "of", rays, gaps[:: max(1, len(gaps) // 8)])
print("geometry ok")

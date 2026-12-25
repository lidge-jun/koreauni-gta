"""What the tools of this folder share: the map, the terrain triangles, and streets and walkways as continuous lines. Needs numpy.

world.json and nav.bin hold the same heights. A cell is split from (x0, z1) to (x1, z0), as in src/world/world.ts, the physics and the drawn ground."""
import collections
import json
import math
import struct
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "public/data"
CHUNK = 128
BAKED = {(-4, 1), (-4, 2), (-4, 3), (-4, 4), (-4, 5), (-1, 0), (0, -1), (0, 0), (0, 1)}
BIG = ("trunk", "primary", "secondary", "tertiary", "primary_link", "secondary_link", "tertiary_link")
# Metres between two points of a line when it is measured.
STEP = 0.5


class Terrain:
    def __init__(self, world):
        t = world["terrain"]
        self.x0, self.z0, self.step, self.nx, self.nz = t["x0"], t["z0"], t["step"], t["nx"], t["nz"]
        self.h = np.array(t["h"], float)

    def corners(self, x, z):
        """Indices and weights of the three samples that carry each point."""
        fx = np.clip((np.asarray(x, float) - self.x0) / self.step, 0, self.nx - 1.000001)
        fz = np.clip((np.asarray(z, float) - self.z0) / self.step, 0, self.nz - 1.000001)
        i, j = fx.astype(int), fz.astype(int)
        u, v, a = fx - i, fz - j, j * self.nx + i
        low = u + v <= 1
        k = np.stack([np.where(low, a, a + self.nx + 1), a + 1, a + self.nx], -1)
        w = np.stack([np.where(low, 1 - u - v, u + v - 1), np.where(low, u, 1 - v), np.where(low, v, 1 - u)], -1)
        return k, w

    def at(self, x, z, h=None):
        k, w = self.corners(x, z)
        return ((self.h if h is None else h)[k] * w).sum(-1)

    def grid(self):
        """x and z of every sample."""
        n = np.arange(self.nx * self.nz)
        return self.x0 + n % self.nx * self.step, self.z0 + n // self.nx * self.step


def load(data=DATA):
    world = json.loads((Path(data) / "world.json").read_text())
    return world, Terrain(world)


def nav_layout(raw):
    """Word offsets of the sections of nav.bin, see src/contracts/nav.ts."""
    u = struct.unpack_from("<12I", raw, 0)
    nodes, edges, walls = u[2], u[3], u[4]
    at_edges = 24 + nodes * 8
    at_walls = at_edges + edges * 8
    return dict(nodes=nodes, edges=edges, walls=walls, at_nodes=24, at_edges=at_edges, at_walls=at_walls, at_terrain=at_walls + walls * 6 + u[8] * u[9] + 1 + u[5], samples=u[6] * u[7])


def in_ring(x, z, ring):
    """Even-odd test for arrays of points."""
    c = np.zeros(np.shape(x), bool)
    for (ax, az), (bx, bz) in zip(ring, ring[1:] + ring[:1]):
        if az != bz:
            c ^= ((az > z) != (bz > z)) & (x < (bx - ax) * (z - az) / (bz - az) + ax)
    return c


def to_ring(x, z, ring):
    """Distance to an area, 0 inside."""
    d = np.full(np.shape(x), np.inf)
    for (ax, az), (bx, bz) in zip(ring, ring[1:] + ring[:1]):
        dx, dz = bx - ax, bz - az
        q = dx * dx + dz * dz
        t = np.clip(((x - ax) * dx + (z - az) * dz) / q, 0, 1) if q else 0
        d = np.minimum(d, np.hypot(x - ax - t * dx, z - az - t * dz))
    return np.where(in_ring(x, z, ring), 0, d)


class Line:
    """One street or walkway from end to end, however many pieces the map cuts it into. s: metres along it."""

    def __init__(self, pieces, drive):
        self.pieces, self.drive = pieces, drive
        pts, half, ids = [], [], []
        for r, back in pieces:
            q = r["pts"][::-1] if back else r["pts"]
            for p in q[1 if pts else 0:]:
                if not pts or math.dist(p, pts[-1]) > 0.02:
                    pts.append(p)
                    half.append(r["width"] / 2)
                    ids.append(r["id"])
        self.pts = np.array(pts, float)
        self.half, self.ids = half, ids
        self.kinds = collections.Counter()
        for r, _ in pieces:
            self.kinds[r["kind"]] += length(r["pts"])
        self.kind = self.kinds.most_common(1)[0][0]
        self.name = next((r["name"] for r, _ in pieces if r["name"]), None)
        self.run = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(self.pts, axis=0).T))]) if len(pts) > 1 else np.zeros(1)
        self.length = float(self.run[-1])

    def sample(self, step=STEP):
        """s, x, z, unit direction, half width and road id at even distances. The direction is taken over 3 m, so a bend does not twist the cross-section."""
        n = max(1, round(self.length / step))
        s = np.linspace(0, self.length, n + 1)
        x, z = np.interp(s, self.run, self.pts[:, 0]), np.interp(s, self.run, self.pts[:, 1])
        a, b = np.clip(s - 1.5, 0, self.length), np.clip(s + 1.5, 0, self.length)
        dx = np.interp(b, self.run, self.pts[:, 0]) - np.interp(a, self.run, self.pts[:, 0])
        dz = np.interp(b, self.run, self.pts[:, 1]) - np.interp(a, self.run, self.pts[:, 1])
        m = np.maximum(np.hypot(dx, dz), 1e-6)
        k = np.clip(np.searchsorted(self.run, s, side="left"), 1, len(self.run) - 1)
        return dict(s=s, x=x, z=z, dx=dx / m, dz=dz / m, half=np.array(self.half)[k], id=[self.ids[q] for q in k])


def length(p):
    return sum(math.dist(a, b) for a, b in zip(p, p[1:]))


def on_ground(r):
    return not r["tunnel"] and r["layer"] < 2 and not (r["bridge"] and not r["drive"])


def lines(world):
    """Streets, then walkways. At a meeting of ends the straightest pair runs on as one line. Steps and zebras are left out."""
    out = []
    for drive in (True, False):
        roads = [r for r in world["roads"] if r["drive"] == drive and on_ground(r) and r["kind"] not in ("steps", "crossing") and len(r["pts"]) > 1 and length(r["pts"]) > 0.05]
        at = collections.defaultdict(list)
        for k, r in enumerate(roads):
            for end in (0, 1):
                p, q = (r["pts"][0], r["pts"][1]) if end == 0 else (r["pts"][-1], r["pts"][-2])
                at[round(p[0] * 20), round(p[1] * 20)].append((k, end, math.atan2(q[1] - p[1], q[0] - p[0])))
        mate = {}
        for arms in at.values():
            pairs = []
            for i, (k, e, a) in enumerate(arms):
                for m, f, b in arms[:i]:
                    turn = math.pi - abs((a - b + math.pi) % (2 * math.pi) - math.pi)
                    if k != m and turn < 0.9:
                        pairs.append((turn + (0 if roads[k]["name"] == roads[m]["name"] else 0.3) + abs(roads[k]["width"] - roads[m]["width"]) * 0.03, (k, e), (m, f)))
            for _, a, b in sorted(pairs):
                if a not in mate and b not in mate:
                    mate[a], mate[b] = b, a
        used = set()
        for first in range(len(roads)):
            if first in used:
                continue
            k, e, seen = first, 0, {first}     # walk back to the beginning
            while (k, e) in mate and mate[k, e][0] not in seen:
                k, f = mate[k, e]
                seen.add(k)
                e = 1 - f
            pieces, e = [], e
            while True:                        # (k, e) is the open end: run forwards from it
                used.add(k)
                pieces.append((roads[k], e == 1))
                nxt = mate.get((k, 1 - e))
                if not nxt or nxt[0] in used:
                    break
                k, e = nxt
            out.append(Line(pieces, drive))
    return out


class Near:
    """Pieces of centre lines by 16 m squares, for the question which surface a point lies on."""

    def __init__(self, roads, margin=12.0):
        self.cells = collections.defaultdict(list)
        for r in roads:
            for a, b in zip(r["pts"], r["pts"][1:]):
                m = r["width"] / 2 + margin
                for i in range(math.floor((min(a[0], b[0]) - m) / 16), math.floor((max(a[0], b[0]) + m) / 16) + 1):
                    for j in range(math.floor((min(a[1], b[1]) - m) / 16), math.floor((max(a[1], b[1]) + m) / 16) + 1):
                        self.cells[i, j].append((*a, *b, r["width"] / 2))
        self.cells = {k: np.array(v) for k, v in self.cells.items()}

    def groups(self, x, z):
        """Points by square, with the pieces near them: (indices of the points, pieces, distance of every point to every piece)."""
        order = np.lexsort((np.floor(z / 16), np.floor(x / 16)))
        keys = np.stack([np.floor(x[order] / 16), np.floor(z[order] / 16)], -1).astype(int)
        cut = np.flatnonzero(np.any(np.diff(keys, axis=0), axis=1)) + 1
        for group in np.split(order, cut):
            q = self.cells.get((math.floor(x[group[0]] / 16), math.floor(z[group[0]] / 16))) if len(group) else None
            if q is None:
                continue
            px, pz = x[group][:, None], z[group][:, None]
            dx, dz = q[:, 2] - q[:, 0], q[:, 3] - q[:, 1]
            t = np.clip(((px - q[:, 0]) * dx + (pz - q[:, 1]) * dz) / np.maximum(dx * dx + dz * dz, 1e-9), 0, 1)
            yield group, q, np.hypot(px - q[:, 0] - t * dx, pz - q[:, 1] - t * dz) - q[:, 4]

    def edge(self, x, z, far=12.0):
        """Metres to the nearest edge of a road, negative on it, at most far."""
        x, z = np.asarray(x, float), np.asarray(z, float)
        out = np.full(x.shape, far)
        for group, _, d in self.groups(x, z):
            out[group] = np.minimum(far, d.min(1))
        return out

    def crossed(self, x, z, dx, dz, half):
        """True where another street runs across that decides the shape of the ground: a wider one, or a small one of the same rank, with which the slope is shared."""
        out = np.zeros(np.shape(x), bool)
        for group, q, d in self.groups(x, z):
            ux, uz = q[:, 2] - q[:, 0], q[:, 3] - q[:, 1]
            m = np.maximum(np.hypot(ux, uz), 1e-9)
            turned = np.abs(dx[group][:, None] * ux / m + dz[group][:, None] * uz / m) < 0.8
            own = half[group][:, None]
            out[group] = (turned & (d < 0.5) & ((q[:, 4] > own + 0.25) | ((own <= 4) & (q[:, 4] >= own - 1)))).any(1)
        return out

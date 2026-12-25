"""Puts slopes.json into the map:  python3 tools/terrain/apply.py [--check | --undo] [--data DIR] [--out DIR]   (standard library only)

Terrain samples in world.json and nav.bin, the nodes of the graph, the foot of every house on changed ground, and footpaths that become steps. Nothing else is touched, and a second run
changes nothing. A sample that somebody else has moved since the plan was made is left alone and counted; when there are more than a few, make the plan
again. Run it after tools/build_world.py and after the ground patches of the landmarks,
and run tools/patch_campus_floors.py after it, which measures the roofs of the university from this ground. To make a new plan, for example when a landmark has been added:
    python3 tools/terrain/apply.py --undo && node tools/terrain/pins.mjs && python tools/terrain/plan.py --ease=-4_1,-4_2,-4_3
    python3 tools/terrain/apply.py && python3 tools/patch_campus_floors.py
--undo puts the old heights back; flights of steps stay."""
import argparse
import json
import math
import os
import struct
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE.parents[1] / "public/data"
DRIVE, WALK, CROSSING, STAIRS = 1, 2, 4, 8


def replace(path, data):
    part = path.with_name(path.name + ".part")
    part.write_bytes(data)
    os.replace(part, path)


def inside(x, z, ring):
    c = False
    for (ax, az), (bx, bz) in zip(ring, ring[1:] + ring[:1]):
        if (az > z) != (bz > z) and x < (bx - ax) * (z - az) / (bz - az) + ax:
            c = not c
    return c


def patch(world, raw, spec):
    t = world["terrain"]
    h, x0, z0, step, nx, nz = t["h"], t["x0"], t["z0"], t["step"], t["nx"], t["nz"]
    if (spec["nx"], spec["nz"]) != (nx, nz):
        raise SystemExit("slopes.json was made for another map")
    out = bytearray(raw)
    u = struct.unpack_from("<12I", out, 0)
    nodes, edges, walls = u[2], u[3], u[4]
    at_walls = 24 + nodes * 8 + edges * 8
    at_terrain = at_walls + walls * 6 + u[8] * u[9] + 1 + u[5]
    if (u[6], u[7]) != (nx, nz) or max(abs(a - b) for a, b in zip(struct.unpack_from(f"<{nx * nz}f", out, at_terrain * 4), h)) > 0.006:
        raise SystemExit("nav.bin and world.json do not belong together")
    old, touched, foreign = list(h), set(), 0
    for first, before, after in spec["runs"]:
        for k, (a, b) in enumerate(zip(before, after), first):
            if abs(h[k] - b / 1000) < 0.0006:
                continue
            if abs(h[k] - a / 1000) > 0.0065:
                foreign += 1
                continue
            h[k] = b / 1000
            touched.add(k)
            struct.pack_into("<f", out, (at_terrain + k) * 4, h[k])

    def cell(x, z):
        gx, gz = (x - x0) / step, (z - z0) / step
        i, j = min(max(int(gx), 0), nx - 2), min(max(int(gz), 0), nz - 2)
        return j * nx + i, gx - i, gz - j

    def lie(g, x, z):
        k, p, q = cell(x, z)
        a, b, c, d = g[k], g[k + 1], g[k + nx], g[k + nx + 1]
        return a + (b - a) * p + (c - a) * q if p + q <= 1 else d + (c - d) * (1 - p) + (b - d) * (1 - q)

    def moved(x, z):
        k = cell(x, z)[0]
        return k in touched or k + 1 in touched or k + nx in touched or k + nx + 1 in touched

    lifted = 0
    for k in range(nodes):
        x, y, z = struct.unpack_from("<3f", out, (24 + k * 8) * 4)
        if moved(x, z):
            struct.pack_into("<f", out, (24 + k * 8 + 1) * 4, lie(h, x, z))
            lifted += 1
    flights = stairs(world, out, spec.get("steps", []), nodes, edges)
    low = {}
    for b in world["buildings"]:
        ring = b["ring"]
        xs, zs = [p[0] for p in ring], [p[1] for p in ring]
        i0, i1, j0, j1 = int((min(xs) - x0) / step), int((max(xs) - x0) / step) + 1, int((min(zs) - z0) / step), int((max(zs) - z0) / step) + 1
        if not any(j * nx + i in touched for j in range(j0, j1 + 1) for i in range(i0, i1 + 1)):
            continue
        pts = []
        for p, q in zip(ring, ring[1:] + ring[:1]):
            n = max(1, math.ceil(math.dist(p, q) / 2))
            pts += [(p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n) for k in range(n)]
        for j in range(math.ceil((min(zs) - z0) / step), int((max(zs) - z0) / step) + 1):
            pts += [p for i in range(math.ceil((min(xs) - x0) / step), int((max(xs) - x0) / step) + 1) if inside(*(p := (x0 + i * step, z0 + j * step)), ring)]
        ys, was = [lie(h, *p) for p in pts], [lie(old, *p) for p in pts]
        # The foot moves with the ground; what another patch has decided about it stays in. The roof only gives way when the ground comes too close:
        # a house does not sink with the pavement in front of it.
        b["baseY"], b["topGroundY"] = round(b["baseY"] + min(ys) - min(was), 2), round(b["topGroundY"] + max(ys) - max(was), 2)
        b["roofY"] = max(b["roofY"], round(b["topGroundY"] + 2.6, 2))
        for r in [ring, *b["holes"]]:
            for p, q in zip(r, r[1:] + r[:1]):
                low[tuple(round(v, 1) for v in (*p, *q))] = low[tuple(round(v, 1) for v in (*q, *p))] = b["baseY"], b["roofY"]
    feet = 0
    for w in range(walls):
        o = (at_walls + w * 6) * 4
        y = low.get(tuple(round(v, 1) for v in struct.unpack_from("<4f", out, o)))
        if y is not None:
            struct.pack_into("<2f", out, o + 16, *y)
            feet += 1
    return bytes(out), dict(samples=len(touched), moved_by_others=foreign, nodes=lifted, walls=feet, steps=flights, largest=round(max((abs(a - b) for a, b in zip(old, h)), default=0), 2))


def stairs(world, out, spec, nodes, edges):
    """Cuts footpaths where a piece becomes a flight of steps. New pieces go to the end of the list, so every index in nav.bin stays right."""
    roads, index, made = world["roads"], {r["id"]: k for k, r in enumerate(world["roads"])}, []
    for q in spec:
        if q["id"] in index:
            continue
        old = roads[index[q["road"]]] if q["road"] in index else None
        if old is None or old["kind"] == "steps":
            continue
        index[q["id"]] = len(roads)
        roads.append({**old, "id": q["id"], "kind": "steps", "pts": q["steps"]})
        made.append(q)
        for name, pts in q.get("rest", []):
            if name in index:
                roads[index[name]]["pts"] = pts
            else:
                index[name] = len(roads)
                roads.append({**old, "id": name, "pts": pts})
        if "rest" in q and all(name != q["road"] for name, _ in q["rest"]):     # steps from end to end: the path itself becomes the last flight
            roads[index[q["road"]]].update(kind="steps", pts=q["steps"])
            roads.pop(index.pop(q["id"]))
            index[q["id"]] = index[q["road"]]
    if made:
        flights = [(index[q["id"]], a, b) for q in made for a, b in zip(q["steps"], q["steps"][1:])]
        for e in range(edges):
            o = (24 + nodes * 8 + e * 8) * 4
            a, b = struct.unpack_from("<2I", out, o)
            flags, = struct.unpack_from("<I", out, o + 20)
            if flags & (DRIVE | CROSSING) or not flags & WALK:
                continue
            (ax, _, az), (bx, _, bz) = (struct.unpack_from("<3f", out, (24 + k * 8) * 4) for k in (a, b))
            hit = [next((k for k, p, r in flights if beside((ax + (bx - ax) * u, az + (bz - az) * u), p, r) < 0.4), None) for u in (0.1, 0.3, 0.5, 0.7, 0.9)]
            on = [k for k in hit if k is not None]
            if len(on) >= 3:
                struct.pack_into("<I", out, o + 20, flags | STAIRS)
                struct.pack_into("<I", out, o + 28, on[len(on) // 2])
    return len(made)


def beside(p, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]
    u = min(1, max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / max(dx * dx + dz * dz, 1e-9)))
    return math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dz)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--check", action="store_true", help="report only; fails when the map does not hold the plan yet")
    p.add_argument("--undo", action="store_true", help="put the heights before the plan back")
    p.add_argument("--data", type=Path, default=DATA)
    p.add_argument("--plan", type=Path, default=HERE / "slopes.json")
    p.add_argument("--out", type=Path)
    o = p.parse_args()
    text, nav = (o.data / "world.json").read_text(), (o.data / "nav.bin").read_bytes()
    world = json.loads(text)
    spec = json.loads(o.plan.read_text())
    if o.undo:
        spec = {**spec, "runs": [[k, after, before] for k, before, after in spec["runs"]], "steps": []}
    new_nav, note = patch(world, nav, spec)
    print(note)
    if o.check:
        raise SystemExit(1 if note["samples"] or note["steps"] or note["moved_by_others"] else 0)
    out = o.out or o.data
    out.mkdir(parents=True, exist_ok=True)
    replace(out / "nav.bin", new_nav)
    replace(out / "world.json", json.dumps(world, ensure_ascii=False, separators=(",", ":")).encode())


if __name__ == "__main__":
    main()

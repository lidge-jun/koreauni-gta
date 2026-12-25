"""Which samples of the terrain are held, from pins.json (written by pins.mjs).

Fixed samples do not move at all: under a model and along its edge, before its doors, around openings, and wherever a ground patch has set the height.
Stiff ones, at the steps the city builds before a hall, may give way by some centimetres where a pavement would otherwise break off."""
import numpy as np

from ground import to_ring


def held(t, pins):
    """Two masks: fixed, and fixed or stiff."""
    if (pins["nx"], pins["nz"]) != (t.nx, t.nz):
        raise SystemExit("pins.json was made for another map: run node tools/terrain/pins.mjs")
    x, z = t.grid()
    fixed, stiff = np.zeros(t.nx * t.nz, bool), np.zeros(t.nx * t.nz, bool)
    for a in pins["areas"]:
        xs, zs, m = [p[0] for p in a["ring"]], [p[1] for p in a["ring"]], a["margin"]
        k = np.flatnonzero((x >= min(xs) - m) & (x <= max(xs) + m) & (z >= min(zs) - m) & (z <= max(zs) + m) & ~fixed)
        mask = stiff if a["why"] == "porch" else fixed
        mask[k] |= to_ring(x[k], z[k], a["ring"]) <= m
    for list_ in pins["samples"].values():
        fixed[list_] = True
    return fixed, stiff | fixed

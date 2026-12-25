"""Shape check without a browser or graphics card: draws a model from a photograph's camera with plain shading.
python preview.py <place> <level> <out.png> eye look fov [size]  (eye and look as x,y,z in the frame of the model)"""
import importlib
import sys
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[2] / "assets-src/campus"
sys.path[:0] = [str(ROOT / "kit"), str(ROOT / "textures"), str(ROOT)]
from dims import Dims  # noqa: E402

TONE = {"dressed": 1.0, "carved": 1.0, "reveal": 1.0, "ashlar": .74, "broken": .74, "gate": .25, "iron": .15, "sash": .1, "wood": .12, "glass": .3, "slate": .4, "kerb": .8, "paving": .8}


def draw(mesh, eye, look, fov, size):
    w, h = size
    P = np.concatenate([c[0] for v in mesh.slots.values() for c in v]).astype(float)
    tone = np.concatenate([np.full(len(c[0]), TONE.get(k.split("/")[-1].split("@")[0], .6)) for k, v in mesh.slots.items() for c in v])
    eye, look = np.array(eye, float), np.array(look, float)
    f = look - eye
    f /= np.linalg.norm(f)
    r = np.cross(f, (0, 1, 0))
    r /= np.linalg.norm(r)
    up = np.cross(r, f)
    n = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    front = ((P.mean(1) - eye) * n).sum(1) < 0
    sun = np.array([.5, .62, .6]) / np.linalg.norm([.5, .62, .6])
    light = (.42 + .2 * n[:, 1] + .55 * np.maximum(n @ sun, 0)) * tone
    q = P - eye
    k = h / 2 / np.tan(np.radians(fov) / 2)
    z = q @ f
    ok = front & (z.min(1) > .2)
    x, y = w / 2 + k * (q @ r) / np.maximum(z, .01), h / 2 - k * (q @ up) / np.maximum(z, .01)
    img, deep = np.full((h, w), .86), np.full((h, w), np.inf)
    for i in np.flatnonzero(ok):
        X, Y, Z = x[i], y[i], 1 / z[i]
        x0, x1, y0, y1 = max(int(X.min()), 0), min(int(X.max()) + 2, w), max(int(Y.min()), 0), min(int(Y.max()) + 2, h)
        if x0 >= x1 or y0 >= y1:
            continue
        area = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0])
        if abs(area) < 1e-9:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5)
        a = ((X[1] - gx) * (Y[2] - gy) - (X[2] - gx) * (Y[1] - gy)) / area
        b = ((X[2] - gx) * (Y[0] - gy) - (X[0] - gx) * (Y[2] - gy)) / area
        c = 1 - a - b
        t = 1 / np.maximum(a * Z[0] + b * Z[1] + c * Z[2], 1e-9)
        s = (a >= 0) & (b >= 0) & (c >= 0) & (t < deep[y0:y1, x0:x1])
        deep[y0:y1, x0:x1][s] = t[s]
        img[y0:y1, x0:x1][s] = light[i]
    return (np.clip(img, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)


if __name__ == "__main__":
    place, level, out, eye, look, fov, *size = sys.argv[1:]
    parts = importlib.import_module("places." + place).build(Dims(place))
    mesh = parts["lod" + level]
    print(place, "lod" + level, sum(mesh.count().values()), "triangles")
    v = lambda s: [float(q) for q in s.split(",")]  # noqa: E731
    cv2.imwrite(out, draw(mesh, v(eye), v(look), float(fov), tuple(int(q) for q in size[0].split("x")) if size else (1000, 700)))

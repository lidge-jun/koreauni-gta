"""Lays the main hall over its measured elevations: drawing in grey, edges of the model in red.
python overlay_sheets.py [front|rear|side ...]   writes tmp/campus/sheet_<name>.png and close views of named parts"""
import runpy
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

names = sys.argv[1:] or ["front", "rear", "side"]
sys.argv = sys.argv[:1]
from preview import ROOT, Dims, draw  # noqa: E402
from places.main_hall import build  # noqa: E402

OUT, DPI = Path.home() / "koreauni-gta/tmp/campus", 400
take = runpy.run_path(str(ROOT / "dims/take_main_hall.py"))
mesh = build(Dims("main_hall"))["lod0"]
MID, K = take["MID"], DPI / 72
# sheet, page, position in the model of u = 0 on the sheet, direction of u, direction the camera looks from
VIEWS = {"front": ("front", 253, (-MID, 0), (0, 0, 1)), "rear": ("rear", 255, (MID, 0), (0, 0, -1)), "side": ("side", 270, (0, 0), (1, 0, 0))}
# close views: metres on the sheet, u0 v0 u1 v1
PARTS = {"front": {"door": (28.5, -.2, 40.5, 6.6), "tower": (28.5, 12, 40.5, 24), "end": (-1, 0, 11.5, 14), "wing": (10, 1, 30, 18)}, "rear": {"door": (28.5, -.2, 40.5, 6.6), "tower": (28.5, 5, 40.5, 24), "end": (-1, 0, 11.5, 20)},
         "side": {"door": (11, 0, 18, 6), "wall": (-1, 0, 21, 20)}}
for name in names:
    key, page, (at, _), way = VIEWS[name]
    s = take[key]
    pdf = OUT / "cmp" / ("sheet_" + name)
    subprocess.run(["pdftoppm", "-r", str(DPI), "-f", str(page), "-l", str(page), "-png", "-singlefile", take["PDF"], str(pdf)], check=True)
    sheet = cv2.imread(str(pdf) + ".png")
    u0, v0, u1, v1 = (-1.5, -.3, 70.5, 25) if name != "side" else (-1.5, -.3, 21.5, 25)
    per = K / s.scale  # pixels of the sheet for a metre
    px = lambda u, v: ((u / s.scale + s.u0) * K, -(v / s.scale + s.v0) * K)  # noqa: E731
    (a, b), (c, e) = px(u0, v1), px(u1, v0)
    w, h = round(c - a), round(e - b)
    mu, mv = (u0 + u1) / 2, (v0 + v1) / 2
    far = 4e6  # far enough for a true elevation: at 4 km the rear walls came out 0.1 m aside
    look = np.array({"front": (at + mu, mv, 0), "rear": (at - mu, mv, 0), "side": (0, mv, -mu)}[name], float)
    eye = look + np.array(way, float) * far
    view = draw(mesh, eye, look, np.degrees(2 * np.arctan(h / 2 / per / far)), (w, h))
    edge = cv2.Canny(view, 25, 80) > 0
    part = cv2.addWeighted(sheet[round(b):round(b) + h, round(a):round(a) + w], .45, np.full((h, w, 3), 255, np.uint8), .55, 0)
    part[edge] = (0, 0, 255)
    cv2.imwrite(str(OUT / f"sheet_{name}.png"), part)
    for q, (p0, q0, p1, q1) in PARTS[name].items():
        cut = part[round((v1 - q1) * per):round((v1 - q0) * per), round((p0 - u0) * per):round((p1 - u0) * per)]
        k = 1100 / max(cut.shape[:2])
        cv2.imwrite(str(OUT / f"sheet_{name}_{q}.jpg"), cv2.resize(cut, None, fx=k, fy=k, interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC))
    print(name, w, h, "pixels per metre", round(per, 1))

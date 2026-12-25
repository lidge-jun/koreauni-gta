"""Lays the outline of the gate over its photograph, from the camera solved in refs-s1/main-gate/cameras.json."""
import json
import math
import sys
from pathlib import Path

import cv2
import numpy as np

sys.argv = sys.argv[:1]
from preview import Dims, draw  # noqa: E402
from places.main_gate import build  # noqa: E402

REFS, OUT = Path.home() / "koreauni-gta/refs-s1/main-gate", Path.home() / "koreauni-gta/tmp/campus"
c = json.loads((REFS / "cameras.json").read_text())[0]
d = Dims("main_gate")
photo = cv2.imread(str(REFS / "photos" / c["photo"]))
# take out the lean described in take_main_gate.py
lean = (984.9 - 977.8) / 500
photo = cv2.warpAffine(photo, np.float32([[1, lean, -lean * 960], [0, 1, 0]]), (photo.shape[1], photo.shape[0]), borderMode=cv2.BORDER_REPLICATE)
# The solved position puts the whole gate 0.5 m to the right of the picture. Both big towers show the same width, so the camera looks
# straight at the gate; its place follows from the plinths, whose middle lies at 978 and whose centres are 790.3 pixels apart.
scale = 790.3 / 2 / d("gate.big_u")
# its height follows from the foot of the big plinths, at 973 in the picture
eye = ((c["principal_point_px"][0] - 978) / scale, (973 - c["principal_point_px"][1]) / scale, c["f_px"] / scale)
look = (eye[0], eye[1], 0)
w, h = c["image_size"]
half = c["principal_point_px"][1]
view = draw(build(d)["lod0"], eye, look, math.degrees(2 * math.atan(half / c["f_px"])), (w, round(half * 2)))[:h]
edge = cv2.dilate(cv2.Canny(view, 40, 120), np.ones((2, 2)))
mix = photo.copy()
mix[edge > 0] = (0, 0, 255)
cv2.imwrite(str(OUT / "gate_over.jpg"), mix[380:1010, 180:1580])
cv2.imwrite(str(OUT / "gate_view.jpg"), view[380:1010, 180:1580])
print("eye in the frame of the gate", np.round(eye, 2))
# corners read off the photograph by eye on the right half, which was not used to take the dimensions
f, cx, cy = c["f_px"], c["principal_point_px"][0], half
at = lambda x, z, y: (cx + f * (x - eye[0]) / (eye[2] + y), cy - f * (z - eye[1]) / (eye[2] + y))  # noqa: E731
b, sm = d("gate.big_u"), d("gate.small_u")
bp, sp, bh, sh = d("big.plinth"), d("small.plinth"), d("big.head"), d("small.head")
upright = lambda x, y: x - lean * (960 - y)  # noqa: E731
for name, got, seen in (("big plinth, left edge", at(b - bp[1], 0, bp[0])[0], 1304.3), ("big plinth, right edge", at(b + bp[1], 0, bp[0])[0], 1441.7), ("small plinth, left edge", at(sm - sp[1], 0, sp[0])[0], 1641.3),
                        ("small plinth, right edge", at(sm + sp[1], 0, sp[0])[0], 1747), ("big head, left edge", at(b - bh[1], 0, bh[0])[0], upright(1318.7, 450)), ("big head, right edge", at(b + bh[1], 0, bh[0])[0], upright(1405, 450)),
                        ("small head, left edge", at(sm - sh[1], 0, sh[0])[0], upright(1650, 560)), ("small head, right edge", at(sm + sh[1], 0, sh[0])[0], upright(1710, 560))):
    print(f"{name:32s} model {got:7.1f} photo {seen:7.1f} difference {(got - seen) / scale:+.2f} m")
for name, got, seen in (("top of the big tower", at(0, bh[-1], bh[0])[1], 429), ("top of the small tower", at(0, sh[-1], sh[0])[1], 545), ("top of the arch wall", at(0, d("arch.wall_top"), d("arch.front"))[1], 619),
                        ("top of the plinth", at(0, bp[-1], 0)[1], 927)):
    print(f"{name:32s} model {got:7.1f} photo {seen:7.1f} difference {(seen - got) / scale:+.2f} m")

"""Light of the landmark rooms, path traced with Blender Cycles on an RTX card (OptiX) and cleaned with Open Image Denoise.

The builders under assets-src/landmarks stay the only source of geometry, lamps and light map layout. This script runs them in a scratch copy with
their own small ray tracers taken out, keeps the scene they would have traced, and hands exactly that scene to Cycles. Models, light map
coordinates, picture sizes, channels and ranges stay as they are. Only the light map pictures and their manifest entries are written.

  uv run --python 3.11 --with numpy --with pillow --with scipy --with shapely --with mapbox_earcut --with embreex tools/bake_interiors_optix.py scene <place...>
  blender -b --factory-startup -P tools/bake_interiors_optix.py -- bake <folder> <place...> [--samples 2048] [--threads 8]      (on the machine with the card)
  blender -b --factory-startup -P tools/bake_interiors_optix.py -- clean <folder> <place...>                      (same machine, card not needed)
  uv run ... tools/bake_interiors_optix.py pack <place...> [--dry]

scene writes <work>/<place>.npz and stops unless the rebuilt interior.glb equals the shipped one byte for byte. bake adds <place>.raw.npz,
with at least --samples and up to 32768 samples a texel, clean makes <place>.light.npz of it. pack brings each kind of light to the average of the shipped picture, stores the pictures and updates the manifest. Work folder: $OPTIX_WORK.
science_plaza was modelled on the map from before its own ground was cut: git show 6739a32^:public/data/world.json > old.json, then scene with
PLAZA_WORLD=old.json.
"""
import io
import json
import math
import os
import struct
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
WORK = Path(os.environ.get("OPTIX_WORK", Path.home() / ".cache/koreauni-gta/scratch/optix"))
LAND = "public/assets/landmarks/"
# place: builder, its arguments, folder of the pictures, folder of the manifest
PLACES = {
    **{n: ("js", "sk_samsung", [n], "sk_samsung/" + n, "sk_samsung") for n in ("sk_future", "samsung_centennial")},
    **{n: ("js", "biz_inchon", [n], "biz_inchon/" + n, "biz_inchon") for n in ("business_main", "hyundai_motor", "inchon_hall")},
    "haesong": ("js", "campus_gates", ["haesong"], "campus_gates/haesong", "campus_gates"),
    "piville": ("js", "piville", [], "piville", "piville"),
    "humanities_hall": ("js", "humanities_hall", [], "humanities_hall", "humanities_hall"),
    **{n: ("media", "media_jeonggyeong", [n], "media_jeonggyeong/" + n, "media_jeonggyeong") for n in ("media_hall", "jeonggyeong")},
    **{n: ("posco", "posco_lib", [n, "--light"], "posco_lib/" + n, "posco_lib") for n in ("lg_posco", "central_library")},
    **{n: ("kit", "hana_sci", ["--only", n], "hana_sci/" + n, "hana_sci") for n in ("hana_square", "science_library")},
    "science_plaza": ("kit", "science_plaza", [], "science_plaza", "science_plaza"),
    **{n: ("kit", "anam_interiors", ["--only", n], "anam_interiors/" + n, "anam_interiors") for n in ("student_union", "memorial_418", "anam_station", "shop_cu", "shop_waffle", "shop_bunsik")},
}
# The commit whose pictures set the brightness and hold the reflections. It is fixed, so that packing twice gives the same result.
BEFORE = "5c1db0e"
# How each family stores light: range of a full texel for each kind, and the quality its builder packs with (None: without loss).
STORE = {
    "js": dict(range=dict(day=4.0, lamp=4.0), quality=dict(sk_samsung=94, piville=94, campus_gates=94, biz_inchon=93, humanities_hall=93)),
    "media": dict(range=dict(day=1.2, lamp=1.2), quality=dict(media_jeonggyeong=92)),
    "posco": dict(range=dict(day=4.0, lamp=4.0), quality=dict(posco_lib=90)),
    "kit": dict(range=dict(day=1.0, lamp=1.6, open=1.0), quality=dict(hana_sci=93, anam_interiors=90, science_plaza=None)),
}
SKY = {"kit": dict(up=(1, 1, 1), haze=(1, 1, 1), down=(.22, .22, .22)), "media": dict(up=(.62, .78, 1.05), haze=(1, 1, 1.05), down=(.20, .19, .17))}


# ------------------------------------------------------------------ scene
def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def feet(P, atlas, y, x, rect, shape):
    """Half the way to the next texel along both directions of the picture. Texels at the rim of a face keep to their point."""
    at = np.full(shape, -1, np.int64)
    at[atlas, y, x] = np.arange(len(P))
    out = []
    for dy, dx in ((0, 1), (1, 0)):
        after, before = (at[atlas, np.clip(y + s * dy, 0, shape[1] - 1), np.clip(x + s * dx, 0, shape[2] - 1)] for s in (1, -1))
        good = [(q >= 0) & (rect[q] == rect) & (q != np.arange(len(P))) for q in (after, before)]
        step = np.where((good[0] & good[1])[:, None], (P[after] - P[before]) * .25, 0)
        out.append(step.astype("f4"))
    return out


def save(place, tri, albedo, group, groups, lights, P, N, atlas, y, x, rects, shape, passes, **extra):
    """rects: atlas, x, y, w, h of every face in the picture. groups: emission and behaviour of the surfaces."""
    label = np.full(shape, -1, np.int32)
    for i, (a, rx, ry, w, h) in enumerate(rects):
        label[a, ry:ry + h, rx:rx + w] = i
    rect = label[atlas, y, x]
    assert (rect >= 0).all(), "a texel lies outside every face"
    U, V = feet(P, atlas, y, x, rect, shape)
    WORK.mkdir(parents=True, exist_ok=True)
    np.savez(WORK / f"{place}.npz", tri=np.asarray(tri, "f4").reshape(-1, 3, 3), albedo=np.asarray(albedo, "f4"), group=np.asarray(group, "i4"), P=np.asarray(P, "f4"), N=unit(np.asarray(N, "f4")), U=U, V=V, atlas=np.asarray(atlas, "u1"), y=np.asarray(y, "i4"),
             x=np.asarray(x, "i4"), rect=rect, rects=np.asarray(rects, "i4"), meta=json.dumps(dict(groups=groups, lights=lights, shape=list(shape), passes=passes)), **extra)
    print(f"{place}: {len(tri)} triangles, {len(lights)} lamps, {len(P)} texels, {len(rects)} faces, picture {shape}", flush=True)


def surface(emit=(0, 0, 0), kind="", both=False, shine_both=False, ghost=False):
    """both: the back is lit too. ghost: lets the light of lamps pass."""
    return dict(emit=[float(v) for v in emit], kind=kind, both=bool(both), shine_both=bool(shine_both), ghost=bool(ghost))


JS_DUMP = """
  { const dir = process.env.OPTIX_DUMP, put = (n, a) => __write(dir + '/' + n, Buffer.from(a.buffer, a.byteOffset, a.byteLength)), rows = H + probes.length * PROBE_H;
    put('tri.f4', tri); put('meta.u4', meta); put('albedo.f4', albedo); put('points.f4', new Float32Array(pts)); put('where.u4', Uint32Array.from(where)); put('rects.u4', Uint32Array.from(lay.items.flatMap((c) => [0, c.x, c.y, c.w, c.h])));
    __write(dir + '/meta.json', JSON.stringify({ width, rows, lightHeight: H, lights: model.lights.map((l) => ({ o: l.o, a: l.a, b: l.b, kind: l.kind, colour: l.colour, power: l.power * GAIN[l.kind] })) }));
    for (const p of model.patches) { p.uv1 = p.uv1Raw.map(([x, y]) => [x / width, y / rows]); delete p.uv1Raw; }
    return { width, height: rows, lightHeight: H, lamp: Buffer.alloc(width * rows * 3), day: Buffer.alloc(width * rows * 3), texels: where.length }; }
"""


def swap(path, old, new):
    text = path.read_text()
    assert text.count(old) == 1, f"{path} no longer holds the line this script hooks into"
    path.write_text(text.replace(old, new))


def scene_js(place, lane, args, copy):
    dump = WORK / (place + ".dump")
    dump.mkdir(parents=True, exist_ok=True)
    (dump / "soft.json").unlink(missing_ok=True)
    subprocess.run(["node", f"assets-src/landmarks/{lane}/build.mjs", *args], cwd=copy, check=True, env={**os.environ, "OPTIX_DUMP": str(dump)}, stdout=subprocess.DEVNULL)
    read = lambda n, t: np.fromfile(dump / n, t)
    m, tri = json.loads((dump / "meta.json").read_text()), read("tri.f4", "f4").reshape(-1, 3, 3)
    patch, flag = read("meta.u4", "u4").reshape(-1, 2).T
    pts, where = read("points.f4", "f4").reshape(-1, 6), read("where.u4", "u4").astype(np.int64)
    lights = []
    for q in m["lights"]:
        o, a, b = (np.array(q[k], float) for k in "oab")
        n = unit(np.cross(a, b))
        # The builders ignore what lies within 3 cm of a lamp, so it is moved out of its housing by as much.
        lights.append(dict(kind=q["kind"], shape="rect", at=(o + (a + b) / 2 + n * .031).tolist(), a=a.tolist(), b=b.tolist(), light=(np.array([1, 1, 1] if q["kind"] == "day" else q["colour"], float) * q["power"]).tolist()))
    soft = json.loads((dump / "soft.json").read_text()) if (dump / "soft.json").exists() else dict(px=[], key=[], share=[])
    save(place, tri, read("albedo.f4", "f4").reshape(-1, 3)[patch], flag, [surface(ghost=f & 1, both=f & 2) for f in range(4)], lights, pts[:, :3], pts[:, 3:], np.zeros(len(pts), int), where // m["width"], where % m["width"],
         read("rects.u4", "u4").reshape(-1, 5).astype(int), (1, m["lightHeight"], m["width"]), [dict(name="day"), dict(name="lamp")], rows=m["rows"], **{"soft_" + k: np.array(v) for k, v in soft.items()})


class Done(Exception):
    pass


def run_builder(copy, lane, args):
    """Runs a build.py as if from the command line."""
    import runpy
    old, sys.argv = sys.argv, ["build.py", *args]
    try:
        runpy.run_path(str(copy / f"assets-src/landmarks/{lane}/build.py"), run_name="__main__")
    except Done:
        pass
    finally:
        sys.argv = old


def scene_kit(place, lane, args, copy):
    """Family of hana_sci: the scene file for bake.cpp holds everything."""
    if place == "science_plaza" and os.environ.get("PLAZA_WORLD"):
        args = [*args, "--world", os.environ["PLAZA_WORLD"]]  # the map before the plaza was cut into it
    real, got = subprocess.run, []

    def run(cmd, **kw):
        if "-std=c++20" in map(str, cmd):
            return Path(str(cmd[-1])).touch()
        raw = Path(cmd[1]).read_bytes()
        nt, nl, nc, na = struct.unpack("<4i", raw[:16])
        sizes = struct.unpack(f"<{na}i", raw[16:16 + 4 * na])
        np.zeros(sum(s * s * 3 for s in sizes), "f4").tofile(cmd[2])
        got.append((raw[16 + 4 * na:], nt, nl, nc, sizes))
        return subprocess.CompletedProcess(cmd, 0, stdout="", stderr="")

    subprocess.run = run
    os.environ.update({k: str(WORK / "builder") for k in ("HANA_SCI_WORK", "ANAM_WORK", "SCIENCE_PLAZA_WORK")})
    try:
        run_builder(copy, lane, args)
    finally:
        subprocess.run = real
    raw, nt, nl, nc, sizes = got[0]
    T = np.frombuffer(raw, "<f4", nt * 12).reshape(-1, 12)
    lamps = np.frombuffer(raw, "<f4", nl * 7, nt * 48).reshape(-1, 7)
    charts = np.frombuffer(raw, np.dtype([("f", "<f4", 15), ("i", "<i4", 5)]), nc, nt * 48 + nl * 28)
    P, N, A, Y, X, rects = [], [], [], [], [], []
    for f, (w, h, x, y, a) in zip(charts["f"].astype(float), charts["i"]):
        o, u, v, n, far = f.reshape(5, 3)
        i, j = np.meshgrid(np.arange(w), np.arange(h))
        if w == 1:
            p = o[None]
        else:
            ea, eb = (min(.45, .012 / np.linalg.norm(q)) for q in (u, v))
            s, t = np.clip(i.ravel() / (w - 1), ea, 1 - ea)[:, None], np.clip(j.ravel() / (h - 1), eb, 1 - eb)[:, None]
            p = o + u * s + v * t + (far - o - u - v) * np.minimum(s, t)
        P.append(p + n * .004), N.append(np.broadcast_to(n, p.shape)), A.append(np.full(len(p), a)), Y.append(y + j.ravel()), X.append(x + i.ravel()), rects.append((a, x, y, w, h))
    # both sides, then the brightness of windows
    glows = sorted(set(T[:, 10].tolist()))
    groups = [surface((g,) * 3, "day" if g else "", both=b) for g in glows for b in (0, 1)]
    group = np.searchsorted(glows, T[:, 10]) * 2 + (T[:, 11] > .5)
    size, lights = .1, []
    for q in lamps:
        n = unit(q[3:6].astype(float))
        a = unit(np.cross(n, (1, 0, 0) if abs(n[0]) < .9 else (0, 0, 1))) * size
        lights.append(dict(kind="lamp", shape="rect", at=(q[:3] + n * .031).tolist(), a=a.tolist(), b=(np.cross(n, a)).tolist(), light=[float(q[6]) / size ** 2] * 3))
    cat = np.concatenate
    save(place, T[:, :9], np.repeat(T[:, 9:10], 3, 1), group, groups, lights, cat(P), cat(N), cat(A), cat(Y), cat(X), rects, (len(sizes), max(sizes), max(sizes)), [dict(name="day", sky=SKY["kit"]), dict(name="lamp"), dict(name="open", sky=dict(up=(1, 1, 1), haze=(1, 1, 1), down=(0, 0, 0)), direct=True)], sizes=np.array(sizes))


def scene_media(place, lane, args, copy):
    """Family of media_jeonggyeong: the scene is taken from the frame of its bake()."""
    real, got = subprocess.run, {}

    def run(cmd, **kw):
        if str(cmd[0]) == "nice":
            got.update(sys._getframe(1).f_locals)
            np.zeros((len(got["P"]), 6), "f4").tofile(cmd[5])
        return subprocess.CompletedProcess(cmd, 0)

    if place == "media_hall" and "getattr(site, 'ground', level)(extra)" in (copy / f"assets-src/landmarks/{lane}/build.py").read_text():
        # Its shipped light was made with level ground around it. The name ground() means its own terrace, which is among the faces already.
        swap(copy / f"assets-src/landmarks/{lane}/build.py", "getattr(site, 'ground', level)(extra)", "level(extra)")
    subprocess.run = run
    try:
        run_builder(copy, lane, args)
    finally:
        subprocess.run = real
    T, Y, X, rects = got["T"], [], [], []
    for (w, h), (x, y), ok in zip(got["boxes"], got["at"], got["on"]):
        j, i = np.nonzero(ok)
        Y.append(y + j), X.append(x + i), rects.append((0, x, y, w, h))
    Y, X = np.concatenate(Y), np.concatenate(X)
    P = got["P"][:len(Y)]
    shine, group = np.unique(T[:, 12:15], axis=0, return_inverse=True)
    save(place, T[:, :9], T[:, 9:12], group.ravel(), [surface(q, "lamp" if q.any() else "", both=True) for q in shine], [], P[:, :3] + P[:, 3:] * .004, P[:, 3:], np.zeros(len(Y), int), Y, X, rects, (1, 1024, 1024), [dict(name="day", sky=SKY["media"]), dict(name="lamp")])


def scene_posco(place, lane, args, copy):
    """Family of posco_lib: its bake() is stopped once the scene is laid out."""
    sys.path.insert(0, str(copy / "assets-src/landmarks/posco_lib/bake"))
    import light
    got, real = {}, light.mp.get_context

    def stop(_):
        got.update(sys._getframe(1).f_locals)
        raise Done

    light.mp.get_context = stop
    try:
        run_builder(copy, lane, args)
    finally:
        light.mp.get_context = real
    g, lights = light._G, []
    T, A, E = g["solid"].reshape(-1, 3, 3), g["A"], g["E"]
    turned = np.einsum("ij,ij->i", np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]), g["TN"]) < 0
    T = np.where(turned[:, None, None], T[:, ::-1], T)
    for p, n, s, c, e in zip(*(g[k] for k in ("LP", "LN", "LS", "LC", "LE"))):
        if n[1] < -.5:
            a, b = np.array([max(e[0], .04), 0, 0]), np.array([0, 0, max(e[2], .04)])
            lights.append(dict(kind="lamp", shape="rect", at=(p - [0, .04, 0]).tolist(), a=a.tolist(), b=b.tolist(), light=(c * s / (a[0] * b[2])).tolist()))
        else:
            lights.append(dict(kind="lamp", shape="ball", at=p.tolist(), light=(c * s * .5).tolist()))
    shine, group = np.unique(E.round(5), axis=0, return_inverse=True)
    pos, w, h = got["charts"]
    size = got["size"]
    rects = [(0, int(x), int(y), min(int(a), size - int(x)), min(int(b), size - int(y))) for (x, y), a, b in zip(pos, w, h)]
    keep = np.zeros((size, size), bool)
    for _, x, y, a, b in rects:
        keep[y:y + b, x:x + a] = True
    y, x = got["y"], got["x"]
    ok = keep[y, x]
    print("texels outside their face", int((~ok).sum()))
    save(place, T, A, group.ravel(), [surface(q, "day" if q.any() else "", shine_both=True) for q in shine], lights, got["p"][ok], got["n"][ok], np.zeros(ok.sum(), int), y[ok], x[ok], rects, (1, size, size), [dict(name="day"), dict(name="lamp")])


def scene(names):
    copy = WORK / "copy"
    WORK.mkdir(parents=True, exist_ok=True)
    subprocess.run(["rsync", "-a", "--delete", "--exclude", ".git", "--exclude", "node_modules", "--exclude", "dist", "--exclude", "out", "--exclude", "target", f"{ROOT}/", f"{copy}/"], check=True)
    baker, sculpt = copy / "assets-src/landmarks/sk_samsung/lib/bake.mjs", copy / "assets-src/landmarks/biz_inchon/sculpt.mjs"
    if not (copy / "node_modules").exists():
        (copy / "node_modules").symlink_to(ROOT / "node_modules")
    swap(baker, "import { fileURLToPath } from 'node:url';", "import { fileURLToPath } from 'node:url';\nimport { writeFileSync as __write } from 'node:fs';")
    swap(baker, "  const data = { bake: true,", JS_DUMP + "  const data = { bake: true,")
    swap(sculpt, "  for (const [px, s, share] of jobs)", "  { const ids = new Map(); for (const [, s] of jobs) if (!ids.has(s)) ids.set(s, ids.size); __write(process.env.OPTIX_DUMP + '/soft.json', JSON.stringify({ px: jobs.map((j) => j[0]), key: jobs.map((j) => ids.get(j[1])), share: jobs.map((j) => j[2]) })); }\n  for (const [px, s, share] of jobs)")
    sculpt.write_text("import { writeFileSync as __write } from 'node:fs';\n" + sculpt.read_text())
    for n in names:
        family, lane, args, folder, _ = PLACES[n]
        if len(names) > 1:  # builders of one lane share module names, so each runs by itself
            subprocess.run([sys.executable, __file__, "_scene", n], check=True)
        else:
            _scene(n)


def _scene(n):
    family, lane, args, folder, _ = PLACES[n]
    copy = WORK / "copy"
    globals()["scene_" + family](n, lane, args, copy)
    for f in ("interior.glb", *(["lod0.glb"] if family == "kit" else [])):
        same = (copy / LAND / folder / f).read_bytes() == (ROOT / LAND / folder / f).read_bytes()
        print(f"  {f} {'equals the shipped model' if same else 'DIFFERS FROM THE SHIPPED MODEL'}", flush=True)
        if not same:
            sys.exit(f"{n}: the builder no longer makes the shipped model, so its light map would not fit")


# ------------------------------------------------------------------ bake, inside Blender
class Oidn:
    """Open Image Denoise as shipped with Blender."""

    def __init__(self):
        import ctypes as c
        import bpy
        self.c, self.l = c, c.CDLL(str(Path(bpy.app.binary_path).parent / "lib/libOpenImageDenoise.so.2"))
        for f in ("oidnNewDevice", "oidnNewFilter"):
            getattr(self.l, f).restype = c.c_void_p
        self.d = c.c_void_p(self.l.oidnNewDevice(1))  # processor: works on ordinary memory
        self.l.oidnSetDeviceInt(self.d, b"numThreads", 8)
        self.l.oidnCommitDevice(self.d)

    def __call__(self, img):
        c, l = self.c, self.l
        src, out = np.ascontiguousarray(img, "f4"), np.zeros_like(img, "f4")
        f = c.c_void_p(l.oidnNewFilter(self.d, b"RT"))
        for name, a in ((b"color", src), (b"output", out)):
            l.oidnSetSharedFilterImage(f, name, a.ctypes.data_as(c.c_void_p), 3, c.c_size_t(a.shape[1]), c.c_size_t(a.shape[0]), c.c_size_t(0), c.c_size_t(0), c.c_size_t(0))
        l.oidnSetFilterBool(f, b"hdr", c.c_bool(True))
        l.oidnCommitFilter(f)
        l.oidnExecuteFilter(f)
        why = c.c_char_p()
        code = l.oidnGetDeviceError(self.d, c.byref(why))
        l.oidnReleaseFilter(f)
        if code:
            raise RuntimeError(f"denoiser: {why.value}")
        return out


def near(good):
    """Indices of the closest good texel for each texel of one face."""
    h, w = good.shape
    j, i = np.meshgrid(np.arange(h), np.arange(w), indexing="ij")
    J, I, ok = np.where(good, j, 0), np.where(good, i, 0), good.copy()
    step = 1 << max(0, int(math.ceil(math.log2(max(h, w)))) - 1) if max(h, w) > 1 else 0
    best = np.where(ok, 0, 1 << 30)
    while step:
        for dy in (-step, 0, step):
            for dx in (-step, 0, step):
                if not (dy or dx):
                    continue
                jj, ii = j + dy, i + dx
                inside = (jj >= 0) & (jj < h) & (ii >= 0) & (ii < w)
                jj, ii = jj.clip(0, h - 1), ii.clip(0, w - 1)
                cj, ci = J[jj, ii], I[jj, ii]
                d = np.where(inside & ok[jj, ii], (cj - j) ** 2 + (ci - i) ** 2, 1 << 30)
                m = d < best
                best[m], J[m], I[m] = d[m], cj[m], ci[m]
        ok = best < (1 << 30)
        step //= 2
    return J, I


def even(img, var, good, reach=(1, 2, 4)):
    """Takes out differences that are no larger than the measured noise. A texel next to a real edge of light only listens to its own side."""
    ring = [(dy, dx, math.exp(-(dy * dy + dx * dx) * .35)) for dy in range(-2, 3) for dx in range(-2, 3) if dy or dx]
    for step in reach:
        pad = 2 * step
        wide = [np.pad(q, ((pad, pad), (pad, pad)) + ((0, 0),) * (q.ndim - 2), "edge") for q in (img, var, good.astype("f4"))]
        total, weight, noise = img * 1.0, np.ones(img.shape[:2], "f4"), var * 1.0
        for dy, dx, near_ in ring:
            q, v, g = (a[pad + dy * step:pad + dy * step + img.shape[0], pad + dx * step:pad + dx * step + img.shape[1]] for a in wide)
            w = near_ * g * np.exp(-((q - img) ** 2 / (4 * (v + var) + 1e-10)).mean(2))
            total += q * w[..., None]
            noise += v * (w * w)[..., None]
            weight += w
        img, var = np.where(good[..., None], total / weight[..., None], img), noise / (weight * weight)[..., None]
    return img


def whole(light, good):
    """Also takes out texels that lie partly inside something: they touch a hidden one and are much darker than the next one on the far side."""
    h, w = good.shape
    if good.all() or min(h, w) < 4:
        return good
    g, v = np.pad(good, 1), np.pad(light, 1)
    here, out = np.s_[1:-1, 1:-1], good.copy()
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        next_, last = (np.s_[1 + s * dy:1 + s * dy + h, 1 + s * dx:1 + s * dx + w] for s in (1, -1))
        inside = np.zeros((h, w), bool)
        inside[max(0, dy):h + min(0, dy), max(0, dx):w + min(0, dx)] = True  # beyond the rim there is nothing, which is not the same as hidden
        out &= ~(good & inside & ~g[last] & g[next_] & (v[here] < .65 * v[next_]))
    return out if out.any() else good


def calm(img, least=.03):
    """Rounds off steps of light below a fixed small amount. They only show on dark ceilings, as teeth along a beam. bake.cpp used the same amount."""
    for step in (1, 2):
        pad = 2 * step
        wide, total, weight = np.pad(img, ((pad, pad), (pad, pad), (0, 0)), "edge"), img * 1.0, np.ones_like(img)
        for dy in range(-2, 3):
            for dx in range(-2, 3):
                if dy or dx:
                    q = wide[pad + dy * step:pad + dy * step + img.shape[0], pad + dx * step:pad + dx * step + img.shape[1]]
                    w = math.exp(-(dy * dy + dx * dx) * .4) * np.exp(-np.abs(q - img) / least)
                    total += q * w
                    weight += w
        img = total / weight
    return img


def tidy(z, value, var, bad, clean, dim=False):
    """Evens out the noise, fills hidden texels from their face, then denoises. Every face stands alone with a wide rim of its own edge, so no light runs between faces."""
    PAD, rects = 12, z["rects"]
    order = np.argsort(z["rect"], kind="stable")
    ends = np.searchsorted(z["rect"][order], np.arange(len(rects) + 1))
    big = [k for k in range(len(rects)) if max(rects[k][3:]) > 1 and ends[k + 1] > ends[k]]
    big.sort(key=lambda k: -rects[k][4])
    width, x, y, row, spots = 3072, 0, 0, 0, {}
    for k in big:
        w, h = rects[k][3] + 2 * PAD, rects[k][4] + 2 * PAD
        if x + w > width:
            x, y, row = 0, y + row, 0
        spots[k] = (x, y)
        x, row = x + w, max(row, h)
    size = (y + row + 1, width)
    board, noise, fine, hole = np.zeros((*size, 3), "f4"), np.zeros((*size, 3), "f4"), np.zeros(size, bool), np.zeros(size, bool)
    out, faces = value.copy(), {}
    for k in big:
        _, rx, ry, w, h = rects[k]
        t = order[ends[k]:ends[k + 1]]
        j, i = z["y"][t] - ry, z["x"][t] - rx
        img, spread, good = np.zeros((h, w, 3), "f4"), np.zeros((h, w, 3), "f4"), np.zeros((h, w), bool)
        good[j, i] = ~bad[t] if (~bad[t]).any() else True
        img[j, i], spread[j, i] = value[t], var[t]
        good = whole(img.mean(2), good)
        # few repeats measure the noise badly, so neighbours measure it together
        g = np.pad(good.astype("f4"), 2)
        s = np.pad(spread * good[..., None], ((2, 2), (2, 2), (0, 0)))
        box = lambda a: sum(a[2 + dy:2 + dy + h, 2 + dx:2 + dx + w] for dy in range(-2, 3) for dx in range(-2, 3))
        spread = box(s) / np.maximum(box(g), 1)[..., None]
        if not good.all():
            J, I = near(good)
            img, spread = img[J, I], spread[J, I]
        bx, by = spots[k]
        at = np.s_[by:by + h + 2 * PAD, bx:bx + w + 2 * PAD]
        rim = ((PAD, PAD), (PAD, PAD))
        board[at], noise[at], fine[at] = np.pad(img, (*rim, (0, 0)), "edge"), np.pad(spread, (*rim, (0, 0)), "edge"), np.pad(good, rim, "edge")
        hole[by + PAD:by + PAD + h, bx + PAD:bx + PAD + w] = ~good
        faces[k] = (t, j, i)
    board = even(board, noise, fine)
    hy, hx = np.nonzero(hole)
    for _ in range(40):  # light flows into the hidden places from all sides
        board[hy, hx] = (board[hy - 1, hx] + board[hy + 1, hx] + board[hy, hx - 1] + board[hy, hx + 1]) / 4
    if dim:
        board = calm(board)
    if clean:
        board = clean(board.astype("f4"))
    for k, (t, j, i) in faces.items():
        bx, by = spots[k]
        out[t] = board[by + PAD + j, bx + PAD + i]
    return np.maximum(out, 0)


def clean_all(folder, names):
    """Needs no card: runs on the processor after the bake."""
    import time
    oidn = Oidn()
    for name in names:
        t0 = time.time()
        z, raw = dict(np.load(f"{folder}/{name}.npz")), dict(np.load(f"{folder}/{name}.raw.npz"))
        kinds = [q["name"] for q in json.loads(str(z["meta"]))["passes"]]
        # The hana_sci family leaves hidden places dark: they lie behind signs and boards, which owe their soft shadow on the wall to them.
        bad = np.zeros_like(raw["bad"]) if "open" in kinds else raw["bad"]
        out = {k: tidy(z, raw[k], raw[k + "_var"], bad, oidn, "open" in kinds) for k in kinds}
        np.savez(f"{folder}/{name}.light.npz", bad=raw["bad"], info=raw["info"], **out, **{k + "_raw": raw[k] for k in kinds})
        print("CLEANED", name, round(time.time() - t0, 1), "s", flush=True)


def bake_all(folder, names, samples, threads=8):
    import time
    import bpy
    for name in names:
        t0 = time.time()
        z = dict(np.load(f"{folder}/{name}.npz"))
        meta = json.loads(str(z["meta"]))
        bpy.ops.wm.read_factory_settings(use_empty=True)
        s = bpy.context.scene
        bpy.ops.preferences.addon_enable(module="cycles")
        s.render.engine = "CYCLES"
        p = bpy.context.preferences.addons["cycles"].preferences
        c = s.cycles
        if not os.environ.get("BAKE_ON_CPU"):  # the processor is for trying things out while the card is taken
            p.compute_device_type = "OPTIX"
            p.get_devices()
            for q in p.devices:
                q.use = q.type == "OPTIX"
            assert any(q.use for q in p.devices), "no OptiX card"
        c.device = "CPU" if os.environ.get("BAKE_ON_CPU") else "GPU"
        c.seed, c.max_bounces, c.diffuse_bounces, c.transparent_max_bounces = 7, 10, 10, 32
        # Cycles would clean the texels in the order they are baked in, which says nothing about their place. tidy() does it face by face.
        c.use_adaptive_sampling, c.use_denoising, c.light_sampling_threshold, c.use_light_tree = False, False, 0, True
        c.sample_clamp_indirect = c.sample_clamp_direct = 0
        s.render.threads_mode, s.render.threads = "FIXED", threads
        s.render.bake.margin = 0
        dials = [occluders(bpy, z, k, g) for k, g in enumerate(meta["groups"]) if (z["group"] == k).any()]
        lamps(bpy, s, meta["lights"])
        sky = world(bpy, s)
        # Faces are a few dozen texels wide, where a denoiser takes grain for a pattern. So every texel is baked several times over: that
        # lowers the noise, and the spread between the repeats tells how much is left. Single texels stand for a whole object and get the most.
        PART, WORKLOAD = 1024, 4 << 20
        alone = z["rects"][z["rect"]][:, 3:].max(1) == 1
        many = min(32, max(2, math.ceil(samples / PART), WORKLOAD // len(alone)))
        full = np.where(alone, 32, many)
        out = {}

        def run(filters, n, reps):
            c.samples = n
            index = np.repeat(np.arange(len(reps)), reps)
            total, square = np.zeros((len(reps), 3)), np.zeros((len(reps), 3))
            step = threads << 18  # a box that lends few threads has little memory to spare as well
            for a in range(0, len(index), step):
                part = index[a:a + step]
                got = catch(bpy, s, z, part, filters).astype(float)
                total += np.stack([np.bincount(part, v, len(reps)) for v in got.T], 1)
                square += np.stack([np.bincount(part, v * v, len(reps)) for v in got.T], 1)
            r = reps[:, None]
            mean = total / r
            return mean.astype("f4"), (np.maximum(square / r - mean ** 2, 0) / np.maximum(r - 1, 1)).astype("f4")

        for dial, _ in dials:
            dial(0, 1)
        sky()
        kinds = {o: o["kind"] for o in s.objects if o.type == "LIGHT"}
        for o in kinds:
            o.hide_render = True
        hidden = run({"DIRECT"}, 64, np.ones(len(full), int))[0].mean(1)
        bad = hidden > .42
        times = {}
        for q in meta["passes"]:
            t = time.time()
            for dial, kind in dials:
                dial(1 if kind == q["name"] else 0, 0)
            for o, kind in kinds.items():
                o.hide_render = kind != q["name"]
            sky(**q.get("sky", {}))
            raw, var = run({"DIRECT"} if q.get("direct") else {"DIRECT", "INDIRECT"}, PART, full)
            assert np.isfinite(raw).all(), "a texel is not a number"
            out[q["name"]], out[q["name"] + "_var"] = raw, var
            times[q["name"]] = round(time.time() - t, 1)
        np.savez(f"{folder}/{name}.raw.npz", bad=bad, info=json.dumps(dict(samples=PART * many, bounces=10, seconds=times, total=round(time.time() - t0, 1))), **out)
        print("BAKED", name, "samples", PART * many, "texels", len(full), "hidden", int(bad.sum()), "seconds", times, "total", round(time.time() - t0, 1), flush=True)


def soup(bpy, name, verts):
    """Mesh of loose triangles."""
    n = len(verts)
    me = bpy.data.meshes.new(name)
    me.vertices.add(n * 3), me.loops.add(n * 3), me.polygons.add(n)
    me.vertices.foreach_set("co", np.ascontiguousarray(verts, "f4").ravel())
    me.loops.foreach_set("vertex_index", np.arange(n * 3, dtype="i4"))
    me.polygons.foreach_set("loop_start", np.arange(0, n * 3, 3, dtype="i4"))
    me.update(calc_edges=True)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def occluders(bpy, z, k, g):
    m = z["group"] == k
    ob = soup(bpy, f"solid{k}", z["tri"][m])
    a = ob.data.attributes.new("alb", "FLOAT_COLOR", "POINT")
    a.data.foreach_set("color", np.repeat(np.concatenate([z["albedo"][m], np.ones((m.sum(), 1), "f4")], 1), 3, 0).astype("f4").ravel())
    mat = bpy.data.materials.new(f"solid{k}")
    mat.use_nodes = True
    t = mat.node_tree
    t.nodes.clear()
    new = lambda kind, **kw: (lambda n: [setattr(n, a, v) for a, v in kw.items()] and n or n)(t.nodes.new(kind))
    geo, path, attr = new("ShaderNodeNewGeometry"), new("ShaderNodeLightPath"), new("ShaderNodeAttribute", attribute_name="alb")

    def calc(op, a, b):
        n = new("ShaderNodeMath", operation=op)
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                t.links.new(v, n.inputs[i])
        return n.outputs[0]

    back = geo.outputs["Backfacing"]
    front = calc("SUBTRACT", 1, back)
    shade, sum_, end = new("ShaderNodeBsdfDiffuse"), new("ShaderNodeAddShader"), new("ShaderNodeOutputMaterial")
    if g["both"]:
        t.links.new(attr.outputs["Color"], shade.inputs["Color"])
    else:
        mul = new("ShaderNodeVectorMath", operation="SCALE")
        t.links.new(attr.outputs["Color"], mul.inputs[0]), t.links.new(front, mul.inputs["Scale"]), t.links.new(mul.outputs[0], shade.inputs["Color"])
    glow, power, spy = new("ShaderNodeEmission"), new("ShaderNodeValue"), new("ShaderNodeValue")
    colour = np.array(g["emit"])
    top = max(colour.max(), 1e-6)
    lit = colour.max() > 0
    glow.inputs["Color"].default_value = (*(colour / top if lit else (1, 1, 1)), 1)
    shine = calc("MULTIPLY", power.outputs[0], calc("MULTIPLY", top if lit else 0, 1 if g["shine_both"] else front))
    seen = calc("MULTIPLY", spy.outputs[0], calc("MULTIPLY", back, calc("LESS_THAN", path.outputs["Ray Length"], 3)))
    t.links.new(calc("ADD", shine, seen), glow.inputs["Strength"])
    t.links.new(shade.outputs[0], sum_.inputs[0]), t.links.new(glow.outputs[0], sum_.inputs[1])
    last = sum_.outputs[0]
    if g["ghost"]:
        mix, clear = new("ShaderNodeMixShader"), new("ShaderNodeBsdfTransparent")
        t.links.new(path.outputs["Is Shadow Ray"], mix.inputs[0]), t.links.new(last, mix.inputs[1]), t.links.new(clear.outputs[0], mix.inputs[2])
        last = mix.outputs[0]
    t.links.new(last, end.inputs[0])
    ob.data.materials.append(mat)

    def dial(shining, spying):
        power.outputs[0].default_value, spy.outputs[0].default_value = shining, spying
        mat.cycles.emission_sampling = "NONE" if not (shining and lit) else "FRONT_BACK" if g["shine_both"] else "FRONT"
    return dial, g["kind"]


def lamps(bpy, s, lights):
    """Lamps are sampled directly and never hit by chance, like in the builders."""
    from mathutils import Matrix
    data = {}
    for q in lights:
        light = np.array(q["light"], float)
        top = float(light.max())
        if top <= 0:
            continue
        if q["shape"] == "rect":
            a, b = np.array(q["a"], float), np.array(q["b"], float)
            la, lb = np.linalg.norm(a), np.linalg.norm(b)
            energy = top * la * lb * math.pi
            key = ("AREA", round(la, 4), round(lb, 4), *np.round(light, 5))
            X, Y = b / lb, a / la
            Y = unit(Y - X * (X @ Y))
            Z = np.cross(X, Y)
            m = Matrix([[*r, v] for r, v in zip(np.stack([X, Y, Z], 1).tolist(), q["at"])] + [[0, 0, 0, 1]])
        else:
            la = lb = .05
            energy = top * math.pi * 4 / 1  # light holds the intensity over the unit sphere, see check()
            key, m = ("POINT", *np.round(light, 5)), Matrix.Translation(q["at"])
        if key not in data:
            d = data[key] = bpy.data.lights.new("lamp", key[0])
            d.energy, d.color = energy, light / top
            if key[0] == "AREA":
                d.shape, d.size, d.size_y = "RECTANGLE", lb, la
            else:
                d.shadow_soft_size = .05
            d.cycles.use_multiple_importance_sampling = False
        o = bpy.data.objects.new("lamp", data[key])
        o.matrix_world = m
        o["kind"] = q["kind"]
        s.collection.objects.link(o)


def world(bpy, s):
    w = s.world = bpy.data.worlds.new("sky")
    w.use_nodes = True
    t = w.node_tree
    t.nodes.clear()
    at, split, bg, end = (t.nodes.new("ShaderNode" + k) for k in ("TexCoord", "SeparateXYZ", "Background", "OutputWorld"))
    t.links.new(at.outputs["Generated"], split.inputs[0]), t.links.new(bg.outputs[0], end.inputs[0])

    def calc(op, a, b):
        n = t.nodes.new("ShaderNodeMath")
        n.operation = op
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                t.links.new(v, n.inputs[i])
        return n.outputs[0]

    def mix(f, a, b):
        n = t.nodes.new("ShaderNodeMix")
        n.data_type = "RGBA"
        t.links.new(f, n.inputs[0])
        for i, v in ((6, a), (7, b)):
            if v is not None:
                t.links.new(v, n.inputs[i])
        return n

    y = split.outputs[1]
    haze = mix(calc("POWER", calc("SUBTRACT", 1, calc("MAXIMUM", y, 0)), 3), None, None)
    both = mix(calc("GREATER_THAN", y, 0), None, haze.outputs[2])
    t.links.new(both.outputs[2], bg.inputs[0])

    def sky(up=(0, 0, 0), haze_=(0, 0, 0), down=(0, 0, 0), **kw):
        haze_ = kw.get("haze", haze_)
        haze.inputs[6].default_value, haze.inputs[7].default_value, both.inputs[6].default_value = (*up, 1), (*haze_, 1), (*down, 1)
        bg.inputs["Strength"].default_value = 1 if max(*up, *down) > 0 else 0
    return sky


def catch(bpy, s, z, index, filters):
    """Light that arrives at the texels: each becomes a small loose triangle at its own place, which nothing else can see."""
    P, N, U, V = (z[k][index] for k in "PNUV")
    # The triangle lies square to the normal of the texel, also where a round body is drawn with flat faces. A texel at the rim of a face
    # has no width along one or both directions and gets a small one, at a right angle to the other.
    U, V = (D - N * (D * N).sum(1)[:, None] for D in (U, V))
    thin = lambda D: np.linalg.norm(D, axis=1)[:, None] < 1e-4
    T = unit(np.cross(N, np.where(np.abs(N[:, :1]) < .9, (1, 0, 0), (0, 1, 0))))
    U = np.where(thin(U), np.where(thin(V), T, unit(np.cross(V, N))) * .0015, U)
    V = np.where(thin(V), unit(np.cross(N, U)) * .0015, V)
    long = np.linalg.norm(U, axis=1) * np.linalg.norm(V, axis=1)
    slanted = np.linalg.norm(np.cross(U, V), axis=1) < .3 * long  # neighbours at the corner of a face can lie almost in one line
    V = np.where(slanted[:, None], unit(np.cross(N, U)) * np.linalg.norm(V, axis=1)[:, None], V)
    assert (np.linalg.norm(np.cross(U, V), axis=1) > .05 * np.linalg.norm(U, axis=1) * np.linalg.norm(V, axis=1)).all(), "a texel has no area"
    turn = ((np.cross(U, V) * N).sum(1) < 0)[:, None]
    U = np.where(turn, -U, U)
    ob = soup(bpy, "texels", np.stack([P - U - V, P + U - V, P + V], 1))
    w = 2048
    h = int(math.ceil(len(index) / w))
    k = np.arange(len(index))
    corner = np.stack([k % w, k // w], 1)[:, None] + np.array([(.02, .02), (.98, .02), (.5, .98)])
    ob.data.uv_layers.new(name="to").data.foreach_set("uv", (corner / (w, h)).astype("f4").ravel())
    img = bpy.data.images.new("light", w, h, float_buffer=True, is_data=True)
    mat = bpy.data.materials.new("white")
    mat.use_nodes = True
    t = mat.node_tree
    t.nodes.clear()
    shade, end, tex = (t.nodes.new("ShaderNode" + q) for q in ("BsdfDiffuse", "OutputMaterial", "TexImage"))
    shade.inputs[0].default_value = (1, 1, 1, 1)
    t.links.new(shade.outputs[0], end.inputs[0])
    tex.image, t.nodes.active = img, tex
    ob.data.materials.append(mat)
    for q in ("diffuse", "glossy", "transmission", "volume_scatter", "shadow"):
        setattr(ob, "visible_" + q, False)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type="DIFFUSE", pass_filter=filters, use_clear=True, margin=0)
    px = np.empty(w * h * 4, "f4")
    img.pixels.foreach_get(px)
    me = ob.data
    bpy.data.objects.remove(ob), bpy.data.meshes.remove(me), bpy.data.images.remove(img), bpy.data.materials.remove(mat)
    return px.reshape(-1, 4)[:len(index), :3]


def check():
    """Compares lamps, sky, bounces and shadow rules with sums done by hand."""
    folder = Path(os.environ.get("TMPDIR", "/tmp")) / f"optix-check-{os.getpid()}"
    folder.mkdir()
    # floor point under a small lamp 2 m above, one under a ball, one beside a wall, all far apart
    at = np.array([[0, 0, 0], [500, 0, 0], [1000, 0, 0], [1500, 0, 0], [2000, 0, 0]], "f4")
    big = lambda x, y: [[x - 90, y, 90], [x + 90, y, 90], [x, y, -200]]
    tri = np.array([big(1000, 1)[::-1], big(1500, 1), big(2000, 1)[::-1]], "f4")  # lit from below, its back, let light through
    size, L = .1, 100.0
    lights = [dict(kind="lamp", shape="rect", at=[x, 2, 0], a=[size, 0, 0], b=[0, 0, size], light=[L] * 3) for x in (0, 2000)] + [dict(kind="lamp", shape="ball", at=[500, 2, 0], light=[1.0] * 3)]
    n = len(at)
    sky = dict(up=(0, 0, 0), haze=(0, 0, 0), down=(.5, .5, .5))
    meta = dict(groups=[surface((.7,) * 3, "day"), surface(both=False), surface(ghost=True)], lights=lights, shape=[1, 1, n], passes=[dict(name="day"), dict(name="lamp"), dict(name="ground", sky=sky)])
    np.savez(folder / "check.npz", tri=tri, albedo=np.full((3, 3), .5, "f4"), group=np.array([0, 1, 2]), P=at, N=np.tile([0, 1, 0], (n, 1)).astype("f4"), U=np.zeros((n, 3), "f4"), V=np.zeros((n, 3), "f4"), atlas=np.zeros(n, "u1"), y=np.zeros(n, "i4"), x=np.arange(n), rect=np.arange(n), rects=np.array([[0, i, 0, 1, 1] for i in range(n)]), meta=json.dumps(meta))
    bake_all(folder, ["check"], 2048)
    r = np.load(folder / "check.raw.npz")
    print("CHECK lamp", r["lamp"][:, 0], "expected", L * size ** 2 / 4 / math.pi, 1 / 4 / math.pi, 0, 0, L * size ** 2 / 4 / math.pi)
    print("CHECK day", r["day"][:, 0], "expected 0 0 .7 0 0 (a little less for the rim)", "hidden", r["bad"])
    print("CHECK ground", r["ground"][:, 0], "expected 0 0 .25 0 .25 at most")


# ------------------------------------------------------------------ pack
def pack(names, dry):
    from PIL import Image
    from scipy.ndimage import distance_transform_edt
    for n in names:
        family, lane, _, folder, book = PLACES[n]
        z, light = dict(np.load(WORK / f"{n}.npz")), dict(np.load(WORK / f"{n}.light.npz"))
        info, store, shape = json.loads(str(light["info"])), STORE[family], json.loads(str(z["meta"]))["shape"]
        dest, a, y, x, bad = ROOT / LAND / folder, z["atlas"], z["y"], z["x"], light["bad"]
        kinds = list(store["range"])
        if family == "kit":
            files = [("lod0_light_mask.webp", 0), ("interior_light_mask.webp", 1)]
        else:
            files = [(f"light_{k}{'' if family == 'posco' else '_mask'}.webp", k) for k in kinds]
        first = {f: subprocess.run(["git", "show", f"{BEFORE}:{LAND}{folder}/{f}"], cwd=ROOT, check=True, capture_output=True).stdout for f, _ in files}
        old = {f: np.asarray(Image.open(io.BytesIO(b)).convert("RGB")) for f, b in first.items()}
        grab = lambda f: old[f][::-1] if family != "js" else old[f]
        # texels of each picture, with what the shipped one holds there
        new = {f: grab(f).copy() for f in old}
        gains = {}  # of the rooms; the outside has the same lamps and takes their gain, while a full sky is 1 there and stays 1
        for f, what in reversed(files):
            m = a == what if family == "kit" else np.ones(len(a), bool)
            use = m & ~bad
            before = (grab(f)[y[m], x[m]] / 255.0) ** 2
            for c, k in enumerate(kinds if family == "kit" else [what]):
                R = store["range"][k]
                was = before[:, c] * R if family == "kit" else before * R
                now = light[k][m]
                now = now.mean(1) if family == "kit" else now @ (.3, .5, .2) if family == "js" and k == "day" else now
                if family == "js" and len(z["soft_px"]):  # sculpted bodies share light between the faces that meet in a corner
                    img = np.zeros((shape[1] * shape[2], *now.shape[1:]))
                    img[y[m] * shape[2] + x[m]] = now
                    px, key, share = z["soft_px"].astype(int), z["soft_key"].astype(int), z["soft_share"]
                    total, count = np.zeros((key.max() + 1, *now.shape[1:])), np.bincount(key)
                    np.add.at(total, key, img[px])
                    joined = (total / count.reshape(-1, *[1] * (now.ndim - 1)))[key]
                    img[px] = joined * share.reshape(-1, *[1] * (now.ndim - 1)) ** 2
                    now = img[y[m] * shape[2] + x[m]]
                good = use[m]
                mean = lambda q: float(np.clip(q[good], 0, R).mean())
                gain = gains.get(k, 1.0) if k != "day" else 1.0
                if k != "open" and k not in gains:
                    for _ in range(6):  # light above the range is cut, so the average is met in a few steps
                        gain *= mean(was) / max(mean(now * gain), 1e-6)
                    gains[k] = gain
                one = lambda q: np.clip(q[good].reshape(good.sum(), -1).mean(1), 0, R)
                p, q = one(was), one(now * gain)
                alike = float(np.corrcoef(np.sqrt(p), np.sqrt(q))[0, 1]) if p.std() > 1e-5 and q.std() > 1e-5 else float("nan")
                fmt = lambda v: "/".join(f"{e:.3f}" for e in (v.mean(), *np.percentile(v, (10, 50, 90))))
                print(f"{n:19} {f:25} {k:5} gain {gain:.3f} mean/p10/p50/p90 before {fmt(p)} after {fmt(q)} full {float((q >= R * .999).mean()) * 100:.2f}% alike {alike:.3f}")
                v = now * gain
                code = np.round(np.sqrt(np.clip(v / R, 0, 1)) * 255).astype("u1")
                if family == "kit":
                    new[f][y[m], x[m], c] = code
                else:
                    new[f][y[m], x[m]] = code if code.ndim == 2 else code[:, None]
            # The space around the faces takes the nearest light, so that packing and filtering draw no dark rims. The reflections below stay.
            own = np.zeros(shape[1:], bool)
            own[y[m], x[m]] = True
            part = new[f][:shape[1], :shape[2]]
            own = own[:part.shape[0], :part.shape[1]]  # the two pictures of one place may differ in size
            far, at = distance_transform_edt(~own, return_indices=True)
            part[:] = np.where((far <= 8)[..., None], part[tuple(at)], 0)
        report = []
        for f, what in files:
            out = new[f][::-1] if family != "js" else new[f]
            size, quality = len(first[f]), store["quality"][lane]
            path = WORK / "out" / folder / f if dry else dest / f
            path.parent.mkdir(parents=True, exist_ok=True)
            png = WORK / f"{n}.png"
            Image.fromarray(np.ascontiguousarray(out)).save(png)
            subprocess.run(["cwebp", "-quiet", "-m", "6", *(["-lossless", "-exact"] if quality is None else ["-q", str(quality), "-sharp_yuv"]), str(png), "-o", str(path)], check=True)
            png.unlink()
            back = np.asarray(Image.open(path).convert("RGB"))
            assert back.shape == old[f].shape
            wrong = np.abs(back[:shape[1]].astype(int) - out[:shape[1]])
            below = np.abs(back[shape[1]:].astype(int) - old[f][shape[1]:]) if family == "js" else np.zeros(1)
            report.append(f"{f} {size // 1024} -> {path.stat().st_size // 1024} KiB, packing error {wrong.mean():.1f}/255" + (f", reflections {below.mean():.1f}/255" if below.size > 1 else ""))
        print("  ", "; ".join(report), "|", info["samples"], "samples", info["total"], "s", flush=True)
        if not dry:
            register(book, [dest / f for f, _ in files])


def register(book, files):
    import hashlib
    path = ROOT / LAND / book / "manifest.json"
    text = path.read_text()
    doc = json.loads(text)
    for f in files:
        url = f.relative_to(ROOT / "public").as_posix()
        entry, = [e for e in doc["assets"] if e["url"] == url]
        entry["bytes"], entry["sha256"] = f.stat().st_size, hashlib.sha256(f.read_bytes()).hexdigest()
    indent = len(text.split("\n")[1]) - len(text.split("\n")[1].lstrip())
    path.write_text(json.dumps(doc, indent=indent, ensure_ascii="\\u" in text or text.isascii()) + "\n" * text.endswith("\n"))


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    number = lambda flag, usual: int(args.pop(args.index(flag) + 1)) if flag in args else usual
    samples, threads = number("--samples", 2048), number("--threads", 8)
    flags, args = [q for q in args if q.startswith("--")], [q for q in args if not q.startswith("--")]
    what = args.pop(0)
    if what == "check":
        return check()
    if what == "clean":
        return clean_all(args[0], args[1:])
    if what == "bake":
        return bake_all(args[0], args[1:], samples, threads)
    names = list(PLACES) if args == ["all"] else args
    unknown = set(names) - set(PLACES)
    if unknown:
        sys.exit(f"unknown places {sorted(unknown)}; there are {', '.join(PLACES)}")
    {"scene": scene, "_scene": lambda n: _scene(n[0]), "pack": lambda n: pack(n, "--dry" in flags)}[what](names)


main()

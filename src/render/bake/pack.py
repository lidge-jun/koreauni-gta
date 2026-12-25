"""Turns the baker's raw maps into files for the game: python3 src/render/bake/pack.py <export dir of a region> ...
<chunk>_light.ktx2  r: open sky, g: sun bounce by day * 4, b: sun bounce at dusk * 4 (all square rooted), a: rain reaches here
<chunk>_lamps.ktx2  rgb: lamp light / LAMPS, square rooted
probes-<region>.bin half floats, x blocks: lamps r, g, b, sky, day, dusk; each texel holds the terms x, y, z, mean
index.json          layout and the signature of the street each map belongs to
"""
import glob, json, os, shutil, subprocess, sys, time
import numpy as np
from PIL import Image
from denoise import denoise
here = os.path.dirname(os.path.abspath(__file__))
out = os.path.join(here, '../../../public/assets/env/baked'); LAMPS = 12.0; t0 = time.time()
lab = os.path.expanduser('~/koreauni-gta/tmp/asset-lab/'); env = dict(os.environ, PATH=lab + 'ktx/bin:' + os.environ['PATH'], LD_LIBRARY_PATH=lab + 'ktx/lib'); L = lambda n, k: np.load(f'{src}/{n}_{k}.npy').astype(np.float32); lum = lambda a: a @ np.array([.2126, .7152, .0722], np.float32)
def save(name, a):
    p = f'{src}/{name}.png'; Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(p, compress_level=1)
    subprocess.run(['ktx', 'create', '--format', 'R8G8B8A8_UNORM' if a.shape[2] == 4 else 'R8G8B8_UNORM', '--assign-tf', 'linear', '--encode', 'uastc', '--uastc-quality', '1', '--uastc-rdo', '--uastc-rdo-l', '0.8', '--threads', '8', '--zstd', '18', p, f'{out}/{name}.ktx2'], env=env, check=True)
shutil.rmtree(out, ignore_errors=True); os.makedirs(out); maps, probes = [], []
for src in map(os.path.expanduser, sys.argv[1:]):
    region = os.path.basename(src.rstrip('/')); info = json.load(open(src + '/scene.json'))
    for g in info['groups']:
        if not g['target']: continue
        k = g['chunk']; dome, day, dusk = (lum(denoise(L(n, k))) for n in ('dome', 'day', 'dusk')); night = denoise(L('night', k)); rain = np.clip(L('rain', k)[:, :, 1] * np.pi, 0, 1)
        # Blender rows run bottom to top, texture rows top to bottom with v = 0 first: the order is the same, so nothing is flipped.
        save(k + '_light', np.dstack((np.sqrt(np.clip(dome, 0, 1)), np.sqrt(np.clip(day * 4, 0, 1)), np.sqrt(np.clip(dusk * 4, 0, 1)), rain))); save(k + '_lamps', np.sqrt(np.clip(night / LAMPS, 0, 1)))
        maps.append({'chunk': k, 'width': g['lightmap']['width'], 'height': g['lightmap']['height'], 'signature': g['signature'], 'clipped': round(float((night.max(2) > LAMPS).mean()), 5)}); print(k, 'dome', dome.mean().round(3), 'day', day.mean().round(4), 'dusk', dusk.mean().round(4), 'night', night.mean((0, 1)).round(3), 'over range', maps[-1]['clipped'])
    P = json.load(open(src + '/probes.json')); NX, NY, NZ = P['count']; per, n = P['per'], NX * NY * NZ
    def faces(name): a = np.nan_to_num(L(name, 'probes')); h, w, _ = a.shape; q = a.reshape(h // 2, 2, w // 2, 2, 3).mean((1, 3)).reshape(-1, 3)[:n * 6].reshape(n, 6, 3); return q
    def terms(f): # faces in Blender axes +x -x +y -y +z -z; game x = x, y = z, z = -y
        x, y, z = (f[:, 0] - f[:, 1]) * .75, (f[:, 4] - f[:, 5]) * .75, (f[:, 3] - f[:, 2]) * .75; return np.stack((x, y, z, f.mean(1)), 1)
    raw = {k: faces(k) for k in ('dome', 'day', 'dusk', 'night')}; inside = (raw['dome'].sum((1, 2)) + raw['night'].sum((1, 2)) + raw['day'].sum((1, 2))) < 4e-3
    blocks = [terms(raw['night'][:, :, c]) for c in range(3)] + [terms(lum(raw[k])) for k in ('dome', 'day', 'dusk')]; G = np.stack(blocks, 1).reshape(NY, NZ, NX, 6, 4); bad = inside.reshape(NY, NZ, NX); print('probes in walls', int(bad.sum()), 'of', n)
    for _ in range(10): # buried probes copy their free neighbours, so light does not fade near walls
        if not bad.any(): break
        s = np.zeros_like(G); w = np.zeros(bad.shape, np.float32); ok = ~bad
        for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1), (2, 1), (2, -1)):
            m = np.roll(ok, d, ax); v = np.roll(G, d, ax); e = [slice(None)] * 3; e[ax] = 0 if d > 0 else -1; m = m.copy(); m[tuple(e)] = False; s += v * m[..., None, None]; w += m
        fill = bad & (w > 0); G[fill] = s[fill] / w[fill][:, None, None]; bad = bad & ~fill
    np.transpose(G, (1, 0, 3, 2, 4)).reshape(NZ, NY, NX * 6, 4).astype(np.float16).tofile(f'{out}/probes-{region}.bin') # depth z, rows y, blocks along x
    probes.append({'id': region, 'min': P['min'], 'step': P['step'], 'levels': P['levels'], 'count': P['count']})
json.dump({'lamps': LAMPS, 'sun': 4, 'maps': maps, 'probes': probes}, open(out + '/index.json', 'w'), indent=1); print('packed in', round(time.time() - t0, 1), 's', {os.path.basename(f): os.path.getsize(f) for f in glob.glob(out + '/*')})

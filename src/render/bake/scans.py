"""Packs CC0 surface scans into two texture arrays. Run on linux from the lane folder:
  python3 src/render/bake/scans.py <work dir> <size>
albedo.ktx2  rgb: colour divided by the scan's mean and scaled by 0.4 (linear, stored as sRGB), a: height 0..1
detail.ktx2  rg: OpenGL normal xy, b: roughness, a: ambient occlusion
The colour is relative on purpose: src/render/materials/scans.ts sets the mean colour of each surface.
"""
import hashlib, json, os, subprocess, sys, urllib.request
import numpy as np
from PIL import Image

LAYERS = ['asphalt_02', 'clean_asphalt', 'concrete_pavement_02', 'concrete_wall_007', 'concrete_floor_worn_001', 'granite_tile', 'granite_tile_03', 'brick_pavement_02', 'red_brick', 'brick_wall_10',
          'painted_plaster_wall', 'beige_wall_002', 'long_white_tiles', 'square_tiled_wall', 'wood_planks', 'box_profile_metal_sheet', 'rusty_metal_02', 'leafy_grass', 'dirt_floor', 'sakura_bark']
work, size = os.path.expanduser(sys.argv[1]), int(sys.argv[2])
here = os.path.dirname(os.path.abspath(__file__)); out = os.path.join(here, '../../../public/assets/env/scans'); os.makedirs(out, exist_ok=True)
lab = os.path.expanduser('~/koreauni-gta/tmp/asset-lab/')
env = dict(os.environ, PATH=lab + 'ktx/bin:' + os.environ['PATH'], LD_LIBRARY_PATH=lab + 'ktx/lib')
UA = {'User-Agent': 'koreauni-gta-assets'}
js = lambda u: json.loads(urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60).read())
def fetch(i):
    d = os.path.join(work, i); os.makedirs(d, exist_ok=True); info = os.path.join(d, 'info.json')
    if not os.path.exists(info): json.dump(js('https://api.polyhaven.com/info/' + i), open(info, 'w'))
    files = None
    for key, name in (('Diffuse', 'diff'), ('nor_gl', 'nor'), ('arm', 'arm'), ('Displacement', 'disp')):
        p = os.path.join(d, name + '.jpg')
        if os.path.exists(p): continue
        files = files or js('https://api.polyhaven.com/files/' + i)
        if key not in files: raise SystemExit(f'{i} has no {key} map')
        open(p, 'wb').write(urllib.request.urlopen(urllib.request.Request(files[key]['2k']['jpg']['url'], headers=UA), timeout=120).read())
    return d, json.load(open(info))
lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - .055)
def read(p, mode='RGB'): return np.asarray(Image.open(p).convert(mode).resize((size, size), Image.LANCZOS), np.float32) / 255
rows, al, de = [], [], []
for n, i in enumerate(LAYERS):
    d, info = fetch(i); c = lin(read(d + '/diff.jpg')); mean = c.mean((0, 1)); rel = np.clip(c / mean * .4, 0, 1)
    h = read(d + '/disp.jpg', 'L'); lo, hi = np.percentile(h, .5), np.percentile(h, 99.5); h = np.clip((h - lo) / max(1e-3, hi - lo), 0, 1)
    nor, arm = read(d + '/nor.jpg'), read(d + '/arm.jpg')
    a = f'{work}/a{n:02}.png'; b = f'{work}/d{n:02}.png'
    Image.fromarray((np.dstack((srgb(rel), h)) * 255 + .5).astype(np.uint8), 'RGBA').save(a, compress_level=1)
    Image.fromarray((np.dstack((nor[:, :, 0], nor[:, :, 1], arm[:, :, 1], arm[:, :, 0])) * 255 + .5).astype(np.uint8), 'RGBA').save(b, compress_level=1)
    al.append(a); de.append(b); rows.append({'layer': n, 'id': i, 'metres': [v / 1000 for v in info['dimensions']], 'mean': [round(float(v), 4) for v in mean], 'roughness': round(float(arm[:, :, 1].mean()), 3), 'authors': sorted(info['authors'])})
def pack(files, fmt, name):
    dst = os.path.join(out, name)
    subprocess.run(['ktx', 'create', '--format', fmt, '--layers', str(len(files)), '--encode', 'uastc', '--uastc-quality', '1', '--uastc-rdo', '--uastc-rdo-l', '1.2', '--threads', '8', '--zstd', '18', '--generate-mipmap', '--assign-primaries', 'bt709', '--assign-tf', 'srgb' if 'SRGB' in fmt else 'linear', *files, dst], env=env, check=True)
    return dst
suffix = f'{size // 1024}k'
made = [pack(al, 'R8G8B8A8_SRGB', f'albedo_{suffix}.ktx2'), pack(de, 'R8G8B8A8_UNORM', f'detail_{suffix}.ktx2')]
json.dump(rows, open(os.path.join(here, 'scans.json'), 'w'), indent=1)
for p in made: print(os.path.basename(p), os.path.getsize(p), hashlib.sha256(open(p, 'rb').read()).hexdigest()[:12])
for r in rows: print(r['layer'], r['id'], r['metres'], r['mean'], r['roughness'])

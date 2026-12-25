"""Rewrites public/assets/env/manifest.json from the files in that folder. Run after any bake: python3 src/render/bake/manifest.py"""
import hashlib, json, os
here = os.path.dirname(os.path.abspath(__file__)); env = os.path.normpath(os.path.join(here, '../../../public/assets/env')); scans = json.load(open(os.path.join(here, 'scans.json')))
authors = ', '.join(sorted({a for s in scans for a in s['authors']})); rows = []
def add(id, rel, kind, licence, author, source, credit, modified):
    p = os.path.join(env, rel); d = open(p, 'rb').read(); rows.append({'id': id, 'lane': 'env', 'url': 'assets/env/' + rel, 'type': kind, 'bytes': len(d), 'sha256': hashlib.sha256(d).hexdigest(), 'licence': licence, 'author': author, 'sourceUrl': source, 'attribution': credit, 'modified': modified})
for size in ('1k', '2k'):
    for n in ('albedo', 'detail'):
        if os.path.exists(os.path.join(env, 'scans', f'{n}_{size}.ktx2')): add(f'env.scans.{n}.{size}', f'scans/{n}_{size}.ktx2', 'ktx2', 'CC0-1.0', authors, 'https://polyhaven.com/textures', 'Poly Haven: ' + ', '.join(s['id'] for s in scans), True)
MAP = '© OpenStreetMap contributors (ODbL 1.0); Overture Maps Foundation'
if os.path.exists(os.path.join(env, 'openness.bin')): add('env.openness', 'openness.bin', 'bin', 'ODbL-1.0', 'OpenStreetMap contributors, project', 'https://www.openstreetmap.org/copyright', MAP, True)
baked = os.path.join(env, 'baked')
for f in sorted(os.listdir(baked)) if os.path.isdir(baked) else []: add('env.baked.' + f.rsplit('.', 1)[0], 'baked/' + f, {'json': 'json', 'ktx2': 'ktx2', 'bin': 'bin'}[f.rsplit('.', 1)[1]], 'ODbL-1.0', 'OpenStreetMap contributors, project', 'https://www.openstreetmap.org/copyright', MAP, True)
json.dump({'assets': rows}, open(os.path.join(env, 'manifest.json'), 'w'), indent=1, ensure_ascii=False); print(len(rows), 'assets', sum(r['bytes'] for r in rows), 'bytes')

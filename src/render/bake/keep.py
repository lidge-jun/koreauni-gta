"""After a new export, drops the raw maps that no longer fit: python3 src/render/bake/keep.py <export dir>
A street keeps its maps while its light-map layout and its lamps are the same. Probes see every street of the region, so they go when any of them changed."""
import glob, json, os, sys
d = sys.argv[1]; old = os.path.join(d, 'before.json'); now = {g['chunk']: (g['signature'], g['lightmap'], g.get('lamps')) for g in json.load(open(os.path.join(d, 'scene.json')))['groups'] if g['target']}
was = {g['chunk']: (g['signature'], g['lightmap'], g.get('lamps')) for g in json.load(open(old))['groups'] if g['target']} if os.path.exists(old) else {}
same = {k for k in now if was.get(k) == now[k]}; whole = same == set(now) == set(was)
for f in glob.glob(os.path.join(d, '*.npy')):
    k = os.path.basename(f)[:-4].split('_', 1)[1]
    if not (whole if k == 'probes' else k in same): os.remove(f)
if os.path.exists(old): os.remove(old)
print('kept', ' '.join(sorted(same)) or 'nothing', '| to bake', ' '.join(sorted(set(now) - same)) or 'nothing')

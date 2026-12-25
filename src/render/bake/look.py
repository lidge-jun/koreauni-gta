"""Mean linear colours for the baker, read from materials/surfaces.ts and the city's neutral list: python3 src/render/bake/look.py"""
import json, os, re
here = os.path.dirname(os.path.abspath(__file__)); s = open(os.path.join(here, '../materials/surfaces.ts')).read(); block = s[s.index('export const LOOK'):]; lin = lambda c: c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
rgb = lambda h: [round(lin((h >> k & 255) / 255), 4) for k in (16, 8, 0)]; out = {m[1]: rgb(int(m[2], 16)) for m in re.finditer(r'(\w+): \[0x([0-9a-f]{6})', block)}
for k in ('plaster', 'metalPainted', 'asphaltMarked', 'roof', 'wood', 'tile', 'slab', 'cloth', 'cable', 'leaf', 'bark', 'sign', 'other', 'probe'): out[k] = [.8, .8, .8]
out['glass'] = [.05, .06, .065]; out['pane'] = [.05, .06, .065]
# Joined surfaces of src/city/core/merge.ts carry their whole colour in the tint.
for k in ('solid', 'floor', 'town'): out[k] = [1, 1, 1]
json.dump(out, open(os.path.join(here, 'look.json'), 'w'), indent=1)

#!/usr/bin/env python3
"""Puts the researched floors and heights of the university's buildings into public/data/world.json and writes src/city/buildings/known_campus.ts.

Both come from assets-src/city/campus_buildings_2026.json. Run it again after every tools/build_world.py:
    python3 tools/patch_campus_floors.py [--check] [--world public/data/world.json]
Running it twice changes nothing. --check writes nothing and fails when something would change.
In world.json only levels, height, heightSource and roofY of the listed buildings change. roofY is what the game draws and collides: the ground at the
main entrance plus the height, or, without an entrance, the mean of the ground below the house as in build_world.py.
A record without floors only says what the house looks like and leaves world.json alone.
Terrain, roads, holes and the buildings of PLACE_BUILDING_IDS stay as they are.
"""
import argparse, json, math, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SPEC = os.path.join(ROOT, 'assets-src', 'city', 'campus_buildings_2026.json')
TABLE = os.path.join(ROOT, 'src', 'city', 'buildings', 'known_campus.ts')
MATERIALS = {'granite', 'graniteDark', 'slab', 'redBrick', 'plaster', 'tile', 'concrete', 'metalPanel', 'metalPainted'}
GLAZING = {'curtain', 'bands', 'grid', 'punched', 'blank'}
CHOICES = {'idiom': {'gothic', 'brick', 'modern', 'house'}, 'use': {'lecture', 'lab', 'library', 'dorm', 'office'}, 'roof': {'pitched', 'flat', 'arched'}, 'glazing': GLAZING, 'roofing': {'tile', 'metal'}, 'porch': {'gothic', 'brick', 'modern', 'plain', 'none'}, 'sides': GLAZING, 'back': GLAZING}
CLADS = ('skin', 'base', 'panel')
COLOURS = ('stone', 'metal', 'slate', 'posts')
NUMBERS = ('floor', 'first', 'bay', 'front', 'rise', 'slope', 'towerSize', 'spine', 'crown', 'eaves')
FLAGS = ('tower', 'gable', 'battlements', 'buttresses', 'shades', 'giant', 'cores', 'plant', 'arcade', 'open')
LISTS = {'tall': 2, 'window': 3, 'keep': 4, 'piers': 2, 'belt': 3, 'louvres': 2}


def fail(text):
    sys.exit('patch_campus_floors: ' + text)


def inside(x, z, ring):
    c = False; bx, bz = ring[-1]
    for ax, az in ring:
        if (az > z) != (bz > z) and x < (bx - ax) * (z - az) / (bz - az) + ax: c = not c
        bx, bz = ax, az
    return c


def ground(t, x, z):
    x0, z0, step, nx, nz, h = (t[k] for k in ('x0', 'z0', 'step', 'nx', 'nz', 'h'))
    fx = min(nx - 1.000001, max(0, (x - x0) / step)); fz = min(nz - 1.000001, max(0, (z - z0) / step)); i, j = int(fx), int(fz); fx -= i; fz -= j
    a, b, c, d = h[j * nx + i], h[j * nx + i + 1], h[(j + 1) * nx + i], h[(j + 1) * nx + i + 1]
    return a + (b - a) * fx + (c - a) * fz if fx + fz <= 1 else d + (c - d) * (1 - fx) + (b - d) * (1 - fz)


def ground_under(t, ring):
    """Heights below an outline, at the same points as in build_world.py."""
    x0, z0, step, nx, nz = (t[k] for k in ('x0', 'z0', 'step', 'nx', 'nz')); sample = lambda x, z: ground(t, x, z); out = []
    for p, q in zip(ring, ring[1:] + ring[:1]):
        n = max(1, math.ceil(math.dist(p, q) / 2)); out += [sample(p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n) for k in range(n)]
    xs, zs = [p[0] for p in ring], [p[1] for p in ring]
    for j in range(max(0, math.ceil((min(zs) - z0) / step)), min(nz - 1, int((max(zs) - z0) / step)) + 1):
        for i in range(max(0, math.ceil((min(xs) - x0) / step)), min(nx - 1, int((max(xs) - x0) / step)) + 1):
            x, z = x0 + i * step, z0 + j * step
            if inside(x, z, ring): out.append(sample(x, z))
    return out


def roof_of(terrain, ring, height, entrance=None):
    """Height above the sea."""
    ys = ground_under(terrain, ring); start = ground(terrain, *entrance) if entrance else sum(ys) / len(ys)
    return round(max(start + height, max(ys) + 2.6), 2)


def checked(spec):
    seen = set()
    for b in spec['buildings']:
        name = f"{b.get('id')} {b.get('name')}"; look = b.get('look', {})
        if b['id'] in seen: fail(f'{name} is listed twice')
        seen.add(b['id'])
        if (b['levels'] is None) != (b['height'] is None): fail(f'{name}: floors and height go together')
        if b['levels'] is not None and not (isinstance(b['levels'], int) and 1 <= b['levels'] <= 20 and 2.6 <= b['height'] <= 80): fail(f"{name}: {b['levels']} floors, {b['height']} m")
        if b['confidence'] not in ('high', 'medium', 'low'): fail(f"{name}: confidence {b['confidence']}")
        for k, v in look.items():
            if k in CHOICES: ok = v in CHOICES[k]
            elif k in CLADS: ok = len(v) == 2 and v[0] in MATERIALS and re.fullmatch('#[0-9a-f]{6}', v[1])
            elif k in COLOURS: ok = re.fullmatch('#[0-9a-f]{6}', v)
            elif k in NUMBERS: ok = isinstance(v, (int, float)) and not isinstance(v, bool)
            elif k in FLAGS: ok = isinstance(v, bool)
            elif k == 'louvres': ok = len(v) == 2 and all(re.fullmatch('#[0-9a-f]{6}', c) for c in v)
            elif k == 'arches': ok = all(isinstance(n, int) for n in v)
            elif k in LISTS: ok = len(v) == LISTS[k]
            else: ok = k in ('twin', 'plaque')
            if not ok: fail(f'{name}: {k} = {v}')
    return spec['buildings']


def table(buildings):
    hexa = lambda s: '0x' + s[1:]
    def text(k, v):
        if k in CLADS: return f"{k}: ['{v[0]}', {hexa(v[1])}]"
        if k in COLOURS: return f'{k}: {hexa(v)}'
        if k == 'louvres': return f"{k}: [{', '.join(map(hexa, v))}]"
        return f"{k}: {json.dumps(v, ensure_ascii=False)}".replace('"', "'")
    def full(b):
        # Floors share the height evenly, the entrance level gets a little more, unless the record gives the height of a floor.
        look = dict(b.get('look', {}))
        if b['levels'] and 'floor' not in look: look = {'floor': round(b['height'] / (b['levels'] + 0.15), 2), **look}
        if 'floor' in look and 'first' not in look: look['first'] = round(look['floor'] * 1.15, 2)
        # The door stays at the recorded entrance, however the ground around the house may change.
        if b['levels'] and b.get('entrance'): look['at'] = b['entrance']
        if b['levels'] and 'idiom' not in look: look = {'height': b['height']}    # drawn as an ordinary house
        return {**({'levels': b['levels']} if b['levels'] else {}), **look}
    rows = [f"  '{b['id']}': {{ {', '.join(text(k, v) for k, v in full(b).items())} }}, // {b.get('name') or 'no name'}" for b in buildings]
    return '\n'.join(['/** Written by tools/patch_campus_floors.py from assets-src/city/campus_buildings_2026.json, where the sources are. Change it there. */', "import type { KnownCampus } from './campus.ts';", '', 'export const KNOWN_CAMPUS: Readonly<Record<string, KnownCampus>> = {', *rows, '};', ''])


def main():
    a = argparse.ArgumentParser(); a.add_argument('--check', action='store_true'); a.add_argument('--world', default=os.path.join(ROOT, 'public', 'data', 'world.json')); a = a.parse_args()
    buildings = checked(json.load(open(SPEC, encoding='utf-8'))); places = set(re.findall(r"^  '([^']+)',", open(os.path.join(ROOT, 'src', 'contracts', 'place.ts'), encoding='utf-8').read(), re.M))
    old = open(a.world, encoding='utf-8').read(); world = json.loads(old); by_id = {b['id']: b for b in world['buildings']}; changed = []
    if len(places) < 20: fail('PLACE_BUILDING_IDS could not be read')
    for s in buildings:
        if s['id'] in places: fail(f"{s['id']} {s.get('name')} has a place module of its own")
        b = by_id.get(s['id'])
        if b is None: fail(f"world.json has no building {s['id']} {s.get('name')}")
        if s['levels'] is None: continue
        new = dict(levels=s['levels'], height=s['height'], heightSource=s.get('heightSource', 'levels'), roofY=roof_of(world['terrain'], b['ring'], s['height'], s.get('entrance')))
        if any(b[k] != v for k, v in new.items()): changed.append(f"{s['id']} {s.get('name') or '-'}: {b['levels']} floors {b['height']} m roof {b['roofY']} -> {new['levels']} floors {new['height']} m roof {new['roofY']}"); b.update(new)
    code = table(buildings); stale = not os.path.exists(TABLE) or open(TABLE, encoding='utf-8').read() != code
    print('\n'.join(changed)); print(f"{len(buildings)} buildings listed, {len(changed)} changed in world.json, known_campus.ts {'changed' if stale else 'as it was'}")
    if a.check: sys.exit(1 if changed or stale else 0)
    if changed:
        with open(a.world + '.tmp', 'w', encoding='utf-8') as f: f.write(json.dumps(world, ensure_ascii=False, separators=(',', ':')))
        os.replace(a.world + '.tmp', a.world)
    if stale:
        with open(TABLE, 'w', encoding='utf-8') as f: f.write(code)


if __name__ == '__main__': main()

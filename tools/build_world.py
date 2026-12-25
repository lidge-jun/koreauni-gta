#!/usr/bin/env python3
"""OSM + VWorld + Overture + street survey + terrarium DEM -> public/data/world.json and public/data/nav.bin.

Metres, x = east, z = south, y = up, origin at the main gate. Needs shapely; inputs live in ~/.cache/koreauni-gta or $ANAM_INPUTS.
vworld-building.json is traced from the public VWorld base map (vworld/*.py beside it) and is private-reference;
--without-vworld builds a map without it.
nav.bin follows src/contracts/nav.ts. Order matters: footprints and road lines settle first, then the terrain is cut
to them, then steep walkways become stairs, then the graph is built from the result.
This script smooths the carriageways only. After it, and after the ground patches of the landmarks, run tools/terrain/apply.py, which brings pavements,
footpaths and the banks beside them to the same surface, and then tools/patch_campus_floors.py.
"""
import collections, glob, heapq, json, math, os, re, struct, sys, time, zlib
from shapely.geometry import Polygon
from shapely.strtree import STRtree

CACHE = os.environ.get('ANAM_INPUTS') or os.path.expanduser('~/.cache/koreauni-gta')
WITH_VWORLD = '--without-vworld' not in sys.argv
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'public', 'data', 'world.json')
NAV = os.path.join(ROOT, 'public', 'data', 'nav.bin')
S, W, N, E = 37.5795, 127.0215, 37.5950, 127.0375
STEP = 4
DRIVE = ('trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link',
         'unclassified', 'residential', 'living_street', 'service', 'track')
BIG = ('trunk', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link')
MAJOR = ('primary', 'secondary', 'tertiary')
WIDTH = dict(trunk=22, primary=20, secondary=15, tertiary=10, residential=6, living_street=5.5, service=4.5, pedestrian=6,
             footway=2.2, path=1.6, steps=2.5, cycleway=2.5, primary_link=7, secondary_link=7, tertiary_link=4.5, track=3.5,
             corridor=2, sidewalk=2.4, crossing=4, unclassified=5)
ONEWAY = dict(primary=10.6, secondary=7.4, tertiary=6, residential=4.5, service=3.8, tertiary_link=4.5)
SPEED = dict(trunk=22.2, primary=13.9, secondary=13.9, tertiary=8.3, primary_link=8.3, secondary_link=8.3, tertiary_link=8.3,
             residential=8.3, unclassified=8.3, living_street=5.6, service=5.6, track=4.2)
GATE, RINK = '944932586', '393234307'
HOSPITAL = ('26628714', '1342060850', '1342060851')   # the main block and the two wings drawn over it; its place module builds the footings
AMBULANCE_ROAD = '1460799298'
GRADE, AMBULANCE_GRADE, STAIR_GRADE = .12, .09, .36
started = time.time()
notes = {}
def note(key, value): notes[key] = value; print(f'[{time.time() - started:5.1f}s] {key}: {value}', flush=True)

# ---------------------------------------------------------------- geometry
def area(p): return sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p))) / 2
def bbox(p): return min(q[0] for q in p), min(q[1] for q in p), max(q[0] for q in p), max(q[1] for q in p)
def mid(r): return [sum(q[k] for q in r) / len(r) for k in (0, 1)]
def lerp(a, b, t): return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
def inside(p, r):
    c = False; x, z = p[0], p[1]; bx, bz = r[-1]
    for ax, az in r:
        if (az > z) != (bz > z) and x < (bx - ax) * (z - az) / (bz - az) + ax: c = not c
        bx, bz = ax, az
    return c
def closest(p, a, b):
    """Distance from p to segment ab and the parameter of the nearest point."""
    dx, dz = b[0] - a[0], b[1] - a[1]; q = dx * dx + dz * dz
    t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / q)) if q else 0
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz), t
def cross_at(a, b, c, d):
    """Parameters (t on ab, u on cd) where the two segments cross, or None."""
    rx, rz, sx, sz = b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]; q = rx * sz - rz * sx
    if abs(q) < 1e-9: return None
    t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / q; u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / q
    return (t, u) if -1e-9 <= t <= 1 + 1e-9 and -1e-9 <= u <= 1 + 1e-9 else None
def seg_seg(a, b, c, d):
    """Shortest distance between two segments with the nearest points (d, on ab, on cd)."""
    x = cross_at(a, b, c, d)
    if x: p = lerp(a, b, x[0]); return 0, p, p
    best = None
    for p, q, r, flip in ((a, c, d, 0), (b, c, d, 0), (c, a, b, 1), (d, a, b, 1)):
        m, t = closest(p, q, r)
        if best is None or m < best[0]: n = lerp(q, r, t); best = (m, n, p) if flip else (m, p, n)
    return best
def halfplane(ring, p, n):
    """Part of a ring with (q - p) . n >= 0."""
    out = []
    for i in range(len(ring)):
        a, b = ring[i - 1], ring[i]; da = (a[0] - p[0]) * n[0] + (a[1] - p[1]) * n[1]; db = (b[0] - p[0]) * n[0] + (b[1] - p[1]) * n[1]
        if (da >= 0) != (db >= 0): out.append(lerp(a, b, da / (da - db)))
        if db >= 0: out.append(b)
    return out
def tidy(ring):
    r = []
    for q in ring:
        q = [round(q[0], 2), round(q[1], 2)]
        if not r or math.dist(q, r[-1]) > .05: r.append(q)
    while len(r) > 1 and math.dist(r[0], r[-1]) <= .05: r.pop()
    keep = [q for i, q in enumerate(r) if closest(q, r[i - 1], r[(i + 1) % len(r)])[0] > .02] if len(r) > 3 else r
    return keep if len(keep) >= 3 else r
class Hash:
    """Uniform grid over bounding boxes."""
    def __init__(self, cell): self.cell = cell; self.cells = collections.defaultdict(list)
    def add(self, item, box):
        c = self.cell
        for i in range(int(box[0] // c), int(box[2] // c) + 1):
            for j in range(int(box[1] // c), int(box[3] // c) + 1): self.cells[i, j].append(item)
    def near(self, x0, z0, x1, z1):
        c = self.cell; seen = {}
        for i in range(int(x0 // c), int(x1 // c) + 1):
            for j in range(int(z0 // c), int(z1 // c) + 1):
                for it in self.cells.get((i, j), ()): seen[id(it)] = it
        return seen.values()
def seg_box(a, b, m=0): return min(a[0], b[0]) - m, min(a[1], b[1]) - m, max(a[0], b[0]) + m, max(a[1], b[1]) + m

# ---------------------------------------------------------------- inputs
els = json.load(open(f'{CACHE}/osm-raw.json'))['elements']
gate = next((e for e in els if e['type'] == 'way' and str(e['id']) == GATE), None)
if not gate: sys.exit('main gate not found in OSM extract')
LAT0 = sum(p['lat'] for p in gate['geometry']) / len(gate['geometry']); LON0 = sum(p['lon'] for p in gate['geometry']) / len(gate['geometry'])
KY = 111132.95 - 559.85 * math.cos(2 * math.radians(LAT0)); KX = 111412.88 * math.cos(math.radians(LAT0))
def xz(lat, lon): return [round((lon - LON0) * KX, 2), round(-(lat - LAT0) * KY, 2)]
def line(e): return [xz(p['lat'], p['lon']) for p in e.get('geometry', []) if p]
def num(s):
    m = re.search(r'-?[\d.]+', s or ''); return float(m.group()) if m else None

def png(path):
    d = open(path, 'rb').read(); i = 8; raw = b''
    while i < len(d):
        n, t = struct.unpack('>I4s', d[i:i + 8]); c = d[i + 8:i + 8 + n]; i += 12 + n
        if t == b'IHDR': w, h, bd, ct = struct.unpack('>IIBB', c[:10])
        if t == b'IDAT': raw += c
    bpp = {2: 3, 6: 4}[ct]; assert bd == 8
    raw = zlib.decompress(raw); st = w * bpp; prev = bytearray(st); rows = []
    for y in range(h):
        f = raw[y * (st + 1)]; cur = bytearray(raw[y * (st + 1) + 1:(y + 1) * (st + 1)])
        for x in range(st):
            a = cur[x - bpp] if x >= bpp else 0; b = prev[x]; c = prev[x - bpp] if x >= bpp else 0
            if f == 1: cur[x] = (cur[x] + a) & 255
            elif f == 2: cur[x] = (cur[x] + b) & 255
            elif f == 3: cur[x] = (cur[x] + (a + b) // 2) & 255
            elif f == 4:
                p = a + b - c; pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                cur[x] = (cur[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append([cur[x * bpp] * 256 + cur[x * bpp + 1] + cur[x * bpp + 2] / 256 - 32768 for x in range(w)]); prev = cur
    return rows
tiles = {}
def elev(lat, lon, z=14):
    n = 2 ** z * 256
    px = (lon + 180) / 360 * n - .5; py = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n - .5
    def at(ix, iy):
        k = (ix // 256, iy // 256)
        if k not in tiles: tiles[k] = png(f'{CACHE}/dem_{z}_{k[0]}_{k[1]}.png')
        return tiles[k][iy % 256][ix % 256]
    x, y = math.floor(px), math.floor(py); fx, fy = px - x, py - y
    return (at(x, y) * (1 - fx) + at(x + 1, y) * fx) * (1 - fy) + (at(x, y + 1) * (1 - fx) + at(x + 1, y + 1) * fx) * fy

x0, z1 = xz(S, W); x1, z0 = xz(N, E)
nx = int((x1 - x0) // STEP) + 1; nz = int((z1 - z0) // STEP) + 1
x1 = round(x0 + (nx - 1) * STEP, 2); z1 = round(z0 + (nz - 1) * STEP, 2)   # the world ends where the terrain ends
def within(p, m=0): return x0 + m <= p[0] <= x1 - m and z0 + m <= p[1] <= z1 - m

# ---------------------------------------------------------------- features
buildings, roads, areas, pois, points, underground = [], [], [], [], [], []
skipped = collections.Counter(); used_ids = {'b': collections.Counter(), 'r': collections.Counter(), 'p': collections.Counter(), 'a': collections.Counter()}
def uid(space, raw):
    """String id; the second and later uses of the same source id get '#2', '#3', ..."""
    raw = str(raw); used_ids[space][raw] += 1; n = used_ids[space][raw]
    return raw if n == 1 else f'{raw}#{n}'
def add_building(e, ring, holes):
    t = e['tags']
    if len(ring) > 1 and ring[0] == ring[-1]: ring = ring[:-1]
    if len(ring) < 3: return
    if area(ring) < 0: ring.reverse()
    lv = num(t.get('building:levels')); h = num(t.get('height')); a = area(ring)
    if t.get('location') == 'underground' or '-' in t.get('layer', '') or '지하' in t.get('name', ''):
        underground.append(dict(id=uid('b', e['id']), name=t.get('name'), kind=t['building'], underground=True,
            levels=int(num(t.get('building:levels:underground')) or 1), area=round(a), ring=ring)); return
    src = 'height' if h else 'levels' if lv else 'estimated'
    if not lv: lv = round(h / 3.3) if h else {'apartments': 14, 'house': 2, 'hut': 1}.get(t['building'], 2 if a < 70 else 4 if a < 300 else 5)
    buildings.append(dict(raw=str(e['id']), name=t.get('name'), kind=t['building'], use=t.get('amenity') or t.get('shop') or t.get('office'),
        levels=max(1, int(lv)), height=round(h or lv * 3.3 + .8, 1), heightSource=src, ring=ring,
        holes=[g[:-1] if g[0] == g[-1] else g for g in holes], source='osm'))
SHOP = re.compile(r'^(restaurant|cafe|fast_food|bar|pub|food_court|ice_cream|bakery|convenience|supermarket|beverages|stationery|books|clothes|shoes|'
                  r'cosmetics|gift|florist|furniture|optician|mobile_phone|bicycle|electronics|variety_store|department_store|mall|coffee|tea|'
                  r'confectionery|greengrocer|butcher|seafood|sports|toys|jewelry|newsagent|hardware|houseware)$')
NO_SIGN = re.compile(r'병원|의원|치과|한의|약국|메디|클리닉|요양|보건|교회|성당|사찰|선교|성결|침례|장로|수도원|수녀|기도|포교|법당|선원|암자|[가-힣]사$|장례|상조|추모|납골|'
                     r'사무소|사무실|법무|법률|변호사|세무|회계|노무|특허|부동산|공인중개|보험|은행|금고|신협|주민센터|경찰|파출소|소방|대사관|협회|학회|재단|연구|센터|'
                     r'주식회사|\(주\)|㈜|학원|교습|과외|스튜디오|고려대학교$|초등학교|중학교|고등학교|유치원|어린이집|'
                     r'clinic|hospital|dental|pharmac|church|temple|cathedral|funeral|office|corp|inc\.|co\., ?ltd|institute|academy', re.I)
SURNAME = '김이박최정강조윤장임한오서신권황안송전홍유고문양손배백허남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국'
PERSON = re.compile(rf'^[{SURNAME}][가-힣][가-힣](?<![집굴옥네담골성장소점자콩])$|^[{SURNAME}][가-힣]{{2}}(피자|스킨|할매|함박|커피숍|손두부)|^[{SURNAME}][가-힣]{{2}}\s*(헤어|미용|선생|작가|박사|교수|원장|대표|실장|네일|의상|한복|사진|공방|갤러리)|^[A-Z][a-z]+ [A-Z][a-z]+$|^(kim|lee|park|choi|jung|kang|cho|yoon|jang|lim)\b.{{0,14}}$', re.I)
FOOD = re.compile(r'coffee|caf[eé]|chicken|baguette|express|restaurant|chef|waffle|gong cha|flour', re.I)
def sign_ok(name, retail):
    """Plan decision 21: eateries, cafes, convenience stores and shops only, and never a personal name."""
    return bool(retail and not NO_SIGN.search(name) and (FOOD.search(name) or not PERSON.search(name.strip())))
crossing_signals = set(); osm_crossings = set()
for e in els:
    t = e.get('tags')
    if not t: continue
    if e['type'] == 'node':
        p = xz(e['lat'], e['lon']); kind = t.get('shop') or t.get('amenity') or t.get('tourism') or t.get('office')
        if t.get('highway') == 'crossing':
            osm_crossings.add(e['id'])
            if t.get('crossing') == 'traffic_signals': crossing_signals.add(e['id'])
        if t.get('highway') == 'traffic_signals': crossing_signals.add(e['id'])
        if not within(p): continue
        if kind and 'name' in t:
            retail = ('shop' in t and t['shop'] not in ('estate_agent', 'massage', 'medical_supply', 'laundry', 'car_repair', 'tyres', 'rental', 'yes')) or bool(SHOP.match(kind))
            pois.append(dict(id=uid('p', e['id']), name=t['name'], kind=kind, cuisine=t.get('cuisine'), p=p, sign=sign_ok(t['name'], retail)))
        k = t.get('highway') if t.get('highway') in ('crossing', 'traffic_signals', 'bus_stop', 'street_lamp') else \
            'subway_entrance' if t.get('railway') == 'subway_entrance' else 'tree' if t.get('natural') == 'tree' else None
        if k: points.append(dict(kind=k, name=t.get('name'), ref=t.get('ref'), p=p))
    elif e['type'] == 'way':
        g = line(e)
        if 'building' in t: add_building(e, g, [])
        elif 'highway' in t and t.get('area') != 'yes' and len(g) > 1 and t['highway'] not in ('construction', 'proposed', 'elevator', 'platform'):
            k = t['highway']; ln = num(t.get('lanes')); one = t.get('oneway') == 'yes'; layer = int(num(t.get('layer')) or 0); drive = k in DRIVE
            k = t.get('footway') if k == 'footway' and t.get('footway') in ('sidewalk', 'crossing') else k
            w = num(t.get('width')) or (ln * 3.2 + 1 if ln and drive else (one and ONEWAY.get(k)) or WIDTH.get(k, 4))
            roads.append(dict(raw=str(e['id']), kind=k, name=t.get('name'), lanes=int(ln) if ln else None, oneway=one and drive,
                width=max(3.2, w) if drive else w, bridge='bridge' in t, tunnel='tunnel' in t or (layer < 0 and not drive), layer=layer, drive=drive,
                pts=g, nodes=e['nodes'] if e.get('nodes') and len(e['nodes']) == len(g) else [(e['id'], i) for i in range(len(g))]))
        else:
            k = next((t[q] for q in ('leisure', 'landuse', 'natural', 'amenity', 'waterway') if q in t), None)
            if k and len(g) > 3 and g[0] == g[-1] and any(within(q) for q in g):
                areas.append(dict(id=uid('a', e['id']), kind=k, name=t.get('name'), surface=t.get('surface'), ring=g[:-1]))
    elif e['type'] == 'relation' and 'building' in t:
        ms = e.get('members', []); outer = [line(m) for m in ms if m.get('role') == 'outer']; inner = [line(m) for m in ms if m.get('role') == 'inner']
        for r in outer:
            if len(r) > 3 and r[0] == r[-1]: add_building(e, r, [h for h in inner if len(h) > 3 and inside(h[0], r)])
            else: skipped['open relation ring'] += 1
if len(underground) != 3: sys.exit(f'expected 3 underground outlines, found {len(underground)}')

# The same outline mapped twice (a relation and its outer way) would put two walls in one place. Keep the named one.
buildings.sort(key=lambda b: (b['name'] is None, len(b['holes']) == 0)); kept = []
for b in buildings:
    c = mid(b['ring']); a = area(b['ring'])
    twin = next((k for k in kept if abs(area(k['ring']) - a) < .02 * a and math.dist(mid(k['ring']), c) < 1), None)
    if twin: skipped['same outline twice'] += 1; twin['holes'] = twin['holes'] or b['holes']; continue
    if not all(within(q) for q in b['ring']): skipped['crosses the world edge'] += 1; continue
    kept.append(b)
buildings = kept

# Every other footprint, in order of trust. Shop fronts are drawn against the outlines named in assets-src/city/shops, so those
# ids and outlines stay as they are; VWorld fills everything else and hands the known Overture ids on to its better outlines.
def shape(ring, holes=()): q = Polygon(ring, holes); return q if q.is_valid else q.buffer(0)
def ccw(ring): return ring if area(ring) > 0 else ring[::-1]
record, fixed_ring, shop_ids, seen_records = {}, {}, set(), []
for path in sorted(glob.glob(os.path.join(ROOT, 'assets-src', 'city', 'shops', '*.json'))):
    f = json.load(open(path)); shop_ids |= {q['building'] for q in f['shops']} | {q['id'] for q in f['buildings']}
    for q in f['buildings']:
        record[q['id']] = q
        if q.get('ring'): fixed_ring[q['id']] = q['ring']
for path in sorted(glob.glob(os.path.join(ROOT, 'assets-src', 'city', 'missing_buildings*.json'))):
    for q in json.load(open(path))['buildings']:
        if q['id'] in record or q['id'] in seen_records: continue
        if q.get('shopFile') or q['accuracy'] <= 3: record[q['id']] = q; fixed_ring[q['id']] = q['ring']; shop_ids.add(q['id'])
        else: seen_records.append(q)        # placed by eye: VWorld knows the outline better, the survey knows the floors
found_osm = 0; big_street = Hash(40)
for r in roads:
    if r['kind'] in BIG and not r['tunnel'] and r['layer'] < 2:
        for a, b in zip(r['pts'], r['pts'][1:]): big_street.add((a, b, r['width'] / 2), seg_box(a, b, r['width'] / 2 + 9))
def guess_levels(ring, a, use, key):
    """No open source gives floors for these streets. Large lots and lots on a main road are built higher in this quarter."""
    n = zlib.crc32(key.encode()); c = mid(ring)
    if a < 28: return 1
    if use == 'school': return 1 if a < 90 else 2 + n % 2 if a < 400 else 4 + n % 2
    if any(closest(q, p, r)[0] < h + 9 for q in ring for p, r, h in big_street.near(q[0], q[1], q[0], q[1])):
        return 1 + n % 2 if a < 55 else 2 + n % 3 if a < 110 else 3 + n % 3 if a < 220 else 4 + n % 4 if a < 420 else 6 + n % 5
    if use == 'residential': return 1 + n % 2 if a < 60 else 2 + n % 3 % 2 if a < 95 else 3 + n % 3 if a < 150 else 4 + n % 2 if a < 700 else 5
    return 1 + n % 2 if a < 60 else 2 + n % 2 if a < 120 else 3 + n % 2 if a < 260 else 4 + n % 3
def add_other(raw, ring, holes, source, use=None):
    ring = tidy(ccw(ring)); q = record.get(raw) or {}; a = area(ring)
    lv = q.get('levels'); h = q.get('height'); known = 'height' if h else 'levels' if lv else 'estimated'
    lv = lv or (max(1, round((h - .8) / 3.3)) if h else guess_levels(ring, a, use, raw))
    buildings.append(dict(raw=raw, name=None, kind=use if use in ('school', 'residential') else 'yes', use=None, levels=int(lv), height=round(h or lv * 3.3 + .8, 1),
        heightSource=known, ring=ring, holes=holes, source=source, keep=raw in shop_ids))
for b in buildings:     # OSM buildings that the street survey measured again
    q = record.get(b['raw'])
    if not q: continue
    if q.get('ring'): b.update(ring=tidy(ccw(q['ring'])), holes=[], keep=True); found_osm += 1
    if q.get('levels'): b.update(levels=int(q['levels']), height=round(q.get('height') or q['levels'] * 3.3 + .8, 1), heightSource='height' if q.get('height') else 'levels')
note('OSM outlines replaced by the survey', found_osm)
solids = [shape(b['ring']) for b in buildings]; osm_tree = STRtree(solids)
def overlap(p, tree, shapes): return [(j, p.intersection(shapes[j]).area) for j in tree.query(p)]
overture = {}
for f in json.load(open(f'{CACHE}/overture-building.geojson'))['features']:
    pr = f['properties']
    if ((pr.get('sources') or [{}])[0]).get('dataset') == 'OpenStreetMap': continue
    if pr.get('is_underground'): skipped['overture underground'] += 1; continue
    g = f['geometry']
    for poly in ([g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']):
        ring = [xz(q[1], q[0]) for q in poly[0]][:-1]
        if len(ring) < 3 or abs(area(ring)) < 12: skipped['tiny'] += 1; continue
        if not all(within(q) for q in ring): skipped['outside'] += 1; continue
        if f['id'] not in overture: overture[f['id']] = ccw(ring)
def shop_side(ring, p):
    """Five metres of street before the wall that carries a shop. A traced outline that differs from the surveyed wall must not stand there."""
    n = len(ring); i = min(range(n), key=lambda k: closest(p, ring[k - 1], ring[k])[0] + (20 if math.dist(ring[k - 1], ring[k]) < 2 else 0))
    a, b = ring[i - 1], ring[i]; L = math.dist(a, b); nx_, nz_ = (b[1] - a[1]) / L * 5, -(b[0] - a[0]) / L * 5     # outward for a ring with positive area
    return Polygon([a, b, [b[0] + nx_, b[1] + nz_], [a[0] + nx_, a[1] + nz_]])
fronts = collections.defaultdict(list)
for path in sorted(glob.glob(os.path.join(ROOT, 'assets-src', 'city', 'shops', '*.json'))):
    for q in json.load(open(path))['shops']: fronts[q['building']].append(q['position'])
for i, q in record.items():
    if q.get('front'): fronts[i].append(mid(q['front']))
fixed_shapes = []; surveyed = 0; street_side = []; osm_ids = {b['raw'] for b in buildings}
for i in sorted(shop_ids):
    ring = fixed_ring.get(i) or overture.get(i)
    if ring is None or i in osm_ids: continue           # an OSM building, or one that checkShopFile reports
    add_other(i, ring, [], 'survey' if i in fixed_ring else 'overture'); surveyed += i in fixed_ring; fixed_shapes.append(shape(ring)); overture.pop(i, None); street_side += [shop_side(ccw(ring), p) for p in fronts[i]]
fixed_tree = STRtree(fixed_shapes); side_tree = STRtree(street_side); campus = next(shape(q['ring']) for q in areas if q['id'] == '26253960')
def pieces(p, minimum):
    """Solid parts of a shape, without tails and slivers."""
    q = p.buffer(-1.2, join_style=2).buffer(1.2, join_style=2, mitre_limit=2).simplify(.15)
    return [g for g in getattr(q, 'geoms', [q]) if not g.is_empty and g.area >= minimum]
placed = []         # VWorld and leftover Overture shapes
if WITH_VWORLD:
    ov_ids = list(overture); ov_shapes = [shape(overture[i]) for i in ov_ids]; ov_tree = STRtree(ov_shapes); taken = set(); found = collections.Counter()
    todo = []
    for v in json.load(open(f'{CACHE}/vworld-building.json'))['buildings']:
        p = shape(v['ring'], v['holes']); a = p.area
        if not all(within(q) for q in v['ring']): skipped['vworld outside'] += 1; continue
        if campus.contains(p.centroid) and v['kind'] in ('school', 'medical', 'public'): skipped['vworld on campus, left to the campus models'] += 1; continue
        hit = overlap(p, osm_tree, solids); o = sum(s for _, s in hit)
        if o > .3 * a or any(s > .5 * solids[j].area for j, s in hit): skipped['vworld already in osm'] += 1; continue
        parts = [p]
        for j, s in hit:
            if s > .05: parts = [g for t in parts for g in pieces(t.difference(solids[j].buffer(.05)), 14)]
        near = [j for j, s in overlap(p, fixed_tree, fixed_shapes) if s > .05]
        if near:
            for j in near: parts = [g for t in parts for g in pieces(t.difference(fixed_shapes[j].buffer(.05)), 30)]
            found['cut back behind a surveyed front' if parts else 'same building as a surveyed one'] += 1
        for j, s in overlap(p, side_tree, street_side):
            if s > .3: parts = [g for t in parts for g in pieces(t.difference(street_side[j]), 25)]
        for k, g in enumerate(sorted(parts, key=lambda g: -g.area)): todo.append((g, v['kind'], v['id'] + ('' if not k else f'-{k}')))
    todo.sort(key=lambda t: -t[0].area)
    for p, use, i in todo:
        best = max(((s, ov_ids[j]) for j, s in overlap(p, ov_tree, ov_shapes) if ov_ids[j] not in taken and s > .3 * min(p.area, ov_shapes[j].area)), default=None)
        if best: i = best[1]; taken.add(i)
        placed.append(p); add_other(i, [list(q) for q in p.exterior.coords[:-1]], [[list(q) for q in h.coords[:-1]] for h in p.interiors if Polygon(h).area > 25], 'vworld', use)
    tree = STRtree(placed)
    claimed = set()
    for q in seen_records:
        # The outline it stands on, or the nearest one within the error of a position read by eye.
        p = shape(q['ring']); near = [int(j) for j in tree.query(p.buffer(q['accuracy'])) if int(j) not in claimed and placed[j].area > .4 * p.area]
        j = max(near, key=lambda j: (p.intersection(placed[j]).area > .15 * p.area, p.intersection(placed[j]).area - 9 * p.distance(placed[j])), default=None)
        if j is None: found['survey outline without a match, ' + q['id']] += 1; continue
        claimed.add(j); buildings[len(buildings) - len(placed) + j].update(levels=q['levels'], height=q['height'], heightSource='levels', raw=q['id']); found['floors from the survey'] += 1
    note('vworld', dict(buildings=len(placed), overture_ids_kept=len(taken), **found))
else:
    for q in seen_records: record[q['id']] = q; add_other(q['id'], q['ring'], [], 'survey'); fixed_shapes.append(shape(q['ring']))
    fixed_tree = STRtree(fixed_shapes)
place_tree = STRtree(placed); left = 0
for i, ring in overture.items():
    p = shape(ring)
    if WITH_VWORLD and (i in taken or p.area < 100): skipped['overture outline the official map does not have'] += i not in taken; continue
    if any(s > .05 * p.area for t, l in ((osm_tree, solids), (fixed_tree, fixed_shapes), (place_tree, placed)) for _, s in overlap(p, t, l)): skipped['overture overlaps a better outline'] += 1; continue
    add_other(i, ring, [], 'overture'); left += 1
clash = [(a['raw'], b['raw'], round(s)) for i, a in enumerate(buildings) if a.get('keep') for b in buildings[i + 1:] if b.get('keep') and (s := shape(a['ring']).intersection(shape(b['ring'])).area) > 1]
note('surveyed outlines that overlap, m2', clash)
note('other footprints', dict(surveyed=surveyed, shop_buildings=len(fixed_shapes), overture_only=left))
for b in buildings: b['id'] = uid('b', b['raw']); b['area0'] = area(b['ring'])
key = lambda s: re.sub(r'[\W_]|안암점|고려대점|고대점|고려대본점', '', s.lower())
for f in json.load(open(f'{CACHE}/overture-place.geojson'))['features']:
    pr = f['properties']; name = (pr.get('names') or {}).get('primary'); lon, lat = f['geometry']['coordinates']; p = xz(lat, lon)
    if not name or (pr.get('confidence') or 0) < .5: skipped['weak place'] += 1; continue
    if not within(p): skipped['place outside'] += 1; continue
    if any(math.dist(p, q['p']) < 45 and key(name) and key(q['name']) and (key(name) in key(q['name']) or key(q['name']) in key(name)) for q in pois): skipped['duplicate place'] += 1; continue
    tax = pr.get('taxonomy') or {}; path = tax.get('hierarchy') or []
    retail = bool(path) and path[0] in ('food_and_drink', 'shopping') and not any('pharmac' in q or 'drug' in q for q in path)
    pois.append(dict(id=uid('p', f['id']), name=name, kind=tax.get('primary') or 'unknown', cuisine=None, p=p, sign=sign_ok(name, retail)))
note('features', dict(buildings=len(buildings), roads=len(roads), pois=len(pois), skipped=dict(skipped)))

# ---------------------------------------------------------------- roads against buildings
def solid(b): return b['raw'] != GATE           # the gate is two rows of pillars, people walk through it
house = Hash(24)
for b in buildings:
    if solid(b): house.add(b, bbox(b['ring']))
def edges_of(b):
    for r in [b['ring']] + b['holes']:
        for i in range(len(r)): yield r[i - 1], r[i]
def in_building(p, b): return inside(p, b['ring']) and not any(inside(p, h) for h in b['holes'])
def covered(a, b, pad=0):
    """Parameter intervals of segment ab that lie inside buildings."""
    L = math.dist(a, b); out = []
    if L < 1e-6: return out
    for h in house.near(*seg_box(a, b)):
        ts = sorted([0, 1] + [x[0] for p, q in edges_of(h) if (x := cross_at(a, b, p, q))])
        out += [(max(0, s - pad / L), min(1, e + pad / L)) for s, e in zip(ts, ts[1:]) if e - s > 1e-6 and in_building(lerp(a, b, (s + e) / 2), h)]
    out.sort(); merged = []
    for s, e in out:
        if merged and s <= merged[-1][1] + 1e-6: merged[-1][1] = max(e, merged[-1][1])
        else: merged.append([s, e])
    return merged
def clip_line(r, blocks):
    """Split a road by per-segment removed intervals. Returns the remaining (points, nodes) runs."""
    runs, cur_p, cur_n = [], [r['pts'][0]], [r['nodes'][0]]
    for i, (a, b) in enumerate(zip(r['pts'], r['pts'][1:])):
        for k, (s, e) in enumerate(blocks[i]):
            if cur_p:
                if s > 1e-6: cur_p.append(lerp(a, b, s)); cur_n.append((r['raw'], 'cut', i, k, 0))
                if len(cur_p) > 1: runs.append((cur_p, cur_n))
            cur_p, cur_n = ([lerp(a, b, e)], [(r['raw'], 'cut', i, k, 1)]) if e < 1 - 1e-6 else ([], [])
        if not cur_p:
            if not (blocks[i] and blocks[i][-1][1] >= 1 - 1e-6): cur_p, cur_n = [b], [r['nodes'][i + 1]]
            elif i + 2 < len(r['pts']) and not (blocks[i + 1] and blocks[i + 1][0][0] <= 1e-6): cur_p, cur_n = [b], [r['nodes'][i + 1]]
        else: cur_p.append(b); cur_n.append(r['nodes'][i + 1])
    if len(cur_p) > 1: runs.append((cur_p, cur_n))
    return runs
def length(p): return sum(math.dist(a, b) for a, b in zip(p, p[1:]))
def crosses(r, raw):
    """Does a street run through a building? Lines drawn a little off that only clip the corner of an unnamed outline do not count:
    there the outline gives way below."""
    run = 0
    for a, b, spans in zip(r['pts'], r['pts'][1:], raw):
        L = math.dist(a, b)
        for s, e in spans:
            p = lerp(a, b, (s + e) / 2)
            if any((h['name'] or h.get('keep')) and in_building(p, h) for h in house.near(*p, *p)): return True
            run = (run if s < 1e-6 else 0) + (e - s) * L
            if run > 9: return True
        if not spans or spans[-1][1] < 1 - 1e-6: run = 0
    return False
through = []; clipped = []; out = []
for r in roads:
    if r['layer'] >= 2 or r['tunnel'] and r['drive'] is False: out.append(r); continue
    pad = r['width'] / 2 + .15 if r['drive'] else .6
    raw = [covered(a, b) for a, b in zip(r['pts'], r['pts'][1:])]
    if not any(raw): out.append(r); continue
    if r['drive'] and not crosses(r, raw): clipped.append(r['raw']); out.append(r); continue
    through.append(r['raw'] + ('' if r['drive'] else ' (walk)'))
    for p, n in clip_line(r, [covered(a, b, pad) for a, b in zip(r['pts'], r['pts'][1:])]):
        if length(p) > (4 if r['drive'] else 1.5): out.append({**r, 'pts': p, 'nodes': n, 'tunnel': False})
roads = out
# Everything outside the terrain goes. Streets stop 8 m before the edge, so a car at the end of one has ground under every wheel.
out = []
for r in roads:
    m = 8 if r['drive'] and r['layer'] < 2 else 1
    if all(within(p, m) for p in r['pts']): out.append(r); continue
    blocks = []
    for a, b in zip(r['pts'], r['pts'][1:]):
        lo, hi = 0, 1
        for k, (mn, mx) in enumerate(((x0 + m, x1 - m), (z0 + m, z1 - m))):
            d = b[k] - a[k]
            if abs(d) < 1e-9:
                if not mn <= a[k] <= mx: lo, hi = 1, 0
            else: s, e = sorted(((mn - a[k]) / d, (mx - a[k]) / d)); lo, hi = max(lo, s), min(hi, e)
        blocks.append([[0, 1]] if lo >= hi else ([[0, lo]] if lo > 0 else []) + ([[hi, 1]] if hi < 1 else []))
    out += [{**r, 'pts': p, 'nodes': n} for p, n in clip_line(r, blocks) if length(p) > 2]
roads = out
note('ways cut where they entered a building', through); note('streets that clip an unnamed outline', len(clipped))

# One position per node, so ways that share a node keep sharing it while lines move.
P = {}; serial = 0
def fresh(p):
    """A new node that only generated geometry uses."""
    global serial
    serial += 1; P[('g', serial)] = list(p); return ('g', serial)
def densify(r, step):
    p, n = [r['pts'][0]], [r['nodes'][0]]
    for i, (a, b) in enumerate(zip(r['pts'], r['pts'][1:])):
        k = max(1, math.ceil(math.dist(a, b) / step))
        for j in range(1, k): p.append(lerp(a, b, j / k)); n.append(fresh(p[-1]))
        p.append(b); n.append(r['nodes'][i + 1])
    r['pts'], r['nodes'] = p, n
for r in roads:
    for p, n in zip(r['pts'], r['nodes']): P.setdefault(n, list(p))
surface_roads = [r for r in roads if r['drive'] and not r['tunnel'] and r['layer'] < 2]
walks = [r for r in roads if not r['drive'] and not r['tunnel']]
for r in surface_roads:
    if any(house.near(*seg_box(a, b, r['width'] / 2)) for a, b in zip(r['pts'], r['pts'][1:])): densify(r, 7)
def push(ways, need, rounds, limit, weight, frozen=()):
    """Move nodes until every segment keeps need(way) metres to buildings, sharing each correction with the neighbours."""
    home = {n: tuple(P[n]) for r in ways for n in r['nodes']}; nb = collections.defaultdict(set)
    for r in ways:
        for a, b in zip(r['nodes'], r['nodes'][1:]): nb[a].add(b); nb[b].add(a)
    for it in range(rounds):
        mv = collections.defaultdict(lambda: [0, 0, 0]); worst = 0
        for r in ways:
            want = need(r)
            for m, n in zip(r['nodes'], r['nodes'][1:]):
                a, b = P[m], P[n]
                for h in house.near(*seg_box(a, b, want)):
                    w = weight(h)
                    if not w: continue
                    for p, q in edges_of(h):
                        if max(p[0], q[0]) < min(a[0], b[0]) - want or min(p[0], q[0]) > max(a[0], b[0]) + want or max(p[1], q[1]) < min(a[1], b[1]) - want or min(p[1], q[1]) > max(a[1], b[1]) + want: continue
                        d, u, v = seg_seg(a, b, p, q)
                        if d >= want: continue
                        if d < .01:     # ends exactly on the wall: step away from the building
                            if cross_at(a, b, p, q) and min(math.dist(a, u), math.dist(b, u)) > .01: continue
                            c = mid(h['ring']); d = math.dist(u, c); g0 = want * w; f = m if math.dist(a, u) < math.dist(b, u) else n
                            e = mv[f]; e[0] += (u[0] - c[0]) / d * g0; e[1] += (u[1] - c[1]) / d * g0; e[2] += 1; worst = want; continue
                        g = (want - d) * w; ux, uz = (u[0] - v[0]) / d * g, (u[1] - v[1]) / d * g; L = math.dist(a, b) or 1; t = math.dist(a, u) / L
                        for node, f in ((m, 1 - t), (n, t)):
                            if f > .02: s = mv[node]; s[0] += ux * f; s[1] += uz * f; s[2] += f
                        worst = max(worst, want - d)
        for n, (dx, dz, f) in mv.items():
            if n not in frozen: P[n] = [P[n][0] + .6 * dx / f, P[n][1] + .6 * dz / f]
        moved = {n: (P[n][0] - home[n][0], P[n][1] - home[n][1]) for n in home}
        for n in home:
            if n in frozen or not nb[n]: continue
            ax = sum(moved[m][0] for m in nb[n]) / len(nb[n]); az = sum(moved[m][1] for m in nb[n]) / len(nb[n])
            dx, dz = .75 * moved[n][0] + .25 * ax, .75 * moved[n][1] + .25 * az; L = math.hypot(dx, dz); k = min(1, limit / L) if L else 0
            P[n] = [home[n][0] + dx * k, home[n][1] + dz * k]
        if worst < .02: break
def sync(ways):
    for r in ways: r['pts'] = [P[n] for n in r['nodes']]
push(surface_roads, lambda r: r['width'] / 2 + .2, 60, 4.5, lambda b: 1 if b['name'] or b.get('keep') or b['area0'] > 900 else .45)
sync(roads)
# A dead end that runs up to a wall stops where the carriageway still fits.
touch = collections.Counter(n for r in surface_roads for n in r['nodes']); shortened = []
def crowded(r, a, b): return any(seg_seg(a, b, p, q)[0] < r['width'] / 2 - .02 for h in house.near(*seg_box(a, b, r['width'] / 2)) for p, q in edges_of(h))
for r in surface_roads:
    for end in (0, -1):
        if touch[r['nodes'][end]] > 1: continue
        before = length(r['pts']); old = list(r['pts']), list(r['nodes'])
        while len(r['pts']) > 1 and before - length(r['pts']) < 9:
            a, b = (r['pts'][0], r['pts'][1]) if end == 0 else (r['pts'][-1], r['pts'][-2]); L = math.dist(a, b)
            if not crowded(r, a, a): break
            if L < .6:
                if len(r['pts']) == 2: break
                r['pts'].pop(end); r['nodes'].pop(end); continue
            r['pts'][end] = lerp(a, b, .5 / L); r['nodes'][end] = fresh(r['pts'][end])
        if crowded(r, r['pts'][end], r['pts'][end]): r['pts'], r['nodes'] = old     # squeezed along its whole length, not just at the end
        if before - length(r['pts']) > .1: shortened.append((r['raw'], round(before - length(r['pts']), 1)))
note('dead ends pulled back from walls', shortened)
# Named and surveyed buildings are never cut. Where a line cannot move far enough the carriageway gives way, only along that stretch.
narrowed = {}; whole = {q['road'] for path in glob.glob(os.path.join(ROOT, 'assets-src', 'city', 'shops', '*.json')) for q in json.load(open(path))['streets']} | {AMBULANCE_ROAD}
def narrow(r):
    w = r['width']; need = []
    for a, b in zip(r['pts'], r['pts'][1:]):
        gap = min((seg_seg(a, b, p, q)[0] for h in house.near(*seg_box(a, b, w / 2)) if h['name'] or h.get('keep') for p, q in edges_of(h)), default=99)
        need.append(round(max(2.4, 2 * gap - .1), 1) if gap < w / 2 - .1 else w)
    if min(need) == w: return [r]
    narrowed[r['raw']] = (w, min(need))
    if r['raw'] in whole: r['width'] = min(need); return [r]
    runs = []       # [first segment, last segment + 1, width]
    for i, v in enumerate(need):
        if runs and (runs[-1][2] < w) == (v < w): runs[-1][1] = i + 1; runs[-1][2] = min(v, runs[-1][2])
        else: runs.append([i, i + 1, v])
    k = 1
    while k < len(runs) - 1:        # no wide pocket shorter than a car and a half between two narrow stretches
        if runs[k][2] == w and length(r['pts'][runs[k][0]:runs[k][1] + 1]) < 8: runs[k - 1:k + 2] = [[runs[k - 1][0], runs[k + 1][1], min(runs[k - 1][2], runs[k + 1][2])]]
        else: k += 1
    return [{**r, 'width': v, 'pts': r['pts'][i:j + 1], 'nodes': r['nodes'][i:j + 1]} for i, j, v in runs]
roads = [q for r in roads for q in (narrow(r) if r['drive'] and not r['tunnel'] and r['layer'] < 2 else [r])]
surface_roads = [r for r in roads if r['drive'] and not r['tunnel'] and r['layer'] < 2]
note('roads narrowed beside named buildings', narrowed)
# Unnamed footprints lose the strip that lies on the carriageway: one straight cut per road segment.
cut = collections.Counter(); lost = []
seg_hash = Hash(24)
for r in surface_roads:
    for a, b in zip(r['pts'], r['pts'][1:]): seg_hash.add((a, b, r['width'] / 2, r), seg_box(a, b, r['width'] / 2))
def ring_gap(ring, a, b):
    if inside(a, ring) or inside(b, ring): return 0
    return min(seg_seg(a, b, ring[i - 1], ring[i])[0] for i in range(len(ring)))
for b in buildings:
    if b['name'] or b.get('keep') or not solid(b): continue
    ring = b['ring']; start = area(ring)
    for _ in range(16):
        worst = max(((h - ring_gap(ring, p, q), p, q, h) for p, q, h, r in seg_hash.near(*bbox(ring)) if math.dist(p, q) > .05), key=lambda w: w[0], default=(0,))
        if worst[0] < .1: break
        _, p, q, h = worst; L = math.dist(p, q); n = [-(q[1] - p[1]) / L, (q[0] - p[0]) / L]
        options = [tidy(halfplane(ring, [p[0] + s * n[0] * (h + .1), p[1] + s * n[1] * (h + .1)], [s * n[0], s * n[1]])) for s in (1, -1)]
        ring = max(options, key=lambda o: abs(area(o)) if len(o) > 2 else 0); cut[b['id']] += 1
        if len(ring) < 3 or abs(area(ring)) < 12: ring = None; break
    if ring is None or area(ring) < .25 * start: lost.append((b['id'], round(start))); b['ring'] = None; continue
    if cut[b['id']]: b['ring'] = ring; b['holes'] = [h for h in b['holes'] if all(inside(q, ring) for q in h)]
buildings = [b for b in buildings if b['ring']]
note('unnamed footprints trimmed', dict(count=sum(1 for v in cut.values() if v), dropped=lost))
house = Hash(24)
for b in buildings:
    if solid(b): house.add(b, bbox(b['ring']))

# ---------------------------------------------------------------- sidewalks
# Mapped sidewalks that were drawn on the carriageway move to the kerb first.
wide = Hash(24)
for r in surface_roads:
    if r['width'] >= 7: 
        for a, b in zip(r['pts'], r['pts'][1:]): wide.add((a, b, r['width'] / 2), seg_box(a, b, r['width'] / 2 + 2))
road_nodes = {n for r in surface_roads for n in r['nodes']}
for r in walks: densify(r, 10)
for r in walks:
    if r['kind'] != 'sidewalk': continue
    for n in r['nodes']:
        if n in road_nodes: continue
        p = P[n]; hit = min(((closest(p, a, b)[0] - h, a, b, h) for a, b, h in wide.near(p[0], p[1], p[0], p[1])), key=lambda q: q[0], default=None)
        if hit and hit[0] < 1.2:
            _, a, b, h = hit; d, t = closest(p, a, b); c = lerp(a, b, t)
            if d > .3: P[n] = [c[0] + (p[0] - c[0]) / d * (h + 1.3), c[1] + (p[1] - c[1]) / d * (h + 1.3)]
push(walks, lambda r: .75, 40, 3.5, lambda b: 1, road_nodes)
sync(walks)

on_road = Hash(24)
for r in surface_roads:
    for a, b in zip(r['pts'], r['pts'][1:]): on_road.add((a, b, r['width'] / 2, r), seg_box(a, b, r['width'] / 2 + 3))
have = Hash(24)
for r in walks:
    if r['kind'] in ('sidewalk', 'footway', 'pedestrian'):
        for a, b in zip(r['pts'], r['pts'][1:]): have.add((a, b), seg_box(a, b, 4))
def wall_gap(p, reach):
    best = reach
    for h in house.near(p[0] - reach, p[1] - reach, p[0] + reach, p[1] + reach):
        if in_building(p, h): return -1
        for a, b in edges_of(h): best = min(best, closest(p, a, b)[0])
    return best
def walk_blocked(a, b):
    return any(cross_at(a, b, p, q) for h in house.near(*seg_box(a, b)) for p, q in edges_of(h)) or any(in_building(a, h) for h in house.near(a[0], a[1], a[0], a[1]))
def resample(pts, step):
    """Even samples with unit tangents along a polyline."""
    L = length(pts); n = max(1, round(L / step)); out = []; i = 0; done = 0
    for k in range(n + 1):
        s = L * k / n
        while i < len(pts) - 2 and done + math.dist(pts[i], pts[i + 1]) < s: done += math.dist(pts[i], pts[i + 1]); i += 1
        a, b = pts[i], pts[i + 1]; d = math.dist(a, b) or 1; out.append((lerp(a, b, min(1, (s - done) / d)), [(b[0] - a[0]) / d, (b[1] - a[1]) / d]))
    return out
has_walk_side = lambda r: r['kind'] in BIG + ('unclassified',) and r['kind'] != 'trunk' or r['kind'] == 'residential' and r['width'] >= 5.9
made = []; room = collections.Counter()
for r in surface_roads:
    if not has_walk_side(r) or length(r['pts']) < 10: continue
    S5 = resample(r['pts'], 5)
    for side in (1, -1):
        run = []; w = 2.4 if r['kind'] in BIG else 1.6
        def close():
            """One way per stretch. Where a building leaves no room for a pavement people pass along the kerb; that part is not drawn."""
            pts = [q for q, _ in run]
            if length(pts) >= (12 if r['kind'] in BIG else 24):
                nodes = [fresh(q) for q in pts]; i = 0
                while i < len(pts) - 1:
                    j = i + 1; tight = run[i][1] or run[j][1]
                    while j < len(pts) - 1 and (run[j][1] or run[j + 1][1]) == tight: j += 1
                    made.append(dict(raw=f"{r['raw']}:{'R' if side > 0 else 'L'}", kind='link' if tight else 'sidewalk', name=r['name'], lanes=None, oneway=False, width=1.0 if tight else w, bridge=False, tunnel=False,
                        layer=0, drive=False, pts=[list(q) for q in pts[i:j + 1]], nodes=nodes[i:j + 1])); room['m along the kerb' if tight else 'm added'] += round(length(pts[i:j + 1])); i = j
            run.clear()
        for p, t in S5:
            bad = None
            for off, need, tight in ((r['width'] / 2 + w / 2 + .1, w / 2, False), (r['width'] / 2 + .75, .55, True), (r['width'] / 2 - .2, .28, True)):
                if tight and r['kind'] not in BIG: break
                q = [p[0] - t[1] * off * side, p[1] + t[0] * off * side]
                bad = not within(q, 1) and 'edge' or any(closest(q, a, b)[0] < (off - .4 if o is r else h + (.4 if tight else w / 2)) for a, b, h, o in on_road.near(q[0], q[1], q[0], q[1])) and 'road' \
                    or wall_gap(q, need + .1) < need and 'building' or any(closest(q, a, b)[0] < 2.6 for a, b in have.near(q[0], q[1], q[0], q[1])) and 'mapped already'
                if bad != 'building': break
            if bad: room[bad] += 1; close(); continue
            if run and (math.dist(run[-1][0], q) > 12 or walk_blocked(run[-1][0], q)): close()
            if not run or math.dist(run[-1][0], q) > 1.5: run.append((q, tight))
        close()
note('sidewalk samples', dict(room, ways=len(made)))

# Crossings on every arm of a junction between larger roads, unless one is mapped nearby.
arms = collections.defaultdict(list)
for r in surface_roads:
    for i, n in enumerate(r['nodes']):
        if i: arms[n].append((r, i, -1))
        if i < len(r['nodes']) - 1: arms[n].append((r, i, 1))
mapped = [mid(r['pts']) for r in walks if r['kind'] == 'crossing'] + [p['p'] for p in points if p['kind'] == 'crossing']
crossings = []
for n, a in arms.items():
    big = [x for x in a if x[0]['kind'] in BIG]
    if len(a) < 3 or not big: continue
    for r, i, d in big:
        if r['width'] < 6: continue
        back = max((o['width'] / 2 for o, _, _ in a if o is not r), default=5) + 3.5; j = i; run = 0; p = P[n]
        while 0 <= j + d < len(r['nodes']) and run + math.dist(P[r['nodes'][j]], P[r['nodes'][j + d]]) < back: run += math.dist(P[r['nodes'][j]], P[r['nodes'][j + d]]); j += d
        if not 0 <= j + d < len(r['nodes']): continue
        u, v = P[r['nodes'][j]], P[r['nodes'][j + d]]; L = math.dist(u, v); c = lerp(u, v, (back - run) / L); t = [(v[0] - u[0]) / L, (v[1] - u[1]) / L]; h = r['width'] / 2 + 1.3
        if any(math.dist(c, m) < max(18, h + 8) for m in mapped): continue
        ends = [[c[0] - t[1] * h * s, c[1] + t[0] * h * s] for s in (1, -1)]
        if any(wall_gap(q, .7) < .6 or not within(q, 1) or any(closest(q, a2, b2)[0] < h2 for a2, b2, h2, _ in on_road.near(q[0], q[1], q[0], q[1])) for q in ends): continue
        mapped.append(c); crossings.append(dict(raw=f"{r['raw']}:X{i}{'+' if d > 0 else '-'}", kind='crossing', name=r['name'], lanes=None, oneway=False, width=4, bridge=False, tunnel=False, layer=0, drive=False,
            pts=ends, nodes=[fresh(q) for q in ends])); points.append(dict(kind='crossing', name=None, ref=None, p=[round(c[0], 2), round(c[1], 2)]))
note('crossings added', len(crossings))
walks += made + crossings

# Lines that cross on the ground share a node there.
def level(r): return r['layer'] if r['bridge'] and not r['drive'] else 0
def planarize():
    index = Hash(16); segs = []
    for r in walks + surface_roads:
        if r['tunnel']: continue
        for i in range(len(r['nodes']) - 1):
            s = (r, i, r['nodes'][i], r['nodes'][i + 1]); segs.append(s); index.add(s, seg_box(P[s[2]], P[s[3]]))
    order = {id(s): k for k, s in enumerate(segs)}; add = collections.defaultdict(list); count = 0
    for s in segs:
        r, i, a, b = s
        if r['drive']: continue
        for o in index.near(*seg_box(P[a], P[b])):
            q, j, c, d = o
            if order[id(o)] <= order[id(s)] or {a, b} & {c, d} or level(r) != level(q): continue
            x = cross_at(P[a], P[b], P[c], P[d])
            if not x: continue
            t, u = x; la, lc = math.dist(P[a], P[b]), math.dist(P[c], P[d])
            ea = a if t * la < .5 else b if (1 - t) * la < .5 else None; ec = c if u * lc < .5 else d if (1 - u) * lc < .5 else None
            n = ec or ea or fresh(lerp(P[a], P[b], t)); count += 1
            if ea and ec: add[id(r), i].append((t, ec)); continue
            if not ea or ec: add[id(r), i].append((t, n))
            if not ec: add[id(q), j].append((u, n))
    for r in {id(s[0]): s[0] for s in segs}.values():
        nodes = []
        for i, n in enumerate(r['nodes']):
            nodes.append(n)
            for _, m in sorted(add.get((id(r), i), []), key=lambda q: q[0]):
                if m != nodes[-1]: nodes.append(m)
        r['nodes'] = [n for i, n in enumerate(nodes) if i == 0 or n != nodes[i - 1]]; r['pts'] = [P[n] for n in r['nodes']]
    return count
note('line crossings joined', planarize())

# Loose ends of walkways join the nearest walkable line: another walkway, or a street without a sidewalk.
def shared_street(r): return r['drive'] and not r['tunnel'] and r['layer'] < 2 and r['kind'] not in BIG
big_axis = Hash(24)
for r in surface_roads:
    if r['kind'] in BIG:
        for a, b in zip(r['pts'], r['pts'][1:]): big_axis.add((a, b), seg_box(a, b))
def over_big(a, b): return any(cross_at(a, b, p, q) for p, q in big_axis.near(*seg_box(a, b)))
def walk_ways(): return [r for r in walks if not r['tunnel']] + [r for r in surface_roads if shared_street(r)]
def insert(r, i, t):
    """Node on segment i of way r at parameter t, reusing an end that is close enough."""
    a, b = P[r['nodes'][i]], P[r['nodes'][i + 1]]; L = math.dist(a, b)
    if t * L < .8: return r['nodes'][i]
    if (1 - t) * L < .8: return r['nodes'][i + 1]
    p = lerp(a, b, t); n = fresh(p)
    r['nodes'].insert(i + 1, n); r['pts'].insert(i + 1, p); return n
def chain():
    """Ends of sidewalk pieces that nearly touch become one node."""
    ends = Hash(4); moved = 0; done = set()
    for r in made:
        for k in (0, -1): ends.add((r, k), (*P[r['nodes'][k]], *P[r['nodes'][k]]))
    for r in made:
        for k in (0, -1):
            n = r['nodes'][k]; p = P[n]
            if n in done: continue
            for o, q in ends.near(p[0] - 3.5, p[1] - 3.5, p[0] + 3.5, p[1] + 3.5):
                m = o['nodes'][q]
                if o is r or m in done or m == n or math.dist(p, P[m]) > 3.5 or walk_blocked(p, P[m]) or over_big(p, P[m]): continue
                o['nodes'][q] = n; o['pts'][q] = P[n]; done |= {n, m}; moved += 1; break
    return moved
def join(radius, only_ends):
    ways = walk_ways(); deg = collections.Counter(); comp = {}
    def find(n):
        while comp.setdefault(n, n) != n: comp[n] = comp[comp[n]]; n = comp[n]
        return n
    for r in ways:
        for a, b in zip(r['nodes'], r['nodes'][1:]): deg[a] += 1; deg[b] += 1; comp[find(a)] = find(b)
    index = Hash(16)
    for r in ways:
        for a, b in zip(r['nodes'], r['nodes'][1:]): index.add((r, a, b), seg_box(P[a], P[b]))
    todo = [n for r in ways if not r['drive'] for n in ((r['nodes'][0], r['nodes'][-1]) if only_ends else r['nodes'])]
    added = 0
    for n in dict.fromkeys(todo):
        if only_ends and deg[n] > 1: continue
        p = P[n]; best = []
        for r, a, b in index.near(p[0] - radius, p[1] - radius, p[0] + radius, p[1] + radius):
            if n in (a, b): continue
            d, t = closest(p, P[a], P[b])
            if d < radius and (find(a) != find(n) or only_ends): best.append((d, id(r), a, b, r, t))
        best.sort(key=lambda q: q[:2]); taken = 0; seen = set()
        for d, rid, a, b, r, t in best:
            if rid in seen or taken >= 1: continue
            q = lerp(P[a], P[b], t)
            if d > .3 and (walk_blocked(p, q) or over_big(p, q)): continue
            i = next((i for i in range(len(r['nodes']) - 1) if r['nodes'][i] == a and b in r['nodes'][i + 1:i + 40]), None)
            if i is None: continue
            sub = min(range(i, r['nodes'].index(b, i)), key=lambda k: closest(p, P[r['nodes'][k]], P[r['nodes'][k + 1]])[0]); t2 = closest(p, P[r['nodes'][sub]], P[r['nodes'][sub + 1]])[1]
            m = insert(r, sub, t2); seen.add(rid); taken += 1
            if m == n: continue
            comp[find(n)] = find(m); links.append(dict(raw=f'link:{len(links)}', kind='link', name=None, lanes=None, oneway=False, width=1.6, bridge=False, tunnel=False, layer=0, drive=False,
                pts=[list(p), list(P[m])], nodes=[n, m])); added += 1
    return added
links = []; note('sidewalk pieces chained', chain())
first = join(7, True); walks += links; made_links = len(links)
links = []; second = join(11, False); walks += links
note('walkway links', (first, second))
# People do not walk 260 m around to a spot 10 m away, or 150 m to the other side of a street. Every such pair gets a short link,
# or a zebra where a large road lies between.
streams = Hash(24)
for e in els:
    if e['type'] == 'way' and (e.get('tags') or {}).get('waterway') and e['tags'].get('tunnel') is None:
        g = line(e)
        for a, b in zip(g, g[1:]): streams.add((a, b), seg_box(a, b))
trunk = Hash(24)
for r in roads:
    if r['kind'].startswith('trunk'):
        for a, b in zip(r['pts'], r['pts'][1:]): trunk.add((a, b), seg_box(a, b))
def mend(around=260, over_road=150):
    net = collections.defaultdict(dict)
    for r in walk_ways():
        for a, b in zip(r['nodes'], r['nodes'][1:]):
            if a != b: L = math.dist(P[a], P[b]); net[a][b] = min(L, net[a].get(b, 1e9)); net[b][a] = net[a][b]
    on_big = {n for r in surface_roads if r['kind'] in BIG for n in r['nodes']}
    def reach(n, goal=None):
        d = {n: 0}; heap = [(0, n)]; tick = 0; order = {n: 0}; heap = [(0, 0, n)]
        while heap:
            c, _, u = heapq.heappop(heap)
            if c > d[u]: continue
            if u == goal or c > around: break
            for v, L in net[u].items():
                if c + L < d.get(v, 1e9): d[v] = c + L; tick += 1; heapq.heappush(heap, (c + L, tick, v))
        return d
    spots = Hash(28)
    for n in net: spots.add(n, (*P[n], *P[n]))
    todo = []
    for n in list(net):
        if n in on_big: continue
        p = P[n]; d = None; seen = set()
        for m in spots.near(p[0] - 28, p[1] - 28, p[0] + 28, p[1] + 28):
            if m in on_big or m in seen or m == n: continue
            seen.add(m); L = math.dist(p, P[m])
            if not 1 < L < 28 or repr(m) < repr(n): continue
            if d is None: d = reach(n)
            if d.get(m, 1e9) >= over_road: todo.append((L, repr(n), repr(m), n, m))
    count = collections.Counter()
    for L, _, _, n, m in sorted(todo, key=lambda t: t[:3]):
        a, b = P[n], P[m]; axes = [(p, q) for p, q in big_axis.near(*seg_box(a, b)) if cross_at(a, b, p, q)]
        if L > (28 if axes else 15) or walk_blocked(a, b) or any(cross_at(a, b, p, q) for p, q in (*streams.near(*seg_box(a, b)), *trunk.near(*seg_box(a, b)))): continue
        if axes and any(abs(math.cos(math.atan2(b[1] - a[1], b[0] - a[0]) - math.atan2(q[1] - p[1], q[0] - p[0]))) > .42 for p, q in axes): continue
        if reach(n, m).get(m, 1e9) < (over_road if axes else around): continue
        net[n][m] = net[m][n] = L; kind = 'crossing' if axes else 'link'; count[kind] += 1
        mended.append(dict(raw=f'mend:{len(mended)}', kind=kind, name=None, lanes=None, oneway=False, width=4 if axes else 1.6, bridge=False, tunnel=False, layer=0, drive=False, pts=[list(a), list(b)], nodes=[n, m]))
        if axes: c = lerp(a, b, .5); points.append(dict(kind='crossing', name=None, ref=None, p=[round(c[0], 2), round(c[1], 2)]))
    return dict(count)
mended = []; note('detours mended', mend()); walks += mended
own = {id(r) for r in walks}
roads = [r for r in roads if id(r) not in own] + walks
for r in roads:
    r['pts'] = [P[n] for n in r['nodes']]
    if not r['tunnel']: densify(r, 10)
    # drop repeated points that rounding would merge
    keep = [0] + [i for i in range(1, len(r['pts'])) if math.dist(r['pts'][i], r['pts'][i - 1]) > .02 or i == len(r['pts']) - 1]
    r['pts'] = [r['pts'][i] for i in keep]; r['nodes'] = [r['nodes'][i] for i in keep]
surface_roads = [r for r in roads if r['drive'] and not r['tunnel'] and r['layer'] < 2]
walks = [r for r in roads if not r['drive'] and not r['tunnel']]

# ---------------------------------------------------------------- terrain
H = [[elev(LAT0 - (z0 + j * STEP) / KY, LON0 + (x0 + i * STEP) / KX) for i in range(nx)] for j in range(nz)]
for _ in range(12):  # suppress rooftop bumps in the 30 m surface model (sigma about 14 m); separable 1-2-1 kernel
    H = [[(r[max(0, i - 1)] + 2 * r[i] + r[min(nx - 1, i + 1)]) / 4 for i in range(nx)] for r in H]
    H = [[(a + 2 * b + c) / 4 for a, b, c in zip(H[max(0, j - 1)], H[j], H[min(nz - 1, j + 1)])] for j in range(nz)]
def sample(p):
    """Height on the same triangles as Rapier: each cell is split from (x0, z1) to (x1, z0)."""
    fx = min(nx - 1.000001, max(0, (p[0] - x0) / STEP)); fz = min(nz - 1.000001, max(0, (p[1] - z0) / STEP)); i, j = int(fx), int(fz); fx -= i; fz -= j
    a, b, c, d = H[j][i], H[j][i + 1], H[j + 1][i], H[j + 1][i + 1]
    return a + (b - a) * fx + (c - a) * fz if fx + fz <= 1 else d + (c - d) * (1 - fx) + (b - d) * (1 - fz)
note('terrain', dict(grid=(nx, nz)))

# Measured heights (tools/survey_heights.json). Adding points, contours, pads or holes there needs no change here.
# points {x, z, y, radius, source, confidence}; contours {source, radius, lines: [{y, confidence, line}]}; pads {ring, y, blend}; holes {id, ring}.
survey = json.load(open(os.path.join(ROOT, 'tools', 'survey_heights.json')))
zero = sample([0, 0]); H = [[v - zero for v in r] for r in H]
controls = [(p['x'], p['z'], p['y'], p.get('confidence', .8), p.get('radius', 30)) for p in survey['points']]
for c in survey['contours']: controls += [(x, z, l['y'], l.get('confidence', .8), c.get('radius', 25)) for l in c['lines'] for x, z in l['line']]
controls = [c for c in controls if within(c)]
def blur(g, sigma):
    """Three box passes along both axes, close to a Gaussian of sigma metres."""
    r = max(1, round((math.sqrt(4 * (sigma / STEP) ** 2 + 1) - 1) / 2)); w = 2 * r + 1
    def rows(g):
        out = []
        for row in g:
            for _ in range(3):
                acc = sum(row[:r]); n = len(row); new = [0.0] * n
                for i in range(n):
                    if i + r < n: acc += row[i + r]
                    new[i] = acc / w
                    if i - r >= 0: acc -= row[i - r]
                row = new
            out.append(row)
        return out
    return [list(c) for c in zip(*rows([list(c) for c in zip(*rows(g))]))]
def fit_survey():
    """Successive correction: each pass spreads what is still wrong at the measured points over a smaller distance."""
    before = [sample(c) - c[2] for c in controls]; base_h = [r[:] for r in H]; peak = 0
    for sigma in (90, 45, 24, 13, 8, 8):
        num = [[0.0] * nx for _ in range(nz)]; den = [[0.0] * nx for _ in range(nz)]
        for x, z, y, conf, _ in controls:
            fx, fz = (x - x0) / STEP, (z - z0) / STEP; i, j = min(nx - 2, int(fx)), min(nz - 2, int(fz)); fx -= i; fz -= j; e = y - sample([x, z])
            for a, b, w in ((i, j, (1 - fx) * (1 - fz)), (i + 1, j, fx * (1 - fz)), (i, j + 1, (1 - fx) * fz), (i + 1, j + 1, fx * fz)): num[b][a] += w * conf * e; den[b][a] += w * conf
        num, den = blur(num, sigma), blur(den, sigma); floor = (STEP / sigma) ** 2 / (2 * math.pi) * (1e-6 if sigma == 90 else .2)
        for j in range(nz):
            for i in range(nx): H[j][i] += num[j][i] / (den[j][i] + floor)
    # Distance to the surveyed area, then a smooth fade back to the elevation model.
    far = [[1e9] * nx for _ in range(nz)]
    for x, z, _, _, radius in controls: i, j = round((x - x0) / STEP), round((z - z0) / STEP); far[j][i] = min(far[j][i], -radius)
    for order_ in (1, -1):
        for j in range(nz)[::order_]:
            for i in range(nx)[::order_]:
                for dj, di, d in ((-order_, 0, STEP), (0, -order_, STEP), (-order_, -order_, STEP * 1.414), (-order_, order_, STEP * 1.414)):
                    if 0 <= j + dj < nz and 0 <= i + di < nx and far[j + dj][i + di] + d < far[j][i]: far[j][i] = far[j + dj][i + di] + d
    for j in range(nz):
        for i in range(nx): k = 1 - min(1, max(0, far[j][i] / survey['fade'])); k = k * k * (3 - 2 * k); H[j][i] = base_h[j][i] + (H[j][i] - base_h[j][i]) * k
    after = [sample(c) - c[2] for c in controls]; rms = lambda e: round(math.sqrt(sum(v * v for v in e) / len(e)), 2)
    note('survey', dict(controls=len(controls), rms_before=rms(before), rms_after=rms(after), worst_after=round(max(map(abs, after)), 1), points=[(p['x'], p['z'], p['y'], round(sample([p['x'], p['z']]), 1)) for p in survey['points']]))
fit_survey()
survey_pads = {}
for p in survey['pads']:
    box = bbox(p['ring']); m = p.get('blend', 6)
    for j in range(max(0, math.ceil((box[1] - m - z0) / STEP)), min(nz - 1, int((box[3] + m - z0) / STEP)) + 1):
        for i in range(max(0, math.ceil((box[0] - m - x0) / STEP)), min(nx - 1, int((box[2] + m - x0) / STEP)) + 1):
            q = (x0 + i * STEP, z0 + j * STEP); d = 0 if inside(q, p['ring']) else min(closest(q, p['ring'][k - 1], p['ring'][k])[0] for k in range(len(p['ring'])))
            if d < m or d == 0: k = 1 - d / m if m else 1; k = k * k * (3 - 2 * k); H[j][i] += (p['y'] - H[j][i]) * k
            if d == 0: survey_pads[j, i] = p['y']

gy, adj, segs = {}, collections.defaultdict(list), []
for r in surface_roads:
    g = AMBULANCE_GRADE if r['raw'] == AMBULANCE_ROAD else GRADE
    for m, n in zip(r['nodes'], r['nodes'][1:]):
        d = math.dist(P[m], P[n])
        if d < .01: continue
        adj[m].append((n, d)); adj[n].append((m, d)); segs.append((m, n, d, r['width'] / 2, g, r))
for n in adj: gy[n] = sample(P[n])
# Streets as drivers see them: at each junction the straightest pair of arms is one line, side streets end on it.
def chains():
    at = collections.defaultdict(list)
    for k, (a, b, d, _, _, r) in enumerate(segs): at[a].append((k, b, r)); at[b].append((k, a, r))
    mate = {}
    for n, arms_ in at.items():
        pairs = []
        for i in range(len(arms_)):
            for j in range(i):
                (k, p, r), (l, q, o) = arms_[i], arms_[j]
                turn = math.pi - spread(bearing(P[n], P[p]), bearing(P[n], P[q]))
                if turn < (2.6 if r is o else .9): pairs.append((turn + (0 if r is o else .15 if r['name'] == o['name'] else .5) + abs(r['width'] - o['width']) * .03, k, l))
        for _, k, l in sorted(pairs):
            if (k, n) not in mate and (l, n) not in mate and k != l: mate[k, n] = l; mate[l, n] = k
    out, used = [], set()
    def follow(k, n):
        line = []
        while k is not None and k not in used:
            used.add(k); a, b = segs[k][:2]; n = b if n == a else a; line.append((k, n)); k = mate.get((k, n))
        return line
    for k, (a, b, *_) in enumerate(segs):
        if k in used: continue
        ahead = follow(k, a); used.discard(k); back = follow(k, b)[1:] if (k, a) in mate else []; used.add(k)
        nodes = [n for _, n in reversed(back)] + [a] + [n for _, n in ahead]; ks = [q for q, _ in reversed(back)] + [q for q, _ in ahead]
        out.append((max(segs[q][3] for q in ks), sum(segs[q][2] for q in ks), nodes, [segs[q][2] for q in ks], ks))
    return sorted(out, key=lambda c: (-c[0], -c[1]))
def bearing(c, p): return math.atan2(p[1] - c[1], p[0] - c[0])
def spread(a, b): return abs((a - b + math.pi) % (2 * math.pi) - math.pi)
lines_ = chains(); rank = {k: i for i, c in enumerate(lines_) for k in c[4]}
# Where a street meets a more important line it takes the height of that carriageway, and its own slope starts at the kerb.
wider = Hash(24); level_with = []
for k, s in enumerate(segs): wider.add((k, *s), seg_box(P[s[0]], P[s[1]], s[3] + 8))
CROSSING = .8       # lines closer to parallel than this cosine are neighbours, not a junction
tail = {}           # distance from a segment to the nearer end of its line
for _, total, _, ds, ks in lines_:
    run = 0
    for q, d in zip(ks, ds): tail[q] = min(run + d / 2, total - run - d / 2); run += d
def under(p, own, half_own, along, passing=False, name=None):
    """The most important other carriageway at p, as a point on its centre line."""
    best = None
    for k, a, b, _, h, _, o in wider.near(p[0], p[1], p[0], p[1]):
        if name and o['oneway'] and o['name'] == name and rank[k] < own and abs(math.cos(bearing(P[a], P[b]) - along)) > .8:
            d, t = closest(p, P[a], P[b])       # the two halves of a divided road share one surface
            if d < h + half_own + 2 and (best is None or (rank[k], d) < best[0]): best = ((rank[k], d), a, b, t)
            continue
        if passing and segs[k][5]['kind'] not in BIG: continue      # two small streets that cross share the slope
        if rank[k] >= own or h <= half_own + .25 and abs(math.cos(bearing(P[a], P[b]) - along)) > CROSSING: continue
        d, t = closest(p, P[a], P[b])
        if d < h and (best is None or (rank[k], d) < best[0]): best = ((rank[k], d), a, b, t)
    return best
for k, (a, b, d, hw, g, r) in enumerate(segs):
    along = bearing(P[a], P[b]); go = tail[k] > 12 and r['kind'] not in BIG; half = r['name'] if r['oneway'] else None; ua, ub = under(P[a], rank[k], hw, along, go, half), under(P[b], rank[k], hw, along, go, half)
    for n, u in ((a, ua), (b, ub)):
        if u and n not in u[1:3]: level_with.append((n, *u[1:]))
    if ua or ub:
        free_len = sum(1 for q in range(20) if not under(lerp(P[a], P[b], (q + .5) / 20), rank[k], hw, along, go)) / 20 * d
        segs[k] = (a, b, d, hw, g * max(free_len - .5, 0) / d + .02, r)
for _ in range(40): gy = {n: .5 * y + .5 * sum(gy[m] / max(d, 2) for m, d in adj[n]) / sum(1 / max(d, 2) for _, d in adj[n]) for n, y in gy.items()}
# Streets that run close together may differ in height only as much as the bank between them can carry.
bank = Hash(16); banks = []
for m in adj: bank.add(m, (P[m][0], P[m][1], P[m][0], P[m][1]))
half = {}
for a, b, _, hw, _, _ in segs: half[a] = max(half.get(a, 0), hw); half[b] = max(half.get(b, 0), hw)
seen_pairs = set()
for m in adj:
    x, z = P[m]
    for n in bank.near(x - 24, z - 24, x + 24, z + 24):
        if n == m or (n, m) in seen_pairs or (m, n) in seen_pairs: continue
        d = math.dist(P[m], P[n])
        if d > 20: continue
        seen_pairs.add((m, n)); banks.append((m, n, max(d - half[m] - half[n] - 2, 0) * .7 + min(d, half[m] + half[n] + 2) * .14))
rink = next(b for b in buildings if b['id'] == RINK); rink_side = []
near_rink = [(ring_gap(rink['ring'], P[n], P[n]) - half[n], n) for n in adj if math.dist(P[n], mid(rink['ring'])) < 110]
door = [gy[n] for d, n in near_rink if d < 8]; rink_level = sum(door) / len(door)
rink_side = [(n, max(0, d - 6) * .3 + .15) for d, n in near_rink if d < 40]
def limit_grades():
    for it in range(1500):
        moved = 0
        for a, b, d, _, g, _ in segs:
            e = gy[a] - gy[b]; x = abs(e) - g * d
            if x > .001: s = math.copysign(x / 2, e); gy[a] -= s; gy[b] += s; moved = max(moved, x)
        for a, b, most in banks:
            e = gy[a] - gy[b]
            if e > most: s = (e - most) / 2
            elif e < -most: s = (e + most) / 2
            else: continue
            gy[a] -= s; gy[b] += s; moved = max(moved, abs(s) * 2)
        for n, a, b, t in level_with:
            e = gy[n] - gy[a] - (gy[b] - gy[a]) * t; moved = max(moved, abs(e) * .5); gy[n] -= e * .8; gy[a] += e * .2; gy[b] += e * .2
        for n, most in rink_side:
            e = gy[n] - rink_level
            if abs(e) > most: gy[n] = rink_level + math.copysign(most, e)
        if moved < .02: return it + 1
    return it + 1       # the finished grades are checked below
pinned = {n: u for n, *u in level_with}
near_control = Hash(16)
for c in controls: near_control.add(c, (c[0], c[1], c[0], c[1]))
measured = {n for n in gy if any(math.dist(P[n], c[:2]) < 14 for c in near_control.near(P[n][0] - 14, P[n][1] - 14, P[n][0] + 14, P[n][1] + 14))}
def smooth(wave):
    """Smoothing spline along every line, wider and longer lines first. Waves much shorter than `wave` metres disappear."""
    done = {}
    for _, total, nodes, ds, ks in lines_:
        slow = sum(segs[k][2] for k in ks if segs[k][5]['kind'] == 'service') > .6 * total     # campus lanes follow the ground more closely
        stiff = (max(45, min(min(wave, 70) if slow else wave, total * .6)) / (2 * math.pi)) ** 4
        n = len(nodes); w = []; t = []
        for i, m in enumerate(nodes):
            if m in done: w.append(1e7); t.append(done[m])
            elif m in pinned and pinned[m][0] in done and pinned[m][1] in done: a, b, f = pinned[m]; w.append(1e7); t.append(done[a] + (done[b] - done[a]) * f)
            else: w.append(((ds[i - 1] if i else 0) + (ds[i] if i < n - 1 else 0)) / 2 * (3 if m in measured else 1)); t.append(gy[m])
        d0, d1, d2 = list(w), [0.0] * n, [0.0] * n; rhs = [a * b for a, b in zip(w, t)]
        for i in range(1, n - 1):
            p, q = max(ds[i - 1], .3), max(ds[i], .3); c = 2 / (p + q); u = (c / p, -c / p - c / q, c / q); k = stiff * (p + q) / 2
            d0[i - 1] += k * u[0] * u[0]; d0[i] += k * u[1] * u[1]; d0[i + 1] += k * u[2] * u[2]
            d1[i - 1] += k * u[0] * u[1]; d1[i] += k * u[1] * u[2]; d2[i - 1] += k * u[0] * u[2]
        # LDL^T of the five-diagonal system
        D, L1, L2, z = [0.0] * n, [0.0] * n, [0.0] * n, [0.0] * n
        for i in range(n):
            D[i] = d0[i] - (L1[i - 1] ** 2 * D[i - 1] if i else 0) - (L2[i - 2] ** 2 * D[i - 2] if i > 1 else 0)
            if i < n - 1: L1[i] = (d1[i] - (L1[i - 1] * L2[i - 1] * D[i - 1] if i else 0)) / D[i]
            if i < n - 2: L2[i] = d2[i] / D[i]
            z[i] = rhs[i] - (L1[i - 1] * z[i - 1] if i else 0) - (L2[i - 2] * z[i - 2] if i > 1 else 0)
        y = [0.0] * n
        for i in range(n - 1, -1, -1): y[i] = z[i] / D[i] - (L1[i] * y[i + 1] if i < n - 1 else 0) - (L2[i] * y[i + 2] if i < n - 2 else 0)
        for m, v in zip(nodes, y): done.setdefault(m, v)
    gy.update(done)
# From long waves to short: the early passes settle the overall shape, the last ones only round what the grade limit left.
passes = []
for wave in (250, 200, 150, 110, 90, 60): passes.append(limit_grades()); smooth(wave)
note('street lines', dict(count=len(lines_), longest=[round(c[1]) for c in sorted(lines_, key=lambda c: -c[1])[:3]]))
note('road grade passes', passes)

natural = [row[:] for row in H]
def grid_box(box, m): return range(max(0, math.ceil((box[1] - m - z0) / STEP)), min(nz - 1, int((box[3] + m - z0) / STEP)) + 1), range(max(0, math.ceil((box[0] - m - x0) / STEP)), min(nx - 1, int((box[2] + m - x0) / STEP)) + 1)
fixed = {}; road_near = {}
for k, (a, b, d, hw, _, _) in enumerate(segs):
    rows, cols = grid_box(seg_box(P[a], P[b]), hw + 4)
    for j in rows:
        for i in cols:
            q, t = closest((x0 + i * STEP, z0 + j * STEP), P[a], P[b]); q -= hw; seen = road_near.setdefault((j, i), {})
            if q < 4 and q < seen.get(rank[k], (99,))[0]: seen[rank[k]] = (q, gy[a] + (gy[b] - gy[a]) * t)
# Where several streets reach a grid point their heights blend, so the surface has no step between them.
for k, seen in road_near.items():
    if not seen: continue
    top = min(seen)     # on its own carriageway the more important line decides
    w = [((4 if lines_[top][0] > 4 else 1.5) if n == top and q < .5 else 1) / (max(q, 0) + .4) ** 2 for n, (q, _) in seen.items()]; fixed[k] = sum(a * y for a, (_, y) in zip(w, seen.values())) / sum(w)
# Two small streets that cross on a slope share one inclined plane, otherwise the steeper one would hit a flat step.
spots = collections.defaultdict(list)
for idx, (h, _, nodes, _, _) in enumerate(lines_):
    for i in range(1, len(nodes) - 1): spots[nodes[i]].append((idx, i))
def tangent(nodes, i):
    a = b = i
    while a > 0 and math.dist(P[nodes[a]], P[nodes[i]]) < 6: a -= 1
    while b < len(nodes) - 1 and math.dist(P[nodes[b]], P[nodes[i]]) < 6: b += 1
    p, q = P[nodes[a]], P[nodes[b]]; L = math.dist(p, q); return (q[0] - p[0]) / L, (q[1] - p[1]) / L, (gy[nodes[b]] - gy[nodes[a]]) / L
planes = 0
for n, at in spots.items():
    if len(at) != 2 or any(lines_[idx][0] > 4 for idx, _ in at): continue
    (ax, az, s1), (bx, bz, s2) = (tangent(lines_[idx][2], i) for idx, i in at); det = ax * bz - az * bx
    if abs(det) < .6 or max(abs(s1), abs(s2)) < .03: continue
    gx, gz = (s1 * bz - s2 * az) / det, (ax * s2 - bx * s1) / det; planes += 1; rows, cols = grid_box((*P[n], *P[n]), 12)
    for j in rows:
        for i in cols:
            if not road_near.get((j, i)): continue
            dx, dz = x0 + i * STEP - P[n][0], z0 + j * STEP - P[n][1]; k = 1 - min(1, max(0, (math.hypot(dx, dz) - 5) / 7)); k = k * k * (3 - 2 * k)
            fixed[j, i] += (gy[n] + gx * dx + gz * dz - fixed[j, i]) * k
road_near = {k: (min(seen.values())[0], fixed[k]) for k, seen in road_near.items() if seen}
# Building pads. A pad is level when its ground stays within 3 m of the middle; steeper sites keep the rest of their slope so no cliff appears.
pads = {}; rink_nodes = set()
def pad(b, full):
    rows, cols = grid_box(bbox(b['ring']), 6); nodes = []
    for j in rows:
        for i in cols:
            p = (x0 + i * STEP, z0 + j * STEP)
            if inside(p, b['ring']) or min(closest(p, b['ring'][k - 1], b['ring'][k])[0] for k in range(len(b['ring']))) < 5.7: nodes.append((j, i))
    if full: rink_nodes.update(nodes)
    ys = sorted([fixed[k] for k in nodes if k in fixed] or [natural[j][i] for j, i in nodes]); level = ys[len(ys) // 2]
    if full: level = rink_level
    near = [natural[j][i] for j, i in nodes]; half = max(max(near) - level, level - min(near), .01); f = 0 if full else max(0, 1 - 3 / half)
    pads[b['id']] = dict(level=level, spread=round(max(near) - min(near), 1), flat=f == 0)
    for j, i in nodes:
        if full or (j, i) not in fixed: fixed[j, i] = level + (natural[j][i] - level) * f
big = sorted((b for b in buildings if solid(b) and b['id'] != RINK and b['raw'] not in HOSPITAL and area(b['ring']) >= 500), key=lambda b: area(b['ring']))
for b in big: pad(b, False)
pad(rink, True)
for k, y in survey_pads.items():
    if road_near.get(k, (99,))[0] > 1: fixed[k] = y
# Everything between the fixed nodes follows the natural ground plus a displacement that fades smoothly to zero.
D = {k: y - natural[k[0]][k[1]] for k, y in fixed.items()}; free = {}; front = list(fixed)
for ring in range(1, 9):
    nxt = []
    for j, i in front:
        for k in ((j + 1, i), (j - 1, i), (j, i + 1), (j, i - 1)):
            if 0 <= k[0] < nz and 0 <= k[1] < nx and k not in fixed and k not in free: free[k] = ring; nxt.append(k)
    front = nxt
E = dict.fromkeys(free, 0.0); E.update(D); order = list(free)
for it in range(80):
    for j, i in order if it % 2 == 0 else reversed(order):
        s = E.get((j + 1, i), 0) + E.get((j - 1, i), 0) + E.get((j, i + 1), 0) + E.get((j, i - 1), 0); E[j, i] = s / 4.08
for (j, i), d in E.items(): H[j][i] = natural[j][i] + d
# The grid only approximates the street lines, by up to 17 cm where several meet, and a car feels that as a bump. Spread what is
# still off along every centre line over the corners of its triangle until the surface carries the line itself.
def corners(p):
    fx, fz = (p[0] - x0) / STEP, (p[1] - z0) / STEP; i, j = min(nx - 2, max(0, int(fx))), min(nz - 2, max(0, int(fz))); fx -= i; fz -= j
    return (((j, i), 1 - fx - fz), ((j, i + 1), fx), ((j + 1, i), fz)) if fx + fz <= 1 else (((j + 1, i + 1), fx + fz - 1), ((j + 1, i), 1 - fx), ((j, i + 1), 1 - fz))
marks = []
for k, (a, b, d, hw, _, _) in enumerate(segs):
    along = bearing(P[a], P[b]); n = max(1, round(d / 1.5))
    for q in range(n):
        p = lerp(P[a], P[b], (q + .5) / n)
        if under(p, rank[k], hw, along): continue      # the more important carriageway decides here
        c = corners(p)
        if any(v in rink_nodes for v, _ in c): continue
        marks.append((c, gy[a] + (gy[b] - gy[a]) * (q + .5) / n, sum(w * w for _, w in c)))
def off_line(): e = sorted(abs(y - sum(H[j][i] * w for (j, i), w in c)) for c, y, _ in marks); return [round(e[int(len(e) * q)] * 100, 1) for q in (.5, .95, .999)]
def fit_lines():
    before = off_line()
    for it in range(60):
        for c, y, n2 in marks if it % 2 == 0 else reversed(marks):
            e = (y - sum(H[j][i] * w for (j, i), w in c)) * .7 / n2
            for (j, i), w in c: H[j][i] += e * w
    return before, off_line()
fit_first = fit_lines()
# No bank steeper than BANK along a grid line. Roads and the rink stay where they are.
BANK = .55 * STEP
held = {k for k, (q, _) in road_near.items() if q < 2.5} | {k for k in fixed if k in rink_nodes}
work = [(j, i) for j in range(nz) for i in range(nx)]
for bank_pass in range(600):
    nxt = set()
    if bank_pass == 300: held = {k for k in held if k in rink_nodes or road_near.get(k, (99,))[0] < .5}
    for j, i in work:
        for k in ((j + 1, i), (j, i + 1), (j - 1, i), (j, i - 1)):
            if not (0 <= k[0] < nz and 0 <= k[1] < nx): continue
            e = H[j][i] - H[k[0]][k[1]]; x = abs(e) - BANK
            if x < .02: continue
            u, v = (j, i) in held, k in held
            if u and v: continue
            s = math.copysign(x, e); a, b = (0, 1) if u else (1, 0) if v else (.5, .5)
            H[j][i] -= s * a; H[k[0]][k[1]] += s * b
            for w in ((j, i), k): nxt.update((w[0] + dj, w[1] + di) for dj, di in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)) if 0 <= w[0] + dj < nz and 0 <= w[1] + di < nx)
    work = sorted(nxt)
    if not work: break
note('surface off the street lines, cm at 50, 95, 99.9%', dict(before_banks=fit_first, after_banks=fit_lines()))   # easing the banks moved some road corners
# Heights already count from the ground outside the main gate, so nothing is subtracted here.
H = [[round(v, 2) for v in row] for row in H]
def grade(a, b): return abs(sample(a) - sample(b)) / (math.dist(a, b) or 1)
finished = []
for a, b, d, _, g, r in segs:
    if d > 2: finished.append((grade(P[a], P[b]), r))
def roughness(pts):
    """RMS of what an 11 m moving average leaves of the ground along a line: what a car at 40 km/h feels."""
    y = [sample(p) for p, _ in resample(pts, .5)]; n = 23
    if len(y) < 2 * n: return 0
    acc = [0]
    for v in y: acc.append(acc[-1] + v)
    e = [y[k + n // 2] - (acc[k + n] - acc[k]) / n for k in range(len(y) - n + 1)]; return math.sqrt(sum(v * v for v in e) / len(e))
rough = sorted(((round(roughness(r['pts']) * 100, 2), r['raw'], r['name'], [round(v) for v in r['pts'][0]], [round(v) for v in r['pts'][-1]]) for r in surface_roads if length(r['pts']) > 40), key=lambda q: -q[0])
note('road roughness in cm RMS', dict(roads=len(rough), over_2=sum(q[0] > 2 for q in rough), median=rough[len(rough) // 2][0], worst=rough[:10]))
amb = max(g for g, r in finished if r['raw'] == AMBULANCE_ROAD)
note('survey points, off by', [(p['x'], p['z'], p['y'], round(sample([p['x'], p['z']]) - p['y'], 1)) for p in survey['points']])
e_ = sorted(abs(sample(c) - c[2]) for c in controls); note('contours, metres off at 50, 90, 97%', [round(e_[int(len(e_) * q)], 2) for q in (.5, .9, .97)])
note('roads over 20%', sorted([(round(g, 2), r["raw"], r['kind']) for g, r in finished if g > .2], reverse=True)[:12])
if amb > .12 or sum(g > .2 for g, _ in finished) > 5: sys.exit(f'road grades out of bounds: ambulance ramp {amb:.3f}, over 20%: {[(round(g, 2), r["raw"]) for g, r in finished if g > .2]}')
cliffs = []
for j in range(nz - 1):
    for i in range(nx - 1):
        a, b, c, d = H[j][i], H[j][i + 1], H[j + 1][i], H[j + 1][i + 1]
        s = max(math.hypot(b - a, c - a), math.hypot(d - c, d - b)) / STEP
        if s > .8: cliffs.append((round(s, 2), round(x0 + (i + .5) * STEP), round(z0 + (j + .5) * STEP)))
ys = [sample(q) for q in rink['ring']]
if '--debug' in sys.argv:
    for r in surface_roads:
        if r['raw'] in sys.argv:
            run = 0; print(r['raw'], r['width'])
            for i, n in enumerate(r['nodes']):
                if i: run += math.dist(P[r['nodes'][i - 1]], P[n])
                g = (P[n][0] - x0) / STEP, (P[n][1] - z0) / STEP; print(f"  {run:6.1f} m ({P[n][0]:.0f}, {P[n][1]:.0f}) natural {natural[round(g[1])][round(g[0])]:6.2f} profile {gy[n]:6.2f} ground {sample(P[n]):6.2f} arms {len(adj[n])}")
note('finished roads', dict(bank_passes=bank_pass, pairs=len(banks), over_15=sum(g > .15 for g, _ in finished), over_20=sum(g > .2 for g, _ in finished), worst=[(round(g, 2), r['raw'], r['name'], [round(v) for v in r['pts'][0]]) for g, r in sorted(finished, key=lambda q: -q[0])[:5]], of=len(finished), ambulance=round(amb, 3)))
note('steep ground above 80%', dict(cells=len(cliffs), worst=sorted(cliffs, reverse=True)[:8]))
note('inclined crossings', planes)
note('pads', dict(count=len(pads), level=sum(p['flat'] for p in pads.values()), rink_range=round(max(ys) - min(ys), 2), rink=round(sum(ys) / len(ys), 2)))

# ---------------------------------------------------------------- stairs
def steepest(a, b):
    """Largest grade over any 3 m stretch of the segment."""
    L = math.dist(a, b)
    if L <= 3: return grade(a, b)
    n = math.ceil(L - 3); return max(grade(lerp(a, b, (L - 3) * k / n / L), lerp(a, b, ((L - 3) * k / n + 3) / L)) for k in range(n + 1))
stairs = 0; out = []
for r in roads:
    if r['drive'] or r['tunnel'] or r['bridge'] or r['kind'] in ('steps', 'crossing'): out.append(r); continue
    steep = [steepest(a, b) > STAIR_GRADE for a, b in zip(r['pts'], r['pts'][1:])]
    if not any(steep): out.append(r); continue
    s = 0
    for i in range(1, len(steep) + 1):
        if i == len(steep) or steep[i] != steep[s]:
            out.append({**r, 'kind': 'steps' if steep[s] else r['kind'], 'pts': r['pts'][s:i + 1], 'nodes': r['nodes'][s:i + 1]}); stairs += steep[s]; s = i
roads = out; walks = [r for r in roads if not r['drive'] and not r['tunnel']]
note('steep walkway pieces turned into stairs', dict(pieces=stairs, steepest=round(max(grade(a, b) for r in walks for a, b in zip(r['pts'], r['pts'][1:]) if math.dist(a, b) > 1), 2)))

# ---------------------------------------------------------------- navigation graph
shown, shown_at = [], {}    # roads as written to world.json, and where each input line starts
F_DRIVE, F_WALK, F_SIGNAL, F_MAIN_DRIVE, F_MAIN_WALK = 1, 2, 4, 8, 16
E_DRIVE, E_WALK, E_CROSS, E_STAIRS, E_SIDEWALK, E_A, E_B = 1, 2, 4, 8, 16, 32, 64
NONE = 0xffffffff
lane = Hash(24)
for r in surface_roads:
    for a, b in zip(r['pts'], r['pts'][1:]): lane.add((a, b, r['width'] / 2, r['kind'] in BIG), seg_box(a, b, r['width'] / 2))
def carriageway(p, big_only):
    return any((b_ or not big_only) and closest(p, a, b)[0] < h - .3 for a, b, h, b_ in lane.near(p[0], p[1], p[0], p[1]))
def fits(a, b):
    """Room for a car: a metre to every wall on both sides."""
    return not any(seg_seg(a, b, p, q)[0] < 1.05 for h in house.near(*seg_box(a, b, 1.05)) for p, q in edges_of(h))
too_narrow = collections.Counter()
edge = {}   # (from, to) -> [length, half width, speed, flags, lanes, road index]
dropped = collections.Counter()
def put(a, b, L, hw, speed, flags, lanes, idx):
    e = edge.get((a, b))
    if e is None: edge[a, b] = [L, hw, speed, flags, lanes, idx]
    elif flags & E_DRIVE and not e[3] & E_DRIVE: edge[a, b] = [L, hw, speed, flags | e[3], lanes, idx]
    else: e[3] |= flags
for idx, r in enumerate(roads):
    if r['tunnel'] or r['layer'] >= 2: continue
    lanes = max(1, r['lanes'] or round(r['width'] / 3.4)) if r['oneway'] else max(1, (r['lanes'] or round(r['width'] / 3.4)) // 2)
    for i in range(len(r['nodes']) - 1):
        a, b = r['nodes'][i], r['nodes'][i + 1]
        if a == b: continue
        L = math.dist(P[a], P[b]); m = lerp(P[a], P[b], .5)
        if r['drive']:
            w = E_WALK if shared_street(r) and not carriageway(m, True) else 0
            if not fits(P[a], P[b]):
                too_narrow[r['raw']] += 1
                if not walk_blocked(P[a], P[b]): put(a, b, L, r['width'] / 2, 0, E_WALK, 0, idx); put(b, a, L, r['width'] / 2, 0, E_WALK, 0, idx)
                continue
            put(a, b, L, r['width'] / 2, SPEED[r['kind']], E_DRIVE | w, lanes, idx)
            if not r['oneway']: put(b, a, L, r['width'] / 2, SPEED[r['kind']], E_DRIVE | w, lanes, idx)
            elif w: put(b, a, L, r['width'] / 2, 0, w, 0, idx)
        else:
            if walk_blocked(P[a], P[b]): dropped['walkway through a wall'] += 1; continue
            if r['raw'].startswith('mend:') and steepest(P[a], P[b]) > .7: dropped['mended link too steep'] += 1; continue
            f = E_WALK | (E_STAIRS if r['kind'] == 'steps' else 0) | (E_SIDEWALK if r['kind'] in ('sidewalk', 'link') else 0) | (E_CROSS if r['kind'] == 'crossing' or carriageway(m, False) else 0)
            put(a, b, L, r['width'] / 2, 0, f, 0, idx); put(b, a, L, r['width'] / 2, 0, f, 0, idx)
note('street pieces too narrow for a car', dict(too_narrow))
# Walkway stubs that end in the middle of a large road lead nowhere.
while True:
    deg = collections.Counter(a for (a, b), e in edge.items() if e[3] & E_WALK)
    dead = [(a, b) for (a, b), e in edge.items() if e[3] & E_WALK and not e[3] & E_DRIVE and (deg[a] == 1 or deg[b] == 1) and carriageway(lerp(P[a], P[b], .5), True)]
    if not dead: break
    for k in dead: del edge[k]; dropped['stub inside a road'] += 1

def strong(nodes, nxt):
    """Tarjan's strongly connected components without recursion."""
    index, low, on, stack, comp, c = {}, {}, set(), [], {}, 0
    for root in nodes:
        if root in index: continue
        work = [(root, iter(nxt.get(root, ())))]; index[root] = low[root] = len(index); stack.append(root); on.add(root)
        while work:
            v, it = work[-1]
            for u in it:
                if u not in index: index[u] = low[u] = len(index); stack.append(u); on.add(u); work.append((u, iter(nxt.get(u, ())))); break
                if u in on: low[v] = min(low[v], index[u])
            else:
                work.pop()
                if work: low[work[-1][0]] = min(low[work[-1][0]], low[v])
                if low[v] == index[v]:
                    while True:
                        u = stack.pop(); on.discard(u); comp[u] = c
                        if u == v: break
                    c += 1
    return comp
def component(flag):
    nxt = collections.defaultdict(list); nodes = {}
    for (a, b), e in edge.items():
        if e[3] & flag: nxt[a].append(b); nodes[a] = nodes[b] = 1
    comp = strong(list(nodes), nxt); size = collections.Counter(comp.values()); rank = {c: k for k, (c, _) in enumerate(size.most_common())}
    return {n: rank[c] for n, c in comp.items()}, size
drive_comp, drive_size = component(E_DRIVE); walk_comp, walk_size = component(E_WALK)

# Signals: junctions where at least three arms of larger roads meet, plus the signals mapped in OSM.
major = collections.defaultdict(list)
for (a, b), e in edge.items():
    if e[3] & E_DRIVE and roads[e[5]]['kind'] in BIG: major[a].append(b); major[b].append(a)
zebra = [mid(r['pts']) for r in roads if r['kind'] == 'crossing']
drive_deg = collections.Counter(a for (a, b), e in edge.items() if e[3] & E_DRIVE)
busy = lambda n: drive_deg[n] >= 3 and sum(math.dist(P[n], q) < 32 for q in zebra) >= 4      # four painted crossings make a signalled junction
seeds = [n for n in major if len(set(major[n])) >= 3 or n in crossing_signals or busy(n)]
clusters = []
for n in seeds:
    hit = [c for c in clusters if any(math.dist(P[n], P[m]) < 75 for m in c)]
    clusters = [c for c in clusters if c not in hit] + [[n] + [m for c in hit for m in c]]
signals, node_signal = [], {}
crosswalk = collections.defaultdict(list)
for (a, b), e in edge.items():
    if e[3] & E_CROSS and roads[e[5]]['kind'] == 'crossing': crosswalk[a].append((a, b)); crosswalk[b].append((a, b))
incoming = collections.defaultdict(list)
for (a, b), e in edge.items():
    if e[3] & E_DRIVE: incoming[b].append(a)
def bearing(c, p): return math.atan2(p[1] - c[1], p[0] - c[0])
def spread(a, b): return abs((a - b + math.pi) % (2 * math.pi) - math.pi)
for c in sorted(clusters, key=lambda c: sorted(tuple(P[n]) for n in c)):
    centre_p = mid([P[n] for n in c]); own_nodes = set(c); mapped_signal = any(n in crossing_signals for n in c); out_arms = []
    for n in c:
        for m in set(major[n]) - own_nodes:
            if any(math.dist(P[m], P[q]) < 3 for q in c): continue
            path = [n, m]
            while math.dist(P[path[-1]], P[n]) < 25:
                k = [q for q in set(major[path[-1]]) if q not in path]
                if not k: break
                path.append(min(k, key=lambda q: spread(bearing(P[path[-2]], P[path[-1]]), bearing(P[path[-1]], P[q]))))
            e = edge.get((n, m)) or edge.get((m, n)); out_arms.append((bearing(centre_p, P[path[-1]]), e[1], n, m))
    groups = []
    for a in sorted(out_arms, key=lambda q: -q[1]):
        if all(spread(a[0], g) > .6 for g in groups): groups.append(a[0])
    if len(groups) < 3 and not mapped_signal and not any(busy(n) for n in c) or not out_arms: continue
    k = len(signals); ref = groups[0]; phase = lambda t: E_A if abs(math.cos(t - ref)) > .7 else E_B
    signals.append((centre_p[0], centre_p[1], 90 if len(groups) > 2 else 60, zlib.crc32(repr([round(v) for v in centre_p]).encode()) % 45))
    minor = [(bearing(centre_p, P[a]), 0, n, a) for n in c for a in incoming[n] if a not in major and a not in own_nodes]
    for t, _, n, m in out_arms + minor:
        if (m, n) not in edge or not edge[m, n][3] & E_DRIVE: continue
        u, v, run, best = m, n, 0, (m, n)
        while run < 30:     # hold cars before the zebra
            if v in crosswalk and v not in own_nodes: best = (u, v)
            prev = [q for q in incoming[u] if q != v and q not in own_nodes]
            if len(prev) != 1: 
                if u in crosswalk and prev: best = (min(prev, key=lambda q: spread(bearing(P[v], P[u]), bearing(P[u], P[q]))), u)
                break
            run += math.dist(P[u], P[v]); u, v = prev[0], u
        edge[best][3] = edge[best][3] & ~(E_A | E_B) | phase(t); node_signal[best[1]] = k
# Both directions of a street stop at a zebra in the same phase.
for n in crosswalk:
    into = [edge[u, n] for u in incoming[n] if edge[u, n][3] & (E_A | E_B)]
    if len(into) > 1 and len(set(incoming[n])) <= 2:
        for e in into[1:]: e[3] = e[3] & ~(E_A | E_B) | into[0][3] & (E_A | E_B)
for (a, b), e in edge.items():
    if not (e[3] & E_CROSS and roads[e[5]]['kind'] == 'crossing') or not signals: continue
    m = lerp(P[a], P[b], .5); k = min(range(len(signals)), key=lambda q: math.dist(signals[q][:2], m))
    own_signal = next((node_signal[n] for n in (a, b) if n in node_signal and any(edge[u, n][3] & (E_A | E_B) and edge[u, n][3] & E_DRIVE for u in incoming[n])), None)
    if own_signal is None and math.dist(signals[k][:2], m) > 50: continue
    k = own_signal if own_signal is not None else k
    # people walk while the cars they cross are held
    held = [edge[u, v][3] & (E_A | E_B) for n in (a, b) for u in incoming[n] for v in [n] if edge[u, v][3] & (E_A | E_B)]
    if not held:
        near = min(((math.dist(m, P[v]), edge[u, v][3] & (E_A | E_B)) for v in node_signal if node_signal[v] == k for u in incoming[v] if edge[u, v][3] & (E_A | E_B)), default=None)
        if near is None: continue
        held = [near[1]]
    if len(set(held)) > 1: continue     # a zebra through the middle of a junction has no safe phase of its own
    e[3] |= E_B if held[0] == E_A else E_A
    node_signal.setdefault(a, k); node_signal.setdefault(b, k)
note('signals', [(round(s[0]), round(s[1]), s[2]) for s in signals])

# Generated sidewalks that never met the network are noise.
islands = {id(r) for r in roads if r['kind'] == 'sidewalk' and ':' in r['raw'] and walk_comp.get(r['nodes'][0]) != 0}
edge = {k: e for k, e in edge.items() if id(roads[e[5]]) not in islands or e[3] & E_DRIVE}
r2 = lambda p: [round(p[0], 2), round(p[1], 2)]
def off_carriageway(r):
    """Pieces of a walkway outside every carriageway, so nothing is drawn or felt as pavement on the asphalt."""
    blocks = []
    for a, b in zip(r['pts'], r['pts'][1:]):
        n = max(1, math.ceil(math.dist(a, b) / .5)); on = [carriageway(lerp(a, b, (k + .5) / n), False) for k in range(n)]; out = []
        for k, v in enumerate(on):
            if v and out and out[-1][1] == k / n: out[-1][1] = (k + 1) / n
            elif v: out.append([k / n, (k + 1) / n])
        blocks.append(out)
    if not any(blocks): return [r]
    return [{**r, 'pts': p, 'nodes': n} for p, n in clip_line(r, blocks) if length(p) > 1]
for k, r in enumerate(roads):
    if r['kind'] == 'link' or id(r) in islands: continue
    pieces = [r] if r['drive'] or r['tunnel'] or r['kind'] == 'crossing' else off_carriageway(r)
    if pieces: shown_at[k] = len(shown)
    for p in pieces: p['id'] = uid('r', p['raw']); shown.append(p)
names = sorted({n for k in edge for n in k}, key=lambda n: (P[n][0] // 64, P[n][1] // 64, P[n][0], P[n][1])); number = {n: i for i, n in enumerate(names)}
rows = sorted((number[a], number[b], e) for (a, b), e in edge.items()); first = [0] * (len(names) + 1)
for a, _, _ in rows: first[a + 1] += 1
for i in range(len(names)): first[i + 1] += first[i]

for b in buildings:
    ring = b['ring']; pts = [lerp(p, q, k / max(1, math.ceil(math.dist(p, q) / 2))) for p, q in zip(ring, ring[1:] + ring[:1]) for k in range(max(1, math.ceil(math.dist(p, q) / 2)))]
    r_, c_ = grid_box(bbox(ring), 0); pts += [p for j in r_ for i in c_ if inside(p := (x0 + i * STEP, z0 + j * STEP), ring)]
    ys = [sample(p) for p in pts]; b['baseY'] = round(min(ys), 2); b['topGroundY'] = round(max(ys), 2)
    b['roofY'] = round(max(sum(ys) / len(ys) + b['height'], max(ys) + 2.6), 2)
walls = [(p[0], p[1], q[0], q[1], b['baseY'], b['roofY']) for b in buildings if solid(b) for p, q in edges_of(b)]
CELL = 16; cx = math.ceil((nx - 1) * STEP / CELL); cz = math.ceil((nz - 1) * STEP / CELL); cells = [[] for _ in range(cx * cz)]
for k, w in enumerate(walls):
    bx = seg_box(w[:2], w[2:4])
    for j in range(max(0, int((bx[1] - z0) // CELL)), min(cz - 1, int((bx[3] - z0) // CELL)) + 1):
        for i in range(max(0, int((bx[0] - x0) // CELL)), min(cx - 1, int((bx[2] - x0) // CELL)) + 1):
            c = [x0 + i * CELL, z0 + j * CELL]; q = [c, [c[0] + CELL, c[1]], [c[0] + CELL, c[1] + CELL], [c[0], c[1] + CELL]]
            if any(cross_at(w[:2], w[2:4], q[s - 1], q[s]) for s in range(4)) or c[0] <= w[0] <= c[0] + CELL and c[1] <= w[1] <= c[1] + CELL: cells[j * cx + i].append(k)
flat = [k for c in cells for k in c]; blob = bytearray()
blob += struct.pack('<12I4f8I', 0x56414e41, 1, len(names), len(rows), len(walls), len(flat), nx, nz, cx, cz, len(signals), 0, x0, z0, STEP, CELL, *[0] * 8)
for i, n in enumerate(names):
    f = (F_DRIVE | (F_MAIN_DRIVE if drive_comp[n] == 0 else 0) if n in drive_comp else 0) | (F_WALK | (F_MAIN_WALK if walk_comp[n] == 0 else 0) if n in walk_comp else 0) | (F_SIGNAL if n in node_signal else 0)
    blob += struct.pack('<3f5I', P[n][0], sample(P[n]), P[n][1], f, node_signal.get(n, NONE), first[i], first[i + 1] - first[i], drive_comp.get(n, walk_comp.get(n)))
for a, b, e in rows: blob += struct.pack('<2I3f3I', a, b, max(e[0], .01), e[1], e[2], e[3], e[4], shown_at.get(e[5], NONE))
for w in walls: blob += struct.pack('<6f', *w)
acc = 0
for c in cells: blob += struct.pack('<I', acc); acc += len(c)
blob += struct.pack('<I', acc) + struct.pack(f'<{len(flat)}I', *flat)
heights = [v for r in H for v in r]; blob += struct.pack(f'<{len(heights)}f', *heights)
for s in signals: blob += struct.pack('<2f2I', *s)

# ---------------------------------------------------------------- output
nearest = Hash(40)
for b in buildings: nearest.add(b, bbox(b['ring']))
for p in pois:
    q = p['p']; best = min(((0 if inside(q, b['ring']) else min(closest(q, b['ring'][i - 1], b['ring'][i])[0] for i in range(len(b['ring']))), b['id']) for b in nearest.near(q[0] - 14, q[1] - 14, q[0] + 14, q[1] + 14)), default=None)
    p['building'] = best[1] if best and best[0] < 14 else None
def road_out(r):
    on = '' if not r['drive'] or r['tunnel'] or r['layer'] >= 2 else ''.join('1' if drive_comp.get(a) == 0 and drive_comp.get(b) == 0 else '0' for a, b in zip(r['nodes'], r['nodes'][1:]))
    o = dict(id=r['id'], kind=r['kind'], name=r['name'], width=round(r['width'], 2), lanes=r['lanes'] or max(1, round(r['width'] / 3.4)), oneway=r['oneway'], bridge=r['bridge'], tunnel=r['tunnel'], layer=r['layer'], drive=r['drive'],
        main=1 if on and '0' not in on else 0 if '1' not in on else on, pts=[r2(p) for p in r['pts']])
    if r['layer'] >= 2:     # the expressway runs on a viaduct above the stream
        ys = [sample(p) for p in r['pts']]; o['deck'] = [round(sum(ys[max(0, i - 6):i + 7]) / len(ys[max(0, i - 6):i + 7]) + 11, 2) for i in range(len(ys))]
    return o
out = dict(attribution=['© OpenStreetMap contributors (ODbL 1.0)', 'Overture Maps Foundation, overturemaps.org (places: CDLA-Permissive-2.0, Apache-2.0, CC0-1.0)',
    'East Asian building footprints, doi:10.5281/zenodo.8174931 (CC BY 4.0)', *(['Building outlines traced from the VWorld base map, Ministry of Land, Infrastructure and Transport of Korea (private reference, not cleared for publication)'] if WITH_VWORLD else []), 'Elevation: Mapzen / AWS Terrain Tiles'], origin=dict(lat=LAT0, lon=LON0),
    bounds=[x0, z0, x1, z1], terrain=dict(x0=x0, z0=z0, step=STEP, nx=nx, nz=nz, h=heights),
    buildings=[dict(id=b['id'], name=b['name'], kind=b['kind'], use=b['use'], levels=b['levels'], height=b['height'], heightSource=b['heightSource'], area=round(area(b['ring'])),
        baseY=b['baseY'], topGroundY=b['topGroundY'], roofY=b['roofY'], ring=[r2(p) for p in b['ring']], holes=[[r2(p) for p in h] for h in b['holes']], source=b['source']) for b in buildings],
    underground=underground, holes=survey['holes'], roads=[road_out(r) for r in shown], areas=areas, pois=pois, points=points)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
for path, data in ((OUT, json.dumps(out, ensure_ascii=False, separators=(',', ':')).encode()), (NAV, bytes(blob))):
    with open(path + '.tmp', 'wb') as f: f.write(data)
    os.replace(path + '.tmp', path)
note('files', dict(world=os.path.getsize(OUT), nav=os.path.getsize(NAV)))
note('graph', dict(nodes=len(names), edges=len(rows), walls=len(walls), drive_nodes=len(drive_comp), main_drive=drive_size.most_common(1)[0][1], walk_nodes=len(walk_comp), main_walk=walk_size.most_common(1)[0][1], walk_islands=len(walk_size), dropped=dict(dropped)))
note('totals', {k: len(out[k]) for k in ('buildings', 'roads', 'areas', 'pois', 'points')})
note('signs allowed', sum(p['sign'] for p in pois))

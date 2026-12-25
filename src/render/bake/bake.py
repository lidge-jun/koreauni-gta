"""Bakes the exported streets with Cycles on the GPU.
blender -b --factory-startup -P src/render/bake/bake.py -- <export dir> <samples>
Maps per target chunk, all as light arriving divided by pi:
  dome   open sky of radiance 1 everywhere above the horizon, including its bounces
  day    bounces of sunlight at 13:00 that meets a facing surface with strength 1
  dusk   the same at 17:10
  night  shop lamps, signs and street lamps, direct and bounced
  rain   share of drops from straight above that reach the surface
"""
import bpy, json, math, os, sys, time
import numpy as np
a = sys.argv[sys.argv.index('--') + 1:]; src, spp = os.path.expanduser(a[0]), int(a[1]); here = os.path.dirname(os.path.abspath(__file__))
bpy.ops.wm.read_factory_settings(use_empty=True)
prefs = bpy.context.preferences; prefs.addons['cycles'].preferences.compute_device_type = 'OPTIX'; prefs.addons['cycles'].preferences.get_devices()
for d in prefs.addons['cycles'].preferences.devices: d.use = d.type == 'OPTIX'
S = bpy.context.scene; S.render.engine = 'CYCLES'; C = S.cycles; C.device = 'GPU'; C.use_denoising = False; C.max_bounces = 7; C.diffuse_bounces = 6; C.transparent_max_bounces = 12; C.sample_clamp_indirect = 6; C.caustics_reflective = C.caustics_refractive = False; C.use_light_tree = True
info = json.load(open(src + '/scene.json')); LOOK = json.load(open(here + '/look.json')); T0 = time.time(); emit = []; mats = {}
def srgb(h): c = np.array([(h >> 16 & 255), (h >> 8 & 255), h & 255]) / 255; return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
def material(name, sheet, img):
    key = (name, sheet, img and img.name)
    if key in mats: return mats[key]
    m = bpy.data.materials.new(name); m.use_nodes = True; N, L = m.node_tree.nodes, m.node_tree.links; b = N['Principled BSDF']; b.inputs['Specular IOR Level'].default_value = .2; b.inputs['Roughness'].default_value = .8
    v = N.new('ShaderNodeVertexColor'); v.layer_name = 'tint'; mul = N.new('ShaderNodeVectorMath'); mul.operation = 'MULTIPLY'; L.new(v.outputs['Color'], mul.inputs[0]); mul.inputs[1].default_value = LOOK.get(name, LOOK['other']); col = mul.outputs[0]
    if name == 'sign':
        fac = None
        if sheet:
            t = N.new('ShaderNodeTexImage'); t.image = sheet; q = N.new('ShaderNodeUVMap'); q.uv_map = 'uv'; L.new(q.outputs[0], t.inputs[0]); k = N.new('ShaderNodeVectorMath'); k.operation = 'MULTIPLY'; L.new(t.outputs['Color'], k.inputs[0]); L.new(col, k.inputs[1]); col = k.outputs[0]; fac = t.outputs['Alpha']
        e = N.new('ShaderNodeMath'); e.operation = 'MULTIPLY'; L.new(v.outputs['Alpha'], e.inputs[0]); e.inputs[1].default_value = 0; emit.append(e); L.new(col, b.inputs['Emission Color']); L.new(e.outputs[0], b.inputs['Emission Strength'])
        if fac: L.new(fac, b.inputs['Alpha'])
    if name == 'glassClear':
        t = N.new('ShaderNodeBsdfTransparent'); t.inputs[0].default_value = (.88, .9, .9, 1); L.new(t.outputs[0], N['Material Output'].inputs[0])
    else: L.new(col, b.inputs['Base Color'])
    if name in ('leaf', 'cloth'): m.use_backface_culling = False
    if img:
        n = N.new('ShaderNodeTexImage'); n.image = img; q = N.new('ShaderNodeUVMap'); q.uv_map = 'lm'; L.new(q.outputs[0], n.inputs[0]); N.active = n; n.select = True
    mats[key] = m; return m
def mesh(name, P, I, layers, tint, mat):
    I = I.reshape(-1, 3); e = np.linalg.norm(np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]), axis=1); I = I[e > 1e-10]; n = len(I); me = bpy.data.meshes.new(name); me.vertices.add(len(P)); me.vertices.foreach_set('co', P.astype(np.float32).ravel()); me.loops.add(n * 3); me.loops.foreach_set('vertex_index', I.astype(np.int32).ravel()); me.polygons.add(n); me.polygons.foreach_set('loop_start', np.arange(0, n * 3, 3, dtype=np.int32)); f = I.ravel()
    for k, uv in layers.items(): l = me.uv_layers.new(name=k); l.data.foreach_set('uv', uv[f].astype(np.float32).ravel())
    if tint is not None: c = me.color_attributes.new('tint', 'FLOAT_COLOR', 'CORNER'); c.data.foreach_set('color', tint[f].astype(np.float32).ravel())
    me.materials.append(mat); me.update(); o = bpy.data.objects.new(name, me); S.collection.objects.link(o); return o
# Shops outshine the street, as they do outside. The same balance is in GAIN of src/render/lamps.ts.
GAIN = {'interior': 3, 'sign': .6, 'street': .8, 'spot': 1}
targets, lights, box = [], [], [1e9, -1e9, 1e9, -1e9]
for g in info['groups']:
    raw = open(src + '/' + g['file'], 'rb').read(); rd = lambda e, t, w: np.frombuffer(raw, t, e[1], e[0]).reshape(-1, w); img = sheet = None; objs = []
    if g['target']: L = g['lightmap']; img = bpy.data.images.new('LM ' + g['chunk'], L['width'], L['height'], float_buffer=True, alpha=True); img.colorspace_settings.name = 'Non-Color'; o = g['origin']
    if g.get('sheet'): sheet = bpy.data.images.load(src + '/' + g['sheet'])
    for p in g['parts']:
        q = rd(p['position'], np.float32, 3) + np.array(g['origin'], np.float32); P = np.stack((q[:, 0], -q[:, 2], q[:, 1]), 1); I = rd(p['index'], np.uint32, 3); lay = {}
        uv = rd(p['uv'], np.float32, 2).copy(); uv[:, 1] = 1 - uv[:, 1] if sheet and p['material'] == 'sign' else uv[:, 1]; lay['uv'] = uv
        if g['target']: lay['lm'] = rd(p['uv1'], np.float32, 2); box = [min(box[0], q[:, 0].min()), max(box[1], q[:, 0].max()), min(box[2], q[:, 2].min()), max(box[3], q[:, 2].max())]
        ob = mesh(g['chunk'] + ' ' + p['material'], P, I, lay, rd(p['tint'], np.uint8, 4) / 255, material(p['material'], sheet, img if g['target'] and p['material'] != 'glassClear' else None))
        if g['target'] and p['material'] != 'glassClear': objs.append(ob)
    for l in g['lamps']:
        if l['intensity'] <= 0: continue
        d = bpy.data.lights.new('lamp', 'POINT'); d.energy = 4 * math.pi * l['intensity'] * GAIN[l['kind']]; d.color = l['colour']; d.shadow_soft_size = .1 if l['kind'] != 'sign' else .3; ob = bpy.data.objects.new('lamp', d); ob.location = (l['x'], -l['z'], l['y']); S.collection.objects.link(ob); lights.append(ob)
    if g['target'] and any(not np.isfinite(rd(p['uv1'], np.float32, 2)).all() for p in g['parts']): raise SystemExit(g['chunk'] + ' has broken light-map coordinates')
    if objs:
        bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in objs]; bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join(); J = objs[0]; J.data.uv_layers.active = J.data.uv_layers['lm']; targets.append((g['chunk'], J, img))
# Probes: a tiny six-faced marker at every grid point above the ground.
grid = np.frombuffer(open(here + '/../../../public/assets/env/openness.bin', 'rb').read(32), np.uint32); W = json.load(open(here + '/../../../public/data/world.json'))['terrain']; H = np.array(W['h'], np.float32).reshape(W['nz'], W['nx']); STEP, UP = 2.0, [.5, 1.8, 3.4, 5.6, 8.6, 13]
def ground(x, z):
    u, v = (x - W['x0']) / W['step'], (z - W['z0']) / W['step']; i, j = int(u), int(v); fu, fv = u - i, v - j; h = H[j:j + 2, i:i + 2]; return float((h[0, 0] * (1 - fu) + h[0, 1] * fu) * (1 - fv) + (h[1, 0] * (1 - fu) + h[1, 1] * fu) * fv)
keys = [tuple(map(int, k.split('_'))) for k in info['keys']]; x0, x1 = min(k[0] for k in keys) * 128, (max(k[0] for k in keys) + 1) * 128; z0, z1 = min(k[1] for k in keys) * 128, (max(k[1] for k in keys) + 1) * 128; NX, NZ, NY = int((x1 - x0) / STEP), int((z1 - z0) / STEP), len(UP)
pts = np.array([(x0 + STEP * (i + .5), z0 + STEP * (j + .5), h) for h in UP for j in range(NZ) for i in range(NX)], np.float32); base = np.array([ground(x0 + STEP * (i + .5), z0 + STEP * (j + .5)) for j in range(NZ) for i in range(NX)], np.float32); py = np.tile(base, NY) + pts[:, 2]; n = len(pts); c3 = np.stack((pts[:, 0], -pts[:, 1], py), 1)
AX = np.array([((1, 0, 0), (0, 1, 0), (0, 0, 1)), ((-1, 0, 0), (0, 0, 1), (0, 1, 0)), ((0, 1, 0), (0, 0, 1), (1, 0, 0)), ((0, -1, 0), (1, 0, 0), (0, 0, 1)), ((0, 0, 1), (1, 0, 0), (0, 1, 0)), ((0, 0, -1), (0, 1, 0), (1, 0, 0))], np.float32)
per = math.ceil(math.sqrt(n * 6)); PW = per * 2; PH = math.ceil(n * 6 / per) * 2; e = .01; V = np.empty((n, 6, 4, 3), np.float32); U = np.empty((n, 6, 4, 2), np.float32); idx = np.arange(n * 6).reshape(n, 6); cx, cy = (idx % per) * 2, (idx // per) * 2
for k, (su, sv) in enumerate(((-1, -1), (1, -1), (1, 1), (-1, 1))): V[:, :, k] = c3[:, None] + AX[None, :, 0] * .02 + AX[None, :, 1] * (su * e) + AX[None, :, 2] * (sv * e); U[:, :, k, 0] = (cx + (su + 1)) / PW; U[:, :, k, 1] = (cy + (sv + 1)) / PH
quad = np.arange(n * 24, dtype=np.uint32).reshape(-1, 4); tri = np.concatenate((quad[:, [0, 1, 2]], quad[:, [0, 2, 3]]), 1).reshape(-1, 3); pim = bpy.data.images.new('PB', PW, PH, float_buffer=True, alpha=True); pim.colorspace_settings.name = 'Non-Color'; white = np.full((n * 24, 4), .5, np.float32)
prb = mesh('probes', V.reshape(-1, 3), tri, {'lm': U.reshape(-1, 2)}, white, material('probe', None, pim)); prb.visible_diffuse = prb.visible_glossy = prb.visible_shadow = prb.visible_transmission = False
world = bpy.data.worlds.new('W'); S.world = world; world.use_nodes = True; wt = world.node_tree; bg = wt.nodes['Background']; geo = wt.nodes.new('ShaderNodeNewGeometry'); sep = wt.nodes.new('ShaderNodeSeparateXYZ'); up = wt.nodes.new('ShaderNodeMath'); up.operation = 'LESS_THAN'; up.inputs[1].default_value = 0; wt.links.new(geo.outputs['Incoming'], sep.inputs[0]); wt.links.new(sep.outputs['Z'], up.inputs[0])
sd = bpy.data.lights.new('SUN', 'SUN'); sun = bpy.data.objects.new('SUN', sd); S.collection.objects.link(sun)
def aim(d): # d: towards the sun, game axes
    from mathutils import Vector
    sun.rotation_euler = Vector((d[0], -d[2], d[1])).to_track_quat('Z', 'Y').to_euler()
def solar(minutes): # same formula as src/app/environment.ts
    lat, dec = math.radians(37.59), math.radians(-11.5); h = (minutes - 12.27 * 60) / 1440 * 2 * math.pi; return (-math.cos(dec) * math.sin(h), math.sin(lat) * math.sin(dec) + math.cos(lat) * math.cos(dec) * math.cos(h), math.sin(lat) * math.cos(dec) * math.cos(h) - math.cos(lat) * math.sin(dec))
def state(dome=False, day=None, lamps=False, angle=.6):
    for l in list(up.outputs[0].links): wt.links.remove(l)
    bg.inputs[0].default_value = (1, 1, 1, 1); bg.inputs[1].default_value = 0
    if dome: wt.links.new(up.outputs[0], bg.inputs[1])
    sun.hide_render = day is None; sd.energy = 1; sd.angle = math.radians(angle)
    if day is not None: aim(day)
    for o in lights: o.hide_render = not lamps
    for q in emit: q.inputs[1].default_value = 3.2 if lamps else 0
def run(name, parts, samples, probes=True):
    for key, o, im in targets + ([('probes', prb, pim)] if probes else []):
        if os.path.exists(f'{src}/{name}_{key}.npy'): print('KEPT', name, key, flush=True); continue
        t = time.time(); bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; C.samples = samples if o is not prb else 768
        bpy.ops.object.bake(type='DIFFUSE', pass_filter=parts, use_clear=True, margin=1, margin_type='EXTEND'); w, h = im.size; q = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(q); q = q.reshape(h, w, 4)[:, :, :3]; np.save(f'{src}/{name}_{key}.npy', q.astype(np.float16)); print('BAKE', name, key, f'{w}x{h}', 'samples', C.samples, 'seconds', round(time.time() - t, 1), 'mean', q.mean((0, 1)).round(4), 'max', round(float(q.max()), 2), flush=True)
D, I = 'DIRECT', 'INDIRECT'; print('scene ready', round(time.time() - T0, 1), 's, lamps', len(lights), 'probes', n, flush=True)
state(dome=True); run('dome', {D, I}, spp)
state(day=solar(780)); run('day', {I}, spp)
state(day=solar(1030)); run('dusk', {I}, spp)
state(lamps=True); run('night', {D, I}, spp * 2)
state(day=(.03, 1, .02), angle=20); run('rain', {D}, 96, False)
json.dump({'min': [x0 + STEP / 2, 0, z0 + STEP / 2], 'step': STEP, 'levels': UP, 'count': [NX, NY, NZ], 'per': per}, open(src + '/probes.json', 'w')); print('TOTAL seconds', round(time.time() - T0, 1))

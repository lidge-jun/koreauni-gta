"""Builds a modular body: a CC0 MakeHuman figure plus interchangeable clothes, hair and belongings on one rig.
blender -b -P make_crowd.py -- <asset lab folder> <out.glb> m|f|hero
Every part is a mesh whose material name is the part name; name@1, @2, @3 are coarser versions of it. All parts share one picture of
4096 x 2048: clothes on the left, faces on the right. Shape keys: face.b, face.c, face.d turn the first face into the others, blink closes the lids.
Colour picture: linear albedo = rgb * 2 * dye; alpha 0 takes the second colour instead (trim of clothes, hair on skin, holes between strands).
Surface picture: r g normal, b roughness, a occlusion. Only files that say CC0 in their own header and in their pack are used.
"""
import bpy, bmesh, sys, os, json, math
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from mathutils import Matrix, Vector, Quaternion
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from figure import FACES, BLINK, Library, Figure, Fit, face_targets
import skin, hair, garments
from garments import Tailor, Cut
LAB,OUT,KIND=sys.argv[sys.argv.index('--')+1:][:3]; SEX='f' if KIND=='f' else 'm'; HERO=KIND=='hero'; BIG=2 if HERO else 1
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
# part: (asset, islands to keep or None, tile px, triangles, roughness)
PARTS={
 'm':{'top.knit':('toigo_fisherman_sweater',None,512,5200,.9),'top.shirt':('male_casualsuit03',[0],512,3400,.8),'top.field':('male_casualsuit05',[0,2,3],512,4800,.78),'top.suit':('male_elegantsuit01',[0],512,5200,.82),
  'bottom.jeans':('male_casualsuit03',[1],512,2600,.84),'bottom.wool':('toigo_wool_pants',None,512,2600,.88),'shoes.leather':('shoes04',None,256,2200,.34),'shoes.sneaker':('shoes02',None,512,3064,.62),'shoes.boots':('toigo_ankle_boots_male',None,256,2000,.42)},
 'f':{'top.knit':('toigo_fisherman_sweater',None,512,5200,.9),'top.blouse':('female_elegantsuit01',[0],512,4200,.74),'bottom.jeans':('female_casualsuit01',[1],512,2600,.84),'bottom.wool':('toigo_wool_pants',None,512,2600,.88),'bottom.skirt':('female_elegantsuit01',[1],256,900,.85),
  'shoes.boots':('toigo_ankle_boots_female',None,256,2000,.42),'shoes.sneaker':('shoes02',None,512,3064,.62),'shoes.flats':('toigo_mj_cloth_shoes',None,256,1400,.4)}}[SEX]
OUTER=('top.padded','top.coat','top.varsity','top.hoodie'); HAIRS={'m':('twoblock','comma','dandy','crop'),'f':('bob','long','tail','bangs')}[SEX]
if HERO: PARTS={k:v for k,v in PARTS.items() if k in('top.knit','bottom.jeans','bottom.wool','shoes.sneaker')}; OUTER=('top.varsity',); HAIRS=('twoblock',)
lib=Library(LAB); fig=Figure(lib,SEX); body=fig.body; body.location.z-=fig.floor; bpy.context.view_layer.objects.active=body; body.select_set(True); bpy.ops.object.transform_apply(location=True,rotation=False,scale=False)
rig=HumanService.add_builtin_rig(body,'game_engine'); made={}
def add(kind,name,atype): lib.check(kind,name); return HumanService.add_mhclo_asset(lib.file(kind,name),body,asset_type=atype,subdiv_levels=0,material_type='GAMEENGINE')
for k,p in PARTS.items(): made[k]=add('clothes',p[0],'Clothes')
bones={b.name for b in rig.data.bones}; names={g.index:g.name for g in body.vertex_groups if g.name in bones}; WB=[{names[g.group]:g.weight for g in v.groups if g.group in names} for v in body.data.vertices]; uvb=body.data.uv_layers[0].data; polys=[(list(p.vertices),[tuple(uvb[i].uv) for i in p.loop_indices]) for p in body.data.polygons if all(fig.groups['body'][list(p.vertices)]>0)]
def settle(o):
    bpy.context.view_layer.objects.active=o
    if o.data.shape_keys: o.shape_key_clear()
    for x in list(o.modifiers):
        if x.type!='ARMATURE': o.modifiers.remove(x)
    o.data.transform(o.matrix_world); o.matrix_world=Matrix()
for o in made.values(): settle(o)
# --- one rest orientation for both sexes, the one the shared animations were made for -------------------------------------------
child={'pelvis':'spine_01','spine_01':'spine_02','spine_02':'spine_03','spine_03':'neck_01','neck_01':'HEAD'}
for s in 'lr':
    child.update({f'clavicle_{s}':f'upperarm_{s}',f'upperarm_{s}':f'lowerarm_{s}',f'lowerarm_{s}':f'hand_{s}',f'hand_{s}':f'middle_01_{s}',f'thigh_{s}':f'calf_{s}',f'calf_{s}':f'foot_{s}',f'foot_{s}':f'ball_{s}'})
    for f in ('index','middle','ring','pinky','thumb'):
        for i in (1,2): child[f'{f}_0{i}_{s}']=f'{f}_0{i+1}_{s}'
order=[]
def walk(b):
    order.append(b.name)
    for c in b.children: walk(c)
for b in rig.data.bones:
    if b.parent is None: walk(b)
bpy.context.view_layer.objects.active=rig; bpy.ops.object.mode_set(mode='EDIT'); eb=rig.data.edit_bones
for b in eb: b.use_connect=False
cd={k:(eb['head'].head-eb[k].head if v=='HEAD' else eb[v].head-eb[k].head).normalized() for k,v in child.items()}
C=json.load(open(LAB+'/out/canonical_rig.json')); arc={}
for n in order:
    b=eb[n]; q=Quaternion(C[n]['q']); arc[n]=Vector(C[n]['d']).rotation_difference(cd[n]) if C[n]['d'] else (arc[b.parent.name] if b.parent else Quaternion())
    L=b.length; b.matrix=Matrix.Translation(b.head.copy())@(arc[n]@q).to_matrix().to_4x4(); b.length=L
bpy.ops.object.mode_set(mode='OBJECT')
B={b.name:b.head_local.copy() for b in rig.data.bones}
# --- helpers -------------------------------------------------------------------------------------------------------------------
def groups_of(o): return {g.index:g.name for g in o.vertex_groups}
def keep_verts(o,keep):
    bm=bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm,geom=[v for v in bm.verts if not keep(v.index)],context='VERTS'); bm.to_mesh(o.data); bm.free()
def islands(o):
    me=o.data; par=list(range(len(me.vertices)))
    def find(a):
        while par[a]!=a: par[a]=par[par[a]]; a=par[a]
        return a
    for e in me.edges: par[find(e.vertices[0])]=find(e.vertices[1])
    g={}
    for i in range(len(par)): g.setdefault(find(i),[]).append(i)
    return sorted(g.values(),key=len,reverse=True)
def copy(o,name):
    n=o.copy(); n.data=o.data.copy(); n.name=name; bpy.context.collection.objects.link(n); return n
def tris(o): o.data.calc_loop_triangles(); return len(o.data.loop_triangles)
def decimate(o,n):
    t=tris(o)
    if t<=n: return
    m=o.modifiers.new('dec','DECIMATE'); m.ratio=n/t; bpy.context.view_layer.objects.active=o; bpy.ops.object.modifier_move_to_index(modifier='dec',index=0); bpy.ops.object.modifier_apply(modifier='dec')
def picture(o,normal=False):
    """Linear RGBA array of the colour image, or the normal image, of a MakeHuman material."""
    for ms in o.material_slots:
        for nd in ms.material.node_tree.nodes:
            if nd.type!='TEX_IMAGE' or not nd.image: continue
            isn='norm' in nd.image.name.lower()
            if isn==normal: return pixels(nd.image,normal)
    return None
def pixels(im,normal=False,size=1024):
    im=im.copy()
    if im.size[0]>size: im.scale(size,size)
    a=np.empty(im.size[0]*im.size[1]*4,dtype=np.float32); im.pixels.foreach_get(a); a=a.reshape(im.size[1],im.size[0],4)
    if not normal: a[...,:3]=np.where(a[...,:3]<=.04045,a[...,:3]/12.92,((a[...,:3]+.055)/1.055)**2.4)
    return a
for k,p in PARTS.items():
    if p[1] is None: continue
    g=islands(made[k]); s=set(i for j in p[1] for i in g[j]); keep_verts(made[k],lambda i,s=s:i in s)
hem=min(v.co.z for v in made['top.knit'].data.vertices if abs(v.co.x)<.2)
for k in made:
    if k.startswith('bottom') and k!='bottom.skirt': o=made[k]; zs=[v.co.z for v in o.data.vertices]; keep_verts(o,lambda i,zs=zs:zs[i]<hem+.10)
    if k.startswith('shoes'): o=made[k]; zs=[v.co.z for v in o.data.vertices]; keep_verts(o,lambda i,zs=zs:zs[i]<.135)
plain=copy(made['top.knit'],'plain')
for k in ('top.knit','top.shirt','top.blouse'):
    if k in made:
        o=made[k]; low=min(v.co.z for v in o.data.vertices if abs(v.co.x)<.2)
        for v in o.data.vertices:
            if abs(v.co.x)<.25 and v.co.z<low+.16: n=Vector((v.normal.x,v.normal.y,0)); v.co+=n.normalized()*(.004+.010*(1-(v.co.z-low)/.16)) if n.length>.1 else Vector()
def surface(points,name,faces,uvs):
    me=bpy.data.meshes.new(name); me.from_pydata([tuple(map(float,p)) for p in points],[],faces); l=me.uv_layers.new(name='uv'); l.data.foreach_set('uv',np.array(uvs,np.float32).ravel()); me.update()
    for p in me.polygons: p.use_smooth=True
    o=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(o); return o
def of_body(name,keep):
    """A piece of the figure itself with its own weights."""
    F=[(f,u) for f,u in polys if all(keep(i) for i in f)]; ids=sorted({i for f,_ in F for i in f}); to={v:i for i,v in enumerate(ids)}; o=surface(fig.base[ids],name,[[to[i] for i in f] for f,_ in F],[c for _,u in F for c in u]); bind(o,[WB[i] for i in ids]); return o
def bind(o,W):
    for i,w in enumerate(W):
        w=dict(sorted(w.items(),key=lambda e:-e[1])[:4]); t=sum(w.values()) or 1
        for b,x in w.items(): (o.vertex_groups.get(b) or o.vertex_groups.new(name=b)).add([i],x/t,'REPLACE')
dom=[max(w,key=w.get) if w else '' for w in WB]; finger=('index','middle','ring','pinky','thumb')
def is_hand(i): n=dom[i]; return n.startswith('hand') or n.split('_')[0] in finger or (n.startswith('lowerarm') and (Vector(fig.base[i].tolist())-B['hand_'+n[-1]]).length<.13)
hands=made['hands']=of_body('hands',is_hand); decimate(hands,6800 if HERO else 3800)
if SEX=='f':
    legs=made['legs']=of_body('legs',lambda i:dom[i].split('_')[0] in('thigh','calf','foot','ball') and .085<fig.base[i,2]<B['pelvis'].z-.06); decimate(legs,2400)
    # Feet are drawn only in shoes that show them; inside boots their toes would come through.
    feet=made['feet']=of_body('feet',lambda i:dom[i].split('_')[0] in('calf','foot','ball') and fig.base[i,2]<.115); decimate(feet,1400)
    for o in(legs,feet):
        for v in o.data.vertices:
            if v.co.z<.16: v.co-=v.normal*.009
hips=BVHTree.FromPolygons([v.co.copy() for v in made['bottom.wool'].data.vertices],[tuple(p.vertices) for p in made['bottom.wool'].data.polygons])
# --- faces -------------------------------------------------------------------------------------------------------------------------
faces=FACES[KIND]; cut=B['neck_01'].z-.065; head=skin.Head(fig,cut); shapes=[fig.shaped(face_targets(SEX,f[3])) for f in faces]; closed=fig.shaped(face_targets(SEX,faces[0][3])+BLINK); first=shapes[0]; KEYS=[('face.'+f[0],x) for f,x in zip(faces[1:],shapes[1:])]+[('blink',closed)]
TONES={'m':['fair','tan','neutral','neutral'],'f':['fair','neutral','fair','neutral'],'hero':['neutral']}[KIND]; FACE=1024*BIG; faceimg=[]
lashkind='eyelashes01' if SEX=='f' else 'eyelashes04'; lash=Fit(lib,'eyelashes',lashkind); lk=.95 if SEX=='f' else .68
for i,((k,tex,brow,_),x) in enumerate(zip(faces,shapes)):
    h=head.mesh('tmp',x); e=skin.eyeball(fig,x,'tmpeyes',8,16); body.hide_render=plain.hide_render=True
    for o in made.values(): o.hide_render=True
    source=skin.load(lib.skin(tex+'_asian_'+('male' if SEX=='m' else 'female'))); faceimg.append(skin.paint_face(head,x,source,h,FACE,SEX,brow,TONES[i],.75 if tex!='young' else 0,11+i*7+(SEX=='f')*100)); print('FACE',k,flush=True)
    for o in(h,e): bpy.data.objects.remove(o)
for o in(plain,*made.values()): o.hide_render=False
def keyed(o,at):
    o.shape_key_add(name='Basis')
    for n,x in KEYS: o.shape_key_add(name=n).data.foreach_set('co',np.asarray(at(x),np.float32).ravel())
    for q in o.data.shape_keys.key_blocks: q.value=0
    return o
def eyeballs(x): e=skin.eyeball(fig,x,'t',*((14,24) if HERO else (9,16))); a=np.array([v.co[:] for v in e.data.vertices]); bpy.data.objects.remove(e); return a
def lashes(x): l=lash.mesh('t',x); skin.lash_length(l,fig,x,lk); a=np.array([v.co[:] for v in l.data.vertices]); bpy.data.objects.remove(l); return a
o=made['head']=head.mesh('head',first); bind(o,[WB[i] for i in head.verts])
# The chest below the neck lies a little deeper than it is, so that no collar or neckline has skin in front of it.
normals=np.array([v.normal[:] for v in o.data.vertices]); nz=B['neck_01'].z; ramp=np.clip((nz+.012-first[head.verts][:,2])/.035,0,1); inset=-normals*(.008*ramp*ramp*(3-2*ramp))[:,None]; o.data.vertices.foreach_set('co',(first[head.verts]+inset).astype(np.float32).ravel()); keyed(o,lambda x:x[head.verts]+inset)
o=made['eyes']=skin.eyeball(fig,first,'eyes',*((14,24) if HERO else (9,16))); bind(o,[{'head':1}]*len(o.data.vertices)); keyed(o,lambda x:eyeballs(x) if x is not closed else eyeballs(first))
o=made['lash']=lash.mesh('lash',first); skin.lash_length(o,fig,first,lk); alive=skin.upper_lashes(o,fig,first) if SEX=='m' else list(range(len(o.data.vertices))); bind(o,[{'head':1}]*len(o.data.vertices)); keyed(o,lambda x:lashes(x)[alive])
# Things on the head follow the shape of the face below them.
hv=first[head.verts]; kd=KDTree(len(hv)); [kd.insert(p,i) for i,p in enumerate(hv)]; kd.balance()
def follow(o):
    P=np.array([v.co[:] for v in o.data.vertices]); near=[kd.find_n(p,8) for p in P]; W=np.array([[1/(n[2]+.004)**2 for n in q] for q in near]); W/=W.sum(1,keepdims=True); I=np.array([[n[1] for n in q] for q in near]); d=np.array([q[0][2] for q in near]); fade=np.exp(-(np.maximum(0,d-.02)/.05)**2)
    return keyed(o,lambda x:P if x is closed else P+((x[head.verts]-hv)[I]*W[...,None]).sum(1)*fade[:,None])
def on_head(o,low=None):
    W=[]
    for v in o.data.vertices: t=0 if low is None else min(1,max(0,(low-v.co.z)/.13)); W.append({'head':1-.92*t,'neck_01':.22*t,'spine_03':.70*t})
    bind(o,W); return o
scalp=hair.Scalp(head,first)
for i,n in enumerate(HAIRS):
    for l in range(1 if HERO else 4): k='hair.'+n+('@%d'%l if l else ''); made[k]=follow(on_head(hair.build(scalp,n,40+i,k,l),scalp.lo[2]+.01))
ears=hv[head.marks['ears']>.5]; ears=ears[ears[:,0]>0]; ear=(float(np.percentile(ears[:,0],70)),float((ears[:,1].min()+ears[:,1].max())/2),float((ears[:,2].min()+ears[:,2].max())/2)); eyes=[skin.eye_of(fig,first,s) for s in 'lr']
if not HERO:
    for s in('horn','wire'): made['glasses.'+s]=follow(on_head(garments.glasses(eyes,(ear[0]-.004,ear[1],ear[2]),s)))
    made['headphones']=follow(on_head(garments.headphones(scalp,ear)))
w=made['watch']=garments.watch(B,BVHTree.FromPolygons([Vector(q.tolist()) for q in fig.base],[f for f,_ in polys])); bind(w,[{'lowerarm_l':.65,'hand_l':.35}]*len(w.data.vertices))
# --- jackets, coat, hooded pullover ---------------------------------------------------------------------------------------------------
tailor=Tailor(B,plain,hips,BVHTree.FromPolygons([Vector(q.tolist()) for q in fig.base],[f for f,_ in polys])); pz=B['pelvis'].z; CUTS={'top.padded':Cut(.030,.026,.012,pz-.035,'stand','gather',False,.074,.034),'top.coat':Cut(.017,.013,.011,B['calf_l'].z+.02,'turn','turn',False,0,.026,.022),'top.varsity':Cut(.014,.017,.013,pz-.015,'rib','rib',True,0,.026),'top.hoodie':Cut(.013,.014,.011,pz-.035,'hood','rib',True,0,.024)}; drawn={}
for k in OUTER:
    o=made[k]=tailor.sew(k,CUTS[k]); others=[q for q in bpy.data.objects if q is not o and not q.hide_render]
    for q in others: q.hide_render=True
    drawn[k]=garments.paint(tailor,o,512*BIG,k[4:],7+len(k))
    for q in others: q.hide_render=False
    PARTS[k]=(None,None,512,6400,0); print('SEWN',k,tris(o),flush=True)
o=made['shoes.sneaker']; others=[q for q in bpy.data.objects if q is not o and not q.hide_render]
for q in others: q.hide_render=True
drawn['shoes.sneaker']=garments.sneaker(tailor,o,512)
for q in others: q.hide_render=False
if 'top.hoodie' in made:
    o=made['top.hoodie']; neck=min((v.co.z for v in o.data.vertices if abs(v.co.x)<.03 and v.co.y<B['spine_03'].y and o.data.attributes['hood'].data[v.index].value>.5),default=B['neck_01'].z); c=garments.cords(o,B,neck+.02)
    for l in c.data.uv_layers[0].data: l.uv=(.77+(l.uv[0]-.5)*.05,.283)
    c.data.uv_layers[0].name=o.data.uv_layers.active.name; A,S=drawn['top.hoodie']; n=A.shape[0]; box=(slice(int(.276*n),int(.290*n)),slice(int(.72*n),int(.82*n))); A[box]=(.42,.42,.42,0); S[box]=(.5,.5,.7,1); decimate(o,6200); bpy.ops.object.select_all(action='DESELECT'); c.select_set(True); o.select_set(True); bpy.context.view_layer.objects.active=o; bpy.ops.object.join()
if not HERO: made['bag.back']=garments.backpack(B,made['top.padded']); made['bag.tote']=garments.tote(B,made['top.coat'])
bpy.data.objects.remove(plain)
if HERO: [bpy.data.objects.remove(made.pop(k)) for k in('top.knit','bottom.wool')]; PARTS.pop('top.knit'); PARTS.pop('bottom.wool')
# --- picture -----------------------------------------------------------------------------------------------------------------------
for k,p in PARTS.items(): decimate(made[k],p[3]*BIG)
# A plain T-shirt shows in the open neck of shirts and blouses. It is part of them and takes the second colour.
inner={}
for k in('top.shirt','top.blouse'):
    if k not in made: continue
    z0=B['neck_01'].z; t=of_body('inner',lambda i:z0-.19<fig.base[i,2]<z0-.030 and abs(fig.base[i,0])<.085 and not dom[i].startswith(('upperarm','lowerarm','hand','head'))); t.data.update()
    # It stays inside the garment everywhere, also where the garment lies tight on the body.
    for v in t.data.vertices: v.co-=v.normal*.0035
    cloth=BVHTree.FromPolygons([v.co.copy() for v in made[k].data.vertices],[tuple(p.vertices) for p in made[k].data.polygons])
    for _ in range(3):
        for v in t.data.vertices:
            at,n,_i,d=cloth.find_nearest(v.co)
            if n.dot(v.normal)<0: n=-n
            gap=(v.co-at).dot(n)
            if d<.03 and gap>-.006: v.co-=n*(gap+.006)
    o=made[k]; uv=o.data.uv_layers.active; q=np.empty(len(uv.data)*2,np.float32); uv.data.foreach_get('uv',q); q=q.reshape(-1,2); lo,hi=q.min(0),q.max(0); o.data.calc_loop_triangles(); T=np.array([x.loops[:] for x in o.data.loop_triangles]); G=256; p=(q-lo)/(hi-lo); _,busy=skin.raster(p,T,np.zeros((len(q),1),np.float32),G); n=np.clip((p*G).astype(int),0,G-1); busy[n[:,1],n[:,0]]=True; free=~busy; free[[0,-1]]=False; free[:,[0,-1]]=False; room=0
    # The place farthest from everything the garment itself uses.
    while True:
        less=free&np.roll(free,1,0)&np.roll(free,-1,0)&np.roll(free,1,1)&np.roll(free,-1,1)
        if not less.any(): break
        free=less; room+=1
    at=np.argwhere(free); print('INNER',k,'room',room,'of',G,flush=True)
    if room<6: raise SystemExit(k+': no room in the layout for the T-shirt')
    c=(at[0][::-1]+.5)/G; inner[k]=c; p=lo+c*(hi-lo); lay=t.data.uv_layers[0]; lay.name=uv.name
    for l in lay.data: l.uv=p.tolist()
    bpy.ops.object.select_all(action='DESELECT'); t.select_set(True); o.select_set(True); bpy.context.view_layer.objects.active=o; bpy.ops.object.join()
TILE={'head':0,'hands':256,'legs':256,'feet':128,'eyes':256,'lash':128,'bag.back':256,'bag.tote':256,'glasses.horn':128,'glasses.wire':128,'headphones':128,'watch':128,'hair':512}; TILE.update({k:p[2] for k,p in PARTS.items()}); TILE['shoes.sneaker']=512//BIG
SZ=2048; atlas=np.zeros((SZ,SZ*2,4),np.float32); surf=np.zeros((SZ,SZ*2,4),np.float32); surf[...]=(.5,.5,.8,1); used=np.zeros((SZ//128,SZ//128),bool)
def place(px):
    n=px//128
    for r in range(0,used.shape[0]-n+1,n):
        for c in range(0,used.shape[1]-n+1,n):
            if not used[r:r+n,c:c+n].any(): used[r:r+n,c:c+n]=True; return c*128,r*128
    raise SystemExit('the picture is full')
def crop(a,u0,v0,u1,v1,px):
    h,w=a.shape[:2]; f=max(1,int(round(max((u1-u0)*w,(v1-v0)*h)/px))); g=px*f; X=(u0+(u1-u0)*(np.arange(g)+.5)/g)*w-.5; Y=(v0+(v1-v0)*(np.arange(g)+.5)/g)*h-.5; x0,y0=np.floor(X).astype(int),np.floor(Y).astype(int); fx,fy=(X-x0)[None,:,None],(Y-y0)[:,None,None]; at=lambda y,x:a[np.clip(y,0,h-1)[:,None],np.clip(x,0,w-1)[None,:]]
    s=(at(y0,x0)*(1-fx)+at(y0,x0+1)*fx)*(1-fy)+(at(y0+1,x0)*(1-fx)+at(y0+1,x0+1)*fx)*fy; return s.reshape(px,f,px,f,-1).mean((1,3))
weave=lambda n,f:.5+.25*np.sin(np.arange(n)*f)[None,:]+.25*np.sin(np.arange(n)*f)[:,None]
def plainpicture(k,px):
    """Simple materials painted by hand: canvas, nylon, plastic, metal."""
    y,x=(np.mgrid[0:px,0:px]+.5)/px; C=np.ones((px,px)); H=np.zeros((px,px)); r=.8
    if k=='bag.back':
        C*=.92+.16*weave(px,2.1); r=.62
        for c in(.66,.415): C*=1-.55*np.exp(-((y-c)/.006)**2)*(np.abs(x-.5)<.27); H-=np.exp(-((y-c)/.006)**2)
        C*=1-.35*np.exp(-((np.abs(x-.5)-.255)/.004)**2)
    elif k=='bag.tote': C*=.93+.14*weave(px,2.5); r=.93; C*=1-.25*np.exp(-((y-.62)/.004)**2)
    elif k=='glasses.horn': C*=1+.35*np.sin(x*60+3*np.sin(y*40)); r=.18
    elif k=='glasses.wire': r=.24
    elif k=='headphones': r=.36
    else: r=.30
    d=lambda a,ax:(np.roll(a,-1,ax)-np.roll(a,1,ax))*.35; S=np.stack([.5-d(H,1)*.5,.5-d(H,0)*.5,np.full((px,px),r),np.ones((px,px))],-1); return np.concatenate([np.repeat(C[...,None],3,-1)*.4166,np.ones((px,px,1))],-1).astype(np.float32),S.astype(np.float32)
full=skin.load(lib.skin('young_asian_'+('male' if SEX=='m' else 'female'))); hairat=None
def put(px,c,s,at=None):
    x,y=at or place(px); atlas[y:y+px,x:x+px]=c; surf[y:y+px,x:x+px]=s; return x,y
for i,(c,s) in enumerate(faceimg): put(FACE,c,s,(SZ+(i%2)*FACE if not HERO else SZ,(i//2)*FACE if not HERO else 0))
for k in sorted(made,key=lambda k:-TILE[k.split('@')[0] if not k.startswith('hair') else 'hair']):
    o=made[k]; me=o.data; uv=me.uv_layers.active; px=TILE['hair' if k.startswith('hair') else k]*BIG if k!='head' else 0; q=np.empty(len(uv.data)*2,np.float32); uv.data.foreach_get('uv',q); q=q.reshape(-1,2); print('TILE',k,px,flush=True)
    if q.min()<-.02 or q.max()>1.02: print('WRAPPED UV',k,q.min(0),q.max(0)); q=np.where((q<0)|(q>1),q%1,q)
    if k=='head': q=(q*FACE+np.array((SZ,0)))/np.array((SZ*2,SZ))
    elif k.startswith('hair'):
        if hairat is None: c=hair.paint_strands(px,px); s=np.zeros((px,px,4),np.float32); s[...]=(.5,.5,.42,.9); hairat=put(px,c,s)
        q=(q*(px-2)+1+np.array(hairat))/np.array((SZ*2,SZ))
    else:
        pad=3/px; u0,v0=q.min(0); u1,v1=q.max(0); sx,sy=(u1-u0)*pad,(v1-v0)*pad; u0,u1,v0,v1=u0-sx,u1+sx,v0-sy,v1+sy
        if k in drawn: c=crop(drawn[k][0],u0,v0,u1,v1,px); s=crop(drawn[k][1],u0,v0,u1,v1,px)
        elif k in('bag.back','bag.tote','headphones','watch') or k.startswith('glasses'): c,s=plainpicture(k,px); u0,v0,u1,v1=0,0,1,1
        elif k=='eyes': c=crop(skin.paint_eye(px),u0,v0,u1,v1,px); s=np.zeros((px,px,4),np.float32); s[...]=(.5,.5,.06,.42)
        elif k=='lash':
            d=os.path.dirname(lib.file('eyelashes',lashkind)); a=skin.load(d+'/'+[f for f in os.listdir(d) if f.endswith('.png')][0]); c=crop(a,u0,v0,u1,v1,px); c[...,:3]=.30; c[...,3]*=1 if SEX=='f' else .66; s=np.zeros((px,px,4),np.float32); s[...]=(.5,.5,.6,1)
        elif k in('hands','legs','feet'):
            c=crop(full,u0,v0,u1,v1,px); m=c[...,:3].sum(-1)>.12; mean=np.median(c[m][:,:3],0); base=np.array(skin.TONE['neutral']) if k=='hands' else np.ones(3); c[...,:3]=np.clip((c[...,:3] if k=='hands' else np.repeat(c[...,:3].mean(-1,keepdims=True),3,-1))/(mean if k=='hands' else mean.mean())*base,0,2)*.5; c[...,3]=1; c[...,:3]=np.where(m[...,None],(np.maximum(c[...,:3],1e-4)/(base*.5))**.55*base*.54,c[...,:3]) if k=='hands' else c[...,:3]; s=np.zeros((px,px,4),np.float32); lum=c[...,1]/max(1e-3,float(np.median(c[m][:,1]))); s[...]=(.5,.5,.52 if k=='hands' else .62,1)
            if k=='hands': g=skin.blur(lum,.6)-skin.blur(lum,3); s[...,0]=np.clip(.5-(np.roll(g,-1,1)-np.roll(g,1,1))*1.4,.2,.8); s[...,1]=np.clip(.5-(np.roll(g,-1,0)-np.roll(g,1,0))*1.4,.2,.8)
        else:
            c=crop(picture(o),u0,v0,u1,v1,px); N=picture(o,True); lum=c[...,:3]@np.array([.2126,.7152,.0722]); flat=c[...,:3]/max(float(lum.mean()),1e-3)
            if k.startswith('shoes'): flat=1+(np.repeat(flat.mean(-1,keepdims=True),3,-1)-1)*(.45 if 'sneaker' in k else .7)
            # The stripes of the source are loud; a trace of them is left in one tone.
            if k in('top.shirt','top.blouse'): g=flat.mean(-1,keepdims=True); flat=np.repeat(1+(g/float(g.mean())-1)*.30,3,-1)
            tone=flat.reshape(-1,3).mean(0); flat=flat/np.maximum(tone,.05); c[...,:3]=np.clip(flat,0,2.4)*.4166; c[...,3]=1; s=np.zeros((px,px,4),np.float32); s[...]=(.5,.5,PARTS[k][4],1)
            if N is not None: s[...,:2]=crop(N,u0,v0,u1,v1,px)[...,:2]
            g=skin.blur(lum/max(float(lum.mean()),1e-3),6*BIG); s[...,3]=np.clip(.55+.5*g,.5,1)
        if k in inner:
            w=(inner[k]*(np.array([u1-u0,v1-v0])-2*np.array([sx,sy]))+np.array([sx,sy]))/np.array([u1-u0,v1-v0])*px; i,j=int(w[0]),int(w[1]); r=max(4,px//64); box=(slice(max(0,j-r),j+r),slice(max(0,i-r),i+r)); c[box]=(.4166,.4166,.4166,0); s[box]=(.5,.5,.92,1)
        x,y=put(px,c,s); q=(q-np.array([u0,v0]))/np.array([u1-u0,v1-v0]); q=(q*px+np.array([x,y]))/np.array((SZ*2,SZ))
    uv.data.foreach_set('uv',q.astype(np.float32).ravel()); uv.name='uv'
    for other in [l for l in me.uv_layers if l!=uv]: me.uv_layers.remove(other)
srgb=lambda a:np.where(a<=.0031308,a*12.92,1.055*np.clip(a,0,None)**(1/2.4)-.055); atlas[...,:3]=srgb(np.clip(atlas[...,:3],0,1)); base=os.path.basename(OUT)[:-4]
def image(name,a,data):
    im=bpy.data.images.new(name,SZ*2,SZ,alpha=True); im.colorspace_settings.name='Non-Color' if data else 'sRGB'; im.alpha_mode='CHANNEL_PACKED'; im.pixels.foreach_set(a.astype(np.float32).ravel()); im.update(); im.filepath_raw=os.path.dirname(OUT)+'/'+name+'.png'; im.file_format='PNG'; im.save(); im.pack(); return im
ic,inn=image(base+'_c',atlas,False),image(base+'_n',surf,True)
for k,o in made.items():
    mt=bpy.data.materials.new(k); mt.use_nodes=True; o.data.materials.clear(); o.data.materials.append(mt); o.name=k; o.data.name=k; o.parent=rig; o.hide_render=False
    for a in [a.name for a in o.data.attributes if a.name in garments.MARKS+('path',)]: o.data.attributes.remove(o.data.attributes[a])
    for p in o.data.polygons: p.use_smooth=True; p.material_index=0
    if not any(m.type=='ARMATURE' for m in o.modifiers): a=o.modifiers.new('Armature','ARMATURE'); a.object=rig
bpy.data.objects.remove(body); rig.name=base; print('TRIS',json.dumps({k:tris(o) for k,o in made.items()}),'ALL',sum(tris(o) for k,o in made.items() if '@' not in k)); json.dump({'used':lib.used,'tones':{f[0]:[a/b for a,b in zip(skin.TONE[t],skin.TONE['neutral'])] for f,t in zip(faces,TONES)}},open(OUT.replace('.glb','.json'),'w'),indent=1)
bpy.ops.wm.save_as_mainfile(filepath=OUT.replace('.glb','.blend'))
bpy.ops.export_scene.gltf(filepath=OUT,export_format='GLB',export_animations=False,export_yup=True,export_apply=False,export_skins=True,export_morph=True,export_morph_normal=False,export_materials='EXPORT')
print('DONE',OUT,os.path.getsize(OUT))


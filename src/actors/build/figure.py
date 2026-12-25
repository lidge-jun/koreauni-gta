"""CC0 MakeHuman sources, face shapes and fitting. Used by the crowd and the player builders inside Blender."""
import bpy, os, re, json
import numpy as np
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.entities.objectproperties import HumanObjectProperties

both=lambda n,w:[('eyes/%s-eye-%s'%(s,n),w) for s in 'lr']
cheek=lambda n,w:[('cheek/%s-cheek-%s'%(s,n),w) for s in 'lr']
unit=lambda n,w:('expression/units/asian/'+n,w)
# A relaxed look: the neutral figure frowns a little.
CALM=[unit('mouth-corner-puller',.26)]
# The lips of the source figure are fuller than most.
LIPS={'m':[('mouth/mouth-upperlip-volume-decr',.85),('mouth/mouth-lowerlip-volume-decr',.55),('mouth/mouth-upperlip-height-decr',.5),('mouth/mouth-lowerlip-height-decr',.5),('mouth/mouth-philtrum-volume-decr',.55),('mouth/mouth-scale-horiz-decr',.28),('mouth/mouth-trans-backward',.35)],'f':[('mouth/mouth-upperlip-volume-decr',.45),('mouth/mouth-lowerlip-volume-decr',.3),('mouth/mouth-upperlip-height-decr',.5),('mouth/mouth-lowerlip-height-decr',.3),('mouth/mouth-philtrum-volume-decr',.7),('mouth/mouth-scale-horiz-decr',.32),('mouth/mouth-trans-backward',.2)]}
def face_targets(sex,shape): return shape+LIPS[sex]+CALM
BLINK=[unit('eye-left-closure',1),unit('eye-right-closure',1)]
# name, skin, brows, shape. The first one is the shape stored in the mesh, the others are differences to it.
FACES={
 'm':[('a','young','soft',[('head/head-oval',.5),('nose/nose-width1-decr',.3)]+both('epicanthus-in',.4)),
      ('b','young','straight',[('head/head-square',.45),('chin/chin-width-incr',.3),('nose/nose-width2-incr',.3),('head/head-fat-incr',.18)]+both('epicanthus-in',.6)+both('height2-decr',.3)+cheek('bones-incr',.35)),
      ('c','young','thick',[('head/head-invertedtriangular',.5),('nose/nose-hump-incr',.22),('chin/chin-height-incr',.25)]+both('scale-incr',.2)+both('eyefold-up',.3)+cheek('volume-decr',.35)),
      ('d','middleage','straight',[('head/head-age-incr',.55),('head/head-round',.35),('nose/nose-volume-incr',.3),('head/head-fat-incr',.25)]+both('bag-incr',.4)+both('epicanthus-in',.5)+cheek('volume-incr',.2))],
 'f':[('a','young','soft',[('head/head-oval',.6),('nose/nose-width2-decr',.3)]+both('scale-incr',.25)+both('epicanthus-in',.35)),
      ('b','young','straight',[('head/head-round',.55),('nose/nose-point-up',.22),('head/head-fat-incr',.15)]+both('epicanthus-in',.6)+both('height2-decr',.2)+cheek('volume-incr',.3)),
      ('c','young','arched',[('head/head-diamond',.35),('chin/chin-triangle',.35),('nose/nose-hump-incr',.12)]+both('eyefold-up',.35)+both('corner2-up',.3)+cheek('bones-incr',.25)),
      ('d','middleage','soft',[('head/head-age-incr',.55),('head/head-square',.2),('mouth/mouth-laugh-lines-in',.25)]+both('bag-incr',.35)+both('epicanthus-in',.45))],
 'hero':[('h','young','straight',[('head/head-oval',.4),('head/head-invertedtriangular',.22),('nose/nose-width1-decr',.35),('nose/nose-hump-incr',.12),('chin/chin-height-incr',.12)]+both('scale-incr',.15)+both('epicanthus-in',.3)+both('eyefold-up',.2)+cheek('volume-decr',.15))]}
HEIGHT={'m':1.74,'f':1.62}

class Library:
    """Finds MakeHuman files and refuses everything whose own header and pack entry do not both say CC0."""
    def __init__(self,lab):
        self.data=lab+'/bl_user/extensions/.user/user_default/mpfb/data/'; self.targets=lab+'/bl_user/extensions/user_default/mpfb/data/targets/'; self.used={}; self.packs={}
        for f in os.listdir(self.data+'packs'):
            for k,v in json.load(open(self.data+'packs/'+f)).items():
                if isinstance(v,dict): self.packs[k]=v
    def file(self,kind,name,ends=('.mhclo','.proxy')):
        d=self.data+kind+'/'+name+'/'; return d+[x for x in sorted(os.listdir(d)) if x.endswith(ends)][0]
    def check(self,kind,name):
        head=open(self.file(kind,name,('.mhclo','.proxy') if kind!='skins' else ('.mhmat',)),errors='ignore').read(3000); own=re.search(r'released as CC0|license:?\s*CC-?0',head,re.I) and not re.search(r'AGPL|CC.?BY',head,re.I); pack=self.packs.get(name,{}); lic=str(pack.get('license',''))
        if not own or not re.match(r'CC-?0',lic,re.I): raise SystemExit('%s/%s is not clearly CC0: header %s, pack "%s"'%(kind,name,'fine' if own else 'unclear',lic))
        self.used[kind+'/'+name]={'author':pack.get('author','MakeHuman team'),'source':pack.get('source','https://static.makehumancommunity.org/about/license.html')}
    def skin(self,name):
        self.check('skins',name); d=self.data+'skins/'+name+'/'; return d+[x for x in sorted(os.listdir(d)) if x.endswith('.png') and 'norm' not in x.lower()][0]

class Figure:
    """One MakeHuman body whose coordinates can be asked for any set of shape targets."""
    def __init__(self,lib,sex,weight=.42):
        self.lib=lib; mac=TargetService.get_default_macro_info_dict(); mac.update(gender={'m':1.0,'f':0.0}[sex],age=.46,muscle=.5,weight=weight,height=.5,proportions=.6); mac['race']={'asian':1.0,'caucasian':0.0,'african':0.0}
        self.body=b=HumanService.create_human(macro_detail_dict=mac); lo,hi=0.0,1.0; names={g.index:g.name for g in b.vertex_groups}; n=len(b.data.vertices); self.groups={}
        for v in b.data.vertices:
            for g in v.groups: self.groups.setdefault(names[g.group],np.zeros(n,np.float32))[v.index]=g.weight
        skin=self.groups['body']>0
        for _ in range(12):
            mid=(lo+hi)/2; HumanObjectProperties.set_value('height',mid,entity_reference=b); TargetService.reapply_macro_details(b); z=self.mix()[skin,2]
            if z.max()-z.min()<HEIGHT[sex]: lo=mid
            else: hi=mid
        self.eyes=Fit(lib,'eyes','high-poly'); self.keys={}; self.base=self.mix(); self.floor=self.base[skin,2].min(); self.base[:,2]-=self.floor
    def mix(self):
        k=self.body.data.shape_keys.key_blocks; n=len(self.body.data.vertices); a=np.empty(n*3,np.float32); k[0].data.foreach_get('co',a); out=a.copy()
        for q in k[1:]:
            if q.value: c=np.empty(n*3,np.float32); q.data.foreach_get('co',c); out+=q.value*(c-a)
        return out.reshape(-1,3)
    def eye_points(self,x): return self.eyes.at(x)
    def target(self,name):
        if name not in self.keys:
            p=self.lib.targets+name+'.target.gz'
            if not os.path.exists(p): raise SystemExit('there is no shape target '+name)
            TargetService.load_target(self.body,p,weight=0.0,name='t%d'%len(self.keys)); k=self.body.data.shape_keys.key_blocks; n=len(self.body.data.vertices)*3; a,c=np.empty(n,np.float32),np.empty(n,np.float32); k[0].data.foreach_get('co',a); k['t%d'%len(self.keys)].data.foreach_get('co',c); self.keys[name]=(c-a).reshape(-1,3)
        return self.keys[name]
    def shaped(self,targets):
        x=self.base.copy()
        for n,w in targets: x+=w*self.target(n)
        return x

class Fit:
    """A piece of clothing, hair or lashes bound to the body as its .mhclo file says; at() gives its points for any body."""
    def __init__(self,lib,kind,name):
        lib.check(kind,name); p=lib.file(kind,name); rows=[]; self.scale={}; on=False; self.obj=None
        for line in open(p,errors='ignore'):
            q=line.split()
            if not q or q[0].startswith('#'): continue
            if q[0] in('x_scale','y_scale','z_scale'): self.scale[q[0][0]]=(int(q[1]),int(q[2]),float(q[3])); continue
            if q[0]=='obj_file': self.obj=os.path.dirname(p)+'/'+q[1]
            if q[0]=='verts': on=True; continue
            if q[0]=='delete_verts': break
            if on:
                # Other entries may stand between the word verts and the numbers.
                try: v=[float(x) for x in q]
                except ValueError: continue
                rows.append((v[0],v[0],v[0],1,0,0,0,0,0) if len(v)==1 else tuple(v[:9])+(0,)*(9-len(v)))
        r=np.array(rows); self.i=r[:,:3].astype(int); self.w=r[:,3:6].astype(np.float32); self.o=r[:,6:9].astype(np.float32)
        V,T,F=[],[],[]
        for line in open(self.obj,errors='ignore'):
            q=line.split()
            if not q: continue
            if q[0]=='v': V.append([float(x) for x in q[1:4]])
            elif q[0]=='vt': T.append([float(x) for x in q[1:3]])
            elif q[0]=='f': F.append([[int(y) if y else 0 for y in x.split('/')][:2] for x in q[1:]])
        self.uv=np.array(T,np.float32); self.faces=F; self.count=len(V)
        if len(V)!=len(self.i): raise SystemExit('%s: %d points in the file, %d bound'%(name,len(V),len(self.i)))
    def at(self,x):
        # MakeHuman is y up and z ahead in decimetres; here z is up and -y ahead in metres.
        s=[]
        for k,axis in (('x',0),('y',2),('z',1)): a,b,ref=self.scale.get(k,(0,0,0)); s.append(abs(x[a,axis]-x[b,axis])/ref if ref else .1)
        o=self.o*np.array(s,np.float32); return (x[self.i]*self.w[...,None]).sum(1)+np.stack([o[:,0],-o[:,2],o[:,1]],1)
    def mesh(self,name,x):
        me=bpy.data.meshes.new(name); me.from_pydata(self.at(x).tolist(),[],[[c[0]-1 for c in f] for f in self.faces]); uv=me.uv_layers.new(name='uv'); k=0
        for f in self.faces:
            for c in f: uv.data[k].uv=self.uv[c[1]-1] if c[1] else (0,0); k+=1
        for p in me.polygons: p.use_smooth=True
        me.update(); o=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(o); return o


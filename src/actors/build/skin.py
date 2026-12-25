"""Paints faces: skin with blood, pores, brows and hairline, and eyes. Every picture is made in linear light.
Skin picture: rgb is half the albedo, alpha is 0 where hair grows (brows, scalp) and 1 on bare skin.
Surface picture: r, g normal, b roughness, a occlusion.
"""
import bpy, math
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree

U0,U1,V0,V1=.636,1.0,.135,.825
def _axis(lo,hi,mid,wide,floor):
    x=np.linspace(lo,hi,2001); d=floor+np.exp(-((x-mid)/wide)**4); c=np.concatenate([[0],np.cumsum((d[1:]+d[:-1])/2)]); return x,c/c[-1]
# The face gets most of the texels, the back of the head few.
_u,_su=_axis(U0,U1,.895,.095,.22); _v,_sv=_axis(V0,V1,.482,.135,.20)
# The neck lies in another place of the source layout; it gets a strip along the top.
TOP,NU,NV=.875,(.19,.57),(.775,.985)
def warp(uv): return np.where((uv[...,:1]>U0-.01),np.stack([np.interp(uv[...,0],_u,_su),np.interp(uv[...,1],_v,_sv)*TOP],-1),np.stack([(uv[...,0]-NU[0])/(NU[1]-NU[0]),TOP+.01+(uv[...,1]-NV[0])/(NV[1]-NV[0])*(.99-TOP)],-1))
def unwarp(st): return np.where(st[...,1:]<TOP+.004,np.stack([np.interp(st[...,0],_su,_u),np.interp(st[...,1]/TOP,_sv,_v)],-1),np.stack([NU[0]+st[...,0]*(NU[1]-NU[0]),NV[0]+(st[...,1]-TOP-.01)/(.99-TOP)*(NV[1]-NV[0])],-1))
def smooth(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def to_linear(a): return np.where(a<=.04045,a/12.92,((a+.055)/1.055)**2.4)
def load(path,data=False):
    im=bpy.data.images.load(path); a=np.empty(im.size[0]*im.size[1]*4,np.float32); im.pixels.foreach_get(a); a=a.reshape(im.size[1],im.size[0],4); bpy.data.images.remove(im); return a if data else np.concatenate([to_linear(a[...,:3]),a[...,3:]],-1)
def sample(a,u,v):
    h,w=a.shape[:2]; x=np.clip(u*w-.5,0,w-1.001); y=np.clip(v*h-.5,0,h-1.001); i,j=x.astype(int),y.astype(int); f,g=(x-i)[...,None],(y-j)[...,None]; return (a[j,i]*(1-f)+a[j,i+1]*f)*(1-g)+(a[j+1,i]*(1-f)+a[j+1,i+1]*f)*g
def blur(a,r):
    if r<.3: return a
    n=int(math.ceil(r*2.5)); k=np.exp(-.5*(np.arange(-n,n+1)/r)**2); k/=k.sum(); b=np.zeros_like(a)
    for i,w in enumerate(k): b+=w*np.take(a,np.clip(np.arange(a.shape[0])+i-n,0,a.shape[0]-1),0)
    c=np.zeros_like(a)
    for i,w in enumerate(k): c+=w*np.take(b,np.clip(np.arange(a.shape[1])+i-n,0,a.shape[1]-1),1)
    return c
def noise(p,size,seed,octaves=3):
    """Smooth noise in space, so that seams of the layout do not show. size: metres of the largest waves."""
    r=np.random.default_rng(seed); out=np.zeros(p.shape[:-1]); amp=1
    for _ in range(octaves):
        for _k in range(7): d=r.normal(size=3); d*=2*math.pi/size/np.linalg.norm(d)*r.uniform(.7,1.4); out+=amp*np.sin(p@d+r.uniform(0,6.28)+1.3*np.sin(p@(d[[1,2,0]]*.7)+r.uniform(0,6.28)))
        size/=2.1; amp*=.55
    return out/7
def raster(corner,tris,values,n):
    """Values of the corners of triangles at every texel. corner: positions in the picture 0..1 per loop."""
    out=np.zeros((n,n,values.shape[1]),np.float32); hit=np.zeros((n,n),bool)
    for t in tris:
        u=corner[t]*n; lo=np.clip(np.floor(u.min(0)-1).astype(int),0,n-1); hi=np.clip(np.ceil(u.max(0)+1).astype(int),1,n); d=(u[1,1]-u[2,1])*(u[0,0]-u[2,0])+(u[2,0]-u[1,0])*(u[0,1]-u[2,1])
        if abs(d)<1e-9 or (hi<=lo).any(): continue
        X,Y=np.meshgrid(np.arange(lo[0],hi[0])+.5,np.arange(lo[1],hi[1])+.5); a=((u[1,1]-u[2,1])*(X-u[2,0])+(u[2,0]-u[1,0])*(Y-u[2,1]))/d; b=((u[2,1]-u[0,1])*(X-u[2,0])+(u[0,0]-u[2,0])*(Y-u[2,1]))/d; c=1-a-b; pad=.7/max(1,min(np.ptp(u[:,0]),np.ptp(u[:,1]))); m=(a>-pad)&(b>-pad)&(c>-pad)
        if m.any(): ys,xs=(Y[m]-.5).astype(int),(X[m]-.5).astype(int); out[ys,xs]=np.stack([a,b,c],-1)[m]@values[t]; hit[ys,xs]=True
    return out,hit
def spread(a,hit,n=12):
    a=a.copy(); hit=hit.copy()
    for _ in range(n):
        for ax,s in ((0,1),(0,-1),(1,1),(1,-1)): h=np.roll(hit,s,ax); b=np.roll(a,s,ax); m=h&~hit; a[m]=b[m]; hit|=m
    return a
def bake_occlusion(o,n,distance,samples=48):
    im=bpy.data.images.new('ao',n,n,float_buffer=True); im.colorspace_settings.name='Non-Color'; m=bpy.data.materials.new('ao'); m.use_nodes=True; t=m.node_tree.nodes.new('ShaderNodeTexImage'); t.image=im; m.node_tree.nodes.active=t; old=list(o.data.materials); o.data.materials.clear(); o.data.materials.append(m)
    s=bpy.context.scene; s.render.engine='CYCLES'; s.cycles.device='CPU'; s.cycles.samples=samples
    if s.world is None: s.world=bpy.data.worlds.new('w')
    s.world.light_settings.distance=distance; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o; bpy.ops.object.bake(type='AO',margin=8); a=np.empty(n*n*4,np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im); o.data.materials.clear(); [o.data.materials.append(x) for x in old]; return a.reshape(n,n,4)[...,0]

class Head:
    """The head of a figure: which faces belong to it and where its features are."""
    def __init__(self,fig,cut):
        b=fig.body.data; uv=b.uv_layers[0].data; body=fig.groups['body']>0; x=fig.base; self.fig=fig; F,L=[],[]
        for p in b.polygons:
            v=list(p.vertices); c=np.array([uv[i].uv for i in p.loop_indices])
            if all(body[v]) and min(x[v,2])>cut and np.abs(x[v,0]).max()<.13 and (((c[:,0]>U0-.004).all() and (c[:,1]>V0-.004).all() and (c[:,1]<V1+.004).all()) or ((c>(NU[0],NV[0])).all() and (c<(NU[1],NV[1])).all())): F.append(v); L.append(c)
        self.verts=sorted({i for f in F for i in f}); to={v:i for i,v in enumerate(self.verts)}; self.faces=[[to[i] for i in f] for f in F]; self.uv=warp(np.concatenate(L)); self.loopvert=np.array([i for f in self.faces for i in f]); k=0; T=[]
        for f in self.faces: T+=[(k,k+i,k+i+1) for i in range(1,len(f)-1)]; k+=len(f)
        self.tris=np.array(T); g=fig.groups; self.marks={n:g[n][self.verts] for n in('lips','ears','scalp')}
    def mesh(self,name,x):
        me=bpy.data.meshes.new(name); me.from_pydata(x[self.verts].tolist(),[],self.faces); l=me.uv_layers.new(name='uv'); l.data.foreach_set('uv',self.uv.astype(np.float32).ravel())
        for p in me.polygons: p.use_smooth=True
        me.update(); o=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(o); return o
def eye_of(fig,x,side):
    """Middle and radius of an eyeball that fills the lids like the eye model of the source does."""
    p=fig.eye_points(x); p=p[(p[:,0]>0)==(side=='l')]; lo,hi=p.min(0),p.max(0); r=(hi[0]-lo[0])/2*.985; return np.array(((lo[0]+hi[0])/2,lo[1]+r*1.03,(lo[2]+hi[2])/2)),r

TONE={'fair':(.545,.345,.245),'neutral':(.490,.298,.203),'tan':(.420,.247,.163)}
BROWS={ # thickness mm, arch mm, droop of the outer end mm, density
 'soft':(3.3,1.6,1.8,.8),'straight':(3.9,.5,.8,1.0),'thick':(4.9,1.5,1.6,1.25),'arched':(2.8,2.6,2.6,.8)}
def paint_face(head,x,source,o_head,n,sex,brow,tone,age,seed,hairline=True):
    """Two pictures for one face. x: points of the whole figure with this face. o_head: its mesh in the scene, with eyes in place."""
    rng=np.random.default_rng(seed); fig=head.fig; V=x[head.verts]; nr=np.zeros_like(V); me=o_head.data; me.update(); nr=np.array([v.normal[:] for v in me.vertices],np.float32)
    val=np.concatenate([V,nr,*(head.marks[k][:,None] for k in('lips','ears','scalp'))],1)[head.loopvert]; R,hit=raster(head.uv,head.tris,val,n); R=spread(R,hit); P,N,lips,ears,scalp=R[...,:3],R[...,3:6],R[...,6],R[...,7],R[...,8]; px=n/1024
    ys,xs=np.mgrid[0:n,0:n]; uv=unwarp(np.stack([(xs+.5)/n,(ys+.5)/n],-1)); C=sample(source,uv[...,0],uv[...,1])[...,:3]
    (el,er_),(er,_)=eye_of(fig,x,'l'),eye_of(fig,x,'r'); ez=(el[2]+er[2])/2; ex=(abs(el[0])+abs(er[0]))/2; mid=(np.abs(V[:,0])<.007)&(V[:,2]<ez-.018)&(V[:,2]>ez-.055); tip=V[mid][np.argmin(V[mid][:,1])]; lipv=V[head.marks['lips']>0]; lc=(lipv.min(0)+lipv.max(0))/2; lw=np.ptp(lipv[:,0])/2; chin=V[np.abs(V[:,0])<.006]; chin=chin[(chin[:,2]<lc[2]-.02)&(chin[:,2]>lc[2]-.06)]; chin=chin[np.argmin(chin[:,1])]
    X,Y,Z=P[...,0],P[...,1],P[...,2]; front=smooth(.02,-.03,Y-(el[1]+.035)); near=lambda c,r:np.exp(-((P-np.asarray(c))**2).sum(-1)/r**2); sides=lambda c,r:near(c,r)+near((-c[0],c[1],c[2]),r)
    # Colour of the photograph, evened out, on the wanted tone.
    face=(front>.6)&(lips<.1)&(Z<ez+.05)&(Z>chin[2]-.005); mean=C[face].mean(0); C=C/mean*np.array(TONE[tone]); low=blur(C,14*px); C=low+(C-low)*1.15; g=np.array(TONE[tone])
    # The photographed scalp is brown stubble; bare skin goes there and hair is painted on top of it.
    sk=smooth(.05,.75,blur(scalp,10*px)); C=C*(1-sk[...,None])+(g*np.array((.94,.90,.88)))*sk[...,None]
    # Blood: cheeks, nose, ears, chin and lids are redder, the forehead and the area around the mouth paler.
    red=.55*sides((ex+.012,el[1]+.004,ez-.032),.021)+.26*near(tip,.012)+.35*near(chin,.013)+.28*smooth(.2,.8,ears)+.30*sides((ex,el[1]-.012,ez-.012),.011)+.22*sides((ex,el[1]-.012,ez+.010),.010); red*=1+.35*noise(P,.018,seed+1)
    pale=.30*near((0,tip[1]+.03,ez+.045),.035); yellow=.10*near((0,chin[1],lc[2]-.004),.022); C*=np.exp(red[...,None]*np.array((.035,-.20,-.21))+pale[...,None]*np.array((.05,.05,.05))+yellow[...,None]*np.array((-.01,-.005,-.06)))
    C*=(1+.050*noise(P,.030,seed+2)[...,None]*np.array((.6,1,1.1))+.035*noise(P,.006,seed+3)[...,None]*np.array((.5,1,1)))
    # Under the eyes the skin is thin and a little violet.
    under=sides((ex-.003,el[1]-.010,ez-.0135),.0085)*(1+age*.8); C*=np.exp(under[...,None]*np.array((-.09,-.16,-.11)))
    # Lips: a soft edge, darker and redder towards the line between them, fine vertical folds.
    seam_=V[(head.marks['lips']>.5)&(np.abs(V[:,0])<.004)]; sz=float(np.median(seam_[:,2])) if len(seam_) else lc[2]; w_=np.clip(1-(X/(lw*1.02))**2,0,1); up_=sz+{'m':.0068,'f':.0078}[sex]*w_**.75*(1-.20*np.exp(-(X/.0035)**2)); lo_=sz-{'m':.0082,'f':.0092}[sex]*w_**.6; edge_=np.clip(smooth(.0012,-.0010,Z-up_)*smooth(-.0016,.0014,Z-lo_),0,1); lm=blur(smooth(.15,.6,lips)*front*edge_,1.2*px); inner=np.exp(-((Z-lc[2]+.0004)/.0042)**2)*smooth(1.12,.55,np.abs(X)/lw); lipc={'m':np.array((.45,.205,.170)),'f':np.array((.50,.175,.150))}[sex]*(g[0]/.56)**.6; fold=np.sin(X*3900+2.2*np.sin(Z*700+X*500))*.5+np.sin(X*6100+1.7)*.3
    lipcol=lipc*(1-.30*inner[...,None]*np.array((.75,1.15,1.05)))*(1+.055*fold[...,None]); lk={'m':.50,'f':.74}[sex]; C=C*(1-lm[...,None]*lk)+lipcol*lm[...,None]*lk
    # Occlusion from the shape itself: lids, nostrils, corners of the mouth, below the jaw, behind the ears.
    ao=np.clip(bake_occlusion(o_head,n,.030),0,1); ao=spread(ao[...,None],hit)[...,0]; ao=blur(ao,1.0*px); wide=np.clip(ao/.92,0,1)
    C*=np.stack([wide**.55,wide**.85,wide**.95],-1)
    # Pores, fine lines and the grain of the lips as height in millimetres.
    f=1/px; h=np.zeros((n,n)); r1=blur(rng.normal(size=(n,n)),.8*px); r1/=r1.std(); r2=blur(rng.normal(size=(n,n)),1.7*px); r2/=r2.std(); tz=np.clip(sides((.012,tip[1]+.012,tip[2]+.004),.018)+near(tip,.012)+.6*near((0,tip[1]+.02,ez+.03),.03)+.5*sides((ex-.006,el[1],ez-.03),.02),0,1)
    pores=-np.clip(r1-.9,0,3)*(.008+.026*tz)*front; h+=pores+r2*.0045; C*=1+np.clip(pores*7,-.12,0)[...,None]*np.array((.8,1,1)); h+=lm*(.020*fold-.012*np.abs(np.sin(X*2300)))
    if age>.4:
        for dz,k in ((.028,1),(.036,.8),(.044,.7)): h-=age*.09*k*np.exp(-((Z-ez-dz-.002*np.sin(X*90))/.0008)**2)*smooth(.045,.02,np.abs(X))*front
        for a in(-.35,0,.35): h-=age*.07*np.exp(-((Z-ez+.004-(np.abs(X)-ex-.017)*a)/.0006)**2)*smooth(.016,.020,np.abs(X)-ex)*smooth(.034,.026,np.abs(X)-ex)
    # Moles, sparse and small.
    ok=np.argwhere(face)
    for q in ok[rng.integers(0,len(ok),rng.integers(2,6))]: s=near(P[q[0],q[1]],rng.uniform(.0005,.0010)); C*=np.exp(-s[...,None]*np.array((.8,1.2,1.3))*rng.uniform(.5,1))
    rough=.53-.13*tz+.05*sides((ex+.02,el[1]+.01,ez-.035),.02)-.05*near((0,tip[1]+.02,ez+.04),.03); rough=rough*(1-lm)+.42*lm; rough=rough+.10*np.exp(-((Z-sz-.0125)/.005)**2)*smooth(lw*1.1,lw*.8,np.abs(X))*front; rough+=.06*np.clip(-pores*20,0,1); rough=np.where(under>.4,rough-.03,rough)
    # Hair on skin: strokes are drawn along the surface, found by the nearest texel.
    hair=np.zeros((n,n)); idx=np.argwhere(hit&(N[...,1]<.55)); kd=KDTree(len(idx)//3+1); pts=P[idx[::3,0],idx[::3,1]]
    for i,p in enumerate(pts): kd.insert(p,i)
    kd.balance(); where=lambda p:idx[kd.find(p)[1]*3].astype(float)
    def stroke(a,b,w,k):
        a,b=where(a),where(b)
        if np.abs(a-b).max()>60*px: return
        m=int(np.abs(a-b).max()*1.6)+2; c=np.array((rng.normal(),rng.normal()))*.9*px
        for i in range(m):
            t=i/(m-1); q=a+(b-a)*t+c*4*t*(1-t); r=w*(1-.75*t**1.5); y0,x0=int(q[0]),int(q[1]); e=int(r*2)+2; ya,yb,xa,xb=max(0,y0-e),min(n,y0+e+1),max(0,x0-e),min(n,x0+e+1); yy,xx=np.mgrid[ya:yb,xa:xb]; s=k*np.exp(-((yy-q[0])**2+(xx-q[1])**2)/(2*(r*.62)**2)); hair[ya:yb,xa:xb]=np.maximum(hair[ya:yb,xa:xb],s)
    thick,arch,droop,dens=BROWS[brow]
    if sex=='m': thick,arch,droop,dens=thick*1.32,arch*.6,droop*.7,dens*1.25
    for s in(-1,1):
        for i in range(int(620*dens)):
            t=rng.beta(1.15,1.25); wide_=thick*.001*(.55+.45*math.sin(math.pi*min(1,t*1.15+.12)))*(1-.58*smooth(.6,1,t)); c=rng.uniform(-1,1); bx=ex-.0165+.0425*t; bz=ez+.0182+.0026*smooth(0,.6,t)+arch*.001*math.sin(math.pi*min(1,t*1.05))-droop*.001*t**2.2+c*wide_/2; by=el[1]-.018+.018*t*t
            out=.35+.65*smooth(0,.35,t); up=(1-smooth(0,.3,t))*.42-c*.34*smooth(.25,.7,t)-.10*t; l=rng.uniform(.0045,.0085)*(1-.35*t); d=np.array((out,.0,up)); d/=np.linalg.norm(d); a=np.array((s*bx,by,bz)); b=a+np.array((s*d[0],.25*d[0],d[2]))*l; stroke(a,b,1.15*px*rng.uniform(.75,1.2),rng.uniform(.7,1.0)*(1-.40*smooth(.14,0,t)))
        C*=np.exp(-.42*dens*np.exp(-(((np.abs(X)-ex-.004)/.019)**2+((Z-ez-.0195-arch*.0005)/.0026)**2))*(np.sign(X)==s)*front)[...,None]
    if sex=='m':
        # Shaved beard: a cool shade and short dots on the upper lip and the chin.
        b=np.clip(np.exp(-((Z-lc[2]-.0115)/.0045)**2)*smooth(.030,.018,np.abs(X))+.8*np.exp(-((Z-lc[2]+.024)/.012)**2)*smooth(.038,.02,np.abs(X)),0,1)*front*(1-lm); C*=np.exp(-b[...,None]*np.array((.085,.050,.022))*(1+age)); dots=blur((rng.random((n,n))>.985).astype(float),.6*px)*b; C*=np.exp(-dots[...,None]*1.1)
    # Roots of the hair: dense on the scalp, thinning out over a centimetre at the hairline.
    if hairline:
        q=blur(scalp,7*px)+.10*noise(P,.012,seed+5)+.05*noise(P,.004,seed+6); grain=blur(rng.normal(size=(n,n)),.7*px); grain/=grain.std(); root=smooth(.18,.72,q); hair=np.maximum(hair,np.clip(root*1.25-(1-root)*np.clip(.55+.5*grain,0,1.2),0,1)*.96)
    rough=rough*(1-hair)+.62*hair; h+=hair*.05
    # Millimetres of height to a normal. The size of a texel in space comes from the position map.
    gx=np.linalg.norm(np.roll(P,-1,1)-np.roll(P,1,1),axis=-1)*500; gy=np.linalg.norm(np.roll(P,-1,0)-np.roll(P,1,0),axis=-1)*500; gx,gy=np.clip(gx,.06,3),np.clip(gy,.06,3); dx=(np.roll(h,-1,1)-np.roll(h,1,1))/(2*gx); dy=(np.roll(h,-1,0)-np.roll(h,1,0))/(2*gy); dx[~hit]=dy[~hit]=0; m=np.stack([-np.clip(dx,-1,1),-np.clip(dy,-1,1),np.ones_like(dx)],-1); m/=np.linalg.norm(m,axis=-1,keepdims=True)
    A=np.concatenate([np.clip(C*.5,0,1),(1-hair)[...,None]],-1); S=np.stack([m[...,0]*.5+.5,m[...,1]*.5+.5,np.clip(rough,.05,1),.55+.45*wide],-1); return spread(A,hit).astype(np.float32),spread(S,hit).astype(np.float32)

# The source has eyeballs of 32 mm; with a natural share the iris would be a third too large.
IRIS=.385
def eyeball(fig,x,name='eyes',rings=14,seg=24):
    """Both eyes as front half-balls with a bulging cornea. The layout looks at the eye from the front, u for both eyes from left to right."""
    V,F,UV=[],[],[]
    for s in 'lr':
        c,r=eye_of(fig,x,s); k=len(V); a0=math.asin(min(1,IRIS))
        for i in range(rings+1):
            t=(i/rings)**.85*math.radians(100)
            for j in range(seg):
                a=2*math.pi*j/seg; p=np.array((math.sin(t)*math.cos(a),-math.cos(t),math.sin(t)*math.sin(a))); b=1+.075*max(0,1-(t/(a0*1.12))**2)**1.0; V.append(tuple(c+p*r*b)); q=math.sin(min(t,math.pi/2))+(max(0,t-math.pi/2))*.3; UV.append((.5+.40*q*math.cos(a),.5+.40*q*math.sin(a)))
        for i in range(rings):
            for j in range(seg):
                a,b,c2,d=k+i*seg+j,k+i*seg+(j+1)%seg,k+(i+1)*seg+(j+1)%seg,k+(i+1)*seg+j; F.append((a,b,c2,d) if i else (a,c2,d))
    me=bpy.data.meshes.new(name); me.from_pydata(V,[],F); l=me.uv_layers.new(name='uv')
    for p in me.polygons:
        p.use_smooth=True
        for i in p.loop_indices: l.data[i].uv=UV[me.loops[i].vertex_index]
    me.update(); o=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(o); return o
def paint_eye(n,seed=3):
    rng=np.random.default_rng(seed); ys,xs=np.mgrid[0:n,0:n]; u,v=(xs+.5)/n-.5,(ys+.5)/n-.5; r=np.hypot(u,v)/.40; a=np.arctan2(v,u); R=r/IRIS; white=np.ones((n,n,3))*np.array((.62,.565,.52)); edge=smooth(.62,1.05,r); white=white*(1-edge[...,None]*np.array((.10,.34,.36)))
    vein=np.zeros((n,n))
    for _ in range(26):
        t=rng.uniform(0,6.28); q=1.15
        for _k in range(60):
            y,x=(math.sin(t)*q*.40+.5)*n,(math.cos(t)*q*.40+.5)*n; vein+=np.exp(-((xs-x)**2+(ys-y)**2)/(2*(n/420)**2))*.05*q; q-=.009; t+=rng.normal()*.03
            if q<.66: break
    white*=np.exp(-np.clip(vein,0,.5)[...,None]*np.array((.12,.9,.8)))
    fib=sum(np.sin(a*k+rng.uniform(0,6.28)+1.2*np.sin(R*rng.uniform(4,9)+k))*w for k,w in((37,.30),(61,.26),(23,.22),(97,.2),(13,.15))); t=np.clip((R-.36)/.64,0,1); iris=np.array((.030,.0145,.0080))*(1-t)[...,None]+np.array((.042,.0215,.0125))*t[...,None]; iris=iris*(1+.55*fib*(.4+.6*np.sin(np.pi*np.clip(t,0,1))))[...,None]; iris*=(1+1.4*np.exp(-((R-.47)/.07)**2)*(1+.5*fib))[...,None]; iris*=(1+1.1*smooth(.35,-.75,v/.40/IRIS)*np.sin(np.pi*np.clip(t,0,1)))[...,None]; iris*=(1-.80*smooth(.80,1.0,R))[...,None]
    pupil=smooth(.40,.35,R)[...,None]; iris=iris*(1-pupil)+.0022*pupil; m=smooth(1.03,.95,R)[...,None]; C=white*(1-m)+iris*m; C*=(1-.35*np.exp(-((R-1.02)/.06)**2))[...,None]; 
    # The upper lid shades the ball below it, and so do both corners.
    C*=(1-.55*smooth(.045,.165,v)-.10*smooth(-.10,-.17,v))[...,None]*(1-.42*smooth(.20,.36,np.abs(u)))[...,None]; return np.concatenate([np.clip(C,0,1)*.5,np.ones((n,n,1))],-1).astype(np.float32)
def upper_lashes(o,fig,x):
    """Takes away the lashes of the lower lids, which read as make-up on men. Returns the old numbers of the points that stay, in their new order."""
    balls=[eye_of(fig,x,s) for s in 'lr']; me=o.data; P=np.array([v.co[:] for v in me.vertices]); par=list(range(len(P)))
    def find(a):
        while par[a]!=a: par[a]=par[par[a]]; a=par[a]
        return a
    # Lashes hang together in strips; a strip goes or stays as a whole.
    for e in me.edges: par[find(e.vertices[0])]=find(e.vertices[1])
    root=np.array([find(i) for i in range(len(P))]); stay=np.zeros(len(P),bool)
    for r in set(root): m=root==r; c=P[m].mean(0); b=min(balls,key=lambda q:np.linalg.norm(c-q[0])); stay[m]=c[2]>b[0][2]; print('LASH strip',m.sum(),'points, side','l' if c[0]>0 else 'r','height %.1f mm'%((c[2]-b[0][2])*1000),'stays' if c[2]>b[0][2] else 'goes')
    keep=np.nonzero(stay)[0]; to={int(v):i for i,v in enumerate(keep)}; uv=me.uv_layers[0]; F,U=[],[]
    for p in me.polygons:
        if all(stay[list(p.vertices)]): F.append([to[v] for v in p.vertices]); U+=[tuple(uv.data[i].uv) for i in p.loop_indices]
    name=uv.name; new=bpy.data.meshes.new(me.name); new.from_pydata(P[keep].tolist(),[],F); l=new.uv_layers.new(name=name); l.data.foreach_set('uv',np.array(U,np.float32).ravel()); new.update(); o.data=new
    for p in new.polygons: p.use_smooth=True
    return [int(v) for v in keep]
def lash_length(o,fig,x,k):
    """Pulls the tips of lashes back towards the lid. Their roots are the points close to the eyeball."""
    balls=[eye_of(fig,x,s) for s in 'lr']
    for v in o.data.vertices:
        c,r=min(balls,key=lambda b:np.linalg.norm(np.array(v.co)-b[0])); d=np.array(v.co)-c; l=np.linalg.norm(d); root=r*1.03
        if l>root: v.co=(c+d*(root+(l-root)*k)/l).tolist()
    o.data.update()

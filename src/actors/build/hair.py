"""Hair made of strips that grow from the scalp. Every strip carries a picture of many strands; the painted scalp below hides gaps."""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

def smooth(a,b,x): t=min(1,max(0,(x-a)/(b-a))); return t*t*(3-2*t)
class Scalp:
    """Shape of a head and the places where hair can grow."""
    def __init__(self,head,x):
        self.v=x[head.verts]; tri=[]; fig=head.fig; skin=fig.groups['body']>0; faces=[list(f.vertices) for f in fig.body.data.polygons if all(skin[list(f.vertices)])]
        # Shoulders and chest: long hair lies on them, with room for a collar.
        self.torso=BVHTree.FromPolygons([Vector(q.tolist()) for q in x],[f for f in faces if max(x[f,2])<self.v[:,2].min()+.10 and max(abs(x[f,0]))<.26])
        for f in head.faces: tri+=[(f[0],f[i],f[i+1]) for i in range(1,len(f)-1)]
        s=head.marks['scalp']; ear=head.marks['ears']; P=[Vector(p.tolist()) for p in self.v]
        # Short hair follows the skull and goes around the ears; long hair hangs over a smooth hull that includes them.
        self.skull=BVHTree.FromPolygons(P,[t for t in tri if max(ear[list(t)])<.3]); low=self.v[s>.5][:,2].min(); bm=bmesh.new()
        for q,v in zip(P,self.v):
            if v[2]>low-.03: bm.verts.new(q)
        r=bmesh.ops.convex_hull(bm,input=list(bm.verts)); bmesh.ops.delete(bm,geom=[g for g in set(r['geom_interior'])|set(r['geom_unused']) if isinstance(g,bmesh.types.BMVert)],context='VERTS'); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); hull=BVHTree.FromBMesh(bm); bm.free(); self.tri=[t for t in tri if min(s[list(t)])>.3]; q=self.v[s>.5]; self.lo,self.hi=q.min(0),q.max(0); self.mid=np.array((0,(self.lo[1]+self.hi[1])/2,self.hi[2]-.095)); self.brow=x[head.fig.groups['helper-l-eye']>0][:,2].mean(); self.hull=self.rounded(hull,.0015); self.skull=self.rounded(self.skull,.0005); self.tree=self.skull
    def rounded(self,tree,more,m=72,k=44):
        """The same shape without corners: distances from the middle of the head, evened out over neighbouring directions."""
        c=self.mid-np.array((0,0,.02)); R=np.zeros((k+1,m)); D=np.zeros((k+1,m,3))
        for i in range(k+1):
            for j in range(m):
                a,b=math.pi*i/k,2*math.pi*j/m; d=np.array((math.sin(a)*math.sin(b),-math.sin(a)*math.cos(b),math.cos(a))); D[i,j]=d; h=tree.ray_cast(Vector((c+d*.4).tolist()),Vector((-d).tolist()),.4); R[i,j]=np.linalg.norm(np.array(h[0])-c) if h[0] else 0
        for _ in range(20): hole=R==0; N=np.stack([np.roll(R,1,1),np.roll(R,-1,1),np.vstack([R[:1],R[:-1]]),np.vstack([R[1:],R[-1:]])]); s=(N>0).sum(0); R=np.where(hole&(s>0),N.sum(0)/np.maximum(s,1),R)
        S=R.copy()
        for _ in range(4): S=(np.roll(S,1,1)+np.roll(S,-1,1)+np.vstack([S[:1],S[:-1]])+np.vstack([S[1:],S[-1:]])+2*S)/6; S[0]=S[0].mean(); S[-1]=S[-1].mean()
        P=c+D*(S+more+.5*np.maximum(0,R-S))[...,None]; F=[(i*m+j,i*m+(j+1)%m,(i+1)*m+(j+1)%m,(i+1)*m+j) for i in range(k) for j in range(m)]; t=BVHTree.FromPolygons([Vector(p.tolist()) for p in P.reshape(-1,3)],F); h=t.find_nearest(Vector((c+np.array((0,0,.3))).tolist()))
        if h[1][2]<0: t=BVHTree.FromPolygons([Vector(p.tolist()) for p in P.reshape(-1,3)],[f[::-1] for f in F])
        return t
    def roots(self,rng,n,where):
        """n roots spread evenly over the part of the scalp where where(p, phi, up) is true."""
        T=self.v[np.array(self.tri)]; a=np.linalg.norm(np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]),axis=1); i=rng.choice(len(T),n*14,p=a/a.sum()); u,w=rng.random((2,n*14)); m=u+w>1; u[m],w[m]=1-u[m],1-w[m]; P=T[i,0]+u[:,None]*(T[i,1]-T[i,0])+w[:,None]*(T[i,2]-T[i,0]); P=P[[bool(where(p,*self.angles(p))) for p in P]]
        if len(P)<=n: return P
        keep=[0]; d=np.linalg.norm(P-P[0],axis=1)
        while len(keep)<n: k=int(d.argmax()); keep.append(k); d=np.minimum(d,np.linalg.norm(P-P[k],axis=1))
        return P[keep]
    def angles(self,p):
        """phi: 0 front, +-pi back, positive on the left; up: 0 at ear height, 1 on the crown."""
        q=p-self.mid; return math.atan2(q[0],-q[1]),(p[2]-self.lo[2])/(self.hi[2]-self.lo[2])
    def out(self,p,gap):
        """Moves a point outside the head by at least gap; returns it with the direction away from the head."""
        h=self.tree.find_nearest(Vector(p.tolist())); q=np.array(h[0]); n=np.array(h[1]); d=float((p-q)@n)
        if d<gap: p=p+n*(gap-d)
        return p,n,d

LODS=((1,1,1),(.30,2.0,.62),(.11,3.4,.45),(.045,5.2,.34))
def style(scalp,name,rng,lod=0):
    """Rows of strips: root, length, width, function of the direction at a point, stiffness, gap above the head, lift."""
    S=scalp; top=S.hi[2]; many,wide,fewer=LODS[lod]; strands=[]; less=lambda n:max(2,round(n*fewer))
    unit=lambda v:np.array(v,float)/max(1e-9,np.linalg.norm(v))
    def grow(n,where,length,width,flow,stiff=.35,gap=(.003,.010),lift=.35,fall=.25,steps=7,curl=0,hangs=True):
        for p in S.roots(rng,max(6,round(n*many)),where):
            phi,up=S.angles(p); l=length(p,phi,up)*rng.uniform(.86,1.12)
            if l<.006: continue
            strands.append((p,phi,up,l,min(width*wide,max(.03,width))*rng.uniform(.8,1.2),flow,stiff,gap[0]+(gap[1]-gap[0])*rng.random(),lift,fall,less(steps),curl,hangs))
    crown=np.array((.012,S.mid[1]+.045,top))
    swirl=lambda p:unit((p-crown)*(1,1,.2)+np.array((-(p-crown)[1],(p-crown)[0],0))*.35)
    side=lambda p,phi,up:up<.60 or abs(phi)>2.5 and up<.70
    if name in('twoblock','comma','dandy'):
        # Sides and back are short and lie flat, the top is long and falls over them.
        grow(330,lambda p,f,u:u<.66 and abs(f)>.75,lambda p,f,u:.017+.026*max(0,u-.10),.012,lambda p,f,u,t:unit((.0,.35 if abs(f)<2 else 0,-1)),.6,(.0015,.003),.12,.2,4)
        if name=='twoblock':
            grow(460,lambda p,f,u:u>.52,lambda p,f,u:.058+.020*(abs(f)<.9),.012,lambda p,f,u,t:unit(swirl(p)*(.55-.25*t)+np.array((.16*math.sin(p[0]*160),-.75 if abs(f)<1.2 else 0,-.35*t))),.32,(.006,.017),.55,.32,8,.12)
        elif name=='dandy':
            grow(470,lambda p,f,u:u>.50,lambda p,f,u:.055+.018*(abs(f)<.9),.011,lambda p,f,u,t:unit(swirl(p)*.6+np.array((-.22,-.6 if abs(f)<1.3 else 0,-.2))),.38,(.005,.013),.38,.35,8,.05)
        else:
            part=.028
            grow(480,lambda p,f,u:u>.50,lambda p,f,u:.078 if abs(f)<1.0 else .06,.012,lambda p,f,u,t:unit(((1 if p[0]>part else -1)*(.75+.2*t),-.42*(1-1.6*t) if abs(f)<1.3 else .35,.42-1.1*t)),.34,(.006,.016),.75,.22,9,.10)
    elif name=='crop':
        grow(980,lambda p,f,u:True,lambda p,f,u:.016+.022*smooth(.45,.8,u),.0085,lambda p,f,u,t:unit(swirl(p)*.5+np.array((0,-.55 if abs(f)<1.3 else 0,-.25 if u<.6 else .15))),.55,(.0015,.005),.34,.1,4,.03)
    else:
        end=S.lo[2]-{'bob':.030,'long':.235,'tail':0,'bangs':.19}[name]; part={'bob':-.018,'long':.006,'tail':.01,'bangs':0}[name]
        if name=='tail':
            knot=np.array((0,S.hi[1]+.012,S.mid[2]+.035)); grow(430,lambda p,f,u:True,lambda p,f,u:min(.22,np.linalg.norm(p-knot)*1.12),.016,lambda p,f,u,t:unit(knot-p),.75,(.003,.007),.1,0,9,0,False)
            for k in range(max(8,round(90*many))):
                a=rng.uniform(0,6.28); r=.011*math.sqrt(rng.random()); p=knot+np.array((math.cos(a)*r,.004,math.sin(a)*r)); strands.append((p,math.pi,.5,rng.uniform(.20,.29),min(.03,.017*wide),lambda q,f,u,t:unit((math.cos(a)*.12,.9*max(0,1-t*3.2),-1)),.30,.012+r,.2,.5,less(11),.06,True))
            if lod==0: grow(14,lambda p,f,u:abs(f)>.75 and abs(f)<1.2 and u<.62,lambda p,f,u:.060,.0045,lambda p,f,u,t:unit((np.sign(p[0])*.18,-.1,-1)),.3,(.004,.009),.3,.4,8,.12)
        else:
            low=lambda p,f,u:S.mid[2]-(S.hi[2]-S.lo[2])*.2
            def flow(p,f,u,t): s=1 if p[0]>part else -1; h=smooth(S.mid[2]+.02,top,p[2]); q=unit((s*(1.0*h+.02),(.22 if abs(f)<1.5 else .5)*h,-1.15+.75*h)); return q
            grow(470 if name!='bob' else 430,lambda p,f,u:not(name=='bangs' and abs(f)<.95 and u>.5),lambda p,f,u:(p[2]-end)*(1.0 if name=='bob' else .86+.14*(1-u))+.055*u,.021,flow,.36,(.004,.017),.34,.45,16 if name!='bob' else 13,.05 if name!='long' else .14)
        if name!='tail': grow(70,lambda p,f,u:abs(p[0]-part)<.014 and u>.6,lambda p,f,u:.075,.012,flow,.36,(.002,.006),.20,.35,7,.03)
        if name=='bangs': grow(150,lambda p,f,u:abs(f)<1.0 and u>.55,lambda p,f,u:min(.105,max(.03,(p[2]-S.brow-.024)*1.05+abs(p[1]-S.lo[1])*.75)),.014,lambda p,f,u,t:unit((p[0]*3.5,-1.0*(1-t),-.35-1.2*t)),.42,(.005,.012),.4,.35,8,.03)
    return strands
def trim(line,z,steps):
    """Cuts a strand at a height and spreads its points over what is left, as scissors would."""
    P=np.array([q for q,_ in line]); N=np.array([n for _,n in line]); low=np.nonzero(P[:,2]<z)[0]
    if len(low) and low[0]>1: i=low[0]; t=(P[i-1,2]-z)/max(1e-6,P[i-1,2]-P[i,2]); P=np.concatenate([P[:i],[P[i-1]+(P[i]-P[i-1])*t]]); N=N[:i+1]
    s=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]); at=np.linspace(0,s[-1],steps+1); return [(np.array([np.interp(a,s,P[:,k]) for k in range(3)]),np.array([np.interp(a,s,N[:,k]) for k in range(3)])) for a in at]
def build(scalp,name,seed,title=None,lod=0):
    rng=np.random.default_rng(seed); V,F,UV,N=[],[],[],[]; S=scalp
    S.tree=S.hull if name in('bob','long','bangs') else S.skull; S.cut={'bob':S.lo[2]-.030,'long':S.lo[2]-.235,'bangs':S.lo[2]-.19}.get(name)
    for p,phi,up,l,w,flow,stiff,gap,lift,fall,steps,curl,hangs in style(S,name,rng,lod):
        part={'bob':-.018,'long':.006}.get(name,0); mine=1 if p[0]>part else -1; loose=name in('bob','long','bangs') and l>.05
        p0,n,_=S.out(np.array(p,float),.0005); d=np.array(flow(p0,phi,up,0))+n*lift; d/=np.linalg.norm(d); q=p0-n*.001; sizes=np.minimum(1,.35+.65*np.arange(steps)/max(1,steps*.45)) if l>.12 else np.ones(steps); sizes=sizes/sizes.sum()*l; line=[(q,n)]; ph=rng.uniform(0,6.28); axis=np.cross(n,d); axis/=max(1e-6,np.linalg.norm(axis)); hang=0.0
        for i in range(steps):
            t=(i+1)/steps; f,u=S.angles(q); _,n1,dist=S.out(q,0)
            # Below its widest place the head curves away: from there on hair falls straight down.
            hang=max(hang,smooth(.02,.30,-n1[2])*(1 if l>.05 and hangs else 0)); want=np.array(flow(q,f,u,t)); want=want-n1*(want@n1)*(1-hang); want/=max(1e-6,np.linalg.norm(want)); want=want*(1-hang)+np.array((0,0,-1.))*(hang+fall*t*.5)
            d=d*(1-stiff)+want/np.linalg.norm(want)*stiff; d=d-n1*(d@n1)*(1-hang)*.8; d+=axis*curl*math.sin(ph+t*4.2)*.35; d/=np.linalg.norm(d); q=q+d*sizes[i]
            if loose and q[1]<S.mid[1]-.015 and not(name=='bangs' and l<.12):
                # Hair that frames a face goes past the eyes and the cheeks.
                need=((.069 if name!='bob' else .066)+(.42*w if lod else 0))*smooth(S.brow+.080,S.brow+.012,q[2])*smooth(S.mid[1]-.015,S.mid[1]-.045,q[1])
                if q[0]*mine<need: q[0]=mine*need; d[0]=mine*max(0,d[0]*mine); d/=max(1e-6,np.linalg.norm(d))
            g=gap*(.35+.65*math.sin(math.pi*min(1,.12+t*.8)))+.0012; r2,n2,dist=S.out(q,g)
            # Below the head there is nothing to lie on.
            if not(hang>.35 and n2[2]<-.30): q=r2
            if hang<1 and dist>g and n2[2]>-.30: q=q-n2*(dist-g)*(1-hang)*.85
            # Shoulders and neck are not part of the head: long hair stays outside a simple neck.
            c=q-np.array((0,S.mid[1]+.012,0)); r=math.hypot(c[0],c[1])
            if l>.12 and q[2]<S.lo[2]+.02 and r<.062: q[:2]=np.array((0,S.mid[1]+.012))+c[:2]/max(r,1e-5)*.062
            if l>.12:
                # Long hair falls in front of the shoulders or behind them, never sideways over them.
                low=smooth(S.lo[2]+.03,S.lo[2]-.05,q[2]); most=.088-.018*low
                if low>0 and abs(q[0])>most: q[0]+=(math.copysign(most,q[0])-q[0])*low*.6; d[0]*=1-low*.8; d/=max(1e-6,np.linalg.norm(d))
                h=S.torso.find_nearest(Vector(q.tolist()),.12)
                if h[0] is not None:
                    away=(q-np.array(h[0]))@np.array(h[1])
                    if away<.020:
                        # Hair that touches the shoulders lies down on them instead of pushing on into them.
                        n2=np.array(h[1])*(.15,1,.35); n2[1]+=(-1 if q[1]<S.mid[1]-.01 else 1)*.6*max(0,h[1][2]); n2/=max(1e-6,np.linalg.norm(n2)); q=q+n2*(.020-away); d=d-n2*min(0,d@n2); d/=max(1e-6,np.linalg.norm(d))
            line.append((q.copy(),n2))
        for _ in range(3): line=[line[0]]+[((line[i-1][0]+2*line[i][0]+line[i+1][0])/4,line[i][1]) for i in range(1,steps)]+[line[-1]]
        if S.cut is not None and l>.12 and hangs: line=trim(line,S.cut+rng.uniform(-.008,.010),steps)
        k=len(V); col=rng.integers(0,6); flip=rng.random()<.5; roll=rng.uniform(-.14,.14)
        for i,(q,n) in enumerate(line):
            t=i/steps; a=line[min(i+1,steps)][0]-line[max(i-1,0)][0]; a/=max(1e-7,np.linalg.norm(a)); s=np.cross(a,n); s/=max(1e-7,np.linalg.norm(s)); s=s*math.cos(roll)+np.cross(a,s)*math.sin(roll); half=w/2*(.62+.38*smooth(0,.25,t))*(1-.45*smooth(.6,1,t)); soft=q-S.mid; soft/=np.linalg.norm(soft); m=n*.35+soft*.8
            for e in(-1,1):
                V.append(q+s*half*e); m2=m+s*e*.18; N.append(m2/np.linalg.norm(m2)); uu=(col+(.04 if (e<0)!=flip else .96))/6; UV.append((uu,1-t))
            if i: b=k+i*2; F.append((b-2,b-1,b+1,b))
    me=bpy.data.meshes.new(title or name); me.from_pydata([tuple(p) for p in V],[],F); uv=me.uv_layers.new(name='uv')
    for p in me.polygons:
        p.use_smooth=True
        for i in p.loop_indices: uv.data[i].uv=UV[me.loops[i].vertex_index]
    me.normals_split_custom_set_from_vertices([tuple(n) for n in N]); me.update(); o=bpy.data.objects.new(title or name,me); bpy.context.collection.objects.link(o); return o
def paint_strands(w,h,seed=5):
    """Six bundles of strands side by side, roots at the top. rgb: brightness around 0.5, alpha: strands.
    Strands are few and wide, so that the smaller copies of the picture still show bundles and not an even grey."""
    rng=np.random.default_rng(seed); A=np.zeros((h,w)); cw=w/6; t=1-(np.arange(h)+.5)/h; k0=cw/85; L=np.repeat((.40*(.42+.58*np.clip(t*3.2,0,1)))[:,None],w,1)
    for c in range(6):
        for i in range(30):
            x0=rng.uniform(.09,.91); start=rng.uniform(.01,.17); end=rng.uniform(.60,1.0)*(1-.30*abs(x0-.5)*2*rng.random()); x1=.5+(x0-.5)*rng.uniform(.50,.95)+rng.normal()*.06; wave=rng.uniform(-.04,.04); xs=(x0+(x1-x0)*t**1.4+wave*np.sin(t*rng.uniform(3,7)+rng.uniform(0,6)))*cw+c*cw; r=rng.uniform(1.5,3.6)*k0; lum=np.clip(rng.normal(.52,.20),.16,1.0); ph=rng.uniform(0,6.28)
            for j in range(h):
                if t[j]>end or t[j]<start: continue
                k=r*(1-.72*((t[j]-start)/(end-start))**2.2)*min(1,.35+(t[j]-start)*14); a=max(int(c*cw)+1,int(xs[j]-k-1)); b=min(int((c+1)*cw)-1,int(xs[j]+k+1)+1)
                if b<=a: continue
                d=(np.arange(a,b)+.5-xs[j])/max(k,.3); q=np.clip((1-np.abs(d))*k+.5,0,1); m=q>.5; L[j,a:b][m]=lum*(.72+.28*np.sqrt(np.clip(1-d[m]**2,0,1)))*(1+.14*np.sin(d[m]*7+ph))*(.50+.50*min(1,t[j]*3.2)); A[j,a:b]=np.maximum(A[j,a:b],q)
    return np.stack([L,L,L,A],-1).astype(np.float32)

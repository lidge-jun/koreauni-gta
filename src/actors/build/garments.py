"""Outerwear grown from a knitted pullover, a hood, bags and small things people wear.
Cloth is painted from positions in space, so a fold or a stripe runs on across the edges of the layout."""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from skin import noise, spread, blur, raster, bake_occlusion, smooth

line=lambda d,w:np.exp(-(d/w)**2)
MARKS=('collar','hem','cuff','hood')
class Cut:
    """What a garment looks like: how thick it is, where it ends and how its edges are made."""
    def __init__(self,torso,sleeve,cuff,end,collar,hem,ribs,quilt=0,ease=.016,flare=0,loose=.85): self.loose=loose; self.torso,self.sleeve,self.cuff,self.end,self.collar,self.hem,self.ribs,self.quilt,self.ease,self.flare=torso,sleeve,cuff,end,collar,hem,ribs,quilt,ease,flare
class Tailor:
    def __init__(self,B,plain,hips,skin): self.B,self.plain,self.hips,self.skin=B,plain,hips,skin
    def arm(self,co):
        """Metres from the shoulder along the arm, and 0..1 how much this is a sleeve."""
        B=self.B; s='l' if co[0]>0 else 'r'; a,b=B['upperarm_'+s],B['hand_'+s]; d=(b-a).normalized(); v=Vector(co)-a; t=v.dot(d); off=(v-d*t).length; return t,min(1,max(0,(t-.02)/.06))*(1 if off<.17 else 0)
    def sleeve(self,P):
        """Distance beyond the armhole in metres, and along the arm, for many points. The armhole runs from the shoulder down to the armpit."""
        B=self.B; a,b=np.array(B['upperarm_l']),np.array(B['hand_l']); d=(b-a)/np.linalg.norm(b-a); Q=P*np.array((1,1,1.)); Q=np.concatenate([np.abs(P[...,:1]),P[...,1:]],-1)-a; t=Q@d; off=np.linalg.norm(Q-d*t[...,None],axis=-1); down=-Q[...,2]; beyond=Q[...,0]-.012+.10*np.clip(down,0,.11)-.95*np.maximum(0,down-.11); return np.minimum(beyond,.14+.5*np.clip(t-.10,0,.25)-off),t
    def sew(self,name,cut):
        B=self.B; o=self.plain.copy(); o.data=self.plain.data.copy(); o.name=name; bpy.context.collection.objects.link(o); me=o.data; bm=bmesh.new(); bm.from_mesh(me); uvl=bm.loops.layers.uv.active; dl=bm.verts.layers.deform.verify(); bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-5)
        mk={k:bm.verts.layers.float.new(k) for k in MARKS}; path=bm.verts.layers.float.new('path')
        # The pullover ends in a rolled hem. It is cut off well above it, and one smooth surface goes down from there.
        low=min(v.co.z for v in bm.verts if abs(v.co.x)<.2); z0=low+.115; far=[f for f in bm.faces if all(abs(v.co.x)<.30 for v in f.verts)]; g=set(far); g|={e for f in far for e in f.edges}; g|={v for f in far for v in f.verts}
        bmesh.ops.bisect_plane(bm,geom=list(g),plane_co=(0,0,z0),plane_no=(0,0,1),clear_inner=True,dist=1e-5); bmesh.ops.delete(bm,geom=[v for v in bm.verts if v.co.z<z0-1e-4 and abs(v.co.x)<.26],context='VERTS')
        for _ in range(7): bmesh.ops.smooth_vert(bm,verts=[v for v in bm.verts if not v.is_boundary],factor=.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
        bm.normal_update(); L=(B['hand_l']-B['upperarm_l']).length
        for v in bm.verts:
            t,sl=self.arm(v.co); thick=cut.torso*(1-sl)+sl*(cut.sleeve+(cut.cuff-cut.sleeve)*min(1,max(0,t/L)))
            if cut.quilt: thick+=.006*(abs(math.sin(math.pi*((v.co.z if sl<.5 else t)/cut.quilt)))**.6-.5)
            n=v.normal.copy()
            if v.is_boundary and abs(v.co.z-z0)<2e-3: n.z=0; n.normalize()
            v.co+=n*thick
        # Loose clothes hang straight from the chest to the hips and do not follow the waist.
        wa=[v for v in bm.verts if v.is_boundary and abs(v.co.z-z0)<2e-3 and abs(v.co.x)<.3]; wm=sum((v.co for v in wa),Vector())/len(wa); zc=B['upperarm_l'].z-.20; bm.normal_update(); shape=BVHTree.FromBMesh(bm)
        def at(tree,d,z,far=.7):
            h=tree.ray_cast(Vector((wm.x,wm.y,z)),d,far); return (h[0]-Vector((wm.x,wm.y,z))).length if h[0] else 0
        ways=[Vector((math.sin(math.radians(a)),math.cos(math.radians(a)),0)) for a in range(0,360,10)]; chest=[at(shape,d,zc) or .14 for d in ways]; hip=[max(at(self.hips,d,z) for z in np.linspace(max(cut.end,z0-.30),z0-.02,8))+cut.ease for d in ways]
        for _ in range(2): chest,hip=[[(q[i-1]+2*q[i]+q[(i+1)%36])/4 for i in range(36)] for q in(chest,hip)]
        zh=max(cut.end,B['pelvis'].z-.04)
        for v in bm.verts:
            if v.co.z<zc and self.sleeve(np.array(v.co))[0]<0:
                d=Vector((v.co.x-wm.x,v.co.y-wm.y,0)); r=d.length; d.normalize(); a=math.degrees(math.atan2(d.x,d.y))%360/10; k=int(a)%36; mixed=lambda q:q[k]+(q[(k+1)%36]-q[k])*(a-int(a)); f=(zc-v.co.z)/(zc-zh); want=mixed(chest)*(1-f)+mixed(hip)*f; e=min(1,(zc-v.co.z)/.05)
                if want>r: v.co+=d*(want-r)*cut.loose*e
        rings=[]; left={e for e in bm.edges if e.is_boundary}
        while left:
            ring=[left.pop()]; todo=list(ring)
            while todo:
                for v in todo.pop().verts:
                    for e in v.link_edges:
                        if e in left: left.discard(e); ring.append(e); todo.append(e)
            rings.append(ring)
        mid=lambda r:sum((e.verts[0].co for e in r),Vector())/len(r); around=lambda r:sum(e.calc_length() for e in r); inner=[r for r in rings if abs(mid(r).x)<.05]; cuffs=[r for r in rings if abs(mid(r).x)>.2]; neck=max((r for r in inner if around(r)>.3),key=lambda r:mid(r).z); waist=max((r for r in inner if r is not neck),key=around)
        if around(waist)<.6 or len(cuffs)!=2: raise SystemExit('%s: waist %.2f m, %d cuffs'%(name,around(waist),len(cuffs)))
        def even(ring,times):
            """Takes the teeth out of an edge."""
            near={}
            for e in ring: a,b=e.verts; near.setdefault(a,[]).append(b); near.setdefault(b,[]).append(a)
            for _ in range(times):
                to={v:(v.co*2+sum((q.co for q in n),Vector()))/(2+len(n)) for v,n in near.items()}
                for v,c in to.items(): v.co=c
        even(neck,14); even(waist,6); [even(r,8) for r in cuffs]; tag={}
        def extend(ring,moves,what,mark=None,first=0):
            for i,move in enumerate(moves):
                r=bmesh.ops.extrude_edge_only(bm,edges=ring); vs={g for g in r['geom'] if isinstance(g,bmesh.types.BMVert)}; ring=[g for g in r['geom'] if isinstance(g,bmesh.types.BMEdge) and all(v in vs for v in g.verts)]
                for f in r['geom']:
                    if isinstance(f,bmesh.types.BMFace): tag[f]=what
                for v in vs:
                    before=v.co.copy(); move(v); v[path]=v[path]+max(.004,(v.co-before).length)
                    if mark: v[mk[mark]]=(i+1)/len(moves)
                if what=='collar' and cut.collar!='turn': even(ring,3)
                for v in vs:
                    if what=='collar':
                        # A collar lies on the neck and never in it.
                        h=self.skin.find_nearest(v.co); gap=(v.co-h[0]).dot(h[1]); room=.0015 if i>=len(moves)-2 and len(moves)>2 else .010 if mark else .004
                        if gap<room: v.co+=h[1]*(room-gap)
            return ring
        nc=mid(neck); out=lambda v,c:Vector((v.co.x-c.x,v.co.y-c.y,0)).normalized(); side=lambda v,c:min(1,max(0,(math.acos(max(-1,min(1,-out(v,c).y)))-.10)/.55))
        def by(r,z,c=nc,open_=False):
            def f(v): k=max(.35,side(v,c)) if open_ else 1; v.co+=out(v,c)*r*k+Vector((0,0,z*(k if open_ else 1)))
            return f
        if cut.collar=='stand': extend(neck,[by(-.001,.017),by(-.005,.020),by(-.004,.020),by(-.007,.004),by(-.006,-.016),by(-.002,-.03)],'collar','collar')
        elif cut.collar=='rib': extend(neck,[by(-.009,.011),by(-.009,.012),by(-.007,.010),by(-.004,.001),by(-.002,-.014),by(.001,-.02)],'collar','collar')
        elif cut.collar=='turn': r=extend(neck,[by(-.004,.020,open_=True),by(-.001,.020,open_=True)],'collar'); extend(r,[by(.007,.004,open_=True),by(.012,-.012,open_=True),by(.010,-.024,open_=True),by(.004,-.020,open_=True),by(-.006,.004,open_=True)],'collar','collar')
        else: extend(neck,[by(-.006,.004),by(-.004,-.016)],'collar')
        wc=mid(waist); z0=wc.z; gi={g.name:g.index for g in o.vertex_groups}
        def widest(d):
            r=0
            for z in np.linspace(z0-.03,max(cut.end,z0-.32),9):
                h=self.hips.ray_cast(Vector((wc.x,wc.y,z))+d*.6,-d,.6)
                if h[0]: r=max(r,Vector((h[0].x-wc.x,h[0].y-wc.y,0)).length)
            return r
        fan=[widest(Vector((math.sin(math.radians(a)),math.cos(math.radians(a)),0))) for a in range(0,360,10)]
        for _ in range(3): fan=[(fan[i-1]+2*fan[i]+fan[(i+1)%36])/4 for i in range(36)]
        def reach(v): d=v.co-wc; a=math.degrees(math.atan2(d.x,d.y))%360/10; k=int(a)%36; return fan[k]+(fan[(k+1)%36]-fan[k])*(a-int(a))
        depth=z0-cut.end; coat=depth>.35; n=11 if coat else 6; start={}
        for v in {v for e in waist for v in e.verts}: start[round(math.atan2(v.co.x-wc.x,v.co.y-wc.y),3)]=(v.co-wc).to_2d().length
        def down(i):
            f=(i+1)/n; g=i/n
            def move(v):
                d=out(v,wc); r=(v.co-wc).to_2d().length; goal=reach(v)+cut.ease+cut.flare*f; k=min(1,f*(2.6 if coat else 1.6)); k0=min(1,g*(2.6 if coat else 1.6)); s=k*k*(3-2*k); s0=k0*k0*(3-2*k0); body=self.hips.ray_cast(Vector((wc.x,wc.y,z0-depth*f))+d*.6,-d,.6)[0]; q=wc+d*max(r+(goal-r)*((s-s0)/max(1e-6,1-s0) if s0<1 else 1),(body-wc).to_2d().length+cut.ease*.8 if body else 0); v.co=Vector((q.x,q.y,z0-depth*f)); old=dict(v[dl].items()); t=sum(old.values()) or 1
                for j in list(v[dl].keys()): del v[dl][j]
                if coat: w=min(1,max(0,(f-.12)*1.55)); keep=max(0,1-f*3.2)
                else: w=.30*max(0,f-.35)/.65; keep=max(0,1-f*1.15)
                half=min(1,max(0,.5+v.co.x/.16)); add=lambda j,x:v[dl].__setitem__(j,v[dl].get(j,0)+x) if x>1e-4 else None
                for j,x in old.items(): add(j,x/t*keep*(1-w))
                add(gi['pelvis'],(1-keep)*(1-w)); add(gi['thigh_l'],w*half); add(gi['thigh_r'],w*(1-half))
            return move
        waist=extend(waist,[down(i) for i in range(n)],'low')
        if cut.hem=='rib': waist=extend(waist,[by(-.004,-.014,wc),by(-.002,-.018,wc),by(-.001,-.018,wc)],'low','hem')
        elif cut.hem=='gather': waist=extend(waist,[by(-.008,-.014,wc),by(-.012,-.008,wc)],'low')
        # A coat has no lining: it would come to the front between two bones that turn differently. Its inside is the back of the cloth.
        if not coat: extend(waist,[by(-.008,-.002,wc),by(-.006,.022,wc),by(-.004,.03,wc)],'low')
        for r in cuffs:
            c=mid(r); s='l' if c.x>0 else 'r'; d=(B['hand_'+s]-B['lowerarm_'+s]).normalized(); wide=sum((e.verts[0].co-c).length for e in r)/len(r)
            def pull(ahead,k,s=s,d=d,c=c):
                def f(v): t=(v.co-c).dot(d); m=c+d*t; q=v.co-m; v.co=m+q*k+d*ahead
                return f
            tight=min(1,.036/wide)
            if cut.ribs: r=extend(r,[pull(.012,tight**.5),pull(.020,tight**.5),pull(.022,.98)],'cuff'+s,'cuff')
            extend(r,[pull(.003,.90),pull(-.018,.94),pull(-.03,.97)],'cuff'+s)
        if cut.collar=='hood':
            # A hood that lies on the back: a thick roll around the neck, wide behind, thin in front, open towards the head.
            N,M=30,14; rn=around(neck)/6.283; rows=[]; di=gi['spine_03']
            for i in range(N+1):
                a=math.radians(-166+332*i/N); b=((1+math.cos(a))/2)**.75; w,h=.013+.046*b,.016+.047*b; d=Vector((math.sin(a),math.cos(a),0)); m=nc+d*(rn-.004+.60*w)+Vector((0,0,.004+.020*b-.012*b*b)); row=[]
                for j in range(M):
                    t=2*math.pi*j/M; p=(math.cos(t)*w,math.sin(t)*h); dent=max(0,math.cos(t-math.radians(105)))**6*b; q=m+d*(p[0]-.22*w*dent)+Vector((0,0,p[1]-.62*h*dent-.55*max(0,p[0])*b)); v=bm.verts.new(q); v[mk['hood']]=1; v[path]=2*math.pi*j/M; v[dl][di]=.75; v[dl][gi['neck_01']]=.25; row.append(v)
                rows.append(row)
            for i in range(N):
                for j in range(M): f=bm.faces.new((rows[i][j],rows[i+1][j],rows[i+1][(j+1)%M],rows[i][(j+1)%M])); tag[f]=('hood',i/N,(i+1)/N,j/M,(j+1)/M)
            for row in(rows[0],rows[-1]): f=bm.faces.new(row); tag[f]=('hood',0,.01,0,.01)
        bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.normal_update()
        # An open shape can come out inside out.
        if sum((f.normal.dot(Vector((f.calc_center_median().x-wc.x,f.calc_center_median().y-wc.y,0)))*f.calc_area() for f in bm.faces if abs(f.calc_center_median().x)<.12))<0: bmesh.ops.reverse_faces(bm,faces=bm.faces); bm.normal_update()
        # Layout: the pullover keeps its own in the upper part; the lower body, collar and cuffs are unrolled into strips below.
        far={}
        for f,k in tag.items():
            if isinstance(k,str): far[k]=max(far.get(k,0),max(v[path] for v in f.verts))
        for f in bm.faces:
            k=tag.get(f)
            if k is None:
                for l in f.loops: u,v=l[uvl].uv; l[uvl].uv=(u%1.0 if not 0<=u<=1 else u,.40+.60*min(1,max(0,v)))
            elif isinstance(k,tuple):
                vs=list(f.verts); ang=[v.co for v in vs]
                for l in f.loops:
                    i,j=next(((i,j) for i,row in enumerate(rows) for j,q in enumerate(row) if q is l.vert)); jj=j+(M if j==0 and k[4]>.99 else 0); l[uvl].uv=(.01+.50*i/N,.29+.10*jj/M)
            else:
                if k=='low': c,box=wc,(.002,.998,.005,.275)
                elif k=='collar': c,box=nc,(.01,.51,.29,.39) if cut.collar!='hood' else (.01,.51,.278,.288)
                else: s=k[-1]; c,box=None,((.53,.75,.29,.39) if s=='l' else (.77,.99,.29,.39))
                if c is None: s=k[-1]; d=(B['hand_'+s]-B['lowerarm_'+s]).normalized(); e1=d.cross(Vector((0,1,0))).normalized(); e2=d.cross(e1); hc=B['hand_'+s]; a=[math.atan2((l.vert.co-hc).dot(e1),(l.vert.co-hc).dot(e2)) for l in f.loops]
                else: a=[math.atan2(l.vert.co.x-c.x,-(l.vert.co.y-c.y)) for l in f.loops]
                m=a[0]; a=[x+(2*math.pi if x-m<-math.pi else -2*math.pi if x-m>math.pi else 0) for x in a]; mean=sum(a)/len(a); sh=-2*math.pi if mean>math.pi else 2*math.pi if mean<-math.pi else 0
                for l,x in zip(f.loops,a): u=min(1,max(0,.5+(x+sh)/(2*math.pi)*.985)); l[uvl].uv=(box[0]+(box[1]-box[0])*u,box[3]-(box[3]-box[2])*l.vert[path]/far[k])
        o['end']=cut.end; o['waist']=z0; bm.to_mesh(me); bm.free(); me.update()
        for p in me.polygons: p.use_smooth=True
        return o
    def places(self,o,n):
        """For every texel: position, normal, distance along the sleeve and the marks of the edges."""
        me=o.data; me.calc_loop_triangles(); uv=np.empty(len(me.loops)*2,np.float32); me.uv_layers.active.data.foreach_get('uv',uv); V=np.array([(*v.co,*v.normal,*self.arm(v.co)) for v in me.vertices],np.float32)
        M=[]
        for k in MARKS: a=np.zeros(len(me.vertices),np.float32); at=me.attributes.get(k); at and at.data.foreach_get('value',a); M.append(a)
        V=np.concatenate([V,np.stack(M,1)],1); of=np.empty(len(me.loops),int); me.loops.foreach_get('vertex_index',of); R,hit=raster(uv.reshape(-1,2),np.array([t.loops[:] for t in me.loop_triangles]),V[of],n); return spread(R,hit,8),hit
def finish(P,hit,H,C,A,rough,ao):
    """Heights in metres become a normal; the size of a texel comes from the positions."""
    def slope(ax):
        a,b=np.roll(P,-1,ax),np.roll(P,1,ax); g=np.linalg.norm(a-b,axis=-1)/2; d=(np.roll(H,-1,ax)-np.roll(H,1,ax))/2/np.maximum(g,4e-4); return np.where((g>.02)|~np.roll(hit,-1,ax)|~np.roll(hit,1,ax),0,np.clip(d,-1.5,1.5))
    m=np.stack([-slope(1),-slope(0),np.ones(H.shape)],-1); m/=np.linalg.norm(m,axis=-1,keepdims=True); c=np.concatenate([np.clip(C,.02,2.4)*.4166,np.clip(A,0,1)[...,None]],-1); s=np.stack([m[...,0]*.5+.5,m[...,1]*.5+.5,np.clip(rough,.05,1),ao],-1); return spread(c,hit).astype(np.float32),spread(s,hit).astype(np.float32)
def folds(P,seed,k=1.0):
    """Creases: sharp valleys between soft swellings, longer across than along gravity on the body."""
    a=noise(P*np.array((1,1,1.7)),.24,seed,2); b=noise(P*np.array((1,1,1.4)),.10,seed+9,2); return k*(.0050*(1-np.abs(np.clip(a*1.3,-1,1)))**1.6+.0014*(1-np.abs(np.clip(b*1.4,-1,1)))**1.6)
def paint(tailor,o,n,style,seed=7):
    """Colour relative to the dye (alpha 0: the second colour), and the surface."""
    B=tailor.B; R,hit=tailor.places(o,n); P,nr=R[...,:3],R[...,3:6]; x,y,z=P[...,0],P[...,1],P[...,2]; collar,hem,cuff,hood=[R[...,8+i] for i in range(4)]; edge=(collar>.02)|(hem>.02)|(cuff>.02); hole,t=tailor.sleeve(P); sleeve=(hole>0)&~edge&(hood<.5); front=(nr[...,1]<-.12)&~sleeve&(hood<.5)&(np.abs(x)<.22)
    H=folds(P,seed,{'padded':.35,'coat':.40,'varsity':.60,'hoodie':.85}[style]); C=np.ones((n,n,3)); A=np.ones((n,n)); rough=np.full((n,n),{'padded':.50,'coat':.92,'varsity':.93,'hoodie':.95}[style]); mott=1+.05*noise(P,.05,seed+1)+.035*noise(P,.012,seed+2); end=o['end']; top=B['spine_03'].z+.13; dark=np.ones((n,n)); ang=np.arctan2(x,-(y-B['spine_03'].y)); L=(B['hand_l']-B['upperarm_l']).length
    # Cloth gathers at the elbow and above a tight hem.
    bend=np.exp(-((t-L*.50)/.075)**2)*sleeve; pull=np.exp(-np.maximum(0,z-end)/.05)*(~sleeve&~edge&(hood<.5)); k={'padded':.2,'coat':.35,'varsity':.8,'hoodie':1}[style]; H=H+k*(.0035*bend*(1-np.abs(np.sin(t*62+1.4*noise(P,.07,seed+3))))**2+(.0030*pull*(1-np.abs(np.sin(ang*13+1.8*noise(P,.09,seed+4))))**2 if style in('varsity','hoodie') else 0))
    def seam(d,w=.0016,depth=.0022,k=.45,where=True):
        nonlocal H,dark
        l=line(d,w)*where; H=H-depth*l; dark=dark*(1-k*l)
    def stitch(d,off,where=True): seam(d-off,.0009,.0009,.22,where); seam(d+off,.0009,.0009,.22,where)
    def button(cx,cz,r,h,colour,a,holes=False):
        nonlocal H,C,A,rough
        d=np.hypot(x-cx,z-cz); m=(d<r)&front; H=np.where(m,H+h*np.sqrt(np.clip(1-(d/r)**2,0,1))**.5,H); C[m]=colour; A[m]=a; rough[m]=.32; seam(d-r*1.06,.0012,.0015,.45,front)
        if holes:
            for sx,sz in((-1,-1),(1,-1),(-1,1),(1,1)): seam(np.hypot(x-cx-sx*.0022,z-cz-sz*.0022),.0010,.0012,.6,m)
    def ribs(mask,along,stripes):
        nonlocal H,A,dark
        # Knitted ribs run across the band; two stripes in the second colour go around it.
        turn=np.where(np.abs(x)>.33,np.arctan2(z-B['hand_l'].z+(np.abs(x)-abs(B['hand_l'].x))*.8,y-B['hand_l'].y)*.038,ang*.16); w=np.sin(turn*2*math.pi/.0085); H=np.where(mask,.0011*w,H); dark=np.where(mask,.86+.14*w,dark)
        for a,b in stripes: A=np.where(mask&(along>a)&(along<b),0,A)
    if style=='padded':
        q=.074; along=np.where(sleeve,t,z); ph=np.abs(np.sin(np.pi*along/q)); body=(collar<.02)&(hem<.02); a=np.where(sleeve,np.arctan2(y-B['upperarm_l'].y,z-B['lowerarm_l'].z),ang); H=np.where(body,H+.009*ph**.5+.0018*np.sin(a*44+1.5*np.sin(along*80))*np.clip(1-ph*1.5,0,1)**1.5,H+.0025*np.abs(np.sin(np.pi*collar*2))); dark*=np.where(body,.60+.40*np.clip(ph*3.4,0,1),1); zipw=line(x,.0042)*front; H-=.005*zipw; teeth=(np.abs(x)<.0032)&front; dark=np.where(teeth,.45+.25*(np.sin(z*2*math.pi/.0045)>0),dark); rough=np.where(teeth,.35,rough); seam(np.abs(x)-.017,.0013,.002,.3,front)
        for s in(-1,1): d=np.abs((s*x-.120)*.94+(z-end-.115)*.34); seam(d,.0026,.0045,.6,front&(np.abs(z-end-.115)<.075)&(s*x>.05))
    elif style=='coat':
        seam(x-.052,.0018,.0040,.55,front&(z<top-.05)); stitch(x-.045,.0,front&(z<top-.05)); low=B['pelvis'].z-.03
        for i in range(4): cz=top-.10-(top-.10-low)*i/3; button(.022,cz,.0125,.0032,(.30,.30,.30),1,True); button(-.052,cz,.0125,.0032,(.30,.30,.30),1,True) if i in(1,2) else None
        for s in(-1,1):
            # Lapels, turned outwards from the collar to the first button.
            d=s*(x-.02)-(.010+(z-(top-.115))*.78); on=front&(z>top-.115)&(z<top+.14)&(s*x<.105); flap=on&(d<0)&(s*(x-.02)>0); H=np.where(flap,H+.0030,H); seam(d,.0020,.0030,.55,on); pz=B['pelvis'].z+.005; px=s*x-.128; f=front&(np.abs(px)<.076)&(np.abs(z-pz)<.030); H=np.where(f,H+.0028,H)
            for q in(px-.076,px+.076): seam(q,.0014,.002,.4,front&(np.abs(z-pz)<.030))
            seam(z-pz+.030,.0018,.0032,.55,front&(np.abs(px)<.076)); seam(z-pz-.030,.0012,.0018,.35,front&(np.abs(px)<.076))
        seam(x,.0016,.003,.4,(nr[...,1]>.3)&~sleeve&(z<B['pelvis'].z+.05)); seam(z-end-.030,.0010,.001,.2,~sleeve&(collar<.02)); seam(t-L+.055,.0011,.0012,.3,sleeve)
    elif style=='varsity':
        A=np.where(sleeve,0,A); rough=np.where(sleeve,.40+.08*noise(P,.02,seed+4),rough); H=np.where(sleeve,H*.6+.0050*(1-np.abs(np.sin(t*2*math.pi/.075+1.7*noise(P,.06,seed+5))))**3*np.exp(-((t-L*.52)/.10)**2),H); seam(hole,.0022,.0040,.55,~edge); C[sleeve]=np.array((1,.985,.95)); seam(x-.014,.0014,.003,.45,front); stitch(x-.006,0,front); ribs(edge&(collar>.02),collar,((.09,.19),(.29,.40))); ribs(edge&(hem>.02),hem,((.22,.40),(.60,.78))); ribs(edge&(cuff>.02),cuff,((.22,.40),(.60,.78)))
        for i in range(6): button(.002,top-.055-(top-.055-end-.028)*i/5,.0078,.0026,(.96,.95,.92),0)
        for s in(-1,1): u=(s*x-.115)*.90+(z-end-.105)*.42; w=-(s*x-.115)*.42+(z-end-.105)*.90; m=front&(np.abs(u)<.0085)&(np.abs(w)<.072); H=np.where(m,H+.0020,H); A[m]=0; rough[m]=.45; [seam(np.abs(u)-.0085,.0012,.0025,.5,front&(np.abs(w)<.074)) for _ in(0,)]; seam(u,.0012,.003,.55,m)
    else:
        ribs(edge&(hem>.02),hem,()); ribs(edge&(cuff>.02),cuff,()); a=(z-end-.008)/.185; wide=.150-.055*smooth(.35,1,a); on=front&(a>0)&(a<1); m=on&(np.abs(x)<wide); H=np.where(m,H+.0030,H); seam(np.abs(x)-wide,.0016,.0030,.42,on); stitch(np.abs(x)-wide+.007,.0012,on); seam(a-1,.010,.003,.42,front&(np.abs(x)<.095)); stitch((a-.95)*.185,.0012,front&(np.abs(x)<.095)); seam(hole,.0018,.0022,.35,~edge); stitch(hole-.005,0,~edge); seam(x,.0012,.002,.35,(hood>.5)&(nr[...,1]>0))
    if style in('coat','padded'): seam(hole,.0018,.0024,.38,~edge)
    wide=np.clip(bake_occlusion(o,n,.09,32)/.95,0,1); ao=.35+.65*wide; C=C*mott[...,None]*dark[...,None]*(.55+.45*wide[...,None]); tone=(C[hit&(A>.5)]@np.array([.2126,.7152,.0722])).mean(); C/=max(.3,tone); return finish(P,hit,H,C,A,rough,ao)

def sneaker(tailor,o,n):
    """Rubber sole with grooves, toe cap, side panels and laces, painted from where each point lies on the foot."""
    R,hit=tailor.places(o,n); P,nr=R[...,:3],R[...,3:6]; V=np.array([v.co[:] for v in o.data.vertices]); one=V[V[:,0]>0]; toe,heel=one[:,1].min(),one[:,1].max(); s=(P[...,1]-toe)/(heel-toe); rows=np.linspace(0,1,24); c=[]
    for a in rows: q=one[np.abs((one[:,1]-toe)/(heel-toe)-a)<.06]; c.append((q[:,0].min()+q[:,0].max())/2)
    x=np.abs(P[...,0])-np.interp(s,rows,c); side=np.sign(x); z=P[...,2]; H=np.zeros((n,n)); C=np.ones((n,n,3)); A=np.ones((n,n)); dark=np.ones((n,n)); rough=np.full((n,n),.60); rise=.031+.010*smooth(.14,0,s)+.006*smooth(.75,1,s); sole=z<rise; A[sole]=0; C[sole]=np.array((.97,.965,.94)); rough[sole]=.72; H=np.where(sole,.0032,H)
    def seam(d,w,depth,k,where=True):
        nonlocal H,dark
        l=line(d,w)*where; H=H-depth*l; dark=dark*(1-k*l)
    seam(z-rise,.0011,.0022,.50); seam(z-rise+.008,.0008,.0010,.28,sole); seam(z-.011,.0010,.0014,.35,sole); H=np.where(z<.011,H+.0009*np.sign(np.sin(P[...,1]*2*math.pi/.0075)),H); up=~sole; top=nr[...,2]; cap=s-.215-.9*np.abs(x)**1.5*4; seam(cap,.0065,.0012,.42,up); seam(cap+.018,.0035,.0006,.20,up)
    # The tongue and its opening, five laces across it, eyelets beside them.
    half=.0165+.012*smooth(.30,.52,s); lace=up&(s>.27)&(s<.56)&(top>.15); seam(np.abs(x)-half,.0012,.0020,.45,lace)
    for i in range(6): d=(s-.290-.048*i)*(heel-toe)-.10*np.abs(x)*(1 if i%2 else -1); m=lace&(np.abs(d)<.0036)&(np.abs(x)<half+.005); H=np.where(m,.0024*np.sqrt(np.clip(1-(d/.0036)**2,0,1))+.0012,H); A=np.where(m,0,A); C[m]=(.96,.955,.93); dark=np.where(m,.80+.20*np.cos(np.clip(d/.0036,-1,1)*1.2)*(1+.15*np.sin(x*2*math.pi/.0022)),dark); seam(np.hypot(d,np.abs(x)-half-.0065),.0017,.0020,.55,lace)
    seam((s-.62)*(heel-toe)+(z-rise)*.55,.0012,.0014,.36,up); seam((s-.655)*(heel-toe)+(z-rise)*.55,.0008,.0007,.20,up); seam(z-rise-.030-.020*s,.0010,.0012,.30,up&(s>.30)&(s<.62)); seam((s-.875)*(heel-toe),.0012,.0015,.36,up); hole=np.sin(P[...,1]*2*math.pi/.0052)*np.sin(z*2*math.pi/.0052)>.72; vent=up&(s>.09)&(s<.19)&(top>.45)&hole; dark=np.where(vent,.55,dark); H=H+.0006*noise(P,.018,3,2)
    wide=np.clip(bake_occlusion(o,n,.03,32)/.95,0,1); C=C*dark[...,None]*(.45+.55*wide[...,None]); return finish(P,hit,H,C,A,rough,.4+.6*wide)

# --- things people carry and wear ---------------------------------------------------------------------------------------------------
def ribbon(bm,path,half,thick,closed=False):
    """A flat band along points with outward directions."""
    prev=None; first=None
    for i,(p,n) in enumerate(path):
        a,b=path[min(i+1,len(path)-1)][0],path[max(i-1,0)][0]
        if closed: a,b=path[(i+1)%len(path)][0],path[i-1][0]
        t=(a-b).normalized(); w=n.cross(t).normalized()*half; n=t.cross(w).normalized(); n=n if n.dot(path[i][1])>0 else -n; r=[bm.verts.new(p-w),bm.verts.new(p+n*thick-w*.86),bm.verts.new(p+n*thick+w*.86),bm.verts.new(p+w)]
        if prev: [bm.faces.new((prev[j],prev[(j+1)%4],r[(j+1)%4],r[j])) for j in range(4)]
        prev=r; first=first or r
    if closed: [bm.faces.new((prev[j],prev[(j+1)%4],first[(j+1)%4],first[j])) for j in range(4)]
def tube(bm,points,radius,seg=6,closed=False):
    rows=[]; n=len(points); up=Vector((0,0,1))
    for i,p in enumerate(points):
        a=points[(i+1)%n] if closed else points[min(i+1,n-1)]; b=points[i-1] if closed else points[max(i-1,0)]; t=(a-b).normalized(); s=t.cross(up if abs(t.z)<.9 else Vector((0,1,0))).normalized(); q=t.cross(s); rad=radius[i] if isinstance(radius,(list,tuple)) else radius; rows.append([bm.verts.new(p+(s*math.cos(k*2*math.pi/seg)+q*math.sin(k*2*math.pi/seg))*rad) for k in range(seg)])
    for i in range(n if closed else n-1): [bm.faces.new((rows[i][k],rows[(i+1)%n][k],rows[(i+1)%n][(k+1)%seg],rows[i][(k+1)%seg])) for k in range(seg)]
    if not closed: bm.faces.new(rows[0][::-1]); bm.faces.new(rows[-1])
def boxed(name,bm,scale=.9,centre=None):
    """Turns a shape into an object with a layout seen from the main side of every face."""
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces); uvl=bm.loops.layers.uv.new('uv'); P=[v.co for v in bm.verts]; lo=Vector([min(p[i] for p in P) for i in range(3)]); hi=Vector([max(p[i] for p in P) for i in range(3)]); c=centre or (lo+hi)/2; size=max(hi-lo)
    for f in bm.faces:
        f.smooth=True; n=f.normal; ax=max(range(3),key=lambda i:abs(n[i])); a,b=[(1,2),(0,2),(0,1)][ax]
        for l in f.loops: l[uvl].uv=(.5+(l.vert.co[a]-c[a])/size*scale,.5+(l.vert.co[b]-c[b])/size*scale)
    me=bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); o=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(o); return o
def sack(bm,c,sz,taper):
    n0=len(bm.verts); vs=bmesh.ops.create_cube(bm,size=1.0)['verts']; bmesh.ops.subdivide_edges(bm,edges=list({e for v in vs for e in v.link_edges}),cuts=3,use_grid_fill=True); bm.verts.ensure_lookup_table()
    for v in list(bm.verts)[n0:]: p=v.co*2; r=Vector((p.x*math.sqrt(max(0,1-p.y*p.y*.32-p.z*p.z*.22)),p.y*math.sqrt(max(0,1-p.x*p.x*.42-p.z*p.z*.26)),p.z*math.sqrt(max(0,1-p.x*p.x*.20-p.y*p.y*.24)))); k=taper if p.z>0 else 1; v.co=Vector((r.x*sz[0]*.56*k,r.y*sz[1]*.60*(1 if p.z<0 else .86),r.z*sz[2]*.54))+Vector(c)
def weights(o,cloth,ok,fixed=None,rigid=0):
    """Skin weights from the nearest point of a garment, only for the named bones."""
    kd=KDTree(len(cloth.data.vertices)); [kd.insert(v.co,i) for i,v in enumerate(cloth.data.vertices)]; kd.balance()
    for i,v in enumerate(o.data.vertices):
        if i<rigid: g=dict(fixed)
        else: g={cloth.vertex_groups[e.group].name:e.weight for e in cloth.data.vertices[kd.find(v.co)[1]].groups}; g={k:w for k,w in g.items() if k in ok} or dict(fixed)
        t=sum(g.values())
        for k,w in g.items(): (o.vertex_groups.get(k) or o.vertex_groups.new(name=k)).add([i],w/t,'REPLACE')
def backpack(B,cloth):
    vv=[v.co.copy() for v in cloth.data.vertices]; tree=BVHTree.FromPolygons(vv,[tuple(p.vertices) for p in cloth.data.polygons]); s3=B['spine_03']; zmid=(s3.z+B['neck_01'].z)/2-.07; back=max(p.y for p in vv if abs(p.x)<.12 and abs(p.z-zmid)<.16); bm=bmesh.new(); sack(bm,(0,back+.066,zmid-.05),(.29,.16,.43),.9); sack(bm,(0,back+.142,zmid-.13),(.225,.065,.20),.95); tube(bm,[Vector((x*.035,back+.045,zmid+.175+.028*math.sin(math.pi*(x+1)/2))) for x in np.linspace(-1,1,7)],.0065); rigid=len(bm.verts)
    def hit(o,d): h=tree.ray_cast(Vector(o),Vector(d).normalized(),.6); return None if h[0] is None else (h[0],Vector(d).normalized())
    for sx in(-1,1):
        x=sx*abs(B['upperarm_l'].x)*.60; cy=s3.y; P=[hit((x,cy+y,s3.z+.02),(0,.15*(1 if y>0 else -1),1)) for y in(.075,.045,.015,-.015,-.045)]+[hit((x,cy,zmid+.10-.022*i),(0,-1,0)) for i in range(11)]
        for i in range(1,13): k=i/12; a=-90+142*k; P.append(hit((x*(1-.75*k),cy,zmid-.12-.12*min(1,k*1.6)),(sx*math.cos(math.radians(a)),math.sin(math.radians(a)),0)))
        P=[p for p in P if p]
        for _ in range(3): P=[P[0]]+[((P[i-1][0]+P[i][0]*2+P[i+1][0])/4,P[i][1]) for i in range(1,len(P)-1)]+[P[-1]]
        ribbon(bm,[(Vector((x,back+.02,P[0][0].z-.05)),Vector((0,.3,1)).normalized())]+[(p+n*.006,n) for p,n in P]+[(Vector((sx*.115,back+.03,zmid-.235)),Vector((sx,.4,0)).normalized())],.022,.011)
    o=boxed('bag.back',bm); weights(o,cloth,{'spine_01','spine_02','spine_03','clavicle_l','clavicle_r'},{'spine_03':1.0},rigid); return o
def tote(B,cloth):
    """A canvas bag that hangs from the left shoulder, flat against the hip behind the arm."""
    vv=[v.co.copy() for v in cloth.data.vertices]; tree=BVHTree.FromPolygons(vv,[tuple(p.vertices) for p in cloth.data.polygons]); s3=B['spine_03']; turn=math.radians(38); out=Vector((math.sin(turn),math.cos(turn),0)); along=Vector((math.cos(turn),-math.sin(turn),0)); zt=B['pelvis'].z+.13; W,H,rows=.165,.36,9
    far=max(((p-Vector((0,s3.y,0))).dot(out) for p in vv if zt-.25<p.z<zt+.02 and abs((p-Vector((0,s3.y,0))).dot(along))<W),default=.15); at=Vector((0,s3.y,zt))+out*(far+.006)+along*.03; bm=bmesh.new(); g=[]
    for face in(0,1):
        rr=[]
        for i in range(rows+1):
            v=i/rows; belly=.040*math.sin(math.pi*min(1,v*.92+.05))**.7; rr.append([bm.verts.new(at+along*(W*(2*u-1)*(1-.06*math.sin(math.pi*v)))+out*(belly*(1-(2*u-1)**4)+.004 if face else 0)+Vector((0,0,-H*v-.012*math.sin(math.pi*u)*(1-v)))) for u in np.linspace(0,1,9)])
        g.append(rr); [bm.faces.new((rr[i][k],rr[i][k+1],rr[i+1][k+1],rr[i+1][k])) for i in range(rows) for k in range(8)]
    [bm.faces.new((g[0][i][k],g[0][i+1][k],g[1][i+1][k],g[1][i][k])) for i in range(rows) for k in(0,8)]; [bm.faces.new((g[0][rows][k],g[0][rows][k+1],g[1][rows][k+1],g[1][rows][k])) for k in range(8)]; rigid=len(bm.verts); x=abs(B['upperarm_l'].x)*.70
    def skin(o,d): h=tree.ray_cast(o,d.normalized(),.8); return (h[0],-d.normalized()) if h[0] else None
    top=[skin(Vector((x,s3.y+y,s3.z+.45)),Vector((0,0,-1))) for y in(.07,.045,.02,-.005,-.03,-.055)]; back=[skin(Vector((x+(.02 if z<.12 else 0),s3.y+.6,s3.z+.02-z)),Vector((0,-1,0))) for z in(.20,.15,.10,.05,0)]; front=[skin(Vector((x+.02*i/5,s3.y-.6,s3.z+.02-.045*i)),Vector((0,1,0))) for i in range(6) if s3.z+.02-.045*i>zt+.15]; P=[p for p in back+[q for q in top if q and q[0].z>s3.z]+front if p]
    for _ in range(3): P=[P[0]]+[((P[i-1][0]+P[i][0]*2+P[i+1][0])/4,P[i][1]) for i in range(1,len(P)-1)]+[P[-1]]
    under=[(Vector((x+.055,s3.y-.055,zt+.135)),Vector((1,-.6,0)).normalized()),(at+along*.115+out*.012+Vector((0,0,.10)),(out+along).normalized())]
    ribbon(bm,[(at-along*.075+out*.006+Vector((0,0,-.05)),out),(at-along*.070+out*.006+Vector((0,0,.03)),out)]+[(p+n*.006,n) for p,n in P]+under+[(at+along*.085+out*.008+Vector((0,0,-.05)),out)],.014,.0035)
    o=boxed('bag.tote',bm); weights(o,cloth,{'spine_01','spine_02','spine_03','clavicle_l'},{'spine_01':.6,'pelvis':.4},rigid); return o
def cords(o,B,neck):
    """Two strings with metal ends in front of a hooded pullover. They become part of it."""
    tree=BVHTree.FromPolygons([v.co.copy() for v in o.data.vertices],[tuple(p.vertices) for p in o.data.polygons]); bm=bmesh.new()
    for s,l in((-1,.150),(1,.165)):
        P=[]
        for i in range(8):
            h=tree.ray_cast(Vector((s*(.040+.004*math.sin(i*1.3)),-.6,neck-.030-l*i/7)),Vector((0,1,0)),1.0)
            if h[0]: P.append(h[0]+Vector((0,-.0035,0)))
        tube(bm,P,[.0026]*(len(P)-1)+[.0032],6)
    c=boxed('cord',bm); weights(c,o,{'spine_01','spine_02','spine_03'},{'spine_03':1.0}); return c
def glasses(eyes,ear,style):
    """Frames for eyes at two middles. ear: where the arms end."""
    (l,r0),(r,_)=eyes; bm=bmesh.new(); y=min(l[1],r[1])-r0*1.62; z=(l[2]+r[2])/2-.0015; half,high,power,rad=((.0235,.0175,3.2,.0019) if style=='horn' else (.0225,.0205,2.0,.00075)); cx=(abs(l[0])+abs(r[0]))/2
    for s in(-1,1):
        P=[]
        for i in range(28): a=2*math.pi*i/28; c,q=math.cos(a),math.sin(a); u=half*math.copysign(abs(c)**(2/power),c); v=high*math.copysign(abs(q)**(2/power),q); P.append(Vector((s*(cx+.0005)+u,y+.10*(abs(s*cx+u)-cx)+.10*max(0,abs(s*cx+u)-cx)+.06*-v,z+v)))
        tube(bm,P,rad,6,True); e=Vector((s*(cx+half),y+.0035,z+high*.45)); tube(bm,[e,e+Vector((s*.0035,.006,.0006)),Vector((s*ear[0],ear[1]-.012,z+.007)),Vector((s*(ear[0]-.001),ear[1]+.012,z-.004))],rad*(1.0 if style=='horn' else 1.15),6)
    i=cx-half; tube(bm,[Vector((x*i,y-.0025*(1-x*x)-.0002,z+.0035+.0028*(1-x*x))) for x in np.linspace(-1,1,7)],rad,6); return boxed('glasses.'+style,bm)
def headphones(scalp,ear):
    """Over the hair, with round cushions on the ears."""
    from mathutils import Matrix
    bm=bmesh.new(); c=scalp.mid; P=[]
    for i in range(25):
        a=math.radians(-97+194*i/24); d=Vector((math.sin(a),0,math.cos(a))); o=Vector((0,ear[1]-.004,ear[2]+.012)); h=scalp.hull.ray_cast(o+d*.4,-d,.4); P.append((o+d*((h[0]-o).length+.017),d))
    ribbon(bm,P,.0125,.007)
    for s in(-1,1):
        at=Vector((s*(ear[0]+.006),ear[1]+.002,ear[2])); prof=[(0,.006),(.024,.006),(.034,.002),(.036,.010),(.034,.022),(.024,.026),(0,.027)]; rows=[[bm.verts.new(at+Vector((s*h,math.cos(k*math.pi/9)*r*.88,math.sin(k*math.pi/9)*r*1.05))) for k in range(18)] for r,h in prof[1:-1]]
        for i in range(len(rows)-1): [bm.faces.new((rows[i][k],rows[i][(k+1)%18],rows[i+1][(k+1)%18],rows[i+1][k])) for k in range(18)]
        bm.faces.new(rows[0]); bm.faces.new(rows[-1])
    return boxed('headphones',bm)
def watch(B,skin_tree):
    bm=bmesh.new(); h,e=B['hand_l'],B['lowerarm_l']; d=(h-e).normalized(); at=h-d*.030; s=d.cross(Vector((0,1,0))).normalized(); q=d.cross(s); P=[]
    for i in range(20): a=2*math.pi*i/20; n=s*math.cos(a)+q*math.sin(a); hit=skin_tree.ray_cast(at+n*.09,-n,.09); P.append((at+n*((hit[0]-at).length+.0012 if hit[0] else .028),n))
    ribbon(bm,P,.0095,.0022,True); up=max(P,key=lambda p:p[1].z); c,n=up[0]+up[1]*.002,up[1]; a=d; b=n.cross(d).normalized(); rows=[[bm.verts.new(c+n*hh+(a*math.cos(k*math.pi/10)+b*math.sin(k*math.pi/10))*r) for k in range(20)] for r,hh in((.0175,0),(.0182,.004),(.0165,.0072),(.0150,.0062))]
    for i in range(3): [bm.faces.new((rows[i][k],rows[i][(k+1)%20],rows[i+1][(k+1)%20],rows[i+1][k])) for k in range(20)]
    bm.faces.new(rows[-1]); return boxed('watch',bm)


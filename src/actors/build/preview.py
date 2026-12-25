"""Pictures of the clothes of a finished body: blender -b crowd_x.blend -P preview.py -- <out prefix> m|f|hero"""
import bpy, sys, math
from mathutils import Matrix
OUT,KIND=sys.argv[sys.argv.index('--')+1:][:2]; O=bpy.data.objects; base='hero' if KIND=='hero' else 'crowd_'+KIND; import os; at=os.path.dirname(OUT)+'/'+base; ic,sn=bpy.data.images.load(at+'_c.png'),bpy.data.images.load(at+'_n.png'); sn.colorspace_settings.name='Non-Color'; ic.alpha_mode=sn.alpha_mode='CHANNEL_PACKED'
def material(name,dye,trim):
    m=bpy.data.materials.new('p '+name); m.use_nodes=True; t=m.node_tree; b=t.nodes['Principled BSDF']; i=t.nodes.new('ShaderNodeTexImage'); i.image=ic; mix=t.nodes.new('ShaderNodeMix'); mix.data_type='RGBA'; mix.inputs[6].default_value=(*trim,1); mix.inputs[7].default_value=(*dye,1); mul=t.nodes.new('ShaderNodeVectorMath'); mul.operation='MULTIPLY'; sc=t.nodes.new('ShaderNodeVectorMath'); sc.operation='SCALE'; sc.inputs['Scale'].default_value=2; L=t.links.new
    skin=name in('head',); cutout=name.startswith(('hair','lash')); L(i.outputs[0],mul.inputs[0])
    if skin: mul.inputs[1].default_value=(1,1,1); L(mul.outputs[0],sc.inputs[0]); L(sc.outputs[0],mix.inputs[7]); L(i.outputs[1],mix.inputs[0]); L(mix.outputs[2],b.inputs['Base Color'])
    else:
        if cutout or name in('hands','eyes'): mix.inputs[0].default_value=1
        else: L(i.outputs[1],mix.inputs[0])
        L(mix.outputs[2],mul.inputs[1]); L(mul.outputs[0],sc.inputs[0]); L(sc.outputs[0],b.inputs['Base Color'])
    if cutout: g=t.nodes.new('ShaderNodeMath'); g.operation='GREATER_THAN'; g.inputs[1].default_value=.42; L(i.outputs[1],g.inputs[0]); L(g.outputs[0],b.inputs['Alpha'])
    s=t.nodes.new('ShaderNodeTexImage'); s.image=sn; sp=t.nodes.new('ShaderNodeSeparateColor'); L(s.outputs[0],sp.inputs[0]); L(sp.outputs[2],b.inputs['Roughness']); cb=t.nodes.new('ShaderNodeCombineColor'); cb.inputs[2].default_value=1; L(sp.outputs[0],cb.inputs[0]); L(sp.outputs[1],cb.inputs[1]); nm=t.nodes.new('ShaderNodeNormalMap'); L(cb.outputs[0],nm.inputs['Color'])
    if not cutout: L(nm.outputs[0],b.inputs['Normal'])
    return m
ALL={'m':[('top.varsity','bottom.jeans','shoes.sneaker','hair.twoblock','watch'),('top.hoodie','bottom.wool','shoes.sneaker','hair.comma','glasses.horn'),('top.coat','bottom.wool','shoes.leather','hair.dandy','headphones'),('top.padded','bottom.jeans','shoes.boots','hair.crop','bag.back'),('top.knit','bottom.jeans','shoes.sneaker','hair.comma@1','glasses.wire','bag.tote')],
 'f':[('top.varsity','bottom.jeans','shoes.sneaker','hair.long'),('top.hoodie','bottom.wool','shoes.sneaker','hair.bangs','headphones'),('top.coat','bottom.skirt','legs','shoes.boots','hair.bob','glasses.wire'),('top.padded','bottom.jeans','shoes.boots','hair.tail','bag.back'),('top.knit','bottom.skirt','legs','shoes.flats','hair.long@1','bag.tote')],'hero':[('top.varsity','bottom.jeans','shoes.sneaker','hair.twoblock','watch')]}[KIND]
DYE=[{'top':(.16,.012,.024),'bottom':(.03,.05,.10)},{'top':(.32,.32,.31),'bottom':(.03,.03,.035)},{'top':(.35,.24,.13),'bottom':(.03,.03,.035)},{'top':(.02,.022,.027),'bottom':(.10,.17,.28)},{'top':(.75,.70,.60),'bottom':(.03,.05,.10)}]; roots=[]
for o in list(O):
    if o.type=='MESH': o.hide_render=True
for i,parts in enumerate(ALL):
    r=O.new('r%d'%i,None); bpy.context.collection.objects.link(r)
    for n in(*parts,'head','hands','eyes','lash'):
        s=O[n]; c=s.copy(); c.data=s.data.copy(); c.modifiers.clear(); bpy.context.collection.objects.link(c); c.parent=r; c.matrix_world=Matrix(); c.hide_render=False; k=n.split('.')[0]; d=DYE[i].get(k,{'shoes':(.75,.75,.72) if 'sneaker' in n else (.02,.015,.012),'hair':(.022,.017,.015),'lash':(.01,.01,.01),'glasses':(.02,.02,.02) if 'horn' in n else (.6,.42,.18),'headphones':(.7,.7,.7),'watch':(.03,.03,.03),'bag':(.03,.035,.045) if 'back' in n else (.72,.66,.52),'legs':(.01,.01,.012)}.get(k,(1,1,1))); c.data.materials.clear(); c.data.materials.append(material(n,d,(.80,.76,.66) if k!='head' else (.022,.017,.015)))
    roots.append(r)
s=bpy.context.scene; s.render.engine='CYCLES'; s.cycles.device='CPU'; s.cycles.samples=40; s.cycles.use_denoising=True; s.cycles.transparent_max_bounces=32; s.view_settings.view_transform='AgX'; s.world=s.world or bpy.data.worlds.new('w'); w=s.world; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.6,.68,.8,1); w.node_tree.nodes['Background'].inputs[1].default_value=.7
l=O.new('sun',bpy.data.lights.new('sun','SUN')); l.data.energy=3; l.data.angle=.05; l.rotation_euler=(.95,.1,-.6); bpy.context.collection.objects.link(l); c=O.new('c',bpy.data.cameras.new('c')); bpy.context.collection.objects.link(c); s.camera=c; c.data.type='ORTHO'; c.rotation_euler=(math.pi/2,0,0); n=len(roots)
def shoot(name,turn,gap,z,scale,rx,ry):
    for i,r in enumerate(roots): r.location=((i-(n-1)/2)*gap,0,0); r.rotation_euler=(0,0,math.radians(turn))
    c.location=(0,-4,z); c.data.ortho_scale=scale; s.render.resolution_x,s.render.resolution_y=rx,ry; s.render.filepath=OUT+'_'+name+'.png'; bpy.ops.render.render(write_still=True)
shoot('front',22,1.32,.90,1.32*n+.1,int(420*n)+60,600); shoot('back',200,1.32,.90,1.32*n+.1,int(420*n)+60,600); shoot('near',28,.62,1.36 if KIND!='f' else 1.26,.62*n,int(420*n),470)
print('DONE')


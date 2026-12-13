"""Blender exhibition compositions built from authenticated private originals.

blender -b -t 4 --factory-startup --python-exit-code 1 -P ash.py -- \
  --sources MY_LOCAL_ROOT --output NEW_PATH --scene ash
"""
import argparse
import hashlib
import json
import math
import sys
import time
from pathlib import Path

import numpy as np
import bpy
from mathutils import Euler, Matrix, Vector

args = argparse.ArgumentParser()
args.add_argument("--sources", type=Path, required=True)
args.add_argument("--output", type=Path, required=True)
args.add_argument("--scene", choices=["ash"], required=True)
args.add_argument("--size", type=int, default=1280)
args.add_argument("--samples", type=int, default=12)
args.add_argument("--view", choices=["hero", "reverse", "detail", "all"], default="all")
args.add_argument("--save", action="store_true")
config = args.parse_args(sys.argv[sys.argv.index("--") + 1:])
config.output = config.output.resolve()
config.output.mkdir(parents=True,exist_ok=True)
shot = config.scene
start = time.monotonic()
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 0.001
scene.unit_settings.length_unit = 'MILLIMETERS'
scene.render.engine = 'CYCLES'
scene.cycles.samples = config.samples
scene.cycles.max_bounces = 4
scene.cycles.diffuse_bounces = 2
scene.cycles.glossy_bounces = 2
scene.cycles.use_denoising = True
scene.cycles.seed = 79
scene.render.resolution_percentage = 100
scene.render.resolution_x = config.size
scene.render.resolution_y = int(config.size * .67)
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.use_file_extension = True
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.world = bpy.data.worlds.new("Dusk")
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes.get("Background")
bg.inputs[0].default_value = (.15,.195,.30,1)
bg.inputs[1].default_value = .50
manifest = json.loads(Path(__file__).with_name("sources.json").read_text())
files = [p for p in config.sources.resolve().rglob("*") if p.suffix.lower() in (".stl",".bin")]
cache = {}
inputs, placements, views = {}, [], []
def getasset(alias):
    if alias in cache:
        return cache[alias]
    item=manifest[alias]
    choices=[f for f in files if f.name in [item["filename"],item["sha256"][:12]+"-"+item["filename"]]]
    for f in choices:
        if f.stat().st_size==item["bytes"] and hashlib.sha256(f.read_bytes()).hexdigest()==item["sha256"]:
            break
    else:
        raise ValueError("No matching source bytes for "+alias)
    if alias=="BA-274":
        # Only the exact, digest-locked, single-primitive Poly Haven glTF.
        # Don't resolve external URIs, import texture files or run extensions.
        header=f.with_name(item["header_filename"]).read_bytes()
        if hashlib.sha256(header).hexdigest()!=item["header_sha256"]:
            raise ValueError("Mismatched glTF header")
        g=json.loads(header)
        buf=f.read_bytes()
        def read(index,dtype):
            accessor=g["accessors"][index]
            b=g["bufferViews"][accessor["bufferView"]]
            return np.frombuffer(buf,dtype,count=b["byteLength"]//np.dtype(dtype).itemsize,offset=b["byteOffset"])
        verts=read(0,"<f4").reshape((-1,3))[:,[0,2,1]].copy()
        verts[:,1]*=-1  # glTF metres, Y-up -> scene-local metres, Z-up
        tris=read(3,"<u4").reshape((-1,3))
        data=bpy.data.meshes.new(alias)
        data.from_pydata(verts.tolist(),[],tris.tolist())
        data.update()
    else:
        bpy.ops.wm.stl_import(filepath=str(f), use_mesh_validate=True)
        obj=bpy.context.active_object
        obj.name=alias
        obj.data.name=alias
        data=obj.data
        bpy.data.objects.remove(obj,do_unlink=True)
    cache[alias]=data
    inputs[alias]={**item,"imported_faces":len(data.polygons),"face_count_delta":len(data.polygons)-item["source_faces"]}
    return data

def color(c):
    return tuple((int(c[k:k+2],16)/255)**2.2 for k in [0,2,4]) + (1,)
palette={
 "slate":("242732","464951",.14), "black":("0e1724","172332",.38),
 "gold":("905329","f3bf64",.8), "chalk":("998b73","dfd2b8",.03),
 "wax":("968461","f7e8be",.14), "granite":("474444","aa9a85",.18),
 "gun":("282f32","516361",.67),"verdigris":("305652","718881",.48),
 "rust":("532d24","9c6037",.49),"red":("451c1c","9a3d29",.4),
 "wood":("462c1d","936741",.04),"deadwood":("2c2017","775639",.06),
 "sand":("6c6046","b1925f",.08),"clay":("453929","816a50",.025),
 "silt":("2b231e","544535",.03),"ash":("282221","60594e",.04),
 "stage":("131923","141b25",.03),"grass":("404537","726c4b",.03),
}
mats={}
def material(name):
    if name in mats:return mats[name]
    lo,hi,metal=palette[name]
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    m.diffuse_color=color(hi)
    nt=m.node_tree
    n=nt.nodes
    surf=n.get("Principled BSDF")
    surf.inputs["Metallic"].default_value=metal
    surf.inputs["Roughness"].default_value=.61 if metal<.3 else .43
    if name in ["stage","black","gold"]:
        surf.inputs["Base Color"].default_value=color(lo)
    else:
        noise=n.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value=.125 if name not in ("wood","deadwood") else .28
        noise.inputs["Detail"].default_value=5
        noise.inputs["Roughness"].default_value=.7
        coord=n.new("ShaderNodeNewGeometry")
        nt.links.new(coord.outputs["Position"],noise.inputs["Vector"])
        ramp=n.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position=.30
        ramp.color_ramp.elements[1].position=.70
        ramp.color_ramp.elements[0].color=color(lo)
        ramp.color_ramp.elements[1].color=color(hi)
        nt.links.new(noise.outputs["Fac"],ramp.inputs[0])
        nt.links.new(ramp.outputs["Color"],surf.inputs["Base Color"])
        bump=n.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value=.2
        bump.inputs["Distance"].default_value=.14
        nt.links.new(noise.outputs["Fac"],bump.inputs["Height"])
        nt.links.new(bump.outputs[0],surf.inputs["Normal"])
    mats[name]=m
    return m

def assign(o,mat):
    if not o.data.materials:
        o.data.materials.append(material(mat))
    o.material_slots[0].link='OBJECT'
    o.material_slots[0].material=material(mat)

def mount(name,dims,pos,mat,bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=pos)
    o=bpy.context.object
    o.name=name
    o.dimensions=dims
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    assign(o,mat)
    if bevel:
        mod=o.modifiers.new("Edge","BEVEL")
        mod.width=bevel
        mod.segments=4
    return o

def place(alias,x,y,z,scale=1,rz=0,mat="granite",rx=0,ry=0,anchored=True):
    data=getasset(alias)
    o=bpy.data.objects.new(f"{len(placements):03d} {alias}",data)
    scene.collection.objects.link(o)
    rot=Euler(tuple(math.radians(v) for v in (rx,ry,rz)),"XYZ").to_matrix().to_4x4()
    if isinstance(scale,(float,int)):scale=(scale,)*3
    rs=rot @ Matrix.Diagonal((*scale,1.))
    points=[rs @ Vector(v) for v in o.bound_box]
    a=Vector([min(v[i] for v in points) for i in range(3)])
    b=Vector([max(v[i] for v in points) for i in range(3)])
    anchor=Vector(((a.x+b.x)/2,(a.y+b.y)/2,a.z)) if anchored else Vector((0,0,0))
    m=Matrix.Translation(Vector((x,y,z))-anchor) @ rs
    if alias=="BA-272":
        values=normalization["operations"][0]["matrix"]
        m=Matrix.Translation(Vector((x,y,z))) @ Matrix([values[i:i+4] for i in range(0,16,4)])
    o.matrix_world=m
    assign(o,mat)
    placements.append({"asset":alias,"material":mat,"source_coordinates":"Z-up metres converted from glTF" if alias=="BA-274" else "Z-up STL","recipe":{"version":1,"sourceSha256":inputs[alias]["sha256"],"operations":[{"op":"transform","matrix":[v for row in m for v in row]}]}})
    bpy.context.view_layer.update()
    xyz=np.empty(len(data.vertices)*3,dtype='f4')
    data.vertices.foreach_get('co',xyz)
    xyz=xyz.reshape((-1,3)).astype(float)
    mat=np.array(m)
    world=xyz @ mat[:3,:3].T+mat[:3,3]
    placements[-1].update(local_min=xyz.min(0).tolist(),local_max=xyz.max(0).tolist(),world_min_mm=world.min(0).tolist(),world_max_mm=world.max(0).tolist(),span_mm=np.ptp(world,axis=0).tolist())
    return o

def light(name,loc,aim,watts,tint,size):
    l=bpy.data.lights.new(name,'AREA')
    l.energy=watts
    l.color=tint
    l.shape='DISK'
    l.size=size
    o=bpy.data.objects.new(name,l)
    scene.collection.objects.link(o)
    o.location=loc
    o.rotation_euler=(Vector(aim)-o.location).to_track_quat('-Z','Y').to_euler()

def shot_view(label,eye,look,span):
    if config.view not in ["all",label]:
        return
    cam=bpy.data.cameras.new(label)
    cam.type='ORTHO'
    cam.ortho_scale=span
    cam.clip_end=6000
    ob=bpy.data.objects.new(label,cam)
    scene.collection.objects.link(ob)
    ob.location=eye
    ob.rotation_euler=(Vector(look)-Vector(eye)).to_track_quat('-Z','Y').to_euler()
    scene.camera=ob
    path=config.output/f"{shot}-{label}.png"
    if path.exists():
        raise ValueError("Refusing overwrite: "+str(path))
    scene.render.filepath=str(path)
    bpy.context.view_layer.update()
    bpy.ops.render.render(write_still=True)
    views.append({"name":label,"eye":eye,"target":look,"orthographic_width_mm":span,"pixels_per_mm":config.size/span,"image":path.name,"sha256":hashlib.sha256(path.read_bytes()).hexdigest()})

def report():
    if config.save:
        dest=config.output/f"{shot}.blend"
        if dest.exists():raise ValueError("Refusing overwrite")
        bpy.ops.wm.save_as_mainfile(filepath=str(dest),compress=True)
    out=config.output/f"{shot}-scene.json"
    if out.exists(): raise ValueError("Refusing overwrite")
    out.write_text(json.dumps({"scene":shot,"expected_display_datum_mm":40.0,"shrine_local_recipe":normalization,"visual_only":"facade and return are substitutes, not BA-001 or BA-268","blender":bpy.app.version_string,"engine":"Cycles CPU","samples":config.samples,"resolution":[scene.render.resolution_x, scene.render.resolution_y],"units":"millimetre, Z up","disclaimer":"Visual study only; not Boolean-joined, support-checked, or print-qualified. Blender importer may remove duplicate or degenerate faces.","sources":inputs,"instances":placements,"views":views,"wall_seconds":time.monotonic()-start},indent=2))

# Exhibition mock-up: two plain datum blocks, not the section lane's printable pieces.
normalization=json.loads(Path(__file__).with_name('ba272-shrine-transform.json').read_text())
if normalization["sourceSha256"]!=manifest["BA-272"]["sha256"]:
    raise ValueError("Mismatched normalization")
mount("Backdrop",(15000,15000,4),(180,120,-2.1),"stage")
for center in [90,270]:
    mount("Datum block",(180,240,38.5),(center,120,19.25),"black",1.45)
    mount("Recessed reveal",(180.2,240.2,1),(center,120,5),"gold",.18)
    mount("Surface",(178,238,1.5),(center,120,39.25),"slate",.6)

def text_marker(string, x, y, size=6, tint='chalk'):
    data=bpy.data.curves.new(string,type="FONT")
    data.body=string
    data.align_x='CENTER'
    data.align_y='CENTER'
    data.size=size
    obj=bpy.data.objects.new(string,data)
    scene.collection.objects.link(obj)
    obj.location=(x,y,40.12)
    obj.data.materials.append(material(tint))

def gauge(x,y,diameter):
    bpy.ops.mesh.primitive_cylinder_add(vertices=96,radius=diameter/2,depth=1.5,location=(x,y,40.75))
    assign(bpy.context.active_object,"sand")
    text_marker(str(diameter)+" mm",x,y-diameter/2-6,5.6)
gauge(222,60,32)
gauge(277,60,40)
text_marker("CATHEDRAL   OF   ASH",90,44,9,"wax")
text_marker("01     /     V I S U A L   F I T",90,29,6)
text_marker("STAND-INS   /   NOT A FIT",93,104,5.1)
text_marker("BA-272",243,144,5.5)
text_marker("BA-274",305,129,5.5)
place("facade",88,182,40,97.9219970703125/142.24674224853516,180,"chalk")
span=101.61104583740234
for offset in (-span/4,span/4):
    place("return",23,123+offset,40,span/100,90,"granite")
place("BA-272",243,172,40,1,0,"wax")
place("BA-274",305,172,40,31.25,0,"ash")
light("High sun",(-190,-120,410),(88,183,65),2_450_000,(1,.81,.62),196)
light("Sky",(340,-78,226),(160,145,56),1_300_000,(.50,.73,1),220)
light("Grazing",(246,339,189),(170,158,62),1_750_000,(1,.63,.37),146)
light("Shrine",(201,123,97),(243,172,60),14_000,(1,.62,.22),25)
shot_view("hero",(304,-468,448),(180,120,44),455)
report()

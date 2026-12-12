"""Blender exhibition compositions built from authenticated private originals.

blender -b -t 4 --factory-startup --python-exit-code 1 -P compose.py -- \
  --sources MY_LOCAL_ROOT --output NEW_PATH --scene cathedral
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
args.add_argument("--scene", choices=["cathedral", "necropolis", "timber"], required=True)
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
scene.render.resolution_y = int(config.size * .75)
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
    if alias=="trunk":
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
        tris=read(3,"<u2").reshape((-1,3))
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
    o.matrix_world=m
    assign(o,mat)
    placements.append({"asset":alias,"material":mat,"source_coordinates":"Z-up metres converted from glTF" if alias=="trunk" else "Z-up STL","recipe":{"version":1,"sourceSha256":inputs[alias]["sha256"],"operations":[{"op":"transform","matrix":[v for row in m for v in row]}]}})
    return o

def debris(coords,mat="granite"):
    for i,(x,y,z,s,a) in enumerate(coords):
        place("pitted" if i%3 else "rough",x,y,z,(s,s*.70,s*.52),a,mat,rx=7+i%5*4,ry=3+i%4*9)

def frame(width,depth,ground):
    mount("Neutral exhibition base",(width,depth,6),(0,0,-5.5),"black",2.8)
    mount("Bronze witness line",(width-1.3,depth-1.3,.6),(0,0,-2.65),"gold",.23)
    mount("Contact surface",(width-2.6,depth-2.6,2.6),(0,0,-1.3),ground,1.15)
    mount("Backdrop",(15000,15000,4),(0,0,-10.55),"stage")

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
    out.write_text(json.dumps({"scene":shot,"blender":bpy.app.version_string,"engine":"Cycles CPU","samples":config.samples,"resolution":[scene.render.resolution_x, scene.render.resolution_y],"units":"millimetre, Z up","disclaimer":"Visual study only; not Boolean-joined, support-checked, or print-qualified. Blender importer may remove duplicate or degenerate faces.","sources":inputs,"instances":placements,"views":views,"wall_seconds":time.monotonic()-start},indent=2))

light("Window",(-195,-235,310),(0,0,20),1_950_000,(1,.79,.57),187)
light("North sky",(200,-60,167),(0,0,34),900_000,(.5,.69,1),168)
light("Furnace",(-50,206,166),(0,0,25),2_050_000,(1,.60,.32),115)
light("Haze",(0,55,344),(0,0,0),460_000,(.65,.74,1),126)
if shot=="cathedral":
    frame(235,196,"ash")
    for key in ("gothic-a","gothic-mid","gothic-spire"):
        place(key,53,68,-.3,.635,180,"chalk",anchored=False)
    place("gothic-b",67,38,-.2,.53,0,"granite")
    place("trunk",-97,10,-2.6,33,77,"deadwood")
    place("trunk",-100,61,-4,17,12,"deadwood",ry=-99)
    place("trunk",86,30,-1.4,25,77,"deadwood")
    place("deck",57,24,-.7,.78,9,"wood")
    place("broken",-90,-19,-.8,.91,18,"deadwood")
    place("arch",49,49,-1,.73,47,"granite",rx=84)
    debris([(93,53,-1,1.33,19),(82,58,-2,.81,90),(78,42,-1,1.5,23),(67,31,-2,1.09,101),(100,32,-1,.79,172),(90,18,-1,1.09,119),(89,-8,-1,1,193),(79,-1,-2,.97,-14),(101,14,-1,.62,11)],"chalk")
    place("knot",-12,-2,-.1,1.01,0,"granite")
    place("arch",-4,21,0,.72,2,"granite")
    place("saint",-3.4,8,4.3,13.55,194,"wax",rx=90)
    place("blown",-58,-64,0,.76,-4,"gun")
    place("endcap",44,-58,0,.70,-177,"gun")
    place("arch",76,-9,0,.63,-15,"chalk")
    place("knot-band",3,-39,-.3,.82,-3,"ash")
    debris([(-63,-33,-1,1.15,74),(-66,-19,-.6,.70,39),(-82,-34,0,1.17,70),(-47,-33,-2,.89,10),(-60,-42,0,1.2,74),(-40,-24,-1,.6,48),(11,32,0,.91,79),(14,19,0,.58,-17),(23,23,0,1.26,19),(35,32,0,1.59,-27),(28,17,-1,.67,20),(24,6,-1,.46,36),(36,6,0,.58,77),(41,-12,0,1.2,13),(57,-10,0,.77,99),(74,-17,0,1.45,35),(85,-26,-.9,.75,9),(83,-5,-1,.59,-16),(35,-11,0,.47,19),(-22,-32,0,.89,78),(8,-68,0,.86,42),(-7,-75,0,.67,75),(-11,-86,0,.49,137),(-36,-82,0,.82,18)])
    light("Candle",(-15,-6,53),(-12,13,35),11_500,(1,.57,.19),19)
    shot_view("hero",(260,-452,301),(0,0,74),406)
    shot_view("reverse",(-256,-360,272),(0,0,76),400)
    shot_view("detail",(10,-187,102),(-4,12,31),113)
elif shot=="necropolis":
    frame(245,195,"slate")
    place("station",-33,33,0,.515,0,"verdigris")
    place("deck",6,-7,-.45,.86,14,"wood")
    place("gothic-b",-82,50,-.7,.42,121,"ash")
    place("stairs",69,40,0,.65,23,"rust")
    place("gothic-b",33,18,-1,.47,-20,"granite")
    place("steel",30,-23,0,.43,4,"rust")
    place("conduit",-68,-17,0,.38,-19,"gun")
    place("blown",-72,-60,0,.68,16,"granite")
    place("endcap",59,-55,-.4,.71,179,"gun")
    place("container",-15,-53,.1,.26,-8,"red")
    place("container",-35,-52,.4,.19,22,"verdigris")
    place("conduit",57,-9,0,.31,23,"gold")
    place("rail",66,17,0,.59,7,"rust")
    place("door",15,10,0,.19,33,"gun",rx=90)
    debris([(-23,-31,0,.43,18),(4,-65,0,.54,10),(3,-43,-.5,.71,27),(21,-69,-.8,1.22,70),(24,-56,0,.48,18),(-27,3,-1,.84,15),(-42,0,-2,1.14,33),(-30,-18,-1,.85,-19),(-39,-31,-.2,.63,81),(-59,-21,0,.83,99),(62,-1,-.5,.63,21),(74,-10,0,.61,-22),(86,-21,0,.86,71),(96,-34,0,.82,55),(72,-34,-1,.64,44)],"ash")
    light("Emergency",(-26,25,47),(-36,27,30),49_000,(1,.20,.035),14)
    shot_view("hero",(316,-401,287),(0,0,36),358)
    shot_view("reverse",(-311,-313,212),(0,0,42),375)
    shot_view("detail",(161,-260,93),(-11,26,49),170)
elif shot=="timber":
    frame(248,175,"silt")
    place("long",-20,36,-1,.846,4,"grass")
    place("blown",-70,-29,-1,.793,-168,"ash")
    place("endcap",63,-35,-.5,.828,-177,"ash")
    place("endcap",83,32,-1,.59,86,"grass")
    # Fallen and leaning wood; roll the harvested deck sections upright as cladding.
    place("deck",53,-65,-.7,.992,3,"deadwood",rx=76)
    place("loose",92,-63,-.7,.93,3,"wood",rx=76)
    place("broken",-81,-51,-.6,1.21,13,"deadwood",rx=78)
    place("board",33,-66,-.5,1.24,11,"wood",rx=80,ry=-84)
    place("board",76,-67,-.5,1.17,-5,"wood",rx=80,ry=-81)
    place("board",78,-67,-.6,1.22,3,"wood",rx=81,ry=34)
    place("deck",-61,47,12.5,.79,4,"deadwood",rx=82)
    place("broken",-27,49,13,.77,4,"wood",rx=80)
    place("loose",25,53,12.8,.80,4,"deadwood",rx=80)
    place("board",-40,43,12,.88,7,"wood",rx=83,ry=-88)
    place("board",16,48,12,.93,8,"wood",rx=82,ry=-86)
    place("trunk",-92,63,-7,27,34,"deadwood",ry=-74)
    place("trunk",-98,63,-7,16,54,"deadwood",ry=-107)
    place("trunk",64,-68,-1.6,31,-9,"deadwood")
    place("trunk",-73,-61,-2.6,28,11,"deadwood")
    place("trunk",-103,34,-1.7,24,78,"wood")
    place("deck",-62,28,12.6,1.05,4,"wood")
    place("deck",0,32,12.7,1.1,4,"wood")
    place("loose",38,34,12.7,.93,1,"wood")
    place("broken",81,21,8.3,.86,83,"deadwood")
    place("broken",-90,-39,-1,1.3,24,"wood")
    place("deck",49,-32,12.5,.95,183,"wood")
    place("loose",-65,-30,11.6,1.01,14,"wood")
    place("board",22,-7,1,1.09,27,"wood",rx=7,ry=-31)
    # Individual boards are sourced OpenForge, not generated scenery.
    for i,(x,y,ang) in enumerate([(-11,-63,11),(-10,-56,6),(-9,-49,7),(-11,-42,12),(-9,-35,8),(-9,-28,2),(-8,-21,1),(-7,-14,-6),(-6,-7,-3),(-3,0,-6),(-2,7,-11),(-1,14,-8)]):
        place("board",x,y,-.5,1.14,ang,"wood" if i%4 else "deadwood")
    for x,y,ang in [(-44,-11,31),(-47,-6,28),(-55,-3,44),(26,13,-22),(36,5,-29),(58,-3,14),(-80,-56,9),(-75,-60,11)]:
        place("board",x,y,-.3,.91,ang,"wood")
    place("container",-83,11,0,.195,-12,"gun")
    place("container",28,0,0,.15,25,"rust")
    place("door",49,7,.1,.125,-24,"rust",rx=90)
    debris([(-101,-57,-1,.72,14),(-92,-57,0,.62,19),(-78,-64,0,.52,12),(-57,-61,-2,.92,59),(-42,-48,0,.56,71),(-32,-60,-.5,.89,19),(-75,-8,-2,1.15,74),(-68,-4,-1,.58,92),(-37,8,0,.73,44),(-28,7,0,.45,98),(15,-57,0,.57,-35),(27,-68,-1,.96,41),(41,-69,-1,.8,16),(82,-63,-2,1.22,41),(97,-48,-.6,.68,22),(77,-54,0,.76,4),(66,-8,-.6,.69,69),(91,-12,-1,1.33,3),(47,9,0,.61,26),(59,11,-.5,.42,-3),(38,15,0,.81,36)],"clay")
    shot_view("hero",(161,-360,250),(0,0,21),334)
    shot_view("reverse",(-276,-248,320),(0,0,16),356)
    shot_view("detail",(134,-193,102),(-26,-3,16),130)
report()

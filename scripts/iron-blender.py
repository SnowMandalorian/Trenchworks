"""Run with blender --background --factory-startup --disable-autoexec --python ... -- file.stl report.json [--orient new.stl] [--render image.png]."""
import bpy, bmesh, argparse, hashlib, json, sys
from mathutils.bvhtree import BVHTree
from mathutils import Vector
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('source', type=Path)
parser.add_argument('report', type=Path)
parser.add_argument('--orient', type=Path)
parser.add_argument('--render', type=Path)
args = parser.parse_args(sys.argv[sys.argv.index('--')+1:])
if not bpy.app.background or args.source.suffix.lower() != '.stl':
    raise ValueError('Use a background process and an STL file')
for target in (args.report, args.orient, args.render):
    if target and target.exists():
        raise FileExistsError(target)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.stl_import(filepath=str(args.source.resolve()), use_mesh_validate=False)
obj = bpy.context.object
mesh = bmesh.new()
mesh.from_mesh(obj.data)
mesh.faces.ensure_lookup_table()
before = BVHTree.FromBMesh(mesh)
def measure():
    tree = BVHTree.FromBMesh(mesh)
    overlaps = [(a,b) for a,b in tree.overlap(tree) if a<b and
                set(mesh.faces[a].verts).isdisjoint(mesh.faces[b].verts)]
    return dict(faces=len(mesh.faces), volume_mm3=mesh.calc_volume(signed=True),
                boundary_edges=sum(e.is_boundary for e in mesh.edges),
                nonmanifold_edges=sum(not e.is_manifold for e in mesh.edges),
                winding_conflicts=sum(e.is_manifold and not e.is_contiguous for e in mesh.edges),
                intersection_candidates=len(overlaps), sample=overlaps[:10])

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
report = dict(blender=bpy.app.version_string, source=sha(args.source),
              dimensions_mm=list(obj.dimensions), before=measure())
if args.orient:
    if args.orient.suffix.lower() != '.stl' or report['before']['nonmanifold_edges']:
        raise ValueError('Orientation copy requires closed manifold input and new .stl path')
    bmesh.ops.recalc_face_normals(mesh, faces=list(mesh.faces))
    mesh.normal_update()
    report.update(operation='recalc_face_normals', after=measure(),
                  max_vertex_to_source_mm=max(before.find_nearest(v.co)[3] for v in mesh.verts))
    mesh.to_mesh(obj.data)
    bpy.ops.wm.stl_export(filepath=str(args.orient.resolve()),export_selected_objects=True)
    report['output'] = sha(args.orient)
mesh.free()
args.report.write_text(json.dumps(report,indent=2))
if args.render:
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x,scene.render.resolution_y = 1500,1120
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new('Overcast')
    scene.world.color = (.22,.26,.32)
    span = max(obj.dimensions)
    center = sum((obj.matrix_world @ Vector(v) for v in obj.bound_box),Vector()) / 8
    def aim(item):
        item.rotation_euler = (center-item.location).to_track_quat('-Z','Y').to_euler()
    def material(target, color):
        mat = bpy.data.materials.new('Clay')
        mat.use_nodes = True
        mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (*color,1)
        target.data.materials.append(mat)
    material(obj,(.5,.355,.21))
    bpy.ops.mesh.primitive_plane_add(size=span*20,location=(center.x,center.y,center.z-obj.dimensions.z/2-.02))
    material(bpy.context.object,(.022,.036,.044))
    for offset,color,power in [((-1,-.7,1.8),(1,.86,.68),43),((.7,1,.9),(.64,.81,1),26)]:
        bpy.ops.object.light_add(type='AREA',location=center+span*Vector(offset))
        lamp=bpy.context.object
        lamp.data.energy=power*span**2
        lamp.data.color=color
        lamp.data.size=span*.85
        aim(lamp)
    bpy.ops.object.camera_add(location=center+span*Vector((1.6,-1.1,1.35)))
    scene.camera=bpy.context.object
    aim(scene.camera)
    scene.camera.data.type='ORTHO'
    scene.camera.data.ortho_scale=span*1.93
    scene.camera.data.clip_end=span*20
    scene.render.filepath=str(args.render.resolve())
    bpy.ops.render.render(write_still=True)


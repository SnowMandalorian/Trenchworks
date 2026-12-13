"""Blender-only worker. Run via run.py, never as an add-on."""
import json
import hashlib
import sys
import time
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector


def peak_kib():
    if not sys.platform.startswith('linux'):
        return None
    import resource
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss


def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def stl_info(path):
    with path.open('rb') as f:
        header = f.read(84)
    count = int.from_bytes(header[80:84], 'little')
    if count == 0 or path.stat().st_size != 84 + count * 50:
        raise ValueError('Not a complete binary STL')
    facets = np.memmap(path, dtype=[('vectors', '<f4', (4, 3)), ('attr', '<u2')],
                       offset=84, mode='r', shape=(count,))
    low = np.full(3, np.inf)
    high = -low
    for start in range(0, count, 65536):
        v = facets[start:start + 65536]['vectors']
        if not np.isfinite(v).all():
            raise ValueError('Nonfinite STL normal or coordinate')
        low = np.minimum(low, v[:, 1:].min(axis=(0, 1)))
        high = np.maximum(high, v[:, 1:].max(axis=(0, 1)))
    return {'triangles': count, 'bounds': [low.tolist(), high.tolist()]}


def active(obj):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)


def load(path, allow_raw=False):
    meta = stl_info(path)
    if bpy.ops.wm.stl_import(filepath=str(path), use_mesh_validate=False,
                             use_facet_normal=False, use_scene_unit=False,
                             forward_axis='Y', up_axis='Z') != {'FINISHED'}:
        raise RuntimeError('STL import failed')
    obj = bpy.context.object
    if not obj or len(obj.data.polygons) != meta['triangles']:
        if not allow_raw:
            raise ValueError('Importer changed facet count; rejected without repair')
        meta['nativeImportedTriangles'] = len(obj.data.polygons) if obj else 0
        if obj:
            discard(obj)
        return None, meta
    if obj.matrix_world != Matrix.Identity(4):
        raise ValueError('Unexpected importer transform')
    return obj, meta


def audit(obj):
    # Indexed topology. No epsilon weld or binary face-normal trust.
    mesh = obj.data
    mesh.calc_loop_triangles()
    n = len(mesh.loop_triangles)
    if not n:
        raise ValueError('Empty mesh')
    xyz = np.empty((len(mesh.vertices), 3), dtype=np.float32)
    mesh.vertices.foreach_get('co', xyz.ravel())
    if not np.isfinite(xyz).all():
        raise ValueError('Nonfinite mesh')
    indices = np.empty((n, 3), dtype=np.int32)
    mesh.loop_triangles.foreach_get('vertices', indices.ravel())
    return audit_arrays(xyz, indices)


def audit_raw(path):
    # Do not build or feed Blender topology that the native importer discarded.
    # Canonicalize signed zero, then exact-index the original float32 triples.
    xyz = np.memmap(path, dtype=[('n', '<f4', 3), ('v', '<f4', (3, 3)), ('a', '<u2')],
                    mode='r', offset=84)['v'].reshape(-1, 3).copy()
    xyz[xyz == 0] = 0
    packed, inv = np.unique(xyz.view('V12').ravel(), return_inverse=True)
    del xyz
    indices = inv.reshape(-1, 3).astype(np.int32)
    del inv
    return audit_arrays(packed.view('<f4').reshape(-1, 3), indices)


def audit_arrays(xyz, indices):
    n = len(indices)
    low = xyz.min(axis=0).astype(np.float64)
    high = xyz.max(axis=0).astype(np.float64)
    center = (low + high) / 2
    volume = 0.
    flat = 0
    keys = np.empty((n, 3), dtype=np.uint64)
    for start in range(0, n, 65536):
        tri = indices[start:start + 65536]
        a, b, c = (xyz[tri[:, k]] - center for k in range(3))
        cross = np.cross(b-a, c-a)
        flat += int((cross == 0).all(axis=1).sum())
        volume += float(np.einsum('ij,ij->', a, cross)) / 6
        for j in range(3):
            u, v = tri[:, j], tri[:, (j+1) % 3]
            keys[start:start+len(tri), j] = (
                (np.minimum(u, v).astype(np.uint64) << 32)
                | (np.maximum(u, v).astype(np.uint64) << 1) | (u < v))
    del indices
    keys = keys.ravel()
    keys.sort()
    # Every closed, consistently directed edge should have keys 2K and 2K+1.
    same = (keys[1:] >> 1) == (keys[:-1] >> 1)
    prev = np.r_[False, same]
    following = np.r_[same, False]
    boundary = int((~prev & ~following).sum())
    branching = int((~prev[:-1] & same & following[1:]).sum())
    conflicts = int((~prev[:-1] & (keys[:-1] == keys[1:]) & ~following[1:]).sum())
    return dict(triangles=n, vertices=len(xyz), bounds=[low.tolist(), high.tolist()],
                signedMm3=volume, boundaryEdges=boundary, branchingEdges=branching,
                zeroArea=flat, windingConflicts=conflicts, selfIntersectionTest=None,
                edgeVolumePass=(not any((flat, conflicts, boundary, branching)) and volume > 0))


def require_solid(stats):
    if not stats['edgeVolumePass']:
        raise ValueError('Not a closed, positively wound edge candidate: ' + json.dumps(stats))


def vec(value, size=3):
    if not isinstance(value, list) or len(value) != size or any(
            type(x) not in (int, float) for x in value) or not np.isfinite(
                np.asarray(value, dtype=np.float32)).all():
        raise ValueError('Invalid finite vector')
    return Vector(value) if size <= 4 else value


def transform(obj, value):
    if not isinstance(value, list) or len(value) != 4 or value[3] != [0, 0, 0, 1]:
        raise ValueError('Expected affine row-major 4x4')
    m = Matrix([vec(row, 4) for row in value])
    det = m.to_3x3().determinant()
    if not np.isfinite(det) or det == 0:
        raise ValueError('Singular transform')
    obj.data.transform(m)
    if det < 0:
        obj.data.flip_normals()
    obj.data.update()
    bpy.context.view_layer.update()


def discard(obj):
    mesh = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    if not mesh.users:
        bpy.data.meshes.remove(mesh)


def boolean(obj, tool, mode):
    active(obj)
    modifier = obj.modifiers.new('Colossus', 'BOOLEAN')
    modifier.solver = 'EXACT'
    modifier.operation = mode
    modifier.object = tool
    if bpy.ops.object.modifier_apply(modifier=modifier.name) != {'FINISHED'}:
        raise RuntimeError('Boolean failed')
    discard(tool)
    bpy.context.view_layer.update()


def box(lo, hi, pose):
    if any(a >= b for a, b in zip(lo, hi)):
        raise ValueError('Invalid crop bounds')
    bpy.ops.mesh.primitive_cube_add(size=2)
    obj = bpy.context.object
    obj.data.transform(pose @ Matrix.Translation((lo+hi)/2) @
                       Matrix.Diagonal((*((hi-lo)/2), 1)))
    obj.data.update()
    return obj


def cut(obj, point, normal):
    if not normal.length:
        raise ValueError('Zero plane normal')
    span = max((Vector(corner)-point).length for corner in obj.bound_box) * 1.25
    pose = Matrix.Translation(point) @ normal.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    cutter = box(Vector((-span, -span, 0)), Vector((span, span, span)), pose)
    boolean(obj, cutter, 'INTERSECT')


def extract(obj, index):
    if type(index) is not int or index < 0:
        raise ValueError('Expected non-negative shell index')
    active(obj)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    try:
        bpy.ops.mesh.separate(type='LOOSE')
    finally:
        bpy.ops.object.mode_set(mode='OBJECT')
    parts = sorted(bpy.context.selected_objects,
                   key=lambda ob: (-len(ob.data.polygons), tuple(ob.bound_box[0]), ob.name))
    if index >= len(parts):
        raise ValueError('No such component')
    selected = parts[index]
    sizes = [len(part.data.polygons) for part in parts]
    for part in parts:
        if part != selected:
            discard(part)
    active(selected)
    return selected, sizes


def orient(obj):
    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        if any(not e.is_manifold for e in bm.edges):
            raise ValueError('Orientation repair requires closed edges')
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(obj.data)
    finally:
        bm.free()
    obj.data.update()


def render(obj, target):
    # Orthographic clay study. Lighting and camera only, no altered mesh or ground plane.
    active(obj)
    bpy.context.view_layer.update()
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    scene.render.resolution_x = scene.render.resolution_y = 800
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new('Studio')
    scene.world.color = (.05, .07, .09)
    span = max(obj.dimensions)
    center = sum((Vector(x) for x in obj.bound_box), Vector()) / 8
    material = bpy.data.materials.new('Stone')
    material.use_nodes = True
    material.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (
        .51, .43, .34, 1)
    obj.data.materials.append(material)
    for direction, power, tint in [
            ((-.7, -.6, 1.3), 32, (1, .84, .66)), ((.5, 1, .8), 24, (.6, .78, 1))]:
        bpy.ops.object.light_add(type='AREA', location=center+span*Vector(direction))
        light = bpy.context.object
        light.data.energy = power * span**2
        light.data.color = tint
        light.data.size = span * .7
        light.rotation_euler = (center-light.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.ops.object.camera_add(location=center+span*Vector((1.1, -1.55, 1.15)))
    camera = bpy.context.object
    scene.camera = camera
    camera.rotation_euler = (center-camera.location).to_track_quat('-Z', 'Y').to_euler()
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = span * 1.72
    camera.data.clip_start = span / 100
    camera.data.clip_end = span * 10
    scene.render.filepath = str(target)
    bpy.ops.render.render(write_still=True)


FIELDS = dict(transform={'matrix'}, component={'index'}, cut={'point', 'normal'},
              crop={'min', 'max'}, ground=set(), orient=set(),
              union={'toolSha256'}, subtract={'toolSha256'}, intersect={'toolSha256'})


def operation(obj, command, stage, stats):
    name = command['op']
    if name not in FIELDS or command.keys() != FIELDS[name] | {'op'}:
        raise ValueError('Unknown operation or fields: ' + str(name))
    more = {}
    if name == 'transform':
        matrix = command['matrix']
        vec(matrix, 16)
        transform(obj, [matrix[k:k+4] for k in range(0, 16, 4)])
    elif name == 'component':
        obj, more['shellPolygonCounts'] = extract(obj, command['index'])
    elif name == 'orient':
        orient(obj)
    elif name == 'ground':
        obj.data.transform(Matrix.Translation((0, 0, -stats['bounds'][0][2])))
        obj.data.update()
        bpy.context.view_layer.update()
    else:
        require_solid(stats)
        if name == 'cut':
            cut(obj, vec(command['point']), vec(command['normal']))
        elif name == 'crop':
            cutter = box(vec(command['min']), vec(command['max']), Matrix.Identity(4))
            boolean(obj, cutter, 'INTERSECT')
        else:
            tool, _ = load(stage / 'operand.stl')
            more['tool'] = audit(tool)
            require_solid(more['tool'])
            boolean(obj, tool, {'subtract': 'DIFFERENCE', 'union': 'UNION',
                                'intersect': 'INTERSECT'}[name])
    return obj, more


def once(stage):
    recipe = json.loads((stage/'job.json').read_text('utf-8'))
    out = stage/'output'
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.edit.use_global_undo = False
    bpy.context.scene.unit_settings.system = 'NONE'
    started = time.perf_counter()
    allow_raw = recipe.get('inspectOnly') and not (recipe['operations'] or recipe.get('render'))
    obj, meta = load(stage/'source.stl', allow_raw)
    imported = time.perf_counter()
    stats = audit(obj) if obj else audit_raw(stage/'source.stl')
    if stats['bounds'] != meta['bounds']:
        raise ValueError('STL import changed bounds')
    report = dict(version='colossus-blender/1', blender=bpy.app.version_string,
                  preflightAndImportSec=imported-started, initialAuditSec=time.perf_counter()-imported,
                  source=stats, sourceFile=meta, inspectionMode='blender' if obj else 'raw-fallback',
                  recipe=recipe, units='mm', up='Z', steps=[], export=None,
                  printQualified=False, applicationValidatorsRun=False)
    for step in recipe['operations']:
        begin = time.perf_counter()
        obj, extra = operation(obj, step, stage, stats)
        processed = time.perf_counter()
        stats = audit(obj)
        if step['op'] not in ('transform', 'component', 'ground'):
            require_solid(stats)
        report['steps'].append(dict(op=step['op'], processSec=processed-begin,
                                    auditSec=time.perf_counter()-processed,
                                    peakProcessKiB=peak_kib(), mesh=stats, **extra))
    if not recipe.get('inspectOnly'):
        require_solid(stats)
        active(obj)
        path = out/'candidate.stl'
        begin = time.perf_counter()
        if bpy.ops.wm.stl_export(filepath=str(path), export_selected_objects=True,
                                 check_existing=False, apply_modifiers=False,
                                 use_scene_unit=False, forward_axis='Y', up_axis='Z',
                                 ascii_format=False) != {'FINISHED'}:
            raise RuntimeError('STL export failed')
        wrote = time.perf_counter()
        discard(obj)
        obj, _ = load(path)
        final = audit(obj)
        require_solid(final)
        if stats['triangles'] != final['triangles'] or stats['bounds'] != final['bounds']:
            raise ValueError('STL roundtrip changed facet count or bounds')
        sha = digest(path)
        parents = ['sha256-'+recipe['sourceSha256']]
        if (stage/'operand.stl').exists():
            parents.append('sha256-'+digest(stage/'operand.stl'))
        text = json.dumps([report['version'], report['blender'], recipe],
                          separators=(',', ':'), sort_keys=True, ensure_ascii=False)
        ident = json.dumps([sha, parents, text], separators=(',', ':'), ensure_ascii=False)
        report['export'] = dict(sha256=sha, bytes=path.stat().st_size, writeSec=wrote-begin,
                                readbackWithHashSec=time.perf_counter()-wrote, mesh=final,
                                parents=parents, recipeString=text,
                                derivedId='edit-'+hashlib.sha256(ident.encode()).hexdigest())
    if recipe.get('render'):
        begin = time.perf_counter()
        render(obj, out/'preview.png')
        report['renderSec'] = time.perf_counter()-begin
    report['peakProcessKiB'] = peak_kib()
    return report


def main():
    if not bpy.app.background:
        raise RuntimeError('Headless worker only')
    stage_arg, repeats = sys.argv[sys.argv.index('--')+1:]
    stage = Path(stage_arg)
    trials = []
    for i in range(int(repeats)):
        start = time.perf_counter()
        report = once(stage)
        trials.append(dict(seconds=time.perf_counter()-start, peakProcessKiB=peak_kib(),
                           sha256=(report['export'] or {}).get('sha256')))
    report['trials'] = trials
    report['identicalRepeatedExports'] = (len({t['sha256'] for t in trials}) == 1
                                           if len(trials) > 1 and report['export'] else None)
    (stage/'output'/'receipt.json').write_text(json.dumps(report, allow_nan=False, indent=2),
                                                encoding='utf-8')


if __name__ == '__main__':
    main()

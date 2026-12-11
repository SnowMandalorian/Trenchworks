"""Analytic Manifold chassis, no voxelized mating interfaces.
Contract pinned to Trenchworks profile.ts and buildTile.ts as retrieved for 01.1.
Native manifold3d is the release backend. Explicit optional WASM adapter is for
independent development checks using the project's own Manifold JS build.
"""
from pathlib import Path
import math, os, subprocess, tempfile, json
import numpy as np

HALF=60.0; FLOOR=4.0; HALF_OPEN=29.0; BERM=40.0; CHAMFER=.4
SOCKET_DEPTH=2.3; SOCKET_RADIUS=3.15; SOCKET_CENTER_Z=12.; SOCKET_OFFSETS=(-45.,45.)
INTERIOR=55.; SCENE_BOTTOM=2.2; REPLACE_HALF=54.125; REPLACE_BOTTOM=2.5


def socket_outline():
    """Exact 48-segment lower 270° circle + tangent 45° roof, per buildTile.ts."""
    return [(SOCKET_RADIUS*math.cos(math.radians(135+270*i/48)),
             SOCKET_RADIUS*math.sin(math.radians(135+270*i/48))) for i in range(49)]+[(0.,SOCKET_RADIUS*math.sqrt(2))]


def rim_points():
    return [(x,y,z) for z,h in [(0.,59.6),(.4,60.),(40.,60.)] for x in (-h,h) for y in (-h,h)]


def trench_rects(shape):
    if shape=='Straight': return [(-61.,61.,-29.,29.)]
    if shape=='90° Corner': return [(-61.,29.,-29.,29.),(-29.,29.,-29.,61.)]
    if shape=='T-Junction': return [(-61.,61.,-29.,29.),(-29.,29.,-29.,61.)]
    raise ValueError(shape)


def native_chassis(shape):
    import manifold3d as m
    M=m.Manifold
    solid=M.hull_points(rim_points())
    cutters=[M.cube((x1-x0,y1-y0,120.)).translate((x0,y0,4.)) for x0,x1,y0,y1 in trench_rects(shape)]
    # Polygon lies in XY; rotate so its vertical coordinate becomes Z, its
    # extrusion axis points inward (-Y). Translate +0.1 beyond mating face.
    stock=m.CrossSection([np.asarray(socket_outline(),dtype=np.float64)]).extrude(2.4).rotate((90.,0.,0.))
    for q in range(4):
        for u in SOCKET_OFFSETS:
            cutters.append(stock.translate((u,60.1,12.)).rotate((0.,0.,90.*q)))
    result=M.batch_boolean([solid,*cutters],m.OpType.Subtract)
    if result.status()!=m.Error.NoError or result.volume()<=0 or len(result.decompose())!=1:
        raise RuntimeError('analytic chassis failed')
    return result


def _native_mesh(v,f):
    import manifold3d as m
    mesh=m.Mesh(vert_properties=np.ascontiguousarray(v,dtype=np.float32),tri_verts=np.ascontiguousarray(f,dtype=np.uint32))
    solid=m.Manifold(mesh)
    if solid.status()!=m.Error.NoError: raise RuntimeError(f'MC mesh rejected: {solid.status()}')
    return solid


def _mesh_arrays(solid):
    mesh=solid.to_mesh()
    return np.asarray(mesh.vert_properties)[:,:3].copy(),np.asarray(mesh.tri_verts).copy()


def native_combine(shape,v=None,f=None,coupon=False):
    import manifold3d as m
    M=m.Manifold
    base=native_chassis(shape)
    removed=[]
    if coupon:
        # 120 x 12 mm strip reproducing one complete mating edge, including
        # 58 mm opening and both exact sockets; includes the floor below opening.
        result=base ^ M.cube((120.,12.,40.)).translate((-60.,-60.,0.)) if shape=='90° Corner' else base ^ M.cube((12.,120.,40.)).translate((-60.,-60.,0.))
    elif v is None:
        result=base
    else:
        scenic=_native_mesh(v,f)
        interior=M.cube((110.,110.,100.)).translate((-55.,-55.,2.2))
        scenic=scenic ^ interior
        # Replace, not union over uncut base: this preserves recessed chambers.
        cut=M.cube((2*REPLACE_HALF,2*REPLACE_HALF,100.)).translate((-REPLACE_HALF,-REPLACE_HALF,REPLACE_BOTTOM))
        result=(base-cut)+scenic
    if result.status()!=m.Error.NoError: raise RuntimeError(f'final CSG failed: {result.status()}')
    pieces=sorted(result.decompose(),key=lambda s:s.volume(),reverse=True)
    if not pieces or pieces[0].volume()<=0: raise RuntimeError('no positive solid')
    for p in pieces[1:]: removed.append(float(p.volume()))
    # Any significant detached object is a release blocker, not silently discarded.
    if any(x>2.0 for x in removed): raise RuntimeError(f'detached components >2 mm³: {removed}')
    keep=pieces[0].simplify(.001);vv,ff=_mesh_arrays(keep)
    return vv,ff,{'backend':'manifold3d-native','discarded_component_volumes_mm3':removed,'connected_shells':len(keep.decompose())}


def assemble(shape,v=None,f=None,coupon=False):
    """Default native release backend; explicit optional same-library WASM validation."""
    adapter=os.environ.get('GRAVEN_WASM_ADAPTER')
    if not adapter: return native_combine(shape,v,f,coupon)
    with tempfile.TemporaryDirectory() as tmp:
        tmp=Path(tmp)
        if v is not None:
            np.asarray(v,dtype='<f4').tofile(tmp/'vertices.bin')
            np.asarray(f,dtype='<u4').tofile(tmp/'faces.bin')
        cfg={'shape':shape,'rim':rim_points(),'rects':trench_rects(shape),'socket':socket_outline(),'coupon':coupon,'scenic':v is not None,
             'replace_half':REPLACE_HALF,'replace_bottom':REPLACE_BOTTOM}
        (tmp/'config.json').write_text(json.dumps(cfg))
        subprocess.run(['node',adapter,str(tmp)],check=True)
        vv=np.fromfile(tmp/'result-vertices.bin',dtype='<f4').reshape(-1,3)
        ff=np.fromfile(tmp/'result-faces.bin',dtype='<u4').reshape(-1,3)
        return vv,ff,json.loads((tmp/'result.json').read_text())

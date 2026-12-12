"""Continuous geometric release checks. All dimensions mm; no sampled-width pass.
Mating references must be the official checkout's example STLs, not synthetic proxies.
"""
import hashlib, math
from pathlib import Path
import numpy as np
from shapely.geometry import Polygon, box, Point, LineString
from shapely.ops import unary_union, polygonize_full
from chassis import socket_outline

TOL_AREA=2e-4 # mm²; numerical allowance for float32 quantization only
PORTS={'Straight':(0,1),'90° Corner':(0,3),'T-Junction':(0,1,3)} # W,E,S,N

def sha256(path):return hashlib.sha256(Path(path).read_bytes()).hexdigest()

def triangles(path):
    from verify_and_render import read_binary_stl
    _,a,b,c=read_binary_stl(path);return np.stack((a,b,c),axis=1).astype(np.float64)

def planar_face(t,edge,depth=0):
    axis=0 if edge<2 else 1;sign=-1 if edge%2==0 else 1
    plane=sign*(60-depth);v=t[np.all(np.abs(t[:,:,axis]-plane)<1e-5,axis=1)]
    uv=v[:,:,[1-axis,2]]
    polys=[Polygon(p) for p in uv];return unary_union([p for p in polys if p.is_valid and p.area>0])

def expected_face(opening):
    g=box(-60,.4,60,40)
    if opening:g=g.difference(box(-29,4,29,40))
    for u in (-45,45):g=g.difference(Polygon([(u+x,12+y) for x,y in socket_outline()]))
    return g

def cap_expected():return unary_union([Polygon([(u+x,12+y) for x,y in socket_outline()]) for u in (-45,45)])

def reference_faces(repo):
    paths=[Path(repo)/'examples'/n for n in ('Straight-duckboards.stl','Corner-rotated-90.stl')]
    result={True:[],False:[]};hashes={}
    for p in paths:
        t=triangles(p);hashes[p.name]=sha256(p)
        for e in range(4):
            g=planar_face(t,e).intersection(box(-60,.4,60,100))
            is_open=not g.covers(Point(0,20))
            result[is_open].append((p.name,e,g))
    if not all(result.values()):raise ValueError('reference mating classes missing')
    return result,hashes

def mating_checks(t,shape,repo):
    refs,hashes=reference_faces(repo);faces=[];caps=[]
    for e in range(4):
        op=e in PORTS[shape];g=planar_face(t,e).intersection(box(-60,.4,60,100));expected=expected_face(op)
        areas=[{'reference':name,'edge':i,'difference_mm2':float(g.symmetric_difference(ref).area)} for name,i,ref in refs[op]]
        cap=planar_face(t,e,2.3).intersection(box(-50,7,-40,18).union(box(40,7,50,18)))
        cap_error=float(cap.symmetric_difference(cap_expected()).area)
        faces.append({'edge':e,'opening_mm':58.0 if op else 0.0,'analytic_difference_mm2':float(g.symmetric_difference(expected).area),'references':areas})
        caps.append({'edge':e,'depth_mm':2.3,'diameter_mm':6.3,'cap_difference_mm2':cap_error})
    ok=all(x['analytic_difference_mm2']<=TOL_AREA and all(y['difference_mm2']<=TOL_AREA for y in x['references']) for x in faces) and all(x['cap_difference_mm2']<=TOL_AREA for x in caps)
    return {'mating_faces':faces,'socket_caps':caps,'reference_sha256':hashes,'mating_socket_pass':ok}

def section_polygons(t,z):
    # Intersect each triangle with a generic plane, build closed linework.
    lines=[]
    cand=t[(t[:,:,2].min(1)<z)&(t[:,:,2].max(1)>z)]
    for a in cand:
        p=[]
        for i,j in ((0,1),(1,2),(2,0)):
            x,y=a[i],a[j]
            if (x[2]<z)!=(y[2]<z):p.append(x[:2]+(y[:2]-x[:2])*((z-x[2])/(y[2]-x[2])))
        if len(p)==2 and np.linalg.norm(p[0]-p[1])>1e-10:lines.append(LineString(np.round(p,7)))
    # Polygonize faces, select solid by odd/even crossing of the closed rings.
    # polygonize may emit both an outer polygon with a hole and the hole polygon.
    polys,cuts,dangles,invalid=polygonize_full(unary_union(lines))
    if not cuts.is_empty or not dangles.is_empty or not invalid.is_empty:
        raise ValueError(f"section at Z={z} does not form closed polygonal rings")
    ps=list(polys.geoms)
    rings=[Polygon(p.exterior) for p in ps]
    selected=[p for p in ps if sum(r.covers(p.representative_point()) for r in rings)%2==1]
    return unary_union(selected)

def clip_z(p,z,keep_above):
    q=[]
    for a,b in zip(p,np.roll(p,-1,axis=0)):
        ia=(a[2]>=z) if keep_above else (a[2]<=z);ib=(b[2]>=z) if keep_above else (b[2]<=z)
        if ia:q.append(a)
        if ia!=ib:q.append(a+(b-a)*(z-a[2])/(b[2]-a[2]))
    return np.asarray(q)

def obstacle_projection(t,zlo,zhi):
    sel=t[(t[:,:,2].max(1)>=zlo)&(t[:,:,2].min(1)<=zhi)]
    polygons=[]
    for tri in sel:
        p=clip_z(tri,zlo,True)
        if len(p)<3:continue
        p=clip_z(p,zhi,False)
        if len(p)<3:continue
        a=Polygon(p[:,:2]);
        if a.is_valid and a.area>1e-12:polygons.append(a)
    # Surface swept projection plus lower solid section captures the complete
    # solid intersection with the slab, including vertical-sided objects.
    return unary_union([section_polygons(t,zlo),*polygons])

def corridor(shape):
    if shape=='Straight':return box(-78,-29,78,29)
    if shape=='90° Corner':return box(-78,-29,29,29).union(box(-29,-29,29,78))
    return box(-78,-29,78,29).union(box(-29,-29,29,78))

PORT_POINTS=[(-60,0),(60,0),(0,-60),(0,60)]

def swept_disk(t,shape,diameter=32.,zlo=6.21,zhi=8.21):
    # Conservative 2-mm base envelope above nominal duckboard tops. A separate
    # tall-envelope check is reported, not confused with a base-only check.
    # Inflate the polygonal approximation of circular offsets so it encloses
    # the mathematically exact disk (quad_segs=64).
    radius=diameter/2/math.cos(math.pi/(4*64));domain=corridor(shape)
    obstacle=obstacle_projection(t,zlo,zhi)
    allowed=domain.buffer(-radius,quad_segs=64).difference(obstacle.buffer(radius,quad_segs=64))
    comps=[allowed] if allowed.geom_type=='Polygon' else list(getattr(allowed,'geoms',[]))
    pts=[Point(*PORT_POINTS[i]) for i in PORTS[shape]]
    ok=any(all(p.covers(pt) for pt in pts) for p in comps if not p.is_empty)
    return {'diameter_mm':diameter,'z_slab_mm':[zlo,zhi],'continuous_path':bool(ok),'free_center_area_mm2':float(allowed.area)}

def release_geometry(t,shape,repo,asset_id):
    a=mating_checks(t,shape,repo)
    base=swept_disk(t,shape,33. if asset_id=='neon-gb-02' else 32.)
    a['swept_base']=base
    # The slab at 1.6 mm must be completely solid across the 120mm footprint.
    floor=section_polygons(t,1.60001)
    a['solid_floor_section_missing_mm2']=float(box(-60,-60,60,60).difference(floor).area)
    a['floor_section_pass']=a['solid_floor_section_missing_mm2']<=TOL_AREA
    if asset_id=='neon-gb-05':
        # Confirm 32-mm disk on the deck, and measure clearance separately.
        obs=obstacle_projection(t,58.25,60.25);p=Point(34.5,-34.5);d=float(obs.distance(p))
        a['turret_deck_diameter_mm']=2*d;a['turret_deck_pass']=not obs.covers(p) and d>=16.5-1e-4
    lo=t.min(axis=(0,1));hi=t.max(axis=(0,1))
    a['dimensions_pass']=bool(np.allclose(lo,[-60,-60,0],atol=1e-5,rtol=0) and np.allclose(hi[:2],[60,60],atol=1e-5,rtol=0))
    # Compare continuous planar sections at the interior edge of the protected
    # collar, just outside its allowed SDF domain. Exact outer mating sections
    # and socket back caps are checked above. This is a section test, not a
    # proof of all points between the sections.
    collar_errors=[]
    for edge in range(4):
        axis=0 if edge<2 else 1;sgn=-1 if edge%2==0 else 1
        q=t[:,:,[1-axis,2,axis]]
        for depth in (2.4,4.99):
            g=section_polygons(q,sgn*(60-depth))
            nominal=Polygon([(-59.6,0),(59.6,0),(60,.4),(60,40),(-60,40),(-60,.4)])
            if edge in PORTS[shape]:nominal=nominal.difference(box(-29,4,29,40))
            collar_errors.append(float(g.symmetric_difference(nominal).area))
    a['collar_section_max_difference_mm2']=max(collar_errors)
    a['collar_section_pass']=max(collar_errors)<=TOL_AREA
    a['release_geometry_pass']=bool(a['mating_socket_pass'] and base['continuous_path'] and a['floor_section_pass'] and a['dimensions_pass'] and a['collar_section_pass'] and a.get('turret_deck_pass',True))
    return a

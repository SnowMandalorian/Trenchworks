"""Compare complete tile mating faces against actual production Straight export."""
import json
from pathlib import Path
import numpy as np
import trimesh
from shapely import union_all
from shapely.geometry import Polygon
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'qualification/tiles'
def face(m,axis,sign,offset=60):
    t=m.triangles
    p=t[np.all(np.isclose(t[:,:,axis],sign*offset,rtol=0,atol=1e-5),axis=1)]
    return union_all([Polygon(v) for v in np.delete(p,axis,axis=2)])
ref=trimesh.load_mesh(OUT/'reference-straight.stl')
records=[]
for p in sorted((ROOT/'examples/siege-lines-tiles/stl').glob('*.stl')):
    m=trimesh.load_mesh(p)
    diffs={f'{a}:{s}':float(face(m,a,s).symmetric_difference(face(ref,a,s)).area) for a in (0,1) for s in (-1,1)}
    caps={f'{a}:{s}':float(face(m,a,s,57.7).symmetric_difference(face(ref,a,s,57.7)).area) for a in (0,1) for s in (-1,1)}
    records.append(dict(id=p.stem,edge_difference_mm2=diffs,socket_cap_difference_mm2=caps,pass_gate=max([*diffs.values(),*caps.values()])<.001))
(OUT/'actual-mating.json').write_text(json.dumps(records,indent=2))
print(json.dumps(records,indent=2))
assert len(records)==4 and all(x['pass_gate'] for x in records)

"""QA only. Reopen workflow artifacts in a separate CGAL process."""
from pathlib import Path
import json, os, tempfile, hashlib
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from CGAL.CGAL_Polyhedron_3 import Polyhedron_3
import CGAL.CGAL_Polygon_mesh_processing as pmp

src,out=[Path(os.environ[k]) for k in ('TERRAIN_DIR','REPORT_DIR')]
report={}
def audit(path,expected):
    t=np.fromfile(path,dtype='3f4,(3,3)f4,u2',offset=84)['f1'].astype(float)
    assert np.isfinite(t).all()
    v,ix=np.unique(t.reshape(-1,3),axis=0,return_inverse=True)
    ix=ix.reshape(-1,3)
    with tempfile.TemporaryDirectory() as tmp:
        off=Path(tmp)/'audit.off'
        with off.open('w') as stream:
            print('OFF',len(v),len(t),0,file=stream)
            np.savetxt(stream,v,fmt='%.17g')
            np.savetxt(stream,ix,fmt='3 %d %d %d')
        m=Polyhedron_3(str(off))
    assert m.is_valid() and m.is_closed() and m.size_of_facets()==len(t)
    pairs=[]
    pmp.self_intersections(m,pairs)
    assert len(pairs)==expected,(path,len(pairs))
    rows=ix.ravel()
    graph=coo_matrix((np.ones(len(rows)),(rows,np.roll(ix,1,axis=1).ravel())),shape=(len(v),len(v)))
    count,labels=connected_components(graph,directed=False)
    shells=[t[labels[ix[:,0]]==i] for i in range(count)]
    volumes=[float(np.einsum('ij,ij->',s[:,0],np.cross(s[:,1],s[:,2]))/6) for s in shells]
    assert sum(v>0 for v in volumes)==1
    # Independent half-ray parity, rejecting hits on edges or vertices.
    for i,s in enumerate(shells):
        if volumes[i]>0:continue
        for j,other in enumerate(shells):
            if i==j:continue
            a,b,c=other.transpose(1,0,2)
            d=np.array([1.,.717213,.321469])
            h=np.cross(d,c-a)
            dot=lambda u,w:np.einsum('ij,ij->i',u,w)
            det=dot(b-a,h)
            pos=s[0,0]-a
            q=np.cross(pos,b-a)
            with np.errstate(divide='ignore',invalid='ignore'):
                u=dot(pos,h)/det
                w=(q@d)/det
                dist=dot(c-a,q)/det
            inside=(u>=0)&(w>=0)&(u+w<=1)&(dist>0)
            assert np.all(np.minimum.reduce([u,w,1-u-w])[inside]>1e-10)
            assert inside.sum()%2==int(volumes[j]>0)
    report[path.name]=dict(faces=len(t),closed=True,intersections=len(pairs),volumes=volumes,
        sha256=hashlib.sha256(path.read_bytes()).hexdigest(),size=np.ptp(t,axis=(0,1)).tolist())
    return t

def keys(t):
    # First lexicographical vertex, preserving the orientation.
    first=np.lexsort(t.transpose(2,0,1)[::-1],axis=1)[:,0]
    data=t[np.arange(len(t))[:,None],(first[:,None]+np.arange(3))%3].astype('<f4')
    data[data==0]=0
    return set(map(bytes,data.reshape(-1,9).view('V36').ravel()))

fixed=[]
for name,prefix,n in [('Lookout','02',283),('Dugout','04',11)]:
    t=audit(src/(prefix+' - '+name+'.stl'),n)
    path=out/(name+'-fixed.stl')
    repaired=audit(path,0)
    delta=np.linalg.norm(repaired-t,axis=2)
    report[path.name].update(max_mm=float(delta.max()),faces_unchanged=int((delta.max(1)==0).sum()))
    assert delta.max()<=.15
    fixed.append(repaired)
joined=audit(out/'joined.stl',0)
fixed[1][:,:,0]+=149.8
fixed[1]=fixed[1].astype('f4').astype(float)
faces=keys(joined)
for i,t in enumerate(fixed):
    other=fixed[1-i]
    protected=((t.max(1)<other.min((0,1)))|(t.min(1)>other.max((0,1)))).any(1)
    assert keys(t[protected])<=faces
    report['joined.stl']['protected_'+str(i)]=int(protected.sum())
assert len(report['joined.stl']['volumes'])==3
print(json.dumps(report,indent=2))
(out/'audit.json').write_text(json.dumps(report,indent=2))

"""Original broken duckboards, support-free relief redesign. Z-up millimetres.
A continuous top surface over a closed, irregular flat-bottomed pad avoids undercuts.
The original Wave 01 meshes are retained separately. No geometry guard is changed.
"""
from pathlib import Path
import argparse, hashlib, importlib.util, json, math
import numpy as np
import trimesh

def smooth(t):
    t=np.clip(t,0,1);return t*t*(3-2*t)
def band(v,c,w,blend):return smooth((w/2-np.abs(v-c))/blend)
def make(nozzle):
    fine=nozzle==.2; w,d,h=27.34,(18.243574894600567 if fine else 18.23606055803461),3.7936
    pitch=.17 if fine else .23; edge=.24 if fine else .36
    nx,ny=math.ceil(w/pitch)+1,math.ceil(d/pitch)+1
    x,y=np.meshgrid(np.linspace(-w/2,w/2,nx),np.linspace(-d/2,d/2,ny),indexing='ij')
    u=x/(w/2);v=y/(d/2)
    # Mud pad with softly clipped corners and subtly torn, nonrectangular rim.
    X=x*(1-.09*np.abs(v)**6)*(1-.018*(1+np.cos(2.2*y+.9))*np.abs(u)**5)
    Y=y*(1-.12*np.abs(u)**8)*(1-.027*(1+np.sin(2*x))*np.abs(v)**5)
    X=(X-(X.max()+X.min())/2)*w/(X.max()-X.min());Y=(Y-(Y.max()+Y.min())/2)*d/(Y.max()-Y.min())
    mud=.86+.17*np.sin(1.7*X+.55*Y)*np.sin(1.2*Y-.4*X)+.09*np.cos(3.6*X+2.8*Y)
    z=mud.copy()
    for side in [-1,1]:
        rail=band(Y,side*5.7,2.5,edge)*band(X,0,25.5,edge)
        z=np.maximum(z,mud+rail*(.78+.13*np.cos(1.4*X+side)))
    for i,(cx,L) in enumerate(zip(np.linspace(-11.15,11.15,7),[16.8,17,14.5,11.7,16.6,13.2,16.5])):
        phase=i*2.13; center=-(16.8-L)/2
        local=X-cx+.16*np.sin(.6*Y+phase)+.08*np.cos(1.8*Y+phase)
        along=Y-center
        end=L/2-(.9+.65*np.sin(3.2*local+phase)+.24*np.sin(7*local))*(i in [2,3,5])
        mask=band(local,0,2.88,edge)*smooth((along+L/2)/edge)*smooth((end-along)/edge)
        grain=.20*np.exp(-((local-.52-.14*np.sin(.5*Y+phase))/(.20 if fine else .38))**2)
        grain+=.17*np.exp(-((local+.62-.12*np.cos(.5*Y+phase))/(.20 if fine else .36))**2)
        if fine:grain+=.08*np.exp(-((local-.05-.06*np.sin(1.1*Y))/(.17))**2)
        nails=sum(.29*np.exp(-((local)/(.32 if fine else .46))**2-((Y-s*5.7)/(.33 if fine else .48))**2) for s in [-1,1])
        split=.38*np.exp(-((local-.28-.18*np.sin(.8*Y))/(.23 if fine else .36))**2)*smooth((along-L/2+3.4)/1.6) if i in [2,3,5] else 0
        top=2.9+.15*np.cos(.7*Y+phase)+.08*np.sin(.5*Y+phase)-grain-nails-split
        z=np.maximum(z,mud+mask*(top-mud))
    # A dislodged fragment crossing the original plank direction, broken at one end.
    co,si=np.cos(.16),np.sin(.16);a=(X-4.0)*co+(Y+3.5)*si;b=-(X-4.0)*si+(Y+3.5)*co
    fragment=band(b,0,2.5,edge)*smooth((a+4.8)/edge)*smooth((4.2-.45*np.sin(5*b)-a)/edge)
    z=np.maximum(z,mud+fragment*(3.62+.10*np.cos(1.1*a)-.17*np.exp(-((b-.4-.1*np.sin(a))/.37)**2)-mud))
    z*=h/z.max()
    # Grid top, matching vertical perimeter and flat base fan. No down-facing top facets.
    vertices=np.stack([X,Y,z],axis=-1).reshape(-1,3)
    ii,jj=np.meshgrid(np.arange(nx-1),np.arange(ny-1),indexing='ij');q=(ii*ny+jj).ravel()
    faces=np.concatenate([np.stack([q,q+ny,q+1],axis=1),np.stack([q+1,q+ny,q+ny+1],axis=1)]).tolist()
    ring=[i*ny for i in range(nx)]+[(nx-1)*ny+j for j in range(1,ny)]+[i*ny+ny-1 for i in range(nx-2,-1,-1)]+[j for j in range(ny-2,0,-1)]
    n=len(vertices);bottom=vertices[ring].copy();bottom[:,2]=0;vertices=np.concatenate([vertices,bottom,[[0,0,0]]]);center=len(vertices)-1
    for k,a in enumerate(ring):
        j=(k+1)%len(ring);b=ring[j];p=n+k;q=n+j
        faces.extend([[p,q,b],[p,b,a],[center,q,p]])
    mesh=trimesh.Trimesh(vertices.astype(np.float32),np.asarray(faces),process=False)
    assert mesh.is_watertight and mesh.is_winding_consistent and mesh.volume>0
    return mesh

def main():
    p=argparse.ArgumentParser();p.add_argument('--output',type=Path,default=Path(__file__).resolve().parents[1]/'examples/siege-lines-corrections/generated');p.add_argument('--renderer',type=Path,default=Path(__file__).resolve().parents[1]/'examples/siege-lines-tiles/source/render.py');a=p.parse_args();root=a.output;root.mkdir(parents=True,exist_ok=True)
    spec=importlib.util.spec_from_file_location('tile_render',a.renderer);renderer=importlib.util.module_from_spec(spec);spec.loader.exec_module(renderer)
    rows=[];report=[]
    for nozzle,old in [(0.4,70232),(0.2,87108)]:
        id='sl-duckboards-relief-'+('02' if nozzle==.2 else '04');m=make(nozzle);path=root/(id+'.stl');m.export(path);m=trimesh.load_mesh(path,process=True)
        bad=(m.face_normals[:,2]<-math.sqrt(.5)-.0002)&np.any(m.triangles[:,:,2]>.0001,axis=1)
        assert m.is_watertight and m.is_winding_consistent and len(m.split(only_watertight=False))==1 and m.volume>0 and not bad.any() and m.area_faces.min()>0 and len(m.faces)<180000 and m.bounds[0,2]==0
        sha=hashlib.sha256(path.read_bytes()).hexdigest();thumb=id+'.png';renderer.render([renderer.actor(path)],root/thumb,(0,0,1.8),16,view=(.55,-1.2,1.9),size=(1000,760))
        renderer.render([renderer.actor(path)],root/(id+'-reverse.png'),(0,0,1.8),16,view=(-.55,1.2,1.9),size=(1000,760))
        rows.append(dict(id=id,name='Broken Duckboards / earth-backed relief',category='construction',keywords=['duckboards','timber','broken','relief'],zones=['TRENCH_FLOOR'],mm=27.34,nozzle=nozzle,file=path.name,sha256=sha,thumbnail=thumb,triangles=len(m.faces),steepDownwardFaces=0))
        report.append(dict(id=id,sha256=sha,dimensions_mm=m.extents.tolist(),triangles=len(m.faces),original_triangles=old,triangle_reduction_pct=100*(1-len(m.faces)/old),volume_mm3=float(m.volume),watertight=True,winding=True,components=1,strict_downward_faces=0))
    (root/'catalog.json').write_text(json.dumps(rows,indent=2));(root/'mesh-screening.json').write_text(json.dumps(report,indent=2));print(json.dumps(report,indent=2))
if __name__=='__main__':main()

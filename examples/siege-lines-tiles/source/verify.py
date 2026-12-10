"""Verify delivered meshes after float32 STL round-trip, including mating faces."""
from generate import *
from shapely import union_all
from shapely.geometry import Polygon

def face_poly(m,axis,sign):
 t=m.triangles;plane=t[np.all(np.isclose(t[:,:,axis],sign*60,atol=1e-6),axis=1)];q=np.delete(plane,axis,axis=2);return union_all([Polygon(v) for v in q])
def main():
 records=[];expected=[('sl-tile-timber','The Sapper’s Line','timber',11,3.4147601443880586),('sl-tile-iron','The Iron Drain','iron',24,2.7462280280475673),('sl-tile-breach','Shellfall Passage','breach',37,3.375565768944621),('sl-tile-dugout','The Dugout Watch','dugout',49,3.4039162175708597)]
 ref_x=Polygon([(-60,.4),(60,.4),(60,40),(29,40),(29,4),(-29,4),(-29,40),(-60,40)],[socket(u) for u in [-45,45]])
 ref_y=Polygon([(-60,.4),(60,.4),(60,40),(-60,40)],[socket(u) for u in [-45,45]])
 for id,name,kind,seed,f in expected:
  path=ROOT/'stl'/f'{id}.stl';m=trimesh.load_mesh(path,process=True);points=m.vertices; floor=points[(np.abs(points[:,0])<55)&(np.abs(points[:,1])<29)&(points[:,2]>0)&(points[:,2]<9)];f=float(floor[:,2].min());assert f>=1.6;v=check(m,path,f)
  errs={}
  for axis,reference in [(0,ref_x),(1,ref_y)]:
   for sign in [-1,1]:
    actual=face_poly(m,axis,sign);err=actual.symmetric_difference(reference).area;errs[f'{axis}:{sign}']=err;assert err<.001,err
  # The four edge socket tools are 2.3 mm deep, with 50 outline vertices each.
  for axis in [0,1]:
   for sign in [-1,1]:
    t=m.triangles;plane=t[np.all(np.isclose(t[:,:,axis],sign*57.7,atol=1e-5),axis=1)];q=np.delete(plane,axis,axis=2);actual=union_all([Polygon(a) for a in q]);target=union_all([Polygon(socket(u)) for u in [-45,45]]);assert actual.symmetric_difference(target).area<.001
  # With walls set inward and no floor props, a minimum clear horizontal corridor is guaranteed.
  points=m.vertices;wall=points[(points[:,2]>9)&(points[:,2]<39)&(np.abs(points[:,1])<=29)&(np.abs(points[:,0])<55)];half=float(np.min(np.abs(wall[:,1])));assert half>16
  raw=trimesh.load_mesh(path,process=False);_,inv=np.unique(raw.vertices.astype(np.float32),axis=0,return_inverse=True);faces=inv[raw.faces];edges=np.concatenate([faces[:,[0,1]],faces[:,[1,2]],faces[:,[2,0]]]);_,ix,c=np.unique(np.sort(edges,axis=1),axis=0,return_inverse=True,return_counts=True);assert np.all(c==2) and np.all(np.bincount(ix,weights=np.where(edges[:,0]<edges[:,1],1,-1))==0)
  v.update(exact_float32_edge_winding=True,edge_face_symmetric_difference_mm2=errs,socket_back_caps_pass=True,conservative_wall_clearance_z9_to_39_mm=2*half,minimum_floor_mm=f,minimum_floor_basis='interior trench floor vertices from float32 STL')
  records.append(dict(id=id,name=name,shape='Straight',seed=seed,kind=kind,footprint_mm=[120,120],nominal_floor_mm=4,opening_mm=58,wall_height_mm=36,profile='0.4mm-oriented; 0.2mm untested',stl='stl/'+path.name,preview='previews/'+id+'.png',validation=v));print(id,'PASS',2*half,errs,flush=True)
 (ROOT/'manifest.json').write_text(json.dumps(records,indent=2));(ROOT/'validation'/'results.json').write_text(json.dumps([{'id':r['id'],**r['validation']} for r in records],indent=2))
if __name__=='__main__':main()

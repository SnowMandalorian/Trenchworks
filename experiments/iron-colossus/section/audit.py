"""Independent offline float32 STL audit for exported experimental sections; no geometry kernel.
Usage: python audit.py OUTPUT_FOLDER [--write NEW_JSON]. Requires numpy.
Counts topology failures even when the strict validator stopped at the first overhang.
"""
import argparse, hashlib, json, math, pathlib, struct
import numpy as np

def load(path):
    data=path.read_bytes()
    if len(data)<84: raise ValueError("missing header")
    n=struct.unpack_from("<I",data,80)[0]
    if n<1 or len(data)!=84+50*n: raise ValueError("invalid facet table")
    a=np.ndarray((n,3,3),dtype="<f4",buffer=data,offset=96,strides=(50,12,4)).astype("float64")
    if not np.isfinite(a).all(): raise ValueError("nonfinite")
    return data,a

def inspect(a):
    xyz,ix=np.unique(a.reshape(-1,3),axis=0,return_inverse=True)
    faces=ix.reshape(-1,3);edges=np.concatenate([faces[:,[0,1]],faces[:,[1,2]],faces[:,[2,0]]])
    lo=edges.min(axis=1).astype('int64');hi=edges.max(axis=1).astype('int64')
    keys=lo*len(xyz)+hi
    _,inv,cnt=np.unique(keys,return_inverse=True,return_counts=True)
    winding=np.bincount(inv.ravel(),weights=np.where(edges[:,0]<edges[:,1],1.,-1.))
    norm=np.cross(a[:,1]-a[:,0],a[:,2]-a[:,0]);area2=np.linalg.norm(norm,axis=1)
    over=(norm[:,2]/np.where(area2==0,1,area2)<-math.sqrt(.5)-.0002)&(np.max(a[:,:,2],axis=1)>.0001)
    return dict(facets=len(a),openEdges=int(np.sum(cnt==1)),highIncidenceEdges=int(np.sum(cnt>2)),sameDirectionPairs=int(np.sum((cnt==2)&(winding!=0))),degenerateFaces=int(np.sum(area2==0)),overhangFaces=int(np.sum(over)),
                signedVolumeMm3=float(np.sum(np.einsum('ij,ij->i',a[:,0],np.cross(a[:,1],a[:,2])))/6),
                minMm=xyz.min(axis=0).tolist(),maxMm=xyz.max(axis=0).tolist())

def audit(directory):
    assert directory.is_dir()
    r=json.loads((directory/'report.json').read_text());parts=[];world=[];invalid=[]
    for p in r['parts']:
        leaf=p['filename']
        if pathlib.PurePath(leaf).name!=leaf or '/' in leaf or '\\' in leaf:raise ValueError('invalid report filename')
        data,a=load(directory/leaf);g=inspect(a)
        checks={'sha':hashlib.sha256(data).hexdigest()==p['sha256'],'bytes':len(data)==p['bytes'],'facets':len(a)==p['facets'],
                'closedOrientedNondegenerate':sum(g[k] for k in ('openEdges','highIncidenceEdges','sameDirectionPairs','degenerateFaces'))==0,
                'positiveVolume':g['signedVolumeMm3']>0,
                'grounded':abs(g['minMm'][2])<1e-4,'envelope':bool(np.all(np.array(g['maxMm'])-g['minMm']<=np.array(r['usableMm'])+1e-4)),
                'volumeAgreement':abs(g['signedVolumeMm3']-p['volumeMm3'])<max(1e-3,1e-5*abs(p['volumeMm3']))}
        if p['strict']:checks['strictOverhang']=g['overhangFaces']==0
        invalid.extend(f"{leaf}: {k}" for k,v in checks.items() if not v)
        parts.append(dict(filename=leaf,strict=p['strict'],checks=checks,**g))
        world.append(a+np.array(p['plateToWorldMm']))
    # Compare signed cap-area measures after inverse plate translations. Both sides should
    # supply the same area. Counts all planar faces at a seam, and is not a shape-equality proof.
    seams=[]
    for k,planes in enumerate(r['seamPlanes']):
        for t in planes:
            pair=[0.,0.];ext=[-float('inf'),float('inf')]
            for a in world:
                cp=a[np.all(np.abs(a[:,:,k]-t)<1e-4,axis=1)]
                if not len(cp):continue
                normals=np.cross(cp[:,1]-cp[:,0],cp[:,2]-cp[:,0])[:,k]
                for side,mask in enumerate([normals>0,normals<0]):
                    if mask.any():
                        pair[side]+=abs(normals[mask].sum()/2)
                        pts=cp[mask,:,k];ext[side]=max(ext[side],float(pts.max())) if side==0 else min(ext[side],float(pts.min()))
            gap=ext[1]-ext[0] if all(map(math.isfinite,ext)) else None
            delta=abs(pair[0]-pair[1]);balanced=delta<=max(1e-4,1e-5*max(pair)) and (gap is None or abs(gap)<=1e-4)
            if not balanced:invalid.append(f'world seam {k}:{t}')
            seams.append(dict(axis=k,worldMm=t,capAreasMm2=pair,gapMm=gap,balanced=bool(balanced)))
    return dict(format='colossus-serialization-audit/1',sourceSha256=r['recipe']['sourceSha256'],parts=parts,seams=seams,invalid=invalid,passed=not invalid,physicalPrintVerified=False)

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('directory',type=pathlib.Path);ap.add_argument('--write',type=pathlib.Path);args=ap.parse_args()
    a=audit(args.directory);text=json.dumps(a,indent=2,allow_nan=False)+'\n'
    if args.write:
        with args.write.open('x') as f:f.write(text)
    else:print(text)
    raise SystemExit(0 if a['passed'] else 1)

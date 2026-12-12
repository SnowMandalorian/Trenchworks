"""Compare serialized binary STLs over the retained region, not the new cut cap. Requires NumPy and SciPy."""
import argparse, hashlib, json, math, pathlib, struct, sys
import numpy as np
from scipy.spatial import cKDTree

P=pathlib.Path
STL=np.dtype([("normal","<f4",3),("v","<f4",(3,3)),("attr","<u2")])
def digest(path):
    h=hashlib.sha256()
    with path.open("rb") as s:
        for b in iter(lambda:s.read(1<<20),b""): h.update(b)
    return h.hexdigest()

def halfspace(t, axis, sign, at):
    """Keep sign*(coordinate-at)>=0. Split actual crossing faces; do not just filter centers."""
    if not len(t): return t
    d=sign*(t[:,:,axis]-at); kept=d>=0; counts=kept.sum(1)
    chunks=[t[counts==3]]
    for n in (1,2):
        rows=t[counts==n]; mask=kept[counts==n]
        if not len(rows): continue
        # Lone inside (or outside) vertex first, then the other two in original winding.
        i=np.argmax(mask if n==1 else ~mask,axis=1); r=np.arange(len(rows))
        a,b,c=rows[r,i],rows[r,(i+1)%3],rows[r,(i+2)%3]
        def meet(q):
            return a+((at-a[:,axis])/(q[:,axis]-a[:,axis]))[:,None]*(q-a)
        ab,ac=meet(b),meet(c)
        if n==1: chunks.append(np.stack((a,ab,ac),axis=1))
        else: chunks.extend((np.stack((ab,b,c),axis=1),np.stack((ab,c,ac),axis=1)))
    return np.concatenate(chunks)

def area(t):
    return .5*np.linalg.norm(np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]),axis=1)

def batches(path, offset, planes):
    with path.open("rb") as f:
        h=f.read(84)
        if len(h)!=84: raise ValueError("short binary STL")
        count,=struct.unpack_from("<I",h,80)
        if not count or path.stat().st_size!=84+count*50: raise ValueError("invalid STL length")
        for lo in range(0,count,32768):
            bank=np.fromfile(f,dtype=STL,count=min(count-lo,32768))
            t=bank["v"].astype(np.float64)+offset
            if not np.isfinite(t).all(): raise ValueError("nonfinite vertices")
            for plane in planes: t=halfspace(t,*plane)
            a=area(t); positive=a>0
            if positive.any(): yield t[positive], a[positive]

def prepare(path,offset,planes,n,seed):
    total=math.fsum(float(a.sum()) for _,a in batches(path,offset,planes))
    if not total>0: raise ValueError("no positive retained-region surface: cannot compare")
    rng=np.random.default_rng(seed); marks=np.sort(rng.random(n)*total)
    uv=rng.random((n,2)); flip=uv.sum(1)>1; uv[flip]=1-uv[flip]
    pts=np.empty((n,3)); i=0; start=0.
    for t,a in batches(path,offset,planes):
        cum=np.cumsum(a); end=start+cum[-1]; j=np.searchsorted(marks,end,side="left")
        if i<j:
            tri=t[np.searchsorted(cum, marks[i:j]-start, side="right")]
            pts[i:j]=tri[:,0]+uv[i:j,0,None]*(tri[:,1]-tri[:,0])+uv[i:j,1,None]*(tri[:,2]-tri[:,0])
        start=end; i=j
    if i!=n: raise ValueError("sample count mismatch")
    return total,pts

def point_triangle(p,t):
    """Double precision distance to triangle interior or nearest of its three segments."""
    a,b,c=t[:,0],t[:,1],t[:,2]
    n=np.cross(b-a,c-a); nn=(n*n).sum(1)
    d=p-a; dist=np.abs((d*n).sum(1))/np.sqrt(nn); inside=np.ones(len(t),bool)
    edge2=np.full(len(t),np.inf)
    for u,v in ((a,b),(b,c),(c,a)):
        e=v-u; rel=p-u; inside &= (np.cross(e,rel)*n).sum(1)>=0
        k=np.clip((e*rel).sum(1)/(e*e).sum(1),0,1)
        res=rel-k[:,None]*e; edge2=np.minimum(edge2,(res*res).sum(1))
    return np.where(inside,dist,np.sqrt(edge2))

def nearest(points,path,offset,planes):
    # One upper bound per query from an actual vertex. Each triangle lies in its
    # centroid sphere. Query candidate centers in buckets of comparable radii;
    # then use per-face bounding boxes and exact point-to-triangle distances.
    ds=np.full(len(points),np.inf)
    for t,_ in batches(path,offset,planes):
        lo=t.min(1);hi=t.max(1);v=t.reshape(-1,3)
        lb=np.linalg.norm(np.maximum(0,np.maximum(lo.min(0)-points,points-hi.max(0))),axis=1)
        qi=np.flatnonzero(lb<=ds+1e-10)
        if not len(qi): continue
        ds[qi]=np.minimum(ds[qi],cKDTree(v).query(points[qi])[0])
        center=t.mean(1); radius=np.linalg.norm(t-center[:,None,:],axis=2).max(1)
        bucket=np.frexp(radius)[1]
        for b in np.unique(bucket):
            faces=np.flatnonzero(bucket==b); tree=cKDTree(center[faces]); r=radius[faces].max()
            # Bounded query batches; AABB pruning cannot eliminate a nearer triangle.
            for i in range(0,len(qi),24):
                q=qi[i:i+24]; ids=tree.query_ball_point(points[q],ds[q]+r+1e-10)
                lens=np.fromiter(map(len,ids),int)
                if not lens.any(): continue
                ix=np.repeat(q,lens); fi=faces[np.concatenate([np.asarray(x,dtype=int) for x in ids])]
                h=np.maximum(0,np.maximum(lo[fi]-points[ix],points[ix]-hi[fi]))
                keep=(h*h).sum(1)<=(ds[ix]+1e-10)**2
                if keep.any():
                    ix=ix[keep]; fi=fi[keep]; np.minimum.at(ds,ix,point_triangle(points[ix],t[fi]))
    if not np.isfinite(ds).all(): raise ValueError("nearest-surface search failed")
    j=int(np.argmax(ds))
    return {"p95Mm":float(np.quantile(ds,.95)),"sampleMaxMm":float(ds[j]),"worstSampleWorldMm":points[j].tolist()}

def compare(source,candidate,sh,ch,offset,planes,n=4096,seed=6331):
    if digest(source)!=sh or digest(candidate)!=ch: raise ValueError("receipt SHA-256 mismatch")
    if not n>0 or not planes or not np.isfinite(offset).all(): raise ValueError("invalid comparison settings")
    clean=[]
    for axis,sign,at in planes:
        if axis not in (0,1,2) or sign not in (-1,1) or not math.isfinite(at): raise ValueError("invalid halfspace")
        clean.append((int(axis),int(sign),float(at)))
    a,p=prepare(source,[0,0,0],clean,n,seed); b,q=prepare(candidate,offset,clean,n,seed+1)
    out={"schema":"colossus-edit-band/1","units":"explicitly interpreted as mm, world Z-up",
         "sourceSha256":sh,"candidateSha256":ch,"candidateToSourceTranslationMm":offset,
         "closedRetainedHalfspacesAxisSignAtMm":clean,"sourceAreaMm2":a,"candidateAreaMm2":b,
         "areaDeltaMm2":b-a,"areaDeltaRelative":(b-a)/a,"samplesPerDirection":n,"seed":seed,
         "sourceToCandidate":nearest(p,candidate,offset,clean),"candidateToSource":nearest(q,source,[0,0,0],clean),
         "limitation":"Surface area includes overlaps with multiplicity; closest distances are sampled, not exhaustive. No cap, topology, orientation or print approval."}
    if digest(source)!=sh or digest(candidate)!=ch: raise ValueError("input changed")
    return out

def main(args):
    p=argparse.ArgumentParser()
    p.add_argument("source",type=P);p.add_argument("candidate",type=P)
    p.add_argument("--source-sha",required=True);p.add_argument("--candidate-sha",required=True)
    p.add_argument("--keep",nargs=3,type=float,action="append",required=True,metavar=("AXIS","SIGN","AT_MM"))
    p.add_argument("--candidate-to-source",type=float,nargs=3,default=[0,0,0]); p.add_argument("--samples",type=int,default=4096)
    p.add_argument("--receipt",type=P,required=True)
    o=p.parse_args(args); result=compare(o.source,o.candidate,o.source_sha,o.candidate_sha,o.candidate_to_source,o.keep,o.samples)
    with o.receipt.open("x") as f: json.dump(result,f,indent=2,allow_nan=False);f.write("\n")

if __name__=="__main__": main(sys.argv[1:])

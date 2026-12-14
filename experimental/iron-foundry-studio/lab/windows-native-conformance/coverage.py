"""Independent file-only conservative seam witness; no import from the solver.

For a single contributor triangle, its closed Euclidean epsilon-neighborhood is
convex. Three corners inside that SAME set imply inclusion of the entire output
triangle. Seven or more points allowed to choose DIFFERENT triangles do not.
Distance tests below are integer/rational comparisons of exact binary32 values.
The screen is deliberately sufficient, not necessary: a harmless diagonal flip
across coplanar contributor triangles can be refused.
"""
import hashlib, math, struct
from fractions import Fraction
from pathlib import Path

UNIT = 1 << 149  # every finite binary32 as an exact integer
EPS = Fraction(6*UNIT, 100000)
HALO = math.ceil(EPS)
EPS2 = EPS*EPS

def require(ok,code):
    if not ok:raise ValueError(code)

def diff(a,b):
    return a[0]-b[0],a[1]-b[1],a[2]-b[2]

def dot(a,b):
    return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]

def cross(a,b):
    x,y,z=a;u,v,w=b
    return y*w-z*v,z*u-x*w,x*v-y*u

def point(vals):
    result=[]
    for x in vals:
        require(math.isfinite(x),'nonfinite vertex')
        n,d=x.as_integer_ratio();require(UNIT%d==0,'not binary32')
        result.append(n*(UNIT//d))
    return tuple(result)

def corners(raw):
    vv=struct.unpack_from('<9f',raw,12)
    return tuple(point(vv[i:i+3]) for i in [0,3,6])

def normal(t):
    a,b,c=t
    return cross(diff(b,a),diff(c,a))

def distance2(t,n,p):
    # Squared distance to a finite triangle, including edges and endpoints.
    edges=[(diff(b,a),diff(p,a)) for a,b in zip(t,t[1:]+t[:1])]
    if all(dot(cross(e,w),n)>=0 for e,w in edges):
        return Fraction(dot(diff(p,t[0]),n)**2,dot(n,n))
    best=None
    for e,w in edges:
        q=dot(e,e);v=min(q,max(0,dot(w,e)))
        d=Fraction(dot(w,w)*q-2*v*dot(w,e)+v*v,q)
        if best is None or d<best:best=d
    return best

def contributor(t):
    n=normal(t);require(dot(n,n)>0,'flat contributor')
    return (tuple(min(x)-HALO for x in zip(*t)),tuple(max(x)+HALO for x in zip(*t)),n,t)

def witness(face,contributors):
    n=normal(face);require(dot(n,n)>0,'flat seam')
    lower=tuple(min(x) for x in zip(*face));upper=tuple(max(x) for x in zip(*face))
    best=None
    for lo,hi,m,t in contributors:
        if (lower[0]<lo[0] or upper[0]>hi[0] or lower[1]<lo[1] or upper[1]>hi[1]
                or lower[2]<lo[2] or upper[2]>hi[2] or dot(n,m)<=0):
            continue
        d=max(distance2(t,m,p) for p in face)
        if d<=EPS2 and (best is None or d<best):best=d
    require(best is not None,'NO_SINGLE_CONTRIBUTOR')
    return best

def certify(paths,pre,result):
    # The original checker independently recomputes contact & F2, without
    # trusting this sidecar. Here we enforce F1 too, in stream order.
    sources=[]
    nprotected=0;contact=0
    protectedhash=hashlib.sha256()
    with result.open('rb') as f:
        n=struct.unpack_from('<I',f.read(84),80)[0]
        require(0<n<=9000000 and result.stat().st_size==84+50*n,'size')
        for side,path in zip('AB',paths):
            mask=Path(pre+side+'.mask').read_bytes()
            with path.open('rb') as src:
                require(struct.unpack_from('<I',src.read(84),80)[0]==len(mask),'source count')
                for offset in range(0,len(mask),16384):
                    flags=mask[offset:offset+16384]
                    block=src.read(50*len(flags))
                    require(len(block)==50*len(flags),'short source')
                    selected=bytearray()
                    for j,flag in enumerate(flags):
                        if flag==2:
                            selected.extend(block[50*j:50*j+50]);nprotected+=1
                        elif flag==1:
                            sources.append(contributor(corners(block[50*j:50*j+50])))
                            contact+=1
                        else:require(flag==3,'unknown face status')
                    require(f.read(len(selected))==selected,'F1_MISMATCH')
                    protectedhash.update(selected)
                require(not src.read(1),'source surplus')
        nnew=n-nprotected
        require(0<nnew and 0<contact and nnew*contact<=20000000,'seam screen budget')
        ceiling=max(witness(corners(f.read(50)),sources) for _ in range(nnew))
        require(not f.read(1),'trailing output')
    return dict(f1_records=nprotected,f1_sha256=protectedhash.hexdigest(),
                new_triangles=nnew,single_contributor_hits=nnew,
                max_one_sided_distance_bound_mm=math.sqrt(float(ceiling/(UNIT*UNIT))))

def regression():
    # Entirely synthetic analytic patch. Original top face has a small recessed
    # triangular well between the seven samples. An incorrect planar replacement
    # over it is not justified even though every conventional sample passes.
    def pt(x,y,h=0):return point((x,y,h))
    flat=pt(0,0),pt(1,0),pt(0,1)
    inner=pt(.125,.125),pt(.25,.125),pt(.125,.25)
    bottom=pt(.15625,.15625,-.015625)
    surface=[]
    for i in range(3):
        j=(i+1)%3
        surface.extend([(flat[i],flat[j],inner[j]),(flat[i],inner[j],inner[i]),(inner[i],inner[j],bottom)])
    sources=[contributor(t) for t in surface]
    n=normal(flat)
    def legacy(p):
        return any(dot(n,m)>0 and distance2(t,m,p)<=EPS2 for _,_,m,t in sources)
    samples=[(tuple(Fraction(sum(v),len(a)) for v in zip(*a))) for a in (
             (flat[0],),(flat[1],),(flat[2],),flat[:2],flat[1:],flat[::2],flat)]
    require(all(legacy(p) for p in samples),'not a seven-point regression')
    hidden=pt(.15625,.15625)
    require(not legacy(hidden),'not a true gap')
    dist=math.sqrt(float(min(distance2(t,m,hidden) for _,_,m,t in sources)/(UNIT*UNIT)))
    try:witness(flat,sources)
    except ValueError as e:require(str(e)=='NO_SINGLE_CONTRIBUTOR','wrong rejection')
    else:raise ValueError('dimple accepted')
    require(all(witness(t,sources)==0 for t in surface),'true detail refused')
    return dict(fixture='synthetic triangular recess, 1 mm top face',legacy_hits=7,
                gap_mm=dist,new_rejected=True,exact_original_triangles_passed=len(surface))

if __name__=='__main__':
    import sys,json
    print(json.dumps(regression()))
    if len(sys.argv)>1:
        a,b,pre,out=sys.argv[1:]
        print(json.dumps(certify([Path(a),Path(b)],pre,Path(out))))

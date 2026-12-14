"""Local transverse solid union. Rational seam construction; no broad remeshing.

Private scratch only. Contact masks come from the pinned 003G index, not from
output coordinates. This file does NOT approve exports. Use replay.py.
"""
import collections, hashlib, math, os, struct
from fractions import Fraction as R
from pathlib import Path

def need(ok, code):
    if not ok:
        raise ValueError(code)

def sub(p,q):
    return tuple(a-b for a,b in zip(p,q))

def cross(u,v):
    return tuple(u[i-2]*v[i-1]-u[i-1]*v[i-2] for i in range(3))

def dot(u,v):
    return sum(x*y for x,y in zip(u,v))

def normal(a,b,c):
    return cross(sub(b,a),sub(c,a))

def loop(poly):
    return zip(poly, poly[1:]+poly[:1])

def project_axis(n):
    k=max(range(3),key=lambda k:abs(n[k]))
    x,y=(k+1)%3,(k+2)%3
    return (x,y) if n[k]>0 else (y,x)

def area(p,q,r,axes):
    i,j=axes
    return (q[i]-p[i])*(r[j]-p[j])-(q[j]-p[j])*(r[i]-p[i])

def hit(p,q,other,n):
    a,b=dot(sub(p,other[0]),n),dot(sub(q,other[0]),n)
    need(a*b<0,'edge miss')
    t=a/(a-b)
    point=tuple(x+(y-x)*t for x,y in zip(p,q))
    pair=project_axis(n)
    need(all(area(u,v,point,pair)>0 for u,v in loop(other)),'hit not strictly interior')
    return t,point

def put(g,a,b):
    need(a not in g and a!=b,'bad graph outgoing degree')
    g[a]=b

def cycles(g):
    need(set(g.values())==set(g),'bad graph incoming degree')
    g=dict(g)
    while g:
        first=next(iter(g))
        out=[first]
        while (p:=g.pop(out[-1]))!=first:
            out.append(p)
        need(len(out)>=3,'short cycle')
        yield out

def partition(tri,corners,events,seams):
    outside,inside={},{}
    for i,(a,b) in enumerate(loop(tri)):
        side=(corners>>i)&1
        last=a
        for _,p in sorted(events[i]):
            put((outside,inside)[side],last,p)
            side^=1
            last=p
        put((outside,inside)[side],last,b)
        need(side==((corners>>((i+1)%3))&1),'corner parity mismatch')
    for a,b in seams:
        put(outside,a,b)
        put(inside,b,a)
    return list(cycles(outside)),list(cycles(inside))

def f32(x):
    # Candidate conversion through binary64; disambiguate ties/double rounding
    # against both adjacent binary32 values using exact rational distance.
    f=float(x)
    if R(f)==x and abs(f)<3.4e38:
        g=struct.unpack('<f',struct.pack('<f',f))[0]
        if g==f:
            return R(g)
    bits=struct.unpack('<I',struct.pack('<f',abs(f)))[0]
    need(bits<0x7f800000,'float overflow')
    def value(b):
        return R(struct.unpack('<f',struct.pack('<I',b))[0])
    n=min(range(max(0,bits-1),min(0x7f800000,bits+2)),key=lambda b:(abs(abs(x)-value(b)),b%2))
    return value(n) if x>=0 else -value(n)

def triangulate(poly,axes,n,rounded):
    # Refuse polygons with holes, unresolved collinearity or rounded flips.
    need(len(poly)<=256,'polygon too complex')
    # Dynamic programming over all noncrossing triangulations of each
    # simple ordered cell. Require positive oriented area both before and
    # after rounding. Avoid a greedy ear that leaves a flipped final sliver.
    m=len(poly)
    table={(i,i+1):(float('inf'),[]) for i in range(m-1)}
    for d in range(2,m):
        for i in range(m-d):
            j=i+d
            for k in range(i+1,j):
                if (i,k) not in table or (k,j) not in table:
                    continue
                q=poly[i],poly[k],poly[j]
                if area(*q,axes)<=0:continue
                r=tuple(rounded[a] for a in q)
                orient=dot(normal(*r),n)
                if orient<=0:continue
                left,right=table[i,k],table[k,j]
                length=sum(float(dot(sub(a,b),sub(a,b))) for a,b in loop(r))
                score=min(left[0],right[0],float(orient)/length)
                if score>table.get((i,j),(0,))[0]:
                    table[i,j]=score,left[1]+right[1]+[q]
    if (0,m-1) not in table:
        raise ValueError(('No oriented triangulation',len(poly),
                         [[float(x) for x in pt] for pt in poly],
                         [[float(x) for x in rounded[pt]] for pt in poly]))
    yield from table[0,m-1][1]

def read_triangle(f,i):
    f.seek(84+50*i+12)
    vals=struct.unpack('<9f',f.read(36))
    return tuple(tuple(R(v) for v in vals[j:j+3]) for j in (0,3,6))

def build(paths,pre):
    corners=[];tri={};norm={};pairs=[]
    for side,(name,path) in enumerate(zip('AB',paths)):
        labels=dict(tuple(map(int,line.split())) for line in Path(pre+name+'.corners').read_text().splitlines())
        corners.append(labels)
        with path.open('rb') as f:
            for i in labels:
                tri[side,i]=t=read_triangle(f,i)
                norm[side,i]=normal(*t)
    events=collections.defaultdict(lambda:[[],[],[]])
    seams=collections.defaultdict(list)
    curve={}
    for line in Path(pre+'.pairs').read_text().splitlines():
        i,j,bits=map(int,line.split())
        keys=[(0,i),(1,j)]
        pair=[]
        for k in range(6):
            if bits&(1<<k):
                key,other=keys[k//3],keys[1-k//3]
                t=tri[key]
                r,p=hit(t[k%3],t[(k+1)%3],tri[other],norm[other])
                events[key][k%3].append((r,p))
                pair.append(p)
        p,q=pair
        direction=dot(sub(q,p),cross(norm[1,j],norm[0,i]))
        need(direction!=0,'indeterminate seam direction')
        if direction<0:p,q=q,p
        put(curve,p,q)
        seams[0,i].append((p,q))
        seams[1,j].append((q,p))
    rings=[len(c) for c in cycles(curve)]
    need(rings and set(seams)==set(tri),'contact graph mismatch')
    rounded={p:tuple(map(f32,p)) for p in curve}
    for t in tri.values():
        for p in t:rounded[p]=p
    need(len(set(rounded.values()))==len(rounded),'binary32 seam vertex collision')
    patches=[];outside_area=0;inside_area=0
    maxerr=0
    for key,t in tri.items():
        side,i=key;n=norm[key];axes=project_axis(n)
        ext,inner=partition(t,corners[side][i],events[key],seams[key])
        # Positive oriented simple cells with matching, reversed cut boundaries.
        # Independent 003G source validation rules out self-crossings.
        area0=area(*t,axes)
        acc=0
        for which,cells in enumerate([ext,inner]):
            for cell in cells:
                ar=sum(area(t[0],a,b,axes) for a,b in loop(cell))
                need(ar>0,'unsupported interior hole')
                acc+=ar
                scale=math.sqrt(float(dot(n,n)))/float(area0)
                if which:
                    inside_area+=float(ar)*scale/2
                else:
                    outside_area+=float(ar)*scale/2
                    faces=list(triangulate(cell,axes,n,rounded))
                    need(sum(area(*q,axes) for q in faces)==ar,'ear tiling mismatch')
                    for q in faces:
                        for p in q:
                            # All ideal corners are exactly in a single contributing triangle.
                            # Convexity then covers *every* point of the emitted triangle,
                            # even an arbitrarily small region missed by seven samples.
                            need(dot(sub(p,t[0]),n)==0 and all(area(a,b,p,axes)>=0 for a,b in loop(t)),'outside contributor')
                            d=sub(rounded[p],p);e2=dot(d,d)
                            need(e2<=R(6,100000)**2,'rounding envelope')
                            maxerr=max(maxerr,math.sqrt(float(e2)))
                        patches.append((key,q,tuple(rounded[p] for p in q)))
        need(acc==area0,'source partition mismatch')
    return patches,dict(ring_sizes=rings,contributors=len(tri),seam_triangles=len(patches),
        max_point_error_mm=maxerr,exterior_seam_mm2=outside_area,buried_seam_mm2=inside_area)

def record(r):
    n=normal(*r)
    length=math.sqrt(float(dot(n,n)))
    need(length>0,'zero area in output')
    return struct.pack('<12fH',*[float(x)/length for x in n],*(float(x) for a in r for x in a),0)

def protected(path,mask):
    need(path.stat().st_size==84+50*len(mask),'mask size')
    with path.open('rb') as src:
        src.seek(84)
        for i in range(0,len(mask),65536):
            piece=mask[i:i+65536]
            raw=src.read(50*len(piece))
            need(len(raw)==50*len(piece),'source truncated')
            at=0
            for j,x in enumerate(piece):
                if x!=2:
                    if at<j:yield raw[50*at:50*j]
                    at=j+1
            if at<len(piece):yield raw[50*at:]

def write(paths,pre,dest,patches):
    masks=[Path(pre+c+'.mask').read_bytes() for c in 'AB']
    need(all(set(m)<=set([1,2,3]) for m in masks),'mask flags')
    count=sum(m.count(2) for m in masks)+len(patches)
    need(count<=9000000,'output budget')
    with dest.open('xb') as f:
        f.write(b'IFS transverse seam lab; private research only'.ljust(80)+struct.pack('<I',count))
        for path,mask in zip(paths,masks):
            for raw in protected(path,mask):f.write(raw)
        for _,_,r in patches:f.write(record(r))
    need(dest.stat().st_size==84+50*count,'output length')

if __name__=='__main__':
    import sys,json
    a,b,pre,dest=sys.argv[1:]
    paths=[Path(a),Path(b)]
    patches,data=build(paths,pre)
    write(paths,pre,Path(dest),patches)
    print(json.dumps(data))

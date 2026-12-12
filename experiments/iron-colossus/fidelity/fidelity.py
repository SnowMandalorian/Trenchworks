"""Run inside Blender. Compare preview candidates against the unmodified input in slicer-space mm."""
import argparse, hashlib, json, math, pathlib, struct, subprocess, sys, tempfile, time, zlib
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

P = pathlib.Path
D = np.dtype([('normal','<f4',(3,)),('v','<f4',(3,3)),('attr','<u2')])
def sha(p):
    with open(p,'rb') as fp: return hashlib.file_digest(fp,'sha256').hexdigest() if hasattr(hashlib,'file_digest') else _digest(fp)
def _digest(fp):
    h=hashlib.sha256()
    for block in iter(lambda:fp.read(1<<20),b''): h.update(block)
    return h.hexdigest()
def load_stl(path,scale):
    with open(path,'rb') as fp:
        hdr=fp.read(84)
        if len(hdr)!=84: raise ValueError('truncated STL header')
        n,=struct.unpack_from('<I',hdr,80)
        if not n or path.stat().st_size!=84+50*n: raise ValueError('invalid STL record count')
        rec=np.fromfile(fp,dtype=D,count=n)
    if not np.isfinite(rec['v']).all() or not np.isfinite(rec['normal']).all(): raise ValueError('nonfinite input')
    a,inv=np.unique(rec['v'].reshape(-1,3),axis=0,return_inverse=True)
    scaled=(a.astype('d')*scale).astype('f')
    if not np.isfinite(scaled).all(): raise ValueError('scaled coordinates not finite')
    return scaled,inv.reshape(-1,3).astype('i')
def compact(v,f):
    use,remap=np.unique(f.ravel(),return_inverse=True)
    return v[use], remap.reshape(-1,3).astype('i')
def save_stl(path,v,f):
    r=np.zeros(len(f),dtype=D); r['v']=v[f]; r['normal']=normals(v,f)[0]
    with path.open('xb') as fp: fp.write(b'Preview only; NOT a print master'.ljust(80,b'\0')+struct.pack('<I',len(f)));r.tofile(fp)
def normals(v,f):
    pts=v[f].astype('d'); n=np.cross(pts[:,1]-pts[:,0],pts[:,2]-pts[:,0]); lens=np.linalg.norm(n,axis=1)
    return n/np.maximum(lens[:,None],1e-30), lens*.5
def topo(v,f):
    n,a=normals(v,f); edges=np.concatenate((f[:,[0,1]],f[:,[1,2]],f[:,[2,0]])); ordedge=np.sort(edges,axis=1)
    ii=np.lexsort((ordedge[:,1],ordedge[:,0])); ordered=ordedge[ii]
    starts=np.r_[0,np.where(np.any(np.diff(ordered,axis=0)!=0,axis=1))[0]+1]
    count=np.diff(np.r_[starts,len(ii)]); fids=ii%len(f)
    # Edge-connected components, including edge fans. Point-only contacts do not join.
    parent=np.arange(len(f),dtype='i')
    def root(k):
        while parent[k]!=k: parent[k]=parent[parent[k]];k=parent[k]
        return k
    for k in np.flatnonzero(count>1):
        p=starts[k];r=root(fids[p])
        for j in range(p+1,p+count[k]): parent[root(fids[j])]=r
    labels=np.array([root(i) for i in range(len(f))])
    _,inv=np.unique(labels,return_inverse=True); areas=np.bincount(inv,weights=a)
    pair=starts[count==2];j1,j2=ii[pair],ii[pair+1]
    flipped=int(np.sum(np.all(edges[j1]==edges[j2],axis=1)))
    dots=(n[j1%len(f)]*n[j2%len(f)]).sum(1)
    sharp=ordered[pair[dots<math.cos(math.radians(50))]]
    lo,hi=np.min(v,axis=0),np.max(v,axis=0)
    return {'triangles':len(f),'vertices':len(v),'edgeConnectedIslands':len(areas),'smallestIslandAreaMm2':float(areas.min()),'boundaryEdges':int(sum(count==1)),'nonmanifoldEdgesIncidentTo3PlusFaces':int(sum(count>2)),'coorientedFacePairs':flipped,'zeroAreaFaces':int(sum(a==0)),'boundsMm':[lo.tolist(),hi.tolist()], 'sharpEdgeCount50deg':len(sharp)},a,sharp
def tree(v,f): return BVHTree.FromPolygons(v.tolist(),f.tolist(),all_triangles=True)
def sample(v,f,a,count,seed):
    rng=np.random.default_rng(seed); ix=rng.choice(len(f),count,p=a/a.sum()); uv=rng.random((count,2));uv[uv.sum(1)>1]=1-uv[uv.sum(1)>1]
    p=v[f[ix]];return p[:,0]+uv[:,0,None]*(p[:,1]-p[:,0])+uv[:,1,None]*(p[:,2]-p[:,0]),ix
def dist(pts,bvh):
    return np.asarray([bvh.find_nearest(Vector(p))[3] for p in pts])
def metrics(d):
    return {'n':len(d),'p50Mm':float(np.median(d)),'p95Mm':float(np.quantile(d,.95)),'p99Mm':float(np.quantile(d,.99)),'maxSampleMm':float(max(d))}
def measured(pts,bvh):
    d=dist(pts,bvh); q=int(np.argmax(d)); near=bvh.find_nearest(Vector(pts[q]))
    return {**metrics(d),'worstSampleMm':pts[q].tolist(),'nearestTargetMm':list(near[0]),'nearestTargetTriangle':int(near[2])}
def reduce_mesh(v,f,method,ratio):
    if method=='collapse':
        m=bpy.data.meshes.new('private');m.from_pydata(v.tolist(),[],f.tolist());m.update()
        ob=bpy.data.objects.new('private',m);bpy.context.collection.objects.link(ob)
        try:
            dec=ob.modifiers.new('qem','DECIMATE');dec.ratio=ratio;dec.use_collapse_triangulate=True
            dg=bpy.context.evaluated_depsgraph_get();ev=ob.evaluated_get(dg);em=ev.to_mesh()
            try:
                em.calc_loop_triangles();v2=np.empty(len(em.vertices)*3,'f');em.vertices.foreach_get('co',v2)
                f2=np.empty(len(em.loop_triangles)*3,'i');em.loop_triangles.foreach_get('vertices',f2);return (*compact(v2.reshape(-1,3),f2.reshape(-1,3)),{})
            finally:ev.to_mesh_clear()
        finally:bpy.data.objects.remove(ob,do_unlink=True);bpy.data.meshes.remove(m)
    with tempfile.TemporaryDirectory() as d:
        d=P(d);v.astype('<f4').tofile(d/'v.f32');f.astype('<u4').tofile(d/'f.u32')
        if method=='normal-weighted':
            n,a=normals(v,f); vn=np.zeros_like(v,dtype='d')
            for i in range(3): np.add.at(vn,f[:,i],n*a[:,None])
            vn/=np.maximum(1e-30,np.linalg.norm(vn,axis=1))[:,None];vn.astype('<f4').tofile(d/'n.f32')
        out=subprocess.run(['node',str(P(__file__).with_name('meshopt.cjs')),str(d),str(ratio),method],capture_output=True,text=True,timeout=600)
        if out.returncode!=0: raise RuntimeError(out.stderr[-1200:])
        return (*compact(v,np.fromfile(d/'out.u32',dtype='<u4').astype('i').reshape(-1,3)),json.loads(out.stdout))
def png(path,img):
    def chunk(k,data):return struct.pack('>I',len(data))+k+data+struct.pack('>I',zlib.crc32(k+data)&0xffffffff)
    h,w=img.shape[:2];data=b''.join(b'\0'+r.tobytes() for r in img)
    path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(data))+chunk(b'IEND',b''))
def render(bvh,target,span,eye,size,offset,path):
    # Reproducible orthographic clay close-up. No material/texture trickery; true ray hits.
    view=Vector(eye).normalized();right=Vector((0,0,1)).cross(view).normalized();up=view.cross(right)
    light=(right*-0.45+up*0.75+view*0.6).normalized();base=Vector(target)+view*offset
    img=np.empty((size,size,3),'B');img[:]=(32,36,42)
    for y in range(size):
        row=base+up*((.5-(y+.5)/size)*span)
        for x in range(size):
            _,n,_,_=bvh.ray_cast(row+right*(((x+.5)/size-.5)*span),-view)
            if n is not None:
                if n.dot(view)<0: n=-n
                l=.23+.63*max(0,n.dot(light))+.10*max(0,n.dot(view));img[y,x]=[int(l*c) for c in (231,219,201)]
    png(path,img)
def main(args):
    p=argparse.ArgumentParser();p.add_argument('source',type=P);p.add_argument('out',type=P)
    p.add_argument('--mm-per-unit',type=float,required=True);p.add_argument('--methods',default='collapse,meshopt,normal-weighted')
    p.add_argument('--ratios',default='.5,.15');p.add_argument('--samples',type=int,default=8192);p.add_argument('--seed',type=int,default=4407)
    p.add_argument('--look-at',type=float,nargs=3,metavar=('X','Y','Z'));p.add_argument('--span',type=float);p.add_argument('--eye',type=float,nargs=3,default=[.8,-1,.75]);p.add_argument('--pixels',type=int,default=250)
    p.add_argument('--write-previews',action='store_true',help='Keep labelled display-only STL copies in the private result directory')
    opts=p.parse_args(args);ratios=list(map(float,opts.ratios.split(',')));methods=opts.methods.split(',')
    if not all(0<x<1 for x in ratios) or not set(methods)<= {'collapse','meshopt','normal-weighted'} or opts.samples<1 or opts.pixels<0 or not math.isfinite(opts.mm_per_unit) or opts.mm_per_unit<=0:raise ValueError('invalid settings')
    if not np.isfinite(opts.eye).all() or (opts.look_at is not None and not np.isfinite(opts.look_at).all()) or (opts.span is not None and (opts.span<=0 or not np.isfinite(opts.span))): raise ValueError('invalid camera')
    if np.linalg.norm(np.array(opts.eye)[:2])==0:raise ValueError('eye parallel to up')
    out=opts.out;out.mkdir(parents=True,exist_ok=False)
    hh=sha(opts.source);start=time.perf_counter();v,f=load_stl(opts.source,opts.mm_per_unit);base,areas,sharp=topo(v,f)
    if not (areas.sum()>0): raise ValueError('no positive-area geometry')
    original=tree(v,f)
    ref,_=sample(v,f,areas,opts.samples,opts.seed)
    if len(sharp): sharp=sharp[np.random.default_rng(opts.seed).choice(len(sharp),min(len(sharp),opts.samples),replace=False)]
    feature=v[sharp].mean(axis=1) if len(sharp) else []
    lo,hi=np.array(base['boundsMm']); dia=float(np.linalg.norm(hi-lo));target=opts.look_at or ((hi+lo)*.5).tolist();span=opts.span or dia*1.04
    receipt={'schema':1,'purpose':'viewport-only evaluation, never printer approval','sourceName':opts.source.name,'sourceSha256':hh,'sourceBytes':opts.source.stat().st_size,'mmPerSourceUnit':opts.mm_per_unit,'original':base,'referenceSetupSeconds':time.perf_counter()-start,'blender':bpy.app.version_string,'samplesPerDirection':opts.samples,'seed':opts.seed,'camera':{'lookAtMm':target,'spanMm':span,'eyeDirection':opts.eye,'squarePixels':opts.pixels},'candidates':[]}
    if opts.pixels:render(original,target,span,opts.eye,opts.pixels,dia*2,out/'original.png')
    for method in methods:
        for ratio in ratios:
            name=f'{method}-{ratio:g}';start=time.perf_counter();vc,fc,extra=reduce_mesh(v,f,method,ratio);elapsed=time.perf_counter()-start
            record,aa,_=topo(vc,fc);can=tree(vc,fc);cmp,_=sample(vc,fc,aa,opts.samples,opts.seed+1)
            delta=np.array(record['boundsMm'])-np.array(base['boundsMm'])
            row={'key':name,'method':method,'targetRatio':ratio,'achievedRatio':len(fc)/len(f),'simplificationWallSeconds':elapsed,'topology':record,'maximumAbsBboxEndpointDeltaMm':float(abs(delta).max()),'sourceToPreview':measured(ref,can),'previewToSource':measured(cmp,original),'sharpEdgeMidpointsToPreview':measured(feature,can) if len(feature) else None,'previewBytes':84+50*len(fc),'methodInfo':extra}
            with tempfile.TemporaryDirectory(dir=out) as scratch:
                file=P(scratch)/(name+'.preview.stl');save_stl(file,vc,fc);row['previewSha256']=sha(file)
                if opts.write_previews:file.rename(out/file.name)
            if opts.pixels:render(can,target,span,opts.eye,opts.pixels,dia*2,out/(name+'.png'))
            receipt['candidates'].append(row)
            del can
    receipt['originalUnchanged']=sha(opts.source)==hh
    if not receipt['originalUnchanged']:raise RuntimeError('source hash changed')
    (out/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
if __name__=='__main__':main(sys.argv[sys.argv.index('--')+1:])

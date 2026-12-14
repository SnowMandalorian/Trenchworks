"""Synthetic regression cases only. No third-party file or terrain is emitted."""
import hashlib,importlib.util,json,math,os,struct,subprocess,sys,tempfile
from pathlib import Path
HERE=Path(__file__).resolve().parent
def module(name):
    spec=importlib.util.spec_from_file_location(name,HERE/(name+'.py'))
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    return mod
solve,coverage=[module(s) for s in ('solve','coverage')]
def box(lo,hi,inside=False):
    # 12 outward oriented triangles around an analytic rectangular solid.
    corners=[tuple((lo,hi)[(mask>>k)&1][k] for k in range(3)) for mask in range(8)]
    for k in range(3):
        x,y=1<<((k+1)%3),1<<((k+2)%3)
        for side in range(2):
            s=side<<k
            for f in [(s,s+x,s+x+y),(s,s+x+y,s+y)]:
                if side==inside:f=f[::-1]
                pts=[corners[i] for i in f]
                yield struct.pack('<12fH',0.,0.,0.,*sum(pts,()),0)

def save(path,records):
    path.write_bytes(b'IFS analytic control'.ljust(80)+struct.pack('<I',len(records))+b''.join(records))

def run(binaries,dir):
    suffix='.exe' if os.name=='nt' else ''
    contact,indexed=((binaries/(p+suffix)).resolve(strict=True) for p in ('contact','indexed'))
    a,b=dir/'a.stl',dir/'b.stl';result=dir/'out.stl';pre=str(dir/'x')
    A=list(box((0,0,0),(20,18,10)))
    C=list(box((1,1,1),(2,2,2),True))
    B=list(box((13.5,2.75,6.5),(29,20.5,14.5)))
    save(a,A+C);save(b,B)
    report={}
    def require(ok,why):
        if not ok:raise RuntimeError(str(why))
    def command(name,argv,ok=True):
        p=subprocess.run(list(map(str,argv)),capture_output=True,text=True,timeout=10)
        require((p.returncode==0)==ok,(name,p.stdout,p.stderr))
        result=json.loads(p.stdout) if p.stdout else {'reason':p.stderr.strip()}
        report[name]='pass' if ok else result['reason']
        return result
    def fails(name,fn,reason):
        try:fn()
        except (ValueError,RuntimeError) as err:
            require(reason in str(err),(name,err));report[name]=str(err)
        else:raise ValueError('negative accepted: '+name)
    def stage(name,ok=True):return command(name,[contact,a,b,pre],ok)
    def audit(name,ok=True):return command(name,[indexed,9000000,1200000000,4404019200,'union',a,b,result],ok)
    first=stage('source+transverse')
    patches,meta=solve.build([a,b],pre)
    solve.write([a,b],pre,result,patches)
    proof=coverage.certify([a,b],pre,result)
    res=audit('full reread')
    expected=20*18*10-1+15.5*17.75*8-6.5*15.25*3.5
    out=res['verified'][-1]
    require(abs(out['volume']-expected)<.00001 and out['cavities']==1,'expected union or cavity')
    report['one intact cavity and known union volume']=True
    data=result.read_bytes();records=[data[i:i+50] for i in range(84,len(data),50)]
    # Normals do not alter oriented geometry, so raw F1 must catch this.
    variant=bytearray(data);struct.pack_into('<f',variant,84,3.5);result.write_bytes(variant)
    audit('normal mutation passes F2 geometry')
    fails('normal mutation caught by F1',lambda:coverage.certify([a,b],pre,result),'F1_MISMATCH')
    def reverse(record):return record[:24]+record[36:48]+record[24:36]+record[48:]
    save(result,[reverse(records[0])]+records[1:]);audit('reversed output',False)
    save(result,records[1:]);audit('removed face',False)
    save(result,records+[records[0]]);audit('duplicated face',False)
    save(result,[r for r in records if r not in C]);audit('lost cavity',False)
    save(result,records+list(box((-9,-9,-9),(-8,-8,-8))));audit('detached shell',False)
    save(result,records+list(box((3,3,3),(4,4,4),True)));audit('extra off-seam cavity',False)
    variant=bytearray(data);struct.pack_into('<f',variant,len(variant)-38,500.);result.write_bytes(variant)
    fails('bad seam vertex caught',lambda:coverage.certify([a,b],pre,result),'NO_SINGLE_CONTRIBUTOR')
    result.write_bytes(data)
    save(a,A);save(b,list(box((21,2,3),(29,12,8))));stage('gap',False)
    save(b,list(box((20,2,3),(29,12,8))));stage('face contact only',False)
    save(b,list(box((19,0,0),(29,12,8))));stage('coplanar seam',False)
    save(b,list(box((1,1,1),(5,5,5))));stage('strict containment not supported',False)
    save(b,B);save(a,A[:-1]);stage('open source',False)
    save(a,A+[A[0]]);stage('duplicate source',False)
    save(a,A)
    raw=a.read_bytes();a.write_bytes(raw[:-1]);stage('truncated source',False)
    a.write_bytes(raw[:96]+struct.pack('<f',float('nan'))+raw[100:]);stage('nonfinite source',False)
    save(a,A+C)
    stage('retry')
    again,info=solve.build([a,b],pre)
    solve.write([a,b],pre,dir/'second.stl',again)
    require((dir/'second.stl').read_bytes()==data,'nondeterministic control')
    report['identical retry SHA-256']=hashlib.sha256(data).hexdigest()
    report['dimple']=coverage.regression()
    return dict(synthetic=True,cases=report,count=len(report),expected_mm3=expected,observed=out,
                proof=proof,mask=first,triangulation=meta)
def windows_membership():
    import ctypes
    from ctypes import wintypes
    kernel=ctypes.WinDLL('kernel32',use_last_error=True)
    kernel.GetCurrentProcess.restype=wintypes.HANDLE
    kernel.IsProcessInJob.argtypes=(wintypes.HANDLE,wintypes.HANDLE,ctypes.POINTER(wintypes.BOOL))
    member=wintypes.BOOL()
    if not kernel.IsProcessInJob(kernel.GetCurrentProcess(),None,ctypes.byref(member)) or not member:
        raise RuntimeError("Windows job containment required")
    if not sys.flags.isolated or not sys.dont_write_bytecode:
        raise RuntimeError("isolated embedded runtime required")

if __name__=='__main__':
    if os.name=='nt':
        windows_membership()
        if sys.argv[1:]==['--guard-leaf']:
            import time
            with Path("guard-leaf.pid").open("x") as f:f.write(str(os.getpid()))
            time.sleep(45)
            raise SystemExit(70)
        if sys.argv[1:]==['--guard-probe']:
            raise SystemExit(subprocess.run([sys.executable,"-IB",str(Path(__file__).resolve()),"--guard-leaf"]).returncode)
    if sys.argv[1:]:
        raise SystemExit("No job or asset arguments permitted")
    with tempfile.TemporaryDirectory(prefix='ifs-transverse-') as temp:
        data=run(HERE,Path(temp))
        data['embedded_windows_job']=os.name=='nt'
        data['runtime']=sys.version.split()[0]
        print(json.dumps(data,indent=2))

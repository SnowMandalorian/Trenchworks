"""Analytic high-facet-count Windows check. No app/job/mesh arguments accepted.

A and B are created locally by the fixed test generator. A different file,
edit operation, pose, contact size or result count is not an admissible case.
"""
import hashlib,json,os,struct,subprocess,sys,time
from pathlib import Path

ROOT=Path(__file__).resolve().parent
EXPECTED_SOURCES=('dd771dc798fa1ec58f531c8f2e28b84e72b9655ad4258e7ef6cb6146ff9e9679','2caae67137892663921f2d6a5934295ba0de6b1941d40e51fb5716f0fb814afd')
OUT='ea463ee272d02274acb207fe5780cf1b21c69a564fa3c8a24acbf336fcbca10f'
VOL=3600+16*18*8-10-(43/32)*(47/32)*(89/64)
SOURCES=['A.stl','B.stl']
COUNTS=(3806660,4692184)
EXT='.exe' if os.name=='nt' else ''
RESULT='synthetic-joined.stl'
def require(test,reason):
    if not test:raise RuntimeError(reason)
def sha(path):
    with open(path,'rb') as fp:return hashlib.file_digest(fp,'sha256').hexdigest()
def check_sources():
    for src,count,pin in zip(SOURCES,COUNTS,EXPECTED_SOURCES):
        p=Path(src);require(p.is_file() and not p.is_symlink() and p.stat().st_nlink==1,'fresh regular source')
        require(p.stat().st_size==84+50*count and sha(p)==pin,'fixture digest')
def boot():
    if os.name=='nt':
        import ctypes
        from ctypes import wintypes
        kernel=ctypes.WinDLL('kernel32',use_last_error=True)
        kernel.GetCurrentProcess.restype=wintypes.HANDLE
        kernel.IsProcessInJob.argtypes=(wintypes.HANDLE,wintypes.HANDLE,ctypes.POINTER(wintypes.BOOL))
        member=wintypes.BOOL()
        require(kernel.IsProcessInJob(kernel.GetCurrentProcess(),None,ctypes.byref(member)) and member.value,
                'Windows job containment')
    require(sys.flags.isolated and sys.dont_write_bytecode,'isolated runtime')
    require(not Path(RESULT).exists(),'fresh output required')
def cancel():
    # First attempt creates and seals the exact two analytic operands; worker
    # deliberately stopped by the external job after it starts indexing them.
    subprocess.run([ROOT/('scale'+EXT)],stdin=subprocess.DEVNULL,check=True,timeout=60)
    check_sources()
    job=subprocess.Popen([ROOT/('contact'+EXT),*SOURCES,'stop0'],stdin=subprocess.DEVNULL)
    time.sleep(.25)
    require(job.poll() is None,'no live classifier for timed cancellation')
    with Path('guard-leaf.pid').open('x') as f:f.write(str(job.pid))
    job.wait(timeout=45)
    raise RuntimeError('timed cancellation failed: job returned')
def run():
    boot()
    if sys.argv[1:]==['--guard-probe']:
        cancel()
    require(not sys.argv[1:],'no job arguments')
    check_sources()
    require(not any(Path('.').glob('stop0*')),'partial first attempt')
    times={}
    def stage(name,args,wall):
        start=time.monotonic()
        p=subprocess.run(args,check=False,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,
                         stderr=subprocess.PIPE,text=True,timeout=wall)
        require(p.returncode==0, name+' failed: '+(p.stdout+p.stderr)[-1400:])
        times[name]=round(time.monotonic()-start,3)
        return [json.loads(line) for line in p.stdout.splitlines()]
    contact,=stage('classifier',[ROOT/('contact'+EXT),*SOURCES,'fresh'],240)
    require(contact['crossings']==1368 and [x['interior'] for x in contact['sides']]==[14768,24054],'seam count')
    solve,=stage('triangulation',[sys.executable,'-IB',ROOT/'solve.py',*SOURCES,'fresh',RESULT],90)
    dimple,proof=stage('coverage',[sys.executable,'-IB',ROOT/'coverage.py',*SOURCES,'fresh',RESULT],120)
    audit,=stage('audit',[ROOT/('indexed'+EXT),'9000000','1200000000','4404019200','union',*SOURCES,RESULT],360)
    check_sources()
    digest=sha(RESULT)
    require(digest==OUT and Path(RESULT).stat().st_size==84+50*8462080,'unmatched output digest or length')
    require(audit['stage']=='complete' and audit['reason']=='' and not audit['missing'] and not audit['offSeam'],'audit')
    require(audit['crossingPairs']==1368 and solve['ring_sizes']==[1368],'transverse ring')
    require(audit['retained']==proof['f1_records']==8458654,'originals')
    require(audit['new']==proof['single_contributor_hits']==solve['seam_triangles']==3426,'coverage')
    require(proof['max_one_sided_distance_bound_mm']<=.00006 and solve['max_point_error_mm']<=.00006,'rounding')
    require(dimple['legacy_hits']==7 and dimple['new_rejected'],'gap control')
    require([t['faces'] for t in audit['verified']]==[3806660,4692184,8462080],'counts')
    require([t['outers'] for t in audit['verified']]==[1,1,1] and
            [t['cavities'] for t in audit['verified']]==[0,10,10],'retained cavities')
    require([t['volume'] for t in audit['verified']]==[3600,2294,VOL],'analytic volume')
    print(json.dumps(dict(schema='ifs/synthetic-scale/1',scope='analytic controls only',
        runtime=sys.version.split()[0],embedded_windows_job=os.name=='nt',
        output_sha256=digest,output_bytes=Path(RESULT).stat().st_size,seconds=times,
        known_overlap_mm3=5894-VOL,known_union_mm3=VOL,seam=solve,coverage=proof,audit=audit),indent=2))

if __name__=='__main__':run()

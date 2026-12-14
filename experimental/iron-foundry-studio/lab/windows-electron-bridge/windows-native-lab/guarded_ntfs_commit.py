"""Fixed Windows synthetic app-output commit, launched by the existing
zero-argument Job Object guard. This module has no user/renderer path input.
"""
import ctypes
from ctypes import wintypes
import hashlib
import json
from pathlib import Path
import re
import runpy
import stat
import subprocess
import sys
import time

HERE=Path(__file__).resolve().parent
SHA='5e15be9ff820f62663844c57740c2746d7e472b1b36acacc8b2cc5b9fa30aba4'
SIZES=(1284,684)
KEYS={'schema','job','token','frame','issuedMs','expiresMs','sha256','bytes','faces','sources','printQualified'}
hex64=re.compile(r'[0-9a-f]{64}').fullmatch
hex32=re.compile(r'[0-9a-f]{32}').fullmatch


def need(ok,why):
    if not ok:
        raise ValueError(why)


def local_read(file,size):
    s=file.lstat()
    need(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and
         not getattr(s,'st_file_attributes',0)&getattr(stat,'FILE_ATTRIBUTE_REPARSE_POINT',0) and
         s.st_size<=size and file.resolve()==file,'unexpected fixed staging file')
    with file.open('rb') as f:
        data=f.read(size+1)
    need(len(data)<=size,'file extent changed')
    return data


def lease_valid(lease,received_ms):
    need(type(lease) is dict and lease.keys()==KEYS and lease['schema']=='ifs/synthetic-win-save-token/1' and
         hex32(lease['job']) and hex64(lease['token']) and hex64(lease['frame']) and
         type(lease['issuedMs']) is int and type(lease['expiresMs']) is int and
         0 < lease['expiresMs']-lease['issuedMs'] <= 30_000 and lease['issuedMs'] <= received_ms < lease['expiresMs'] and
         lease['sha256']==SHA and lease['bytes']==3084 and lease['faces']==60 and lease['printQualified'] is False and
         len(lease['sources'])==2 and all(hex64(s) for s in lease['sources']),'lease denied')


def within_job():
    k=ctypes.WinDLL('kernel32',use_last_error=True)
    k.GetCurrentProcess.restype=wintypes.HANDLE
    k.IsProcessInJob.argtypes=(wintypes.HANDLE,wintypes.HANDLE,ctypes.POINTER(wintypes.BOOL))
    member=wintypes.BOOL()
    need(k.IsProcessInJob(k.GetCurrentProcess(),None,ctypes.byref(member)) and member.value and
         sys.flags.isolated and sys.dont_write_bytecode,'missing Windows Job Object isolation')


def run():
    need(sys.platform=='win32' and Path.cwd().resolve()==HERE and HERE.name=='save-guard','private Windows conformance only')
    within_job()
    if sys.argv[1:]==['--guard-leaf']:
        import os
        with (HERE/'guard-leaf.pid').open('x') as f:f.write(str(os.getpid()))
        time.sleep(45)
        return 70
    if sys.argv[1:]==['--guard-probe']:
        return subprocess.run([sys.executable,'-IB',str(Path(__file__).resolve()),'--guard-leaf']).returncode
    need(not sys.argv[1:],'no input arguments permitted')
    lease_file=HERE/'lease.json'
    raw=local_read(lease_file,2048)
    lease=json.loads(raw)
    millis=lambda:time.time_ns()//1_000_000
    lease_valid(lease,millis())
    used=HERE/'used.token'
    with used.open('x') as f:f.write(lease['token'])
    source_tree=HERE.parent/'job'
    need(source_tree.resolve()==source_tree,'untrusted job staging')
    inputs=[local_read(source_tree/('comparable_'+s+'.stl'),n) for s,n in zip('AB',SIZES)]
    need(tuple(map(len,inputs))==SIZES and [hashlib.sha256(b).hexdigest() for b in inputs]==lease['sources'],
         'originals differ from approved sources')
    output=local_read(source_tree/'working-review.stl',3084)
    need(len(output)==3084 and hashlib.sha256(output).hexdigest()==SHA,'audited synthetic result differs')
    result=(HERE.parent/'save-out'/'Synthetic working copy.stl')
    def still_bound():
        need(not (HERE/'cancelled').exists() and local_read(lease_file,2048)==raw and used.read_text()==lease['token'],
             'revoked synthetic lease')
        lease_valid(lease,millis())
    native=runpy.run_path(str(HERE/'ntfs_handle_test_backend.py'))['make_native']()
    need(native(str(result),checksum=SHA,before_commit=still_bound,joined_bytes=output),'commit aborted')
    persisted=local_read(result,3084)
    need(persisted==output,'committed bytes differ')
    print(json.dumps({'schema':'ifs/synthetic-win-ntfs-proof/1','leaseProof':hashlib.sha256(raw).hexdigest(),
        'job':lease['job'],'frame':lease['frame'],'bytes':len(persisted),'faces':60,'sha256':SHA,
        'printQualified':False,'chooserTested':False,'noReplace':True,'openHandle':True,'synthetic':True}))
    return 0


if __name__=='__main__':
    sys.exit(run())

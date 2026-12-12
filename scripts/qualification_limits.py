"""Offline, read-only geometry probes under the Phase I job budget. No server config changes."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
import uuid
import colossus as host
from colossus import jobs, win32api, psutil


def digest(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def child(name, path, sha, mode):
    job = jobs.OpenJobObject(1, False, name)
    jobs.AssignProcessToJobObject(job, win32api.GetCurrentProcess())
    job.Close()
    sys.path.insert(0, str(host.ENGINE.parent))
    import native
    import manifold3d
    import numpy as np
    native.md, native.np = manifold3d, np
    np.seterr(over="raise", invalid="raise", divide="raise")
    native.FACET = np.dtype([("normal", "<f4", (3,)), ("xyz", "<f4", (3, 3)), ("attr", "<u2")])
    record = {}
    try:
        if mode == "stream":
            native.scan(Path(path), sha, record)
        else:
            solid = native.read_solid(Path(path), sha, record)
            assert solid.num_tri() == record["facets"]
        assert sha == record["sha256"]
        record["ok"] = True
    except Exception as exc:
        record.update(ok=False, error=type(exc).__name__ + ": " + str(exc))
    print(json.dumps(record))


def probe(path, sha, mode):
    name = "Local\\Qualification-" + uuid.uuid4().hex
    handle = jobs.CreateJobObject(None, name)
    kind = jobs.JobObjectExtendedLimitInformation
    info = jobs.QueryInformationJobObject(handle, kind)
    info["BasicLimitInformation"]["LimitFlags"] = (
        jobs.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | jobs.JOB_OBJECT_LIMIT_JOB_MEMORY)
    info["JobMemoryLimit"] = host.LIMIT
    jobs.SetInformationJobObject(handle, kind, info)
    start = time.perf_counter()
    try:
        proc = subprocess.Popen([sys.executable, "-B", __file__, "--child", name, str(path), sha, mode],
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                env=dict(os.environ, OPENBLAS_NUM_THREADS="1"))
        try:
            raw, err = proc.communicate(timeout=host.SECONDS)
        except subprocess.TimeoutExpired:
            jobs.TerminateJobObject(handle, 1)
            proc.kill()
            proc.wait()
            raw, err = b"", b"timeout"
        result = json.loads(raw) if raw else dict(ok=False,error=err.decode(errors="replace")[-220:] or "no receipt")
        result.update(seconds=time.perf_counter()-start, exit=proc.returncode,
                      peakCommit=jobs.QueryInformationJobObject(handle, kind)["PeakJobMemoryUsed"])
        return result
    finally:
        handle.Close()


def request(server, size, path=None, sha=None):
    conn = http.client.HTTPConnection(*server.server_address, timeout=120)
    start = time.perf_counter()
    conn.putrequest("POST","/run/"+str(uuid.uuid4()))
    spec = dict(version=1, sourceSha256=sha, operations=[dict(op="component", index=0)])
    for k,v in {"Origin":"http://127.0.0.1:"+str(server.server_port),"X-Colossus":"1",
                "X-Recipe":json.dumps(spec),"Content-Length":str(size),"X-Source-Bytes":str(size)}.items():
        conn.putheader(k,v)
    conn.endheaders()
    sent = 0
    if size <= 60*host.MIB:
        if path:
            with path.open("rb") as f:
                while block := f.read(host.MIB):
                    conn.send(block)
                    sent += len(block)
        else:
            # Invalid exact-limit control for discrimination from the upload gate.
            while sent < size:
                n = min(host.MIB, size-sent)
                conn.send(bytes(n))
                sent += n
    response = conn.getresponse()
    data = response.read()
    conn.close()
    result = dict(declared=size, sent=sent, status=response.status, seconds=time.perf_counter()-start)
    if response.status == 200:
        receipt = json.loads(response.getheader("X-Receipt"))
        assert receipt["source"]["sha256"] == sha and receipt["source"]["bytes"] == size
        assert receipt["output"]["sha256"] == hashlib.sha256(data).hexdigest()
        result.update(peakCommit=receipt["peakCommitBytes"], outFaces=receipt["output"]["facets"])
    else:
        assert response.status == 422 and not response.getheader("X-Receipt")
        result["error"] = data.decode()
    return result


def main(paths):
    with host.LocalServer(("127.0.0.1",0),host.Preview) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            for n in [60*host.MIB,60*host.MIB+1]:
                print(json.dumps(dict(control=request(server,n))),flush=True)
            for path in paths:
                if psutil.virtual_memory().available < host.LIMIT+512*host.MIB:
                    raise RuntimeError("Insufficient free memory")
                size = path.stat().st_size
                sha = digest(path)
                row = dict(sha256=sha,bytes=size)
                if size>60*host.MIB:
                    row["gate"]=request(server,size)
                row["stream"]=probe(path,sha,"stream")
                if row["stream"]["ok"]:
                    row["solidRead"]=probe(path,sha,"solid")
                if size<=60*host.MIB:
                    row["gate"]=request(server,size,path,sha)
                assert digest(path)==sha
                print(json.dumps(row),flush=True)
        finally:
            server.shutdown()


if __name__ == "__main__":
    if sys.argv[1]=="--child":
        child(*sys.argv[2:])
    else:
        main([Path(p).resolve(strict=True) for p in sys.argv[1:]])

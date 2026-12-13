"""Temporary repeated-load controls from a licensed private input, never publish geometry."""
import json
from pathlib import Path
import struct
import sys
import tempfile
import threading
import time
import numpy as np
from qualification_limits import digest, host, probe, request

source = Path(sys.argv[1])
sha = "a78fee60410b038fe047054e461b91fbc9c7049f4ccea8c320301bac4f49fa2d"
assert digest(source) == sha
dtype = np.dtype([("normal", "<f4", (3,)), ("xyz", "<f4", (3, 3)), ("attr", "<u2")])
data = np.fromfile(source,dtype=dtype,offset=84)
assert len(data) == 592252
with host.LocalServer(("127.0.0.1",0),host.Preview) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    for copies in [2,3,12]:
        if host.psutil.virtual_memory().available < 3*1024**3:
            raise RuntimeError("Low free memory")
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            path = folder/"source.stl"
            with path.open("xb") as f:
                f.write(struct.pack("<80sI", b"Synthetic repeat / personal load test", copies*len(data)))
                for i in range(copies):
                    part = data.copy()
                    part["xyz"][:,:,1] += i*80
                    part.tofile(f)
            size = path.stat().st_size
            assert size == 84+copies*len(data)*50
            key = digest(path)
            result = dict(copies=copies, bytes=size, sha256=key)
            result["gate"] = request(server,size,path,key)
            if copies == 3:
                # Isolate upload policy from worker capacity, without modifying the listener.
                spec = dict(version=1,sourceSha256=key, operations=[dict(op="component",index=0)])
                t = time.perf_counter()
                try:
                    out, receipt = host.execute(folder,spec,False,threading.Event())
                    assert receipt["source"]["facets"] == len(data)*copies
                    assert receipt["output"]["sha256"] == digest(out)
                    result["offline"] = receipt
                except ValueError as exc:
                    result["offline"] = dict(error=str(exc), seconds=time.perf_counter()-t)
                    assert not (folder/"verified.stl").exists()
            if copies == 12:
                result["stream"] = probe(path,key,"stream")
                result["solidRead"] = probe(path,key,"solid")
            assert digest(path)==key
            print(json.dumps(result),flush=True)
    recovery = request(server,source.stat().st_size,source,sha)
    assert recovery["status"]==200 and digest(source)==sha
    print(json.dumps(dict(recovery=recovery)),flush=True)
    server.shutdown()

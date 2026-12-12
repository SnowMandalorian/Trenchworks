"""One sequential, read-only pass per private file. Not an index build or topology test."""
import hashlib
import json
import sys
import time
from pathlib import Path

import numpy as np


def scan(path):
    digest = hashlib.sha256()
    start = time.perf_counter()
    dtype = np.dtype([('pad', 'V12'), ('v', '<f4', (3, 3)), ('attr', 'V2')])
    degenerate = 0
    with path.open('rb') as fd:
        header = fd.read(84)
        digest.update(header)
        n = int.from_bytes(header[80:], 'little')
        if n == 0 or path.stat().st_size != n*50+84:
            raise ValueError('invalid triangle table')
        for first in range(0, n, 32768):
            count = min(n-first, 32768)
            chunk = fd.read(count*50)
            digest.update(chunk)
            v = np.frombuffer(chunk, dtype=dtype, count=count)['v'].astype(float)
            if not np.isfinite(v).all():
                raise ValueError('nonfinite')
            a, b, c = v.transpose(1, 0, 2)
            degenerate += int((np.cross(b-a, c-a) == 0).all(axis=1).sum())
    return dict(sha256=digest.hexdigest(), facets=n, zeroArea=degenerate,
                seconds=round(time.perf_counter()-start, 3))


if __name__ == '__main__':
    for filename in sys.argv[1:]:
        print(json.dumps(scan(Path(filename))))

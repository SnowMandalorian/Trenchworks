"""Independent binary readback for the three qualification plates."""
import hashlib
import json
from pathlib import Path
import struct
import sys
from collections import Counter

def inspect(path, count, expected):
    raw = path.read_bytes()
    n = struct.unpack_from("<I", raw, 80)[0]
    assert n == count and len(raw) == 84 + 50*n
    edges = Counter()
    axes = [set(),set(),set()]
    volume = 0
    for i in range(n):
        a,b,c = (struct.unpack_from("<3f",raw,96+i*50+j*12) for j in range(3))
        edges.update([(a,b),(b,c),(c,a)])
        for v in [a,b,c]:
            for axis,value in zip(axes,v):
                axis.add(round(value,4))
        volume += sum(a[j]*(b[(j+1)%3]*c[(j+2)%3]-b[(j+2)%3]*c[(j+1)%3]) for j in range(3))/6
    assert all(n==1 and edges[b,a]==1 and a!=b for (a,b),n in edges.items())
    assert abs(volume-expected)<0.01, (volume,expected)
    assert min(axes[2])==0
    print(json.dumps(dict(file=path.name,facets=count,volume=volume,sha256=hashlib.sha256(raw).hexdigest())))
    return axes

def check(root):
    w,d=13.645744477768076,8.62787353515625
    x,y,z=inspect(root/'01-Seat-and-gauge.stl',40,(w+6)*(d+6)*5.6-w*d*1.6+(w-.4)*(d-.4)*6)
    assert {3,16.6457,27.6457,40.8915}<=x and {3,11.6279,8.2279}<=y and z=={0,4,5.6,6}
    x,y,z=inspect(root/'02-Seam-and-key.stl',68,40*24*4-20.4*8.4*1.95+20*8*1.8)
    assert {9.8,20,28,38.2,14,34}<=x and {7.8,16.2,32,40}<=y and z=={0,1.8,2.05,4}
    x,y,z=inspect(root/'03-East.stl',62,183249.86378)
    assert {0,10.2,180}<=x and {-120,-84.2,-75.8,120}<=y and {0,2.05,4,40,41.6}<=z
    assert {56.2342,69.8799}<=x and {47.0435,55.6714}<=y

if __name__=="__main__":
    check(Path(sys.argv[1]))

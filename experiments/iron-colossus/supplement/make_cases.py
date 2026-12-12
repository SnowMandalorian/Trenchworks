"""Generate identical input for the isolated browser, native and Blender labs.

No network, filesystem paths in recipes, geometry auto-fallback, or production hooks.
Use source-authorized files outside the repository.
"""
from pathlib import Path
import argparse
import hashlib
import json
import math
import struct

FRAME = "544b594bb2a301407e6cfd22f2571a11a2156e11d82385620f6f50a7fc751c4f"
SHRINE = "de75f3aa58ed3da3e27884cd96671ef172c98ce26f1b78510c4f3dda88e91e72"


def exact(path, digest):
    payload = path.read_bytes()
    if hashlib.sha256(payload).hexdigest() != digest:
        raise ValueError(f"Unexpected source hash: {path.name}")
    if len(payload) < 84 or len(payload) != 84 + 50 * struct.unpack_from("<I", payload, 80)[0]:
        raise ValueError("Invalid binary STL framing")
    return payload


def row_major(column_major):
    if len(column_major) != 16 or not all(isinstance(x, (float, int)) and not isinstance(x, bool) and math.isfinite(x) for x in column_major):
        raise ValueError("Expected 16 finite column-major values")
    result = [column_major[c * 4 + r] for r in range(4) for c in range(4)]
    if result[12:16] != [0, 0, 0, 1]:
        raise ValueError("Expected affine homogeneous last row")
    a, b, c, _, d, e, f, _, g, h, i, *_ = result
    det = a * (e*i - f*h) - b * (d*i - f*g) + c * (d*h - e*g)
    if not math.isfinite(det) or det == 0:
        raise ValueError("Singular affine")
    return result


def box():
    v = [(-90,-50,8.125),(90,-50,8.125),(90,50,8.125),(-90,50,8.125),
         (-90,-50,52),(90,-50,52),(90,50,52),(-90,50,52)]
    triangles = [(0,2,1),(0,3,2),(4,5,6),(4,6,7),(0,1,5),(0,5,4),
                 (1,2,6),(1,6,5),(2,3,7),(2,7,6),(3,0,4),(3,4,7)]
    result = bytearray(80) + struct.pack("<I", len(triangles))
    for i, j, k in triangles:
        a, b, c = v[i], v[j], v[k]
        u = [b[n]-a[n] for n in range(3)]
        w = [c[n]-a[n] for n in range(3)]
        cross = [u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]]
        norm = math.sqrt(sum(x*x for x in cross))
        result.extend(struct.pack("<12fH", *(x/norm for x in cross), *a, *b, *c, 0))
    return bytes(result)


def flipped(payload, record=123):
    data = bytearray(payload)
    i = 84 + record*50
    data[i:i+12] = struct.pack("<3f", *(-x for x in struct.unpack("<3f", data[i:i+12])))
    v = i + 24
    data[v:v+24] = data[v+12:v+24] + data[v:v+12]
    return bytes(data)


def job(h, *ops):
    return {"version":1,"sourceSha256":h,"operations":list(ops)}


def write_new(p, payload):
    with p.open("xb") as f:
        f.write(payload)


def run(frame, shrine, out):
    # Complete identity validation precedes any output.
    exact(frame, FRAME)
    memorial = exact(shrine, SHRINE)
    operand = box()
    bad = flipped(memorial)
    t = hashlib.sha256(operand).hexdigest()
    h = hashlib.sha256(bad).hexdigest()
    scale = .03
    transform = {"op":"transform","matrix":row_major(
        [scale,0,0,0,0,scale,0,0,0,0,scale,0,0,0,757.3543701171875*scale,1])}
    jobs = {k:job(FRAME, {"op":k,"toolSha256":t}) for k in ("union","subtract","intersect")}
    jobs.update({"ba272-shrine-transform":job(SHRINE, transform),
                 "ba272-test-hem-cut":job(SHRINE, transform, {"op":"cut","normal":[0,0,1],"point":[0,0,1.5]}),
                 "ba272-fault-transform":job(h, transform),
                 "ba272-fault-explicit-orient":job(h, {"op":"orient"}, transform)})
    out.mkdir(parents=True, exist_ok=False)
    write_new(out/"cap-box.stl", operand)
    write_new(out/"ba272-deliberate-winding-fault.stl", bad)
    for name, data in jobs.items():
        write_new(out/(name+".json"), (json.dumps(data,indent=2)+"\n").encode())


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for name in ("frame","shrine","out"): p.add_argument(name, type=Path)
    a = p.parse_args()
    run(a.frame, a.shrine, a.out)

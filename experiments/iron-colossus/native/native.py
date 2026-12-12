"""Iron Colossus experiment: offline, read-only source, isolated native worker."""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile
import time

import psutil

BLOCK = 16_384
CLOCK = time.perf_counter


def require(ok, message):
    if not ok:
        raise ValueError(message)


def exact(obj, keys):
    require(type(obj) is dict and set(obj) == set(keys.split()), f"expected fields: {keys}")


def unique_pairs(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), "duplicate JSON member")
    return obj


def vector(values, n=3):
    require(type(values) is list and len(values) == n and
            all(type(v) in (int, float) and math.isfinite(v) for v in values),
            f"expected {n} finite numbers")
    return np.asarray(values, dtype=np.float64)


def matrix(op):
    exact(op, "op matrix")
    m = vector(op["matrix"], 16).reshape(4, 4)
    require(np.array_equal(m[3], [0, 0, 0, 1]), "not affine")
    det = np.linalg.det(m[:3, :3])
    require(np.isfinite(det) and det != 0, "invalid or singular transform")
    return m


def digest(v):
    require(isinstance(v, str) and re.fullmatch("[0-9a-f]{64}", v), "invalid SHA-256")
    return v


def scan(source, expected, record, collect=False, stream=None, xform=None):
    """Single read: hash and use exactly the same bytes. No trusting STL metadata."""
    start = CLOCK()
    h = hashlib.sha256()
    with source.open("rb") as f:
        header = f.read(84)
        require(len(header) == 84, "short binary STL header")
        n, = struct.unpack_from("<I", header, 80)
        require(n and 84 + n * 50 == os.fstat(f.fileno()).st_size, "invalid binary STL length")
        h.update(header)
        record.update(facets=n, bytes=84 + 50*n)
        lo, hi = np.full(3, np.inf), np.full(3, -np.inf)
        xyz = np.empty((n*3, 3), np.float32) if collect else None
        if stream:
            stream.write(stl_header(n))
        zeros = 0
        for i in range(0, n, BLOCK):
            count = min(n-i, BLOCK)
            raw = f.read(50 * count)
            require(len(raw) == 50 * count, "STL truncated during read")
            h.update(raw)
            rows = np.frombuffer(raw, dtype=FACET)
            tri = rows["xyz"]
            require(np.isfinite(rows["normal"]).all() and np.isfinite(tri).all(),
                    "nonfinite facet data")
            lo = np.minimum(lo, tri.min(axis=(0, 1)))
            hi = np.maximum(hi, tri.max(axis=(0, 1)))
            p = tri.astype(np.float64)
            normals = np.cross(p[:, 1]-p[:, 0], p[:, 2]-p[:, 0])
            zeros += int(np.count_nonzero(~normals.any(axis=1)))
            if collect:
                xyz[i*3:(i+count)*3] = tri.reshape(-1, 3)
            if stream:
                q = np.einsum("njk,ik->nji", p, xform[:3, :3]) + xform[:3, 3]
                if np.linalg.det(xform[:3, :3]) < 0:
                    q = q[:, [0, 2, 1], :]
                put(stream, q, allow_degenerate=True)
        require(not f.read(1), "STL grew during read")
    record.update(sha256=h.hexdigest(), low=lo.tolist(), high=hi.tolist(), zeroArea=zeros,
                  readSeconds=CLOCK()-start)
    if expected is not None:
        require(h.hexdigest() == expected, "source SHA-256 mismatch")
    return xyz


def check_edges(faces):
    # Pack ascending endpoint IDs and direction in 64 bits. Every undirected
    # edge must occur exactly twice and in opposite directions.
    n = len(faces)
    require(n % 2 == 0 and int(faces.max()) < 2**31, "odd face count or index overflow")
    keys = np.empty(n*3, np.uint64)
    for i in range(3):
        u, v = faces[:, i], faces[:, (i+1) % 3]
        keys[i*n:(i+1)*n] = ((np.minimum(u, v).astype(np.uint64) << 32)
                             | (np.maximum(u, v).astype(np.uint64) << 1)
                             | (u > v))
    keys.sort()
    require(np.array_equal(keys[::2] ^ 1, keys[1::2]) and not (keys[::2] & 1).any(),
            "open, misoriented or non-manifold edge")


def solid_info(s):
    require(s.status() == md.Error.NoError and not s.is_empty(), "kernel error or empty solid")
    vol = float(s.volume())
    require(math.isfinite(vol) and vol > 0, "non-positive signed volume")
    bounds = list(s.bounding_box())
    require(all(math.isfinite(x) for x in bounds), "nonfinite bounds")
    return dict(volumeMm3=vol, facets=s.num_tri(), vertices=s.num_vert(),
                low=bounds[:3], high=bounds[3:])


def read_solid(source, expected, record):
    xyz = scan(source, expected, record, collect=True)
    require(not record["zeroArea"], "degenerate facet; no automatic repair")
    xyz[xyz == 0] = 0.0  # canonicalize signed zero, not a tolerance weld
    start = CLOCK()
    keys, inverse = np.unique(xyz.view("V12").reshape(-1), return_inverse=True)
    del xyz
    require(len(keys) < 2**31, "index overflow")
    verts = keys.view(np.float32).reshape(-1, 3)
    faces = inverse.reshape(-1, 3).astype(np.uint32)
    del inverse
    record.update(indexSeconds=CLOCK()-start, vertices=len(verts))
    start = CLOCK()
    check_edges(faces)
    record["edgesSeconds"] = CLOCK()-start
    start = CLOCK()
    s = md.Manifold(md.Mesh(verts, faces))
    report = solid_info(s)
    require(report["facets"] == record["facets"], "kernel altered input facet count")
    record.update(volumeMm3=report["volumeMm3"], kernelSeconds=CLOCK()-start)
    return s


def apply(s, op, tool, report):
    kind = op["op"]
    if kind == "transform":
        return s.transform(matrix(op)[:3].tolist())
    if kind == "component":
        exact(op, "op index")
        pieces = sorted(s.decompose(), key=lambda p: (-p.volume(), tuple(p.bounding_box())))
        report["components"] = len(pieces)
        i = op["index"]
        require(type(i) is int and 0 <= i < len(pieces), "component index out of range")
        return pieces[i]
    if kind == "cut":
        exact(op, "op normal point")
        n, point = vector(op["normal"]), vector(op["point"])
        length = math.hypot(*n)
        require(math.isfinite(length) and length > 0, "bad plane normal")
        n /= length
        return s.trim_by_plane(n.tolist(), float(n @ point))
    if kind == "crop":
        exact(op, "op min max")
        lo, hi = vector(op["min"]), vector(op["max"])
        require((lo < hi).all(), "invalid crop bounds")
        box = md.Manifold.cube((hi-lo).tolist()).translate(lo.tolist())
        return s ^ box
    if kind in ("union", "subtract", "intersect"):
        exact(op, "op toolSha256")
        require(tool is not None and digest(op["toolSha256"]) == report["tool"]["sha256"],
                "wrong or missing tool")
        return {"union": s.__add__, "subtract": s.__sub__, "intersect": s.__xor__}[kind](tool)
    raise ValueError("unknown operation")


def stl_header(count):
    return struct.pack("<80sI", b"Iron Colossus | EXPERIMENT ONLY | mm Z-up", count)


def put(f, tri, allow_degenerate=False):
    # Compute normals from the actual exported float32 triangles.
    row = np.zeros(len(tri), dtype=FACET)
    row["xyz"] = tri
    p = row["xyz"].astype(np.float64)
    require(np.isfinite(p).all(), "nonfinite result")
    n = np.cross(p[:, 1]-p[:, 0], p[:, 2]-p[:, 0])
    lengths = np.linalg.norm(n, axis=1)
    if not allow_degenerate:
        require((lengths > 0).all(), "degenerate triangle at STL precision")
    lengths[lengths == 0] = 1
    row["normal"] = n / lengths[:, None]
    f.write(row.tobytes())


def export(s, path):
    mesh = s.to_mesh()
    verts, faces = mesh.vert_properties, mesh.tri_verts
    with path.open("xb") as f:
        f.write(stl_header(len(faces)))
        for i in range(0, len(faces), BLOCK):
            put(f, verts[faces[i:i+BLOCK], :3])


def work(args, stage, report):
    global md, np, FACET
    import manifold3d as md
    import numpy as np
    np.seterr(over="raise", invalid="raise", divide="raise")
    FACET = np.dtype([("normal", "<f4", (3,)), ("xyz", "<f4", (3, 3)), ("attr", "<u2")])
    report.update(kernel="manifold3d", version=list(md.version()), numpy=np.__version__,
                  source={}, qualification="experimental only; production validation required")
    if args.scan:
        scan(args.source, None, report["source"])
        report.update(mode="scan", topologyChecked=False)
        return
    recipe = json.loads(args.recipe.read_text("utf-8-sig"), object_pairs_hook=unique_pairs)
    exact(recipe, "version sourceSha256 operations")
    require(type(recipe["version"]) is int and recipe["version"] == 1, "unknown recipe version")
    sha, ops = digest(recipe["sourceSha256"]), recipe["operations"]
    require(type(ops) is list and all(type(op) is dict and type(op.get("op")) is str for op in ops),
            "invalid operations array")
    report.update(steps=[], output={})
    if args.reference:
        require(not args.tool and len(ops) == 1 and ops[0]["op"] == "transform",
                "reference mode requires exactly one transform and no tool")
        m = matrix(ops[0])
        report.update(mode="reference", topologyChecked=False)
        with stage.open("xb") as f:
            scan(args.source, sha, report["source"], stream=f, xform=m)
        report["steps"].append(dict(operation=ops[0], seconds=report["source"]["readSeconds"]))
        scan(stage, None, report["output"])
        return
    report.update(mode="solid", topologyChecked=False)
    s = read_solid(args.source, sha, report["source"])
    tool = None
    tools = [op for op in ops if op["op"] in ("union", "subtract", "intersect")]
    if tools or args.tool:
        require(args.tool and tools, "supply --tool only for Boolean operations")
        report["tool"] = {}
        tool = read_solid(args.tool, digest(tools[0]["toolSha256"]), report["tool"])
    for op in ops:
        start = CLOCK()
        s = apply(s, op, tool, report)
        info = solid_info(s)
        report["steps"].append(dict(operation=op, seconds=CLOCK()-start, **info))
    del tool
    start = CLOCK()
    export(s, stage)
    del s
    report["exportSeconds"] = CLOCK()-start
    read_solid(stage, None, report["output"])
    report["topologyChecked"] = True


def supervise(args, report):
    # Only this parent may publish. Crash, cancellation, or failed readback
    # discards private staged output. No paths are taken from the recipe.
    out = args.output
    if out:
        require(not out.exists(), "output already exists")
        require(out.suffix.lower() == ".stl", "use an STL destination")
        require(not args.reference or out.name.lower().endswith(".reference.stl"),
                "reference mode requires a .reference.stl filename")
    with tempfile.TemporaryDirectory(dir=out.parent if out else None) as folder:
        stage = Path(folder) / "result.stl"
        with tempfile.TemporaryFile() as log:
            child = subprocess.Popen([sys.executable, __file__, *sys.argv[1:]],
                                     env={**os.environ, "_IC_WORKER": str(stage),
                                          "OPENBLAS_NUM_THREADS": "1"},
                                     stdout=log, stderr=subprocess.DEVNULL)
            start, peak, threads = CLOCK(), 0, 0
            try:
                proc = psutil.Process(child.pid)
                while child.poll() is None:
                    try:
                        peak = max(peak, proc.memory_info().rss)
                        threads = max(threads, proc.num_threads())
                    except psutil.NoSuchProcess:
                        break
                    if args.timeout and CLOCK()-start >= args.timeout:
                        raise TimeoutError("worker timeout")
                    if args.max_rss_mib and peak > args.max_rss_mib * 2**20:
                        raise MemoryError("sampled worker RSS exceeded budget")
                    time.sleep(.01)
                child.wait()
            finally:
                if child.poll() is None:
                    child.kill()
                    child.wait()
                report.update(sampledPeakRssBytes=peak, sampledPeakThreads=threads,
                              workerWallSeconds=CLOCK()-start)
            log.seek(0)
            result = log.read()
            require(result, f"worker exited {child.returncode} without a receipt")
            report.update(json.loads(result))
            if report.get("ok") and child.returncode == 0:
                if out:
                    os.link(stage, out)  # same-filesystem, no-clobber publication
            else:
                report["ok"] = False


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path)
    p.add_argument("recipe", type=Path, nargs="?")
    p.add_argument("output", type=Path, nargs="?")
    p.add_argument("--tool", type=Path)
    modes = p.add_mutually_exclusive_group()
    modes.add_argument("--reference", action="store_true")
    modes.add_argument("--scan", action="store_true")
    p.add_argument("--max-rss-mib", type=float, help="sampled abort threshold, not a sandbox")
    p.add_argument("--timeout", type=float, help="worker wall seconds")
    args = p.parse_args()
    result = {"ok": False}
    try:
        for limit in (args.max_rss_mib, args.timeout):
            require(limit is None or (math.isfinite(limit) and limit > 0), "invalid budget")
        if args.scan:
            require(not (args.tool or args.recipe or args.output), "scan accepts only input STL")
        else:
            require(args.recipe and args.output, "missing recipe or destination")
        stage = os.environ.get("_IC_WORKER")
        if stage:
            work(args, Path(stage), result)
            result["ok"] = True
        else:
            supervise(args, result)
    except KeyboardInterrupt:
        result.update(ok=False, error="cancelled")
    except Exception as e:
        result.update(ok=False, error=f"{type(e).__name__}: {e}")
    print(json.dumps(result, sort_keys=True, allow_nan=False))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())

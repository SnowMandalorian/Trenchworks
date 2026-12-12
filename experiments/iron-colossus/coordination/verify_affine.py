"""Check that an experimental binary STL retains source facets after a declared affine.
This is not a topology, print, or baseline production validator.
"""
import argparse
import hashlib
import json
import struct

import numpy as np

RECORD = np.dtype([("normal", "<f4", (3,)), ("vertices", "<f4", (3, 3)), ("attr", "<u2")])
BATCH = 32_768


def digest(f):
    f.seek(0)
    result = hashlib.file_digest(f, "sha256").hexdigest()
    f.seek(0)
    return result


def count(f):
    header = f.read(84)
    if len(header) != 84:
        raise ValueError("Missing STL header")
    n = struct.unpack_from("<I", header, 80)[0]
    f.seek(0, 2)
    if f.tell() != 84 + n * RECORD.itemsize or not n:
        raise ValueError("Invalid binary STL size")
    f.seek(84)
    return n


def check(source, output, expected_hash, matrix, tolerance):
    matrix = np.array(matrix, dtype=np.float64).reshape(4, 4)
    if not np.isfinite(matrix).all() or not np.array_equal(matrix[3], [0, 0, 0, 1]):
        raise ValueError("Non-finite or non-affine matrix")
    linear = matrix[:3, :3]
    det = np.linalg.det(linear)
    if not np.isfinite(det) or det == 0:
        raise ValueError("Singular transform")
    source_hash, output_hash = digest(source), digest(output)
    if source_hash != expected_hash:
        raise ValueError("Source hash mismatch")
    n = count(source)
    if count(output) != n:
        raise ValueError("Facet count changed")
    peak = 0.0
    for i in range(0, n, BATCH):
        k = min(BATCH, n - i)
        src = np.frombuffer(source.read(k * RECORD.itemsize), dtype=RECORD)["vertices"]
        dst = np.frombuffer(output.read(k * RECORD.itemsize), dtype=RECORD)["vertices"]
        expected = src.astype(np.float64) @ linear.T + matrix[:3, 3]
        if det < 0:
            expected = expected[:, [0, 2, 1], :]
        if not np.isfinite(expected).all() or not np.isfinite(dst).all():
            raise ValueError("Non-finite geometry")
        # Accept orientation-preserving cyclic rotations, never reversed winding.
        errors = [np.max(np.abs(expected - np.roll(dst, shift, axis=1)), axis=(1, 2)) for shift in range(3)]
        peak = max(peak, float(np.max(np.minimum.reduce(errors))))
    return {"ok": peak <= tolerance, "facets": n, "sourceSha256": source_hash,
            "outputSha256": output_hash, "maxVertexAxisErrorMm": peak,
            "toleranceMm": tolerance, "qualification": "ordered affine preservation only"}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=argparse.FileType("rb"))
    parser.add_argument("recipe", type=argparse.FileType("r", encoding="utf-8"))
    parser.add_argument("output", type=argparse.FileType("rb"))
    parser.add_argument("--tolerance-mm", type=float, default=0.00002)
    args = parser.parse_args()
    if not np.isfinite(args.tolerance_mm) or args.tolerance_mm < 0:
        parser.error("tolerance must be finite and nonnegative")
    recipe = json.load(args.recipe)
    ops = recipe["operations"]
    if recipe["version"] != 1 or len(ops) != 1 or ops[0]["op"] != "transform":
        raise SystemExit("Expected one v1 transform operation")
    result = check(args.source, args.output, recipe["sourceSha256"], ops[0]["matrix"], args.tolerance_mm)
    print(json.dumps(result, sort_keys=True))
    raise SystemExit(0 if result["ok"] else 1)

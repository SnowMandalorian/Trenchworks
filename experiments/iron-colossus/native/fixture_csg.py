"""Repeat positive-volume CSG and serialized readback on an external, digest-pinned floor."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import tempfile

import manifold3d as md

from test_native import CLI, sha, write


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("floor", type=Path)
    args = p.parse_args()
    src = args.floor
    origin = sha(src)
    if origin != "77099d0aa6571206ba9681894eb67ece6c2d18a7ae7b2e0e7922747025041390":
        raise ValueError("Use the measured OpenForge circle_floor_1 binary listed in README")
    with tempfile.TemporaryDirectory() as td:
        d = Path(td)
        tool, job = d/"block.stl", d/"job.json"
        write(tool, md.Manifold.cube((8, 9, 5)).translate((46, 45, -3)))
        for op in ("union", "subtract", "intersect"):
            out = d/(op+".stl")
            recipe = dict(version=1, sourceSha256=origin,
                          operations=[dict(op=op, toolSha256=sha(tool))])
            job.write_text(json.dumps(recipe), encoding="utf-8")
            result = subprocess.run([sys.executable, CLI, src, job, out, "--tool", tool,
                                     "--timeout", "60", "--max-rss-mib", "1500"],
                                    capture_output=True, text=True)
            r = json.loads(result.stdout)
            print(json.dumps(dict(case=op, **r)), flush=True)
            if not r["ok"] or sha(out) != r["output"]["sha256"] or sha(src) != origin:
                raise ValueError(f"{op} failed or digest mismatch")
            expected = dict(union=r["source"]["volumeMm3"]+216,
                            subtract=r["source"]["volumeMm3"]-144, intersect=144)
            if abs(r["output"]["volumeMm3"]-expected[op]) > 0.01:
                raise ValueError("unexpected CSG volume")


if __name__ == "__main__":
    main()

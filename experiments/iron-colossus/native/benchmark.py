"""Reproducible private benchmark runner. Prints JSONL receipts. No source paths in reports."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

CLI = Path(__file__).with_name("native.py")
POSE = dict(op="transform", matrix=[1, 0, 0, 10, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])


def run(command, name):
    res = subprocess.run([sys.executable, CLI, *command], capture_output=True, text=True)
    record = json.loads(res.stdout)
    print(json.dumps(dict(case=name, **record), allow_nan=False), flush=True)
    return record


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("sources", nargs="+", type=Path)
    p.add_argument("--modes", default="scan,reference,solid,cut,crop,component")
    p.add_argument("--max-rss-mib", default="1800")
    p.add_argument("--timeout", default="90")
    args = p.parse_args()
    budget = ["--max-rss-mib", args.max_rss_mib, "--timeout", args.timeout]
    for source in args.sources:
        with source.open("rb") as f:
            sha = hashlib.file_digest(f, "sha256").hexdigest()
        scan = run([source, "--scan", *budget], "scan")
        if not scan["ok"]:
            continue
        assert scan["source"]["sha256"] == sha
        lo, hi = scan["source"]["low"], scan["source"]["high"]
        mid = [(a+b)/2 for a, b in zip(lo, hi)]
        jobs = dict(reference=[POSE], solid=[POSE],
                    cut=[dict(op="cut", normal=[0, 0, 1], point=mid)],
                    crop=[dict(op="crop", min=lo, max=[mid[0], hi[1], hi[2]])],
                    component=[dict(op="component", index=0)])
        for case in args.modes.split(","):
            if case == "scan":
                continue
            with tempfile.TemporaryDirectory() as td:
                job = Path(td)/"job.json"
                job.write_text(json.dumps(dict(version=1, sourceSha256=sha, operations=jobs[case])),
                               encoding="utf-8")
                ref = case == "reference"
                result = Path(td)/("out.reference.stl" if ref else "out.stl")
                rec = run([source, job, result, *(["--reference"] if ref else []), *budget], case)
                assert rec["ok"] == result.exists()
                if rec["ok"]:
                    with result.open("rb") as f:
                        assert hashlib.file_digest(f, "sha256").hexdigest() == rec["output"]["sha256"]
                    if case in ("reference", "solid"):
                        assert rec["source"]["facets"] == rec["output"]["facets"]
        with source.open("rb") as f:
            assert hashlib.file_digest(f, "sha256").hexdigest() == sha


if __name__ == "__main__":
    main()

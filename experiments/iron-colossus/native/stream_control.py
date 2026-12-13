"""Synthetic throughput only: 5M repeated valid facet records, not a solid."""
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

with tempfile.TemporaryDirectory() as td:
    p = Path(td) / "repeated.stl"
    row = struct.pack("<12fH", 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0)
    with p.open("wb") as f:
        f.write(struct.pack("<80sI", b"not solid", 5_000_000))
        for _ in range(500):
            f.write(row * 10_000)
    subprocess.run([sys.executable, Path(__file__).with_name("benchmark.py"),
                    "--modes", "reference", p], check=True)

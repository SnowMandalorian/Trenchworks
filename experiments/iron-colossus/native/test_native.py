"""Black-box controls run the public CLI, including process failure recovery."""
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest

import manifold3d as md
import numpy as np

CLI = Path(__file__).with_name("native.py")
MIRROR = [-1, 0, 0, 3, 0, 2, 0, 1, 0, 0, 1, -1, 0, 0, 0, 1]


def write(path, solid):
    m = solid.to_mesh()
    with path.open("wb") as f:
        f.write(struct.pack("<80sI", b"fixture", len(m.tri_verts)))
        for t in m.vert_properties[m.tri_verts]:
            f.write(struct.pack("<12fH", 0, 0, 0, *t.flat, 0))


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


class Cli(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.source = self.base / "in.stl"
        self.tool = self.base / "tool.stl"
        self.job = self.base / "job.json"
        self.out = self.base / "out.stl"
        self.s = md.Manifold.cube((2, 2, 2))
        write(self.source, self.s)
        write(self.tool, self.s.translate((1, 0, 0)))

    def call(self, ops, *flags, ok=True, custom_sha=None):
        before = sha(self.source)
        self.job.write_text(json.dumps(dict(version=1, sourceSha256=custom_sha or before,
                                            operations=ops)), encoding="utf-8")
        result = subprocess.run([sys.executable, CLI, self.source, self.job, self.out, *flags],
                                text=True, capture_output=True, timeout=30)
        receipt = json.loads(result.stdout)
        self.assertEqual(before, sha(self.source))
        self.assertEqual(result.returncode, 0 if ok else 1, receipt)
        self.assertEqual(receipt["ok"], ok)
        if ok:
            self.assertEqual(receipt["output"]["sha256"], sha(self.out))
        return receipt

    def test_mirror_scale_translate(self):
        r = self.call([dict(op="transform", matrix=MIRROR)])
        self.assertTrue(r["topologyChecked"])
        self.assertEqual(r["output"]["low"], [1, 1, -1])
        self.assertEqual(r["output"]["high"], [3, 5, 1])
        self.assertAlmostEqual(r["output"]["volumeMm3"], 16)

    def test_component_and_plane(self):
        write(self.source, self.s + md.Manifold.cube().translate((4, 0, 0)))
        r = self.call([dict(op="component", index=0),
                       dict(op="cut", point=[0, 0, .5], normal=[0, 0, 14])])
        self.assertEqual(r["components"], 2)
        self.assertAlmostEqual(r["output"]["volumeMm3"], 6)
        self.assertEqual(r["output"]["low"][2], .5)

    def test_crop(self):
        r = self.call([dict(op="crop", min=[1, .5, .5], max=[3, 2, 1.5])])
        self.assertAlmostEqual(r["output"]["volumeMm3"], 1.5)

    def test_csg(self):
        for name, expected in (("union", 12), ("subtract", 4), ("intersect", 4)):
            self.out = self.base / (name + ".stl")
            r = self.call([dict(op=name, toolSha256=sha(self.tool))], "--tool", self.tool)
            self.assertAlmostEqual(r["output"]["volumeMm3"], expected)

    def test_nonfinite_header_and_facet(self):
        original = self.source.read_bytes()
        for bad in [original[:-1], original+b"x", original[:84]+struct.pack("<f", np.nan)+original[88:],
                    original[:96]+struct.pack("<f", np.inf)+original[100:]]:
            self.source.write_bytes(bad)
            self.call([], ok=False)
            self.assertFalse(self.out.exists())

    def test_open_mesh_rejected_and_explicit_reference(self):
        data = bytearray(self.source.read_bytes()[:-50])
        struct.pack_into("<I", data, 80, 11)
        self.source.write_bytes(data)
        self.call([], ok=False)
        self.assertFalse(self.out.exists())
        self.out = self.base / "test.reference.stl"
        r = self.call([dict(op="transform", matrix=MIRROR)], "--reference")
        self.assertEqual(r["output"]["facets"], 11)
        self.assertFalse(r["topologyChecked"])

    def test_refuse_unsafe_jobs(self):
        for ops in [[dict(op="cut", point=[0]*3, normal=[0]*3)],
                    [dict(op="cut", point=[3]*3, normal=[0, 0, 1])],
                    [dict(op="transform", matrix=[0]*16)],
                    [dict(op="component", index=-1)], [dict(op="fallbackToProxy")],
                    [dict(op="crop", min=[1,1,1], max=[0,0,0])]]:
            self.call(ops, ok=False)
            self.assertFalse(self.out.exists())
        self.call([], custom_sha="0"*64, ok=False)
        self.call([dict(op="union", toolSha256="0"*64)], "--tool", self.tool, ok=False)
        self.assertFalse(self.out.exists())

    def test_no_clobber(self):
        self.out.write_bytes(b"original")
        self.call([], ok=False)
        self.assertEqual(self.out.read_bytes(), b"original")
        self.out = self.source
        self.call([], ok=False)

    def test_cancel_and_recover(self):
        self.call([], "--timeout", "0.000001", ok=False)
        self.assertFalse(self.out.exists())
        self.call([], "--max-rss-mib", ".0001", ok=False)
        self.assertFalse(self.out.exists())
        self.assertAlmostEqual(self.call([])["output"]["volumeMm3"], 8)

    def test_repository_irregular_fixture(self):
        self.source = CLI.resolve().parents[3] / "examples/iron-foundry/ruin-and-pier.stl"
        r = self.call([dict(op="component", index=0),
                       dict(op="cut", point=[0, 0, 3.25], normal=[0, 0, 1])])
        self.assertEqual(r["components"], 2)
        self.assertEqual(r["output"]["low"][2], 3.25)
        self.assertEqual(r["output"]["facets"], 1052)


if __name__ == "__main__":
    unittest.main(verbosity=2)

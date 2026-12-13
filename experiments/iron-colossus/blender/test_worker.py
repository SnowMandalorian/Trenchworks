"""End-to-end contract tests. Set BLENDER to the local binary and run with Python."""
from pathlib import Path
import hashlib
import json
import math
import struct
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parent


def cube(x0=0., x1=10., invert=False):
    points = [(x, y, z) for z in (0., 10.) for y in (0., 10.) for x in (x0, x1)]
    sides = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4),
             (1, 3, 7, 5), (2, 6, 7, 3), (0, 4, 6, 2)]
    faces = []
    for a, b, c, d in sides:
        for ids in [(a, b, c), (a, c, d)]:
            if invert:
                ids = ids[::-1]
            faces.append(struct.pack('<12fH', 0, 0, 0, *points[ids[0]], *points[ids[1]],
                                     *points[ids[2]], 0))
    return b''.join(faces)


def stl(facets):
    return bytes(80) + struct.pack('<I', len(facets)//50) + facets


def sha(data):
    return hashlib.sha256(data).hexdigest()


class Worker(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)

    def job(self, steps, *, data=stl(cube()), tool=None, fail=None, flags=(), **options):
        source = self.base/'source.stl'
        source.write_bytes(data)
        recipe = self.base/'job.json'
        spec = dict(version=1, sourceSha256=sha(data), operations=steps)
        spec.update(options)
        recipe.write_text(json.dumps(spec))
        result = self.base/'result'
        cmd = [sys.executable, str(ROOT/'run.py'), str(recipe), str(source), str(result), *flags]
        if tool is not None:
            dest = self.base/'second.stl'
            dest.write_bytes(tool)
            cmd.extend(['--operand', str(dest)])
        rc = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
        self.assertEqual(source.read_bytes(), data)
        if fail is not None:
            self.assertNotEqual(rc.returncode, 0)
            self.assertIn(fail, rc.stderr)
            self.assertFalse(result.exists())
            self.assertFalse(list(self.base.glob('.blender-job-*')))
            return
        self.assertEqual(rc.returncode, 0, rc.stderr)
        report = json.loads((result/'receipt.json').read_text())
        self.assertFalse(report['printQualified'])
        self.assertEqual(report['recipe'], spec)
        if options.get('inspectOnly'):
            self.assertFalse((result/'candidate.stl').exists())
            return report
        out = result/'candidate.stl'
        self.assertEqual(sha(out.read_bytes()), report['export']['sha256'])
        mesh = report['export']['mesh']
        self.assertTrue(mesh['edgeVolumePass'])
        self.assertEqual(out.stat().st_size, mesh['triangles'] * 50 + 84)
        return mesh

    def test_component_mirror_scale_rotate_and_ground(self):
        mesh = self.job([dict(op='component', index=1), dict(op='transform', matrix=[
            0, 2, 0, 1, 1, 0, 0, 2, 0, 0, 1, 3, 0, 0, 0, 1]), dict(op='ground')],
            data=stl(cube() + cube(20, 25)))
        self.assertEqual(mesh['bounds'], [[1, 22, 0], [21, 27, 10]])
        self.assertAlmostEqual(mesh['signedMm3'], 1000)

    def test_plane_and_crop(self):
        mesh = self.job([dict(op='cut', point=[0, 0, 3], normal=[0, 0, 2]),
                         dict(op='crop', min=[2, 2, -1], max=[9, 8, 12])])
        self.assertEqual(mesh['bounds'], [[2, 2, 3], [9, 8, 10]])
        self.assertAlmostEqual(mesh['signedMm3'], 294)

    def test_union(self):
        t = stl(cube(5, 15))
        mesh = self.job([dict(op='union', toolSha256=sha(t))], tool=t)
        self.assertAlmostEqual(mesh['signedMm3'], 1500)

    def test_subtract(self):
        t = stl(cube(5, 15))
        mesh = self.job([dict(op='subtract', toolSha256=sha(t))], tool=t)
        self.assertAlmostEqual(mesh['signedMm3'], 500)

    def test_opt_in_normal_repair(self):
        self.job([], data=stl(cube(invert=True)), fail='positively wound')
        mesh = self.job([dict(op='orient')], data=stl(cube(invert=True)))
        self.assertAlmostEqual(mesh['signedMm3'], 1000)

    def test_malformed(self):
        self.job([], data=stl(cube())[:-1], fail='complete binary STL')
        self.job([], data=stl(cube(math.nan)), fail='Nonfinite')
        self.job([], sourceSha256='a'*64, fail='SHA-256 mismatch')
        self.job([dict(op='ground', bogus=True)], fail='Unknown operation')
        self.job([], data=stl(cube()[50:]), fail='positively wound')
        self.job([dict(op='cut', point=[1, 0, 0], normal=[0, 0, 0])], fail='Zero plane')

    def test_timeout_and_retry(self):
        self.job([], flags=['--timeout', '0.00001'], fail='TimeoutExpired')
        self.assertEqual(self.job([])['triangles'], 12)

    def test_no_silent_deduplication(self):
        data = stl(cube()+cube()[:50])
        self.job([], data=data, fail='Importer changed facet count')
        inspection = self.job([], data=data, inspectOnly=True)
        self.assertEqual(inspection['source']['triangles'], 13)
        self.assertEqual(inspection['source']['branchingEdges'], 3)
        self.assertEqual(inspection['inspectionMode'], 'raw-fallback')


if __name__ == '__main__':
    unittest.main(verbosity=2)

"""Behavioral and negative controls. Execute using blender --background --python-exit-code 2 --python ..."""
import importlib.util, pathlib, struct, tempfile, unittest
import numpy as np
P=pathlib.Path
spec=importlib.util.spec_from_file_location("fidelity",P(__file__).with_name("fidelity.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
V=np.array([[0,0,0],[2,0,0],[0,2,0],[0,0,2]],dtype='f')
F=np.array([[0,2,1],[0,1,3],[0,3,2],[1,2,3]],dtype='i')

class Controls(unittest.TestCase):
    def test_stl_roundtrip_identity_and_units(self):
        with tempfile.TemporaryDirectory() as d:
            p=P(d)/'control.stl';m.save_stl(p,V,F); h=m.sha(p);v,f=m.load_stl(p,2)
            np.testing.assert_array_equal(v[f],2*V[F]);self.assertEqual(h,m.sha(p))
            self.assertEqual(p.stat().st_size,84+50*4)
            with self.assertRaises(FileExistsError):m.save_stl(p,V,F)
    def test_known_half_mm_offset_and_identity(self):
        v=V[:3];f=np.array([[0,1,2]]);b=m.tree(v,f)
        q,ix=m.sample(v,f,np.array([2.0]),2048,4407)
        self.assertLess(m.measured(q,b)['maxSampleMm'],1e-5)
        r=m.measured(q+[0,0,.5],b);self.assertAlmostEqual(r['maxSampleMm'],.5,places=5)
        self.assertAlmostEqual(r['p50Mm'],.5,places=5)
    def test_dropped_shell_requires_both_directions(self):
        v=np.vstack([V,V+[8,0,0]]);f=np.vstack([F,F+4]);a=m.topo(v,f)[1]
        oa,ia=m.sample(v,f,a,2048,4407);cb,ib=m.sample(V,F,m.topo(V,F)[1],2048,4408)
        self.assertGreater(m.measured(oa,m.tree(V,F))['maxSampleMm'],7)
        self.assertLess(m.measured(cb,m.tree(v,f))['maxSampleMm'],1e-5)
        self.assertEqual(m.topo(v,f)[0]['edgeConnectedIslands'],2)
    def test_edge_connected_not_vertex_connected(self):
        v=np.vstack([V,[[-1,0,0],[0,-1,0],[0,0,-1]]]); f=np.vstack([F,np.array([0,4,5,6])[F]])
        self.assertEqual(m.topo(v,f)[0]['edgeConnectedIslands'],2)
        self.assertEqual(m.topo(V,F[:-1])[0]['boundaryEdges'],3)
    def test_reject_truncated_and_nonfinite(self):
        with tempfile.TemporaryDirectory() as d:
            p=P(d)/'bad.stl';p.write_bytes(b'x')
            with self.assertRaisesRegex(ValueError,'truncated'):m.load_stl(p,1)
            p.write_bytes(bytes(80)+struct.pack('<I',5)+bytes(50))
            with self.assertRaisesRegex(ValueError,'count'):m.load_stl(p,1)
            p.write_bytes(bytes(80)+struct.pack('<I',1)+struct.pack('<f',float('nan'))+bytes(46))
            with self.assertRaisesRegex(ValueError,'nonfinite'):m.load_stl(p,1)
    def test_seed_repeat(self):
        w=m.topo(V,F)[1];a,_=m.sample(V,F,w,128,3);b,_=m.sample(V,F,w,128,3)
        np.testing.assert_array_equal(a,b)
if __name__=='__main__':
    suite=unittest.defaultTestLoader.loadTestsFromTestCase(Controls)
    if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful():raise RuntimeError('controls failed')

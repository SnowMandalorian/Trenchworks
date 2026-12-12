"""Synthetic mathematical controls only. Run with Python, NumPy and SciPy."""
import pathlib, struct, sys, tempfile, unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parent))
from edit_band import *

class TestEditBand(unittest.TestCase):
    def test_analytic_area(self):
        t=np.array([[[0.,0,0],[4,0,0],[0,4,0]]])
        self.assertAlmostEqual(sum(area(halfspace(t,0,1,1))),4.5)
        self.assertAlmostEqual(sum(area(halfspace(t,0,-1,1))),3.5)
        v=halfspace(halfspace(t,0,1,1),1,1,1)
        self.assertAlmostEqual(sum(area(v)),2)
    def test_sparse_buckets_against_exhaustive_and_skinny_plane(self):
        rng=np.random.default_rng(1707)
        t=rng.normal(size=(510,3,3))*rng.uniform(.25,22,(510,1,1))
        t=np.concatenate((t,[[[-70,0,32],[70,0,32],[70,.00004,32]]]))
        q=np.concatenate((rng.normal(size=(47,3)),[[65,.000005,32]]))
        with tempfile.TemporaryDirectory() as td:
            p=P(td)/"s.stl"; r=np.zeros(len(t),STL);r["v"]=t;p.write_bytes(bytes(80)+struct.pack("<I",len(t))+r.tobytes())
            t=r["v"].astype(float)
            right=np.array([np.min(point_triangle(np.broadcast_to(pt,(len(t),3)),t)) for pt in q])
            self.assertLess(right[-1],1e-10)
            check=nearest(q,p,[0]*3,[(0,1,-1000)])
            self.assertAlmostEqual(max(right),check["sampleMaxMm"],places=12)
            self.assertAlmostEqual(np.quantile(right,.95),check["p95Mm"],places=12)
    def test_outside_and_inside_damage(self):
        base=np.array([[[0.,0,0],[4,0,0],[0,4,0]],[[-5,0,0],[-4,0,0],[-5,1,0]]])
        def stl(p,t):
            r=np.zeros(len(t),STL);r["v"]=t;p.write_bytes(bytes(80)+struct.pack("<I",len(t))+r.tobytes());return p
        with tempfile.TemporaryDirectory() as td:
            p=P(td); s=stl(p/'src',base); t=base.copy(); t[1,:,2]+=2
            c=stl(p/'out',t)
            def run(offset=[0,0,0]):return compare(s,c,digest(s),digest(c),offset,[(0,1,1)],128)
            self.assertLess(run()["sourceToCandidate"]["sampleMaxMm"],1e-5)
            t[0,:,2]=1;stl(c,t)
            bad=run();self.assertAlmostEqual(bad["areaDeltaMm2"],0);self.assertAlmostEqual(bad["candidateToSource"]["sampleMaxMm"],1,places=5)
            self.assertLess(run([0,0,-1])["sourceToCandidate"]["sampleMaxMm"],1e-5)
            with self.assertRaisesRegex(ValueError,"SHA-256"):compare(s,c,"0"*64,digest(c),[0]*3,[(0,1,1)])
            with self.assertRaisesRegex(ValueError,"no positive"):compare(s,c,digest(s),digest(c),[0]*3,[(0,1,6)])
if __name__=="__main__":
    if not unittest.main(argv=[__file__],exit=False).result.wasSuccessful(): raise SystemExit(1)

import unittest
import numpy as np
from audit import inspect

class AuditTests(unittest.TestCase):
    def setUp(self):
        p=np.array([[0,0,0],[1,0,0],[0,1,0],[0,0,1]],dtype=float)
        self.facets=p[np.array([[0,2,1],[0,1,3],[1,2,3],[2,0,3]])]
    def test_a_positive_tetrahedron(self):
        r=inspect(self.facets)
        self.assertAlmostEqual(r['signedVolumeMm3'],1/6)
        self.assertEqual((r['openEdges'],r['highIncidenceEdges'],r['sameDirectionPairs']),(0,0,0))
    def test_lost_face(self): self.assertEqual(inspect(self.facets[:3])['openEdges'],3)
    def test_reversed_face(self):
        a=self.facets.copy();a[0]=a[0][::-1]
        self.assertEqual(inspect(a)['sameDirectionPairs'],3)
    def test_extra_face(self): self.assertEqual(inspect(np.concatenate([self.facets,self.facets[:1]]))['highIncidenceEdges'],3)
if __name__=='__main__':unittest.main()

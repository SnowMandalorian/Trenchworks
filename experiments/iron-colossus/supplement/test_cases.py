import hashlib
import struct
import unittest
from make_cases import box, flipped, row_major


class Cases(unittest.TestCase):
    def test_affine_mapping_moves_xyz(self):
        matrix = row_major([2,0,0,0,0,3,0,0,0,0,4,0,7,8,9,1])
        self.assertEqual(matrix, [2,0,0,7,0,3,0,8,0,0,4,9,0,0,0,1])

    def test_singular_projective_and_boolean_are_refused(self):
        for bad in ([0]*15+[1], [1]*16, [True]*16, [float("inf")]*16):
            with self.assertRaises(ValueError):
                row_major(bad)

    def test_operand_bytes_and_single_record_control(self):
        original = box()
        self.assertEqual(hashlib.sha256(original).hexdigest(), "c00c545089a4e1044a6340dfcb79847aaa1a517c87af10079eae23b857f7dde7")
        self.assertEqual(struct.unpack_from("<I", original, 80)[0],12)
        changed = flipped(original, 3)
        self.assertEqual(changed[:234],original[:234])
        self.assertEqual(changed[284:],original[284:])
        self.assertNotEqual(changed[234:284], original[234:284])
        self.assertEqual(flipped(changed, 3),original)


if __name__ == "__main__":
    unittest.main()

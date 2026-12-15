"""Independent disk check rejects malformed and unfused negative controls."""
import struct
import unittest

from candidate_smoke import box, inspect


class DiskInspection(unittest.TestCase):
    def test_missing_face(self):
        data = bytearray(box(10,10)[:-50])
        with self.assertRaisesRegex(ValueError, 'length'):
            inspect(data)
        struct.pack_into('<I', data, 80, 11)
        with self.assertRaisesRegex(ValueError, 'edge pairing'):
            inspect(data)

    def test_unchanged_or_duplicated_mesh_is_not_a_union(self):
        data = bytearray(box(10,10))
        with self.assertRaisesRegex(ValueError, 'Wrong synthetic union'):
            inspect(data)
        data.extend(data[84:])
        struct.pack_into('<I', data, 80, 24)
        with self.assertRaisesRegex(ValueError, 'edge pairing'):
            inspect(data)

    def test_concatenation_is_not_a_union(self):
        a, b = bytearray(box(10,10)), bytearray(box(8,7))
        for row in range(12):
            for point in range(3):
                pos = 96 + 50*row + 12*point
                struct.pack_into('<f', b, pos, struct.unpack_from('<f', b, pos)[0]+7)
        struct.pack_into('<I', a, 80, 24)
        with self.assertRaisesRegex(ValueError, 'Disconnected'):
            inspect(a + b[84:])


if __name__ == '__main__':
    unittest.main()

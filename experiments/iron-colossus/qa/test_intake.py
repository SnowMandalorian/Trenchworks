import unittest
import struct
from pathlib import Path
from tempfile import TemporaryDirectory
from intake import scan


class Intake(unittest.TestCase):
    def test_corruption(self):
        # One analytical triangle; neither a usable model nor a performance fixture.
        with TemporaryDirectory() as folder:
            f = Path(folder)/'control.stl'
            original = bytes(80) + struct.pack('<I12fH', 1, 0,0,1, 0,0,0, 1,0,0, 0,1,0, 0)
            f.write_bytes(original)
            self.assertEqual(scan(f)['zeroArea'], 0)
            f.write_bytes(original[:-1])
            with self.assertRaisesRegex(ValueError, 'table'):
                scan(f)
            f.write_bytes(original[:96]+struct.pack('<f', float('nan'))+original[100:])
            with self.assertRaisesRegex(ValueError, 'nonfinite'):
                scan(f)
            f.write_bytes(original[:120]+bytes(12)+original[132:])
            self.assertEqual(scan(f)['zeroArea'], 1)


if __name__ == '__main__':
    unittest.main()

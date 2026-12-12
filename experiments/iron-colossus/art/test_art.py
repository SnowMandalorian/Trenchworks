"""Small deterministic checks that don't require Blender or the source library."""
import copy
import unittest

from verify import MANIFEST, validate_pose


class ArtTests(unittest.TestCase):
    def setUp(self):
        self.instance = {
            "asset": "arch",
            "recipe": {
                "version": 1, "sourceSha256": MANIFEST["arch"]["sha256"],
                "operations": [{"op": "transform", "matrix": [
                    1, 0, 0, -4,
                    0, 1, 0, 21,
                    0, 0, 1, 0,
                    0, 0, 0, 1]}],
            },
        }

    def test_retrievable_manifest(self):
        self.assertEqual(len({asset["sha256"] for asset in MANIFEST.values()}), 25)
        for asset in MANIFEST.values():
            self.assertTrue(asset["artist"] and asset["terms"])
            self.assertTrue(asset["source"].startswith("https://"))
            self.assertRegex(asset["sha256"], "^[0-9a-f]{64}$")
            if asset["filename"].endswith(".stl"):
                self.assertEqual(asset["bytes"], 84 + 50 * asset["source_faces"])

    def test_identity_rotation_with_translation(self):
        validate_pose(self.instance)

    def test_incorrect_asset_rejected(self):
        self.instance["asset"] = "saint"
        with self.assertRaises(ValueError):
            validate_pose(self.instance)

    def test_malformed_matrix_rejected(self):
        for index, value in [(0, 0), (5, -1), (12, 1), (3, float("nan"))]:
            with self.subTest(index=index, value=value), self.assertRaises(ValueError):
                pose = copy.deepcopy(self.instance)
                pose["recipe"]["operations"][0]["matrix"][index] = value
                validate_pose(pose)


if __name__ == "__main__":
    unittest.main()

import tempfile
import unittest
from pathlib import Path
from portable import assets, package


class Packaging(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.folder = Path(root.name)
        self.dist = self.folder / "dist"
        self.dist.mkdir()
        (self.dist / "index.html").write_text("<!doctype html>")

    def test_static_types(self):
        (self.dist / "assets").mkdir()
        (self.dist / "assets" / "geometry.worker-hash.js").write_text("export {}")
        (self.dist / "assets" / "library.wasm").write_bytes(b"\x00asm")
        data = assets(self.dist)
        self.assertEqual(data["assets/geometry.worker-hash.js"]["type"], "text/javascript")
        self.assertEqual(data["assets/library.wasm"]["type"], "application/wasm")

    def test_rejects_non_app_data(self):
        for key in [".env", "local.stl", "another.html", "Main.JS", "bad name.js", "view.js.map"]:
            with self.subTest(key=key):
                path = self.dist / key
                path.write_bytes(b"")
                with self.assertRaises(ValueError):
                    assets(self.dist)
                path.unlink()

    def test_refuses_substituted_runtime_without_writing_output(self):
        runtime = self.folder / "wrong.zip"
        runtime.write_bytes(b"wrong")
        output = self.folder / "out.zip"
        with self.assertRaisesRegex(ValueError, "SHA-256"):
            package(self.dist, runtime, output)
        self.assertFalse(output.exists())


if __name__ == "__main__":
    unittest.main()

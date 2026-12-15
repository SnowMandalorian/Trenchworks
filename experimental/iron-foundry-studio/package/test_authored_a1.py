"""Only synthetic fixtures. Never call the native provider in CI."""
from pathlib import Path
import subprocess
import tempfile
import unittest
from zipfile import ZipFile

from resin_smoke import require_native_release
from verify_resin_a1 import (HERE, REPO, LEGACY_STATE, STATE, authored_parts,
                             check_state, check_toolpaths)


class AuthoredA1(unittest.TestCase):
    def test_legacy_cannot_pass_pinned_profile(self):
        check_state(LEGACY_STATE, legacy=True)
        check_state(STATE)
        for bad in (LEGACY_STATE, STATE | {'enable_support': '1'},
                    STATE | {'layer_height': '0.2'}):
            with self.assertRaises(ValueError):
                check_state(bad)

    def test_app_export_and_negative_controls(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp) / 'source.3mf'
            subprocess.run(['node', '--import', 'tsx', HERE.parent / 'tests/authoredA1Fixture.ts',
                            project], cwd=REPO, check=True)
            self.assertEqual([len(p) for p in authored_parts(project)], [12, 12])
            with ZipFile(project) as z:
                original = {k: z.read(k) for k in z.namelist()}
            for before, after in [
                (b'113.5 136.5 0', b'114.5 136.5 0'),
                (b'Authored supports', b'Miniature'),
                (b'key="wall_loops" value="2"', b'key="wall_loops" value="1"'),
                (b'component objectid="2"', b'component objectid="1"'),
            ]:
                with self.subTest(before=before):
                    edited = Path(tmp) / 'changed.3mf'
                    with ZipFile(edited, 'w') as z:
                        for k, data in original.items():
                            z.writestr(k, data.replace(before, after))
                    with self.assertRaises(ValueError):
                        authored_parts(edited)

    def test_automatic_supports_or_missing_layer_cannot_pass(self):
        plate = {'feature_type_times': {'Outer wall': 1}, 'warning_message': '',
                 'triangle_count': 24}
        report = {'sliced_plates': [plate], 'layer_height': 0.12}
        for bad in ('; FEATURE: Support interface', '; FEATURE: Floating vertical shell', ''):
            with self.assertRaises(ValueError):
                check_toolpaths(report, bad)

    def test_no_safety_check_can_qualify_a_disabled_build(self):
        with self.assertRaisesRegex(RuntimeError, 'HOLD'):
            require_native_release()


if __name__ == '__main__':
    unittest.main()

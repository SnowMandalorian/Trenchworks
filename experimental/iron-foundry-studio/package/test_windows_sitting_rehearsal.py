"""Synthetic receipt admission and first-stop choreography."""
import unittest
from pathlib import Path

from rehearse_windows_sitting import STEPS, rehearse
from validate_windows_receipt import FILENAME

PACKET = (Path(__file__).resolve().parents[1] / "docs" / "TOYBOX-WINDOWS-SITTING.md").read_text(encoding="utf-8")


def fixture():
    good = dict(filename=FILENAME, sha256="a"*64, size=27, source_commit="b"*40, source_tree="c"*40)
    return dict(synthetic=True, expected=dict(good), observed=dict(good),
                steps=[dict(gate=i, observed="pass") for i in range(len(STEPS))])


class RehearsalTest(unittest.TestCase):
    def test_complete_still_unknown(self):
        self.assertIn("still Unknown", rehearse(fixture(), PACKET))

    def test_admission_wins_before_steps(self):
        for key, bad in (("sha256", "d"*64), ("size", 28), ("filename", "wrong.exe")):
            with self.subTest(key=key):
                f = fixture()
                f["observed"][key] = bad
                f["steps"] = []
                with self.assertRaisesRegex(ValueError, "admission"):
                    rehearse(f, PACKET)

    def test_first_failure_stops(self):
        f = fixture()
        f["steps"][2]["observed"] = "fail"
        f["steps"][3] = None
        with self.assertRaisesRegex(ValueError, r"gate 2 .*expected"):
            rehearse(f, PACKET)

    def test_missing_step_stops(self):
        f = fixture()
        del f["steps"][5:]
        with self.assertRaisesRegex(ValueError, r"gate 5 .*missing"):
            rehearse(f, PACKET)

    def test_refuses_native_receipt(self):
        with self.assertRaisesRegex(ValueError, "synthetic fixture required"):
            rehearse({**fixture(), "synthetic": False}, PACKET)

    def test_incomplete_packet_precedes_gate_checks(self):
        with self.assertRaisesRegex(ValueError, "admission: packet"):
            rehearse({**fixture(), "steps": []}, PACKET.replace("Exact installer admission", "Absent"))


if __name__ == "__main__":
    unittest.main()

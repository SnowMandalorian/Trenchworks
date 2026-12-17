"""Synthetic admission cases; no installer file is needed."""
import unittest
from pathlib import Path

from validate_windows_receipt import FILENAME, validate

PACKET = (Path(__file__).resolve().parents[1] / "docs" / "TOYBOX-WINDOWS-SITTING.md").read_text(encoding="utf-8")
GOOD = dict(filename=FILENAME, sha256="a" * 64, size=150,
            source_commit="b" * 40, source_tree="c" * 40)


class ReceiptTest(unittest.TestCase):
    def test_match(self):
        validate(GOOD, dict(GOOD), PACKET)

    def test_mismatch(self):
        for key, value in (("filename", "wrong.exe"), ("sha256", "d" * 64),
                           ("size", 151), ("size", True),
                           ("source_commit", "d" * 40), ("source_tree", "d" * 40)):
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                validate(GOOD, {**GOOD, key: value}, PACKET)

    def test_incomplete_packet(self):
        for packet in (PACKET.replace("| 5 /", "| 7 /"),
                       PACKET.replace("Exact installer admission", "Untitled")):
            with self.subTest(packet=packet[:70]), self.assertRaises(ValueError):
                validate(GOOD, GOOD, packet)


if __name__ == "__main__":
    unittest.main()

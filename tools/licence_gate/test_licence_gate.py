import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from licence_gate import audit, classify, decide, migrate

V = {"licence_source_url": "https://example.invalid/licence", "licence_verified_at": "2026-12-12"}
class Gate(unittest.TestCase):
    def test_missing_licence_holds_export_and_redistribution(self):
        for op in ("derivative_export", "redistribution", "commercial_use"):
            d = decide({"id": "BA-1", "price": "Free"}, op)
            self.assertFalse(d.allowed); self.assertEqual(d.status, "hold")
    def test_free_price_is_not_a_licence(self):
        self.assertFalse(classify("Free")["known"])
    def test_unknown_personal_use_warns_not_blocks(self):
        d = decide({}, "personal_use"); self.assertTrue(d.allowed); self.assertEqual(d.status, "warn")
    def test_nd_blocks_derivative_and_redistribution(self):
        row = {"licence": "CC-BY-NC-ND-4.0", **V}
        self.assertEqual(decide(row, "derivative_export").status, "block")
        self.assertEqual(decide(row, "redistribution").status, "block")
        self.assertFalse(decide(row, "commercial_use").allowed)
    def test_unverified_recorded_licence_holds(self):
        d = decide({"licence": "CC0"}, "redistribution")
        self.assertEqual(d.status, "hold")
    def test_verified_cc0_and_ccby_allow_with_attribution(self):
        self.assertTrue(decide({"licence": "CC0", **V}, "redistribution").allowed)
        d = decide({"licence": "Creative Commons BY-SA 4.0", **V}, "derivative_export")
        self.assertTrue(d.allowed)
        self.assertTrue(any("attribution" in o for o in d.obligations))
        self.assertTrue(any("share-alike" in o for o in d.obligations))
    def test_nc_blocks_commercial_only(self):
        row = {"licence": "CC-BY-NC-4.0", **V}
        self.assertFalse(decide(row, "commercial_use").allowed)
        self.assertTrue(decide(row, "derivative_export").allowed)
    def test_proprietary_blocks_redistribution(self):
        row = {"licence": "Proprietary - personal use only", **V}
        self.assertFalse(decide(row, "redistribution").allowed)
        self.assertFalse(decide(row, "derivative_export").allowed)
    def test_migrate_adds_unknown_without_inventing(self):
        out = migrate([{"id": "BA-1"}, {"id": "BA-2", "license": "CC0"}])
        self.assertEqual(out[0]["licence"], "unknown"); self.assertEqual(out[0]["licence_verified_at"], "")
        self.assertEqual(out[1]["licence"], "CC0"); self.assertNotIn("license", out[1])
    def test_audit_counts(self):
        r = audit([{"id": "1"}, {"id": "2", "licence": "CC0", **V}], "redistribution")
        self.assertEqual(r["by_status"], {"hold": 1, "allow": 1})
        self.assertEqual(r["missing_licence_field"], 1)
    def test_bad_operation_rejected(self):
        with self.assertRaises(ValueError): decide({}, "sell_it")
if __name__ == "__main__": unittest.main()

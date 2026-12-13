"""Windows integration tests. Run after pnpm build with the preview dependencies."""
import hashlib
import http.client
import json
import shutil
import tempfile
import threading
import unittest
import uuid
from pathlib import Path

import colossus as app


SOURCE = app.ROOT / "examples/iron-foundry/ruin-and-pier.stl"
DIGEST = hashlib.sha256(SOURCE.read_bytes()).hexdigest()
JOB = dict(version=1, sourceSha256=DIGEST, operations=[
    dict(op="component", index=0),
    dict(op="cut", point=[0, 0, 3.25], normal=[0, 0, 1])])


class Windows(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        shutil.copyfile(SOURCE, self.folder/"source.stl")
        self.cancel = threading.Event()

    def run_job(self, spec=JOB, **options):
        return app.execute(self.folder, spec, False, self.cancel, **options)

    def test_limits_and_recovery(self):
        for kwargs in [dict(seconds=.00001), dict(limit=1024*1024)]:
            with self.assertRaises(ValueError):
                self.run_job(**kwargs)
            self.assertFalse((self.folder/"verified.stl").exists())
        self.cancel.set()
        with self.assertRaisesRegex(ValueError, "Cancelled"):
            self.run_job()
        self.cancel.clear()
        path, receipt = self.run_job()
        self.assertTrue(0 < receipt["peakCommitBytes"] <= app.LIMIT)
        self.assertEqual(receipt["output"]["facets"], 1052)
        self.assertEqual(receipt["output"]["sha256"], hashlib.sha256(path.read_bytes()).hexdigest())
        self.assertEqual(hashlib.sha256(SOURCE.read_bytes()).hexdigest(), DIGEST)

    def test_mismatch(self):
        with self.assertRaisesRegex(ValueError, "mismatch"):
            self.run_job(dict(JOB, sourceSha256="0"*64))
        self.assertFalse((self.folder/"verified.stl").exists())

    def test_local_only(self):
        with app.LocalServer(("127.0.0.1",0),app.Preview) as server:
            with self.assertRaises(OSError):
                with app.LocalServer(server.server_address, app.Preview):
                    self.fail("Second listener bound the preview port")
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:
                url = "http://127.0.0.1:" + str(server.server_port)
                for origin, code in [("https://invalid.example",403),(url,200)]:
                    client = http.client.HTTPConnection(*server.server_address,timeout=10)
                    client.request("POST","/run/"+str(uuid.uuid4()),SOURCE.read_bytes(),{
                        "Origin":origin, "X-Colossus":"1","X-Source-Bytes":str(SOURCE.stat().st_size),
                        "X-Recipe":json.dumps(JOB)})
                    response = client.getresponse()
                    self.assertEqual(response.status,code)
                    if code == 200:
                        report=json.loads(response.getheader("X-Receipt"))
                        self.assertEqual(hashlib.sha256(response.read()).hexdigest(),report["output"]["sha256"])
                    client.close()
            finally:
                server.shutdown()


if __name__ == "__main__":
    unittest.main()

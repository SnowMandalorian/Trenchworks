"""Serve only the compiled UI and one bounded, same-origin native job at a time."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import psutil
import win32api
import win32job as jobs

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "experiments/iron-colossus/native/native.py"
MIB = 2**20
LIMIT = 2048 * MIB
SECONDS = 90
slot = threading.Lock()
active = {}


def shelf_files():
    # Mirror scripts/localShelf.ts without exposing the directory or accepting paths.
    config = ROOT / ".iron/shelf.txt"
    default = config.read_text(encoding="utf-8-sig").strip() if config.is_file() else ROOT.parent/"Iron Foundry Library/Eva"
    root = Path(os.environ.get("TRENCHWORKS_SHELF", default))
    catalog = root / "shelf.json"
    if not catalog.is_file():
        return {}
    files = {"/field-shelf.json": (catalog, "application/json"),
             "/field-example.field": (root/"Trench network.field", "application/octet-stream")}
    for row in json.loads(catalog.read_text(encoding="utf-8-sig")):
        key = row["hash"]
        if not re.fullmatch("[a-f0-9]{64}", key):
            raise ValueError("Invalid shelf key")
        models = root/"models" if row.get("thumb") else root.parent/"Warhammer"/"meshes"
        files[f"/field-source/{key}.stl"] = (models/(key+".stl"), "application/octet-stream")
        files[f"/field-thumb/{key}.png"] = (root/"thumb"/(key+".png"), "image/png")
    return files


def worker(name):
    # The venv redirector is a separate process on Windows. Join the actual
    # interpreter to the job before importing NumPy or opening any mesh data.
    handle = jobs.OpenJobObject(1, False, name)  # JOB_OBJECT_ASSIGN_PROCESS
    jobs.AssignProcessToJobObject(handle, win32api.GetCurrentProcess())
    handle.Close()
    sys.path.insert(0, str(ENGINE.parent))
    import native
    sys.argv = [str(ENGINE), *sys.argv[3:]]
    sys.exit(native.main())


def execute(folder, spec, tool, cancel, seconds=SECONDS, limit=LIMIT):
    name = "Local\\Trenchworks-" + secrets.token_hex(16)
    handle = jobs.CreateJobObject(None, name)
    info = jobs.QueryInformationJobObject(handle, jobs.JobObjectExtendedLimitInformation)
    info["BasicLimitInformation"]["LimitFlags"] = (
        jobs.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | jobs.JOB_OBJECT_LIMIT_JOB_MEMORY)
    info["JobMemoryLimit"] = limit
    jobs.SetInformationJobObject(handle, jobs.JobObjectExtendedLimitInformation, info)
    stage = folder / "private.stl"
    (folder / "job.json").write_text(json.dumps(spec), encoding="utf8")
    cmd = [sys.executable, "-B", __file__, "--worker", name, "source.stl", "job.json", "output.stl"]
    if tool:
        cmd.extend(["--tool", "tool.stl"])
    env = dict(os.environ, _IC_WORKER=str(stage), OPENBLAS_NUM_THREADS="1")
    start = time.monotonic()
    try:
        with (folder / "report").open("wb") as log, subprocess.Popen(
                cmd, cwd=folder, stdout=log, stderr=subprocess.DEVNULL, env=env) as proc:
            try:
                while proc.poll() is None:
                    if cancel.wait(.05):
                        raise ValueError("Cancelled. No output published.")
                    if time.monotonic() - start > seconds:
                        raise ValueError("Time limit reached. Extract a smaller source first.")
            finally:
                if proc.poll() is None:
                    jobs.TerminateJobObject(handle, 1)
                    proc.kill()
        peak = jobs.QueryInformationJobObject(handle, jobs.JobObjectExtendedLimitInformation)["PeakJobMemoryUsed"]
    finally:
        handle.Close()
    raw = (folder / "report").read_bytes()
    if not raw:
        raise ValueError("Native process stopped. Check the 2 GiB budget and Windows setup.")
    report = json.loads(raw)
    if proc.returncode or not report.get("ok") or not report.get("topologyChecked"):
        raise ValueError((report.get("error") or "Solid rejected") + ". Check the original mesh and edit bounds.")
    if stage.stat().st_size > 256*MIB:
        raise ValueError("Result exceeds 256 MiB. Use a smaller region.")
    with stage.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != report["output"]["sha256"]:
            raise ValueError("Result digest mismatch.")
    if cancel.is_set():
        raise ValueError("Cancelled.")
    result = folder / "verified.stl"
    stage.rename(result)
    return result, dict(report, job=spec, peakCommitBytes=peak, elapsed=time.monotonic()-start)


class LocalServer(ThreadingHTTPServer):
    # Windows permits multiple listeners on the same address with SO_REUSEADDR.
    allow_reuse_address = False

    def server_bind(self):
        self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class Preview(SimpleHTTPRequestHandler):
    def __init__(self, *args):
        super().__init__(*args, directory=str(ROOT / "dist"))

    def valid(self):
        return self.headers.get("Host") == "127.0.0.1:" + str(self.server.server_port)

    def send_head(self):
        if not self.valid():
            self.send_error(403)
            return
        if self.path.startswith("/field-"):
            entry = getattr(self.server, "shelf", {}).get(self.path)
            if not entry or self.headers.get("Sec-Fetch-Site") != "same-origin":
                self.send_error(404)
                return
            path, mime = entry
            try:
                stream = path.open("rb")
            except OSError:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(os.fstat(stream.fileno()).st_size))
            self.send_header("Cache-Control", "private, no-store")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            return stream
        return super().send_head()

    def do_POST(self):
        path = re.fullmatch(r"/(run|cancel)/([a-f0-9-]{36})", self.path)
        if (not path or not self.valid() or self.headers.get("Origin") != "http://" + self.headers["Host"]
                or self.headers.get("X-Colossus") != "1"):
            return self.send_error(403)
        action, key = path.groups()
        if action == "cancel":
            if event := active.get(key):
                event.set()
            self.send_response(204)
            self.end_headers()
            return
        if not slot.acquire(False):
            return self.send_error(409, "Busy")
        cancel = active[key] = threading.Event()
        try:
            self.connection.settimeout(15)
            length = int(self.headers.get("Content-Length", "0"))
            split = int(self.headers.get("X-Source-Bytes", "0"))
            raw = self.headers.get("X-Recipe", "")
            if not 84 <= split <= length <= 60*MIB or len(raw) > 4096:
                raise ValueError("Use at most 60 MiB combined for native solid edits. Use Bake for larger transforms.")
            spec = json.loads(raw)
            if not isinstance(spec, dict) or not 1 <= len(spec.get("operations", [])) <= 4:
                raise ValueError("Expected one to four operations.")
            if psutil.virtual_memory().available < LIMIT + 512*MIB or shutil.disk_usage(tempfile.gettempdir()).free < 2*LIMIT:
                raise ValueError("Free 2.5 GiB RAM and 4 GiB temporary disk space before editing.")
            with tempfile.TemporaryDirectory(prefix="iron-") as td:
                folder = Path(td)
                deadline = time.monotonic()+30
                for filename, size in [("source.stl", split), ("tool.stl", length-split)]:
                    if size:
                        with (folder/filename).open("xb") as f:
                            while size:
                                chunk = self.rfile.read(min(size, MIB))
                                if not chunk or cancel.is_set() or time.monotonic() > deadline:
                                    raise ValueError("Upload interrupted. Retry with the original.")
                                f.write(chunk)
                                size -= len(chunk)
                result, report = execute(folder, spec, length > split, cancel)
                self.send_response(200)
                self.send_header("Content-Type", "model/stl")
                self.send_header("Content-Length", str(result.stat().st_size))
                self.send_header("X-Receipt", json.dumps(report, separators=(",", ":")))
                self.end_headers()
                with result.open("rb") as f:
                    shutil.copyfileobj(f, self.wfile)
        except (ValueError, TypeError, RecursionError) as e:
            self.send_response(422)
            self.end_headers()
            self.wfile.write(str(e).encode())
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
        except OSError:
            self.send_response(422)
            self.end_headers()
            self.wfile.write(b"Check temporary storage and the local Python installation.")
        finally:
            active.pop(key)
            slot.release()


if __name__ == "__main__":
    if sys.argv[1:2] == ["--worker"]:
        worker(sys.argv[2])
    route = "/src/field/linked/index.html"
    url = "http://127.0.0.1:4879" + route
    try:
        preview = LocalServer(("127.0.0.1", 4879), Preview)
    except OSError:
        connection = http.client.HTTPConnection("127.0.0.1", 4879, timeout=2)
        connection.request("GET", route)
        if connection.getresponse().read(65536) != (ROOT/"dist"/route[1:]).read_bytes():
            sys.exit("Port 4879 is busy. Close the old preview and retry.")
        if "--quiet" not in sys.argv:
            webbrowser.open(url)
        sys.exit(0)
    with preview as server:
        try:
            server.shelf = shelf_files()
        except (OSError, ValueError, KeyError, TypeError):
            print("Optional shelf unavailable. Check shelf.json or open STLs directly.")
        print(url, flush=True)
        if "--quiet" not in sys.argv:
            webbrowser.open(url)
        server.serve_forever()

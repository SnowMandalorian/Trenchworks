"""Run the real Iron Foundry file picker/worker/download path, never a geometry mock.

Start the production build on loopback first. Requires Python 3.10+, playwright, psutil,
and a local Chromium. External originals and evidence must be outside this repository.
"""
import tempfile
import argparse, hashlib, json, platform, struct, threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from pathlib import Path
from urllib.parse import urlsplit
import psutil
from playwright.sync_api import sync_playwright

p = argparse.ArgumentParser(description=__doc__)
p.add_argument("--url", default="http://127.0.0.1:4283")
p.add_argument("--serve", type=Path, help="Serve a built dist on a temporary loopback port")
p.add_argument("--browser", help="Override Playwright Chromium executable")
p.add_argument("--assets", type=Path, required=True)
p.add_argument("--evidence", type=Path, required=True)
p.add_argument("--synthetic", action="store_true", help="Run only a 5.87M repeated-frame control (requires NumPy)")
p.add_argument("--baseline", action="store_true")
p.add_argument("--case", action="append", help="Run one or more cases only")
p.add_argument("--keep-stl", action="store_true", help="Private local verification only")
args = p.parse_args()
root = Path(__file__).resolve().parents[1]
assert urlsplit(args.url).hostname in ("127.0.0.1", "localhost", "::1")
for path in (args.assets, args.evidence):
    assert not path.resolve().is_relative_to(root), "Keep private files outside the repository"
args.evidence.mkdir(exist_ok=True, parents=True)
url = args.url.rstrip("/") + "/src/foundry/index.html"
cases = {
    "wall": ("terrainBlocks_trench_wall4.stl", 18),
    "corner1": ("terrainBlocks_trench_corner1.stl", 18),
    "corner4": ("terrainBlocks_trench_corner4.stl", 18),
    "frame": ("power_steel_frame.stl", 7.125),
    "crate": ("supplyCrate1.stl", 18),
}
phase = "before" if args.baseline else "after"

def sha(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1048576), b""):
            h.update(chunk)
    return h.hexdigest()

def describe(path):
    with path.open("rb") as f:
        n = struct.unpack("<I", f.read(84)[80:84])[0]
    assert path.stat().st_size == n*50 + 84
    return {"bytes": path.stat().st_size, "facets": n, "sha256": sha(path)}

def measure(stop, result):
    # Sample the browser process tree only. RSS includes shared pages in each
    # process; this is NOT a unique working-set or a native-service measurement.
    while not stop.is_set():
        rss = 0
        for proc in psutil.Process().children(recursive=True):
            try:
                if any(s in proc.name().lower() for s in ("chrom", "headless_shell")):
                    rss += proc.memory_info().rss
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                continue
        if rss:
            result.setdefault("initialTreeRSS", rss)
            result["peakTreeRSS"] = max(rss, result.get("peakTreeRSS", 0))
        stop.wait(0.05)

def start_timer(page):
    page.evaluate("""() => {
      clearInterval(window.heartbeat); window.t0 = performance.now();
      window.ticks = 0; window.maxGap = 0; window.lastTick = t0;
      window.heartbeat = setInterval(() => {
        const now = performance.now(); maxGap = Math.max(maxGap, now - lastTick);
        lastTick = now; ticks++;
      }, 50);
    }""")

def stop_timer(page):
    return page.evaluate("""() => {
      clearInterval(heartbeat);
      return {elapsedMs: Math.round(performance.now() - t0), ticks,
        maxGapMs: Math.round(Math.max(maxGap, performance.now() - lastTick))};
    }""")

def run_edit(page, dlg, path, label, offset, prefix, out, shot):
    def button(name):
        return dlg.get_by_role("button", name=name, exact=True)
    def download(name):
        with page.expect_download() as event:
            button(name).click()
        file = event.value
        assert not file.failure()
        return file
    if label in ("wall", "corner1", "corner4"):
        out["edit"] = dlg.get_by_test_id("view-only").inner_text()
        assert "zero-area" in out["edit"]
        assert not button("Cut & cap").count() and not button("Save working STL").count()
        if label == "wall":
            shot("view-only")
        return
    def edit(kind):
        action = "Cut & cap" if kind == "cut" else "Crop & cap"
        start_timer(page)
        button(action).click()
        page.wait_for_function("""() => {
          const d = document.querySelector('dialog');
          return d.querySelector('[role=alert]') ||
            (d.querySelector('[data-testid="edit-receipt"]')?.textContent.includes('Verified working copy')
            && !d.querySelector("progress"));
        }""")
        timing = stop_timer(page)
        assert not dlg.get_by_role("alert").count(), dlg.inner_text()
        shot(kind)
        receipt_download = download("Save receipt")
        data = json.loads(receipt_download.path().read_text())
        assert data["input"]["hash"] == out["source"]["sha256"]
        assert data["operation"]["kind"] == kind
        assert data["input"]["retainedHash"] == data["output"]["retainedHash"]
        assert data["output"]["retained"] > 0
        assert all(s["capFaces"] and s["crossing"] for s in data["steps"])
        assert 0 < data["output"]["volumeMm3"] < data["input"]["volumeMm3"]
        assert len(data["steps"]) == (1 if kind == "cut" else 2)
        if label == "crate":
            assert data["input"]["voids"] == 10 and data["output"]["shells"] == 1
            assert data["output"]["voids"] == 0
            if kind == "cut":
                assert data["output"]["retained"] == 3260700 and data["output"]["facets"] == 3276222
        start_timer(page)
        asset = download("Save working STL")
        elapsed = stop_timer(page)
        result = describe(asset.path())
        for key in ("facets", "bytes"):
            assert data["output"][key] == result[key]
        assert result["sha256"] == data["output"]["hash"]
        if args.keep_stl:
            asset.save_as(str(prefix)+"-"+kind+".stl")
        out[kind] = {"workerAndUi": timing, "download": elapsed, "receipt": data}
        button("Show original").click()
        assert button("Show result").count()
        print("VERIFIED", label, kind, json.dumps(result), flush=True)
    dlg.get_by_label("Cut at (mm)", exact=True).fill(str(offset))
    if label == "crate":
        button("Cut & cap").click()
        page.wait_for_function("""() => {
          const el = document.querySelector('progress[aria-label="Edit progress"]');
          return el && el.value > 0;
        }""")
        button("Cancel edit").click()
        assert "Edit cancelled" in dlg.inner_text() and not button("Save working STL").count()
        out["cancelEdit"] = "in progress; no export exposed, retried"
    shot("plane")
    edit("cut")
    if label == "stress":
        assert out["cut"]["receipt"]["output"]["facets"] > 5_000_000
        return
    dlg.get_by_label("Dense operation").select_option("crop")
    dlg.get_by_label("X minimum").fill("-186.125" if label == "crate" else "-65.125")
    dlg.get_by_label("Z maximum").fill(str(offset))
    shot("box")
    edit("crop")
    original = download("Save original")
    assert describe(original.path()) == out["source"]
    out["originalDownload"] = "byte digest and length match after both edits"

def run(pw, label):
    name, offset = cases[label]
    path = (args.assets/name).resolve()
    out = {"case": label, "file": path.name, "source": describe(path), "phase": phase,
           "platform": platform.platform(), "plane": {"axis": "Z", "keep": "below", "mm": offset}}
    errors = []
    browser = pw.chromium.launch(executable_path=args.browser,
        args=["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader"])
    out["chromium"] = browser.version
    page = browser.new_page(viewport={"width":1500, "height":970}, locale="en-US")
    page.set_default_timeout(120000)
    page.on("pageerror", lambda e: errors.append(str(e)))
    dlg = page.locator("dialog.dense-dialog")
    normal = page.locator('input[aria-label="Import meshes"]')
    dense = page.locator('input[aria-label="Dense STL file"]')
    def scene():
        return page.locator("main h2 em, main .caption, main .instances").all_text_contents()
    def close():
        dlg.get_by_role("button", name="Close", exact=True).click()
        dlg.wait_for(state="detached")
    prefix = args.evidence / (phase + "-" + label)
    def shot(tag):
        page.screenshot(path=str(prefix)+"-"+tag+".png")
    stop = threading.Event()
    try:
        page.goto(url)
        page.locator("fieldset:enabled").wait_for()
        normal.set_input_files(root/"examples/iron-foundry/foundry-strict.stl")
        page.wait_for_function("() => document.querySelector('footer').innerText.includes('0 rejected')")
        page.locator("main .viewport canvas").wait_for()
        prior = scene()
        monitor = threading.Thread(target=measure, args=(stop, out), daemon=True)
        monitor.start()
        if label != "frame":
            normal.set_input_files(path)
            if args.baseline:
                page.wait_for_function("() => document.querySelector('footer').innerText.includes('1 rejected')")
                out["ordinary"] = page.locator("footer").inner_text()
                assert scene() == prior
                if label == "crate":
                    shot("refused")
            else:
                dlg.wait_for()
                out["ordinary"] = "routed to dense editor"
                dlg.get_by_role("button", name="Cancel", exact=True).click()
                dlg.wait_for(state="detached")
                assert scene() == prior
        start_timer(page)
        dense.set_input_files(path)
        dlg.locator(".viewport canvas").wait_for()
        out["open"] = stop_timer(page)
        info = dlg.inner_text()
        assert out["source"]["sha256"] in info
        out["buttons"] = [s.strip() for s in dlg.get_by_role("button").all_text_contents()]
        if label in ("crate", "frame"):
            shot("source")
        if args.baseline:
            assert "Read-only" in info and not any("cut" in s.lower() for s in out["buttons"])
            out["edit"] = "not available"
        else:
            run_edit(page, dlg, path, label, offset, prefix, out, shot)
        close()
        assert scene() == prior
        assert not errors, errors
        out["preserved"] = True
        assert sha(path) == out["source"]["sha256"]
        print(json.dumps(out), flush=True)
        prefix.with_suffix(".json").write_text(json.dumps(out, indent=2)+"\n", encoding="utf-8")
    except Exception:
        print("Errors:", errors, "Page:", page.locator("body").inner_text()[-1500:], flush=True)
        shot("failure")
        raise
    finally:
        stop.set()
        browser.close()

def synthetic_stress():
    # Private, temporary benchmark only: no authored content or downloadable
    # scenery. 30 disjoint translated repetitions of the positive control.
    import numpy as np
    original = args.assets / "power_steel_frame.stl"
    assert sha(original) == "544b594bb2a301407e6cfd22f2571a11a2156e11d82385620f6f50a7fc751c4f"
    dtype = np.dtype([("normal", "<f4", 3), ("p", "<f4", (3, 3)), ("tag", "<u2")])
    v = np.fromfile(original, dtype=dtype, offset=84)
    with tempfile.TemporaryDirectory(dir=args.evidence) as d:
        fixture = Path(d) / "synthetic-30-disjoint-frames.stl"
        with fixture.open("xb") as f:
            f.write(b"SYNTHETIC repeated control only".ljust(80, b"\0") + struct.pack("<I", len(v)*30))
            for i in range(30):
                part = v.copy()
                part["p"][:, :, 0] += (i % 6 - 2)*160
                part["p"][:, :, 1] += (i // 6 - 2)*80
                part.tofile(f)
        cases["stress"] = (str(fixture), 39.125)
        run(pw, "stress")

if args.serve:
    assert (args.serve / "src/foundry/index.html").is_file()
    http = ThreadingHTTPServer(("127.0.0.1", 0),
        partial(SimpleHTTPRequestHandler, directory=str(args.serve)))
    threading.Thread(target=http.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{http.server_port}/src/foundry/index.html"

with sync_playwright() as pw:
    if args.synthetic:
        assert not args.baseline and not args.keep_stl
        synthetic_stress()
    else:
        for label in args.case or cases:
            run(pw, label)

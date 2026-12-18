"""Built renderer regression with generated STLs and a mocked official bridge.
No native provider, real models, real Save As, or file download.
"""
import argparse
import base64
import hashlib
import io
import json
import tempfile
import threading
import zipfile
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
import sys
import subprocess
from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "package"))
from advanced_resin_renderer_test import box, stl, Quiet


def run(dist, chromium, probe=None):
    body = box(0, 0, 9, 8, 3)
    supports = box(0, 0, 1, 0.9, 7) + box(0, 0, 0, 10, 1)
    source = stl(body + supports)
    rows = []
    for i, faces in enumerate((body, supports)):
        points = [p for f in faces for p in f]
        rows.append(dict(
            id=str(i + 1) * 64, partIndex=i, name=["Sculpt", "Supports"][i],
            role=["miniature", "supports"][i], faces=len(faces),
            bounds=[[f(v) for v in zip(*points)] for f in (min, max)],
            preview=[v for p in points for v in p],
        ))
    fixture = dict(rows=rows, sourceSHA256=hashlib.sha256(source).hexdigest(),
                   body=base64.b64encode(stl(body)).decode(),
                   supports=base64.b64encode(stl(supports)).decode())
    bridge = """
    const f = FIXTURE;
    const decode = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    window.mockStats={inspect:0,convert:0,save:0,legacy:0,output:''};
    window.ifsAdvancedResin={
      available:async()=>true, choose:async()=>true, cancel:async()=>true,
      inspect:async()=>{mockStats.legacy++;throw Error('Wrong adapter')},
      async inspectOfficial(source,digest,opts) {
        mockStats.inspect++;
        const actual=[...new Uint8Array(await crypto.subtle.digest('SHA-256',source))]
          .map(b=>b.toString(16).padStart(2,'0')).join('');
        if(actual!==digest||digest!==f.sourceSHA256||opts.autoSelectSensitivity!==50)
          throw Error('Wrong fixture inspection input');
        return {sourceSHA256:digest,totalFaces:36,partCount:2,miniatureParts:1,supportParts:1,parts:f.rows};
      },
      async convert(source,digest,opts) {
        mockStats.convert++;
        if(digest!==f.sourceSHA256||JSON.stringify(opts.selectedMiniatureIndices)!=='[0]'||
           opts.runTipDetection!==true||opts.runMeshRepair!==false)
          throw Error('Official controls changed');
        return {miniature:decode(f.body),supports:decode(f.supports),summary:{miniatureFaces:12,supportsFaces:24,partCount:2}};
      },
      async save(bytes,name){
        mockStats.save++;
        mockStats.output=btoa(String.fromCharCode(...bytes));
        return {saved:false};
      },
    };
    """.replace("FIXTURE", json.dumps(fixture))
    with tempfile.TemporaryDirectory(prefix="toybox-default-review-") as folder, \
         ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(dist.resolve()))) as server, \
         sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=chromium, args=[
            "--no-sandbox", "--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
        page = browser.new_page(viewport={"width": 1440, "height": 920})
        errors = []
        downloads = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("download", lambda d: downloads.append(d.suggested_filename))
        receipts = []
        if probe is not None:
            def guard(observed):
                result = subprocess.run(
                    ["node", str(Path(__file__).with_name("toybox_renderer_probe.mjs"))],
                    input=json.dumps(dict(observed=observed, fixture=fixture, mode="exact" if probe=="replay" else probe)),
                    capture_output=True, text=True, check=True, timeout=10)
                verdict = json.loads(result.stdout)
                receipts.append(verdict)
                return verdict["outcome"]
            page.expose_function("__toyboxGeneratedFixtureGate", guard)
        else:
            page.add_init_script("window.__toyboxGeneratedFixtureGate=()=>{throw Error('Normal app used fixture hook')}")
        page.add_init_script(bridge)
        try:
            host="localhost" if probe=="origin" else "127.0.0.1"
            page.goto(f"http://{host}:{server.server_port}")
            path = Path(folder) / "Generated supported model.stl"
            path.write_bytes(source)
            page.locator("#stl").set_input_files(path)
            page.locator(".asset").filter(has_text=path.name).get_by_role("button", name="Place on Table").click()
            expect(page.locator("#pieces")).to_contain_text(path.name)
            table_before = page.locator("#pieces").inner_text()
            page.locator("#adv-open").click()
            if probe=="origin":
                expect(page.locator("#adv-review")).to_be_visible()
                assert receipts==[] and page.evaluate("[mockStats.inspect,mockStats.convert,mockStats.save]")==[1,0,0]
                print("PASS wrong-origin fixture never enters the hook or auto converts/saves")
                return
            if probe is not None:
                page.wait_for_function("() => mockStats.inspect === 1")
                page.wait_for_timeout(500)
                assert len(receipts) == 1, receipts
                expected = {
                    "exact": {"outcome":"fixture-saved"},
                    "replay": {"outcome":"fixture-saved"},
                    "source": {"outcome":"review","reason":"source-mismatch"},
                    "role": {"outcome":"review","reason":"roles-mismatch"},
                    "stale": {"outcome":"review","reason":"stale-qualification"},
                    "provider": {"outcome":"review","reason":"provider-mismatch"},
                    "blender": {"outcome":"review","reason":"provider-mismatch"},
                    "selection": {"outcome":"review","reason":"selection-changed"},
                    "sculpture": {"outcome":"review","reason":"output-geometry-mismatch"},
                    "supports": {"outcome":"review","reason":"missing-authored-supports"},
                    "cancel": {"outcome":"cancelled"},
                }[probe]
                assert receipts[0] == expected, receipts
                if probe not in ("exact","replay"):
                    expect(page.locator("#adv-review")).to_be_visible()
                    assert page.evaluate("[mockStats.inspect,mockStats.convert,mockStats.save,mockStats.legacy]") == [1,0,0,0]
                    assert not errors and not downloads
                    print(f"PASS renderer fixture {probe}: no automatic convert or save")
                    return
            else:
                expect(page.locator("#adv-review")).to_be_visible()
                expect(page.locator("#adv-status")).to_contain_text("Check the two-color preview")
                run_button = page.get_by_role("button", name="Convert & Save 3MF")
                expect(run_button).to_be_enabled()
                warning=page.locator("#adv-slice-warning")
                expect(warning).to_be_visible()
                expect(warning).to_contain_text("This app has not checked the sliced layers for floating regions.")
                expect(warning).to_contain_text("If Bambu Studio flags any floating regions, do not print.")
                expect(run_button).to_have_attribute("aria-describedby", "adv-slice-warning")
                assert page.evaluate("[mockStats.inspect,mockStats.convert,mockStats.save,mockStats.legacy]") == [1,0,0,0]
                run_button.click()
            expect(page.locator("#adv-status")).to_contain_text("Save cancelled")
            expect(page.locator("#adv-slice-warning")).to_be_visible()
            assert page.evaluate("[mockStats.inspect,mockStats.convert,mockStats.save,mockStats.legacy]") == [1,1,1,0]
            payload = base64.b64decode(page.evaluate("mockStats.output"))
            with zipfile.ZipFile(io.BytesIO(payload)) as z:
                assert z.testzip() is None
                config = json.loads(z.read("Metadata/project_settings.config"))
                assert config["printer_model"] == "Bambu Lab A1"
                assert config["printer_settings_id"] == "Bambu Lab A1 0.2 nozzle"
                assert config["print_settings_id"] == "0.06mm High Quality @BBL A1 0.2 nozzle"
                assert float(config["layer_height"]) == 0.06 and config["enable_support"] == "0"
            assert path.read_bytes() == source and page.locator("#pieces").inner_text() == table_before
            assert not errors and not downloads, (errors, downloads)
            if probe=="replay":
                page.keyboard.press("Escape")
                expect(page.locator("#adv-dialog")).not_to_be_visible()
                page.locator("#adv-open").click()
                expect(page.locator("#adv-review")).to_be_visible()
                assert len(receipts)==1 and page.evaluate("[mockStats.inspect,mockStats.convert,mockStats.save]")==[2,1,1]
                print("PASS one-shot capability rejects replay after reopening the same model")
                return
            if probe == "exact":
                print("PASS exact renderer fixture: one mock convert and cancelled mock save without manual second click")
                return
            print("PASS Chromium default official review: 1 inspect and no convert/save on opening; "
                  "1 convert and mocked Save As only after explicit review action; A1 0.2 nozzle / 0.06 High Quality with auto support off.")
        finally:
            browser.close()
            server.shutdown()


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--dist", type=Path, required=True)
    p.add_argument("--chromium", required=True)
    p.add_argument("--generated-probe", action="store_true")
    args = p.parse_args()
    for mode in (["exact","source","role","stale","provider","blender","selection","sculpture","supports","cancel","replay","origin"] if args.generated_probe else [None]):
        run(args.dist, args.chromium, mode)

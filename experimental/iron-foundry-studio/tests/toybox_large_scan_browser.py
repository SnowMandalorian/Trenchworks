"""Cloud synthetic renderer overlay for the native 11k mixed-file manifest."""
import argparse, functools, json, re
from pathlib import Path
from threading import Thread
from time import perf_counter
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import expect, sync_playwright

p = argparse.ArgumentParser()
p.add_argument("--dist", required=True, type=Path)
p.add_argument("--chromium", required=True)
p.add_argument("--manifest", required=True, type=Path)
args = p.parse_args()
payload = json.loads(args.manifest.read_text())
count = len(payload["scan"]["items"])
assert count == 9400
ms = lambda t: round((perf_counter() - t) * 1000, 1)
with ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(
        SimpleHTTPRequestHandler, directory=args.dist.resolve())) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=args.chromium, args=[
        "--no-sandbox", "--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
    page = browser.new_page(viewport={"width": 1600, "height": 900})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("""
    const {scan,mesh}= %s;
    const grant={id:'scale-run',label:'Fixtures'};
    const rows=new Map(scan.items.map(i=>[i.id,i]));
    window.reads=0;window.bytesRead=0;window.scans=0;
    window.ifsSourceFolders={list:async()=>[grant], choose:async()=>grant,
      scan:async()=>{window.scans++;return structuredClone(scan)},
      read:async(g,f,o,n)=>{window.reads++; const row=rows.get(f);
        if(g!==grant.id||!row||o+n>row.size)throw Error('invalid fixture request');
        let bytes=row.name.startsWith('Broken')?
          Array.from(new TextEncoder().encode('invalid STL payload')):mesh;
        window.bytesRead+=n; return Uint8Array.from(bytes.slice(o,o+n));},
      forget:async()=>{throw Error('unexpected forget')}};
    """ % json.dumps(payload, separators=(",",":")))
    cdp = page.context.new_cdp_session(page)
    cdp.send("Performance.enable")
    def used_heap_mib():
        return round(next(m["value"] for m in cdp.send("Performance.getMetrics")["metrics"]
            if m["name"] == "JSHeapUsedSize") / (1024*1024), 1)
    def opened():
        expect(page.locator("#stl")).to_be_enabled(timeout=15000)
        start = perf_counter()
        page.locator("#browse-collection").click()
        d=page.get_by_role("dialog", name="Discover models")
        expect(d).to_contain_text(f"{count} results", timeout=15000)
        expect(d).to_contain_text("1 folder(s) unavailable or only partially listed.")
        return d, ms(start)
    page.goto(f"http://127.0.0.1:{server.server_port}")
    heap_before = used_heap_mib()
    dialog, open_ms = opened()
    heap_open = used_heap_mib()
    assert page.evaluate('[reads,bytesRead]') == [0,0]
    results = dialog.locator(".toy-collection-results li")
    shown_count = results.count()
    assert 1 <= shown_count <= 100
    dialog.get_by_role("button", name="Next", exact=True).click()
    expect(dialog).to_contain_text(f"{count} results · Page 2")
    toggle = dialog.get_by_role("checkbox", name="Enable local categorizer samples for this session")
    assert not toggle.is_checked()
    expect(dialog.get_by_role("button", name="Sample locally")).to_have_count(0)
    toggle.check()
    assert page.evaluate('[reads,bytesRead]') == [0,0]
    started = perf_counter()
    dialog.get_by_role("searchbox").fill("Kit-063/Ruins/Corner 92")
    expect(dialog).to_contain_text("1 results", timeout=15000)
    expect(results).to_have_count(1)
    search_ms = ms(started)
    def sample():
        started = perf_counter()
        dialog.get_by_role("button", name="Sample locally").click()
        picture=dialog.get_by_label("Local model sample")
        expect(picture).to_be_visible(timeout=15000)
        assert picture.evaluate("(c)=>new Uint32Array(c.getContext('2d').getImageData(0,0,c.width,c.height).data.buffer).some(Boolean)")
        return ms(started)
    sample_ms=sample()
    expect(dialog).to_contain_text("Nothing uploaded or imported")
    assert page.evaluate('[reads,bytesRead]') == [1,684]
    before_reload = perf_counter()
    page.reload()
    dialog, reopen_ms=opened()
    reload_total_ms=ms(before_reload)
    assert page.evaluate('[reads,bytesRead]') == [0,0]
    dialog.get_by_role("checkbox",name="Enable local categorizer samples for this session").check()
    dialog.get_by_role("searchbox").fill("Kit-063/Ruins/Corner 92")
    expect(results).to_have_count(1)
    hit_ms=sample()
    expect(dialog).to_contain_text("Cached preview: source bytes not rechecked.")
    assert page.evaluate('[reads,bytesRead]') == [0,0]
    dialog.get_by_role("searchbox").fill("Kit-063/Ruins/Broken 01")
    expect(results).to_have_count(1)
    dialog.get_by_role("button", name="Sample locally").click()
    expect(dialog.get_by_role("button",name="Sample locally")).to_be_enabled(timeout=15000)
    expect(dialog.get_by_label("Local model sample")).to_have_count(0)
    status=dialog.locator('.toy-collection-status').inner_text()
    assert 'STL' in status and ('invalid' in status.lower() or 'malformed' in status.lower()), status
    assert page.evaluate('[reads,bytesRead]') == [1,19]
    assert not errors, errors
    print(json.dumps(dict(rows=count,maxMountedRows=shown_count,openMs=open_ms,searchMs=search_ms,
        sampleMs=sample_ms,reopenMs=reopen_ms,reloadTotalMs=reload_total_ms,cacheHitMs=hit_ms,
        jsHeapBeforeMiB=heap_before,jsHeapOpenMiB=heap_open,jsHeapEndMiB=used_heap_mib(),
        browseReads=0,explicitReads=1,explicitBytes=684,coldCacheReads=0,malformedStatus=status,browser=browser.version)))
    browser.close()

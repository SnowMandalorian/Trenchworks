"""Exercise the actual dense worker on a synthetic subdivided cube; no delays.

Run against a built standalone preview, not the production Trenchworks app:
python tests/dense_tray.py --url http://127.0.0.1:4281/ --chromium /path/to/chromium
"""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import tempfile

from playwright.sync_api import sync_playwright, expect
from workflow import tray_control

REFUSAL = "Too big for me to check safely — I won't join these two yet. Nothing has changed, and both originals are untouched."
LOCK = 'Finish or cancel the check first — nothing has changed.'
WARNING = 'Dense working copy — not grounded, not print-ready'
UNREADABLE = "Couldn't read your Tray — nothing was deleted."


def cube(path, n=304):
    """12*n² facets, coordinates in 0..n. Outward normals follow vertex winding."""
    triangle = struct.Struct('<12fH')
    with path.open('wb') as f:
        f.write(bytes(80) + struct.pack('<I', 12*n*n))
        for axis in range(3):
            for side in (0, n):
                def point(u, v):
                    # Cyclic rotations preserve the orientation of the face.
                    xyz = (side, u, v)
                    return xyz[-axis:] + xyz[:-axis]
                for i in range(n):
                    for j in range(n):
                        a, b = point(i, j), point(i+1, j)
                        c, d = point(i+1, j+1), point(i, j+1)
                        if side == 0:
                            b, d = d, b
                        f.write(triangle.pack(0,0,0,*a,*b,*c,0))
                        f.write(triangle.pack(0,0,0,*a,*c,*d,0))


def grab(page):
    with page.expect_download() as d:
        page.locator('#dense-download').click()
    data = Path(d.value.path()).read_bytes()
    faces, = struct.unpack_from('<I', data, 80)
    assert len(data) == 84 + 50*faces
    return {'facets':faces, 'sha256':hashlib.sha256(data).hexdigest()}


def run(url, chromium):
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        source = Path(tmp)/'Dense control.stl'
        cube(source)
        browser = pw.chromium.launch(executable_path=chromium, headless=True,
            args=['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader'])
        page = browser.new_page(viewport={'width':1440, 'height':960}, accept_downloads=True)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        # Observe worker creation/termination only. No fake output or timing changes.
        page.add_init_script("""{
            window.audit = {jobs:0, ended:0};
            const post = Worker.prototype.postMessage, terminate = Worker.prototype.terminate;
            Worker.prototype.postMessage = function(job, ...args) {
              if (job?.op && job.file) { this.dense = true; audit.jobs++; }
              return post.call(this, job, ...args);
            };
            Worker.prototype.terminate = function() {
              if (this.dense) audit.ended++;
              return terminate.call(this);
            };
            const read = IDBObjectStore.prototype.get;
            IDBObjectStore.prototype.get = function(key) {
              if (key === 'dense-copy' && sessionStorage.failRead)
                throw Error('simulated Tray read failure');
              return read.call(this, key);
            };
        }""")
        page.goto(url)
        loc = page.locator
        expect(loc('#stl')).to_be_enabled()
        page.set_input_files('#stl', str(source))
        expect(loc('#status')).to_contain_text('1 new model',timeout=45_000)
        page.get_by_role('button', name='Place on Table').first.click()
        tray_control(loc, '#height', 'mesh-tools').fill('152.5')
        tray_control(loc, '#keep', 'mesh-tools').select_option('below')
        expect(loc('#save')).to_contain_text('Saved')
        before = [loc('#'+k).input_value() for k in 'xyz']
        table = loc('#table canvas')
        tray_control(loc, '#preview', 'mesh-tools').click()
        page.wait_for_function('audit.jobs === 1')
        # The dense preview is sampled: there may be no triangle directly
        # under the centre pixel. Find one actual mesh hit, not empty orbit.
        box = table.bounding_box()
        x, y = box['x']+box['width']/2, box['y']+box['height']/2
        for dx, dy in [(0,0),(13,25),(-40,-10),(20,-23),(-8,17),(30,9),(-14,-15),
                       (2,-14),(-25,18),(44,-4),(-15,8),(11,13),(11,25),(50,12),(2,25)]:
            page.mouse.move(x+dx,y+dy)
            page.mouse.down()
            if loc('#status').text_content() == LOCK:
                break
            page.mouse.up()
        else:
            raise AssertionError('No sampled triangle hit; '+loc('#status').text_content())
        page.mouse.move(x+65, y+32, steps=3)
        page.mouse.up()
        expect(loc('#status')).to_have_text(LOCK)
        expect(loc('#cancel')).to_be_visible()
        assert page.evaluate('audit.ended') == 0, 'drag cancelled the active worker'
        assert before == [loc('#'+k).input_value() for k in 'xyz']
        for selector in ['#x','#mirror','#duplicate','#remove','#undo','#kind','#stl']:
            expect(loc(selector)).to_be_disabled()
        loc('#search').fill('absent')
        expect(loc('.asset')).to_have_count(0)
        loc('#search').fill('Dense')
        expect(loc('.asset')).to_have_count(1)
        expect(page.get_by_role('button', name='Place on Table').first).to_be_disabled()
        loc('#cancel').click()
        expect(loc('#last-cancel')).to_contain_text('cancelled — nothing changed')
        expect(loc('#cancel')).to_be_hidden()
        expect(loc('#dense-copy')).to_be_hidden()
        assert page.evaluate('audit.ended') == 1
        assert before == [loc('#'+k).input_value() for k in 'xyz']
        expect(loc('#x')).to_be_enabled()
        # Same source and parameters, this time verified and persisted.
        tray_control(loc, '#preview', 'mesh-tools').click()
        expect(loc('#dense-copy')).to_be_visible(timeout=120_000)
        expect(loc('#dense-copy strong')).to_have_text(WARNING)
        expect(loc('#pieces button')).to_have_count(1)
        expect(loc('#pieces')).to_contain_text(source.name)
        for selector in ['#result','#apply','#export']:
            expect(loc(selector)).to_be_hidden()
        copy = grab(page)
        assert 0 < copy['facets'] < 12*304*304
        tray_control(loc, '#preview', 'mesh-tools').click()
        expect(loc('#status')).to_contain_text('Discard the saved')
        assert page.evaluate('audit.jobs') == 2
        assert grab(page) == copy
        # Large pair: no worker dispatched, no active state or override.
        loc('#duplicate').click()
        tray_control(loc, '#kind', 'mesh-tools').select_option('join')
        tray_control(loc, '#preview', 'mesh-tools').click()
        expect(loc('#status')).to_have_text(REFUSAL)
        expect(loc('#last-refusal')).to_contain_text('nothing changed')
        expect(loc('#pieces button')).to_have_count(2)
        expect(loc('#cancel')).to_be_hidden()
        assert page.evaluate('audit.jobs') == 2
        expect(loc('#save')).to_contain_text('Saved')
        page.reload()
        expect(loc('#dense-copy strong')).to_be_visible(timeout=30_000)
        expect(loc('#dense-copy strong')).to_have_text(WARNING)
        expect(loc('#last-refusal')).to_contain_text('nothing changed')
        expect(loc('#last-cancel')).to_contain_text('cancelled — nothing changed')
        assert grab(page) == copy
        page.evaluate("sessionStorage.failRead='yes'")
        page.reload()
        expect(loc('#dense-unavailable')).to_be_visible()
        expect(loc('#dense-unavailable strong')).to_have_text(UNREADABLE)
        expect(loc('#dense-unavailable p')).to_have_text('No new working copy will overwrite the saved one.')
        expect(loc('#dense-retry')).to_have_text('Try again')
        loc('#pieces button').first.click()
        tray_control(loc, '#height', 'mesh-tools').fill('148.5')
        tray_control(loc, '#preview', 'mesh-tools').click()
        expect(loc('#status')).to_have_text(UNREADABLE)
        assert page.evaluate('audit.jobs') == 0
        page.evaluate("delete sessionStorage.failRead")
        loc('#dense-retry').click()
        expect(loc('#dense-copy')).to_be_visible(timeout=30_000)
        expect(loc('#dense-unavailable')).to_be_hidden()
        assert grab(page) == copy
        # Discard is explicit, two-step, independent of the original.
        loc('#dense-discard').click()
        loc('#dense-keep').click()
        assert grab(page) == copy
        loc('#dense-discard').click()
        loc('#dense-remove').click()
        expect(loc('#dense-copy')).to_be_hidden()
        expect(loc('#pieces button')).to_have_count(2)
        expect(loc('.asset')).to_have_count(1)
        assert not errors, errors
        print(json.dumps({'synthetic':True,'inputFacets':12*304*304,'bytes':source.stat().st_size,
          'output':copy,'realWorkerCancel':True,'refusedBeforeSolve':True,
          'dragSuppressed':True,'shelfBrowse':True,'savedHistory':True,
          'byteIdenticalReopenAndReadFailureRetry':True,'errors':errors}, indent=2))
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--url', default='http://127.0.0.1:4281')
    parser.add_argument('--chromium', required=True)
    args = parser.parse_args()
    run(args.url, args.chromium)

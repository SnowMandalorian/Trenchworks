"""Exercise the built Studio with two generated channel sections. No private STL files.

From Studio after a production build:
  CHROMIUM_PATH=/usr/bin/chromium python tests/join_public_workflow.py
"""
from collections import Counter, defaultdict
from contextlib import contextmanager
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from time import monotonic
import struct
import threading

from playwright.sync_api import expect, sync_playwright
from workflow import tray_control


def channel(length, height):
    # A U extrusion with a single dimple that just breaks through the inner wall.
    section = [(-50, 0), (50, 0), (50, height), (15, height),
               (15, 3), (-15, 3), (-15, height), (-50, height)]
    p = [(x, y, z) for x in (-length / 2, length / 2) for y, z in section]
    faces = []
    for i, j, k in [(0, 1, 4), (0, 4, 5), (1, 2, 3), (1, 3, 4), (0, 5, 6), (0, 6, 7)]:
        faces.extend([(i, k, j), (i + 8, j + 8, k + 8)])
    for i in range(8):
        j = (i + 1) % 8
        faces.append((i, j, j + 8))
        if i == 1:
            p.append((length / 6, 14.9999, height / 3))
            faces.extend([(i, j + 8, 16), (j + 8, i + 8, 16), (i + 8, i, 16)])
        else:
            faces.append((i, j + 8, i + 8))
    return bytes(80) + struct.pack('<I', len(faces)) + b''.join(
        struct.pack('<12fH', 0, 0, 0, *p[i], *p[j], *p[k], 0) for i, j, k in faces)


def audit(data, length):
    # Independent binary record, directed-edge, connectivity, extent and volume checks.
    n, = struct.unpack_from('<I', data, 80)
    assert len(data) == 84 + 50 * n and n > 0
    points = defaultdict(set)
    edges = Counter()
    volume = 0
    for face in struct.iter_unpack('<12x9f2x', data[84:]):
        a, b, c = face[:3], face[3:6], face[6:]
        for i, j in [(a, b), (b, c), (c, a)]:
            assert i != j
            edges[i, j] += 1
            points[i].add(j)
        volume += sum(a[k] * (b[k-2] * c[k-1] - b[k-1] * c[k-2]) for k in range(3)) / 6
    assert all(count == edges[j, i] == 1 for (i, j), count in edges.items())
    seen, stack = set(), [a]
    while stack:
        v = stack.pop()
        if v not in seen:
            seen.add(v)
            stack.extend(points[v] - seen)
    # Cross-section = two walls and floor, less the dimples (triangular
    # pyramids); subtract just the 0.20 mm overlap of the shorter section.
    expected = length * sum(70*h + 30*3 - 35*h/6 for h in [25, 26]) - 0.2 * (70*25 + 30*3)
    assert seen == points.keys() and abs(volume - expected) < expected * 0.0001, volume
    size = [max(axis) - min(axis) for axis in zip(*points)]
    assert all(abs(x-y) < 0.0001 for x, y in zip(size, (length*2 - 0.2, 100, 26))), size
    return dict(faces=n, size=size, volume=volume, sha256=sha256(data).hexdigest())


@contextmanager
def serve():
    root = Path(__file__).resolve().parents[1] / 'dist'
    assert (root / 'index.html').exists(), 'Build Studio first'
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=root))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f'http://127.0.0.1:{server.server_port}'
    finally:
        server.shutdown()
        thread.join()
        server.server_close()


def exercise(browser, url, length, failure=False):
    context = browser.new_context(accept_downloads=True, viewport={'width': 1500, 'height': 950})
    page = context.new_page()
    errors, downloads = [], []
    page.on('download', lambda d: downloads.append(d.suggested_filename))
    page.on('pageerror', lambda e: errors.append(str(e)))
    # Hold back the first original-edge analysis, not the separate contact
    # check or the geometry worker. An early click on Find a fit used to vanish.
    pending = []
    page.route('**/terrain.worker-*.js', lambda route: pending.append(route), times=1)
    page.goto(url)
    loc = page.locator
    expect(loc('#stl')).to_be_enabled()
    originals = [channel(length, height) for height in [25, 26]]
    page.set_input_files('#stl', [dict(name=f'U{i}.stl', mimeType='model/stl', buffer=b)
                                  for i, b in enumerate(originals)])
    expect(loc('#status')).to_contain_text('2 new')
    for i, x in enumerate([0, length-2]):
        loc('.asset').filter(has_text=f'U{i}.stl').get_by_role('button', name='Place on Table').click()
        for axis, val in [('x', x), ('y', 0)]:
            tray_control(loc, '#'+axis, 'exact-placement').fill(str(val))
            loc('#' + axis).press('Tab')
    expect(loc('#fit-info')).to_contain_text('Reading the original edges')
    expect(loc('#match')).to_be_disabled(timeout=1000)
    expect(loc('#check-fit')).to_be_enabled()
    # The waiting label renders before the asynchronous source read starts
    # the worker. Wait on the actual intercepted request, not on the label.
    until = monotonic() + 5
    while not pending and monotonic() < until:
        page.wait_for_timeout(20)
    assert len(pending) == 1, 'Original-edge worker never started'
    if failure:
        pending[0].fulfill(content_type='application/javascript', body=(
            'self.onmessage=()=>self.postMessage({error:"Original checksum mismatch."})'))
        expect(loc('#fit-info')).to_contain_text('Restore a verified backup.')
        expect(loc('#fit-info')).to_contain_text('by hand')
        expect(loc('#match')).to_be_disabled()
        expect(loc('#slide')).to_be_disabled()
        expect(loc('#check-fit')).to_be_enabled()
        if loc('#exact-placement').get_attribute('open') is None:
            loc('#exact-placement > summary').click()
        loc('#x').fill('72')
        loc('#x').press('Tab')
        expect(loc('#x')).to_have_value('72')
        expect(loc('#pieces button')).to_have_count(2)
        assert not errors and not downloads
        context.close()
        print('Simulated checksum failure, manual placement retained', flush=True)
        return
    pending[0].continue_()
    expect(loc('#fit-info')).to_contain_text('Possible overlap', timeout=15000)
    expect(loc('#match')).to_be_enabled()
    tray_control(loc, '#match', 'fit-tools').click()
    expect(loc('#fit-banner')).to_contain_text('of 4')
    tray_control(loc, '#accept', 'fit-tools').click()
    expect(loc('#x')).to_have_value(str(length))
    expect(loc('#fit-info')).to_contain_text('Touching')
    pieces = loc('#pieces button')

    def join(overlap, message):
        tray_control(loc, '#kind', 'mesh-tools').select_option('join')
        if overlap:
            tray_control(loc, '#embed', 'mesh-tools').check()
        tray_control(loc, '#preview', 'mesh-tools').click()
        expect(loc('#status')).to_contain_text(message, timeout=15000)

    for i in range(2):
        pieces.nth(i).click()
        join(True, 'Crossing surfaces')
        expect(loc('#apply')).to_be_hidden()
        loc('#repair-first').click()
        expect(loc('#status')).to_contain_text('Preview ready', timeout=15000)
        expect(loc('#status')).to_contain_text('no remaining crossings')
        loc('#apply').click()
        expect(loc('#status')).to_contain_text('Replaced')
        expect(loc('#fit-info')).to_contain_text('Touching')
    join(False, 'need to overlap')
    expect(loc('#apply')).to_be_hidden()
    join(True, 'One closed solid')
    expect(loc('#x')).to_have_value(str(length))
    expect(pieces).to_have_count(2)
    oversized = length * 2 - 0.2 > 256
    if oversized:
        loc('#export').click()
        expect(loc('#status')).to_contain_text('256 mm')
    else:
        expect(loc('#oversize')).to_be_hidden()
    assert not downloads, downloads
    with page.expect_download() as dl:
        loc('#oversize' if oversized else '#export').click()
    data = dl.value.path().read_bytes()
    result = audit(data, length)
    loc('#apply').click()
    expect(pieces).to_have_count(1)
    expect(loc('#save')).to_contain_text('Saved')
    loc('#undo').click()
    expect(pieces).to_have_count(2)
    expect(loc('#save')).to_contain_text('Saved')
    page.reload()
    expect(pieces).to_have_count(2)
    expect(loc('.asset')).to_have_count(5)
    page.set_input_files('#stl', dict(name='Reloaded.stl', mimeType='model/stl', buffer=data))
    expect(loc('#status')).to_contain_text('Already on the Shelf.')
    expect(loc('.asset')).to_have_count(5)
    for i, original in enumerate(originals):
        page.set_input_files('#stl', dict(name=f'U{i}.stl', mimeType='model/stl', buffer=original))
        expect(loc('#progress')).to_be_hidden()
        expect(loc('#status')).to_contain_text('Already on the Shelf.')
        expect(loc('.asset')).to_have_count(5)
    assert len(downloads) == 1 and downloads[0].startswith('Oversized-') == oversized
    assert not errors, errors
    context.close()
    print(json.dumps(result), flush=True)


if __name__ == '__main__':
    with serve() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),
                                     args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        exercise(browser, url, 100, failure=True)
        for length in [100, 150]:
            exercise(browser, url, length)
        browser.close()

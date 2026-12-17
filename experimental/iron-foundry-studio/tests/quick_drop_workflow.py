"""Quick Drop must use the footprint, not just the ray, in the built Studio."""
import argparse
import struct
from playwright.sync_api import expect, sync_playwright
from workflow import tray_control
from offline_renderer import ORIGIN, files, upload
from surface_placement import fixture


def channel():
    """Solid U profile: 100 square, central 30 mm opening, floor 3 and shoulders 10."""
    outline = [(0, 0), (100, 0), (100, 10), (65, 10), (65, 3), (35, 3), (35, 10), (0, 10)]
    cap = [(0, 1, 4), (0, 4, 5), (1, 2, 3), (1, 3, 4), (0, 5, 6), (0, 6, 7)]
    points = [(x, y, z) for y in (0, 100) for x, z in outline]
    faces = cap + [(a + 8, c + 8, b + 8) for a, b, c in cap]
    for i in range(8):
        j = (i + 1) % 8
        faces.extend([(i, i + 8, j + 8), (i, j + 8, j)])
    return bytes(80) + struct.pack('<I', len(faces)) + b''.join(
        struct.pack('<12fH', 0, 0, 0, *points[i], *points[j], *points[k], 0) for i, j, k in faces)


def run(chromium):
    entries = files(None)
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=chromium, headless=True,
            args=['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        for width, expected in [(16, 3), (42, 10)]:
            page = browser.new_page(viewport={'width': 1440, 'height': 900})
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.route('**/*', lambda r: r.fulfill(status=200, **entries[r.request.url])
                       if r.request.url in entries and r.request.method == 'GET' else r.abort())
            page.add_init_script("""{
                const post = Worker.prototype.postMessage;
                window.drops = 0;
                Worker.prototype.postMessage = function(job, ...args) {
                  if (job?.kind === 'drop') {
                    drops++;
                    if (window.pauseDrop) {
                      window.lateDispatch = () => post.call(this, job, ...args);
                      return;
                    }
                    if (window.corruptDrop)
                      job.moving.blob = new Blob([new Uint8Array([42]), job.moving.blob.slice(1)]);
                  }
                  return post.call(this, job, ...args);
                };
            }""")
            page.goto(ORIGIN + 'index.html')
            loc = page.locator
            expect(loc('#stl')).to_be_enabled()
            upload(page, 'U.stl', channel())
            page.get_by_role('button', name='Place on Table').click()
            upload(page, 'Block.stl', fixture(width/12, 2.2, .5))
            canvas = loc('#table canvas')
            rect = canvas.bounding_box()
            target = {'x': rect['width']/2, 'y': rect['height']/2}
            def drop():
                loc('.asset').filter(has_text='Block.stl').drag_to(canvas, target_position=target)
            pieces = loc('#pieces button')
            if width == 42:
                page.evaluate('window.pauseDrop=true')
                drop()
                page.wait_for_function('window.lateDispatch !== undefined')
                expect(loc('#fit-banner')).to_contain_text('Esc to cancel')
                expect(pieces).to_have_count(1)
                page.keyboard.press('Escape')
                expect(loc('#fit-banner')).to_contain_text('cancelled')
                page.evaluate('window.pauseDrop=false; window.lateDispatch();window.corruptDrop=true')
                drop()
                expect(loc('#fit-banner')).to_contain_text('checksum mismatch', timeout=15000)
                expect(pieces).to_have_count(1)
                page.evaluate('window.corruptDrop=false')
            drop()
            expect(pieces).to_have_count(2, timeout=15000)
            x, y, z = [float(loc('#' + key).input_value()) for key in 'xyz']
            assert 35 < x + width/2 < 65 and y > 0 and y + 22 < 100
            tray_control(loc, '#check-fit', 'fit-tools').click()
            expect(loc('#check-fit')).to_have_text('Check contact', timeout=15000)
            note = loc('#fit-info').inner_text()
            print(width, (x, y, z), note, flush=True)
            assert abs(z - expected) < 1e-7
            assert 'Touching' in note
            loc('#undo').click()
            expect(pieces).to_have_count(1)
            loc('#redo').click()
            expect(pieces).to_have_count(2)
            expect(loc('#save')).to_have_text('Saved on this device')
            page.reload()
            expect(pieces).to_have_count(2)
            pieces.last.click()
            expect(loc('#z')).to_have_value(str(expected))
            if width == 42:
                def drag(alt=False):
                    loc('#fit').click()
                    rect = canvas.bounding_box()
                    cx = rect['x'] + rect['width']/2
                    cy = rect['y'] + rect['height']/2 - 24
                    if alt:
                        page.keyboard.down('Alt')
                    page.mouse.move(cx, cy)
                    page.mouse.down()
                    page.mouse.move(cx + 8, cy, steps=3)
                    page.mouse.up()
                    if alt:
                        page.keyboard.up('Alt')
                    expect(loc('#selection')).to_have_text('Block.stl')
                drag()
                expect(loc('#status')).to_contain_text('Placed at first surface contact', timeout=15000)
                assert float(loc('#x').input_value()) != x
                expect(loc('#z')).to_have_value('10')
                assert page.evaluate('drops') == 1
                loc('#undo').click()
                assert float(loc('#x').input_value()) == x
                if loc('#exact-placement').get_attribute('open') is None:
                    loc('#exact-placement > summary').click()
                loc('#z').fill('13')
                loc('#z').press('Tab')
                drag(alt=True)
                assert float(loc('#x').input_value()) != x
                expect(loc('#z')).to_have_value('13')
                tray_control(loc, '#group', 'fit-tools').click()
                grouped_x = float(loc('#x').input_value())
                drag()
                expect(loc('#fit-info')).to_contain_text('Grouped')
                expect(loc('#z')).to_have_value('13')
                assert float(loc('#x').input_value()) != grouped_x
                assert page.evaluate('drops') == 1
                print('Cancel, stale dispatch, changed source, normal release, Alt and grouped controls passed.')
            page.close()
        assert not errors, errors
        browser.close()


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--chromium', required=True)
    run(p.parse_args().chromium)

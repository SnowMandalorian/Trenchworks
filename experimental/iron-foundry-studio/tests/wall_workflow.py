"""Exercise measured wall contact in the built renderer. Synthetic STLs only."""
import argparse
import struct
from playwright.sync_api import sync_playwright, expect
from offline_renderer import files, ORIGIN
from workflow import tray_control, box


def run(chromium):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=chromium,
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        page = browser.new_page(viewport={'width': 1366, 'height': 768})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        entries = files(None)

        def serve(route):
            entry = entries.get(route.request.url)
            if entry and route.request.method == 'GET':
                route.fulfill(status=200, **entry)
            else:
                route.abort()
        page.route('**/*', serve)
        page.goto(ORIGIN + 'index.html')
        loc = page.locator
        expect(loc('#stl')).to_be_enabled()

        def load(name, payload):
            page.set_input_files('#stl', {'name': name, 'mimeType': 'model/stl', 'buffer': payload})
            loc('.asset').filter(has_text=name).get_by_role('button', name='Place on Table').click()

        def value(field, v):
            if loc('#exact-placement').get_attribute('open') is None:
                loc('#exact-placement summary').click()
            loc('#' + field).fill(str(v))
            loc('#' + field).press('Tab')

        load('Wall.stl', box())
        loc('#duplicate').click()
        value('x', 13)
        value('y', 0)
        info, snap = loc('#fit-info'), tray_control(loc, '#snap-to-touch', 'fit-tools')
        expect(info).to_contain_text('Near · 1.00 mm', timeout=15000)
        expect(snap).to_be_enabled()
        old = loc('#x').input_value()
        snap.click()
        expect(info).to_contain_text('Preview only')
        expect(loc('#x')).to_have_value(old)
        tray_control(loc, '#accept', 'fit-tools').click()
        expect(info).to_contain_text('Touching')
        expect(loc('#x')).to_have_value('12')
        expect(loc('#pieces button')).to_have_count(2)
        tray_control(loc, '#kind', 'mesh-tools').select_option('join')
        tray_control(loc, '#embed', 'mesh-tools').check()
        tray_control(loc, '#preview', 'mesh-tools').click()
        expect(loc('#status')).to_contain_text('Snap the two openings flush first')
        expect(loc('#result')).to_be_hidden()
        loc('#undo').click()
        expect(loc('#x')).to_have_value('13')
        value('x', 11)
        expect(info).to_contain_text('Overlapping')
        old = loc('#x').input_value()
        snap.click()
        expect(info).to_contain_text('Preview only')
        expect(loc('#x')).to_have_value(old)
        tray_control(loc, '#accept', 'fit-tools').click()
        expect(loc('#x')).to_have_value('12')
        loc('#resize-mm').fill('26')
        loc('[data-nudge="+X"]').click()
        expect(loc('#resize-mm')).to_have_value('26')
        expect(loc('#preview')).to_be_disabled()
        loc('#resize-mm').press('Escape')
        expect(loc('#x')).to_have_value('13')
        loc('#duplicate').click()
        value('x', .5)
        value('y', 0)
        loc('#pieces button').nth(1).click()
        tray_control(loc, '#mate', 'fit-tools').select_option(index=0)
        expect(info).to_contain_text('No clear slide')
        expect(snap).to_be_disabled()
        # A deliberate slide must reject an intervening piece even if
        # neither endpoint intersects it. Delete the obstruction and retry.
        value('x', 40)
        loc('#pieces button').nth(2).click()
        value('x', 20)
        loc('#pieces button').nth(1).click()
        tray_control(loc, '#mate', 'fit-tools').select_option(index=0)
        tray_control(loc, '#slide', 'fit-tools').click()
        expect(info).to_contain_text('blocked')
        expect(loc('#x')).to_have_value('40')
        expect(loc('#accept')).to_be_hidden()
        loc('#pieces button').nth(2).click()
        loc('#remove').click()
        loc('#pieces button').last.click()
        tray_control(loc, '#slide', 'fit-tools').click()
        expect(info).to_contain_text('X -28.0000 mm')
        expect(loc('#x')).to_have_value('40')
        page.keyboard.press('Escape')
        expect(loc('#accept')).to_be_hidden()
        expect(loc('#x')).to_have_value('40')
        tray_control(loc, '#slide', 'fit-tools').click()
        tray_control(loc, '#accept', 'fit-tools').click()
        expect(loc('#x')).to_have_value('12')
        loc('#undo').click()
        expect(loc('#x')).to_have_value('40')
        # A missing face must not inherit affirmative contact from the intact wall.
        source = bytearray(box()[:-50])
        struct.pack_into('<I', source, 80, 11)
        load('Open.stl', bytes(source))
        expect(loc('#fit-info')).not_to_contain_text('Reading the original edges')
        expect(snap).to_be_hidden()
        assert not errors, errors
        print('PASS: 1 mm gap and overlap, flush placement, Undo, no implicit seam overlap, pending dimension retained, third object and open wall protected')
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chromium', required=True)
    run(parser.parse_args().chromium)

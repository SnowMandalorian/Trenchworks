"""Run like workflow.py after building Studio. Also requires Pillow."""
import argparse
import io
import json
from pathlib import Path

from PIL import Image, ImageChops
from playwright.sync_api import expect, sync_playwright

from workflow import tray_control, box, metadata


def run(url, chromium, out):
    models = Path(__file__).resolve().parents[3] / 'examples' / 'iron-foundry'
    modes = ['clay', 'stone', 'iron']
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=chromium, headless=True,
            args=['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        errors = []

        def workspace():
            page = browser.new_page(viewport={'width': 1440, 'height': 900}, accept_downloads=True)
            page.on('pageerror', lambda err: errors.append(str(err)))
            page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
            page.goto(url)
            expect(page.locator('#stl')).to_be_enabled()
            control = page.get_by_role('combobox', name='Table finish (view only)')
            expect(control).to_have_value('clay')
            return page, control

        def place(page, source):
            page.set_input_files('#stl', source)
            expect(page.locator('#status')).to_contain_text('1 new model')
            page.get_by_role('button', name='Place on Table').click()
            expect(page.locator('#pieces button')).to_have_count(1)
            expect(page.locator('#save')).to_contain_text('Saved')

        page, control = workspace()
        place(page, models / 'foundry-strict.stl')
        tray_control(page.locator, '#kind', 'mesh-tools').select_option('export')  # no cut guide over the sample
        canvas = page.locator('#table canvas')

        def capture(mode):
            control.select_option(mode)
            page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))")
            return Image.open(io.BytesIO(canvas.screenshot())).convert('RGB')

        images = {}
        for mode in modes:
            images[mode] = capture(mode)
            page.screenshot(path=str(out / (mode + '.png')))
        changed = {}
        for a, b in [('clay', 'stone'), ('stone', 'iron'), ('iron', 'clay')]:
            diff = ImageChops.difference(images[a], images[b]).convert('L')
            changed[a + '_' + b] = sum(diff.histogram()[8:])
            assert changed[a + '_' + b] > 5000, changed
        assert not ImageChops.difference(images['clay'], capture('clay')).getbbox()
        control.select_option('stone')
        page.locator('#undo').click()  # one Undo must remove placement, not paint
        expect(page.locator('#pieces button')).to_have_count(0)
        page.locator('#redo').click()
        expect(page.locator('#pieces button')).to_have_count(1)
        expect(control).to_have_value('stone')
        page.locator('#pieces button').click()  # restore selection brackets after Undo cleared selection
        # Undo emptied the table and Redo fitted the camera again. Compare
        # the restored finish to a fresh application at this same camera.
        restored = Image.open(io.BytesIO(canvas.screenshot())).convert('RGB')
        assert ImageChops.difference(restored, capture('clay')).getbbox()
        assert not ImageChops.difference(restored, capture('stone')).getbbox()
        expect(page.locator('#save')).to_contain_text('Saved')
        page.reload()
        expect(page.locator('#pieces button')).to_have_count(1)
        expect(control).to_have_value('clay')
        page.close()

        # New browser contexts: recompute each capped cut from the same original
        # instead of re-downloading a retained preview under different finishes.
        exports = {}
        for mode in modes:
            page, control = workspace()
            control.select_option(mode)
            place(page, {'name': 'Test Block.stl', 'mimeType': 'model/stl', 'buffer': box()})
            tray_control(page.locator, '#height', 'mesh-tools').fill('2')
            tray_control(page.locator, '#keep', 'mesh-tools').select_option('below')
            tray_control(page.locator, '#preview', 'mesh-tools').click()
            expect(page.locator('#status')).to_contain_text('Preview ready', timeout=30_000)
            expect(control).to_have_value(mode)
            with page.expect_download() as download:
                page.locator('#export').click()
            data = Path(download.value.path()).read_bytes()
            info = metadata(data)
            assert info['min'] == [0, 0, 0] and info['max'] == [12, 10, 2], info
            exports[mode] = data
            page.close()
        assert len(set(exports.values())) == 1, 'STL changed with display finish'
        assert not errors, errors
        print(json.dumps({'visual': 'foundry-strict.stl', 'changed_pixels': changed,
                          'clay_restored': True, 'undo_redo': True, 'reload_defaults_to_clay': True,
                          'synthetic_box_cuts': {k: metadata(v) for k, v in exports.items()},
                          'byte_identical': True, 'errors': errors}, indent=2))
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--url', default='http://127.0.0.1:4281')
    parser.add_argument('--chromium', required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    run(args.url, args.chromium, args.out)

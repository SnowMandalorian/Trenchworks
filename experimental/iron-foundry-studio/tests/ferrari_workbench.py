"""Run like table_finish.py against built Studio; uses Playwright and Pillow."""
import argparse
import io
import json
from pathlib import Path

from PIL import Image, ImageStat
from playwright.sync_api import expect, sync_playwright
from workflow import tray_control


def run(url, chromium, out):
    source = Path(__file__).resolve().parents[3] / 'examples/iron-foundry/foundry-strict.stl'
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=chromium, headless=True,
            args=['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        page = browser.new_page(viewport={'width': 900, 'height': 720})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(url)
        canvas = page.locator('#table canvas')
        expect(canvas).to_be_visible()
        page.set_input_files('#stl', source)
        page.get_by_role('button', name='Place on Table').click()
        page.locator('#duplicate').click()
        expect(page.locator('#pieces button')).to_have_count(2)
        tray_control(page.locator, '#kind', 'mesh-tools').select_option('export')  # No cut-plane overlay.

        def settled():
            page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r())))')

        def layout(w, h):
            page.set_viewport_size({'width': w, 'height': h})
            page.locator('#table').scroll_into_view_if_needed()
            settled()
            # Visible according to CSS is not enough: WebGL used to cover all
            # four buttons as soon as the list of placed pieces wrapped.
            covered = page.locator('.workbar :is(select,button)').evaluate_all("""controls =>
                controls.filter(c => {
                    const r = c.getBoundingClientRect();
                    return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2) !== c;
                }).map(c => c.id || c.ariaLabel)""")
            assert not covered, (w, h, covered)
            assert page.evaluate('document.body.scrollWidth <= innerWidth'), (w, h)
            page.screenshot(path=out / f'table-{w}x{h}.png')

        def capture(name, above):
            settled()
            image = Image.open(io.BytesIO(canvas.screenshot())).convert('RGB')
            image.save(out / (name + '.png'))
            # Far from the fitted model: warm timber above vs neutral backdrop below.
            r, _, b = ImageStat.Stat(image.crop((8, 60, 30, 82))).mean
            assert (r - b > 12) == above, (name, r, b)

        sizes = [(900, 720), (851, 700), (1024, 768), (1366, 768), (1920, 1080)]
        layout(*sizes[0])
        page.locator('#undo').click()
        expect(page.locator('#pieces button')).to_have_count(1)
        page.locator('#redo').click()
        expect(page.locator('#pieces button')).to_have_count(2)
        page.locator('#pieces button').last.click()  # Reselect after Undo/Redo.
        page.locator('#fit').click()
        capture('from-above', True)
        page.keyboard.press('Tab')
        expect(page.locator('#flip-view')).to_be_focused()
        page.keyboard.press('Enter')
        capture('from-below', False)
        page.locator('#flip-view').click()
        capture('restored', True)

        # Drag empty space through the horizon, independent of the Flip button.
        rect = canvas.bounding_box()
        x, y, h = rect['x'] + 8, rect['y'], rect['height']
        page.mouse.move(x, y + .70*h)
        page.mouse.down()
        page.mouse.move(x, y + .43*h, steps=4)
        page.mouse.up()
        capture('orbited-under', False)
        page.locator('#flip-view').click()
        for size in sizes[1:]:
            layout(*size)
        expect(page.locator('#pieces button')).to_have_count(2)
        assert not errors, errors
        print(json.dumps({'workbar_hit_targets': sizes, 'undo_redo': True,
                          'keyboard_flip': True, 'mouse_flip': True, 'orbit_under': True}))
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--url', default='http://127.0.0.1:4281')
    parser.add_argument('--chromium', required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    run(args.url, args.chromium, args.out)

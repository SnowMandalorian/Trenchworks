"""Check scale guides in an empty profile against Studio's production dist."""
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
import argparse


def run(dist, executable, out):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=executable, headless=True,
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        page = browser.new_page(viewport={'width': 1440, 'height': 960})
        page.set_default_timeout(5000)
        def handle(route):
            file = (dist / urlparse(route.request.url).path.lstrip('/')).resolve()
            if file.is_relative_to(dist) and file.is_file():
                route.fulfill(path=file)
            else:
                route.abort()
        page.route('**/*', handle)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto('https://studio.invalid/index.html')
        def button(label):
            return page.get_by_role('button', name=label, exact=True)
        expect(page.locator('#stl')).to_be_enabled()
        button('Scale references').click()
        expect(page.locator('[data-reference]')).to_have_count(14)
        page.locator('[data-reference="reference:guard"]').click()
        expect(page.locator('#count')).to_have_text('1 piece')
        expect(page.locator('#scale')).to_be_disabled()
        expect(page.locator('#preview')).to_be_disabled()
        expect(page.locator('#adv-open')).to_be_disabled()
        page.locator('#turn').click()
        expect(page.locator('#angle')).to_have_value('15')
        page.locator('#duplicate').click()
        expect(page.locator('#count')).to_have_text('2 pieces')
        button('Lock').click()
        expect(page.locator('#remove')).to_be_disabled()
        expect(page.locator('#save')).to_contain_text('Saved')
        page.reload()
        expect(page.locator('#count')).to_have_text('2 pieces')
        page.locator('#pieces [data-piece-id]').last.click()
        button('Unlock').click()
        page.locator('#remove').click()
        expect(page.locator('#count')).to_have_text('1 piece')
        button('Scale references').click()
        button('Hide all').click()
        button('Show all').click()
        button('Footprints').click()
        expect(button('Footprints')).to_have_attribute('aria-pressed', 'false')
        canvas = page.locator('#table > canvas').first
        size = canvas.bounding_box()
        page.locator('[data-reference="reference:marine"]').drag_to(canvas,
            target_position={'x':size['width']*.75, 'y':size['height']*.50})
        expect(page.locator('#count')).to_have_text('2 pieces')
        expect(page.locator('#selection')).to_contain_text('Space Marine')
        if out:
            page.screenshot(path=out)
        assert not errors, errors
        print('PASS: 14 refs, placement, fixed scale, no tools, rotate, duplicate, lock, save/reload, remove, toggle, drag')
        browser.close()


if __name__ == '__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--dist', type=Path, default=Path('dist'))
    p.add_argument('--chromium')
    p.add_argument('--out')
    args=p.parse_args()
    run(args.dist.resolve(),args.chromium,args.out)

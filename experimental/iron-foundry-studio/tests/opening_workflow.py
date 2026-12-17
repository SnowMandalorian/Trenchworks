"""Check product language through the real Shelf, with a deliberately solid doorway-named fixture."""
import argparse
from playwright.sync_api import expect, sync_playwright
from shelf_workflow import observed_page
from workflow import box

if __name__ == '__main__':
    args = argparse.ArgumentParser()
    args.add_argument('--url', default='http://127.0.0.1:4281')
    args.add_argument('--chromium', required=True)
    opts = args.parse_args()
    with sync_playwright() as tools:
        browser = tools.chromium.launch(executable_path=opts.chromium, headless=True,
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        page, errors = observed_page(browser, opts.url)
        page.set_input_files('#stl', {'name':'Bunker doorway 58mm.stl',
            'mimeType':'model/stl', 'buffer':box()})
        page.locator('.asset').get_by_role('button', name='Inspect', exact=True).click()
        dialog = page.get_by_role('dialog', name='Inspect Bunker doorway 58mm.stl')
        expect(dialog.locator('dt:has-text("Overall footprint") + dd')).to_have_text('12.00 × 10.00 mm (X × Y)')
        expect(dialog.locator('dt:has-text("Overall height") + dd')).to_have_text('10.00 mm (Z)')
        expect(dialog.locator('dt:has-text("Clear opening") + dd')).to_have_text('Not measured')
        expect(dialog.locator('dt:has-text("Check clearance") + dd')).to_contain_text('scale reference')
        expect(dialog.locator('dt:has-text("Mating edges") + dd')).to_have_text('Not verified · use Table → Check contact.')
        assert not page.evaluate('sourceReads')
        assert not errors, errors
        print('PASS: filename size and outer bounds did not become opening width; no source reread.')

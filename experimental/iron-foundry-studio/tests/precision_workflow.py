"""Run against the built Studio entry. Synthetic box; inspect the actual downloaded binary."""
import argparse, json, pathlib
from playwright.sync_api import sync_playwright, expect
from workflow import box, metadata

def run(url, chromium, out):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=chromium, headless=True,
            args=['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        page = browser.new_page(viewport={'width':1440,'height':960},accept_downloads=True)
        errors = []
        page.on('pageerror',lambda e: errors.append(str(e)))
        loc = page.locator
        page.goto(url)
        expect(loc('#stl')).to_be_enabled()
        expect(loc('.axis-nudges')).to_be_hidden()
        page.set_input_files('#stl',{'name':'Plinth.stl','mimeType':'model/stl','buffer':box(10)})
        expect(loc('#status')).to_contain_text('1 new model')
        page.get_by_role('button',name='Place on Table').click()
        expect(loc('#resize-source')).to_have_text('12 × 10 × 10 mm')
        expect(loc('.axis-nudges')).to_be_visible()
        loc('#kind').select_option('export')
        loc('#resize-mm').fill('-12')
        loc('#resize-apply').click()
        expect(loc('#resize-message')).to_contain_text('positive')
        expect(loc('#preview')).to_be_disabled()
        loc('#resize-mm').press('Escape')
        expect(loc('#preview')).to_be_enabled()
        loc('#resize-axis').select_option(label='Height')
        loc('#resize-mm').fill('20')
        loc('#resize-mm').press('Enter')
        expect(loc('#resize-current')).to_have_text('24 × 20 × 20 mm')
        expect(loc('#resize-note')).to_contain_text('Resized from original')
        loc('#fit').click()
        loc('#undo').click()
        expect(loc('#scale')).to_have_value('1')
        loc('#redo').click()
        expect(loc('#x')).to_have_value('-26')
        expect(loc('#y')).to_have_value('-5')
        expect(loc('#z')).to_have_value('0')
        def nudge(symbol):
            loc('[data-nudge="'+symbol+'"]').click()
        nudge('+X'); nudge('-Y')
        expect(loc('#x')).to_have_value('-25')
        expect(loc('#y')).to_have_value('-6')
        loc('.axis-nudges select').select_option('0.1')
        nudge('+Z')
        expect(loc('#z')).to_have_value('0.1')
        nudge('-Z')
        expect(loc('#z')).to_have_value('0')
        loc('#duplicate').click()
        loc('#fit').click()
        nudge('-X')
        expect(loc('#x')).to_have_value('-13.1')
        loc('#pieces button').first.click()
        expect(loc('#x')).to_have_value('-25')
        expect(loc('#save')).to_contain_text('Saved')
        page.reload()
        expect(loc('#pieces button')).to_have_count(2)
        expect(loc('.axis-nudges')).to_be_hidden()
        loc('#pieces button').first.click()
        expect(loc('#resize-current')).to_have_text('24 × 20 × 20 mm')
        expect(loc('#resize-note')).to_contain_text('200%')
        expect(loc('.axis-nudges')).to_be_visible()
        loc('#kind').select_option('export')
        page.screenshot(path=str(out/'precision.png'))
        loc('#preview').click()
        expect(loc('#status')).to_contain_text('Preview ready',timeout=30000)
        with page.expect_download() as d:
            loc('#export').click()
        geometry=metadata(pathlib.Path(d.value.path()).read_bytes())
        assert geometry['min']==[-5,-6,0] and geometry['max']==[19,14,20],geometry
        assert d.value.suggested_filename.endswith('-resized.stl')
        loc('#resize-reset').click()
        expect(loc('#result')).to_be_hidden()
        expect(loc('#resize-current')).to_have_text('12 × 10 × 10 mm')
        # Existing A1 dimensions gate must still reject too-large exports.
        loc('#resize-axis').select_option(label='Width')
        loc('#resize-mm').fill('257')
        loc('#resize-apply').click()
        loc('#preview').click()
        expect(loc('#status')).to_contain_text('Preview ready',timeout=30000)
        loc('#export').click()
        expect(loc('#status')).to_contain_text('Not exported')
        loc('#remove').click()
        expect(loc('.axis-nudges')).to_be_hidden()
        assert not errors, errors
        print(json.dumps({'export':geometry,'file':d.value.suggested_filename,
            'confirmed':['invalid size blocked','anchor preserved','undo/redo','world X/Y/Z','selected only',
            'reload size and note','checked download','stale export cleared','original size restored','A1 oversized export blocked'],'errors':errors},indent=2))
        browser.close()

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--url',default='http://127.0.0.1:4281')
    p.add_argument('--chromium',required=True)
    p.add_argument('--out',type=pathlib.Path,required=True)
    a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True);run(a.url,a.chromium,a.out)

"""Real Chromium filesystem drag data. Does not simulate Windows Explorer."""
from pathlib import Path
import tempfile, argparse, time, re
from urllib.parse import urlsplit, unquote
from urllib.request import url2pathname
from playwright.sync_api import sync_playwright, expect
from workflow import box


def run(url, chromium):
    with sync_playwright() as pw, tempfile.TemporaryDirectory() as folder:
        base = Path(folder)
        nested = base / 'Nested'
        nested.mkdir()
        originals = {base/'First.stl':box(), nested/'Second.STL':box(2),
                     nested/'copy.stl':box(), base/'readme.txt':b'not a model'}
        for path, data in originals.items():
            path.write_bytes(data)
        browser = pw.chromium.launch(executable_path=chromium,headless=True,
            args=['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader'])
        page = browser.new_page(viewport={'width':1440,'height':960})
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        if url.startswith('file:///'):
            # A secure local origin without a listening server or file:// opaque-origin exceptions.
            root=Path(url2pathname(urlsplit(url).path)).resolve().parent
            def serve(route):
                path=(root/unquote(urlsplit(route.request.url).path.lstrip('/'))).resolve()
                if path.is_relative_to(root) and path.is_file():
                    route.fulfill(path=path)
                else:
                    route.abort()
            page.route('http://localhost/**',serve)
            url='http://localhost/index.html'
        page.goto(url)
        expect(page.locator('#stl')).to_be_enabled()
        cdp=page.context.new_cdp_session(page)

        def drop(target,files):
            rect=page.locator(target).bounding_box()
            data={'items':[],'files':[str(f) for f in files],'dragOperationsMask':1}
            for stage in ('dragEnter','dragOver','drop'):
                cdp.send('Input.dispatchDragEvent',{'type':stage,'data':data,
                    'x':rect['x']+rect['width']/2,'y':rect['y']+rect['height']/2})
                if stage=='dragOver':
                    expect(page.locator(target)).to_have_attribute('data-import','active')

        drop('.shelf',[base])
        expect(page.locator('#status')).to_contain_text('2 new models',timeout=20000)
        expect(page.locator('#status')).to_contain_text('1 duplicate')
        expect(page.locator('#count')).to_have_text('0 pieces')
        # One bad file must not lose its valid sibling or place an incomplete batch.
        broken=base/'broken.stl'
        valid=base/'Third.stl'
        originals.update({broken:b'bad',valid:box(3)})
        broken.write_bytes(originals[broken])
        valid.write_bytes(originals[valid])
        drop('#table',[broken,valid])
        expect(page.locator('#status')).to_contain_text('broken.stl')
        expect(page.locator('#status')).to_contain_text('1 new model')
        expect(page.locator('#count')).to_have_text('0 pieces')
        before=page.locator('#count').text_content()
        drop('#table',[base/'First.stl'])
        page.wait_for_function("before=>document.querySelector('#count').textContent!==before",arg=before, timeout=20000)
        expect(page.locator('#count')).to_have_text('1 piece')
        batch=base/'Batch'
        batch.mkdir()
        for i in range(105):
            path=batch/f'{i}.stl'
            originals[path]=box(10+i)
            path.write_bytes(originals[path])
        drop('.shelf',[batch])
        expect(page.locator('#progress')).to_be_visible()
        page.locator('#cancel-import').click()
        expect(page.locator('#status')).to_contain_text('Import cancelled')
        expect(page.locator('#count')).to_have_text('1 piece')
        start=time.monotonic()
        drop('.shelf',[batch])
        expect(page.locator('#progress')).to_be_hidden(timeout=120000)
        print('105-file retry:',page.locator('#status').text_content(),round(time.monotonic()-start,2),'seconds')
        assert page.locator('#status').get_attribute('data-error')!='true'
        counts=re.findall(r'(\d+) (?:new model|duplicate)',page.locator('#status').text_content())
        assert sum(map(int,counts))==105,counts
        expect(page.locator('#count')).to_have_text('1 piece')
        for path,data in originals.items():
            assert path.read_bytes()==data
        assert not errors,errors
        print('PASS: folder, nested STL, duplicate, shelf then Table, original bytes')
        browser.close()


if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('url')
    args.add_argument('--chromium')
    run(**vars(args.parse_args()))

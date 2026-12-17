"""Packaged renderer fixture for two CSV selections in rapid succession."""
import argparse
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser()
parser.add_argument('--dist', type=Path, default=Path('dist'))
parser.add_argument('--chromium', required=True)
args = parser.parse_args()

def catalog(title, digit):
    return (f'asset_id,sha256,size_bytes,source_format,original_model_name,creator,category,source_url,design_family,filename\n'
            f'{digit},{digit * 64},684,STL,{title},Fixture Artist,Trenches,,Fixture,model.stl\n').encode()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=args.chromium, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
    page = browser.new_page()
    def serve(route):
        path = (args.dist / urlsplit(route.request.url).path.lstrip('/')).resolve()
        if path.is_relative_to(args.dist.resolve()) and path.is_file():
            route.fulfill(path=path)
        else:
            route.abort()
    page.route('http://localhost/**', serve)
    page.add_init_script("""const originalText = Blob.prototype.text;
    Blob.prototype.text = async function() {
      if (this.name === 'first.csv') {
        window.startedFirst = true;
        await new Promise(resolve => window.releaseFirst = resolve);
      }
      if (this.name === 'second.csv') window.startedSecond = true;
      return originalText.call(this);
    };""")
    page.goto('http://localhost/index.html')
    def open_collection():
        expect(page.locator('#stl')).to_be_enabled()
        page.locator('#browse-collection').click()
        return page.get_by_role('dialog', name='Discover models')
    dialog = open_collection()
    field = dialog.locator('input[type=file]')
    rows = dialog.locator('.toy-collection-results')
    field.set_input_files(dict(name='first.csv', mimeType='text/csv', buffer=catalog('First choice', '1')))
    page.wait_for_function('window.startedFirst === true')
    field.set_input_files(dict(name='second.csv', mimeType='text/csv', buffer=catalog('Latest choice', '2')))
    # Flush the browser task queue before releasing the deliberately slow first file.
    page.evaluate('new Promise(resolve => setTimeout(resolve, 0))')
    assert not page.evaluate('window.startedSecond === true'), 'Second catalog bypassed the first transaction'
    page.evaluate('window.releaseFirst()')
    expect(rows).to_contain_text('Latest choice')
    expect(rows).not_to_contain_text('First choice')
    field.set_input_files(dict(name='bad.csv', mimeType='text/csv', buffer=b'not a catalog'))
    expect(dialog.locator('.toy-collection-status')).to_contain_text('Select a Battlefield Foundry catalog CSV')
    expect(rows).to_contain_text('Latest choice')
    page.reload()
    expect(open_collection().locator('.toy-collection-results')).to_contain_text('Latest choice')
    print('PASS: serialized selections, invalid CSV preserves last good catalog, latest catalog survives reopen')

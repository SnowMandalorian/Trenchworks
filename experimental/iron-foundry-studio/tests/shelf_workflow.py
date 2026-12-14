"""Standalone browser checks. Optional --collection points to a private local
.iron.bin. Its contents and identifying metadata are never written to reports.
Run against vite preview with --url and --chromium as in workflow.py.
"""
import argparse
import hashlib
import json
import pathlib
import struct
import time
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright, expect
from workflow import box


def tiny_catalog(**updates):
    mesh = box()
    row = dict(file='Arch.stl', title='Carved door', creator='Imaginary Artist',
               sourceUrl='https://example.invalid/credit', category='architecture',
               tags=['relief', 'old'], collections=['Display Pieces'], size=len(mesh),
               hash=hashlib.sha256(mesh).hexdigest())
    row.update(updates)
    header = json.dumps(dict(format='iron-foundry/1', rows=[row])).encode()
    framed = struct.pack('<I', len(header)) + header + mesh
    return dict(name='fixture.iron.bin', mimeType='application/octet-stream', buffer=framed)


def observed_page(browser, url):
    page = browser.new_page(viewport=dict(width=1440, height=900))
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('request', lambda req: errors.append('nonlocal request')
            if urlparse(req.url).netloc not in ('', urlparse(url).netloc) else None)
    page.add_init_script("""
      window.sourceReads = 0;
      const getStore = IDBTransaction.prototype.objectStore;
      IDBTransaction.prototype.objectStore = function(name) {
        if (name === 'sources' && this.mode === 'readonly') ++window.sourceReads;
        return getStore.call(this, name);
      };
    """)
    page.goto(url)
    expect(page.locator('#stl')).to_be_enabled()
    return page, errors


def synthetic(browser, url):
    p, errors = observed_page(browser, url)
    p.set_input_files('#stl', dict(name='A.stl', mimeType='model/stl', buffer=box()))
    expect(p.locator('.asset')).to_have_count(1)
    p.set_input_files('#stl', tiny_catalog(hash='0'*64))
    expect(p.locator('#status')).to_contain_text('checksum')
    expect(p.locator('.asset .byline')).to_have_count(0)
    p.set_input_files('#stl', tiny_catalog())
    expect(p.locator('.asset .byline')).to_have_text('Imaginary Artist')
    expect(p.locator('.asset')).to_have_count(1)
    expect(p.locator('.asset canvas[data-ready=true]')).to_have_count(1)
    p.set_input_files('#stl', tiny_catalog(creator='Rival Credit'))
    expect(p.locator('#progress')).to_be_hidden()
    expect(p.locator('.asset .byline')).to_have_text('Imaginary Artist')
    p.locator('#shelf-shape').select_option('Tall')
    expect(p.locator('.asset')).to_have_count(0)
    p.locator('#shelf-shape').select_option('Compact')
    p.locator('#search').fill('artist carved archi relief pieces')
    expect(p.locator('.asset')).to_have_count(1)
    p.locator('.asset summary').click()
    p.locator('.asset input').fill('new tag, <img src=x>')
    p.locator('.asset form button').click()
    expect(p.locator('.asset img')).to_have_count(0)
    p.locator('#search').fill('new tag')
    p.get_by_role('button', name='Favorite model').click()
    p.locator('#favorites').check()
    p.get_by_role('button', name='Place on Table').click()
    expect(p.locator('#pieces')).to_contain_text('A.stl')
    expect(p.locator('#save')).to_contain_text('Saved')
    assert p.evaluate('sourceReads') == 0
    p.reload()
    expect(p.locator('.asset .byline')).to_have_text('Imaginary Artist')
    p.locator('#favorites').check()
    p.locator('#search').fill('artist new tag')
    expect(p.locator('.asset')).to_have_count(1)
    expect(p.locator('#pieces')).to_contain_text('A.stl')
    assert p.evaluate('sourceReads') == 0
    assert not errors, errors
    p.close()
    print('PASS: checksum rejection, metadata upgrade, no duplicate, credit conflict, '
          'shape, tags, search, favorites, placement, reload, zero source-store reads')


def collection(browser, url, path):
    with path.open('rb') as source:
        rows = json.loads(source.read(struct.unpack('<I', source.read(4))[0]))['rows']
        for row in rows:
            data = source.read(row['size'])
            assert hashlib.sha256(data).hexdigest() == row['hash']
    assets = {r['hash']: r for r in rows if r['file'].lower().endswith('.stl')}
    p, errors = observed_page(browser, url)
    start = time.perf_counter()
    p.set_input_files('#stl', path)
    expect(p.locator('.asset')).to_have_count(len(assets), timeout=180_000)
    imported = time.perf_counter() - start
    p.wait_for_selector('.asset canvas[data-ready=true]')
    start_count = p.locator('.asset canvas[data-ready=true]').count()
    assert start_count < len(assets) or len(assets) <= 4
    hashes = p.evaluate("""async () => {
      const db = await new Promise(resolve => {
        const req = indexedDB.open('iron-foundry-standalone')
        req.onsuccess = () => resolve(req.result)
      })
      const keys = await new Promise(resolve => {
        const req = db.transaction('shelf').objectStore('shelf').getAllKeys()
        req.onsuccess = () => resolve(req.result)
      })
      db.close()
      return keys
    }""")
    assert set(hashes) == set(assets)
    for i, row in enumerate(assets.values()):
        article = p.locator('.asset').nth(i)
        article.scroll_into_view_if_needed()
        expect(article.locator('canvas[data-ready=true]')).to_have_count(1)
        assert article.locator('canvas').evaluate("""c => c.getContext('2d')
          .getImageData(0,0,c.width,c.height).data.some((v,i) => i%4===3 && v>0)""")
        if row.get('creator'):
            expect(article.locator('.byline')).to_have_text(row['creator'])
    if len(assets)>8:
        assert p.locator('.asset canvas[data-ready=true]').count()<len(assets)
    assert p.evaluate('sourceReads') == 0
    p.reload()
    expect(p.locator('.asset')).to_have_count(len(assets))
    item = next(iter(assets.values()))
    p.locator('#search').fill(' '.join([item.get('creator') or '', item.get('category') or '',
                                        *(item.get('tags') or [])]))
    expect(p.locator('.asset').filter(has_text=item['title']).first).to_be_attached()
    p.locator('.asset').first.get_by_role('button', name='Place on Table').click()
    expect(p.locator('#pieces button')).to_have_count(1)
    assert p.evaluate('sourceReads') == 0
    assert not errors, errors
    print(json.dumps(dict(importSeconds=round(imported, 3), uniqueHashes=len(assets),
                          firstPreviews=start_count, nonEmptyPreviews=len(assets),
                          verifiedCredits=sum(bool(a.get('creator')) for a in assets.values()),
                          browseSourceReads=0, errors=errors)))
    p.close()


if __name__ == '__main__':
    args = argparse.ArgumentParser()
    args.add_argument('--url', default='http://127.0.0.1:4281')
    args.add_argument('--chromium', required=True)
    args.add_argument('--collection', type=pathlib.Path)
    options = args.parse_args()
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=options.chromium, headless=True,
                              args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        synthetic(b, options.url)
        if options.collection:
            collection(b, options.url, options.collection)
        b.close()

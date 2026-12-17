"""Exercise the packaged renderer, not the Windows runtime, in disposable Chromium.

With --zip the test checks manifest hashes and uses the exact JS/CSS/WASM from
the portable package. Without --zip, use the freshly built dist/. All requests
are intercepted; only approved static assets are served. No server required.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import struct
import sys
import zipfile

from playwright.sync_api import expect, sync_playwright
from workflow import tray_control, box, metadata

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'package'))
import portable

ORIGIN = 'https://studio.invalid/'
DIGEST = lambda b: hashlib.sha256(b).hexdigest()


def files(archive):
    if archive:
        with zipfile.ZipFile(archive) as z:
            base = portable.APP
            shell = z.read(base + 'main.cjs').decode('utf-8')
            manifest = json.loads(z.read(base + 'manifest.json'))
            names = {k[len(base + 'dist/'):] for k in z.namelist() if k.startswith(base + 'dist/')}
            assert names == set(manifest)
            payload = {k: z.read(base + 'dist/' + k) for k in names}
    else:
        shell = portable.SHELL.read_text('utf-8')
        manifest = portable.assets(ROOT / 'dist')
        payload = {k: (ROOT / 'dist' / k).read_bytes() for k in manifest}
    # Rehearse renderer CSP under HTTPS. This does NOT validate Electron's
    # protocol registration/sandbox, GPU drivers or Windows file dialogs.
    policy = '; '.join(re.findall(r'"([^"]+)"', shell.split('const policy = [')[1].split('].join')[0]))
    special = re.search(r'const csp = /(.+?)/\.test\(file\)\s*\? "([^"]+)"', shell)
    assert special and "default-src 'none'" in policy and "worker-src 'self'" in policy
    matcher = re.compile(special[1])
    entries = {}
    for name, info in manifest.items():
        assert DIGEST(payload[name]) == info['hash']
        # The A1 profile ships two static notices. Never allow arbitrary text files.
        if name in {'BAMBU-PROFILE-LICENSE.txt', 'RESIN-A1-PROVENANCE.txt'}:
            assert info['type'] == 'text/plain'
            assert payload[name] == (ROOT / 'public' / name).read_bytes()
        else:
            assert Path(name).suffix in {'.html','.js','.css','.mjs','.wasm','.png','.woff','.woff2','.svg'}
        entries[ORIGIN + name] = dict(body=payload[name], headers={
            'content-type': info['type'], 'x-content-type-options': 'nosniff',
            'cache-control': 'no-store',
            'content-security-policy': special[2] if matcher.search(name) else policy})
    return entries


def pack(src, digest, name='check.stl'):
    row = dict(file=name, creator='QA artist', title='Test arch',
               size=len(src), hash=digest, category='Masonry', tags=['test'],
               sourceUrl='https://artist.invalid/reference')
    header = json.dumps(dict(format='iron-foundry/1',rows=[row])).encode()
    return struct.pack('<I', len(header)) + header + src


def upload(page, name, data):
    page.set_input_files('#stl', dict(name=name, mimeType='application/octet-stream', buffer=data))
    expect(page.locator('#progress')).to_be_hidden(timeout=30000)


def verify(ctx, args):
    entries = files(args.zip)
    faults, seen, downloads = [], set(), []
    def serve(route):
        r = route.request
        if r.method != 'GET' or r.url not in entries:
            faults.append('Unexpected non-static request: ' + r.resource_type)
            route.abort()
        else:
            seen.add(r.url)
            route.fulfill(status=200, **entries[r.url])
    ctx.route('**/*', serve)
    ctx.add_init_script("""{
      window.qaSourceStoreOpens = 0;
      window.qaViolations = 0;
      addEventListener('securitypolicyviolation', () => window.qaViolations++);
      const tx = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function(stores, mode, opts) {
        if ((Array.isArray(stores) ? stores : [stores]).includes('sources')) window.qaSourceStoreOpens++;
        return tx.apply(this, arguments);
      };
    }""")
    page = ctx.new_page()
    page.set_default_timeout(20000)
    page.on('pageerror', lambda e: faults.append('page error: '+str(e)))
    page.on('download', lambda d: downloads.append(d))
    page.on('websocket', lambda _: faults.append('unexpected socket'))
    page.goto(ORIGIN + 'index.html')
    expect(page.locator('#stl')).to_be_enabled()
    expect(page.locator('#table canvas')).to_be_visible()
    src = box()
    upload(page,'check.iron.bin',pack(src,DIGEST(src)))
    expect(page.locator('.asset')).to_have_count(1)
    page.get_by_role('button',name='Place on Table').click()
    expect(page.locator('#save')).to_contain_text('Saved')
    nan = bytearray(box(2))
    struct.pack_into('<f',nan,96,float('nan'))
    invalid = [
        ('empty.stl', b''), ('short.stl', src[:-1]), ('nan.stl', bytes(nan)),
        ('bad.iron.bin', pack(box(2), DIGEST(src))),
        ('extra.iron.bin', pack(box(2), DIGEST(box(2)))+b'x'),
        ('partial.iron.bin', bytes([32,0,0,0,123])),
    ]
    for name, data in invalid:
        upload(page,name,data)
        expect(page.locator('#status')).to_have_attribute('data-error','true')
        expect(page.locator('#pieces button')).to_have_count(1)
        expect(page.locator('.asset')).to_have_count(1)
        expect(page.locator('#result')).not_to_be_visible()
    assert not page.evaluate('window.qaViolations')
    page.reload()
    expect(page.locator('#pieces button')).to_have_count(1)
    # Check proxy-only Shelf and lightweight scene records independently.
    assert page.evaluate("""async () => {
      const read = req => new Promise((ok,no) => {
        req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error);
      });
      const db = await read(indexedDB.open('iron-foundry-standalone'));
      try {
        const tx = db.transaction(['shelf','revisions']);
        const [rows, scene] = await Promise.all([read(tx.objectStore('shelf').getAll()),
          read(tx.objectStore('revisions').get('active'))]);
        const binary = x => x instanceof ArrayBuffer || ArrayBuffer.isView(x) ||
          x instanceof Blob || (x && typeof x === 'object' && Object.values(x).some(binary));
        return rows.length === 1 && rows[0].preview instanceof Float32Array &&
          !rows.some(({preview, ...rest}) => binary(rest)) &&
          scene.pieces.length === 1 && !binary(scene) && scene.pieces[0].hash === rows[0].hash;
      } finally { db.close(); }
    }""")
    page.locator('#search').fill('check')
    expect(page.locator('.asset')).to_have_count(1)
    expect(page.locator('.asset')).to_contain_text('QA artist')
    page.locator('#pieces button').click()
    if page.locator('#shelf-shape').count():
        page.locator('#search').fill('QA artist masonry test')
        expect(page.locator('.asset .byline')).to_have_text('QA artist')
        expect(page.locator('.asset canvas')).to_have_attribute('data-ready','true')
        page.locator('article.asset summary').click()
        page.locator('article.asset input').fill('courtyard')
        page.get_by_role('button',name='Save tags').click()
        page.locator('#search').fill('courtyard')
        expect(page.locator('.asset .byline')).to_have_text('QA artist')
        page.locator('#search').clear()
    assert not page.evaluate('window.qaSourceStoreOpens'), 'Browsing reopened original bytes'
    for field,value in [('z','1'),('scale','25')]:
        el = tray_control(page.locator, '#'+field, 'exact-placement')
        el.fill(value)
        el.press('Tab')
        tray_control(page.locator, '#kind', 'mesh-tools').select_option('export')
        tray_control(page.locator, '#preview', 'mesh-tools').click()
        page.wait_for_function("""() => document.getElementById('cancel').hidden &&
            (!document.getElementById('result').hidden || document.getElementById('status').dataset.error === 'true')""")
        if page.locator('#result').is_visible():
            page.locator('#export').click()
        expect(page.locator('#status')).to_have_attribute('data-error','true')
        expect(page.locator('#pieces button')).to_have_count(1)
        assert not downloads, 'An ungrounded or oversized part was exported'
        el.fill('0' if field == 'z' else '1')
        el.press('Tab')
    tray_control(page.locator, '#kind', 'mesh-tools').select_option('cut')
    tray_control(page.locator, '#height', 'mesh-tools').fill('2')
    tray_control(page.locator, '#keep', 'mesh-tools').select_option('below')
    tray_control(page.locator, '#preview', 'mesh-tools').click()
    expect(page.locator('#result')).to_be_visible()
    tray_control(page.locator, '#height', 'mesh-tools').fill('3')
    expect(page.locator('#result')).to_be_hidden()
    tray_control(page.locator, '#preview', 'mesh-tools').click()
    expect(page.locator('#result')).to_be_visible()
    with page.expect_download() as out:
        page.locator('#export').click()
    cut_bytes = Path(out.value.path()).read_bytes()
    result = metadata(cut_bytes)
    assert len(downloads) == 1 and result['max'] == [12,10,3],result
    assert page.evaluate('window.qaSourceStoreOpens') > 0, 'Source access observer blind'
    assert not page.evaluate('window.qaViolations')
    # Import an attributed original that exactly matches the pending edit.
    # Applying the same edit must not rename it or erase the in-session credit.
    page.locator('#dismiss').click()
    upload(page, 'known.iron.bin', pack(cut_bytes, DIGEST(cut_bytes), 'known.stl'))
    expect(page.locator('.asset .byline')).to_have_count(2)
    tray_control(page.locator, '#preview', 'mesh-tools').click()
    expect(page.locator('#result')).to_be_visible()
    page.locator('#apply').click()
    expect(page.locator('#status')).to_contain_text('Replaced')
    expect(page.locator('#selection')).to_have_text('known.stl')
    expect(page.locator('.asset')).to_have_count(2)
    expect(page.locator('.asset .byline')).to_have_count(2)
    assert not page.evaluate('window.qaViolations')
    assert not faults, faults
    print(json.dumps(dict(static_files=len(entries),requested=len(seen),externals=0,
        malformed_refusals=len(invalid),blocked_ungrounded_and_oversize=True,credit_kept=True,
        source_store_opens_on_reopen_and_browse=0, stale_preview_cleared=True, cut=result)))


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('--zip', type=Path)
    cli.add_argument('--chromium', required=True)
    args = cli.parse_args()
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=args.chromium,headless=True,args=[
            '--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader',
            '--host-resolver-rules=MAP * ~NOTFOUND'])
        try:
            verify(b.new_context(service_workers='block',accept_downloads=True),args)
        finally:
            b.close()

"""Exercise crossed and clean working copies in the built, offline Studio renderer."""
import argparse
import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from offline_renderer import DIGEST, ORIGIN, ROOT, files, upload
from workflow import tray_control, metadata


def sphere(folded, flip=False):
    script = """
        import Module from 'manifold-3d'
        import { sphereFixture } from './tests/workingCopyFixture.ts'
        const api = await Module()
        api.setup()
        process.stdout.write(new Uint8Array(sphereFixture(api,
          process.argv[1] === 'True', process.argv[2] === 'True')))
    """
    return subprocess.check_output(
        ['node', '--import', 'tsx', '--input-type=module', '-e', script, str(folded), str(flip)],
        cwd=ROOT)


def verify(browser, entries, name, source, jobs):
    ctx = browser.new_context(accept_downloads=True, service_workers='block')
    errors, downloads = [], []

    def serve(route):
        if route.request.url in entries and route.request.method == 'GET':
            route.fulfill(status=200, **entries[route.request.url])
        else:
            errors.append(route.request.url)
            route.abort()

    ctx.route('**/*', serve)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('download', lambda d: downloads.append(d))
    page.goto(ORIGIN + 'index.html')
    loc = page.locator
    expect(loc('#stl')).to_be_enabled()
    upload(page, name, source)
    page.get_by_role('button', name='Place on Table').click()
    expect(loc('#save')).to_contain_text('Saved')
    expect(loc('#z')).to_have_value('10')

    def preview(kind, keep='above'):
        tray_control(loc, '#kind', 'mesh-tools').select_option(kind)
        if kind in ['cut', 'crop', 'flatten']:
            tray_control(loc, '#height', 'mesh-tools').fill('10.125')
        if kind == 'crop':
            tray_control(loc, '#max-z', 'mesh-tools').fill('21')
        if kind == 'cut':
            tray_control(loc, '#keep', 'mesh-tools').select_option(keep)
        tray_control(loc, '#preview', 'mesh-tools').click()
        expect(loc('#cancel')).to_be_hidden(timeout=30000)
        print(name, kind, keep, loc('#status').text_content())

    for kind in jobs:
        preview(kind)
        expect(loc('#status')).to_contain_text('Crossing surfaces')
        expect(loc('#status')).to_have_attribute('data-error', 'true')
        expect(loc('#result')).to_be_hidden()
        expect(loc('#export')).to_be_hidden()
        expect(loc('#apply')).to_be_hidden()
        expect(loc('#pieces button')).to_have_count(1)
        expect(loc('.asset')).to_have_count(1)
        assert not downloads

    if name != 'winding.stl':
        if jobs:
            # The opposite cut discards the defect and must remain available.
            preview('cut', 'below')
        else:
            preview('flatten')
        expect(loc('#result')).to_be_visible()
        with page.expect_download() as transfer:
            loc('#export').click()
        payload = Path(transfer.value.path()).read_bytes()
        info = metadata(payload)
        print(name, 'download', info)
        assert info['min'][2] == 0 and len(downloads) == 1
        if not jobs:
            assert info['sha256'] == '7b28c3b92524c64f248e637eb1153284bb8ad0a24df321f1fc1f4ebc240ae842'
        loc('#apply').click()
        expect(loc('#status')).to_contain_text('Replaced')
        expect(loc('#save')).to_contain_text('Saved')
        page.reload()
        expect(loc('#pieces button')).to_have_count(1)
        loc('#pieces button').click()
        preview('export')
        expect(loc('#result')).to_be_visible()
        with page.expect_download() as transfer:
            loc('#export').click()
        assert Path(transfer.value.path()).read_bytes() == payload

    assert page.evaluate("""async hash => {
        const read = req => new Promise((ok, no) => {
            req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error)
        })
        const db = await read(indexedDB.open('iron-foundry-standalone'))
        try {
            const { source } = await read(db.transaction('sources').objectStore('sources').get(hash))
            const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await source.arrayBuffer()))
            return Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('') === hash
        } finally { db.close() }
    }""", DIGEST(source))
    assert not errors, errors
    ctx.close()


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('--chromium', required=True)
    args = cli.parse_args()
    entries = files(None)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chromium, args=[
            '--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        verify(browser, entries, 'clean.stl', sphere(False), [])
        verify(browser, entries, 'fold.stl', sphere(True), ['export', 'flatten', 'cut', 'crop'])
        verify(browser, entries, 'winding.stl', sphere(True, True), ['repair'])
        browser.close()
        print('PASS: crossings blocked, clean and discarded-fold downloads round-trip, originals unchanged')

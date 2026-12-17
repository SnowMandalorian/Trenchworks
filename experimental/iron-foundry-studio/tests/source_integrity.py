"""Renderer regression. Swap valid same-length synthetic STLs only in a disposable profile."""
import argparse
import hashlib
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from workflow import tray_control, box, metadata


def replace_blob(page, key, data):
    # Don't change the key or preview: model a local record whose Blob no longer
    # belongs to the content address displayed on the Shelf.
    page.evaluate("""async ({key, bytes}) => {
      const db = await new Promise((ok, fail) => {
        const r = indexedDB.open('iron-foundry-standalone');
        r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
      });
      try {
        await new Promise((ok, fail) => {
          const tx = db.transaction('sources','readwrite');
          tx.oncomplete = () => ok(); tx.onabort = () => fail(tx.error);
          const s = tx.objectStore('sources'), r = s.get(key);
          r.onsuccess = () => {
            if (!r.result || r.result.source.size !== bytes.length) return tx.abort();
            s.put({...r.result, source:new Blob([new Uint8Array(bytes)])});
          };
        });
      } finally { db.close(); }
    }""", dict(key=key, bytes=list(data)))


def check(page, url):
    page.goto(url)
    src, other = box(), box(40)
    assert len(src) == len(other) and src != other
    key = hashlib.sha256(src).hexdigest()
    expect(page.locator('#stl')).to_be_enabled()
    page.set_input_files('#stl', dict(name='Original.stl', mimeType='model/stl', buffer=src))
    expect(page.locator('.asset')).to_have_count(1)
    page.get_by_role('button', name='Place on Table').click()
    expect(page.locator('#selection')).to_have_text('Original.stl')
    tray_control(page.locator, '#height', 'mesh-tools').fill('2')
    tray_control(page.locator, '#keep', 'mesh-tools').select_option('below')
    await_job = """() => document.getElementById('cancel').hidden &&
      (!document.getElementById('result').hidden || document.getElementById('status').dataset.error === 'true')"""
    replace_blob(page, key, other)
    tray_control(page.locator, '#preview', 'mesh-tools').click()
    page.wait_for_function(await_job, timeout=30000)
    if page.locator('#result').is_visible():
        with page.expect_download() as d:
            page.locator('#export').click()
        wrong = metadata(Path(d.value.path()).read_bytes())
        raise AssertionError(f"Accepted different STL under original hash: {wrong}")
    expect(page.locator('#apply')).not_to_be_visible()
    expect(page.locator('#export')).not_to_be_visible()
    expect(page.locator('#pieces button')).to_have_count(1)
    expect(page.locator('.asset')).to_have_count(1)
    refusal = page.locator('#status').inner_text()
    replace_blob(page, key, src)
    tray_control(page.locator, '#preview', 'mesh-tools').click()
    expect(page.locator('#result')).to_be_visible(timeout=30000)
    with page.expect_download() as d:
        page.locator('#export').click()
    restored = metadata(Path(d.value.path()).read_bytes())
    assert restored['min'] == [0, 0, 0] and restored['max'] == [12, 10, 2], restored
    print(json.dumps(dict(bytes=len(src), key=key, refusal=refusal, retry=restored)))


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('--url', default='http://127.0.0.1:4281/')
    cli.add_argument('--chromium', required=True)
    a = cli.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=a.chromium, headless=True, args=[
            '--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        try:
            check(browser.new_page(accept_downloads=True), a.url)
        finally:
            browser.close()

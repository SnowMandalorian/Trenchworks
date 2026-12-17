"""Malformed derivative isolation/repair. CHROMIUM_PATH=… python tests/preview_recovery.py."""
import hashlib
import os
import unittest
from contextlib import ExitStack
from playwright.sync_api import expect, sync_playwright
from join_public_workflow import serve
from workflow import tray_control, box
from surface_placement import fixture


def key(x):
    return hashlib.sha256(box(x)).hexdigest()


def upload(x):
    return {'name': f'Block{x}.stl', 'mimeType': 'model/stl', 'buffer': box(x)}


def disk(page, hash_, mutation='', bytes_=None):
    # Only used by this temporary-profile test. No renderer APIs bypass validation.
    return page.evaluate("""async ([hash,mutation,bytes]) => {
      const req = r => new Promise((ok, fail) => {
        r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error)
      });
      const db = await req(indexedDB.open('iron-foundry-standalone'));
      try {
        if (mutation) await new Promise((ok, fail) => {
          const store = mutation === 'sample' ? 'shelf' : 'sources';
          const tx = db.transaction(store,'readwrite');
          tx.oncomplete = ok; tx.onabort = () => fail(tx.error);
          const rows = tx.objectStore(store), r = rows.get(hash);
          r.onsuccess = () => {
            const row = r.result;
            if (mutation === 'sample') row.preview[0] = NaN;
            else row.source = new Blob([new Uint8Array(bytes)]);
            rows.put(row);
          }
        });
        const s = await req(db.transaction('shelf').objectStore('shelf').get(hash));
        const row = await req(db.transaction('sources').objectStore('sources').get(hash));
        const active = await req(db.transaction('revisions').objectStore('revisions').get('active'));
        const d = await crypto.subtle.digest('SHA-256', await row.source.arrayBuffer());
        const sourceHash = Array.from(new Uint8Array(d), n => n.toString(16).padStart(2,'0')).join('');
        return {shelf:{...s,preview:[...new Uint8Array(s.preview.buffer,s.preview.byteOffset,s.preview.byteLength)]}, good:s.preview.every(Number.isFinite), sourceHash, active};
      } finally { db.close() }
    }""", [hash_, mutation, list(bytes_ or [])])


class PreviewRecovery(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        stack = ExitStack()
        cls.addClassCleanup(stack.close)
        cls.url = stack.enter_context(serve())
        pw = stack.enter_context(sync_playwright())
        cls.browser = pw.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_PATH'),
            args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
        stack.callback(cls.browser.close)

    def setUp(self):
        self.page = self.browser.new_page(viewport={'width':1366,'height':864})
        self.addCleanup(self.page.context.close)
        self.page.goto(self.url)
        self.el = self.page.locator
        expect(self.el('#stl')).to_be_enabled()
        self.page.set_input_files('#stl',[upload(0),upload(30)])
        expect(self.el('.asset')).to_have_count(2)
        self.card(0).get_by_role('button',name='Place on Table').click()
        self.saved()

    def card(self,x):
        return self.el('.asset').filter(has_text=f'Block{x}.stl')

    def saved(self):
        expect(self.el('#save')).to_have_text('Saved on this device')

    def restore(self):
        self.card(30).get_by_role('button', name='Rebuild preview').click()

    def open_with_corrupt_preview(self):
        self.page.reload()
        expect(self.el('#projects')).to_be_visible(timeout=3000)
        expect(self.el('#stl')).to_be_enabled()
        expect(self.card(30)).to_contain_text('Preview unavailable')
        expect(self.card(30).get_by_role('button',name='Place on Table')).to_be_disabled()

    def test_unplaced_damage_does_not_block_workspace(self):
        self.el('#projects').click()
        self.el('#project-name').fill('Healthy layout')
        self.page.get_by_role('button', name='Save version').click()
        expect(self.el('.ps-card')).to_have_count(1)
        self.page.get_by_role('button', name='Close', exact=True).click()
        self.card(30).get_by_role('button',name='Favorite model').click()
        self.saved()
        before = disk(self.page,key(30))
        bad = disk(self.page,key(30),'sample')
        self.open_with_corrupt_preview()
        self.assertEqual(disk(self.page,key(30)),bad, 'Opening did not write or drop anything')
        expect(self.el('#pieces')).to_contain_text('Block0.stl')
        self.el('#pieces button').first.click()
        tray_control(self.el, '#kind', 'mesh-tools').select_option('export')
        tray_control(self.el, '#preview', 'mesh-tools').click()
        expect(self.el('#export')).to_be_visible()
        self.el('#dismiss').click()
        self.page.set_input_files('#stl',upload(50))
        expect(self.el('.asset')).to_have_count(3)
        self.el('#projects').click()
        expect(self.el('.ps-card')).to_contain_text('Healthy layout')
        self.page.get_by_role('button', name='Close', exact=True).click()
        self.restore()
        expect(self.el('#status')).to_contain_text('Preview rebuilt')
        self.assertEqual(disk(self.page,key(30)),before)
        self.page.reload()
        expect(self.card(30).get_by_role('button',name='Place on Table')).to_be_enabled()
        expect(self.card(30).get_by_role('button',name='Remove favorite')).to_be_visible()
        self.assertEqual(disk(self.page,key(30)),before)

    def test_placed_and_corrupt_source_refuse_or_restore_without_moving(self):
        self.card(30).get_by_role('button',name='Place on Table').click()
        self.saved()
        before = disk(self.page,key(30))
        bad = disk(self.page,key(30),'sample')
        self.open_with_corrupt_preview()
        expect(self.el('#pieces')).to_contain_text('Preview unavailable')
        expect(self.el('#count')).to_have_text('2 pieces')
        pending = []
        self.page.route('**/asset-worker-*.js', lambda route: pending.append(route), times=1)
        with self.page.expect_request('**/asset-worker-*.js'):
            self.restore()
        expect(self.el('#progress')).to_be_visible()
        self.page.get_by_role('button',name='Cancel preview rebuild').click()
        pending.pop().abort()
        expect(self.el('#status')).to_contain_text('Preview rebuild cancelled')
        self.assertEqual(disk(self.page,key(30)),bad)
        damaged_source = disk(self.page,key(30),'source',box(55))
        self.assertNotEqual(damaged_source['sourceHash'], key(30))
        self.restore()
        expect(self.el('#status')).to_contain_text('checksum')
        self.assertEqual(disk(self.page,key(30)), damaged_source)
        expect(self.card(30)).to_contain_text('Preview unavailable')
        disk(self.page,key(30),'source',box(30))
        self.restore()
        expect(self.el('#status')).to_contain_text('Preview rebuilt')
        expect(self.el('#pieces')).not_to_contain_text('Preview unavailable')
        self.assertEqual(disk(self.page,key(30)),before)


    def test_invisible_piece_remains_solid_for_drop_contact_and_join(self):
        # Block30 shares the visible base's XY footprint, but sits on top.
        self.card(30).get_by_role('button',name='Place on Table').click()
        for axis, value in [('x','-30'),('z','10')]:
            tray_control(self.el, '#'+axis, 'exact-placement').fill(value)
            self.el('#'+axis).press('Tab')
        self.saved()
        hidden = disk(self.page,key(30),'sample')
        self.open_with_corrupt_preview()
        self.el('#pieces button').filter(has_text='Block30.stl').click()
        expect(self.el('#selection')).to_have_text('Block30.stl')
        expect(self.el('#preview-warning')).to_contain_text('unavailable')
        self.el('#pieces button').filter(has_text='Block0.stl').click()
        expect(self.el('#selection')).to_have_text('Block0.stl')
        self.page.set_input_files('#stl',{'name':'Small block.stl','mimeType':'model/stl','buffer':fixture(.50,.60,.40)})
        expect(self.el('.asset')).to_have_count(3)
        self.page.evaluate("""() => {
          const post = Worker.prototype.postMessage;
          Worker.prototype.postMessage = function(job,...args) {
            if (job?.kind === 'drop') window.dropSources = job.nearby.map(q => q.piece.hash);
            return post.call(this,job,...args);
          };
        }""")
        canvas = self.el('#table canvas')
        rect = canvas.bounding_box()
        self.el('.asset').filter(has_text='Small block.stl').drag_to(canvas,
            target_position={'x':rect['width']/2, 'y':rect['height']/2})
        expect(self.el('#pieces button')).to_have_count(3, timeout=15000)
        expect(self.el('#selection')).to_have_text('Small block.stl')
        expect(self.el('#z')).to_have_value('20')
        drops = self.page.evaluate('window.dropSources')
        self.assertIn(key(0), drops)
        self.assertIn(key(30), drops)
        tray_control(self.el, '#mate', 'fit-tools').select_option(label='2. Block30.stl')
        tray_control(self.el, '#check-fit', 'fit-tools').click()
        expect(self.el('#fit-info')).to_contain_text('Touching', timeout=15000)
        expect(self.el('#preview-warning')).to_contain_text('unavailable')
        self.el('#pieces button').filter(has_text='Block30.stl').click()
        if self.el('#exact-placement').get_attribute('open') is None:
            self.el('#exact-placement > summary').click()
        self.el('#z').fill('9.5')
        self.el('#z').press('Tab')
        tray_control(self.el, '#kind', 'mesh-tools').select_option('join')
        tray_control(self.el, '#other', 'mesh-tools').select_option(label='1. Block0.stl')
        tray_control(self.el, '#preview', 'mesh-tools').click()
        expect(self.el('#status')).to_contain_text('One closed solid', timeout=15000)
        expect(self.el('#apply')).to_be_visible()
        # Geometric checks neither mutate nor persist a made-up sample.
        after = disk(self.page,key(30))
        for field in ['good','sourceHash','shelf']:
            self.assertEqual(after[field],hidden[field])
        expect(self.el('#preview-warning')).to_contain_text('unavailable')

if __name__ == '__main__':
    unittest.main()

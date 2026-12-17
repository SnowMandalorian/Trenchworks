"""State regressions on an isolated, built Studio. Run CHROMIUM_PATH=… python tests/state_workflow.py."""
import hashlib
import os
import unittest
from contextlib import ExitStack
from playwright.sync_api import expect, sync_playwright
from join_public_workflow import serve
from workflow import tray_control, box


def stl(x):
    return {'name': f'Block{x}.stl', 'mimeType': 'model/stl', 'buffer': box(x)}


class StudioState(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        stack = ExitStack()
        cls.addClassCleanup(stack.close)
        cls.url = stack.enter_context(serve())
        pw = stack.enter_context(sync_playwright())
        cls.browser = pw.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM_PATH"),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        stack.callback(cls.browser.close)

    def setUp(self):
        self.page = self.browser.new_page(viewport={'width':1366,'height':864})
        self.addCleanup(self.page.context.close)
        self.errors = []
        self.page.on('pageerror', lambda err: self.errors.append(str(err)))
        self.el = self.page.locator
        self.page.goto(self.url)
        expect(self.el('#stl')).to_be_enabled()
        self.page.set_input_files('#stl', stl(0))
        self.button('Place on Table').click()
        self.saved()

    def tearDown(self):
        self.assertFalse(self.errors)

    def button(self, name):
        return self.page.get_by_role('button', name=name, exact=True)

    def saved(self):
        expect(self.el('#save')).to_have_text('Saved on this device')

    def move(self, x):
        if self.el('#exact-placement').get_attribute('open') is None:
            self.el('#exact-placement > summary').click()
        self.el('#x').fill(str(x))
        self.el('#x').press('Tab')

    def revision(self, key='active'):
        return self.page.evaluate("""async key => {
          const req = r => new Promise((ok, fail) => {
            r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error)
          })
          const db = await req(indexedDB.open('iron-foundry-standalone'))
          try { return await req(db.transaction('revisions').objectStore('revisions').get(key)) }
          finally { db.close() }
        }""", key)

    def preview(self):
        tray_control(self.el, '#height', 'mesh-tools').fill('2')
        tray_control(self.el, '#keep', 'mesh-tools').select_option('above')
        tray_control(self.el, '#preview', 'mesh-tools').click()
        expect(self.el('#apply')).to_be_visible(timeout=30000)

    def test_group_version_roundtrip(self):
        self.el('#duplicate').click()
        tray_control(self.el, '#group', 'fit-tools').click()
        self.saved()
        self.el('#projects').click()
        self.el('#project-name').fill('Paired')
        self.button('Save version').click()
        expect(self.el('.ps-notice')).to_contain_text('Saved')
        self.button('Close').click()
        tray_control(self.el, '#ungroup', 'fit-tools').click()
        self.saved()
        separate = self.revision()['pieces']
        self.assertTrue(all('group' not in p for p in separate))
        self.page.reload()
        self.el('#projects').click()
        self.el('.ps-card').first.click()
        expect(self.button('Open this layout')).to_be_enabled(timeout=1500)
        self.button('Open this layout').click()
        expect(self.el('#status')).to_contain_text('Opened')
        self.saved()
        paired = self.revision()['pieces']
        self.assertEqual(paired[0]['group'], paired[1]['group'])
        self.el('#undo').click()
        self.saved()
        self.assertEqual(self.revision()['pieces'], separate)
        self.el('#redo').click()
        self.saved()
        self.assertEqual(self.revision()['pieces'], paired)
        self.el('#pieces button').first.click()
        self.move(13)
        self.saved()
        self.assertEqual([p['position'][0] for p in self.revision()['pieces']], [13, 25])
        self.el('#projects').click()
        self.el('.ps-card').filter(has_text='Automatic backup').click()
        self.button('Open this layout').click()
        expect(self.el('#status')).to_contain_text('Opened')
        self.saved()
        self.assertEqual(self.revision()['pieces'], separate)

    def test_replace_unlocks_and_preserves_real_wait(self):
        self.el('#duplicate').click()
        self.move(50)
        expect(self.el('#match')).to_be_enabled()
        self.preview()
        pending = []
        self.page.route('**/terrain.worker-*.js', lambda r: pending.append(r), times=1)
        self.el('#apply').click()
        expect(self.el('#selection')).to_contain_text('-cut')
        self.saved()
        expect(self.el('#match')).to_have_text('Reading edges…')
        expect(self.el('#match')).to_be_disabled()
        expect(self.el('#group')).to_be_enabled(timeout=1500)
        expect(self.el('#check-fit')).to_be_enabled()
        expect(self.button('Drop to table')).to_be_enabled()
        self.assertEqual(len(pending), 1)
        pending.pop().continue_()
        expect(self.el('#match')).to_be_enabled()
        self.button('Drop to table').click()
        self.saved()
        self.assertEqual(self.revision()['pieces'][1]['position'][2], -2)
        self.el('#undo').click()
        self.saved()
        self.assertEqual(self.revision()['pieces'][1]['position'][2], 0)

    def fail_next_save(self):
        self.page.evaluate("""() => {
          const put = IDBObjectStore.prototype.put
          IDBObjectStore.prototype.put = function(row, key) {
            if (key === 'active') {
              IDBObjectStore.prototype.put = put
              this.transaction.abort()
              throw Error('Simulated write failure')
            }
            return put.call(this, row, key)
          }
        }""")

    def dirty_guard(self):
        return self.page.evaluate("""() =>
          !dispatchEvent(new Event('beforeunload', {cancelable:true}))""")

    def test_newer_autosave_clears_failed_generation(self):
        self.fail_next_save()
        self.move(32)
        expect(self.el('#save')).to_contain_text('Not saved')
        self.assertTrue(self.dirty_guard())
        self.move(48)
        self.saved()
        self.assertFalse(self.dirty_guard())
        expect(self.el('#retry-save')).not_to_be_visible()
        self.assertEqual(self.revision()['pieces'][0]['position'][0], 48)
        self.assertEqual(self.revision('recovery')['pieces'][0]['position'][0], 0)

    def test_save_abort_guard_and_retry(self):
        self.move(11)
        self.saved()
        self.fail_next_save()
        self.preview()
        self.el('#apply').click()
        expect(self.el('#save')).to_contain_text('Not saved')
        before = self.revision()['pieces'][0]
        self.assertEqual(before['position'][0], 11)
        self.assertEqual(before['hash'], hashlib.sha256(box()).hexdigest())
        self.assertEqual(self.revision('recovery')['pieces'][0]['position'][0], 0)
        expect(self.el('.asset')).to_have_count(2)
        self.assertTrue(self.dirty_guard())
        self.el('#retry-save').click()
        self.saved()
        self.assertFalse(self.dirty_guard())
        # Retry must not add a separate Undo step, and a Redo must persist.
        replaced = self.revision()['pieces']
        self.el('#undo').click()
        self.saved()
        self.assertEqual(self.revision()['pieces'], [before])
        self.el('#redo').click()
        self.saved()
        self.assertEqual(self.revision()['pieces'], replaced)
        self.page.reload()
        expect(self.el('#pieces')).to_contain_text('-cut')
        self.assertNotEqual(self.revision()['pieces'][0]['hash'], before['hash'])

    def test_import_serialized(self):
        self.page.route('**/asset-worker-*.js', lambda r: None, times=1)
        self.page.set_input_files('#stl', stl(25))
        expect(self.el('#progress')).to_be_visible()
        expect(self.el('#stl')).to_be_disabled(timeout=1500)
        expect(self.el('#import-files')).to_be_disabled()
        self.el('#cancel-import').click()
        expect(self.el('#stl')).to_be_enabled()
        expect(self.el('.asset')).to_have_count(1)
        self.page.set_input_files('#stl', [stl(0), stl(25)])
        expect(self.el('.asset')).to_have_count(2)
        self.page.reload()
        expect(self.el('.asset')).to_have_count(2)
        expect(self.el('#count')).to_have_text('1 piece')


if __name__ == '__main__':
    unittest.main()

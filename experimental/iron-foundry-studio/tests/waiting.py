"""Ordinary join UI regression. Delays *dispatch* to make camera checks deterministic.
No geometry or success receipt is mocked. See dense_tray.py for real in-flight Abort.
"""
import argparse
import json
from playwright.sync_api import sync_playwright, expect
from workflow import tray_control, box

LOCK = 'Finish or cancel the check first — nothing has changed.'
WAIT = 'Checking the joined copy carefully. This can take a minute. Your originals are untouched.'


def run(url, chromium):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=chromium, headless=True,
            args=['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader'])
        page = browser.new_page(viewport={'width':1440, 'height':960})
        errors = []
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.add_init_script("""{
          const post = Worker.prototype.postMessage, terminate = Worker.prototype.terminate;
          window.audit = {submitted:0, terminated:0};
          Worker.prototype.postMessage = function(job,...args) {
            if (job?.kind !== 'join') return post.call(this,job,...args);
            if (window.failAllocation) throw new RangeError('Array buffer allocation failed');
            audit.submitted++;
            this.held = true;
            window.releaseJoin = () => {
              if (!this.held) throw Error('Join no longer active');
              post.call(this,job,...args);
            };
          };
          Worker.prototype.terminate = function() {
            if (this.held) {this.held=false; audit.terminated++}
            return terminate.call(this);
          }
        }""")
        page.goto(url)
        loc = page.locator
        expect(loc('#stl')).to_be_enabled()
        page.set_input_files('#stl',[
            {'name':'First.stl','mimeType':'model/stl','buffer':box()},
            {'name':'Second.stl','mimeType':'model/stl','buffer':box(2)}])
        expect(loc('#status')).to_contain_text('2 new models')
        for name in ('First','Second'):
            loc('.asset').filter(has_text=name).get_by_role('button', name='Place on Table').click()
        if loc('#exact-placement').get_attribute('open') is None:
            loc('#exact-placement > summary').click()
        loc('#x').fill('2')
        loc('#x').press('Tab')
        loc('#fit').click()
        tray_control(loc, '#kind', 'mesh-tools').select_option('join')
        expect(loc('#save')).to_contain_text('Saved')
        tray_control(loc, '#preview', 'mesh-tools').click()
        page.wait_for_function('audit.submitted === 1')
        expect(loc('#status')).to_have_text(WAIT)
        assert '%' not in loc('#status').text_content()
        canvas = loc('#table canvas')
        b = canvas.bounding_box()
        x,y = b['x']+b['width']/2,b['y']+b['height']/2
        def drag(x,y):
            page.mouse.move(x,y)
            page.mouse.down()
            page.mouse.move(x+50,y+30,steps=4)
            page.mouse.up()
        initial = canvas.screenshot()
        drag(x,y)
        expect(loc('#status')).to_have_text(LOCK)
        assert canvas.screenshot() == initial, 'drag even transiently moved the piece or orbited'
        expect(loc('#x')).to_have_value('2')
        expect(loc('#x')).to_be_disabled()
        expect(loc('#undo')).to_be_disabled()
        expect(loc('#kind')).to_be_disabled()
        expect(loc('#cancel')).to_be_visible()
        # Actual pointer movement over the background, and real wheel zoom,
        # still redraw the WebGL canvas. Fit view remains live too.
        drag(b['x']+12,b['y']+12)
        rotated = canvas.screenshot()
        assert rotated != initial, 'orbit locked'
        page.mouse.wheel(0,200)
        page.wait_for_timeout(150)
        assert rotated != canvas.screenshot(), 'zoom locked'
        loc('#fit').click()
        loc('#search').fill('First')
        expect(loc('.asset')).to_have_count(1)
        expect(page.get_by_role('button',name='Place on Table')).to_be_disabled()
        expect(loc('#cancel')).to_be_visible()
        assert page.evaluate('audit.terminated') == 0
        page.evaluate('releaseJoin()')
        expect(loc('#status')).to_contain_text('Preview ready',timeout=30_000)
        expect(loc('#pieces button')).to_have_count(2)
        expect(loc('#selection')).to_have_text('Second.stl')
        expect(loc('#x')).to_have_value('2')
        expect(loc('#x')).to_be_enabled()
        expect(loc('#cancel')).to_be_hidden()
        loc('#apply').click()
        expect(loc('#pieces button')).to_have_count(1)
        expect(page.get_by_role('button',name='Place on Table')).to_be_enabled()
        loc('#undo').click()
        expect(loc('#pieces button')).to_have_count(2)
        # Explicitly simulated recoverable allocation failure, not an OS kill.
        loc('#pieces button').first.click()
        page.evaluate('window.failAllocation = true')
        tray_control(loc, '#preview', 'mesh-tools').click()
        expect(loc('#status')).to_have_text("Too big for me to check safely — I won't join these two yet. Nothing has changed, and both originals are untouched.")
        expect(loc('#last-refusal')).to_contain_text('Not enough memory')
        expect(loc('#pieces button')).to_have_count(2)
        expect(loc('#result')).to_be_hidden()
        expect(loc('#cancel')).to_be_hidden()
        expect(loc('#x')).to_be_enabled()
        assert not errors, errors
        print(json.dumps({'synthetic':True,'delayedJoinDispatch':True,'actualJoinRan':True,
          'unchangedTableAfterDrag':True,'orbitAndZoom':True,'shelfBrowse':True,
          'applyAndUndo':True,'simulatedJoinAllocationFailure':True,'errors':errors}))
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--url',default='http://127.0.0.1:4281')
    parser.add_argument('--chromium',required=True)
    args=parser.parse_args()
    run(args.url,args.chromium)

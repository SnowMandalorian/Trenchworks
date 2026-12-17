"""Exercise named layouts in the built Studio with one synthetic STL (>1 MiB).
Run against a local Studio server with a fresh, disposable Chromium context.
"""
import argparse, hashlib, json, pathlib, struct
from playwright.sync_api import sync_playwright, expect
from workflow import tray_control, box


# Compare decoded RGBA, not merely the renderer’s data-view label.
PIXEL_SIGNATURE = """async canvas => {
        const c = canvas.getContext('2d');
        const rgba = c.getImageData(0, 0, canvas.width, canvas.height).data;
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',rgba));
        return {digest: Array.from(digest), colors: new Set(new Uint32Array(rgba.buffer)).size};
    }"""

def run(url, chromium, out):
    # Array of small boxes with distinct faces; not a geometry qualification.
    source = bytearray(bytes(80)+struct.pack("<I", 12 * 2000) + box()[84:] * 2000)
    for face in range(24000):
        for corner in range(3):
            offset = 84+50*face+12+12*corner
            x,y,z = struct.unpack_from('<fff',source,offset)
            struct.pack_into('<fff',source,offset,(face//12%50)*.25+x*.02,
                             (face//600)*.26+y*.025,z*.15)
    source = bytes(source)
    digest = hashlib.sha256(source).hexdigest()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=chromium, headless=True,
            args=['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader'])
        page = browser.new_page(viewport={'width':1366, 'height':768})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(url)
        def button(text):
            return page.get_by_role('button', name=text, exact=True)
        def projects():
            page.locator('#projects').click()
            expect(page.locator('#project-name')).to_be_visible()
        def saved():
            expect(page.locator('#save')).to_contain_text("Saved")
        def fill(key, value):
            tray_control(page.locator, '#'+key, 'exact-placement').fill(value)
            page.locator('#'+key).press("Tab")
        def version(name):
            page.locator('#project-name').fill(name)
            button("Save version").click()
            expect(page.locator('.ps-notice')).to_contain_text("Saved “"+name+"”")
        def assert_placement():
            expect(page.locator('#count')).to_have_text("2 pieces")
            page.locator('#pieces button').first.click()
            for key, value in pose.items():
                expect(page.locator('#'+key)).to_have_value(value)
            expect(page.locator('#mirror')).to_have_attribute('aria-pressed','true')

        expect(page.locator('#stl')).to_be_enabled()
        page.set_input_files('#stl', {'name':'Platform.stl','mimeType':'model/stl','buffer':source})
        expect(page.locator('#status')).to_contain_text("1 new model")
        button('Place on Table').click()
        pose = {'x':'14.25', 'y':'-2', 'z':'4', 'angle':'30', 'scale':'1.25'}
        for k, v in pose.items():
            fill(k,v)
        page.locator('#mirror').click()
        page.locator('#duplicate').click()
        saved()
        projects()
        version('Assembly A')
        version('Assembly A')
        expect(page.locator('.ps-card')).to_have_count(2)
        expect(page.locator('.ps-card').first).to_contain_text('Version 2')
        expect(page.locator('.ps-card').last).to_contain_text('Version 1')
        button('New table…').click()
        button('Back').click()
        button('Close').click()
        assert_placement()
        page.locator('#remove').click()
        saved()
        expect(page.locator('#count')).to_have_text('1 piece')
        projects()
        version('Assembly B')
        expect(page.locator('.ps-card canvas[data-view=sample]')).to_have_count(3)
        hot_card=page.locator('.ps-card').filter(has_text='Version 2').locator('canvas[data-view=sample]')
        hot_pixels=hot_card.evaluate(PIXEL_SIGNATURE)
        assert hot_pixels["colors"] > 1, hot_pixels
        page.screenshot(path=str(out/'layouts.png'))
        button('New table…').click()
        button('Start empty').click()
        expect(page.locator('#count')).to_have_text('0 pieces')
        saved()
        page.reload()
        expect(page.locator('#projects')).to_be_visible()
        page.evaluate("""() => {
            const read = Blob.prototype.arrayBuffer
            window.reads=[]
            Blob.prototype.arrayBuffer = function () {
                window.reads.push(this.size)
                return read.call(this)
            }
        }""")
        projects()
        expect(page.locator('.ps-card')).to_have_count(4)
        expect(page.locator('.ps-card').first).to_contain_text('Automatic backup')
        expect(page.locator('#project-name')).to_be_disabled()
        search = page.locator('#project-shelf input[type="search"]')
        search.fill("platform")
        expect(page.locator('.ps-card')).to_have_count(4)
        search.fill("ASSEMBLY a")
        expect(page.locator('.ps-card')).to_have_count(2)
        page.locator('.ps-card').first.click()
        cold_preview=page.locator('.ps-detail canvas[data-view=sample]')
        expect(cold_preview).to_be_visible()
        assert cold_preview.evaluate(PIXEL_SIGNATURE) == hot_pixels
        assert page.evaluate("window.reads") == [], "Project previews must not read original STL bytes"
        page.screenshot(path=str(out/'review.png'))
        button('Open this layout').click()
        assert_placement()
        assert page.evaluate("window.reads") == [1048576, len(source)-1048576]
        page.locator('#undo').click()
        expect(page.locator('#count')).to_have_text("0 pieces")
        page.locator('#redo').click()
        assert_placement()
        saved()
        page.reload()
        expect(page.locator('#stl')).to_be_enabled()
        assert_placement()
        # Interrupted checks must not reach commit, even after an asynchronous read resolves.
        projects()
        page.locator('.ps-card').filter(has_text='Assembly B').click()
        page.evaluate("""() => {
            const read=Blob.prototype.arrayBuffer
            Blob.prototype.arrayBuffer = function () {
                Blob.prototype.arrayBuffer=read
                return new Promise(resolve => {window.finish = () => resolve(read.call(this))})
            }
        }""")
        button('Open this layout').click()
        page.wait_for_function("() => typeof window.finish === 'function'")
        button('Cancel check').click()
        page.evaluate("window.finish()")
        assert_placement()
        # No worker or no free space: outlines remain usable, switching is blocked
        # before changing the active layout if the safety checkpoint cannot be saved.
        page.evaluate("""() => {
            window.Worker = class {constructor(){window.noWorker=true;throw Error('disabled')}}
            const add = IDBObjectStore.prototype.add
            IDBObjectStore.prototype.add = function (...args) {
                IDBObjectStore.prototype.add=add
                throw new DOMException('injected','QuotaExceededError')
            }
        }""")
        projects()
        page.wait_for_function("() => window.noWorker")
        expect(page.locator('.ps-card canvas[data-view=plan]')).to_have_count(4)
        page.locator('.ps-card').filter(has_text='Assembly B').click()
        button("Open this layout").click()
        expect(page.locator('.ps-notice')).to_contain_text("save a backup")
        button("Close").click()
        assert_placement()
        # Replace only this disposable profile's test blob with a same-size corrupt one.
        state = page.evaluate("""async ([hash,size]) => {
            const req=r=>new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})
            const db=await req(indexedDB.open('iron-foundry-standalone'))
            const tx=db.transaction(['sources','revisions'],'readwrite')
            const sources=tx.objectStore('sources')
            const result=[await req(sources.count()),(await req(tx.objectStore('revisions').get('active'))).pieces.length]
            await req(sources.put({hash, source:new Blob([new Uint8Array(size)])}))
            db.close()
            return result
        }""", [digest, len(source)])
        assert state == [1, 2], state
        projects()
        page.locator('.ps-card').filter(has_text='Assembly B').click()
        button("Open this layout").click()
        expect(page.locator('.ps-notice')).to_contain_text("Nothing was replaced")
        button("Close").click()
        assert_placement()
        assert not errors, errors
        print(json.dumps(dict(sourceBytes=len(source),sha256=digest,projects=4,assertions=[
            "same-name versions, backup before blank, review/back, reload",
            "identical warm/cold shaded pixels, zero original reads while previewing",
            "search by original or layout, placement/rotation/mirror/scale restored",
            "one original, two instances, two bounded reads, undo/redo",
            "fallback plan without thumbnail worker, failed backup blocks switch",
            "cancel and same-size hash failure leave table in place"])))
        browser.close()


def larger_layout(url, chromium):
    # More than one cold preview key: each of eight source meshes is placed twice.
    assets, copies = 8, 2
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=chromium, headless=True,
            args=['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader'])
        page = browser.new_page(viewport={'width':1366, 'height':768})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(url)

        def button(name):
            return page.get_by_role('button', name=name, exact=True)

        def projects():
            page.locator('#projects').click()
            expect(page.locator('#project-name')).to_be_visible()

        expect(page.locator('#stl')).to_be_enabled()
        page.set_input_files('#stl', [
            {'name':f'Guard {i}.stl', 'mimeType':'model/stl', 'buffer':box(i * 2)}
            for i in range(assets)
        ])
        expect(page.locator('#status')).to_contain_text(f'{assets} new model')
        for i in range(assets):
            card = page.locator('article.asset').filter(has_text=f'Guard {i}')
            for j in range(copies):
                card.get_by_role('button', name='Place on Table').click()
                for field, value in [('x', i * 16), ('y', j * 16)]:
                    control = tray_control(page.locator, f'#{field}', 'exact-placement')
                    control.fill(str(value))
                    control.press('Tab')
        expect(page.locator('#count')).to_have_text(f'{assets * copies} pieces')
        projects()
        page.locator('#project-name').fill('Larger cold layout')
        button('Save version').click()
        expect(page.locator('.ps-notice')).to_contain_text('Saved “Larger cold layout”')
        card = page.locator('.ps-card').filter(has_text='Larger cold layout')
        card.click()
        preview = page.locator('.ps-detail canvas[data-view=sample]')
        expect(preview).to_be_visible()
        warm = preview.evaluate(PIXEL_SIGNATURE)
        assert warm['colors'] > 1, warm
        button('Back').click()
        button('New table…').click()
        button('Start empty').click()
        expect(page.locator('#count')).to_have_text('0 pieces')
        expect(page.locator('#save')).to_contain_text('Saved')
        page.add_init_script("""(() => {
            const read = Blob.prototype.arrayBuffer;
            window.previewReads = [];
            Blob.prototype.arrayBuffer = function () {
                window.previewReads.push(this.size);
                return read.call(this);
            };
        })()""")
        page.reload()
        expect(page.locator('#count')).to_have_text('0 pieces')
        projects()
        card.click()
        expect(preview).to_be_visible()
        cold = preview.evaluate(PIXEL_SIGNATURE)
        assert cold == warm, (warm, cold)
        reads = page.evaluate('window.previewReads')
        assert reads == [], reads
        assert not errors, errors
        print(json.dumps(dict(largerLayoutPieces=assets * copies, uniqueOffTableSources=assets,
            rgbaSha256=bytes(cold['digest']).hex(), distinctPixels=cold['colors'], originalReads=len(reads))))
        browser.close()


if __name__ == '__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--url', default='http://127.0.0.1:4281')
    p.add_argument('--chromium',required=True)
    p.add_argument('--out',type=pathlib.Path,required=True)
    args=p.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    run(args.url,args.chromium,args.out)
    larger_layout(args.url,args.chromium)

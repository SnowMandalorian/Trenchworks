"""Run with Vite on loopback. Outputs are unqualified, private and never belong in Git."""
import hashlib
import json
import os
import pathlib
import shutil
import struct
import sys
import tempfile
import time

from playwright.sync_api import sync_playwright, expect


def digest(f):
    with f.open('rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()


def main(src, out):
    out.mkdir(parents=True, exist_ok=False)
    inputs = digest(src)
    route = os.environ.get('LAB_URL','http://127.0.0.1:4817/experiments/iron-colossus/proxy/')
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or shutil.which('chromium'),
                               args=['--enable-unsafe-swiftshader'])
        p = b.new_page(viewport={'width':1440,'height':980})
        p.set_default_timeout(30000)
        errors = []
        p.on('pageerror',lambda e: (errors.append(str(e)),print('Page error:',e,flush=True)))
        p.goto(route)
        status = p.get_by_role('status')
        input_file = p.locator('input[type=file]')

        def button(label):
            return p.get_by_role('button',name=label,exact=True)

        def get(label):
            with p.expect_download() as dl:
                button(label).click()
            dest = out / dl.value.suggested_filename
            dl.value.save_as(dest)
            return dest

        if os.environ.get('REFERENCE_ONLY')=='1':
            input_file.set_input_files(src)
            button('Cancel').click()
            expect(status).to_contain_text('Cancelled')
        started = time.perf_counter()
        input_file.set_input_files(src)
        expect(status).to_contain_text('Source verified',timeout=90000)
        scanned = time.perf_counter() - started
        expect(p.locator('code')).to_have_text(inputs)
        expect(p.locator('canvas')).to_be_visible()
        summary = p.locator('p').last.inner_text()
        if os.environ.get('REFERENCE_ONLY')=='1':
            p.screenshot(path=out / 'interactive.png')
            start_arrange = time.perf_counter()
            for _ in range(5):
                button('Select all').click()
                button('Duplicate').click()
            button('Select all').click()
            button('Rotate 90°').click()
            expect(p.locator('h2').first).to_contain_text('32 placements')
            p.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))")
            arrange_s = time.perf_counter()-start_arrange
            assert digest(src)==inputs and not errors
            print(json.dumps(dict(browser=b.version,scan_s=scanned,display=summary,sourceSha256=inputs,
                                  ui_batch_s=arrange_s,placements=32,cancel_retry=True)))
            b.close()
            return
        button('Duplicate').click()
        button('Select all').click()
        button('Group').click()
        button('Rotate 90°').click()
        scene = get('Save layout')
        items = json.loads(scene.read_text())['field']['items']
        assert len(items)==2 and items[0]['group']==items[1]['group']
        assert abs(items[0]['y']+17.5) < 1e-6 and items[1]['angle']==90
        p.reload()
        input_file.set_input_files(scene)
        expect(status).to_contain_text('Missing original')
        input_file.set_input_files(src)
        expect(status).to_contain_text('Source verified',timeout=90000)
        input_file.set_input_files(scene)
        expect(status).to_contain_text('Reopened 2 placements.')
        p.locator('.list button').first.click()
        expect(p.locator('h2').last).to_have_text('2 selected')
        button('Ungroup').click()
        p.locator('.list button').first.click()
        pose = dict(x=12,y=-21,z=2,angle=90,scale=1.25)
        if os.environ.get('BED_TEST')=='1':
            pose.update(x=0,y=0,z=0,scale=1)
            p.locator('.list button').last.click()
            button('Remove').click()
            p.locator('.list button').first.click()
        for k,v in pose.items():
            p.locator('input[name='+k+']').fill(str(v))
        button('Apply').click()
        button('Mirror X').click()
        button('Focus').click()
        p.screenshot(path=out / 'interactive.png')
        recipe = json.loads(get('Save native recipe').read_text())
        assert recipe['sourceSha256']==inputs and recipe['version']==1
        started = time.perf_counter()
        part = get('Bake one STL')
        seconds = time.perf_counter()-started
        receipt = json.loads(get('Save last bake receipt').read_text())
        assert receipt['recipe']==recipe and receipt['sha256']==digest(part)
        assert part.stat().st_size==src.stat().st_size and digest(src)==inputs
        count = receipt['facets']
        assert 84+50*count==part.stat().st_size
        assert abs(receipt['low'][2]-pose['z'])<1e-4
        assert abs((receipt['low'][0]+receipt['high'][0])/2-pose['x'])<1e-4
        assert abs((receipt['low'][1]+receipt['high'][1])/2-pose['y'])<1e-4
        # Independently verify that the mirrored output reversed winding at several offsets.
        a = recipe['operations'][0]['matrix']
        with src.open('rb') as s,part.open('rb') as d:
            for j in [0,count//2,count-1]:
                s.seek(84+j*50+12);d.seek(84+j*50+12)
                before=struct.unpack('<9f',s.read(36));after=struct.unpack('<9f',d.read(36))
                for target,idx in enumerate([0,2,1]):
                    xyz = (*before[idx*3:idx*3+3],1)
                    for k in range(3):
                        expected=sum(xyz[m]*a[4*k+m] for m in range(4))
                        assert abs(expected-after[3*target+k]) < max(0.0001,abs(expected)*1e-6)
        assert not errors,errors
        print(json.dumps(dict(browser=b.version,scan_s=scanned,bake_download_s=seconds,
                              display=summary,receipt=receipt)))
        b.close()


if __name__=='__main__':
    root=pathlib.Path(__file__).resolve().parents[3]
    src = pathlib.Path(sys.argv[1]) if len(sys.argv)>1 else root/'examples/iron-foundry/ruin-and-pier.stl'
    out = pathlib.Path(sys.argv[2]) if len(sys.argv)>2 else pathlib.Path(tempfile.mkdtemp())/'result'
    main(src.resolve(),out)

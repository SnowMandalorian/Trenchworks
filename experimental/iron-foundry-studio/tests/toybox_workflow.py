"""Production renderer, fresh isolated Chromium. CDP files ≠ Windows Explorer.
Run from Studio after vite build:
python tests/toybox_workflow.py --chromium PATH --out PATH
Reports and screenshots contain generated fixtures only, never an owner profile.
"""
import argparse
import functools
import hashlib
import json
import pathlib
import tempfile
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import expect, sync_playwright
from workflow import tray_control, box, metadata

DB = """
async arg => {
 const wait = req => new Promise((ok, fail) => {
   req.onsuccess = () => ok(req.result)
   req.onerror = () => fail(req.error)
 })
 const db = await wait(indexedDB.open('iron-foundry-standalone'))
 try {
   const read = (store, key) => wait(db.transaction(store).objectStore(store).get(key))
   const hashes = await wait(db.transaction('shelf').objectStore('shelf').getAllKeys())
   const hashOf = async buf => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)),
     n => n.toString(16).padStart(2,'0')).join('')
   if (arg === 'verify') {
     const result = {}
     for (const hash of hashes) result[hash] = await hashOf(await (await read('sources', hash)).source.arrayBuffer())
     return result
   }
   if (arg === 'scene') return await read('revisions','active')
   const base = await read('shelf',hashes[0])
   const bytes = await (await read('sources',hashes[0])).source.arrayBuffer()
   // Real binary STLs differing only in the non-geometric 80-byte header.
   // Fixture rows use current indexes. This measures browsing, NOT ingestion speed.
   const rows = await Promise.all(Array.from({length:arg}, async (_,i)=>{
      const copy = bytes.slice(0)
      new DataView(copy).setUint32(0,i+1,true)
      return {hash:await hashOf(copy),source:new Blob([copy]),name:'Sample-'+String(i).padStart(5,'0')+'.stl'}
   }))
   await new Promise((ok,fail)=>{
     const tx = db.transaction(['sources','shelf','revisions'],'readwrite')
     tx.oncomplete = ok
     tx.onabort = () => fail(tx.error)
     rows.forEach(({hash,source,name},i)=>{
       const {preview,...index} = {...base,hash,name}
       tx.objectStore('sources').add({hash,source})
       tx.objectStore('shelf').add({...index,preview})
       tx.objectStore('revisions').add({...index,previewPending:true,toybox:{importedAt:1700000000000+i}},'toybox-v1:'+hash)
     })
   })
   return await wait(db.transaction('shelf').objectStore('shelf').count())
 } finally {db.close()}
}
"""


def drop(page, target, files):
    bounds = page.locator(target).bounding_box()
    client = page.context.new_cdp_session(page)
    try:
        for kind in ['dragEnter', 'dragOver', 'drop']:
            client.send('Input.dispatchDragEvent', dict(type=kind,
                x=bounds['x']+bounds['width']/2, y=bounds['y']+bounds['height']/2,
                data=dict(items=[], files=[str(f.resolve()) for f in files], dragOperationsMask=1)))
            if kind == 'dragOver':
                expect(page.locator(target)).to_have_attribute('data-import', 'active')
    finally:
        client.detach()


def run(page, folder, out, report, n):
    def fixture(name, offset):
        path = folder/name
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_bytes(box(offset))
        return path
    terrain = fixture('Trench corner.stl', 0)
    wall = fixture('Collection/Nested/Barricade.STL', 3)
    base = fixture('Collection/Base.stl', 6)
    dup = fixture('Other name.stl', 3)
    (wall.parent/'ignored.txt').write_text('not an STL')
    hashes = {p:hashlib.sha256(p.read_bytes()).hexdigest() for p in (terrain,wall,base,dup)}
    report['browser'] = page.context.browser.version
    loc = page.locator
    expect(loc('#stl')).to_be_enabled()
    started = time.perf_counter()
    drop(page, '.shelf', [base.parent])
    expect(loc('#status')).to_contain_text('2 new models')
    report['folder_ms'] = round(1000*(time.perf_counter()-started))
    expect(loc('#pieces')).not_to_contain_text('Barricade')
    expect(loc('#pieces')).not_to_contain_text('Base.stl')
    drop(page, '.shelf', [dup,wall])
    expect(loc('#status')).to_contain_text('Already')
    drop(page, '#table', [terrain])
    expect(loc('#pieces')).to_contain_text(terrain.name)
    expect(loc('#save')).to_contain_text('Saved')
    report['source_checksums'] = page.evaluate(DB,'verify')
    assert report['source_checksums'] == {h:h for h in hashes.values()}
    page.screenshot(path=out/'drop.png')
    page.reload()
    expect(loc('#pieces')).to_contain_text(terrain.name)
    assert len(page.evaluate(DB,'scene')['pieces']) == 1
    report['rows'] = page.evaluate(DB,n)
    assert report['rows'] == n+3
    started = time.perf_counter()
    page.reload()
    expect(loc('#stl')).to_be_enabled()
    expect(loc('.asset').first).to_be_visible()
    report['reload_ms'] = round(1000*(time.perf_counter()-started))
    report['live_cards'] = loc('.asset').count()
    assert 0 < report['live_cards'] < 200
    expect(loc('.asset canvas[data-ready=true]').first).to_be_visible()
    page.screenshot(path=out/'shelf.png')
    started = time.perf_counter()
    loc('#search').fill('Sample-00012')
    expect(loc('.asset')).to_have_count(1)
    expect(loc('.asset')).to_contain_text('Sample-00012')
    report['search_ms'] = round(1000*(time.perf_counter()-started))
    new = fixture('New infantry.stl',9)
    drop(page,'.shelf',[new])
    expect(loc('#status')).to_contain_text('1 new model')
    page.get_by_role('button', name='Show batch').click()
    expect(loc('.asset').first).to_contain_text(new.name)
    expect(loc('.asset').first).to_be_in_viewport()
    loc('.asset summary').first.click()
    dialog = loc('dialog[open]')
    expect(dialog).to_contain_text('12 triangles')
    expect(dialog.locator('canvas')).to_be_visible()
    dialog.locator('select').select_option(index=1)
    category = dialog.locator('select').input_value()
    dialog.locator('input').fill('fixturereview')
    page.screenshot(path=out/'inspect.png')
    dialog.get_by_role('button',name='Save tags').click()
    expect(dialog).to_have_count(0)
    page.reload()
    expect(loc('#stl')).to_be_enabled()
    expect(loc('.asset').first).to_contain_text(new.name)
    loc('#search').fill('fixturereview')
    expect(loc('.asset')).to_have_count(1)
    expect(loc('.asset')).to_contain_text(category)
    page.get_by_role('button',name='Scale references').click()
    expect(loc('[data-reference]')).to_have_count(14)
    for key in ['guard','marine','russ']:
        loc(f'[data-reference="reference:{key}"]').click()
        expect(loc('#preview')).to_be_disabled()
        expect(loc('#scale')).to_be_disabled()
        expect(loc('#save')).to_contain_text('Saved')
    loc('#fit').click()
    page.screenshot(path=out/'references.png')
    snapshot = page.evaluate(DB,'scene')['pieces']
    assert len(snapshot)==4 and sum(p['hash'].startswith('reference:') for p in snapshot)==3
    page.reload()
    expect(loc('#pieces')).to_contain_text('Leman Russ')
    assert page.evaluate(DB,'scene')['pieces']==snapshot
    loc('#pieces button').filter(has_text=terrain.name).first.click()
    tray_control(loc, '#kind', 'mesh-tools').select_option('export')
    tray_control(loc, '#preview', 'mesh-tools').click()
    expect(loc('#export')).to_be_visible()
    with page.expect_download() as download:
        loc('#export').click()
    mesh = metadata(download.value.path().read_bytes())
    report['terrain_export'] = mesh
    assert mesh['triangles'] == 12
    assert [round(b-a,3) for a,b in zip(mesh['min'],mesh['max'])] == [12,10,10]
    assert all(hashlib.sha256(p.read_bytes()).hexdigest()==h for p,h in hashes.items())


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chromium', required=True)
    parser.add_argument('--out', type=pathlib.Path, required=True)
    parser.add_argument('--dist', type=pathlib.Path, default=pathlib.Path('dist'))
    parser.add_argument('--rows', type=int, default=3000)
    args = parser.parse_args()
    assert (args.dist/'index.html').is_file()
    args.out.mkdir(exist_ok=True, parents=True)
    expect.set_options(timeout=20000)
    with ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(args.dist))) as server, \
            sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        browser = pw.chromium.launch(executable_path=args.chromium,
            args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
        page = browser.new_page(viewport={'width':2560,'height':1440})
        report = {'errors':[], 'passed':False}
        page.on('pageerror',lambda e:report['errors'].append(str(e)))
        origin = 'http://127.0.0.1:'+str(server.server_port)
        page.route('**/*',lambda route:route.continue_() if route.request.url.startswith(origin+'/') else route.abort())
        try:
            page.goto(origin)
            run(page,pathlib.Path(tmp),args.out,report,args.rows)
            assert not report['errors']
            report['passed'] = True
        finally:
            if not report['passed']:
                print(page.locator('#status').text_content(timeout=1000))
                page.screenshot(path=args.out/'failure.png')
            result = json.dumps(report,indent=2)
            print(result)
            (args.out/'result.json').write_text(result)
            browser.close()
            server.shutdown()

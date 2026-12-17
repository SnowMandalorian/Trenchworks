"""Production renderer with 320 synthetic discovery rows; no native Windows or quota claim."""
import argparse
import functools
import json
from pathlib import Path
from threading import Thread
from time import perf_counter
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import expect, sync_playwright

from workflow import box

parser = argparse.ArgumentParser()
parser.add_argument("--dist", type=Path, required=True)
parser.add_argument("--chromium", required=True)
args = parser.parse_args()
count = 320
reads_to_fill = 28
fixture = list(box())
rows = [dict(id=format(i, '064x'), name=f"Scale {i:03d}.stl", relativePath=f"Scale {i:03d}.stl",
             size=len(fixture), mtimeMs=5) for i in range(count)]
with ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(
        SimpleHTTPRequestHandler, directory=args.dist.resolve())) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=args.chromium, args=['--no-sandbox',
        '--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
    page = browser.new_page(viewport={'width': 1600, 'height': 900})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.add_init_script('''const [items, bytes]=%s; const grant={id:'scale-fixture',label:'Scale fixture'};
      window.items=items; window.reads=0; window.revoked=false; window.scanHold=null; window.scanEntered=false;
      window.ifsSourceFolders={list:async()=>window.revoked?[]:[grant],choose:async()=>grant,
        scan:async()=>{if(window.scanHold){window.scanEntered=true;await window.scanHold;}return {items:structuredClone(items),complete:true,skipped:0}},
        read:async(g,id,offset,n)=>{window.reads++;return Uint8Array.from(bytes.slice(offset,offset+n))},
        forget:async()=>{throw Error('unexpected forget')}};
    ''' % json.dumps([rows, fixture]))
    page.goto(f'http://127.0.0.1:{server.server_port}')

    def open_pane():
        expect(page.locator('#stl')).to_be_enabled()
        page.locator('#browse-collection').click()
        pane = page.get_by_role('dialog', name='Discover models')
        expect(pane).to_contain_text(f'{count} results')
        toggle = pane.get_by_role('checkbox', name='Enable local categorizer samples for this session')
        expect(toggle).not_to_be_checked()
        assert page.evaluate('reads') == 0
        toggle.check()
        assert page.evaluate('reads') == 0
        return pane

    def choose(index):
        name = f'Scale {index:03d}.stl'
        pane.get_by_role('searchbox').fill(name)
        row = pane.locator('.toy-collection-results li').filter(has_text=name)
        row.get_by_role('button', name='Sample locally').click()

    def check_sample(index, cached):
        before = page.evaluate('reads')
        started = perf_counter()
        choose(index)
        expect(pane.get_by_label('Local model sample')).to_be_visible()
        if cached:
            expect(pane).to_contain_text('Cached preview: source bytes not rechecked.')
        else:
            expect(pane).to_contain_text('Nothing uploaded or imported.')
            expect(pane).not_to_contain_text('Cached preview: source bytes not rechecked.')
        assert page.evaluate('reads') == before + (not cached)
        return round((perf_counter() - started) * 1000, 1)

    def cache(action):
        return page.evaluate('''action => new Promise((resolve,reject)=>{
          const open=indexedDB.open('ifs-local-sample-cache-v1',1);
          open.onerror=()=>reject(open.error);
          open.onsuccess=()=>{
            const db=open.result,tx=db.transaction('samples',action==='corrupt'?'readwrite':'readonly');
            const store=tx.objectStore('samples'), query=store.getAll();
            let result; tx.oncomplete=()=>{db.close();resolve(result)};
            tx.onerror=()=>{db.close();reject(tx.error)};
            query.onsuccess=()=>{
              result=query.result.map(row=>[JSON.parse(row.key)[1],row.bytes.length]);
              if(action==='corrupt'){
                const row=query.result.find(row=>JSON.parse(row.key)[1].endsWith('1b')&&JSON.parse(row.key)[3]===6);
                if(!row){reject(Error('fixture entry missing'));return}
                row.bytes[0]^=255;store.put(row);
              }
            };
          };
        })''', action)

    started = perf_counter()
    pane = open_pane()
    initial_ms = round((perf_counter() - started)*1000, 1)
    fill_ms = [check_sample(i, False) for i in range(reads_to_fill)]
    expect(pane).to_contain_text('Review queue is full; this preview was not added.')
    entries = cache('inspect')
    ids = [key for key, _ in entries]
    assert 0 < len(entries) <= 24 and sum(size for _, size in entries) <= 8*1024*1024, entries
    assert rows[0]['id'] not in ids and rows[27]['id'] in ids, ids
    page.reload()
    pane = open_pane()
    hit_ms = check_sample(27, True)
    # A blocked cache scan models revocation between initial authorization and use.
    page.evaluate("""() => {window.scanHold=new Promise(resolve=>window.releaseScan=resolve)}""")
    choose(27)
    page.wait_for_function('window.scanEntered')
    # A duplicate request while the first is in flight must remain disabled.
    current = pane.locator('.toy-collection-results li').filter(has_text='Scale 027.stl')
    expect(current.get_by_role('button', name='Sample locally')).to_be_disabled()
    page.evaluate("""() => {window.revoked=true;window.releaseScan();window.scanHold=null}""")
    expect(pane).to_contain_text('Folder access changed. Refresh folders.')
    expect(pane.get_by_label('Local model sample')).to_have_count(0)
    assert page.evaluate('reads') == 0
    page.reload()
    pane = open_pane()
    second_hit_ms = check_sample(27, True)
    assert rows[0]['id'] not in [key for key, _ in cache('inspect')]
    # Keep the rendered row stale deliberately; the cache lookup must revalidate via scan.
    page.evaluate('window.items[27].mtimeMs += 1')
    choose(27)
    expect(pane).to_contain_text('The file changed or is unavailable. Refresh folders.')
    expect(pane.get_by_label('Local model sample')).to_have_count(0)
    assert page.evaluate('reads') == 0
    pane.get_by_role('button', name='Refresh folders').click()
    # Renderer replaces the row only once the fresh metadata scan completes.
    expect(pane.get_by_role('button', name='Refresh folders')).to_be_enabled()
    check_sample(27, False)
    cache('corrupt')
    check_sample(27, False)
    pane.get_by_role('button', name='Clear saved local previews').click()
    expect(pane).to_contain_text('Saved local previews cleared.')
    assert cache('inspect') == []
    check_sample(27, False)
    assert not errors, errors
    print(json.dumps(dict(rows=count, populated=reads_to_fill, cappedEntries=len(entries),
        cachedBytes=sum(size for _,size in entries), firstOpenMs=initial_ms,
        medianFillMs=sorted(fill_ms)[len(fill_ms)//2], coldHitMs=hit_ms,
        coldHitSourceReads=0, staleRevision='refused before refresh',
        corruption='fresh read', clear='empty', secondColdHitMs=second_hit_ms,
        midScanRevocation='refused', duplicateWhilePending='disabled', browser=browser.version)))
    browser.close()

"""Real Chromium entry point; synthetic STL and synthetic folder bridge only."""
import argparse, functools, json, struct, threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from workflow import box

parser=argparse.ArgumentParser()
parser.add_argument('--chromium',required=True)
parser.add_argument('--dist',type=Path,default=Path('dist'))
args=parser.parse_args()
fixture=list(box()); names=['Modular trench.stl','thing.stl']
rows=[dict(id=str(i),name=name,relativePath=name,size=len(fixture),mtimeMs=0) for i,name in enumerate(names)]
with ThreadingHTTPServer(('127.0.0.1',0),functools.partial(SimpleHTTPRequestHandler,directory=args.dist.resolve())) as server,sync_playwright() as pw:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    browser=pw.chromium.launch(executable_path=args.chromium,args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    page=browser.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script('''const [items,fixture]=%s;
const grant={id:'fixture',label:'Fixtures'};window.reads=0;
window.ifsSourceFolders={list:async()=>[grant],scan:async()=>({items,complete:true,skipped:0}),choose:async()=>grant,read:async()=>{window.reads++;return Uint8Array.from(fixture)},forget:async()=>{}};''' % json.dumps([rows,fixture]))
    page.goto('http://127.0.0.1:'+str(server.server_port))
    page.locator('#browse-collection').click()
    dialog=page.get_by_role('dialog',name='Discover models')
    opt=dialog.get_by_role('checkbox',name='Enable local categorizer samples for this session')
    expect(opt).not_to_be_checked()
    opt.check()
    assert page.evaluate('reads')==0
    queue=dialog.get_by_role('region',name='Local suggestion review queue')
    def sample(name):
        dialog.locator('.toy-collection-results li').filter(has_text=name).get_by_role('button',name='Sample locally').click()
        pane=queue.get_by_label('Local category suggestion').filter(has_text=name)
        refresh=dialog.get_by_role('button',name='Refresh this preview')
        expect(pane.or_(refresh).first).to_be_visible()
        if refresh.is_visible():
            before=page.evaluate('reads')
            expect(dialog).to_contain_text('Cached preview: source bytes not rechecked.')
            refresh.click()
            expect(pane).to_be_visible()
            assert page.evaluate('reads')==before+1
        expect(pane).to_be_visible()
        return pane
    pane=sample(names[0])
    apply=pane.get_by_role('button',name='Apply temporary category')
    expect(apply).to_have_count(0)
    pane.get_by_role('button',name='Confirm suggestion').click()
    expect(apply).to_have_count(0) # no matching Shelf bytes yet
    dialog.get_by_role('button',name='Close').click()
    page.locator('#stl').set_input_files({'name':'thing raw.stl','mimeType':'model/stl','buffer':bytes(fixture)})
    expect(page.locator('#status')).to_contain_text('1 new model')
    page.locator('#browse-collection').click()
    opt.check()
    pane=sample(names[0])
    expect(apply).to_have_count(0)
    pane.get_by_role('button',name='Confirm suggestion').click()
    expect(apply).to_be_visible()
    results=dialog.locator('.toy-collection-results')
    expect(results).to_contain_text('Shelf · Unclassified')
    apply.click()
    expect(results).to_contain_text('Shelf · Trenches & fortifications')
    expect(pane).to_contain_text('Session audit: Confirmed filename rule')
    expect(pane.get_by_role('button',name='Reject suggestion')).to_be_disabled()
    pane.get_by_role('button',name='Undo applied category').click()
    expect(results).to_contain_text('Shelf · Unclassified')
    expect(pane).to_contain_text('prior category restored')
    apply.click()
    opt.uncheck()
    expect(results).to_contain_text('Shelf · Unclassified')
    expect(queue).not_to_be_visible()
    opt.check()
    pane=sample(names[0])
    expect(apply).to_have_count(0)
    pane.get_by_role('button',name='Confirm suggestion').click()
    apply.click()
    page.reload()
    page.locator('#browse-collection').click()
    expect(opt).not_to_be_checked()
    expect(results).to_contain_text('Shelf · Unclassified')
    assert not errors,errors
    print('PASS explicit, single-item, temporary Shelf category: byte-matched import, confirm/apply separation, undo, opt-out and reload')

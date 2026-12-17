"""Real Chromium entry point; synthetic STL and synthetic folder bridge only."""
import argparse, functools, hashlib, json, threading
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
    apply=pane.get_by_role('button',name='Apply and save category')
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
    abstain=sample(names[1])
    expect(abstain).to_contain_text('No local category suggestion')
    expect(abstain.get_by_role('button',name='Apply and save category')).to_have_count(0)
    pane.get_by_role('button',name='Reject suggestion').click()
    expect(apply).to_have_count(0)
    pane.get_by_role('button',name='Confirm suggestion').click()
    expect(apply).to_be_visible()
    results=dialog.locator('.toy-collection-results')
    storage='ifs:shelf:saved-categories:1'
    expect(results).to_contain_text('Shelf · Unclassified')
    assert page.evaluate('(key)=>localStorage.getItem(key)',storage) is None
    apply.click()
    expect(results).to_contain_text('Shelf · Trenches & fortifications')
    expect(pane.get_by_role('button',name='Reject suggestion')).to_be_disabled()
    saved=dialog.locator('details').filter(has_text='Saved categories')
    saved.locator('summary').click()
    expect(saved).to_contain_text('Applied Unclassified → Trenches & fortifications')
    record=page.evaluate('(key)=>JSON.parse(localStorage.getItem(key))',storage)
    assert record['overrides'][0]['hash']==hashlib.sha256(bytes(fixture)).hexdigest()
    assert len(record['overrides'])==1 and len(record['audit'])==1
    opt.uncheck()
    expect(results).to_contain_text('Shelf · Trenches & fortifications')
    expect(queue).not_to_be_visible()
    dialog.get_by_role('button',name='Close').click()
    page.locator('#browse-collection').click()
    expect(results).to_contain_text('Shelf · Trenches & fortifications')
    page.reload()
    page.locator('#browse-collection').click()
    expect(opt).not_to_be_checked()
    expect(results).to_contain_text('Shelf · Trenches & fortifications')
    assert page.evaluate('reads')==0
    saved.locator('summary').click()
    expect(saved).to_contain_text('Applied Unclassified → Trenches & fortifications')
    saved.get_by_role('button',name='Undo saved category').click()
    expect(results).to_contain_text('Shelf · Unclassified')
    expect(saved).to_contain_text('Undid Unclassified → Trenches & fortifications')
    assert page.evaluate('reads')==0
    page.reload()
    page.locator('#browse-collection').click()
    expect(results).to_contain_text('Shelf · Unclassified')
    saved.locator('summary').click()
    expect(saved).to_contain_text('Undid Unclassified → Trenches & fortifications')
    assert page.evaluate('reads')==0

    # Saving tags alone must not promote the saved suggestion into the manual
    # category. A later explicit manual category must still outrank it.
    opt.check()
    pane=sample(names[0])
    pane.get_by_role('button',name='Confirm suggestion').click()
    apply.click()
    def edit_shelf():
        dialog.get_by_role('button',name='Close').click()
        page.locator('#assets').get_by_role('button',name='Inspect',exact=True).click()
        return page.get_by_role('dialog',name='Inspect thing raw.stl')
    inspector=edit_shelf()
    editable=inspector.get_by_role('combobox',name='Category',exact=True)
    expect(editable).to_have_value('')
    inspector.get_by_role('textbox',name='My tags',exact=False).fill('useful')
    inspector.get_by_role('button',name='Save tags').click()
    expect(inspector).not_to_be_visible()
    page.locator('#browse-collection').click()
    expect(results).to_contain_text('Shelf · Trenches & fortifications')
    saved.get_by_role('button',name='Undo saved category').click()
    expect(results).to_contain_text('Shelf · Unclassified')
    opt.check()
    pane=sample(names[0])
    pane.get_by_role('button',name='Confirm suggestion').click()
    apply.click()
    inspector=edit_shelf()
    inspector.get_by_role('combobox',name='Category',exact=True).select_option('Bases')
    inspector.get_by_role('button',name='Save tags').click()
    expect(inspector).not_to_be_visible()
    page.locator('#browse-collection').click()
    expect(results).to_contain_text('Shelf · Bases')
    expect(saved).to_contain_text('current Shelf category takes priority')
    saved.get_by_role('button',name='Undo saved category').click()
    expect(results).to_contain_text('Shelf · Bases')
    assert not errors,errors
    print('PASS durable single-item Shelf category: byte match; confirm/apply separation; no reject/abstain; reload persistence; offline Undo and audit')

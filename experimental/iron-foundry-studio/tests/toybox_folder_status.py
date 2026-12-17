"""Exercise unavailable-folder copy and recovery in Studio with a mocked bridge."""
import argparse
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright, expect
parser = argparse.ArgumentParser()
parser.add_argument('--dist', type=Path, default=Path('dist'))
parser.add_argument('--chromium', required=True)
args = parser.parse_args()

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=args.chromium,args=['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-setuid-sandbox'])
    p=b.new_page()
    errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
    p.add_init_script("""window.reads=0;window.offline=false;
      window.ifsSourceFolders={list:async()=>['A','B'].map(id=>({id,label:id})),scan:async id=>{
      if(id==='A' && window.offline)throw Error('Folder unavailable');
      return {items:[{id:id.repeat(64).toLowerCase(),name:id+'.stl',relativePath:id+'.stl',size:128,mtimeMs:99}],complete:true,skipped:0}},
      read:async()=>{window.reads++;throw Error('Unexpected read')}}""")
    def serve(route):
        path = (args.dist / urlsplit(route.request.url).path.lstrip('/')).resolve()
        if path.is_relative_to(args.dist.resolve()) and path.is_file():
            route.fulfill(path=path)
        else:
            route.abort()
    p.route('http://localhost/**', serve)
    p.goto('http://localhost/index.html')
    expect(p.locator('#stl')).to_be_enabled()
    p.locator('#browse-collection').click()
    d=p.locator('.toy-collection')
    expect(d.get_by_text('Studio opens a model from those folders only when you click Import.',exact=False)).to_be_visible()
    rows=d.locator('.toy-collection-results li')
    expect(rows.first).to_contain_text('A.stl')
    refresh=d.get_by_role('button',name='Refresh folders')
    p.evaluate('window.offline=true')
    refresh.click()
    expect(rows.first).to_contain_text('B.stl')
    stale=rows.filter(has_text='Last scan · folder unavailable')
    expect(stale).to_contain_text('A.stl')
    expect(stale.get_by_role('button',name='Import')).to_be_disabled()
    d.get_by_text('Manage folder access').click()
    expect(d.locator('details li').first).to_contain_text('Last scan · folder unavailable')
    p.evaluate('window.offline=false')
    refresh.click()
    expect(rows.first).to_contain_text('A.stl')
    expect(stale).to_have_count(0)
    expect(rows.first.get_by_role('button',name='Import')).to_be_enabled()
    assert p.evaluate('reads')==0
    assert not errs,errs
    print('PASS: initial permission copy, cached scan failure label/ranking, disabled import, recovery, zero source reads')

"""Packaged renderer with fixture source-folder bridge, no Windows claim."""
import argparse, csv, hashlib, io, json
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
from workflow import box

parser=argparse.ArgumentParser()
parser.add_argument('--dist',type=Path,default=Path('dist'))
parser.add_argument('--chromium',required=True)
args=parser.parse_args()
name='trench_corner_FINAL_v2.stl'
alias='trench_corner_FINAL_v2 (1).stl'
old, new=box(),box(9)
rows=[dict(id=f'{i:064x}',sourceKey=f'{i:064x}',name=n,relativePath=n,size=len(old),mtimeMs=1)
      for i,n in enumerate([name,alias],1)]
csvio=io.StringIO()
out=csv.writer(csvio)
out.writerow('asset_id,sha256,size_bytes,source_format,original_model_name,creator,category,source_url,design_family,filename'.split(','))
out.writerow(['1',hashlib.sha256(old).hexdigest(),len(old),'STL','Verified corner','Fixture Artist','Trenches','https://example.invalid','Fixtures',name])

with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=args.chromium,args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
 p=browser.new_page()
 def serve(route):
  path=(args.dist/urlsplit(route.request.url).path.lstrip('/')).resolve()
  if path.is_relative_to(args.dist.resolve()) and path.is_file(): route.fulfill(path=path)
  else: route.abort()
 p.route('http://localhost/**',serve)
 p.add_init_script('''let [rows,old,newer]=%s;
 let grant={id:'owner-grant',label:'Fixture'};
 window.reads=0;
 const changed=()=>localStorage.getItem('fixtureChanged')==='true';
 window.ifsSourceFolders={list:async()=>[grant],scan:async()=>({items:rows.map((r,i)=>i===0&&changed()?{...r,mtimeMs:2,id:'%064x'}:r),complete:true,skipped:0}),
 read:async(_g,id,o,n)=>{reads++;return Uint8Array.from((parseInt(id,16)===3?newer:old).slice(o,o+n))}};'''%(json.dumps([rows,list(old),list(new)]),3))
 p.goto('http://localhost/index.html')
 def pane():
  expect(p.locator('#stl')).to_be_enabled()
  p.locator('#browse-collection').click()
  return p.get_by_role('dialog',name='Discover models')
 d=pane(); r=d.locator('.toy-collection-results')
 def import_local(n):
  r.locator('li').filter(has_text='Local · Fixture/'+n).get_by_role('button',name='Import').click()
  expect(r).not_to_contain_text('Local · Fixture/'+n)
 import_local(name);import_local(alias)
 expect(r.locator('li')).to_have_count(1)
 expect(r).to_contain_text(name+' (seen in latest scan; saved copy verified)')
 expect(r).to_contain_text(alias+' (seen in latest scan; saved copy verified)')
 d.locator('input[type=file]').set_input_files(dict(name='catalog.csv',mimeType='text/csv',buffer=csvio.getvalue().encode()))
 expect(r).to_contain_text('Fixture Artist')
 expect(r).to_contain_text('Verified corner')
 r.get_by_role('button',name='Place',exact=True).click()
 expect(p.locator('#count')).to_have_text('1 piece')
 d=pane()
 p.evaluate("localStorage.setItem('fixtureChanged','true')")
 d.get_by_role('button',name='Refresh',exact=False).click()
 pending=r.locator('li').filter(has_text='Local · Fixture/'+name)
 expect(pending).to_contain_text('Possible catalog match (unverified)')
 expect(pending).to_contain_text('Suggested category: Trenches')
 expect(pending).to_contain_text('corner (unverified catalog suggestion)')
 expect(pending).not_to_contain_text('Overall footprint')
 expect(r).not_to_contain_text('Source changed since saved')
 assert p.evaluate('reads')==2
 import_local(name)
 expect(r).to_contain_text('Source changed since saved — layout uses pinned copy')
 expect(r).to_contain_text('Catalog matches the saved copy, not the newer imported revision.')
 expect(r.locator('li')).to_have_count(2)
 p.reload()
 d=pane();r=d.locator('.toy-collection-results')
 expect(r).to_contain_text('Catalog matches the saved copy, not the newer imported revision.')
 expect(p.locator('#count')).to_have_text('1 piece')
 assert p.evaluate('reads')==0
 print('PASS: two verified aliases, late exact catalog, explicit changed revision, pinned layout across restart, no background reads')

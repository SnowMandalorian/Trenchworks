"""Renderer acceptance with a mock covering actual generated binary fixtures, not native Windows."""
import argparse
from pathlib import Path
import hashlib,csv,io,sys,threading,functools
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright,expect
from workflow import box
blobs=[box(),box(9)]
names=['Trench 90 corner.stl','Trench straight.stl']
rows=[dict(id=format(i,'064x'),name=name,relativePath='Catalogue/'+name,size=len(blobs[i]),mtimeMs=5) for i,name in enumerate(names)]
csvio=io.StringIO()
w=csv.writer(csvio)
w.writerow('asset_id,sha256,size_bytes,source_format,original_model_name,creator,category,source_url,design_family,filename'.split(','))
for i,b in enumerate([blobs[0],box(10)]):
 w.writerow([str(i),hashlib.sha256(b).hexdigest(),len(b),'STL',['Verified corner','Wrong hash straight'][i],'Fixture Artist','Trenches','https://example.invalid','Materials',names[i]])
parser=argparse.ArgumentParser()
parser.add_argument('--dist',type=Path,default=Path('dist'))
parser.add_argument('--chromium',required=True)
parser.add_argument('--out',type=Path)
args=parser.parse_args()
with ThreadingHTTPServer(('127.0.0.1',0),functools.partial(SimpleHTTPRequestHandler,directory=args.dist.resolve())) as s,sync_playwright() as pw:
 threading.Thread(target=s.serve_forever,daemon=True).start()
 b=pw.chromium.launch(executable_path=args.chromium,args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
 p=b.new_page(viewport={'width':2560,'height':1440})
 errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
 import json
 p.add_init_script('''let [items,bytes]=%s; let grant={id:'fixture',label:'Fixtures'};
 window.reads=0;window.ifsSourceFolders={list:async()=>[grant],scan:async()=>({items,complete:true,skipped:0}),choose:async()=>grant,read:async(g,f,o,n)=>{window.reads++;return Uint8Array.from(bytes[parseInt(f,16)].slice(o,o+n))},forget:async()=>{throw Error('unexpected forget')}};'''%json.dumps([rows,[list(x) for x in blobs]]))
 p.goto('http://127.0.0.1:'+str(s.server_port))
 def openpane():
  expect(p.locator('#stl')).to_be_enabled()
  p.locator('#browse-collection').click()
  d=p.get_by_role('dialog',name='Discover models')
  r=d.locator('.toy-collection-results')
  expect(r).to_contain_text('Fixtures')
  return d,r,d.get_by_role('searchbox')
 d,r,q=openpane()
 d.locator('input[type=file]').set_input_files(dict(name='catalog.csv',mimeType='text/csv',buffer=csvio.getvalue().encode()))
 expect(r.locator('li')).to_have_count(4)
 expect(r).to_contain_text('Possible catalog match (unverified)')
 assert p.evaluate('reads')==0
 optin=d.get_by_role('checkbox',name='Enable local categorizer samples for this session')
 expect(optin).not_to_be_checked()
 expect(d).to_contain_text('Cloud categorization is off')
 expect(r.get_by_role('button',name='Sample locally')).to_have_count(0)
 optin.check()
 expect(r.get_by_role('button',name='Sample locally')).to_have_count(2)
 assert p.evaluate('reads')==0
 corner=r.locator('li').filter(has_text='Local · Fixtures/Catalogue/Trench 90 corner.stl')
 corner.get_by_role('button',name='Sample locally').click()
 sample=d.get_by_label('Local model sample')
 expect(sample).to_be_visible()
 assert sample.evaluate("(canvas) => new Uint32Array(canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data.buffer).some(pixel => pixel !== 0)")
 expect(d).to_contain_text('The thumbnail is not a visual classification')
 expect(d).to_contain_text('Nothing uploaded or imported')
 assert p.evaluate('reads')==1
 expect(r.locator('li')).to_have_count(4)
 optin.uncheck()
 expect(sample).to_have_count(0)
 expect(r.get_by_role('button',name='Sample locally')).to_have_count(0)
 p.reload()
 d,r,q=openpane()
 optin=d.get_by_role('checkbox',name='Enable local categorizer samples for this session')
 expect(optin).not_to_be_checked()
 assert p.evaluate('reads')==0
 optin.check()
 assert p.evaluate('reads')==0
 corner=r.locator('li').filter(has_text='Local · Fixtures/Catalogue/Trench 90 corner.stl')
 corner.get_by_role('button',name='Sample locally').click()
 expect(d.get_by_label('Local model sample')).to_be_visible()
 expect(d).to_contain_text('Cached preview: source bytes not rechecked.')
 assert p.evaluate('reads')==0
 p.evaluate('''() => new Promise((resolve,reject)=>{
   const open=indexedDB.open('ifs-local-sample-cache-v1',1);
   open.onerror=()=>reject(open.error);
   open.onsuccess=()=>{
     const db=open.result,tx=db.transaction('samples','readwrite'),store=tx.objectStore('samples');
     tx.oncomplete=()=>{db.close();resolve()};
     tx.onerror=()=>{db.close();reject(tx.error)};
     const q=store.getAll();
     q.onsuccess=()=>{if(q.result.length!==1){reject(Error('expected one cached preview'));return}
       const row=q.result[0];row.bytes[0]^=255;store.put(row)};
   };
 })''')
 corner.get_by_role('button',name='Sample locally').click()
 expect(d).to_contain_text('Nothing uploaded or imported')
 expect(d).not_to_contain_text('Cached preview: source bytes not rechecked.')
 assert p.evaluate('reads')==1
 p.evaluate('window.reads=0')
 d.get_by_role('button',name='Clear saved local previews').click()
 expect(d).to_contain_text('Saved local previews cleared.')
 corner.get_by_role('button',name='Sample locally').click()
 expect(d).to_contain_text('Nothing uploaded or imported')
 assert p.evaluate('reads')==1
 optin.uncheck()
 p.evaluate('window.reads=0')

 q.fill('trench corner')
 expect(r).to_contain_text('Trench 90 corner.stl')
 expect(r).not_to_contain_text('Trench straight.stl')
 q.fill('A1')
 expect(r).to_contain_text('No matching models.')
 q.fill('')
 r.locator('li').filter(has_text='Local · Fixtures/Catalogue/Trench 90 corner.stl').get_by_role('button',name='Import').click()
 expect(r.locator('li')).to_have_count(3)
 expect(r).to_contain_text('Shelf')
 expect(r).not_to_contain_text('Local · Fixtures/Catalogue/Trench 90 corner.stl')
 assert p.evaluate('reads')==1
 q.fill('A1')
 expect(r.locator('li')).to_have_count(1)
 expect(r).to_contain_text('Verified corner')
 q.fill('')
 r.locator('li').filter(has_text='Local · Fixtures/Catalogue/Trench straight.stl').get_by_role('button',name='Import').click()
 expect(r).not_to_contain_text('Local · Fixtures/Catalogue/Trench straight.stl')
 expect(r).to_contain_text('Wrong hash straight')
 expect(r.locator('li').filter(has_text='Wrong hash straight')).to_contain_text('Catalog only')
 assert p.evaluate('reads')==2
 p.reload()
 expect(p.locator('#stl')).to_be_enabled()
 p.locator('#browse-collection').click()
 r=p.locator('.toy-collection-results')
 expect(r).to_contain_text('Wrong hash straight')
 expect(r.locator('li')).to_have_count(3)
 expect(p.get_by_role('checkbox',name='Enable local categorizer samples for this session')).not_to_be_checked()
 assert p.evaluate('reads')==0 and not errors,errors
 if args.out: p.screenshot(path=args.out)
 print('SMART-QA PASS: metadata-only, hash-verified folding/non-folding, role/A1, CSV retention')

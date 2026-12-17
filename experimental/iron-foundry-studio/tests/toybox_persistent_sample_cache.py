"""Synthetic persistent-preview adapter test. No STL or library is accessed."""
import argparse
import functools
import http.server
import pathlib
import subprocess
import tempfile
import threading
from playwright.sync_api import sync_playwright

args = argparse.ArgumentParser()
args.add_argument('--chromium', required=True)
config = args.parse_args()
source = pathlib.Path(__file__).resolve().parents[1] / 'toyboxPersistentSampleCache.ts'
with tempfile.TemporaryDirectory() as scratch:
    subprocess.run(['pnpm','exec','tsc',str(source),'--target','es2022','--module','es2022',
                    '--lib','ES2022,DOM','--strict','--skipLibCheck','--outDir',scratch],check=True)
    pathlib.Path(scratch,'index.html').write_text('<!doctype html>')
    handler=functools.partial(http.server.SimpleHTTPRequestHandler,directory=scratch)
    with http.server.ThreadingHTTPServer(('127.0.0.1',0),handler) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=config.chromium,headless=True,args=['--no-sandbox'])
            page=browser.new_page()
            page.add_init_script("""(() => {
                const real=Blob.prototype.arrayBuffer; window.sourceReads=0;
                Blob.prototype.arrayBuffer=function(){window.sourceReads++;return real.call(this)};
            })()""")
            page.goto(f'http://127.0.0.1:{server.server_port}')
            page.evaluate("""async () => {
                const {createPersistentSampleCache:f}=await import('/toyboxPersistentSampleCache.js');
                const c=f({name:'fixture',maxEntries:2,maxBytes:32});
                const k={grant:'grant-A',id:'same-name',size:684,mtimeMs:4,recipe:'v1'};
                const p={width:2,height:2,bytes:new Uint8Array(16).fill(42)};
                if(await c.get(k))throw Error('unexpected hit');
                if(!await c.put(k,p))throw Error('write failed');
                p.bytes.fill(21);
                if((await c.get(k)).bytes[0]!==42)throw Error('mutated input');
                for(const other of [{id:'other'},{grant:'grant-B'},{recipe:'v2'},{size:685},{mtimeMs:5}]){
                  if(await c.get({...k,...other}))throw Error('incorrect identity match');
                }
            }""")
            page.reload()
            result=page.evaluate("""async () => {
                const {createPersistentSampleCache:f}=await import('/toyboxPersistentSampleCache.js');
                const c=f({name:'fixture',maxEntries:2,maxBytes:32});
                const k={grant:'grant-A',id:'same-name',size:684,mtimeMs:4,recipe:'v1'};
                const p={width:2,height:2,bytes:new Uint8Array(16).fill(42)};
                if((await c.get(k)).bytes[0]!==42||window.sourceReads!==0)throw Error('cold hit failed');
                if(!await c.put({...k,id:'second'},p)||!await c.put({...k,id:'third'},p))throw Error('bounded writes failed');
                if(await c.get(k)||!await c.get({...k,id:'second'})||!await c.get({...k,id:'third'}))
                    throw Error('eviction did not hold entry/byte bounds');
                const db=await new Promise(resolve=>{const o=indexedDB.open('fixture');o.onsuccess=()=>resolve(o.result)});
                await new Promise((resolve,reject)=>{
                  const tx=db.transaction('samples','readwrite'), s=tx.objectStore('samples'), req=s.getAll();
                  tx.oncomplete=resolve;tx.onerror=reject;
                  req.onsuccess=()=>{for(const row of req.result){row.bytes[0]^=1;s.put(row)}};
                });
                db.close();
                if(await c.get({...k,id:'third'}))throw Error('corrupt payload accepted');
                if(!await c.clear())throw Error('clear failed');
                if(await c.get({...k,id:'second'}))throw Error('clear did not remove data');
                if(window.sourceReads!==0)throw Error('original Blob read unexpectedly');
                return 'PASS cold reload + zero original reads; grant/revision/recipe isolation; capped eviction; digest corruption miss; clear';
            }""")
            browser.close()
            print(result)

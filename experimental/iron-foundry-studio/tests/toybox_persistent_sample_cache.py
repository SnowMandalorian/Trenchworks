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
            await_pressure = """async () => {
                const {createPersistentSampleCache:f}=await import('/toyboxPersistentSampleCache.js');
                const c=f({name:'pressure',maxEntries:3,maxBytes:48});
                const other=f({name:'pressure',maxEntries:3,maxBytes:48});
                const k={grant:'grant',id:'same',size:684,mtimeMs:4,recipe:'v1'};
                const p={width:2,height:2,bytes:new Uint8Array(16).fill(42)};
                const writes=await Promise.all([c.put(k,p),other.put(k,p)]);
                if(writes.some(x=>!x))throw Error('duplicate fills failed');
                const rows=async()=>{
                  const db=await new Promise((resolve,reject)=>{
                    const q=indexedDB.open('pressure');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
                  });
                  try{return await new Promise((resolve,reject)=>{
                    const q=db.transaction('samples').objectStore('samples').getAll();
                    q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
                  })}finally{db.close()}
                };
                if((await rows()).length!==1)throw Error('duplicate key took multiple slots');
                await Promise.all(Array.from({length:12},(_,i)=>(i%2?c:other).put({...k,id:'p'+i},p)))
                  .then(v=>{if(v.some(x=>!x))throw Error('pressure write failed')});
                const after=await rows();
                if(after.length!==3||after.reduce((n,r)=>n+r.bytes.length,0)!==48)throw Error('pressure limits exceeded');
                return after.map(row=>JSON.parse(row.key)[1]);
            }"""
            survivors = page.evaluate(await_pressure)
            for _ in range(2):
                page.reload()
                page.evaluate("""async ids => {
                    const {createPersistentSampleCache:f}=await import('/toyboxPersistentSampleCache.js');
                    const c=f({name:'pressure',maxEntries:3,maxBytes:48});
                    const k={grant:'grant',size:684,mtimeMs:4,recipe:'v1'};
                    for(const id of ids) if((await c.get({...k,id}))?.bytes[0]!==42)throw Error('survivor missing');
                    if(window.sourceReads!==0)throw Error('original Blob read unexpectedly');
                }""", survivors)
            print('PASS concurrent duplicate and pressure writes across cache instances; two cold reloads')
            browser.close()
            print(result)

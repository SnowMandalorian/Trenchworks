"""Linux Chromium, built app, synthetic renderer bridge. No vendor or native proof."""
import base64
import json
import os
import struct
import tempfile
import threading
import zipfile
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from xml.etree import ElementTree as XML
from playwright.sync_api import sync_playwright, expect

def box(x, y, z, width, height):
    a=width/2
    corners=[(x+i*a,y+j*a,k) for k in (z,z+height) for i,j in ((-1,-1),(1,-1),(1,1),(-1,1))]
    ids=((0,2,1),(0,3,2),(4,5,6),(4,6,7),(0,1,5),(0,5,4),(1,2,6),(1,6,5),(2,3,7),(2,7,6),(3,0,4),(3,4,7))
    return [tuple(corners[i] for i in f) for f in ids]

def stl(faces):
    return struct.pack('<80xI', len(faces))+b''.join(struct.pack('<12x9f2x', *(v for p in f for v in p)) for f in faces)

def project(file):
    with zipfile.ZipFile(file) as z:
        assert z.testzip() is None
        config=json.loads(z.read('Metadata/project_settings.config'))
        assert config['printer_model']=='Bambu Lab A1' and config['enable_support']=='0'
        assert config['layer_height']=='0.12'
        model=XML.fromstring(z.read('3D/3dmodel.model'))
        assert len(model.findall('.//{*}component'))==2 and len(model.findall('.//{*}item'))==1
        settings=XML.fromstring(z.read('Metadata/model_settings.config'))
        assert [p.attrib['value'] for p in settings.findall('.//part/metadata[@key="name"]')]==['Miniature','Authored supports']

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

def run():
    body=box(0,0,9,8,3)
    left,right=box(0,0,1,.9,7),box(3,3,1,.9,7)
    base=box(0,0,0,10,1)
    parts=[body,left,right,base]
    model=stl(sum(parts,[]))
    def encoded(f): return base64.b64encode(stl(f)).decode()
    rows=[]
    for index,faces in enumerate(parts):
        pts=[p for t in faces for p in t]
        rows.append(dict(id=str(index+1)*64,faces=len(faces),bounds=[[f(v) for v in zip(*pts)] for f in (min,max)],preview=[v for p in pts for v in p]))
    fixtures=json.dumps(dict(rows=rows,body=encoded(body),supports=encoded(box(0,0,1,1.3,7)+box(3,3,1,1.3,7)+base),huge=encoded(box(0,0,0,270,1))))
    bridge="""const f=FIXTURES;
    const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
    const [a,b,c,d]=f.rows.map(row=>row.id);
    window.runs=[];window.setups=0;
    window.ifsAdvancedResin={
      available:async()=>true, choose:async()=>{setups++;return true},
      inspect:async(original,hash)=>{
        if(window.fail==='fused')throw Error('Cannot separate this fused model safely.');
        return {token:'mock',sourceSHA256:hash,parts:f.rows,proposal:{v:1,sourceSHA256:hash,miniature:[a],supports:[b,c],protected:[d],selected:[b,c],zoneZ:[1,8],targetDiameterMm:1.3}}
      },
      reinforce:async(token,plan)=>{
        runs.push(plan);
        if(window.fail==='slow')await new Promise(resolve=>window.finish=resolve);
        if(window.fail==='unsafe')throw Error('Unverified output. Nothing changed.');
        return {miniature:bytes(f.body),supports:bytes(window.fail==='oversize'?f.huge:f.supports),summary:{count:2,min:1.28,max:1.32}}
      },cancel:async()=>true}
    """.replace('FIXTURES',fixtures)
    dist=Path(__file__).resolve().parents[1]/'dist'
    with ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(dist))) as server, tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            browser=pw.chromium.launch(executable_path=os.environ.get('CHROME'),args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
            page=browser.new_page(viewport={'width':1280,'height':850})
            address='http://127.0.0.1:'+str(server.server_port)
            logs=[];downloads=[]
            page.on('pageerror',lambda e:logs.append(str(e)))
            page.on('download',lambda f:downloads.append(f.suggested_filename))
            loc=page.locator
            page.goto(address)
            expect(loc('#adv-open')).to_be_disabled()
            expect(loc('#resin-open')).to_have_count(0)
            expect(loc('#adv-help')).to_contain_text('unavailable')
            page.add_init_script(bridge)
            page.reload()
            source=Path(tmp)/'test.stl';source.write_bytes(model)
            loc('#stl').set_input_files(source)
            loc('.asset').filter(has_text='test.stl').get_by_role('button',name='Place on Table').click()
            expect(loc('#adv-open')).to_be_enabled()
            before=loc('#pieces').inner_text()
            loc('#adv-open').click()
            expect(loc('#adv-map')).to_be_visible()
            expect(loc('#adv-count')).to_contain_text('2 of 2')
            loc('#adv-target').press('ArrowLeft')
            expect(loc('#adv-mm')).to_contain_text('1.2 mm')
            loc('#adv-undo').click()
            expect(loc('#adv-mm')).to_contain_text('1.3 mm')
            loc('#adv-focus').click()
            expect(loc('#adv-focus')).to_have_attribute('aria-pressed','true')
            loc('#adv-focus').click()
            expect(loc('#adv-focus')).to_have_attribute('aria-pressed','false')
            canvas=loc('#adv-map')
            rect=canvas.bounding_box()
            mouse=page.mouse;x=rect['x']+rect['width']/2;y=rect['y']+rect['height']/2
            mouse.move(x,y);mouse.down();mouse.move(x+25,y,steps=3);mouse.move(x,y,steps=3);mouse.up()
            expect(loc('#adv-count')).to_contain_text('2 of 2')
            mouse.click(x,y)
            expect(loc('#adv-count')).to_contain_text('1 of 2')
            loc('#adv-undo').click()
            expect(loc('#adv-count')).to_contain_text('2 of 2')
            loc('#adv-wrong').click()
            expect(loc('#adv-run')).to_be_disabled()
            loc('#adv-reset').click()
            expect(loc('#adv-run')).to_be_enabled()
            with page.expect_download(timeout=15000) as request:
                loc('#adv-run').click()
            out=Path(tmp)/'test.3mf'
            request.value.save_as(out);project(out)
            expect(loc('#adv-measures')).to_contain_text('1.280')
            loc('#adv-compare').click()
            expect(loc('#adv-view')).to_have_text('Original')
            loc('#adv-compare').click()
            expect(loc('#adv-view')).to_have_text('Checked copy')
            with page.expect_download(timeout=15000) as pair:
                loc('#adv-pair').click()
            pair.value.save_as(Path(tmp)/'test.zip')
            with zipfile.ZipFile(Path(tmp)/'test.zip') as z:
                assert z.read('miniature.stl')==stl(body)
                assert z.read('authored-supports.stl')==stl(box(0,0,1,1.3,7)+box(3,3,1,1.3,7)+base)
            loc('#adv-revert').click()
            expect(loc('#adv-preview')).to_be_hidden()
            expect(loc('#adv-run')).to_be_enabled()
            for value,message in [('unsafe','Unverified'),('oversize','do not fit')]:
                page.evaluate('value=>window.fail=value',value)
                loc('#adv-run').click()
                expect(loc('#adv-status')).to_contain_text(message)
                expect(loc('#adv-preview')).to_be_hidden()
            page.evaluate("window.fail='slow'")
            loc('#adv-run').click()
            page.wait_for_function('typeof window.finish==="function"')
            loc('#adv-cancel').click()
            page.evaluate('window.finish()')
            expect(loc('#adv-status')).to_contain_text('Cancelled')
            loc('#adv-close').click()
            page.evaluate("window.fail='fused'")
            loc('#adv-open').click()
            expect(loc('#adv-status')).to_contain_text('fused')
            expect(loc('#adv-run')).to_be_hidden()
            page.keyboard.press('Escape')
            expect(loc('#adv-dialog')).to_be_hidden()
            assert page.evaluate('setups')==1
            assert len(downloads)==2 and source.read_bytes()==model and before==loc('#pieces').inner_text()
            assert not logs,logs
            browser.close()
            print('PASS built Studio Chromium/WebGL mocked bridge: disabled release; full STL import, role veto/undo, slider, confirmed 3MF, aligned pair, compare/revert, oversize, fused, unsafe, cancel/race and unchanged Table/source.')
        finally:
            server.shutdown()

if __name__=='__main__':run()

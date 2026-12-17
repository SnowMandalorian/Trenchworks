"""Playwright test against the built standalone entry, fixtures generated in memory."""
import argparse, hashlib, json, pathlib, struct, tempfile
from playwright.sync_api import sync_playwright, expect

def tray_control(locate, selector, section):
    # Follow the public UI path without changing state in JavaScript.
    details = locate(f'#{section}')
    if details.get_attribute('open') is None:
        locate(f'#{section} > summary').click()
    return locate(selector)


def box(x=0):
    p=[(x+u,v,w) for u,v,w in [(0,0,0),(12,0,0),(12,10,0),(0,10,0),(0,0,10),(12,0,10),(12,10,10),(0,10,10)]]
    faces=[(0,2,1),(0,3,2),(4,5,6),(4,6,7),(0,1,5),(0,5,4),(1,2,6),(1,6,5),(2,3,7),(2,7,6),(3,0,4),(3,4,7)]
    return bytes(80)+struct.pack("<I",len(faces))+b"".join(struct.pack("<12fH",0,0,0,*p[i],*p[j],*p[k],0) for i,j,k in faces)

def metadata(data):
    (n,)=struct.unpack_from("<I",data,80)
    assert len(data)==84+50*n and n
    coords=[struct.unpack_from("<3f",data,84+i*50+12+v*12) for i in range(n) for v in range(3)]
    return {"triangles":n,"min":list(map(min,zip(*coords))),"max":list(map(max,zip(*coords))),"sha256":hashlib.sha256(data).hexdigest()}

def run(url,chromium,out):
    with sync_playwright() as pw, tempfile.TemporaryDirectory() as profile:
        ctx=pw.chromium.launch_persistent_context(profile,executable_path=chromium,headless=True,accept_downloads=True,args=['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader'])
        page=ctx.pages[0]
        errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
        page.goto(url)
        expect(page.locator('#stl')).to_be_enabled()
        page.set_input_files('#stl',{'name':'Test Block.stl','mimeType':'model/stl','buffer':box()})
        expect(page.locator('#status')).to_contain_text('1 new model')
        page.get_by_role('button',name='Place on Table').click()
        expect(page.locator('#selection')).to_have_text('Test Block.stl')
        tray_control(page.locator, '#height', 'mesh-tools').fill('2')
        tray_control(page.locator, '#keep', 'mesh-tools').select_option('below')
        tray_control(page.locator, '#preview', 'mesh-tools').click()
        expect(page.locator('#status')).to_contain_text('Preview ready',timeout=30_000)
        expect(page.locator('#pieces')).to_contain_text('Test Block.stl')
        page.screenshot(path=str(out/'preview.png'))
        with page.expect_download() as d: page.locator('#export').click()
        geometry=metadata(pathlib.Path(d.value.path()).read_bytes())
        assert geometry['min']==[0,0,0] and geometry['max']==[12,10,2],geometry
        page.locator('#apply').click()
        expect(page.locator('#pieces')).to_contain_text('Test Block-cut.stl')
        page.locator('#undo').click()
        expect(page.locator('#pieces')).to_contain_text('1. Test Block.stl')
        page.locator('#redo').click()
        expect(page.locator('#pieces')).to_contain_text('Test Block-cut.stl')
        expect(page.locator('#save')).to_contain_text('Saved')
        page.reload()
        expect(page.locator('#pieces')).to_contain_text('Test Block-cut.stl')
        expect(page.locator('.asset')).to_have_count(2)
        page.set_input_files('#stl',{'name':'broken.stl','mimeType':'model/stl','buffer':box()[:-22]})
        expect(page.locator('#status')).to_contain_text('table is unchanged')
        expect(page.locator('.asset')).to_have_count(2)
        page.set_input_files('#stl',{'name':'Second Block.stl','mimeType':'model/stl','buffer':box(2)})
        expect(page.locator('#status')).to_contain_text('1 new model')
        page.locator('.asset').filter(has_text='Second Block.stl').get_by_role('button',name='Place on Table').click()
        if page.locator('#exact-placement').get_attribute('open') is None:
            page.locator('#exact-placement > summary').click()
        page.locator('#x').fill('2');page.locator('#x').press('Tab')
        tray_control(page.locator, '#kind', 'mesh-tools').select_option('join')
        tray_control(page.locator, '#preview', 'mesh-tools').click()
        expect(page.locator('#status')).to_contain_text('Preview ready',timeout=30_000)
        page.locator('#apply').click()
        expect(page.locator('#pieces button')).to_have_count(1)
        page.locator('#undo').click()
        expect(page.locator('#pieces button')).to_have_count(2)
        assert not errors,errors
        print(json.dumps({"cut":geometry,"confirmed":["original still on shelf","preview not applied before confirmation","apply/undo/redo","reload recovery","malformed STL refused","overlap join preview and apply","join undo restored both inputs"],"errors":errors}, indent=2))
        ctx.close()

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--url',default='http://127.0.0.1:4281')
    p.add_argument('--chromium',required=True)
    p.add_argument('--out',type=pathlib.Path,required=True)
    a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True);run(a.url,a.chromium,a.out)

"""End-to-end surface placement against the built standalone Studio."""
import argparse
import struct
from playwright.sync_api import expect, sync_playwright
from workflow import box
from offline_renderer import ORIGIN, files

def fixture(sx=1, sy=1, sz=1, z=0):
    b=bytearray(box())
    for i in range(12):
        for j in range(3):
            at=84+50*i+12+12*j
            x,y,h=struct.unpack_from('<fff',b,at)
            struct.pack_into('<fff',b,at,x*sx,y*sy,h*sz+z)
    return bytes(b)

def run(url, chromium):
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=chromium,headless=True,
            args=['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader'])
        page=browser.new_page(viewport={'width':1440,'height':900})
        errors=[]
        if not url:
            entries=files(None)
            def serve(route):
                info=entries.get(route.request.url)
                if route.request.method != 'GET' or not info:
                    route.abort()
                else:
                    route.fulfill(status=200,**info)
            page.route('**/*',serve)
            url=ORIGIN+'index.html'
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.goto(url)
        expect(page.locator('#stl')).to_be_enabled()
        def add(name, data):
            page.set_input_files('#stl',{'name':name,'mimeType':'model/stl','buffer': data})
            expect(page.locator('.asset').filter(has_text=name)).to_have_count(1)
            return page.locator('.asset').filter(has_text=name)
        base=add('Wide Base.stl',fixture(8,8,.4))
        base.get_by_role('button',name='Place on Table').click()
        piece=add('Offset Small Piece.stl',fixture(1,1,1,-3))
        canvas=page.locator('#table canvas')
        rect=canvas.bounding_box()
        target={'x':rect['width']/2,'y':rect['height']/2-8}
        piece.drag_to(canvas,target_position=target)
        expect(page.locator('#pieces button')).to_have_count(2)
        expect(page.locator('#selection')).to_have_text('Offset Small Piece.stl')
        assert abs(float(page.locator('#z').input_value())-7)<.001, page.locator('#z').input_value()
        page.locator('#undo').click()
        expect(page.locator('#pieces button')).to_have_count(1)
        page.locator('#redo').click()
        expect(page.locator('#pieces button')).to_have_count(2)
        page.locator('#pieces button').last.click()
        assert abs(float(page.locator('#z').input_value())-7)<.001
        expect(page.locator('#save')).to_have_text('Saved on this device')
        page.reload()
        expect(page.locator('#pieces button')).to_have_count(2)
        page.locator('#pieces button').last.click()
        assert abs(float(page.locator('#z').input_value())-7)<.001
        # Camera changes must not modify placement or produce an Undo entry.
        first=canvas.screenshot()
        page.locator('#flip-view').click()
        page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
        under=canvas.screenshot()
        assert under != first, 'The underside view did not change the image.'
        assert abs(float(page.locator('#z').input_value())-7)<.001
        page.locator('#flip-view').click()
        page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
        assert canvas.screenshot() == first, 'Returning above changed the fitted view.'
        assert not errors, errors
        print('4 mm support, 3 mm original offset, drop Z=7, one-step undo, redo, reload, and flipping the camera without touching placement passed.')
        browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--url',help='Omit to serve the exact dist offline via Playwright routes.')
    parser.add_argument('--chromium',required=True)
    args=parser.parse_args()
    run(args.url,args.chromium)

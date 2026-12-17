"""Private exact-asset workflow. Supply TERRAIN_DIR, CHROMIUM_PATH and REPORT_DIR outside Git."""
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from workflow import tray_control
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
import os, time, hashlib, threading, json, psutil

src,out=map(lambda k: Path(os.environ[k]),('TERRAIN_DIR','REPORT_DIR'))
out.mkdir(parents=True,exist_ok=True)
files=[src/'02 - Lookout.stl',src/'04 - Dugout.stl']
def hashes():
    return [hashlib.sha256(f.read_bytes()).hexdigest() for f in files]
initial=hashes()
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory='dist'))
threading.Thread(target=server.serve_forever,daemon=True).start()
stats={'inputs':initial,'peakMiB':0}
def peak():
    while True:
        try:
            mb=sum(p.memory_info().rss for p in psutil.Process().children(recursive=True))/2**20
            stats['peakMiB']=max(stats['peakMiB'],round(mb,1))
        except psutil.Error:
            pass
        time.sleep(.2)
threading.Thread(target=peak,daemon=True).start()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
    page=browser.new_page(viewport={'width':1600,'height':980},accept_downloads=True)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('console',lambda m:print(m.text[:280],flush=True) if m.type in ('warning','error') else None)
    page.goto('http://127.0.0.1:'+str(server.server_port))
    loc=page.locator
    def click(id):
        section = 'mesh-tools' if id == 'preview' else 'fit-tools' if id in {'check-fit', 'match', 'cycle', 'hide-fit', 'accept', 'group', 'ungroup'} else None
        (tray_control(loc, '#'+id, section) if section else loc('#'+id)).click()
    def value(id,v):
        tray_control(loc, '#'+id, 'exact-placement').fill(str(v))
        loc('#'+id).press('Tab')
    def shot(name):
        page.wait_for_timeout(400)
        page.screenshot(path=str(out/(name+'.png')))
    def job(kind,tag,embed=False):
        tray_control(loc, '#kind', 'mesh-tools').select_option(kind)
        if embed:tray_control(loc, '#embed', 'mesh-tools').check()
        start=time.perf_counter()
        click('preview')
        expect(loc('#cancel')).to_be_hidden(timeout=125000)
        msg=loc('#status').inner_text()
        print(tag,msg,flush=True)
        stats[tag]=[round(time.perf_counter()-start,3),msg]
        return msg
    def save(id,name):
        with page.expect_download() as dl:click(id)
        dl.value.save_as(out/name)
    expect(loc('#stl')).to_be_enabled()
    page.set_input_files('#stl',files)
    expect(loc('#status')).to_contain_text('2 new',timeout=30000)
    for i,(x,y) in enumerate([(0,0),(139,12)]):
        loc('.asset').filter(has_text=files[i].name).get_by_role('button',name='Place on Table').click()
        value('x',x)
        value('y',y)
    click('fit')
    expect(loc('#fit-info')).to_contain_text('overlap',timeout=15000)
    shot('before')
    click('check-fit')
    expect(loc('#fit-info')).to_contain_text('Surfaces cross',timeout=20000)
    click('match')
    expect(loc('#fit-banner')).to_contain_text('of 4')
    shot('preview')
    click('cycle')
    click('hide-fit')
    expect(loc('#x')).to_have_value('139')
    click('match')
    click('accept')
    expect(loc('#x')).to_have_value('150')
    expect(loc('#y')).to_have_value('0')
    expect(loc('#fit-info')).to_contain_text('Touching')
    click('fit')
    shot('after')
    click('check-fit')
    expect(loc('#fit-info')).to_contain_text('Touching',timeout=20000)
    value('x',142)
    page.mouse.move(962,498)
    page.evaluate("""() => {
        window.dragTimes=[]
        const c=document.querySelector('#table canvas')
        let start
        c.addEventListener('pointermove',()=>start=performance.now(),true)
        c.addEventListener('pointermove',()=>window.dragTimes.push(performance.now()-start))
    }""")
    page.mouse.down()
    page.mouse.move(974,503,steps=32)
    times=sorted(page.evaluate('window.dragTimes'))
    stats['pointerHandlerMs']={'n':len(times),'p50':times[len(times)//2],'p95':times[int(.95*len(times))]}
    expect(loc('#fit-banner')).to_contain_text('release to snap')
    shot('drag')
    page.mouse.up()
    expect(loc('#x')).to_have_value('150')
    expect(loc('#y')).to_have_value('0')
    click('group')
    click('turn')
    click('duplicate')
    expect(loc('#pieces button')).to_have_count(4)
    click('undo')
    click('undo')
    expect(loc('#save')).to_contain_text('Saved')
    page.reload()
    expect(loc('#pieces button')).to_have_count(2)
    loc('#pieces button').nth(1).click()
    expect(loc('#fit-info')).to_contain_text('Grouped')
    click('ungroup')
    expect(loc('#fit-info')).to_contain_text('Touching',timeout=15000)
    assert 'Crossing' in job('join','unrepaired',True)
    tray_control(loc, '#kind', 'mesh-tools').select_option('mend')
    click('preview')
    click('cancel')
    expect(loc('#status')).to_contain_text('cancelled')
    for i,name in enumerate(['Lookout','Dugout']):
        loc('#pieces button').nth(i).click()
        assert 'Preview ready' in job('mend',name)
        shot('repair-'+name)
        save('export',name+'-fixed.stl')
        click('apply')
        expect(loc('#status')).to_contain_text('Replaced')
    expect(loc('#fit-info')).to_contain_text('Touching',timeout=15000)
    assert 'Preview ready' in job('join','fusion',True)
    shot('joined')
    save('oversize','joined.stl')
    click('apply')
    expect(loc('#pieces button')).to_have_count(1)
    assert 'Preview ready' in job('export','reopenJoined')
    click('export')
    expect(loc('#status')).to_contain_text('256 mm')
    click('dismiss')
    click('undo')
    expect(loc('#pieces button')).to_have_count(2)
    page.set_input_files('#stl',out/'joined.stl')
    expect(loc('#status')).to_contain_text('Updated 1 display preview',timeout=30000)
    expect(loc('.asset')).to_have_count(5)
    assert hashes()==initial and not errors,errors
    stats['output']=hashlib.sha256((out/'joined.stl').read_bytes()).hexdigest()
    (out/'workflow.json').write_text(json.dumps(stats,indent=2))
    browser.close()
server.shutdown()

"""Developer-only packaged Studio acceptance. No real assets. No shipped test bridge.
Windows: run only in the disposable, fresh, branch-scoped hosted Actions runner.
Linux: pass official Linux Electron + Windows archive to rehearse the packaged entry.
"""
from collections import Counter
from contextlib import contextmanager
from hashlib import sha256
from pathlib import Path
import json, math, os, socket, struct, subprocess, sys, tempfile, time, urllib.request, zipfile

from playwright.sync_api import sync_playwright, expect
from workflow import box, metadata

BASE = 'Iron Foundry Studio/'
APP = BASE + 'resources/app/'
URL = 'ifs://studio/index.html'


def require(ok, why):
    if not ok:
        raise RuntimeError(why)


def inventory(archive, exe):
    """Canonical receipt: UTF-8 paths, sorted by code point, NUL, raw SHA-256."""
    whole = sha256()
    payload = sha256()
    with archive.open('rb') as f:
        for chunk in iter(lambda: f.read(1048576), b''):
            whole.update(chunk)
    with zipfile.ZipFile(archive) as z:
        paths = sorted(p for p in z.namelist() if not p.endswith('/'))
        require(len(set(paths)) == len(paths), 'Duplicate names in ZIP')
        if exe:
            files = sorted(BASE + p.relative_to(exe.parent).as_posix() for p in exe.parent.rglob('*') if p.is_file())
            require(files == paths, 'Unexpected or missing extracted file')
        for p in paths:
            require(p.startswith(BASE) and '..' not in Path(p).parts, 'Unexpected ZIP path')
            h = sha256()
            with z.open(p) as f:
                for chunk in iter(lambda: f.read(1048576), b''):
                    h.update(chunk)
            if exe:
                local = sha256()
                with (exe.parent.parent / p).open('rb') as f:
                    for chunk in iter(lambda: f.read(1048576), b''):
                        local.update(chunk)
                require(h.digest() == local.digest(), 'Extraction changed ' + p)
            payload.update(p.encode('utf-8') + b'\0' + h.digest())
            if p.startswith(APP):
                print('APP', p, h.hexdigest())
    print('RECEIPT', json.dumps(dict(zip=whole.hexdigest(), payload=payload.hexdigest(),
          files=len(paths), bytes=archive.stat().st_size, extracted=bool(exe))), flush=True)


def geometry(data, height):
    info = metadata(data)
    require(info['min'] == [0, 0, 0] and info['max'] == [12, 10, height], 'Wrong bounds')
    n = info['triangles']
    require(1 <= n <= 1000 and len(data) == 84 + 50*n, 'Wrong STL count')
    edges, volume = Counter(), 0.
    for i in range(n):
        a,b,c = [struct.unpack_from('<3f', data, 96 + 50*i + 12*j) for j in range(3)]
        require(all(math.isfinite(x) for v in (a,b,c) for x in v), 'Nonfinite vertex')
        def cross(u,v):
            return tuple(u[j-2]*v[j-1] - u[j-1]*v[j-2] for j in range(3))
        require(any(cross([x-y for x,y in zip(b,a)], [x-y for x,y in zip(c,a)])), 'Zero area')
        edges.update([(a,b),(b,c),(c,a)])
        volume += sum(x*y for x,y in zip(a,cross(b,c))) / 6
    require(all(k == 1 and edges[b,a] == 1 for (a,b),k in edges.items()), 'Missing or repeated opposite edges')
    require(abs(volume - 120*height) < 1e-5, 'Wrong oriented volume')
    print('STL', json.dumps({**info,'mm3':round(volume,5),'bytes':len(data)}), flush=True)
    return info['sha256']


@contextmanager
def launch(pw, command, env, root):
    # Explicit local-only debugging on the ephemeral test VM, never a change to the application.
    with socket.socket() as s:
        s.bind(('127.0.0.1',0))
        port = s.getsockname()[1]
    endpoint = f'http://127.0.0.1:{port}'
    args = ['--remote-debugging-address=127.0.0.1', f'--remote-debugging-port={port}']
    p = subprocess.Popen(command[:1]+args+command[1:], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(200):
            require(p.poll() is None, 'App exited before ready')
            try:
                with urllib.request.urlopen(endpoint+'/json', timeout=1) as resp:
                    if any(x.get('url') == URL for x in json.load(resp)):
                        break
            except OSError:
                pass
            time.sleep(.1)
        else:
            raise RuntimeError('No local packaged renderer found')
        browser = pw.chromium.connect_over_cdp(endpoint,timeout=15000,is_local=True)
        pages = [page for c in browser.contexts for page in c.pages if page.url == URL]
        require(len(pages)==1,'Expected single Studio page')
        q = pages[0]
        errors = []
        q.on('pageerror', lambda e:errors.append(str(e)))
        q.on('request', lambda r:errors.append('remote request') if r.url.startswith(('http:', 'https:')) else None)
        q.set_default_timeout(20000)
        expect(q.locator('#stl')).to_be_enabled(timeout=20000)
        if sys.platform=='linux':
            q.set_viewport_size({'width':1440,'height':900})  # headless Ozone reports 0x0
        expect(q.locator('#table canvas')).to_be_visible()
        print('TABLE',q.locator('#table canvas').bounding_box(),flush=True)
        require(q.evaluate("isSecureContext && !!crypto.subtle && typeof require === 'undefined' && !!document.querySelector('#table canvas').getContext('webgl2')"), 'Secure WebGL2 renderer unavailable')
        q.context.set_offline(True)
        print('OPEN', q.title(), 'offline renderer', q.evaluate('navigator.userAgent'),flush=True)
        yield q
        require(not errors, str(errors))
        q.close()
        require(p.wait(timeout=15) == 0,'Unclean process exit')
    finally:
        if p.poll() is None:
            p.kill()
            p.wait(timeout=5)


def download(q, folder, height):
    folder.mkdir()
    # Use Chromium's test destination instead of the native chooser; inspect actual saved bytes.
    session = q.context.browser.new_browser_cdp_session()
    session.send('Browser.setDownloadBehavior', {'behavior':'allow','downloadPath':str(folder),'eventsEnabled':True})
    q.locator('#export').click()
    for _ in range(120):
        paths = list(folder.glob('*.stl'))
        if len(paths)==1 and paths[0].stat().st_size>84:
            session.detach()
            return geometry(paths[0].read_bytes(), height)
        time.sleep(.1)
    raise RuntimeError('STL not written to test download directory')


def prepare(q, action, z=None):
    q.locator('#kind').select_option(action)
    if z is not None:
        q.locator('#height').fill(str(z))
        q.locator('#keep').select_option('below')
    q.locator('#preview').click()


def exercise(pw, command, env, root):
    raw = box()
    print('SYNTHETIC source', sha256(raw).hexdigest(), flush=True)
    with launch(pw, command, env, root) as q:
        expect(q.locator('#assets article')).to_have_count(0)
        q.set_input_files('#stl', {'name':'Test Block.stl','mimeType':'model/stl','buffer':raw})
        q.get_by_role('button', name='Place on Table').click()
        expect(q.locator('#selection')).to_have_text('Test Block.stl')
        prepare(q, 'cut', 2)
        expect(q.locator('#status')).to_contain_text('Preview ready',timeout=30000)
        expect(q.locator('#pieces')).to_contain_text('Test Block.stl')
        print('PREVIEW unchanged, 2 mm',flush=True)
        result = download(q, root/'cut', 2)
        q.locator('#apply').click()
        expect(q.locator('#pieces')).to_contain_text('Test Block-cut.stl')
        q.locator('#undo').click()
        expect(q.locator('#pieces')).to_contain_text('Test Block.stl')
        q.locator('#redo').click()
        expect(q.locator('#pieces')).to_contain_text('Test Block-cut.stl')
        expect(q.locator('#save')).to_contain_text('Saved')
        print('SAVED replace, undo, redo; cut SHA',result,flush=True)
    with launch(pw, command, env, root) as q:
        expect(q.locator('#pieces button')).to_have_count(1)
        q.locator('#pieces button').click()
        expect(q.locator('#selection')).to_have_text('Test Block-cut.stl')
        expect(q.locator('#assets article')).to_have_count(2)
        prepare(q, 'cut', 12)
        expect(q.locator('#status')).to_contain_text('unchanged',timeout=30000)
        expect(q.locator('#result')).to_be_hidden()
        print('REFUSAL',q.locator('#status').inner_text(),flush=True)
        q.set_input_files('#stl', {'name':'broken.stl','mimeType':'model/stl','buffer':raw[:-22]})
        expect(q.locator('#status')).to_contain_text('table is unchanged')
        expect(q.locator('#pieces')).to_contain_text('Test Block-cut.stl')
        expect(q.locator('#assets article')).to_have_count(2)
        prepare(q, 'export')
        expect(q.locator('#status')).to_contain_text('Preview ready',timeout=30000)
        expect(q.locator('#apply')).to_be_hidden()
        download(q, root/'reopen', 2)
    print('PASS: two process launches, offline UI, WebGL2, cut, saved bytes, replace, undo, redo, reopen, refusals and checked re-export',flush=True)


def movement(q, canvas, piece):
    """Move the same piece to bare ground and back; Alt overrides contact."""
    rect=canvas.bounding_box()
    # Orthographic camera fitted to a 96x80x4 support; click the offset piece's top,
    # then move far enough in Y to miss that support by a wide margin.
    span=min(rect['width'],rect['height'])
    x=rect['x'] + rect['width']/2
    target=rect['y'] + rect['height']/2-8
    top=target-.0595*span
    bare=top+.35*span
    def drag(start,end,expected_z,alt=False):
        if alt: q.keyboard.down('Alt')
        try:
            q.mouse.move(x,start)
            q.mouse.down()
            q.mouse.move(x,end,steps=4)
            q.mouse.up()
        finally:
            if alt: q.keyboard.up('Alt')
        expect(q.locator('#selection')).to_have_text(piece)
        expect(q.locator('#pieces button')).to_have_count(2)
        actual=float(q.locator('#z').input_value())
        require(abs(actual-expected_z)<.001, f'After drag: Z={actual}; expected {expected_z}')
    drag(top,bare,3)
    drag(bare+.024*span,top+.024*span,7)
    drag(top,bare,7,alt=True)
    q.locator('#undo').click()
    expect(q.locator('#pieces button')).to_have_count(2)
    require(abs(float(q.locator('#z').input_value()) - 7)<.001, 'Undo changed height')
    print('PASS: pointer move from support to floor and back, Alt retained height and undo kept both pieces',flush=True)


def work_surface(q,canvas):
    """The workbench changes the background, not the geometry or the undo stack."""
    surface=q.locator('#work-surface')
    expect(surface).to_have_value('wood')
    def image():
        q.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")
        return canvas.screenshot()
    views=set()
    for variant in ('wood','wood-grid','grid'):
        surface.select_option(variant)
        views.add(sha256(image()).hexdigest())
    require(len(views)==3,'Expected three distinct workbench renders')
    surface.select_option('wood')
    expect(q.locator('#undo')).to_be_disabled()
    print('PASS: three distinct workbench renders, no undo entry',flush=True)


def layouts(q, base, piece):
    """Checkpoint a real two-placement layout; reset/reopen via visible UI only."""
    name='Raised piece'
    def button(value):
        return q.get_by_role('button', name=value,exact=True)
    q.locator('#pieces button').filter(has_text=piece).press('F2')
    entry=q.get_by_role('textbox',name='Piece name')
    entry.fill(name)
    entry.press('Enter')
    expect(q.locator('#selection')).to_have_text(name)
    search=q.locator('.scene-filter')
    search.fill('raised')
    expect(q.locator('#pieces button:visible')).to_have_count(1)
    search.press('Escape')
    expect(q.locator('#pieces button:visible')).to_have_count(2)
    expect(q.locator('#save')).to_contain_text('Saved')
    q.locator('#projects').click()
    title='Surface study 01'
    q.locator('#project-name').fill(title)
    button('Save version').click()
    expect(q.locator('#project-shelf .ps-notice')).to_contain_text('Saved')
    button('New table…').click()
    button('Start empty').click()
    expect(q.locator('#pieces button')).to_have_count(0)
    expect(q.locator('#save')).to_contain_text('Saved')
    q.reload()
    expect(q.locator('#stl')).to_be_enabled(timeout=20000)
    expect(q.locator('#pieces button')).to_have_count(0)
    q.locator('#projects').click()
    cards=q.locator('#project-shelf .ps-card')
    expect(cards.first).to_contain_text('Automatic backup')
    cards.filter(has_text=title).click()
    button('Open this layout').click()
    expect(q.locator('#pieces button')).to_have_count(2)
    expect(q.locator('#save')).to_contain_text('Saved')
    q.locator('#undo').click()
    expect(q.locator('#pieces button')).to_have_count(0)
    q.locator('#redo').click()
    expect(q.locator('#pieces button')).to_have_count(2)
    expect(q.locator('#pieces')).to_contain_text(base)
    restored=q.locator('#pieces button').filter(has_text=name)
    expect(restored).to_contain_text(piece)
    restored.click()
    require(abs(float(q.locator('#z').input_value())-7)<.001,'Layout lost the elevated pose')
    expect(q.locator('#save')).to_contain_text('Saved')
    print('PASS: named piece and filter, named local version, fresh table and auto-backup, reload, open, undo/redo, original filename and supported pose retained',flush=True)


def measured_proxy(q,digest):
    # Read only metadata for the synthetic fixture, never its 55 MiB original.
    view=q.evaluate("""async hash=>{
        const read=r=>new Promise((ok,fail)=>{
            r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)
        })
        const db=await read(indexedDB.open('iron-foundry-standalone'));
        try {
            const row=await read(db.transaction('shelf','readonly').objectStore('shelf').get(hash))
            return {hash:row.hash, source:row.triangles, display:row.preview.length/9, bytes:row.byteLength}
        } finally { db.close() }
    }""",digest)
    require(view['hash']==digest and view['source']==1108992 and view['bytes']==55449684,'Dense source changed')
    require(0 < view['display'] <= 120000,'Dense preview exceeds its bounded display budget')
    print('DENSE PROXY',json.dumps(view),flush=True)


def placement_check(pw, command, env, root):
    """Use the real Shelf drag and three independent views of one persisted pose."""
    from surface_placement import fixture
    base, piece = 'Wide Base.stl', 'Offset Small Piece.stl'

    def pose(q,name,z):
        q.locator('#pieces button').filter(has_text=name).click()
        expect(q.locator('#selection')).to_have_text(name)
        actual = float(q.locator('#z').input_value())
        require(abs(actual-z) < .001, f'{name} Z={actual}; expected {z}')

    def add(q,name,data):
        q.set_input_files('#stl',{'name':name,'mimeType':'model/stl','buffer':data})
        card=q.locator('#assets article').filter(has_text=name)
        expect(card).to_have_count(1)
        return card

    with launch(pw,command,env,root) as q:
        # Only this workflow's disposable profile, after exercise().
        expect(q.locator('#pieces button')).to_have_count(1)
        q.locator('#pieces button').filter(has_text='Test Block-cut.stl').click()
        q.locator('#remove').click()
        expect(q.locator('#pieces button')).to_have_count(0)
        add(q,base,fixture(8,8,.4)).get_by_role('button',name='Place on Table').click()
        pose(q,base,0)
        card=add(q,piece,fixture(1,1,1,-3))
        canvas=q.locator('#table canvas')
        rect=canvas.bounding_box()
        card.drag_to(canvas,target_position={'x':rect['width']/2,'y':rect['height']/2-8})
        expect(q.locator('#pieces button')).to_have_count(2)
        expect(q.locator('#selection')).to_have_text(piece)
        pose(q,piece,7)
        q.locator('#undo').click()
        expect(q.locator('#pieces button')).to_have_count(1)
        pose(q,base,0)
        q.locator('#redo').click()
        expect(q.locator('#pieces button')).to_have_count(2)
        pose(q,piece,7)
        expect(q.locator('#save')).to_contain_text('Saved')
        movement(q,canvas,piece)
        expect(q.locator('#save')).to_contain_text('Saved')
        print('DROP: original min Z -3 + placement 7 = support 4 mm, separate pieces and single undo/redo',flush=True)
    with launch(pw,command,env,root) as q:
        expect(q.locator('#pieces button')).to_have_count(2)
        pose(q,base,0)
        pose(q,piece,7)
        canvas=q.locator('#table canvas')
        def image():
            q.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")
            return canvas.screenshot()
        above=image()
        q.locator('#flip-view').click()
        require(image()!=above,'Under view did not change')
        q.locator('#flip-view').click()
        require(image()==above,'Above view did not return to the same image')
        pose(q,piece,7)
        expect(q.locator('#undo')).to_be_disabled()
        work_surface(q,canvas)
        layouts(q,base,piece)
    print('PASS: surface placement persists across process restart; under and above views preserve the pose and history',flush=True)


def dense_check(pw, command, env, root):
    """Separate synthetic exercise. No art or physical print claim."""
    from dense_tray import cube, WARNING

    def grab(page, label):
        folder = root / label
        folder.mkdir()
        session = page.context.browser.new_browser_cdp_session()
        session.send('Browser.setDownloadBehavior', {'behavior':'allow','downloadPath':str(folder),'eventsEnabled':True})
        page.locator('#dense-download').click()
        for _ in range(250):
            files = list(folder.glob('*.stl'))
            if len(files)==1 and files[0].stat().st_size>84:
                data = files[0].read_bytes()
                n, = struct.unpack_from('<I', data,80)
                if len(data) == 84 + 50*n:
                    session.detach()
                    require(0 < n < 12*304*304, 'Invalid working copy facet count')
                    return data
            time.sleep(.1)
        raise RuntimeError('No complete dense STL saved')

    def check(data):
        # The six faces of this synthetic axis-aligned cuboid are known in advance.
        extent = (304., 304., 24.5)
        area = Counter()
        for rec in struct.iter_unpack('<12fH', memoryview(data)[84:]):
            a,b,c = rec[3:6],rec[6:9],rec[9:12]
            require(all(0 <= v[i] <= extent[i] for i in range(3) for v in (a,b,c)), 'Out of range')
            planes = [i for i in range(3) if a[i]==b[i]==c[i] and a[i] in (0.,extent[i])]
            require(len(planes)==1,'Invalid surface')
            i, = planes
            j,k = (i+1)%3, (i+2)%3
            twice = (b[j]-a[j])*(c[k]-a[k]) - (b[k]-a[k])*(c[j]-a[j])
            require((twice if a[i] else -twice)>0,'Bad winding or flat face')
            area[i,a[i]] += abs(twice)/2
        for i in range(3):
            for side in (0., extent[i]):
                require(area[i,side]==extent[i-1]*extent[i-2], 'Incomplete synthetic side')
        print('DENSE OUTPUT',json.dumps(dict(facets=(len(data)-84)//50,bytes=len(data),
              cap_mm2=area[2,24.5],sha256=sha256(data).hexdigest())),flush=True)

    def expect_tray(q):
        expect(q.locator('#dense-copy strong')).to_be_visible(timeout=150000)
        expect(q.locator('#dense-copy strong')).to_have_text(WARNING)
        expect(q.locator('#pieces')).to_contain_text(source.name)
        for selector in ('#result','#apply','#export'):
            expect(q.locator(selector)).to_be_hidden()

    source = root/'Dense control.stl'
    cube(source)
    digest = sha256(source.read_bytes()).hexdigest()
    print('DENSE SYNTHETIC', source.stat().st_size, 'bytes, 1108992 faces', digest,flush=True)
    with launch(pw, command, env, root) as q:
        q.set_input_files('#stl', str(source))
        expect(q.locator('#status')).to_contain_text('1 new model',timeout=60000)
        measured_proxy(q,digest)
        q.locator('#assets article').filter(has_text=source.name).get_by_role('button',name='Place on Table').click()
        expect(q.locator('#selection')).to_have_text(source.name)
        expect(q.locator('#save')).to_contain_text('Saved')
        prepare(q, 'cut', 24.5)
        expect(q.locator('#undo')).to_be_disabled()
        q.locator('#cancel').click()
        expect(q.locator('#last-cancel')).to_contain_text('cancelled')
        expect(q.locator('#dense-copy')).to_be_hidden()
        q.locator('#preview').click()
        expect_tray(q)
        output = grab(q, 'dense')
        check(output)
    with launch(pw, command, env, root) as q:
        expect_tray(q)
        require(grab(q,'dense-reopen')==output,'Reopened working copy differs')
        require(sha256(source.read_bytes()).hexdigest()==digest,'Original synthetic input changed')
        expect(q.locator('#last-cancel')).to_contain_text('cancelled')
    print('PASS: dense cancel, retry, working-only Tray, saved file, persistent warning, reopened identical bytes',flush=True)


def main():
    exe, archive = map(lambda p:Path(p).resolve(),sys.argv[1:3])
    windows = sys.platform=='win32'
    env = dict(os.environ)
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        root = Path(tmp)
        if windows:
            require(env.get('GITHUB_ACTIONS')=='true' and env.get('GITHUB_REF')=='refs/heads/eva/ifs-ferrari-win-studio'
                    and exe.is_relative_to(Path(env['RUNNER_TEMP']).resolve()) and exe.name=='Iron Foundry Studio.exe',
                    'Disposable Actions runner only')
            command = [str(exe)]
        else:
            require(sys.platform=='linux','Expected Linux rehearsal or Windows runner')
            print('LINUX REHEARSAL ONLY, not a Windows test')
            with zipfile.ZipFile(archive) as z:
                z.extractall(root, [p for p in z.namelist() if p.startswith(APP)])
            env.update(XDG_CONFIG_HOME=tmp, XDG_CACHE_HOME=tmp)
            command = [str(exe),'--ozone-platform=headless','--use-angle=swiftshader',str(root/APP/'main.cjs')]
        if windows or not env.get('IFS_FAST_LINUX'):
            inventory(archive, exe if windows else None)
        config = Path(env['APPDATA'] if windows else env['XDG_CONFIG_HOME'])
        old = config/'IronFoundryStudio-Standalone-v1'
        new = config/'IronFoundryStudio-Ferrari-v1'
        require(not old.exists() and not new.exists(), 'Fresh disposable profile required')
        exercise(pw, command, env, root)
        placement_check(pw, command, env, root)
        dense_check(pw, command, env, root)
        require(new.is_dir() and not old.exists(), 'Did not isolate preview workspace')
        print('PASS: isolated preview data profile, absent legacy workspace',flush=True)


if __name__=='__main__':
    main()

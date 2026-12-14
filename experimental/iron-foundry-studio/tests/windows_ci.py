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
        browser = pw.chromium.connect_over_cdp(endpoint,timeout=15000)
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


def main():
    exe, archive = map(lambda p:Path(p).resolve(),sys.argv[1:3])
    windows = sys.platform=='win32'
    env = dict(os.environ)
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        root = Path(tmp)
        if windows:
            require(env.get('GITHUB_ACTIONS')=='true' and env.get('GITHUB_REF')=='refs/heads/eva/ifs-windows-verify'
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
        exercise(pw, command, env, root)


if __name__=='__main__':
    main()

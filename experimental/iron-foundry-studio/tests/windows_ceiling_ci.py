"""Disposable Windows-only ceiling probe. Uses the previous synthetic smoke's disposable workspace.
No artist geometry, app edits, print qualification or owner machine.
"""
from collections import Counter
from hashlib import sha256
import json, os, struct, sys, tempfile, time
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from windows_ci import launch, prepare, require
from dense_tray import cube, WARNING

SIZE = 645
HEIGHT = 24.5
COUNT = 12*SIZE*SIZE


def kept(path):
    """Byte-exact digest of every wholly retained source record, in original order."""
    h = sha256()
    n = 0
    z = struct.Struct('<20xf8xf8xf2x')
    with path.open('rb') as f:
        f.seek(84)
        while chunk := f.read(50*32768):
            for i, xyz in enumerate(z.iter_unpack(chunk)):
                if max(xyz) < HEIGHT:
                    n += 1
                    h.update(chunk[50*i:50*i+50])
    require(n == 2*SIZE*SIZE + 8*SIZE*int(HEIGHT), 'Unexpected retained record count')
    return n,h.hexdigest()


def inspect(path, original):
    """Independent fixture-specific area, half-unit lattice, winding and edge-pairing check."""
    extent = (SIZE, SIZE, HEIGHT)
    area = Counter()
    edges = {}
    with path.open('rb') as f:
        count, = struct.unpack_from('<I',f.read(84),80)
        require(0 < count < COUNT and path.stat().st_size == 84 + 50*count,'Invalid STL size')
        while chunk := f.read(50*32768):
            for rec in struct.iter_unpack('<12fH',chunk):
                a,b,c = rec[3:6],rec[6:9],rec[9:12]
                ids = []
                for v in (a,b,c):
                    ident = 0
                    for i,x in enumerate(v):
                        require(0 <= x <= extent[i] and 2*x == int(2*x), 'Unexpected coordinate')
                        ident = (ident<<11) + int(2*x)
                    ids.append(ident)
                for u,v in zip(ids, ids[1:]+ids[:1]):
                    if v>u:
                        key,d = (u<<33)+v,1
                    else:
                        key,d = (v<<33)+u,-1
                    prior = edges.get(key)
                    require(prior is None or prior == -d,'Repeated or misoriented edge')
                    edges[key] = d if prior is None else 0
                planes = [i for i in range(3) if a[i]==b[i]==c[i] and a[i] in (0.,extent[i])]
                require(len(planes)==1,'Non-surface or degenerate face')
                i, = planes
                j,k = (i+1)%3, (i+2)%3
                twice = (b[j]-a[j])*(c[k]-a[k]) - (b[k]-a[k])*(c[j]-a[j])
                require((twice if a[i] else -twice)>0,'Wrong winding or zero area')
                area[i,a[i]] += abs(twice)/2
    require(not any(edges.values()) and len(edges)*2==count*3,'Open seam')
    for i in range(3):
        for side in (0.,extent[i]):
            require(area[i,side]==extent[i-1]*extent[i-2], 'Incomplete synthetic side')
    retained = kept(path)
    require(retained==original,'Off-cut records not byte-identical')
    print('CEILING OUTPUT',json.dumps(dict(facets=count,bytes=path.stat().st_size,
          paired_edges=len(edges),cap_mm2=area[2,HEIGHT],retained=retained[0],retained_sha=retained[1],
          sha256=digest(path))),flush=True)


def digest(path):
    with path.open('rb') as f:
        return sha256_for_stream(f)


def sha256_for_stream(f):
    h=sha256()
    for block in iter(lambda:f.read(1048576),b''):
        h.update(block)
    return h.hexdigest()


def grab(q,folder):
    expect(q.locator('#dense-copy strong')).to_be_visible(timeout=210000)
    expect(q.locator('#dense-copy strong')).to_have_text(WARNING)
    expect(q.locator('#dense-description')).to_contain_text('Ceiling.stl')
    expect(q.locator('#pieces')).to_contain_text('Ceiling.stl')
    for selector in ('#result','#apply','#export'):
        expect(q.locator(selector)).to_be_hidden()
    folder.mkdir()
    conn = q.context.browser.new_browser_cdp_session()
    conn.send('Browser.setDownloadBehavior',{'behavior':'allow','downloadPath':str(folder),'eventsEnabled':True})
    q.locator('#dense-download').click()
    for _ in range(300):
        paths=list(folder.glob('*.stl'))
        if len(paths)==1 and paths[0].stat().st_size>84:
            with paths[0].open('rb') as f:
                count, = struct.unpack_from('<I',f.read(84),80)
            if paths[0].stat().st_size==84+50*count:
                conn.detach()
                return paths[0]
        time.sleep(.1)
    raise RuntimeError('Incomplete synthetic working file')


def exercise(pw, env, command, root):
    source=root/'Ceiling.stl'
    cube(source,SIZE)
    require(source.stat().st_size==84+COUNT*50,'Bad control')
    start_hash=digest(source)
    retained=kept(source)
    print('CEILING SYNTHETIC',COUNT,'facets',source.stat().st_size,'bytes',start_hash,flush=True)
    with launch(pw,command,env,root) as q:
        # Refuse to discard anything other than the prior synthetic primary smoke.
        expect(q.locator('#dense-description')).to_contain_text('Dense control.stl',timeout=60000)
        expect(q.locator('#dense-copy strong')).to_have_text(WARNING)
        q.locator('#dense-discard').click()
        q.locator('#dense-remove').click()
        expect(q.locator('#dense-copy')).to_be_hidden()
        started=time.monotonic()
        q.set_input_files('#stl',str(source))
        expect(q.locator('#status')).to_contain_text('1 new model',timeout=120000)
        q.locator('#assets article').filter(has_text=source.name).get_by_role('button',name='Place on Table').click()
        expect(q.locator('#selection')).to_have_text(source.name)
        expect(q.locator('#save')).to_contain_text('Saved')
        print('CEILING IMPORT+PLACE_SECONDS', round(time.monotonic()-started,3),flush=True)
        prepare(q,'cut',HEIGHT)
        expect(q.locator('#undo')).to_be_disabled()
        q.locator('#cancel').click()
        expect(q.locator('#cancel')).to_be_hidden()
        expect(q.locator('#dense-copy')).to_be_hidden()
        started=time.monotonic()
        q.locator('#preview').click()
        first=grab(q,root/'first')
        print('CEILING RETRY+CUT+DOWNLOAD_SECONDS', round(time.monotonic()-started,3),flush=True)
        inspect(first,retained)
    with launch(pw,command,env,root) as q:
        second=grab(q,root/'second')
        require(digest(second)==digest(first),'Reopened bytes changed')
        require(digest(source)==start_hash,'Source file changed')
    print('PASS: synthetic ceiling, cancel, retry, retained detail, all edges, cap, working-only Tray, identical reopen',flush=True)


if __name__=='__main__':
    exe=Path(sys.argv[1]).resolve()
    require(sys.platform=='win32' and os.getenv('GITHUB_ACTIONS')=='true' and
            os.getenv('GITHUB_REF')=='refs/heads/eva/ifs-windows-verify' and
            exe.name=='Iron Foundry Studio.exe' and exe.is_relative_to(Path(os.environ['RUNNER_TEMP']).resolve()),
            'Run only in a disposable Windows verification job')
    with tempfile.TemporaryDirectory(dir=os.environ['RUNNER_TEMP']) as tmp, sync_playwright() as pw:
        exercise(pw,dict(os.environ),[str(exe)],Path(tmp))

"""End-to-end Resin to FDM UI fixture. No private or artist model bytes."""
import json
import math
from pathlib import Path
import struct
import zipfile
from xml.etree import ElementTree as E


def stl(faces):
    b = [struct.pack('<80xI', len(faces))]
    for face in faces:
        b.append(struct.pack('<12x9f2x', *(v for p in face for v in p)))
    return b''.join(b)


def box(z=7, width=10):
    a = width/2
    v = [(x,y,h) for h in (z,z+4) for x,y in ((-a,-4),(a,-4),(a,4),(-a,4))]
    idx = ((0,2,1),(0,3,2),(4,5,6),(4,6,7),(0,1,5),(0,5,4),(1,2,6),(1,6,5),
           (2,3,7),(2,7,6),(3,0,4),(3,4,7))
    return [tuple(v[i] for i in f) for f in idx]


def post(x, hi=7):
    n = 16
    v = [(x+.3*math.cos(j*math.tau/n),.3*math.sin(j*math.tau/n),z) for z in (0,hi) for j in range(n)]
    idx = []
    for j in range(n):
        k = (j+1) % n
        idx.extend(((j,k,k+n),(j,k+n,j+n)))
    for j in range(1,n-1):
        idx.extend(((0,j+1,j),(n,n+j,n+j+1)))
    return [tuple(v[i] for i in f) for f in idx]


def inspect_project(path):
    with zipfile.ZipFile(path) as z:
        assert z.testzip() is None
        config = json.loads(z.read('Metadata/project_settings.config'))
        assert 'Bambu Lab A1' == config['printer_model']
        support = config.get('enable_support')
        assert str(support).lower() in ('1','true') and 'tree' in str(config.get('support_type'))
        assert any('3D/' in n and n.lower().endswith('.model') for n in z.namelist())
        faces = 0
        vs = []
        for n in z.namelist():
            if not n.startswith('3D/') or not n.lower().endswith('.model'):
                continue
            x = E.fromstring(z.read(n))
            faces += len(x.findall('.//{*}triangle'))
            for v in x.findall('.//{*}vertex'):
                vs.append(tuple(float(v.attrib[i]) for i in 'xyz'))
        assert faces == 12, ('support removal modified the expected body',faces)
        assert len(vs) == 8
        assert sorted(round(max(a)-min(a),6) for a in zip(*vs)) == [4.,8.,10.]


def check_resin(page, root, native=None):
    from playwright.sync_api import expect
    l = page.locator
    entry = root / 'resin-pair.stl'
    model = stl(box()+post(1.6)+post(-1.6,6.98))
    entry.write_bytes(model)
    l('#stl').set_input_files(entry)
    item=l('.asset').filter(has_text='resin-pair.stl')
    item.get_by_role('button',name='Place on Table').click()
    count=l('#pieces button').count()
    l('#resin-open').click()
    expect(l('#resin-dialog')).to_be_visible()
    l('#resin-check').click()
    expect(l('#resin-shells input')).to_have_count(2, timeout=25000)
    expect(l('#resin-check')).to_be_disabled()
    expect(l('#resin-export')).to_be_hidden()
    l('#resin-shells input').nth(0).check()
    l('#resin-check').click()
    expect(l('#resin-status')).to_contain_text('Confirm all identified', timeout=25000)
    expect(l('#resin-export')).to_be_hidden()
    for k in range(2):l('#resin-shells input').nth(k).check()
    l('#resin-check').click()
    expect(l('#resin-export')).to_be_visible(timeout=25000)
    l('#resin-tilt').select_option('90,0')
    expect(l('#resin-export')).to_be_hidden()
    l('#resin-tilt').select_option('0,0')
    l('#resin-check').click()
    expect(l('#resin-export')).to_be_visible(timeout=25000)
    target = root / 'verified-a1-project.3mf'
    l('#resin-export').click()
    if native:
        native(target)
    else:
        path = root / 'resin-pair-FDM.3mf'
        import time
        until=time.monotonic()+20
        while not path.exists() and time.monotonic()<until:
            time.sleep(.1)
        assert path.exists(), 'No full native 3MF was produced'
        target.write_bytes(path.read_bytes())
        path.unlink()
    inspect_project(target)
    assert entry.read_bytes()==model
    l('#resin-close').click()
    expect(l('#pieces button')).to_have_count(count)
    expect(item).to_be_visible()
    # A single body cannot be assumed support-free. Verify a deliberate
    # companion can rescue the workflow without replacing the source.
    fused = root / 'unknown-single-shell.stl'
    fused.write_bytes(stl(box()))
    clean = root / 'creator-clean.stl'
    clean.write_bytes(stl(box(0)))
    l('#stl').set_input_files(fused)
    item=l('.asset').filter(has_text=fused.name)
    item.get_by_role('button',name='Place on Table').click()
    l('#resin-open').click()
    l('#resin-check').click()
    expect(l('#resin-status')).to_contain_text('One connected shell',timeout=25000)
    expect(l('#resin-export')).to_be_hidden()
    l('#resin-companion').set_input_files(clean)
    expect(l('#resin-check')).to_be_disabled()
    l('#resin-companion-confirm').check()
    l('#resin-check').click()
    expect(l('#resin-export')).to_be_visible(timeout=25000)
    expect(l('#resin-receipt')).to_contain_text('not independently verified')
    l('#resin-close').click()
    print('PASS supported STL shell review, exact retained body, orientation invalidation, A1 3MF, ambiguous/refused shell and explicit companion; original and Table untouched.',flush=True)

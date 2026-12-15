"""End-to-end Resin to FDM UI fixture. No private or artist model bytes."""
import math
import struct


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


def check_unavailable(page, root):
    """A disabled build is not release evidence. Never pass it as a conversion."""
    from playwright.sync_api import expect
    entry=root/'resin-pair.stl'
    model=stl(box()+post(1.6)+post(-1.6,6.98))
    entry.write_bytes(model)
    page.locator('#stl').set_input_files(entry)
    item=page.locator('.asset').filter(has_text=entry.name)
    item.get_by_role('button',name='Place on Table').click()
    expect(page.locator('#resin-open')).to_have_count(0)
    expect(page.locator('#adv-open')).to_be_visible()
    expect(page.locator('#adv-open')).to_be_disabled()
    expect(page.locator('#adv-help')).to_contain_text('unavailable')
    # A missing preload must not masquerade as a deliberately disabled provider.
    if page.evaluate('() => window.ifsAdvancedResin.available()') is not False:
        raise RuntimeError('Unexpected provider availability in a disabled build')
    if entry.read_bytes() != model:
        raise RuntimeError('Conversion check changed the source STL')
    expect(page.locator('#save')).to_contain_text('Saved')
    print('PASS disabled conversion: preload present, IPC unavailable, source unchanged', flush=True)


def require_native_release():
    """No implicit promotion from a successful safety run or synthetic export.
    Replace only when there is a reviewed positive test for this exact setup.
    """
    raise RuntimeError('HOLD: release cannot pass until qualified native reinforcement, real model preservation, A1 export and private slicer checks succeed.')


if __name__ == '__main__':
    require_native_release()

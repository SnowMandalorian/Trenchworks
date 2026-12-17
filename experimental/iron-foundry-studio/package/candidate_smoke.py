"""Exercise the packaged shell, not a Vite server. No private models or application changes."""
import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import math
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import time


def until(fn, label, seconds=25):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        value = fn()
        if value:
            return value
        time.sleep(.1)
    raise TimeoutError(label)


def box(w, height):
    """Grounded, square footprint centered on the origin, coordinates in mm."""
    d = w / 2
    points = [(x, y, z) for z in (0, height) for x, y in ((-d,-d),(d,-d),(d,d),(-d,d))]
    quads = [(0,3,2,1), (4,5,6,7), (0,1,5,4), (1,2,6,5), (2,3,7,6), (3,0,4,7)]
    rows = [struct.pack('<80xI', 12)]
    for a, b, c, d in quads:
        for i, j, k in ((a,b,c), (a,c,d)):
            rows.append(struct.pack('<12x9f2x', *points[i], *points[j], *points[k]))
    return b''.join(rows)


def inspect(data, scale=1):
    """Reject truncated, open, multiply-covered, wrongly wound or unjoined controls."""
    if len(data) < 84 or len(data) != 84 + 50 * struct.unpack_from('<I', data, 80)[0]:
        raise ValueError('Invalid binary STL length')
    directed, neighbors = Counter(), defaultdict(set)
    volume6 = 0
    for row in struct.iter_unpack('<12x9f2x', data[84:]):
        a, b, c = row[:3], row[3:6], row[6:]
        if not all(map(math.isfinite, row)):
            raise ValueError('Non-finite coordinate')
        normal = [(b[i]-a[i])*(c[j]-a[j]) - (b[j]-a[j])*(c[i]-a[i])
                  for i, j in ((1,2),(2,0),(0,1))]
        if not any(normal):
            raise ValueError('Degenerate triangle')
        volume6 += sum(x*y for x, y in zip(a, normal))
        for u, v in ((a,b),(b,c),(c,a)):
            directed[u,v] += 1
            neighbors[u].add(v)
    if not directed or any(n != 1 or directed[v,u] != 1 for (u,v), n in directed.items()):
        raise ValueError('Failed directed edge pairing')
    pending, seen = [next(iter(neighbors))], set()
    while pending:
        p = pending.pop()
        if p not in seen:
            seen.add(p)
            pending.extend(neighbors[p] - seen)
    if len(seen) != len(neighbors):
        raise ValueError('Disconnected shells')
    # 10x10x10 plus 8x8x7 translated by +7 in X, minus shared 2x8x7.
    bounds = [(min(axis),max(axis)) for axis in zip(*neighbors)]
    expected = [(lo*scale, hi*scale) for lo,hi in ((-5,11),(-5,5),(0,10))]
    if bounds != expected or abs(volume6/6 - 1336 * scale**3) > .001:
        raise ValueError(f'Wrong synthetic union: {bounds}, {volume6/6} mm³')
    print(f'PASS disk STL: {len(directed)//3} faces, single connected graph, paired edges, '
          f'{volume6/6:.4f} mm³, sha256={sha256(data).hexdigest()}', flush=True)


def native_save(pid, target, cancel=False):
    """Control only the file dialog owned by our own test process. No global keystrokes."""
    import ctypes as c
    from ctypes import wintypes as wt
    ui = c.WinDLL('user32', use_last_error=True)
    loop = c.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
    for name, ret, args in (
        ('EnumWindows', wt.BOOL, [loop, wt.LPARAM]),
        ('EnumChildWindows', wt.BOOL, [wt.HWND, loop, wt.LPARAM]),
        ('GetWindowThreadProcessId', wt.DWORD, [wt.HWND, c.POINTER(wt.DWORD)]),
        ('GetClassNameW', c.c_int, [wt.HWND, wt.LPWSTR, c.c_int]),
        ('GetDlgCtrlID', c.c_int, [wt.HWND]),
        ('IsWindowVisible', wt.BOOL, [wt.HWND]),
        ('PostMessageW', wt.BOOL, [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]),
        ('SendMessageTimeoutW', wt.LPARAM, [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM,
                                             wt.UINT, wt.UINT, c.POINTER(c.c_size_t)]),
    ):
        func = getattr(ui, name)
        func.restype, func.argtypes = ret, args

    def controls(parent=None):
        found = {}
        @loop
        def visit(hwnd, _):
            owner, cls = wt.DWORD(), c.create_unicode_buffer(128)
            ui.GetWindowThreadProcessId(hwnd, c.byref(owner))
            if owner.value == pid and ui.IsWindowVisible(hwnd):
                ui.GetClassNameW(hwnd, cls, len(cls))
                found[cls.value, ui.GetDlgCtrlID(hwnd)] = hwnd
            return True
        if parent:
            ui.EnumChildWindows(parent, visit, 0)
        else:
            ui.EnumWindows(visit, 0)
        return found

    def find():
        for (cls, _), hwnd in controls().items():
            if cls == '#32770':
                children = controls(hwnd)
                edit = children.get(('Edit', 1001))
                button = children.get(('Button', 2 if cancel else 1))
                if edit and button:
                    return hwnd, edit, button

    hwnd, edit, button = until(find, 'No native Save As for this Studio process')
    text, count = c.create_unicode_buffer(512), c.c_size_t()
    if not ui.SendMessageTimeoutW(edit, 0x000D, len(text), c.addressof(text), 2, 3000,
                                  c.byref(count)):
        raise RuntimeError('Cannot read native filename')
    print('Dialog suggested:', text.value, flush=True)
    # Use Explorer's suggested filename, without injecting text or overriding
    # Chromium. A SetWindowText on its edit child may not commit the path to
    # the shell's internal picker. The hosted runner has a disposable desktop.
    folders = [Path.home() / name for name in ('Downloads', 'Documents', 'Desktop')]
    folders.append(target.parent)
    label = text.value.strip()
    suffix = target.suffix.lower()
    if not label or Path(label).name != label or suffix not in ('.stl', '.3mf'):
        raise RuntimeError('Unexpected native dialog filename')
    name = label if label.lower().endswith(suffix) else label + suffix
    def joins():
        return {folder / name for folder in folders if (folder / name).is_file()}
    before = joins()
    if target.exists() or before:
        raise RuntimeError('Unexpected existing native destination: ' +
                           ', '.join(sorted(str(p) for p in before)))
    if not ui.PostMessageW(button, 0x00F5, 0, 0):  # BM_CLICK
        raise RuntimeError('Cannot click native dialog button')
    until(lambda: not ui.IsWindowVisible(hwnd), 'Save As did not close')
    if cancel:
        if joins() != before:
            raise RuntimeError('Cancel wrote a file')
        print('PASS native Save As cancellation', flush=True)
    else:
        try:
            created = until(lambda: [p for p in joins() - before if p.stat().st_size > 84],
                            'No fresh output in the default native Save As location')
        except TimeoutError:
            print('Synthetic output diagnostics:', [
                (p.parent.name, p.name, p.stat().st_size) for folder in folders
                for p in folder.glob('*join*') if p.is_file()
            ], flush=True)
            raise
        if len(created) != 1:
            raise RuntimeError('Ambiguous native save')
        print('PASS native Save As file created:', created[0].name, flush=True)
        # Runner Downloads and RUNNER_TEMP may be on different drives.
        # Move only this newly generated synthetic STL to its unique test name.
        shutil.move(created[0], target)
        return target


def run(exe):
    from playwright.sync_api import sync_playwright, expect
    win = sys.platform == 'win32'
    if win and (os.environ.get('GITHUB_ACTIONS') != 'true' or
                os.environ.get('IFS_RUNNER_ENVIRONMENT') != 'github-hosted'):
        raise RuntimeError('Only run the Windows test in a disposable GitHub-hosted runner')
    with tempfile.TemporaryDirectory(prefix='ifs-gate-') as tmp, sync_playwright() as pw:
        root = Path(tmp)
        env = os.environ.copy()
        if win:
            profile = Path(env['APPDATA']) / 'IronFoundryStudio-Standalone-v1'
        else:
            env['XDG_CONFIG_HOME'] = str(root)
            profile = root / 'IronFoundryStudio-Standalone-v1'
        if profile.exists():
            raise RuntimeError('Refusing to use an existing Studio profile')
        portfile = profile / 'DevToolsActivePort'
        args = [str(exe.resolve()), '--remote-debugging-port=0', '--use-angle=swiftshader']
        if not win:
            args.append('--ozone-platform=headless')
        a, b = root / 'first.stl', root / 'second.stl'
        a.write_bytes(box(10,10))
        b.write_bytes(box(8,7))
        with (root / 'electron.log').open('w') as log:
            proc = subprocess.Popen(args, env=env, stdout=log, stderr=log)
            try:
                def port():
                    if proc.poll() is not None:
                        raise RuntimeError(f'Studio exited during startup ({proc.returncode})')
                    if portfile.is_file():
                        try:
                            lines = portfile.read_text().splitlines()
                        except (PermissionError, FileNotFoundError):
                            # Chromium holds this file exclusively while writing on Windows.
                            return None
                        if len(lines) == 2:
                            return int(lines[0])
                # No overrides of Chromium download behavior on the Windows leg.
                browser = pw.chromium.connect_over_cdp(f'http://127.0.0.1:{until(port, "Studio startup")}',
                                                       no_defaults=True, timeout=15000)
                context = browser.contexts[0]
                page = context.pages[0] if context.pages else context.wait_for_event('page')
                page.wait_for_url('ifs://studio/index.html')
                page.set_default_timeout(20000)
                page.set_viewport_size({'width':1440, 'height':900})
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                loc = page.locator
                expect(loc('#stl')).to_be_enabled(timeout=20000)
                expect(loc('#table canvas')).to_be_visible()
                expect(loc('.asset')).to_have_count(0)
                print(f'PASS packaged shell: {sys.platform}, WebGL, empty workspace, ifs://studio', flush=True)
                page.set_input_files('#stl', [a,b])
                expect(loc('.asset')).to_have_count(2, timeout=20000)

                def place(source):
                    loc('.asset').filter(has_text=source.name).get_by_role('button', name='Place on Table').click()

                place(a)
                place(b)
                # Exercise #71 in the same packaged/installed process as the native
                # save/reopen gate, without touching assets or replacing either part.
                for index, x in enumerate((0, 20)):
                    loc('#pieces button').nth(index).click()
                    for axis, value in (('#x', x), ('#y', 0), ('#z', 0)):
                        loc(axis).fill(str(value))
                        loc(axis).press('Tab')
                loc('#mate').select_option(index=0)
                loc('#slide-direction').select_option('-X')
                loc('#slide').click()
                expect(loc('#fit-info')).to_contain_text('X -11.0000 mm', timeout=20000)
                expect(loc('#x')).to_have_value('20')
                page.keyboard.press('Escape')
                expect(loc('#accept')).to_be_hidden()
                expect(loc('#x')).to_have_value('20')
                loc('#slide').click()
                loc('#accept').click()
                expect(loc('#x')).to_have_value('9')
                expect(loc('#pieces button')).to_have_count(2)
                loc('#undo').click()
                expect(loc('#x')).to_have_value('20')
                print('PASS checked assembly slide, preview before movement, Escape, separate parts and Undo', flush=True)
                if win:
                    # Passive listeners only. No Browser.setDownloadBehavior or
                    # Playwright accept_downloads override on this leg.
                    events = context.new_cdp_session(page)
                    events.on('Page.downloadWillBegin', lambda e:
                              print('CDP suggested:', e.get('suggestedFilename'), flush=True))
                    events.on('Page.downloadProgress', lambda e:
                              print('CDP transfer:', e.get('state'), e.get('receivedBytes'), flush=True))
                    events.send('Page.enable')
                else:
                    print('Linux control: CDP save, NOT Windows dialog evidence', flush=True)
                    browser.new_browser_cdp_session().send('Browser.setDownloadBehavior',
                                                            {'behavior':'allow', 'downloadPath':tmp})
                for scale in (1,20):
                    output = root / f'union-{scale}.stl'
                    for index, x in enumerate((0,7)):
                        loc('#pieces button').nth(index).click()
                        for axis, value in (('#x',x*scale),('#y',0),('#scale',scale)):
                            loc(axis).fill(str(value))
                            loc(axis).press('Tab')
                    expect(loc('#save')).to_contain_text('Saved')
                    loc('#kind').select_option('join')
                    loc('#preview').click()
                    expect(loc('#result')).to_be_visible(timeout=30000)
                    print('PASS synthetic Join preview:', loc('#status').inner_text(), flush=True)
                    if scale == 20:
                        expect(loc('#oversize')).to_be_visible()
                        loc('#export').click()
                        expect(loc('#status')).to_contain_text('256 mm')
                        print('PASS ordinary A1 export refused for 320 mm width', flush=True)
                        button = loc('#oversize')
                    else:
                        expect(loc('#oversize')).to_be_hidden()
                        button = loc('#export')
                    if win:
                        button.click()
                        native_save(proc.pid, output, cancel=True)
                        expect(loc('#result')).to_be_visible()
                        button.click()
                        try:
                            output = native_save(proc.pid, output)
                        finally:
                            page.wait_for_timeout(200)  # flush passive transfer diagnostics
                    else:
                        button.click()
                        file = until(lambda: next(root.glob('*-join.stl'), None), 'Missing Linux control')
                        file.rename(output)
                    inspect(output.read_bytes(), scale)
                    page.reload()
                    expect(loc('#stl')).to_be_enabled(timeout=20000)
                    expect(loc('#pieces button')).to_have_count(2)
                    page.set_input_files('#stl', output)
                    expect(loc('.asset')).to_have_count(3 if scale == 1 else 4, timeout=20000)
                    place(output)
                    loc('#kind').select_option('export')
                    loc('#preview').click()
                    expect(loc('#result')).to_be_visible(timeout=30000)
                    loc('#dismiss').click()
                    loc('#remove').click()
                    expect(loc('#pieces button')).to_have_count(2)
                    expect(loc('#save')).to_contain_text('Saved')
                    if a.read_bytes() != box(10,10) or b.read_bytes() != box(8,7) or errors:
                        raise RuntimeError(f'Changed originals or renderer errors: {errors}')
                    print('PASS two sources restored; saved STL reimported and rechecked', flush=True)
                from resin_smoke import check_unavailable
                check_unavailable(page, root)
                if errors:
                    raise RuntimeError(f'Renderer errors during disabled-state check: {errors}')
                page.close()
                if proc.wait(timeout=15) != 0:
                    raise RuntimeError('Studio did not exit cleanly')
                # Reopen from cold, not a browser reload. Only our own brand-new
                # test profile is ever eligible for either launch.
                portfile.unlink(missing_ok=True)
                # Install-side smoke test: prepare one explicit grant for our
                # disposable fixture, using the packaged grant implementation.
                # This tests native IPC in the cold app, not the Explorer picker.
                discovery_module = exe.parent / 'resources' / 'app' / 'toyboxSources.cjs'
                if win and discovery_module.is_file():
                    source_root = root / 'toybox-fixtures'
                    source_root.mkdir()
                    source_file = source_root / 'Toybox trench corner.stl'
                    source_bytes = box(14, 9)
                    source_file.write_bytes(source_bytes)
                    subprocess.run([
                        'node', '-e',
                        "const [module,profile,root]=process.argv.slice(1);require(module).createSourceFolders(profile).add(root).catch(e=>{console.error(e);process.exitCode=1})",
                        str(discovery_module), str(profile), str(source_root),
                    ], check=True, timeout=15)
                proc = subprocess.Popen(args, env=env, stdout=log, stderr=log)
                reopened = pw.chromium.connect_over_cdp(
                    f'http://127.0.0.1:{until(port, "Studio relaunch")}',
                    no_defaults=True, timeout=15000)
                restored = reopened.contexts[0]
                page = restored.pages[0] if restored.pages else restored.wait_for_event('page')
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.wait_for_url('ifs://studio/index.html')
                expect(page.locator('#stl')).to_be_enabled(timeout=20000)
                # A virtualized Shelf only mounts the visible cards, even for
                # five models on a small runner display. Verify the full
                # collection, then find both persisted imported sources by name.
                expect(page.locator('#shelf-count')).to_have_text('5 / 5')
                for name in (a.name, b.name):
                    page.locator('#search').fill(name)
                    expect(page.locator('#shelf-count')).to_have_text('1 / 5')
                    expect(page.locator('.asset')).to_contain_text(name)
                page.locator('#search').fill('')
                expect(page.locator('#shelf-count')).to_have_text('5 / 5')
                expect(page.locator('#pieces button')).to_have_count(3)
                expect(page.locator('#adv-open')).to_be_disabled()
                if win and discovery_module.is_file():
                    page.locator('#browse-collection').click()
                    catalog = page.get_by_role('dialog', name='Discover models')
                    entry = catalog.get_by_role('listitem').filter(has_text=source_file.name)
                    expect(entry).to_contain_text('Local')
                    entry.get_by_role('button', name='Import', exact=True).click()
                    expect(entry).to_contain_text('Shelf', timeout=20000)
                    expect(catalog.get_by_text('Import finished.', exact=False)).to_be_visible()
                    if source_file.read_bytes() != source_bytes:
                        raise RuntimeError('Watched source was modified.')
                    catalog.get_by_role('button', name='Close', exact=True).click()
                    expect(page.locator('#shelf-count')).to_have_text('6 / 6')
                    print('PASS packaged folder IPC, authorized local discovery, verified import and unchanged source', flush=True)
                if errors:
                    raise RuntimeError(f'Renderer errors after relaunch: {errors}')
                page.close()
                if proc.wait(timeout=15) != 0:
                    raise RuntimeError('Relaunched Studio did not exit cleanly')
                print('PASS cold relaunch restored five Shelf files and three Table pieces', flush=True)
            finally:
                if proc.poll() is None:
                    proc.terminate()
                    proc.wait(timeout=10)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('exe', type=Path)
    parser.add_argument('--ordinary-only', action='store_true',
                        help='Test normal editing and disabled conversion. Never a release verdict.')
    options = parser.parse_args()
    run(options.exe)
    print('PASS ordinary package safety only; NOT release qualification', flush=True)
    if not options.ordinary_only:
        from resin_smoke import require_native_release
        require_native_release()

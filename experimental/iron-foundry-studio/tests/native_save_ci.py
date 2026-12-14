"""Optional native Save As probe for the *disposable Windows runner* only.
No user files, keyboard simulation, new app switches or network services.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import ctypes as ct
import os, sys, tempfile, time
from ctypes import wintypes as wt

from playwright.sync_api import expect, sync_playwright
from windows_ci import launch, require, geometry, prepare
from workflow import box


def save_dialog(pid, output):
    """Only interact with this browser PID's current Save As dialog and its STL filename field."""
    api = ct.WinDLL('user32', use_last_error=True)
    callback = ct.WINFUNCTYPE(wt.BOOL,wt.HWND,wt.LPARAM)
    api.EnumWindows.argtypes = [callback, wt.LPARAM]
    api.EnumChildWindows.argtypes = [wt.HWND, callback, wt.LPARAM]
    api.GetWindowThreadProcessId.argtypes = [wt.HWND,ct.POINTER(wt.DWORD)]
    api.GetClassNameW.argtypes = [wt.HWND,wt.LPWSTR,ct.c_int]
    api.IsWindowVisible.argtypes = [wt.HWND]
    api.IsWindowEnabled.argtypes = [wt.HWND]
    api.GetDlgCtrlID.argtypes = [wt.HWND]
    api.SendMessageTimeoutW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM, wt.UINT, wt.UINT, ct.POINTER(ct.c_size_t)]
    api.SendMessageTimeoutW.restype = wt.LPARAM
    api.PostMessageW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]

    def owned(hwnd):
        value = wt.DWORD()
        api.GetWindowThreadProcessId(hwnd,ct.byref(value))
        return value.value==pid and api.IsWindowVisible(hwnd) and api.IsWindowEnabled(hwnd)

    def children(parent=None):
        found=[]
        @callback
        def visit(hwnd, _):
            if owned(hwnd):
                kind = ct.create_unicode_buffer(256)
                api.GetClassNameW(hwnd,kind,len(kind))
                found.append((hwnd,kind.value.casefold(),api.GetDlgCtrlID(hwnd)))
            return True
        if parent:
            api.EnumChildWindows(parent,visit,0)
        else:
            api.EnumWindows(visit,0)
        return found

    def message(hwnd, code, wparam, buffer):
        require(owned(hwnd),'Dialog changed ownership')
        result=ct.c_size_t()
        require(api.SendMessageTimeoutW(hwnd,code,wparam,ct.addressof(buffer),2,2500,ct.byref(result)),
                'Editor not responding')
        return result.value

    def text(hwnd):
        buf = ct.create_unicode_buffer(1024)
        message(hwnd,0x000D,len(buf),buf) # WM_GETTEXT
        return buf.value

    saw=False
    for _ in range(120):
        for dlg, cls, _ in children():
            if cls!='#32770':
                continue
            # Electron sets an otherwise-unspecified title to item.getURL().
            # A Studio blob download is therefore titled blob:ifs://studio/<uuid>.
            title=text(dlg).casefold()
            if not saw:
                print('Native file dialog seen under tested EXE; Studio blob title:',
                      title.startswith('blob:ifs://studio/'), flush=True)
            saw=True
            if 'save' not in title and not title.startswith('blob:ifs://studio/'):
                continue
            controls=children(dlg)
            buttons=[h for h,c,i in controls if c=='button' and i==1 and 'save' in text(h).casefold()]
            fields=[h for h,c,i in controls if c=='edit' and text(h).casefold() in ('chooser-cut.stl','chooser-cut')]
            if len(fields)!=1 or len(buttons)!=1:
                continue
            target = ct.create_unicode_buffer(str(output))
            require(message(fields[0],0x000C,0,target),'WM_SETTEXT refused')
            require(text(fields[0])==str(output) and not output.exists(),'Unverified or existing destination')
            require(owned(buttons[0]) and api.PostMessageW(buttons[0],0x00F5,0,0),'Save button failed')
            return
        time.sleep(.1)
    raise RuntimeError('Expected filename/Save controls unavailable' if saw else 'No native Save As dialog seen')


def main():
    exe = Path(sys.argv[1]).resolve()
    require(sys.platform=='win32' and os.getenv('GITHUB_ACTIONS')=='true' and
            os.getenv('GITHUB_REF')=='refs/heads/eva/ifs-windows-verify' and
            exe.name=='Iron Foundry Studio.exe' and exe.is_relative_to(Path(os.environ['RUNNER_TEMP']).resolve()),
            'Run only in a disposable Windows verification job')
    with tempfile.TemporaryDirectory(dir=os.environ['RUNNER_TEMP']) as tmp, sync_playwright() as pw:
        folder=Path(tmp)
        target=folder/'native-save.stl'
        with launch(pw,[str(exe)],dict(os.environ),folder) as q:
            q.set_input_files('#stl',dict(name='Chooser.stl',mimeType='model/stl',buffer=box(75)))
            q.locator('#assets article').filter(has_text='Chooser.stl').get_by_role('button',name='Place on Table').click()
            expect(q.locator('#selection')).to_have_text('Chooser.stl')
            q.locator('#x').fill('-75')
            q.locator('#x').press('Tab')
            prepare(q,'cut',2)
            expect(q.locator('#status')).to_contain_text('Preview ready',timeout=30000)
            conn=q.context.browser.new_browser_cdp_session()
            pids=[p['id'] for p in conn.send('SystemInfo.getProcessInfo')['processInfo'] if p['type']=='browser']
            require(len(pids)==1,'Cannot identify a unique process')
            conn.send('Browser.setDownloadBehavior',{'behavior':'default'})
            with ThreadPoolExecutor(max_workers=1) as pool:
                task=pool.submit(save_dialog,pids[0],target)
                q.locator('#export').click()
                task.result(timeout=22)
            for _ in range(100):
                if target.is_file() and target.stat().st_size>84:
                    break
                time.sleep(.1)
            digest=geometry(target.read_bytes(),2)
            require(digest=='286c1ef4cb99c7652454f45d7ae036f00755754c54538d047c9cbe3dbb7dc18f','Unexpected saved STL digest')
            print('PASS: native Save As dialog; exact synthetic cut written to fresh local path', flush=True)


if __name__=='__main__':
    main()

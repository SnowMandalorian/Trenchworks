"""Install, launch and remove the exact deliverable only on a disposable Windows runner."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import time
import winreg

from build import SETUP, HERE, portable

NAME = portable.NAME
KEY = r'Software\Microsoft\Windows\CurrentVersion\Uninstall\IronFoundryStudio.x64_is1'
HIVE = winreg.HKEY_CURRENT_USER
FLAGS = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART']


def check(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def powershell(script):
    return subprocess.check_output(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
                                    "$ErrorActionPreference='Stop'; " + script], text=True).strip()


def registered():
    try:
        with winreg.OpenKey(HIVE, KEY, 0, winreg.KEY_READ | winreg.KEY_WOW64_64KEY) as k:
            return winreg.QueryValueEx(k, 'DisplayName')[0]
    except FileNotFoundError:
        return None


def files(root):
    result = {}
    for p in root.rglob('*'):
        if p.is_file():
            with p.open('rb') as f:
                result[p.relative_to(root).as_posix()] = portable.digest(f)
    return result


def test(out):
    check(os.environ.get('GITHUB_ACTIONS') == 'true' and
          os.environ.get('IFS_RUNNER_ENVIRONMENT') == 'github-hosted',
          'Use a disposable GitHub-hosted Windows runner only')
    install = Path(os.environ['LOCALAPPDATA']) / 'Programs' / NAME
    profile = Path(os.environ['APPDATA']) / 'IronFoundryStudio-Standalone-v1'
    links = [Path(powershell(f"[Environment]::GetFolderPath('{kind}')")) / (NAME + '.lnk')
             for kind in ['Programs', 'DesktopDirectory']]
    check(not registered() and not any(p.exists() for p in [install, profile, *links]),
          'Refusing to touch an existing installation, shortcut or profile')
    setup = out / SETUP
    with setup.open('rb') as f:
        original = portable.digest(f)
    expected = files(out / NAME)
    check(NAME + '.exe' in expected, 'Missing assembled Windows payload')
    log = out / 'setup-install.log'
    subprocess.run([setup, *FLAGS, '/TASKS=desktopicon', f'/LOG={log}'], check=True, timeout=160)
    display = registered()
    if display != NAME:
        print('Observed uninstall DisplayName:', repr(display), 'installed:', install.is_dir())
        if log.is_file():
            print(log.read_text(encoding='utf-8-sig', errors='replace')[-5000:])
    check(display == NAME, 'Missing or unexpected per-user uninstall registration')
    exe = install / (NAME + '.exe')
    for link in links:
        check(link.is_file(), f'Missing {link.name}')
        escaped = str(link).replace("'", "''")
        target = powershell(f"(New-Object -ComObject WScript.Shell).CreateShortcut('{escaped}').TargetPath")
        check(Path(target) == exe, 'Shortcut points to wrong executable')
    installed = files(install)
    for extra in ['unins000.exe', 'unins000.dat', 'unins000.msg']:
        installed.pop(extra, None)
    check(installed == expected, 'Installed files differ from verified payload')
    print('PASS per-user uninstall record, Start and desktop shortcuts, payload hashes:', len(installed))
    subprocess.run([sys.executable, '-u', HERE.parent / 'candidate_smoke.py', exe, '--ordinary-only'],
                   check=True, timeout=360)
    check(profile.is_dir(), 'Missing Studio persistence folder')
    marker = profile / 'test-preserve.txt'
    marker.write_bytes(b'preserve')
    subprocess.run([install / 'unins000.exe', *FLAGS], check=True, timeout=160)
    for _ in range(60):
        if not any(p.exists() for p in [install, *links]):
            break
        time.sleep(.5)
    check(not registered() and not any(p.exists() for p in [install, *links]),
          'Incomplete uninstall')
    check(marker.read_bytes() == b'preserve', 'Profile not preserved')
    with setup.open('rb') as f:
        check(portable.digest(f) == original, 'Setup changed after qualification')
    print('PASS uninstall removes installed files, registration and shortcuts; profile retained')
    print('Ordinary checks only, NOT release qualification. Unsigned setup SHA256:', original)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    parser.add_argument('--ordinary-only', action='store_true',
                        help='Install, exercise disabled state and uninstall, without qualifying release.')
    options = parser.parse_args()
    test(options.out.resolve())
    if not options.ordinary_only:
        from resin_smoke import require_native_release
        require_native_release()

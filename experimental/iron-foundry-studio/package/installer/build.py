"""Build unsigned Windows x64 Studio Setup. Inputs: freshly built dist, pinned runtime."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import zipfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import portable

SETUP = 'Iron-Foundry-Studio-Setup-x64.exe'


def build(runtime, out):
    compiler = shutil.which('iscc.exe') or str(
        Path(os.environ['ProgramFiles(x86)']) / 'Inno Setup 6' / 'ISCC.exe')
    if not Path(compiler).is_file():
        raise FileNotFoundError('Install Inno Setup 6.7.x or put ISCC.exe on PATH')
    # Only a newly created staging tree is eligible for packaging.
    out = out.resolve()
    out.mkdir()
    source = out / 'payload.zip'
    portable.package(HERE.parents[1] / 'dist', runtime, source)
    with zipfile.ZipFile(source) as z:
        z.extractall(out)
    payload = out / portable.NAME
    (payload / 'READ ME.txt').write_text(
        'Iron Foundry Studio | Windows x64\r\n'
        'Open Iron Foundry Studio from Start. No separate Workbench is needed.\r\n'
        'Resin to FDM is available in the Tray with one selected piece. Review the FDM supports in Bambu Studio before printing.\r\n'
        'Keep original files and export important work separately.\r\n'
        'This unsigned app uses the Studio profile at %APPDATA%\\IronFoundryStudio-Standalone-v1.\r\n'
        'Removing Studio in Windows Settings > Apps leaves that profile intact.\r\n'
        f'Electron: https://github.com/electron/electron/releases/tag/v{portable.VERSION}\r\n',
        encoding='utf-8', newline='')
    subprocess.run([compiler, '/Qp', f'/O{out}', f'/DPayload={payload}', str(HERE / 'Studio.iss')],
                   check=True)
    setup = out / SETUP
    with setup.open('rb') as f:
        print('Setup SHA256:', portable.digest(f), 'bytes:', setup.stat().st_size)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('runtime', type=Path)
    parser.add_argument('out', type=Path)
    build(**vars(parser.parse_args()))

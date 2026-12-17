"""Build an isolated x64 Windows ZIP from clean Vite output + pinned official Electron ZIP."""
import argparse
import hashlib
import json
import re
import shutil
import zipfile
from pathlib import Path

VERSION = "45.7.0"
SHA256 = "911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82"
NAME = "Iron Foundry Studio"
BASE = NAME + "/"
APP = BASE + "resources/app/"
SHELL = Path(__file__).with_name("main.cjs")
TYPES = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
    ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm",
    ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml",
    ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".txt": "text/plain",
}
CONVERSION_NOTICE = ('For pre-supported miniatures, the included licensed Resin2FDM Advanced requires existing Blender 4.2+ on Windows. Use the A1 0.2 mm nozzle and 0.06 mm High Quality profile. Slice and inspect the result before printing.' if (Path(__file__).resolve().parent / 'vendor' / 'Resin2FDM-Advanced-v1.6.1.zip').is_file() else 'Support conversion requires compatible Blender and Resin2FDM Advanced. No replacement supports will be generated.')
README = f"""Iron Foundry Studio | Windows x64
Extract ALL files into a fresh folder. Open Iron Foundry Studio.exe.
Keep the folder together. No installer, local web server, or external browser.
This is an experimental, independently packaged preview, not a signed application release.
{CONVERSION_NOTICE}
Local browser data: %APPDATA%\\IronFoundryStudio-Standalone-v1.
Back up important work to files; local storage is not part of this ZIP.
Electron runtime: https://github.com/electron/electron/releases/tag/v45.7.0
"""

def digest(stream):
    h = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
        h.update(chunk)
    return h.hexdigest()


def assets(dist):
    if dist.is_symlink() or not (dist / "index.html").is_file():
        raise ValueError("Expected a clean static build containing index.html")
    files = {}
    seen = set()
    # Keep byte-for-byte ZIP member order consistent across host filesystems.
    for path in sorted(dist.rglob("*"), key=lambda p: p.relative_to(dist).as_posix().casefold()):
        if path.is_symlink():
            raise ValueError("Links not permitted in build")
        if path.is_dir():
            continue
        key = path.relative_to(dist).as_posix()
        if (not path.is_file() or path.suffix not in TYPES or
                not re.fullmatch(r"(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*", key)
                or key.casefold() in seen or (key != "index.html" and path.suffix == ".html")):
            raise ValueError(f"Unexpected build file: {key}")
        seen.add(key.casefold())
        files[key] = {"type": TYPES[path.suffix], "hash": hashlib.sha256(path.read_bytes()).hexdigest()}
    return files


def write(z, key, data):
    # Stable ZIP metadata independent of checkout timestamps.
    info = zipfile.ZipInfo(key)
    info.create_system = 0
    info.external_attr = 32
    info.compress_type = zipfile.ZIP_DEFLATED
    with z.open(info, "w") as target:
        if isinstance(data, bytes):
            target.write(data)
        else:
            shutil.copyfileobj(data, target, 1024 * 1024)


def package(dist, runtime, out):
    manifest = assets(dist)
    if out.suffix.lower() != ".zip" or out.resolve().is_relative_to(dist.resolve()):
        raise ValueError("Choose a new .zip outside the static directory")
    with runtime.open("rb") as source:
        if digest(source) != SHA256:
            raise ValueError(f"Expected official Electron {VERSION} win32-x64 ZIP, SHA-256 {SHA256}")
        source.seek(0)
        with zipfile.ZipFile(source) as electron, zipfile.ZipFile(out, "x") as result:
            for key in sorted(electron.namelist()):
                if key == "resources/default_app.asar":
                    continue
                target = NAME + ".exe" if key == "electron.exe" else key
                with electron.open(key) as stream:
                    write(result, BASE + target, stream)
            write(result, BASE + "READ ME.txt", README.replace("\n", "\r\n").encode())
            write(result, APP + "main.cjs", SHELL.read_bytes())
            for module in ("advancedResinIpc.cjs", "advancedResinPreload.cjs", "toyboxSources.cjs", "blenderResinRunner.cjs", "resin2fdmAdapter.py"):
                write(result, APP + module, SHELL.with_name(module).read_bytes())
            vendor_zip = SHELL.with_name("vendor") / "Resin2FDM-Advanced-v1.6.1.zip"
            if vendor_zip.is_file():
                write(result, APP + "vendor/Resin2FDM-Advanced-v1.6.1.zip", vendor_zip.read_bytes())
            write(result, APP + "package.json", json.dumps({
                "name": "iron-foundry-studio", "productName": NAME, "version": "0.3.0",
                "private": True, "main": "main.cjs",
            }).encode())
            write(result, APP + "manifest.json", json.dumps(manifest, sort_keys=True).encode())
            for key in manifest:
                write(result, APP + "dist/" + key, (dist / key).read_bytes())
    with zipfile.ZipFile(out) as z:
        if z.testzip() is not None or z.read(BASE + "version").decode().strip() != VERSION:
            raise ValueError("ZIP integrity failure")
        for key in ("LICENSE", "LICENSES.chromium.html", "resources.pak", "locales/en-US.pak"):
            z.getinfo(BASE + key)
        with z.open(BASE + NAME + ".exe") as exe:
            header = exe.read(4096)
            offset = int.from_bytes(header[60:64], "little")
            if header[:2] != b"MZ" or header[offset:offset + 6] != b"PE\0\0\x64\x86":
                raise ValueError("Not a Windows x64 PE")
        for key, info in manifest.items():
            if hashlib.sha256(z.read(APP + "dist/" + key)).hexdigest() != info["hash"]:
                raise ValueError(f"Source changed during packaging: {key}")
    with out.open("rb") as stream:
        print(f"{digest(stream)}  {out}  ({out.stat().st_size} bytes, {len(manifest)} static files)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("dist", "runtime", "out"):
        parser.add_argument("--" + flag, type=Path, required=True)
    package(**vars(parser.parse_args()))

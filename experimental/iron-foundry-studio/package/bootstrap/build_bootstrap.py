"""Build the offline app patch of a checksum-pinned Electron bootstrap.

Use only the exact accepted candidate and its original official runtime. This
reassembles identical relative paths and file bytes, not its ZIP compression.
"""
import argparse
import hashlib
import io
import json
import re
import zipfile
from pathlib import Path

CANDIDATE_SHA = "bcc4206eedbc2962c0c297992bc46a7775b844197e168719a03aa9be6c1e4d82"
RUNTIME_SHA = "911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82"
PAYLOAD_SHA = "5b4f3aca328b97e7f58713633883a5f818f2c38ca29783a4ff017e044cce8ebb"
PAYLOAD_COUNT = 87
V = "45.7.0"
APP = "Iron Foundry Studio/"
P = Path(__file__).parent
# PIN: fixed ZIP metadata makes carrier reproduction independent of wall clock.
OVERLAY_TIME = (2026,12,14,2,57,32)
BOOTSTRAP_TIME = (2026,12,14,2,57,34)

def write(z, name, data, stamp):
    info = zipfile.ZipInfo(name, stamp)
    info.create_system = 3
    info.external_attr = 0o600 << 16
    info.compress_type = zipfile.ZIP_DEFLATED
    z.writestr(info,data)

def digest(f):
    return hashlib.file_digest(f, "sha256").hexdigest()

def sha(p):
    with p.open("rb") as f:
        return digest(f)

def files(z, prefix=""):
    names = {}
    for info in z.infolist():
        name = info.filename
        assert not info.is_dir()
        assert (info.external_attr >> 16) & 0o170000 in (0,0o100000), name
        assert name.startswith(prefix)
        rel = name[len(prefix):]
        assert re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9 ./_-]*",rel), rel
        assert all(p and p not in (".","..") and p[0]!="." and p[-1] not in ". " for p in rel.split("/")), rel
        assert rel.casefold() not in names
        assert len(rel) < 220, rel
        names[rel.casefold()] = rel
    return sorted(names.values())

def build(candidate: Path, runtime: Path, out: Path, allow_container_difference: bool = False):
    candidate_sha = sha(candidate)
    if candidate_sha != CANDIDATE_SHA:
        assert allow_container_difference, candidate_sha
        # Host ZIP encoders can differ. Still strictly require the canonical
        # names and file bytes below, and report the archive difference.
        print("Candidate ZIP container hash differs; requiring exact payload:",candidate_sha,flush=True)
    assert sha(runtime) == RUNTIME_SHA
    buf = io.BytesIO()
    verification = hashlib.sha256()
    manifest = {}
    with zipfile.ZipFile(candidate) as c, zipfile.ZipFile(runtime) as r, zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as overlay:
        runtime_files = files(r)
        assert "resources/default_app.asar" in runtime_files
        runtime_files.remove("resources/default_app.asar")
        assert "electron.exe" in runtime_files
        targets = {"Iron Foundry Studio.exe" if n == "electron.exe" else n: n for n in runtime_files}
        names = files(c, APP)
        assert len(names) == PAYLOAD_COUNT
        assert not set(targets) - set(names)
        for name in names:
            with c.open(APP+name) as member:
                h = digest(member)
            if name in targets:
                with r.open(targets[name]) as source:
                    assert digest(source) == h, name
            else:
                assert name == "READ ME.txt" or name.startswith("resources/app/"), name
                write(overlay, name, c.read(APP+name), OVERLAY_TIME)
            verification.update((APP + name).encode("utf-8") + b"\0" + bytes.fromhex(h))
            manifest[name] = h
    assert verification.hexdigest() == PAYLOAD_SHA
    manifest_data = "".join(f"{h}\t{name}\r\n" for name, h in sorted(manifest.items())).encode("ascii")
    app_data = buf.getvalue()
    hash_function = (
        "function SHA([string]$p) { $sha=[Security.Cryptography.SHA256]::Create(); "
        "try { $s=[IO.File]::OpenRead($p); try { return [BitConverter]::ToString($sha.ComputeHash($s)).Replace('-','') } "
        "finally { $s.Dispose() } } finally { $sha.Dispose() } };"
    )
    subs = {
        "@@HASH_FUNCTION@@": hash_function, "@@PAYLOAD_COUNT@@": str(PAYLOAD_COUNT),
        "@@RUNTIME_SHA@@": RUNTIME_SHA, "@@OVERLAY_SHA@@": hashlib.sha256(app_data).hexdigest(),
        "@@MANIFEST_SHA@@": hashlib.sha256(manifest_data).hexdigest(), "@@RUNTIME_V@@": V,
    }
    cmd = (P/"Prepare.template.cmd").read_text("ascii")
    for key, value in subs.items():
        assert key in cmd
        cmd = cmd.replace(key,value)
    assert "@@" not in cmd
    assert max(map(len,cmd.splitlines())) < 4096
    assert out.suffix == ".zip"
    with zipfile.ZipFile(out,"x",zipfile.ZIP_DEFLATED) as archive:
        write(archive, "Prepare Studio.cmd", cmd.replace("\n","\r\n").encode("ascii"), BOOTSTRAP_TIME)
        readme = (P/"README.txt").read_text("ascii").replace("@@PAYLOAD_COUNT@@",str(PAYLOAD_COUNT)).replace("@@PAYLOAD_SHA@@", PAYLOAD_SHA)
        assert "@@" not in readme
        write(archive, "Read me first.txt", readme.replace("\n","\r\n").encode("ascii"), BOOTSTRAP_TIME)
        write(archive, "app-payload.zip", app_data, BOOTSTRAP_TIME)
        write(archive, "payload-files.sha256", manifest_data, BOOTSTRAP_TIME)
    assert out.stat().st_size <= 5*1024**2
    with zipfile.ZipFile(out) as archive:
        assert archive.testzip() is None
    print(json.dumps({"bootstrap_sha256": sha(out),"bytes": out.stat().st_size,
        "payload_sha256": PAYLOAD_SHA,"files": len(manifest),"overlay_files": len(manifest)-len(targets)},indent=2))

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for arg in ("candidate","runtime","out"):
        p.add_argument("--"+arg,required=True,type=Path)
    p.add_argument("--allow-container-difference", action="store_true", help="CI only; enforce exact payload, permit different outer ZIP encoding")
    build(**vars(p.parse_args()))
